import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { verifyAcceptanceMatrix } from './verify-acceptance-matrix.mjs';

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
