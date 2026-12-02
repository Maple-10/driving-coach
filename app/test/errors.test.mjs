import test from 'node:test';
import assert from 'node:assert/strict';
import { scrub, errorNote, createReporter, LIMITS } from '../lib/errors.js';
import { APP_VERSION } from '../lib/version.js';
import { readFileSync } from 'node:fs';

test('error notes never carry emails, links, ids or drive details', () => {
  const s = scrub('Failed for jo.doe+1@gmail.com at https://dryv.ca/lib/engine.js?v=2:10:5 blob:https://dryv.ca/1234-abcd drive k3j4h5g6f7d8s9a0q1w2', 500);
  assert.ok(!s.includes('@'));
  assert.ok(!s.includes('dryv.ca'));
  assert.ok(s.includes('engine.js:10:5'));
  assert.ok(s.includes('[link]'));
  assert.ok(s.includes('[id]'));
  assert.equal(scrub('x'.repeat(400), 300).length, 300);
});

test('a note says where and which version, and nothing about the drive', () => {
  const err = new TypeError('Cannot read properties of undefined');
  const n = errorNote(err, { hash: '#/replay/abc123def456ghi789/2', lang: 'fr', ua: 'Phone', now: 7 });
  assert.equal(n.v, APP_VERSION);
  assert.equal(n.screen, 'replay');
  assert.equal(n.msg, 'TypeError: Cannot read properties of undefined');
  assert.deepEqual(Object.keys(n).sort(), ['at', 'kind', 'lang', 'msg', 'native', 'screen', 'stack', 'ua', 'v']);
  assert.equal(errorNote('plain text').msg, 'plain text');
  assert.equal(errorNote({ weird: 1 }).msg, '{"weird":1}');
});

test('at most 5 notes a session, no repeats, and junk errors are skipped', async () => {
  const got = [];
  const report = createReporter(async (n) => got.push(n));
  assert.equal(await report(new Error('same')), true);
  assert.equal(await report(new Error('same')), false);
  assert.equal(await report(new Error('ResizeObserver loop limit exceeded')), false);
  for (let i = 0; i < 10; i++) await report(new Error(`e${i}`));
  assert.equal(got.length, LIMITS.perSession);
});

test('a failing send never throws into the app', async () => {
  const report = createReporter(async () => { throw new Error('offline'); });
  assert.equal(await report(new Error('x')), false);
});

test('app version matches the offline cache version in sw.js', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.equal(sw.match(/const VERSION = '([^']+)'/)[1], APP_VERSION);
});
