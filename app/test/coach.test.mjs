import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, readiness, readinessLine } from '../lib/coach.js';
import { detectTurnsFromHeading, detectStops, attachSpeed, distanceKm } from '../lib/analysis.js';

const STEP = 0.25;
const times = (secs) => Array.from({ length: Math.round(secs / STEP) }, (_, i) => +(i * STEP).toFixed(2));

test('GPS heading finds a right turn and ignores heading noise while stopped', () => {
  const gps = [];
  for (let t = 0; t < 30; t++) {
    let heading = 0;
    if (t >= 10 && t < 16) heading = (t - 10) * 15; // 0 -> 75 deg over 5 s
    if (t >= 16) heading = 90;
    gps.push({ t, speed: 30, heading });
  }
  gps.push({ t: 40, speed: 0, heading: 200 }, { t: 41, speed: 0, heading: 10 });
  const turns = detectTurnsFromHeading(gps);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].direction, 'right');
  assert.equal(turns[0].t, 10); // when the heading starts to change, not before
});

test('stop check prefers GPS speed: a slow roll at 6 km/h is a rolling stop', () => {
  const road = times(30).map((t) => ({ t, motion: 20, shift: 0, stopSign: t >= 10 && t < 13 ? 0.8 : 0 }));
  // the picture looks still (motion 1) but GPS says the car is creeping
  for (const r of road) if (r.t >= 12 && r.t < 15) r.motion = 1;
  const gps = times(30).map((t) => ({ t, speed: t >= 12 && t < 15 ? 6 : 40 }));
  const stops = detectStops(attachSpeed(road, gps));
  assert.equal(stops[0].fullStop, false);
  assert.equal(stops[0].lowestKmh, 6);
});

test('distance skips poor fixes', () => {
  const gps = [
    { t: 0, lat: 43.65, lng: -79.38, acc: 5 },
    { t: 1, lat: 43.6509, lng: -79.38, acc: 5 },   // ~100 m north
    { t: 2, lat: 44.0, lng: -79.38, acc: 500 },    // bad fix, ignored
  ];
  assert.ok(Math.abs(distanceKm(gps) - 0.1) < 0.005);
});

function sampleDrive({ missLane = 0, lanes = 0, rolling = 0, stops = 0 }) {
  // Build findings-like samples: lanes via picture slide, stops via motion.
  const secs = 60 + (lanes + stops) * 30;
  const road = times(secs).map((t) => ({ t, motion: 20, shift: 0, stopSign: 0 }));
  const driver = times(secs).map((t) => ({ t, yaw: 0 }));
  let at = 20;
  for (let i = 0; i < lanes; i++, at += 30) {
    for (const r of road) if (r.t >= at && r.t < at + 1.5) r.shift = -2;
    for (const r of road) if (r.t >= at + 2 && r.t < at + 3.5) r.shift = 2;
    if (i >= missLane) for (const d of driver) if (d.t >= at - 3 && d.t < at - 2) d.yaw = 60;
  }
  for (let i = 0; i < stops; i++, at += 30) {
    for (const r of road) if (r.t >= at && r.t < at + 3) r.stopSign = 0.8;
    const still = i < rolling ? 10 : 1;
    for (const r of road) if (r.t >= at + 3 && r.t < at + 5) r.motion = still;
  }
  return { road, driver, gps: null, manual: [] };
}

test('report: score, top fixes ordered by cost, and what went well', () => {
  const rep = buildReport(sampleDrive({ lanes: 3, missLane: 1, stops: 2, rolling: 1 }));
  assert.equal(rep.events.length, 5);
  assert.equal(rep.score, 100 - 6 - 10);
  assert.deepEqual(rep.fixes.map((f) => f.skill), ['stop', 'check-lane']);
  assert.match(rep.fixes[1].summary, /Missed on 1 of 3 lane changes/);
  assert.equal(rep.wentWell.length, 0);
});

test('a clean drive has no fixes and says what went well', () => {
  const rep = buildReport(sampleDrive({ lanes: 2, missLane: 0, stops: 1 }));
  assert.equal(rep.score, 100);
  assert.equal(rep.fixes.length, 0);
  assert.equal(rep.wentWell.length, 2);
});

test('a road-only drive still checks stops but not shoulder checks', () => {
  const s = sampleDrive({ lanes: 2, stops: 1, rolling: 1 });
  s.driver = null;
  const rep = buildReport(s);
  assert.equal(rep.hasDriver, false);
  assert.deepEqual(rep.events.map((e) => e.skill), ['stop']);
});

test('readiness: needs a few attempts before a skill reads as ready', () => {
  const d = (createdAt, counts) => ({ createdAt, report: { counts } });
  const r1 = readiness([d(1, { stop: { total: 1, missed: 0 } })]);
  assert.equal(r1.items.find((i) => i.id === 'stops').status, 'practise');
  assert.ok(r1.percent < 20);

  const r2 = readiness([
    d(1, { stop: { total: 2, missed: 0 }, 'check-lane': { total: 4, missed: 2 }, 'check-turn': { total: 5, missed: 0 } }),
    d(2, { stop: { total: 2, missed: 0 }, 'check-lane': { total: 2, missed: 0 } }),
  ]);
  const by = Object.fromEntries(r2.items.map((i) => [i.id, i]));
  assert.equal(by.stops.status, 'ready');
  assert.equal(by.turns.status, 'ready');
  assert.equal(by.lanes.status, 'practise');
  assert.equal(by.parallel.status, 'not-checked');
  assert.equal(r2.weakest.id, 'lanes');
  assert.match(readinessLine(r2), /Lane changes are holding you back/);
});

test('readiness with no drives', () => {
  const r = readiness([]);
  assert.equal(r.percent, null);
  assert.match(readinessLine(r), /first drive/);
});
