import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const paths = Object.freeze({
  pdftotext: '/usr/bin/pdftotext',
  pdftoppm: '/usr/bin/pdftoppm',
  tesseract: '/usr/bin/tesseract',
});
const lines = Object.freeze(['AYN OFFICE SYNTHETIC', 'FIXTURE ID: OCR-001', 'VERSION: 1']);
const env = Object.freeze({ LANG: 'C', LC_ALL: 'C', TZ: 'UTC', OMP_THREAD_LIMIT: '1' });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function makePdf() {
  const body = [
    'BT /F1 24 Tf 45 235 Td',
    ...lines.flatMap((line, index) => [index ? '0 -38 Td' : '', '(' + line + ') Tj']),
    'ET',
  ].filter(Boolean).join('\n') + '\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 450 310] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(body, 'ascii') + ' >>\nstream\n' + body + 'endstream',
  ];
  let source = '%PDF-1.4\n';
  const offsets = [];
  for (const [n, data] of objects.entries()) {
    offsets.push(Buffer.byteLength(source, 'ascii'));
    source += (n + 1) + ' 0 obj\n' + data + '\nendobj\n';
  }
  const xref = Buffer.byteLength(source, 'ascii');
  source += 'xref\n0 6\n0000000000 65535 f \n' +
    offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(source, 'ascii');
}

function run(tool, args, input) {
  if (input && input.length > 262_144) throw new Error('fixture_input_limit');
  const result = spawnSync(paths[tool], args, {
    input, env, shell: false, timeout: 5_000, killSignal: 'SIGKILL', maxBuffer: 262_144,
  });
  if (result.error?.code === 'ENOENT') throw new Error('fixture_engine_missing:' + tool);
  if (result.error || result.signal || result.status !== 0) throw new Error('fixture_engine_failed:' + tool);
  return result;
}

function verifiedText(bytes) {
  const text = bytes.toString('utf8').replace(/\r/g, '').split('\n').map(line => line.trim()).filter(Boolean).join('\n');
  // Check the entire extraction; do not let an empty or partial result masquerade as success.
  if (text !== lines.join('\n')) throw new Error('fixture_text_mismatch');
  return text;
}

function firstLine(bytes) {
  return bytes.toString('utf8').split(/\r?\n/, 1)[0].trim().slice(0, 120);
}

/**
 * Offline, generated-only smoke test. It is deliberately not a general OCR function:
 * no file path, URL, bytes, user options, downloaded model, uploads or application integration.
 */
export function runSyntheticOcr(...args) {
  if (args.length) throw new Error('synthetic_fixture_only');
  const pdf = makePdf();
  const direct = verifiedText(run('pdftotext', ['-layout', '-f', '1', '-l', '1', '-', '-'], pdf).stdout);
  const png = run('pdftoppm', ['-f', '1', '-l', '1', '-singlefile', '-r', '150', '-png', '-'], pdf).stdout;
  if (png.length < 8 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('fixture_raster_invalid');
  }
  const ocr = verifiedText(run('tesseract', ['stdin', 'stdout', '-l', 'eng', '--psm', '6'], png).stdout);
  const poppler = run('pdftotext', ['-v']);
  const tesseract = run('tesseract', ['--version']);
  return {
    status: 'synthetic_rehearsal_pass',
    mode: 'local_fixture_only',
    fixtureId: 'OCR-001',
    pages: 1,
    text: { pdf: direct, imageOcr: ocr },
    provenance: {
      generatedSource: 'builtin-pdf-v1',
      pdfSha256: sha256(pdf),
      rasterSha256: sha256(png),
      pdfTextEngine: firstLine(poppler.stderr.length ? poppler.stderr : poppler.stdout),
      imageOcrEngine: firstLine(tesseract.stdout),
      language: 'eng',
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const evidence = runSyntheticOcr(...process.argv.slice(2));
    process.stdout.write(JSON.stringify(evidence) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
