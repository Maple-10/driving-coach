// The built-in sample drive (sample/drive.json) must be exactly what the coach
// makes from tools/make-sample.mjs today, so it never shows stale results.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleDrive } from '../tools/make-sample.mjs';

test('sample drive file is up to date with the coach (rerun: node tools/make-sample.mjs)', () => {
  const saved = JSON.parse(readFileSync(new URL('../sample/drive.json', import.meta.url), 'utf8'));
  assert.deepEqual(saved, JSON.parse(JSON.stringify(sampleDrive())));
});

test('sample drive shows a score, three fixes and what went well', () => {
  const { report, durationSec } = sampleDrive();
  assert.equal(report.score, 78);
  assert.deepEqual(report.fixes.map((f) => f.skill), ['check-lane', 'signal', 'mirror']);
  assert.ok(report.wentWell.length >= 2);
  assert.ok(report.km > 2 && durationSec > 200);
});
