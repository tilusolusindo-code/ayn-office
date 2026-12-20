import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { runSyntheticOcr } from './ocr-fixture.mjs';

test('real local Poppler and Tesseract agree on the generated content and emit provenance', () => {
  const result = runSyntheticOcr();
  const expected = 'AYN OFFICE SYNTHETIC\nFIXTURE ID: OCR-001\nVERSION: 1';
  assert.equal(result.status, 'synthetic_rehearsal_pass');
  assert.equal(result.mode, 'local_fixture_only');
  assert.equal(result.pages, 1);
  assert.equal(result.text.pdf, expected);
  assert.equal(result.text.imageOcr, expected);
  assert.match(result.provenance.pdfSha256, /^[a-f0-9]{64}$/);
  assert.match(result.provenance.rasterSha256, /^[a-f0-9]{64}$/);
  assert.notEqual(result.provenance.pdfSha256, result.provenance.rasterSha256);
  assert.match(result.provenance.pdfTextEngine, /^pdftotext version /);
  assert.match(result.provenance.imageOcrEngine, /^tesseract /);
  assert.equal(result.provenance.language, 'eng');
});

test('module and CLI refuse arbitrary inputs instead of opening a path or remote data', () => {
  for (const input of [Buffer.from('example'), '/nosuch/private.pdf', { url: 'https://example.invalid/a.png' }]) {
    assert.throws(() => runSyntheticOcr(input), /synthetic_fixture_only/);
  }
  const script = fileURLToPath(new URL('./ocr-fixture.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '/nosuch/private.pdf'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), 'synthetic_fixture_only');
});
