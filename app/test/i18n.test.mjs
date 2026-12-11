// Every language must have every string, with the same {placeholders}.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGS, t, setLang, pickLang } from '../lib/i18n.js';
import { G2_CHECKLIST, SKILL_COPY } from '../lib/coach.js';
import { BADGES } from '../lib/practice.js';
import { MISSED_KINDS } from '../lib/tester.js';

const here = new URL('..', import.meta.url);
// The app's screens and the install page (get.html) share the language files.
const src = ['main.js', 'get.js'].map((f) => readFileSync(new URL(f, here), 'utf8')).join('\n');

// Literal strings passed to t('…') or t("…") in the screens.
export function usedKeys() {
  const keys = new Set();
  const re = /\bt\(\s*(['"])((?:\\.|(?!\1).)*)\1/g;
  for (const m of src.matchAll(re)) keys.add(m[2].replace(/\\(['"\\])/g, '$1'));
  // Words that come from data rather than the screen code.
  for (const i of G2_CHECKLIST) keys.add(i.label);
  for (const c of Object.values(SKILL_COPY)) { keys.add(c.title); keys.add(c.tip); keys.add(c.why); }
  for (const b of BADGES) { keys.add(b.title); keys.add(b.how); }
  for (const m of MISSED_KINDS) keys.add(m.label);
  for (const l of ['Left and right turns', 'Lane changes', 'Stop signs']) keys.add(l);
  const cloud = readFileSync(new URL('lib/cloud.js', here), 'utf8');
  for (const m of cloud.matchAll(/return '((?:\\.|[^'])*)';/g)) keys.add(m[1].replace(/\\'/g, "'"));
  return keys;
}

const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('the screens use a sensible number of strings', () => {
  assert.ok(usedKeys().size > 200, String(usedKeys().size));
});

for (const l of LANGS.filter((x) => x.code !== 'en')) {
  test(`${l.name} has every string, with matching placeholders`, async () => {
    const dict = (await import(`../lib/i18n/${l.code}.js`)).default;
    const missing = [...usedKeys()].filter((k) => !(k in dict));
    assert.deepEqual(missing, [], `missing in ${l.code}`);
    const bad = Object.entries(dict).filter(([k, v]) => holes(k) !== holes(v) || !v.trim());
    assert.deepEqual(bad, [], `placeholder or empty problem in ${l.code}`);
    const unused = Object.keys(dict).filter((k) => !usedKeys().has(k));
    assert.deepEqual(unused, [], `unused strings in ${l.code}`);
  });
}

test('t fills placeholders and falls back to English', async () => {
  await setLang('en');
  assert.equal(t('G2 test in {n} days', { n: 5 }), 'G2 test in 5 days');
  await setLang('fr');
  assert.notEqual(t('Start a drive'), 'Start a drive');
  assert.equal(t('A string nobody translated'), 'A string nobody translated');
  await setLang('en');
});

test('picks the phone language when it is offered, else English', () => {
  assert.equal(pickLang(null, ['fr-CA', 'en']), 'fr');
  assert.equal(pickLang(null, ['de-DE']), 'en');
  assert.equal(pickLang('ar', ['fr-CA']), 'ar');
  assert.equal(pickLang('xx', ['zh-Hans-CN']), 'zh');
});
