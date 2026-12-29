import { describe, expect, it } from 'vitest';
import { validateSyntheticGeometry, canonicalJson } from '../../apps/api/src/gis/geometry-validation';

const sq = (x: number, y: number, s = 0.1) => [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]];
const feat = (id: string, coordinates: unknown, type = 'Polygon') => ({ type: 'Feature', id, properties: { synthetic: true }, geometry: { type, coordinates } });
const fc = (...features: unknown[]) => ({ type: 'FeatureCollection', features });
const codes = async (g: unknown, crs = 'EPSG:4326') => { const r = await validateSyntheticGeometry(g, crs); return r.ok ? [] : r.issues.map((i) => i.code); };

describe('synthetic GIS geometry validation', () => {
  it('accepts valid polygons and yields a stable checksum independent of key order', async () => {
    const a = await validateSyntheticGeometry(fc(feat('a', sq(106.8, -6.2)), feat('b', [sq(107, -6)], 'MultiPolygon')), 'EPSG:4326');
    expect(a.ok).toBe(true);
    const reordered = JSON.parse('{"features":' + JSON.stringify([feat('a', sq(106.8, -6.2)), feat('b', [sq(107, -6)], 'MultiPolygon')]) + ',"type":"FeatureCollection"}');
    const b = await validateSyntheticGeometry(reordered, 'EPSG:4326');
    expect(a.ok && b.ok && a.sha256 === b.sha256 && /^[0-9a-f]{64}$/.test(a.sha256)).toBe(true);
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
  });
  it('rejects non-JSON values, cyclic objects and excessive canonical payloads', async () => {
    const nonJson = fc(feat('bad', sq(0, 0)));
    (nonJson.features[0] as { properties: { invalid?: unknown } }).properties.invalid = undefined;
    expect(await codes(nonJson)).toContain('canonicalization_failed');
    const cyclic: { type: string; features: unknown[]; self?: unknown } = { type: 'FeatureCollection', features: [feat('cycle', sq(0, 0))] };
    cyclic.self = cyclic;
    expect(await codes(cyclic)).toContain('canonicalization_failed');
    const oversized = fc(feat('large', sq(0, 0)));
    (oversized.features[0] as { properties: { note: string } }).properties.note = 'x'.repeat(5 * 1024 * 1024 + 1);
    expect(await codes(oversized)).toContain('canonical_payload_too_large');
  });
  it('accepts a polygon with a valid hole', async () => {
    const r = await validateSyntheticGeometry(fc(feat('h', [sq(0, 0, 10)[0], [[2, 2], [2, 4], [4, 4], [4, 2], [2, 2]]])), 'EPSG:4326');
    expect(r.ok).toBe(true);
  });
  it('rejects unsupported CRS, shape and geometry types', async () => {
    expect(await codes(fc(feat('a', sq(0, 0))), 'EPSG:3857')).toContain('crs_unsupported');
    expect(await codes({ type: 'Feature' })).toContain('not_feature_collection');
    expect(await codes(fc({ type: 'Feature', id: 'p', geometry: { type: 'Point', coordinates: [0, 0] } }))).toContain('geometry_type_unsupported');
    expect(await codes(fc())).toContain('feature_count_out_of_range');
  });
  it('rejects invalid coordinates, open, short and degenerate rings', async () => {
    expect(await codes(fc(feat('a', [[[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]])))).toContain('ring_not_closed');
    expect(await codes(fc(feat('a', [[[0, 0], [1, 0], [0, 0]]])))).toContain('ring_too_short');
    expect(await codes(fc(feat('a', [[[0, 0], [1, 1], [2, 2], [0, 0]]])))).toContain('ring_zero_area');
    expect(await codes(fc(feat('a', [[[0, 0], [200, 0], [1, 1], [0, 0]]])))).toContain('coordinate_out_of_range');
    expect(await codes(fc(feat('a', [[[0, 0], [1, 0], [Number.NaN as unknown as number, 1], [0, 0]]])))).toContain('coordinate_invalid');
    expect(await codes(fc(feat('a', [[[0, 0], [1, 0], ['1', 1], [0, 0]]])))).toContain('coordinate_invalid');
  });
  it('caps aggregate topology comparisons across multiple individually bounded rings', async () => {
    const circle = (radius: number) => {
      const points = Array.from({ length: 999 }, (_, i) => {
        const angle = (2 * Math.PI * i) / 999;
        return [radius * Math.cos(angle), radius * Math.sin(angle)];
      });
      points.push(points[0]!);
      return points;
    };
    expect(await codes(fc(feat('budget', [circle(0.8), circle(0.4), circle(0.2)]))))
      .toContain('topology_work_limit_exceeded');
  });
  it('rejects a pathological ring before quadratic topology validation', async () => {
    const ring = Array.from({ length: 1001 }, (_, i) => [i / 10000, (i % 2) / 10000]);
    ring.push(ring[0]!);
    expect(await codes(fc(feat('large', [ring])))).toContain('ring_vertex_limit_exceeded');
  });
  it('rejects self-intersecting bow-tie, duplicate and bad feature ids, and invalid hole topology', async () => {
    expect(await codes(fc(feat('a', [[[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]])))).toContain('ring_self_intersection');
    expect(await codes(fc(feat('a', sq(0, 0)), feat('a', sq(5, 5))))).toContain('feature_id_duplicate');
    expect(await codes(fc(feat('bad id!', sq(0, 0))))).toContain('feature_id_invalid');
    expect(await codes(fc(feat('h', [sq(0, 0, 10)[0], [[20, 20], [20, 21], [21, 21], [21, 20], [20, 20]]])))).toContain('hole_outside_shell');
    expect(await codes(fc(feat('h', [sq(0, 0, 10)[0], [[9, 2], [9, 4], [11, 4], [11, 2], [9, 2]]])))).toContain('hole_outside_shell');
    const holeA = [[2, 2], [2, 6], [6, 6], [6, 2], [2, 2]];
    const holeB = [[4, 4], [4, 8], [8, 8], [8, 4], [4, 4]];
    expect(await codes(fc(feat('h', [sq(0, 0, 10)[0], holeA, holeB])))).toContain('holes_overlap');
    expect(await codes(fc(feat('h', [sq(0, 0, 10)[0], [[2, 2], [2, 4], [4, 4], [4, 2], [2, 2], [2, 2]]])))).toContain('ring_duplicate_adjacent_vertex');
  });
});
