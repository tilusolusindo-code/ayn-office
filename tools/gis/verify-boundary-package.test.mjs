import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import { inspectBoundaryPackage } from './verify-boundary-package.mjs';

// No real boundaries or release evidence: only an invented geometry fixture.
const path = fileURLToPath(new URL('./verify-boundary-package.mjs', import.meta.url));
const ring = [[111, -7], [112, -7], [112, -6], [111, -6], [111, -7]];
const feature = (code, geometry = { type: 'Polygon', coordinates: [ring] }) => ({
  type: 'Feature', properties: { code, name: 'Wilayah sintetis' }, geometry,
});
const collection = (...features) => ({ type: 'FeatureCollection', features });
const pack = (geo = collection(feature('FIX-01'))) => {
  const bytes = Buffer.from(JSON.stringify(geo));
  return { bytes, manifest: {
    schemaVersion: 1, mode: 'review_only', kind: 'electoral_district_boundary',
    datasetId: 'fixture-only', version: 'sim-2024-1', publisher: 'KPU',
    scope: { country: 'ID', adminRegionCode: '31', level: 'dprd_province', electionYear: 2024 },
    validFrom: '2023-01-01', validUntilExclusive: '2025-01-01',
    release: {
      releasedOn: '2023-02-06', releaseUrl: 'https://jdih.kpu.go.id/example-only',
      artifactUrl: 'https://opendata.kpu.go.id/example-only', attribution: 'Synthetic reference',
    },
    license: { label: 'Fixture only', termsUrl: 'https://creativecommons.org/licenses/by/4.0/', purpose: 'internal_review' },
    geometry: {
      format: 'geojson-polygon', crs: 'OGC:CRS84', sha256: createHash('sha256').update(bytes).digest('hex'),
      featureCount: geo.features.length,
    },
  } };
};
const rejection = (input, code) => assert.deepEqual(inspectBoundaryPackage(input.manifest, input.bytes),
  { status: 'rejected', code, canImport: false, canPublish: false, official: false });

test('bounded valid polygon is held for review, never official or importable', () => {
  const { manifest, bytes } = pack();
  const out = inspectBoundaryPackage(manifest, bytes);
  assert.deepEqual([out.status, out.featureCount, out.vertexCount], ['review_required', 1, 5]);
  assert.equal(out.checksumSha256, manifest.geometry.sha256);
  assert.equal(out.canImport || out.canPublish || out.official, false);
  assert.ok(out.outstandingReviews.includes('topology_and_reference_totals'));
  assert.ok(!JSON.stringify(out).includes('Wilayah sintetis'));
});

test('administrative BIG artifacts and electoral KPU artifacts use different scope rules', () => {
  const x = pack();
  x.manifest.kind = 'administrative_boundary';
  rejection(x, 'PUBLISHER_KIND_MISMATCH');
  x.manifest.publisher = 'BIG';
  rejection(x, 'INVALID_SCOPE');
  x.manifest.scope = { country: 'ID', adminRegionCode: '31', level: 'province', electionYear: null };
  x.manifest.release.releaseUrl = 'https://tanahair.indonesia.go.id/portal-web/';
  x.manifest.release.artifactUrl = 'https://geoservices.big.go.id/rbi/rest/services/example-only';
  assert.equal(inspectBoundaryPackage(x.manifest, x.bytes).status, 'review_required');
});

test('rejects lookalikes, authority confusion, URL credentials and signed links', () => {
  for (const url of [
    'https://opendata.kpu.go.id.example.invalid/data',
    'https://opendata.kpu.go.id@example.invalid/data',
    'https://someone@opendata.kpu.go.id/data',
    'https://geoservices.big.go.id/some-data',
    'https://opendata.kpu.go.id/data?signature=test',
    'http://opendata.kpu.go.id/data',
  ]) {
    const x = pack();
    x.manifest.release.artifactUrl = url;
    rejection(x, 'INVALID_ARTIFACT_URL');
  }
});

test('missing license, scope mismatch, and invalid effective date are fail-closed', () => {
  const x = pack();
  x.manifest.license.termsUrl = 'https://random.example.invalid/license';
  rejection(x, 'INVALID_LICENSE_URL');
  const y = pack();
  y.manifest.scope.electionYear = 2029;
  rejection(y, 'INVALID_EFFECTIVE_PERIOD');
  const z = pack();
  z.manifest.validFrom = '2023-02-30';
  rejection(z, 'INVALID_EFFECTIVE_PERIOD');
});

test('exact bytes and area count are required, even when JSON stays valid', () => {
  const x = pack();
  x.bytes = Buffer.concat([x.bytes, Buffer.from('\n')]);
  rejection(x, 'ARTIFACT_CHECKSUM_MISMATCH');
  const y = pack();
  y.manifest.geometry.featureCount = 2;
  rejection(y, 'FEATURE_COUNT_MISMATCH');
});

test('rejects individual-level properties, duplicate area codes, and point data', () => {
  const unsafe = feature('FIX-01');
  unsafe.properties.personIdentifier = 'fake-person';
  rejection(pack(collection(unsafe)), 'UNEXPECTED_FEATURE_PROPERTY');
  rejection(pack(collection(feature('FIX-01'), feature('FIX-01'))), 'DUPLICATE_FEATURE_CODE');
  rejection(pack(collection(feature('FIX-01', { type: 'Point', coordinates: [111, -7] }))), 'INVALID_POLYGON');
});

test('bounds rings and their coordinate dimensions and counts multipolygons', () => {
  rejection(pack(collection(feature('FIX-01', { type: 'Polygon', coordinates: [ring.slice(0, 4)] }))), 'UNCLOSED_RING');
  rejection(pack(collection(feature('FIX-01', { type: 'Polygon', coordinates: [[[111, -7, 5], ...ring.slice(1)]] }))), 'INVALID_POSITION');
  const multi = pack(collection(feature('FIX-01', { type: 'MultiPolygon', coordinates: [[ring], [ring]] })));
  assert.equal(inspectBoundaryPackage(multi.manifest, multi.bytes).vertexCount, 10);
});

test('CLI uses local inputs only, returns review status and fails closed on changed file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ayn-gis-intake-'));
  try {
    const manifestPath = join(dir, 'manifest.json');
    const bytesPath = join(dir, 'boundary.geojson');
    const x = pack();
    writeFileSync(manifestPath, JSON.stringify(x.manifest));
    writeFileSync(bytesPath, x.bytes);
    const out = JSON.parse(execFileSync(process.execPath, [path, manifestPath, bytesPath], { encoding: 'utf8' }));
    assert.deepEqual([out.status, out.canImport], ['review_required', false]);
    writeFileSync(bytesPath, Buffer.concat([x.bytes, Buffer.from(' ')]));
    const rejected = spawnSync(process.execPath, [path, manifestPath, bytesPath], { encoding: 'utf8' });
    assert.equal(rejected.status, 1);
    assert.equal(JSON.parse(rejected.stdout).code, 'ARTIFACT_CHECKSUM_MISMATCH');
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
