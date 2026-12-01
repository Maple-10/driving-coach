import test from 'node:test';
import assert from 'node:assert/strict';
import { mockVerdict, skillStreaks, earnedBadges, newBadgesFor, troubleSpots, metres, daysUntil, drivesNearCentre } from '../lib/practice.js';
import { placeEvents } from '../lib/coach.js';

let n = 0;
const ev = (skill, ok, extra = {}) => ({ id: n++, t: n * 10, skill, ok, ...extra });
const drive = (createdAt, events, extra = {}) => ({
  id: `d${createdAt}`, createdAt, status: 'done', durationSec: 1300,
  report: { events: events.map((e, i) => ({ ...e, id: i })), fixes: events.some((e) => !e.ok) ? [{}] : [], counts: countsOf(events) }, ...extra,
});
function countsOf(events) {
  const c = {};
  for (const e of events) { const s = (c[e.skill] ||= { total: 0, missed: 0 }); s.total++; if (!e.ok) s.missed++; }
  return c;
}

test('mock test: clean 20 minute drive passes', () => {
  const r = { events: [ev('check-turn', true), ev('stop', true), ev('check-lane', true)] };
  const v = mockVerdict(r, 1250);
  assert.equal(v.result, 'pass');
  assert.equal(v.marks, 0);
});

test('mock test: one rolling stop fails, with the mark linked to its moment', () => {
  const r = { events: [ev('check-turn', true), ev('stop', false), ev('check-lane', true)] };
  const v = mockVerdict(r, 1250);
  assert.equal(v.result, 'fail');
  assert.deepEqual(v.reasons, [{ key: 'rolling', n: 1 }]);
  assert.equal(v.rows.find((x) => x.id === 'stops').markIds.length, 1);
});

test('mock test: 2 missed shoulder checks still passes, 3 fails', () => {
  const two = { events: [ev('check-turn', false), ev('check-lane', false), ev('stop', true)] };
  assert.equal(mockVerdict(two, 1250).result, 'pass');
  const three = { events: [ev('check-turn', false), ev('check-lane', false), ev('check-turn', false)] };
  const v = mockVerdict(three, 1250);
  assert.equal(v.result, 'fail');
  assert.deepEqual(v.reasons, [{ key: 'checks', n: 3 }]);
});

test('mock test: too short or too few moments is incomplete, but a fail still fails', () => {
  assert.equal(mockVerdict({ events: [ev('stop', true), ev('stop', true), ev('stop', true)] }, 300).result, 'incomplete');
  assert.equal(mockVerdict({ events: [ev('stop', true)] }, 1300).result, 'incomplete');
  assert.equal(mockVerdict({ events: [ev('stop', false)] }, 300).result, 'fail');
});

test('skill streaks count in order across drives and reset on a miss', () => {
  const drives = [
    drive(2, [ev('check-turn', true), ev('stop', true)]),
    drive(1, [ev('check-turn', true), ev('check-lane', false), ev('check-turn', true), ev('stop', true)]),
  ];
  const s = skillStreaks(drives);
  assert.deepEqual(s.checks, { current: 2, best: 2 });
  assert.deepEqual(s.stops, { current: 2, best: 2 });
});

test('streaks ignore drives that are not checked yet', () => {
  const s = skillStreaks([{ id: 'x', createdAt: 1, status: 'analysing' }]);
  assert.equal(s.checks.current, 0);
});

test('badges: first, clean, 10 checks in a row, mock passes', () => {
  const tenChecks = Array.from({ length: 10 }, () => ev('check-turn', true));
  const mock = (t) => drive(t, [ev('check-turn', true), ev('stop', true), ev('check-lane', true)], { mode: 'mock' });
  const drives = [drive(1, tenChecks), mock(2), mock(3), mock(4)];
  const got = earnedBadges(drives);
  for (const id of ['first', 'clean', 'checks10', 'mock', 'mock3']) assert.ok(got.has(id), id);
  assert.ok(!got.has('stops10'));
});

test('badges: a failed mock breaks the run of 3', () => {
  const pass = (t) => drive(t, [ev('check-turn', true), ev('stop', true), ev('check-lane', true)], { mode: 'mock' });
  const fail = (t) => drive(t, [ev('stop', false), ev('stop', true), ev('stop', true)], { mode: 'mock' });
  assert.ok(!earnedBadges([pass(1), pass(2), fail(3), pass(4)]).has('mock3'));
});

test('new badges are only the ones this drive earned', () => {
  const a = drive(1, [ev('stop', true)]);
  const b = drive(2, [ev('stop', true), ev('check-turn', true), ev('check-lane', true)]);
  assert.deepEqual(newBadgesFor(a, [a, b]).map((x) => x.id), ['first']);
  assert.deepEqual(newBadgesFor(b, [a, b]).map((x) => x.id), ['clean']);
});

test('trouble spots: same corner missed twice across drives, ignoring one-offs', () => {
  const corner = { lat: 43.7001, lng: -79.4001 };
  const near = { lat: 43.7003, lng: -79.4002 }; // ~25 m away
  const far = { lat: 43.71, lng: -79.41 };
  const drives = [
    drive(1, [ev('stop', false, corner), ev('check-turn', false, far)]),
    drive(2, [ev('stop', false, near), ev('stop', true, corner)]),
  ];
  const spots = troubleSpots(drives, { centre: { lat: 43.7001, lng: -79.4101 } });
  assert.equal(spots.length, 1);
  assert.equal(spots[0].missed, 2);
  assert.equal(spots[0].total, 3);
  assert.equal(spots[0].skill, 'stop');
  assert.ok(spots[0].fromCentre > 750 && spots[0].fromCentre < 850, String(spots[0].fromCentre));
});

test('events get the position of the nearest GPS fix within 3 s', () => {
  const placed = placeEvents([{ t: 10 }, { t: 50 }], [{ t: 9, lat: 43.123456, lng: -79.5 }, { t: 11.5, lat: 43.2, lng: -79.6 }]);
  assert.deepEqual([placed[0].lat, placed[0].lng], [43.1235, -79.5]);
  assert.equal(placed[1].lat, undefined);
});

test('metres and days until', () => {
  assert.ok(Math.abs(metres({ lat: 43.65, lng: -79.38 }, { lat: 43.6509, lng: -79.38 }) - 100) < 1);
  const now = new Date('2026-12-01T15:00:00').getTime();
  assert.equal(daysUntil('2026-12-01', now), 0);
  assert.equal(daysUntil('2026-12-15', now), 14);
  assert.equal(daysUntil('', now), null);
});

test('drives near the test centre', () => {
  const c = { lat: 43.7, lng: -79.4 };
  const drives = [drive(1, [ev('stop', true, { lat: 43.71, lng: -79.4 })]), drive(2, [ev('stop', true, { lat: 44.5, lng: -79.4 })])];
  assert.equal(drivesNearCentre(drives, c), 1);
});

import { createTest, yawOf } from '../lib/shouldertest.js';
import { todaysFocus, readyVerdict, fixedSpots, spotsFixedBy } from '../lib/practice.js';
import { readiness } from '../lib/coach.js';

test('shoulder-check test: settle, one side, centre, other side', () => {
  const tt = createTest();
  for (let i = 0; i < 8; i++) tt.feed(10 + (i % 2)); // phone off to one side: straight ahead reads ~10
  assert.equal(tt.state.step, 'first');
  tt.feed(25); assert.equal(tt.state.step, 'first'); // a small glance is not a check
  tt.feed(45); assert.equal(tt.state.step, 'centre');
  tt.feed(30); assert.equal(tt.state.step, 'centre');
  tt.feed(12); assert.equal(tt.state.step, 'second');
  tt.feed(50); assert.equal(tt.state.step, 'second'); // same side again doesn't count
  tt.feed(11); tt.feed(-25); assert.equal(tt.state.step, 'done');
});

test('shoulder-check test: turning out of view counts, losing the face while looking ahead does not', () => {
  const tt = createTest();
  for (let i = 0; i < 8; i++) tt.feed(0);
  tt.feed(null); assert.equal(tt.state.step, 'first');
  tt.feed(18); tt.feed(null); assert.equal(tt.state.step, 'centre');
});

test('yaw is 0 facing the camera and grows as the nose moves to one edge', () => {
  const lm = []; lm[1] = { x: 0.5 }; lm[234] = { x: 0.3 }; lm[454] = { x: 0.7 };
  assert.equal(Math.round(yawOf(lm)), 0);
  lm[1] = { x: 0.6 }; assert.equal(Math.round(yawOf(lm)), 45);
  assert.equal(yawOf([]), null);
});

test('a trouble spot becomes fixed after two right in a row, and the fixing drive is known', () => {
  const c = { lat: 43.7, lng: -79.4 };
  const a = drive(1, [ev('stop', false, c)]), b = drive(2, [ev('stop', false, c)]);
  const d3 = drive(3, [ev('stop', true, c)]), d4 = drive(4, [ev('stop', true, c)]);
  assert.equal(troubleSpots([a, b, d3]).length, 1);
  assert.equal(fixedSpots([a, b, d3]).length, 0);
  assert.equal(troubleSpots([a, b, d3, d4]).length, 0);
  assert.equal(fixedSpots([a, b, d3, d4]).length, 1);
  assert.equal(spotsFixedBy(d4, [a, b, d3, d4]).length, 1);
  assert.equal(spotsFixedBy(d3, [a, b, d3, d4]).length, 0);
  // a miss after being fixed makes it trouble again
  const d5 = drive(5, [ev('stop', false, c)]);
  assert.equal(troubleSpots([a, b, d3, d4, d5]).length, 1);
});

test("today's focus: trouble corner first, then weakest skill, then a mock if the test is near", () => {
  const c = { lat: 43.7, lng: -79.4 };
  const spotty = [drive(1, [ev('stop', false, c)]), drive(2, [ev('stop', false, c), ev('check-turn', false)])];
  assert.deepEqual(todaysFocus(spotty, readiness(spotty)), { kind: 'spot', skill: 'stop', spots: 1 });
  const weak = [drive(1, [ev('check-turn', false), ev('check-turn', true), ev('stop', true)])];
  assert.equal(todaysFocus(weak, readiness(weak)).kind, 'skill');
  assert.equal(todaysFocus(weak, readiness(weak)).skill, 'check-turn');
  const clean = [drive(1, Array.from({ length: 4 }, () => ev('check-turn', true)).concat([ev('stop', true), ev('stop', true), ev('stop', true), ev('check-lane', true), ev('check-lane', true), ev('check-lane', true)]))];
  assert.deepEqual(todaysFocus(clean, readiness(clean), { daysToTest: 10 }), { kind: 'mock' });
  assert.equal(todaysFocus(clean, readiness(clean), { daysToTest: 60 }), null);
  assert.equal(todaysFocus([], readiness([])), null);
});

test('ready verdict needs every line: readiness, 2 mock passes in a row, no trouble spots, every skill marked Ready', () => {
  const full = () => [...Array(3)].flatMap(() => [ev('check-turn', true), ev('check-lane', true), ev('stop', true)]);
  const m = (t, events) => drive(t, events, { mode: 'mock' });
  const ok = [m(1, full()), m(2, full())];
  const v = readyVerdict(ok, readiness(ok));
  assert.equal(v.ready, true, JSON.stringify(v.items));
  const one = [m(1, full())];
  assert.equal(readyVerdict(one, readiness(one)).items.find((i) => i.key === 'mocks').ok, false);
  assert.equal(readyVerdict([], readiness([])).ready, false);
  // 85%+ overall is not enough while one skill still says "Practise".
  const weak = { ...readiness(ok), percent: 90 };
  weak.items = weak.items.map((i) => (i.skill === 'stop' ? { ...i, status: 'practise' } : i));
  const w = readyVerdict(ok, weak);
  assert.equal(w.ready, false);
  assert.deepEqual(w.items.find((i) => i.key === 'skills'), { key: 'skills', ok: false, value: 1 });
  // Skills the coach couldn't measure on these drives don't block a yes.
  const older = readiness(ok);
  older.items = [...older.items, { skill: 'signal', status: 'not-checked' }];
  assert.equal(readyVerdict(ok, older).ready, true);
  assert.equal(todaysFocus(ok, older, { daysToTest: 60 }), null);
});
