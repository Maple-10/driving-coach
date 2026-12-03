import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, deleteDoc, collection, increment } from 'firebase/firestore';
import { summaryOf, partsOf } from '../../app/lib/cloud.js';
import { summarise, applyFeedback } from '../../app/lib/coach.js';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'dryv-rules-test', firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(() => env?.cleanup());

const drive = (id, extra = {}) => ({ id, createdAt: 1, durationSec: 600, source: 'app', mode: 'practice', status: 'done', report: { score: 90, events: [] }, hasVideoOnDevice: true, ...extra });
const part = (extra = {}) => ({ kind: 'gps', from: 0, version: 1, t: [0, 1], lat: [43, 43], lng: [-79, -79], acc: [5, 5], speed: [10, 11], heading: [0, 0], ...extra });
const note = (uid, extra = {}) => ({ uid, v: 'v13', at: 1, kind: 'error', msg: 'TypeError: x', stack: 'main.js:1:2', screen: 'home', lang: 'en', ua: 'Phone', native: false, ...extra });

test('own drive: write, read, delete', async () => {
  const db = env.authenticatedContext('alice').firestore();
  await assertSucceeds(setDoc(doc(db, 'users/alice/drives/d1'), drive('d1')));
  await assertSucceeds(getDoc(doc(db, 'users/alice/drives/d1')));
  await assertSucceeds(setDoc(doc(db, 'users/alice/drives/d1/parts/0'), part()));
  await assertSucceeds(setDoc(doc(db, 'users/alice/drives/d1/parts/1'), part({ kind: 'road', t: [0], motion: [1], shift: [0], stopSign: [0], lat: null })));
  await assertSucceeds(deleteDoc(doc(db, 'users/alice/drives/d1/parts/0')));
  await assertSucceeds(deleteDoc(doc(db, 'users/alice/drives/d1')));
});

test("someone else's drive: no read, no write", async () => {
  const bob = env.authenticatedContext('bob').firestore();
  await assertFails(setDoc(doc(bob, 'users/alice/drives/d2'), drive('d2')));
  await assertFails(getDoc(doc(bob, 'users/alice/drives/d1')));
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(setDoc(doc(anon, 'users/alice/drives/d3'), drive('d3')));
});

test('junk is refused: extra fields, wrong id, wrong types, too many samples', async () => {
  const db = env.authenticatedContext('alice').firestore();
  await assertFails(setDoc(doc(db, 'users/alice/drives/d4'), drive('d4', { junk: 'x'.repeat(1000) })));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d5'), drive('other')));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d6'), drive('d6', { createdAt: 'yesterday' })));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d7'), drive('d7', { source: 'x'.repeat(50) })));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d8'), drive('d8', { report: 'not a map' })));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d1/parts/0'), part({ kind: 'video' })));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d1/parts/abc'), part()));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d1/parts/1234'), part()));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d1/parts/0'), part({ picture: 'data' })));
  await assertFails(setDoc(doc(db, 'users/alice/drives/d1/parts/0'), part({ t: Array.from({ length: 2501 }, (_, i) => i) })));
  await assertSucceeds(setDoc(doc(db, 'users/alice/drives/d9'), drive('d9', { durationSec: null, report: null })));
});

test('error notes: signed-in people can add their own, nobody can read them', async () => {
  const db = env.authenticatedContext('alice').firestore();
  await assertSucceeds(setDoc(doc(collection(db, 'errors')), note('alice')));
  await assertSucceeds(setDoc(doc(collection(db, 'errors')), note('alice', { lang: null })));
  await assertFails(setDoc(doc(collection(db, 'errors')), note('bob')));
  await assertFails(setDoc(doc(collection(db, 'errors')), note('alice', { msg: 'x'.repeat(301) })));
  await assertFails(setDoc(doc(collection(db, 'errors')), note('alice', { gps: [43, -79] })));
  await assertFails(setDoc(doc(collection(env.unauthenticatedContext().firestore(), 'errors')), note('alice')));
  await assertFails(getDoc(doc(db, 'errors/x')));
});

test("the app's real sync data passes: a drive with answers, and its measurement pieces", async () => {
  const db = env.authenticatedContext('alice').firestore();
  const events = [{ id: 0, t: 5, kind: 'stop', skill: 'stop', ok: false, kmh: 8, lat: 43.6, lng: -79.4, parts: [{ skill: 'stop', ok: false }] }];
  const report = applyFeedback({ ...summarise(events, [{ skill: 'speed', ok: true }]), hasDriver: true, unsure: [], quality: { gps: true }, km: 2.5, durationSec: 300 }, { 0: 'wrong' });
  const t = Array.from({ length: 3000 }, (_, i) => i * 0.25);
  const d = { id: 'real1', createdAt: Date.now(), durationSec: 750, source: 'recorded', mode: 'practice', status: 'done', report,
    samples: { road: t.map((x) => ({ t: x, motion: 2, shift: 0, stopSign: 0 })), driver: t.map((x) => ({ t: x, yaw: null })) },
    gps: t.slice(0, 750).map((x) => ({ t: x, lat: 43.6, lng: -79.4, acc: 4, speed: 30, heading: 90 })) };
  await assertSucceeds(setDoc(doc(db, 'users/alice/drives/real1'), summaryOf(d)));
  const parts = partsOf(d);
  assert.equal(parts.length, 5);
  for (const [n, p] of parts.entries()) await assertSucceeds(setDoc(doc(db, `users/alice/drives/real1/parts/${n}`), { ...p, version: 1 }));
});

test('free drives counter: only goes up by one, only your own', async () => {
  const db = env.authenticatedContext('carol').firestore();
  await assertFails(setDoc(doc(db, 'users/carol'), { drivesUsed: 0 }));
  await assertSucceeds(setDoc(doc(db, 'users/carol'), { drivesUsed: increment(1) }, { merge: true }));
  await assertSucceeds(setDoc(doc(db, 'users/carol'), { drivesUsed: increment(1) }, { merge: true }));
  assert.equal((await getDoc(doc(db, 'users/carol'))).data().drivesUsed, 2);
  await assertFails(setDoc(doc(db, 'users/carol'), { drivesUsed: 1 }));
  await assertFails(setDoc(doc(db, 'users/carol'), { drivesUsed: increment(-1) }, { merge: true }));
  await assertFails(setDoc(doc(db, 'users/carol'), { drivesUsed: increment(5) }, { merge: true }));
  await assertFails(setDoc(doc(db, 'users/carol'), { drivesUsed: increment(1), hasPass: true }, { merge: true }));
  const bob = env.authenticatedContext('bob').firestore();
  await assertFails(getDoc(doc(bob, 'users/carol')));
  await assertFails(setDoc(doc(bob, 'users/carol'), { drivesUsed: increment(1) }, { merge: true }));
});

test('purchase records: the app can neither read nor write them', async () => {
  const db = env.authenticatedContext('carol').firestore();
  await assertFails(getDoc(doc(db, 'customers/carol')));
  await assertFails(setDoc(doc(db, 'customers/carol'), { entitlements: { test_pass: {} } }));
  await assertFails(setDoc(doc(db, 'revenuecat_events/e1'), { type: 'NON_RENEWING_PURCHASE' }));
});
