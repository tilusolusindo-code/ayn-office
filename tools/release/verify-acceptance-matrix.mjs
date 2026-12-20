import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

const groups = [
  ['V1', 'V1-', 30], ['V2', 'V2-', 14], ['V3', 'V3-', 17],
  ['V3.1', 'G', 9], ['V3.2', 'C', 4], ['V3.3', 'A', 11],
];
const number = n => String(n).padStart(2, '0');
const newCounts = () => ({ full: 0, partial: 0, open: 0, blocked: 0 });
const fields = ['full', 'partial', 'open', 'blocked'];
const clean = token => token.trim().replaceAll('**', '');

function classify(status) {
  const text = clean(status);
  const entries = [
    [/^Selesai(?:\b|$)/i, 'full', 1],
    [/^(Sebagian selesai|Parsial)(?:\b|$)/i, 'partial', 0.5],
    [/^(Belum dikerjakan|Belum)(?:\b|$)/i, 'open', 0],
    [/^Terblokir(?:\b|$)/i, 'blocked', 0],
  ];
  const entry = entries.find(([pattern]) => pattern.test(text));
  if (!entry) throw new Error('status tidak dikenal');
  const supplied = text.match(/^[^,:]+,\s*(0(?:[.,]5)?|1)(?=[\s,:]|$)/);
  if (supplied && Number(supplied[1].replace(',', '.')) !== entry[2]) {
    throw new Error('bobot eksplisit tidak sesuai status');
  }
  return entry[1];
}

function metrics(counts) {
  const size = fields.reduce((sum, key) => sum + counts[key], 0);
  const points = counts.full + counts.partial / 2;
  return [size, ...fields.map(key => counts[key]), points, Math.round(100 * points / size)];
}

export function verifyAcceptanceMatrix(document) {
  const expected = new Map();
  const counts = new Map(groups.map(([name]) => [name, newCounts()]));
  counts.set('Total', newCounts());
  for (const [group, prefix, size] of groups) {
    for (let row = 1; row <= size; row += 1) expected.set(prefix + number(row), group);
  }
  const found = new Set();
  const headers = new Map();
  for (const line of document.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map(clean);
    const [id, , status] = cells;
    if (counts.has(id)) {
      if (headers.has(id)) throw new Error('Ringkasan duplikat: ' + id);
      headers.set(id, cells.slice(1));
      continue;
    }
    if (!/^(?:V\d+(?:\.\d+)?-\d+|[GCA]\d+)$/.test(id ?? '')) continue;
    const group = expected.get(id);
    if (!group) throw new Error('ID di luar cakupan: ' + id);
    if (found.has(id)) throw new Error('ID duplikat: ' + id);
    let kind;
    try { kind = classify(status ?? ''); } catch (error) { throw new Error(id + ': ' + error.message); }
    found.add(id);
    counts.get(group)[kind] += 1;
    counts.get('Total')[kind] += 1;
  }
  const missing = Array.from(expected.keys()).filter(id => !found.has(id));
  if (missing.length) throw new Error('ID belum tercatat: ' + missing.join(', '));
  for (const [group, count] of counts) {
    const header = headers.get(group);
    if (!header || header.length !== 7) throw new Error('Ringkasan tidak lengkap: ' + group);
    if (!header.slice(0, 5).every(x => /^\d+$/.test(x)) ||
        !/^\d+(?:[.,]5)?$/.test(header[5]) || !/^\d+%$/.test(header[6])) {
      throw new Error('Format ringkasan tidak valid: ' + group);
    }
    const actual = header.map(x => Number(x.replace(',', '.').replace('%', '')));
    const expectedRow = metrics(count);
    if (actual.some((value, i) => value !== expectedRow[i])) {
      throw new Error('Ringkasan tidak cocok: ' + group + '; dari baris: ' + expectedRow.join(' / '));
    }
  }
  return Object.fromEntries(Array.from(counts, ([group, count]) => [group, metrics(count)]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const path = process.argv[2] ?? new URL('../../docs/V1_V3_ACCEPTANCE_MATRIX.md', import.meta.url);
    const { Total: [total, full, partial, open, blocked, points, percent] } =
      verifyAcceptanceMatrix(readFileSync(path, 'utf8'));
    process.stdout.write(total + ' kriteria; ' + full + ' selesai, ' + partial + ' parsial, ' + open +
      ' belum, ' + blocked + ' terblokir; ' + points + '/' + total + ' (' + percent + '%)\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
