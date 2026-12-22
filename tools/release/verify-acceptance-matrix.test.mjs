import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { verifyAcceptanceBacklog, verifyAcceptanceMatrix } from './verify-acceptance-matrix.mjs';

const matrix = readFileSync(new URL('../../docs/V1_V3_ACCEPTANCE_MATRIX.md', import.meta.url), 'utf8');
const match = id => new RegExp('^\\| ' + id + ' \\|.*$', 'm');

test('all 85 IDs and per-version summaries match the weighted rows', () => {
  const { Total: [size, full, partial, open, blocked, points, percent] } = verifyAcceptanceMatrix(matrix);
  assert.equal(size, 85);
  assert.equal(full + partial + open + blocked, size);
  assert.equal(points, full + partial / 2);
  assert.equal(percent, Math.round(100 * points / size));
});

test('rejects an omitted row and a duplicated ID', () => {
  const row = matrix.match(match('V1-01'))[0];
  assert.throws(() => verifyAcceptanceMatrix(matrix.replace(row, '')), /ID belum tercatat.*V1-01/);
  assert.throws(() => verifyAcceptanceMatrix(matrix.replace(row, row + '\n' + row)), /ID duplikat: V1-01/);
});

test('rejects an unrecognized status or contradictory explicit weight', () => {
  const rewrite = value => matrix.replace(match('G01'), line => {
    const parts = line.split('|');
    parts[3] = ' ' + value + ' ';
    return parts.join('|');
  });
  assert.throws(() => verifyAcceptanceMatrix(rewrite('PASS')), /status tidak dikenal/);
  assert.throws(() => verifyAcceptanceMatrix(rewrite('Parsial, 1')), /bobot eksplisit/);
});

test('rejects a changed status when the score has not been recomputed', () => {
  const changed = matrix.replace(match('V1-01'), line => {
    const parts = line.split('|');
    parts[3] = ' Terblokir ';
    return parts.join('|');
  });
  assert.throws(() => verifyAcceptanceMatrix(changed), /Ringkasan tidak cocok: V1/);
});

test('rejects newly inserted IDs outside the approved scope', () => {
  const row = matrix.match(match('V1-01'))[0];
  for (const id of ['V1-31', 'V4-01']) {
    assert.throws(() => verifyAcceptanceMatrix(matrix + '\n' + row.replace('V1-01', id)), /ID di luar cakupan/);
  }
});

const backlog = readFileSync(new URL('../../docs/V1_V3_ACCEPTANCE_BACKLOG_2026-12-20.md', import.meta.url), 'utf8');
test('backlog maps every open row to its weighted remaining score', () => {
  const { criteria, points, lanes } = verifyAcceptanceBacklog(matrix, backlog);
  const [, , partial, open, blocked] = verifyAcceptanceMatrix(matrix).Total;
  assert.equal(criteria, partial + open + blocked);
  assert.equal(points, partial / 2 + open + blocked);
  assert.equal(Object.values(lanes).reduce((sum, lane) => sum + lane.points, 0), points);
});

test('backlog rejects missing, duplicate, and already completed criteria', () => {
  const row = backlog.match(match('V1-05'))[0];
  assert.throws(() => verifyAcceptanceBacklog(matrix, backlog.replace(row, '')), /belum dipetakan.*V1-05/);
  assert.throws(() => verifyAcceptanceBacklog(matrix, backlog + '\n' + row), /backlog duplikat.*V1-05/);
  assert.throws(() => verifyAcceptanceBacklog(matrix, backlog + '\n' + row.replace('V1-05', 'V1-01')), /bukan kriteria tersisa.*V1-01/);
});

test('backlog rejects point drift and missing dependency evidence', () => {
  assert.throws(() => verifyAcceptanceBacklog(matrix, backlog.replace(match('V1-05'), row => row.replace(' | 0,5 | ', ' | 1 | '))), /Bobot backlog tidak cocok.*V1-05/);
  assert.throws(() => verifyAcceptanceBacklog(matrix, backlog.replace(match('V1-05'), row => row.replace(' | Campuran | ', ' | belum ada jalur | '))), /dampak\/dependensi.*V1-05/);
});
