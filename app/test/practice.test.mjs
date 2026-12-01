import test from 'node:test';
import assert from 'node:assert/strict';
import { mockVerdict, skillStreaks, earnedBadges, newBadgesFor, troubleSpots, metres, daysUntil, drivesNearCentre } from '../lib/practice.js';
import { placeEvents } from '../lib/coach.js';

let n = 0;
const ev = (skill, ok, extra = {}) => ({ id: n++, t: n * 10, skill, ok, ...extra });
const drive = (createdAt, events, extra = {}) => ({
  id: `d${createdAt}`, createdAt, status: 'done', durationSec: 1300,
  report: { events: events.map((e, i) => ({ ...e, id: i })), fixes: events.some((e) => !e.ok) ? [{}] : [] }, ...extra,
});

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
