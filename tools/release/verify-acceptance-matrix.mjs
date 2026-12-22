import { readFileSync } from 'node:fs';
import { URL, pathToFileURL } from 'node:url';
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

function analyzeAcceptanceMatrix(document) {
  const expected = new Map();
  const counts = new Map(groups.map(([name]) => [name, newCounts()]));
  counts.set('Total', newCounts());
  for (const [group, prefix, size] of groups) {
    for (let row = 1; row <= size; row += 1) expected.set(prefix + number(row), group);
  }
  const found = new Set();
  const criteria = new Map();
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
    try { kind = classify(status ?? ''); } catch (error) { throw new Error(id + ': ' + error.message, { cause: error }); }
    found.add(id);
    criteria.set(id, kind);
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
  return { groups: Object.fromEntries(Array.from(counts, ([group, count]) => [group, metrics(count)])), criteria };
}


export function verifyAcceptanceMatrix(document) {
  return analyzeAcceptanceMatrix(document).groups;
}

const backlogLanes = [
  'Mandiri sasaran', 'Campuran', 'Keputusan produk', 'Gerbang operator', 'UAT eksternal',
];

export function verifyAcceptanceBacklog(document, backlog) {
  const { criteria, groups } = analyzeAcceptanceMatrix(document);
  const remaining = new Map(Array.from(criteria)
    .filter(([, status]) => status !== 'full')
    .map(([id, status]) => [id, status === 'partial' ? 0.5 : 1]));
  const actual = new Map();
  const lanes = new Map(backlogLanes.map(lane => [lane, { criteria: 0, points: 0 }]));
  let points = 0;
  for (const line of backlog.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const [id, priority, weight, impact, lane, dependency] =
      line.split(/(?<!\\)\|/).slice(1, -1).map(clean);
    if (!/^(?:V\d+(?:\.\d+)?-\d+|[GCA]\d+)$/.test(id ?? '')) continue;
    if (!remaining.has(id)) throw new Error('ID bukan kriteria tersisa: ' + id);
    if (actual.has(id)) throw new Error('ID backlog duplikat: ' + id);
    if (!/^P[012]$/.test(priority ?? '') || !impact || !lanes.has(lane) || !dependency) {
      throw new Error('Peta dampak/dependensi belum lengkap: ' + id);
    }
    if (!/^(0[.,]5|1)$/.test(weight ?? '') || Number(weight.replace(',', '.')) !== remaining.get(id)) {
      throw new Error('Bobot backlog tidak cocok: ' + id);
    }
    const current = lanes.get(lane);
    current.criteria += 1;
    current.points += remaining.get(id);
    actual.set(id, true);
    points += remaining.get(id);
  }
  const missing = Array.from(remaining.keys()).filter(id => !actual.has(id));
  if (missing.length) throw new Error('ID backlog belum dipetakan: ' + missing.join(', '));
  if (points !== groups.Total[0] - groups.Total[5]) throw new Error('Jumlah poin tersisa tidak cocok');
  return { criteria: actual.size, points, lanes: Object.fromEntries(lanes) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const path = process.argv[2] ?? new URL('../../docs/V1_V3_ACCEPTANCE_MATRIX.md', import.meta.url);
    const document = readFileSync(path, 'utf8');
    const { Total: [total, full, partial, open, blocked, points, percent] } = verifyAcceptanceMatrix(document);
    process.stdout.write(total + ' kriteria; ' + full + ' selesai, ' + partial + ' parsial, ' + open +
      ' belum, ' + blocked + ' terblokir; ' + points + '/' + total + ' (' + percent + '%)\n');
    if (!process.argv[2] || process.argv[3]) {
      const backlog = process.argv[3] ?? new URL('../../docs/V1_V3_ACCEPTANCE_BACKLOG_2026-12-20.md', import.meta.url);
      const remaining = verifyAcceptanceBacklog(document, readFileSync(backlog, 'utf8'));
      process.stdout.write(remaining.criteria + ' ID tersisa dipetakan; ' + remaining.points + ' poin.\n');
    }
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
