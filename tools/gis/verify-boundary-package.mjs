import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import process from 'node:process';
import { URL, pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_VERTICES = 120_000;
const nodes = {
  KPU: new Set(['jdih.kpu.go.id', 'opendata.kpu.go.id', 'infopemilu.kpu.go.id']),
  BIG: new Set(['big.go.id', 'tanahair.indonesia.go.id', 'geoservices.big.go.id', 'simpatig.big.go.id']),
};
const licenseHosts = new Set([...nodes.KPU, ...nodes.BIG, 'creativecommons.org']);
const safeKey = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const electoralLevels = new Set(['dpr', 'dprd_province', 'dprd_city_regency']);
const adminLevels = new Set(['province', 'city_regency', 'district', 'village']);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const decoder = new TextDecoder('utf-8', { fatal: true });

class RejectedBoundary extends Error {}

function requireValue(ok, code) {
  if (!ok) throw new RejectedBoundary(code);
}

function exact(value, keys, code) {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length
    && keys.every(key => Object.hasOwn(value, key)), code);
}

function cleanString(value, limit) {
  return typeof value === 'string' && value.length <= limit && value === value.trim()
    && value.length > 0 && Array.from(value).every(char => {
      const code = char.codePointAt(0);
      return code >= 32 && code !== 127;
    });
}

function validDay(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
    && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

function authorityUrl(value, allowed, code) {
  requireValue(cleanString(value, 600) && value.startsWith('https://')
    && !/[\\\s]/.test(value), code);
  let url;
  try { url = new URL(value); } catch { throw new RejectedBoundary(code); }
  requireValue(url.protocol === 'https:' && allowed.has(url.hostname) && url.pathname !== '/'
    && !url.username && !url.password && !url.port && !url.search && !url.hash, code);
}

function validateManifest(m) {
  exact(m, ['schemaVersion', 'mode', 'kind', 'datasetId', 'version', 'scope', 'validFrom',
    'validUntilExclusive', 'publisher', 'release', 'license', 'geometry'], 'INVALID_MANIFEST');
  requireValue(m.schemaVersion === 1 && m.mode === 'review_only'
    && typeof m.datasetId === 'string' && safeKey.test(m.datasetId)
    && typeof m.version === 'string' && safeKey.test(m.version), 'INVALID_MANIFEST_IDENTITY');
  const electoral = m.kind === 'electoral_district_boundary';
  requireValue((electoral && m.publisher === 'KPU') ||
    (m.kind === 'administrative_boundary' && m.publisher === 'BIG'), 'PUBLISHER_KIND_MISMATCH');
  exact(m.scope, ['country', 'adminRegionCode', 'level', 'electionYear'], 'INVALID_SCOPE');
  requireValue(m.scope.country === 'ID' && typeof m.scope.adminRegionCode === 'string'
    && /^(?:ID|[0-9]{2}(?:\.[0-9]{2,4}){0,3})$/.test(m.scope.adminRegionCode)
    && (electoral ? electoralLevels.has(m.scope.level) && Number.isInteger(m.scope.electionYear)
      && m.scope.electionYear >= 2000 && m.scope.electionYear <= 2100
      : adminLevels.has(m.scope.level) && m.scope.electionYear === null), 'INVALID_SCOPE');

  requireValue(validDay(m.validFrom) && validDay(m.validUntilExclusive)
    && m.validFrom < m.validUntilExclusive && (!electoral ||
      (m.validFrom <= m.scope.electionYear + '-12-31' && m.validUntilExclusive > m.scope.electionYear + '-01-01')),
  'INVALID_EFFECTIVE_PERIOD');
  exact(m.release, ['releasedOn', 'releaseUrl', 'artifactUrl', 'attribution'], 'INVALID_RELEASE');
  requireValue(validDay(m.release.releasedOn) && m.release.releasedOn < m.validUntilExclusive
    && cleanString(m.release.attribution, 240), 'INVALID_RELEASE');
  authorityUrl(m.release.releaseUrl, nodes[m.publisher], 'INVALID_RELEASE_URL');
  authorityUrl(m.release.artifactUrl, nodes[m.publisher], 'INVALID_ARTIFACT_URL');
  exact(m.license, ['label', 'termsUrl', 'purpose'], 'INVALID_LICENSE');
  requireValue(cleanString(m.license.label, 120) && m.license.purpose === 'internal_review', 'INVALID_LICENSE');
  authorityUrl(m.license.termsUrl, licenseHosts, 'INVALID_LICENSE_URL');

  exact(m.geometry, ['format', 'crs', 'sha256', 'featureCount'], 'INVALID_GEOMETRY_MANIFEST');
  requireValue(m.geometry.format === 'geojson-polygon'
    && m.geometry.crs === 'OGC:CRS84' && typeof m.geometry.sha256 === 'string'
    && /^[0-9a-f]{64}$/.test(m.geometry.sha256) && Number.isInteger(m.geometry.featureCount)
    && m.geometry.featureCount > 0 && m.geometry.featureCount <= 4_000, 'INVALID_GEOMETRY_MANIFEST');
}

function validateGeometry(geo, expected) {
  exact(geo, ['type', 'features'], 'INVALID_FEATURE_COLLECTION');
  requireValue(geo.type === 'FeatureCollection' && Array.isArray(geo.features)
    && geo.features.length === expected, 'FEATURE_COUNT_MISMATCH');

  let totalVertices = 0;
  const codes = new Set();
  for (const feature of geo.features) {
    exact(feature, ['type', 'properties', 'geometry'], 'INVALID_FEATURE');
    exact(feature.properties, ['code', 'name'], 'UNEXPECTED_FEATURE_PROPERTY');
    const { code, name } = feature.properties;
    requireValue(feature.type === 'Feature' && typeof code === 'string'
      && /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(code) && cleanString(name, 120), 'INVALID_FEATURE_IDENTITY');
    requireValue(!codes.has(code), 'DUPLICATE_FEATURE_CODE');
    codes.add(code);
    exact(feature.geometry, ['type', 'coordinates'], 'INVALID_POLYGON');
    const { type, coordinates } = feature.geometry;
    requireValue(type === 'Polygon' || type === 'MultiPolygon', 'INVALID_POLYGON');
    const polygons = type === 'Polygon' ? [coordinates] : coordinates;
    requireValue(Array.isArray(polygons) && polygons.length > 0 && polygons.length <= 1024, 'INVALID_POLYGON');
    for (const polygon of polygons) {
      requireValue(Array.isArray(polygon) && polygon.length > 0 && polygon.length <= 1024, 'INVALID_POLYGON');
      for (const ring of polygon) {
        requireValue(Array.isArray(ring) && ring.length >= 4, 'INVALID_RING');
        totalVertices += ring.length;
        requireValue(totalVertices <= MAX_VERTICES, 'TOO_MANY_VERTICES');
        for (const point of ring) {
          requireValue(Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)
            && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90, 'INVALID_POSITION');
        }
        const [originX, originY] = ring[0];
        const [lastX, lastY] = ring.at(-1);
        requireValue(originX === lastX && originY === lastY, 'UNCLOSED_RING');
        let areaTwice = 0;
        for (let i = 1; i < ring.length; i += 1) {
          const [x0, y0] = ring[i - 1];
          const [x1, y1] = ring[i];
          requireValue(x0 !== x1 || y0 !== y1, 'REPEATED_RING_POSITION');
          areaTwice += (x0 - originX) * (y1 - originY) - (x1 - originX) * (y0 - originY);
        }
        requireValue(areaTwice !== 0, 'DEGENERATE_RING');
      }
    }
  }
  return totalVertices;
}

/** Review-only intake. Never fetches, imports, activates, or certifies a legal boundary. */
export function inspectBoundaryPackage(manifest, geoBytes) {
  try {
    validateManifest(manifest);
    requireValue(geoBytes instanceof Uint8Array && geoBytes.length > 0
      && geoBytes.length <= MAX_BYTES, 'ARTIFACT_SIZE_LIMIT');
    const checksumSha256 = sha(geoBytes);
    requireValue(checksumSha256 === manifest.geometry.sha256, 'ARTIFACT_CHECKSUM_MISMATCH');
    let geometry;
    try { geometry = JSON.parse(decoder.decode(geoBytes)); }
    catch { throw new RejectedBoundary('INVALID_ARTIFACT_JSON'); }
    const vertexCount = validateGeometry(geometry, manifest.geometry.featureCount);
    return {
      status: 'review_required', canImport: false, canPublish: false, official: false,
      datasetId: manifest.datasetId, version: manifest.version, kind: manifest.kind,
      publisherClaim: manifest.publisher, checksumSha256,
      featureCount: manifest.geometry.featureCount, vertexCount,
      outstandingReviews: ['publisher_and_legal_scope', 'license_and_usage', 'topology_and_reference_totals'],
    };
  } catch (error) {
    if (!(error instanceof RejectedBoundary)) throw error;
    return { status: 'rejected', code: error.message, canImport: false, canPublish: false, official: false };
  }
}

async function readBounded(path, limit) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size < 1 || info.size > limit) throw new RejectedBoundary('LOCAL_FILE_SIZE_LIMIT');
    const buffer = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length !== info.size) throw new RejectedBoundary('LOCAL_FILE_CHANGED');
    return buffer.subarray(0, length);
  } finally { await handle.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new RejectedBoundary('EXPECTED_MANIFEST_AND_GEOJSON');
    const raw = await readBounded(process.argv[2], 32 * 1024);
    let manifest;
    try { manifest = JSON.parse(decoder.decode(raw)); }
    catch { throw new RejectedBoundary('INVALID_MANIFEST_JSON'); }
    const result = inspectBoundaryPackage(manifest, await readBounded(process.argv[3], MAX_BYTES));
    process.stdout.write(JSON.stringify(result) + '\n');
    if (result.status === 'rejected') process.exitCode = 1;
  } catch (error) {
    const code = error instanceof RejectedBoundary ? error.message : 'LOCAL_READ_FAILED';
    process.stdout.write(JSON.stringify({status:'rejected', code, canImport:false, canPublish:false, official:false}) + '\n');
    process.exitCode = 1;
  }
}
