import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const app = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', app), 'utf8');
const core = [...sw.match(/const CORE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('every file the offline cache lists exists', () => {
  for (const f of core) if (f !== './') assert.ok(existsSync(new URL(f, app)), `${f} is in sw.js CORE but missing`);
});

test('every script the app loads is in the offline cache, so it opens with no signal', () => {
  const libs = [
    ...readdirSync(new URL('lib/', app)).filter((f) => f.endsWith('.js')).map((f) => `./lib/${f}`),
    ...readdirSync(new URL('lib/capture/', app)).filter((f) => f.endsWith('.js')).map((f) => `./lib/capture/${f}`),
    ...readdirSync(new URL('lib/i18n/', app)).filter((f) => f.endsWith('.js')).map((f) => `./lib/i18n/${f}`),
  ];
  const missing = libs.filter((f) => !core.includes(f));
  assert.deepEqual(missing, []);
});
