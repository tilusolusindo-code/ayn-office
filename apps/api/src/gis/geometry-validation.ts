/* eslint-disable @typescript-eslint/no-explicit-any */
// Pure, dependency-free validation for synthetic GIS geometry (no PostGIS).
// Accepts only GeoJSON FeatureCollection of Polygon/MultiPolygon in EPSG:4326.
export const GIS_MAX_FEATURES = 500;
export const GIS_MAX_VERTICES = 20000;
// Pairwise ring topology checks are quadratic; cap each ring so the global
// vertex budget also bounds worst-case CPU spent on one pathological ring.
export const GIS_MAX_RING_VERTICES = 1000;
export const GIS_MAX_TOPOLOGY_COMPARISONS = 1_000_000;
export const GIS_MAX_CANONICAL_BYTES = 5 * 1024 * 1024;
type TopologyBudget = { remaining: number };
export const GIS_CRS = 'EPSG:4326';

export type GeometryIssue = { code: string; path: string };
export type GeometryResult =
  | { ok: true; featureCount: number; vertexCount: number; canonical: string; sha256: string }
  | { ok: false; issues: GeometryIssue[] };

type Pos = [number, number];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function canonicalJson(value: unknown, seen = new Set<object>(), depth = 0): string {
  if (depth > 100) throw new TypeError('Canonical JSON nesting limit exceeded');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Canonical JSON numbers must be finite');
    return JSON.stringify(value);
  }
  if (typeof value !== 'object') throw new TypeError('Value is not JSON-compatible');
  if (seen.has(value)) throw new TypeError('Canonical JSON cannot contain cycles');
  seen.add(value);
  try {
    if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item, seen, depth + 1)).join(',')}]`;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError('Canonical JSON objects must be plain objects');
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key], seen, depth + 1)}`).join(',')}}`;
  } finally {
    seen.delete(value);
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function orient(a: Pos, b: Pos, c: Pos): number {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}
function onSeg(a: Pos, b: Pos, p: Pos): boolean {
  return Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
}
function segmentsIntersect(a: Pos, b: Pos, c: Pos, d: Pos): boolean {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  return (o1 === 0 && onSeg(a, b, c)) || (o2 === 0 && onSeg(a, b, d)) ||
    (o3 === 0 && onSeg(c, d, a)) || (o4 === 0 && onSeg(c, d, b));
}
// A ring is simple when no two non-adjacent edges touch.
function ringSelfIntersects(ring: Pos[], budget: TopologyBudget): boolean | null {
  const n = ring.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) continue;
      if (budget.remaining <= 0) return null;
      budget.remaining--;
      if (segmentsIntersect(ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!)) return true;
    }
  }
  return false;
}
function ringsIntersect(a: Pos[], b: Pos[], budget: TopologyBudget): boolean | null {
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < b.length - 1; j++) {
      if (budget.remaining <= 0) return null;
      budget.remaining--;
      const aStart = a[i], aEnd = a[i + 1], bStart = b[j], bEnd = b[j + 1];
      if (!aStart || !aEnd || !bStart || !bEnd) return null;
      if (segmentsIntersect(aStart, aEnd, bStart, bEnd)) return true;
    }
  }
  return false;
}
function hasAdjacentDuplicate(ring: Pos[]): boolean {
  for (let i = 0; i < ring.length - 1; i++) {
    if (ring[i]![0] === ring[i + 1]![0] && ring[i]![1] === ring[i + 1]![1]) return true;
  }
  return false;
}
function area(ring: Pos[]): number {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += ring[i]![0] * ring[i + 1]![1] - ring[i + 1]![0] * ring[i]![1];
  return s / 2;
}
function pointInRing(p: Pos, ring: Pos[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length - 1; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export async function validateSyntheticGeometry(input: unknown, crs: string): Promise<GeometryResult> {
  const issues: GeometryIssue[] = [];
  const add = (code: string, path: string) => { if (issues.length < 50) issues.push({ code, path }); };
  if (crs !== GIS_CRS) add('crs_unsupported', 'crs');
  const fc = input as { type?: unknown; features?: unknown } | null;
  if (!fc || typeof fc !== 'object' || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    add('not_feature_collection', '$');
    return { ok: false, issues };
  }
  if (fc.features.length === 0 || fc.features.length > GIS_MAX_FEATURES) add('feature_count_out_of_range', 'features');
  let vertices = 0;
  const topologyBudget: TopologyBudget = { remaining: GIS_MAX_TOPOLOGY_COMPARISONS };
  const ids = new Set<string>();
  (fc.features as Array<Record<string, any>>).slice(0, GIS_MAX_FEATURES).forEach((f, fi) => {
    const fp = `features[${fi}]`;
    if (!f || f.type !== 'Feature') return add('not_feature', fp);
    if (typeof f.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(f.id)) add('feature_id_invalid', `${fp}.id`);
    else if (ids.has(f.id)) add('feature_id_duplicate', `${fp}.id`);
    else ids.add(f.id);
    const g = f.geometry;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return add('geometry_type_unsupported', `${fp}.geometry.type`);
    const polys: unknown[] = g.type === 'Polygon' ? [g.coordinates] : Array.isArray(g.coordinates) ? g.coordinates : [];
    if (polys.length === 0) add('polygon_missing', `${fp}.geometry.coordinates`);
    polys.forEach((poly, pi) => {
      const pp = `${fp}.geometry[${pi}]`;
      if (!Array.isArray(poly) || poly.length === 0) return add('polygon_missing', pp);
      const rings: Pos[][] = [];
      let bad = false;
      (poly as unknown[]).forEach((r, ri) => {
        const rp = `${pp}.ring[${ri}]`;
        if (!Array.isArray(r) || r.length < 4) { bad = true; return add('ring_too_short', rp); }
        if (r.length > GIS_MAX_RING_VERTICES) { bad = true; return add('ring_vertex_limit_exceeded', rp); }
        const ring: Pos[] = [];
        for (const pt of r as unknown[]) {
          if (!Array.isArray(pt) || pt.length !== 2 || !isNum(pt[0]) || !isNum(pt[1])) { bad = true; return add('coordinate_invalid', rp); }
          if (pt[0] < -180 || pt[0] > 180 || pt[1] < -90 || pt[1] > 90) { bad = true; return add('coordinate_out_of_range', rp); }
          ring.push([pt[0], pt[1]]);
        }
        vertices += ring.length;
        if (ring[0]![0] !== ring[ring.length - 1]![0] || ring[0]![1] !== ring[ring.length - 1]![1]) { bad = true; return add('ring_not_closed', rp); }
        if (hasAdjacentDuplicate(ring)) { bad = true; return add('ring_duplicate_adjacent_vertex', rp); }
        if (vertices <= GIS_MAX_VERTICES) {
          const selfIntersection = ringSelfIntersects(ring, topologyBudget);
          if (selfIntersection === null) { bad = true; return add('topology_work_limit_exceeded', rp); }
          if (selfIntersection) { bad = true; return add('ring_self_intersection', rp); }
        }
        if (area(ring) === 0) { bad = true; return add('ring_zero_area', rp); }
        rings.push(ring);
      });
      if (vertices > GIS_MAX_VERTICES) return add('vertex_limit_exceeded', pp);
      if (!bad && rings.length > 1) {
        const shell = rings[0]!;
        for (let hi = 1; hi < rings.length; hi++) {
          const hole = rings[hi]!;
          const shellIntersection = ringsIntersect(hole, shell, topologyBudget);
          if (shellIntersection === null) { add('topology_work_limit_exceeded', `${pp}.ring[${hi}]`); break; }
          if (!hole.every((p) => pointInRing(p, shell)) || shellIntersection) {
            add('hole_outside_shell', `${pp}.ring[${hi}]`);
          }
          for (let hj = 1; hj < hi; hj++) {
            const other = rings[hj]!;
            const holeIntersection = ringsIntersect(hole, other, topologyBudget);
            if (holeIntersection === null) { add('topology_work_limit_exceeded', `${pp}.ring[${hi}]`); break; }
            if (holeIntersection || pointInRing(hole[0]!, other) || pointInRing(other[0]!, hole)) {
              add('holes_overlap', `${pp}.ring[${hi}]`);
              break;
            }
          }
        }
      }
    });
  });
  if (vertices > GIS_MAX_VERTICES) add('vertex_limit_exceeded', '$');
  if (issues.length) return { ok: false, issues };
  let canonical: string;
  try {
    canonical = canonicalJson(input);
  } catch {
    add('canonicalization_failed', '$');
    return { ok: false, issues };
  }
  if (new TextEncoder().encode(canonical).byteLength > GIS_MAX_CANONICAL_BYTES) {
    add('canonical_payload_too_large', '$');
    return { ok: false, issues };
  }
  return { ok: true, featureCount: fc.features.length, vertexCount: vertices, canonical, sha256: await sha256Hex(canonical) };
}
