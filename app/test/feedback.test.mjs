import test from 'node:test';
import assert from 'node:assert/strict';
import { summarise, applyFeedback, drivePartsFromCounts, readiness } from '../lib/coach.js';
import { skillStreaks, mockVerdict } from '../lib/practice.js';

// A small full-engine style report: two lane changes (one missed shoulder
// check), one rolling stop, and a clean drive for speed.
function report() {
  const events = [
    { id: 0, t: 30, kind: 'lane', skill: 'check-lane', ok: false, parts: [{ skill: 'check-lane', ok: false }, { skill: 'signal', ok: true }] },
    { id: 1, t: 60, kind: 'stop', skill: 'stop', ok: false, kmh: 9, parts: [{ skill: 'stop', ok: false }] },
    { id: 2, t: 90, kind: 'lane', skill: 'check-lane', ok: true, parts: [{ skill: 'check-lane', ok: true }, { skill: 'signal', ok: true }] },
  ];
  return { ...summarise(events, [{ skill: 'speed', ok: true }]), hasDriver: true, km: 3 };
}

test('marking a mistake wrong takes it out of the score, the fixes and the counts', () => {
  const r = report();
  assert.equal(r.score, 100 - 6 - 10);
  assert.deepEqual(r.fixes.map((f) => f.skill), ['stop', 'check-lane']);
  const after = applyFeedback(r, { 1: 'wrong' });
  assert.equal(after.score, 100 - 6);
  assert.deepEqual(after.fixes.map((f) => f.skill), ['check-lane']);
  assert.equal(after.counts.stop, undefined);
  assert.deepEqual(after.counts.speed, { total: 1, missed: 0 }, 'whole-drive results are kept');
  assert.deepEqual(after.events.map((e) => e.id), [0, 2]);
  assert.deepEqual(after.dismissed.map((e) => e.id), [1]);
});

test('undo puts the moment back exactly, and "right" changes nothing but the mark', () => {
  const r = report();
  const wrong = applyFeedback(r, { 1: 'wrong' });
  const back = applyFeedback(wrong, {});
  assert.equal(back.score, r.score);
  assert.deepEqual(back.counts, r.counts);
  assert.deepEqual(back.events.map((e) => e.id), [0, 1, 2]);
  assert.deepEqual(back.dismissed, []);
  const right = applyFeedback(r, { 0: 'right' });
  assert.equal(right.score, r.score);
  assert.equal(right.events[0].verdict, 'right');
});

test('a good moment marked wrong also leaves the counts (we no longer trust it)', () => {
  const after = applyFeedback(report(), { 2: 'wrong' });
  assert.deepEqual(after.counts['check-lane'], { total: 1, missed: 1 });
  assert.deepEqual(after.counts.signal, { total: 1, missed: 0 });
});

test('readiness, streaks and the mock test ignore moments marked wrong', () => {
  const d = (rep) => ({ id: 'a', createdAt: 1, status: 'done', mode: 'mock', durationSec: 1200, report: rep });
  const before = report(), after = applyFeedback(before, { 1: 'wrong' });
  assert.equal(readiness([d(before)]).items.find((i) => i.id === 'stops').total, 1);
  assert.equal(readiness([d(after)]).items.find((i) => i.id === 'stops').status, 'not-seen');
  assert.equal(mockVerdict(before).reasons[0].key, 'rolling');
  assert.equal(mockVerdict(after).reasons.length, 0);
  assert.equal(skillStreaks([d(after)]).stops.best, 0);
});

test('reports made before driveParts existed: whole-drive results come from the counts', () => {
  const r = report();
  delete r.driveParts;
  assert.deepEqual(drivePartsFromCounts(r.counts, r.events), [{ skill: 'speed', ok: true }]);
  const after = applyFeedback(r, { 0: 'wrong' });
  assert.deepEqual(after.counts.speed, { total: 1, missed: 0 });
  assert.equal(after.score, 100 - 10);
});

test('a missed whole-drive result survives the round trip', () => {
  const counts = { following: { total: 2, missed: 1 } };
  const ev = [{ id: 0, skill: 'following', ok: false, parts: [{ skill: 'following', ok: false }] }];
  assert.deepEqual(drivePartsFromCounts(counts, ev), [{ skill: 'following', ok: true }]);
});
