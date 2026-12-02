import test from 'node:test';
import assert from 'node:assert/strict';
import { curves, threePointTurns, roadsideStops, throughIntersections, roadKind, stopsFromGps } from '../lib/capture/route.js';
import { fuseDrive } from '../lib/capture/fuse.js';
import { eventsFromFused } from '../lib/capture/events.js';
import { readiness, summarise, addRoadKinds } from '../lib/coach.js';
import { readyVerdict } from '../lib/practice.js';
import { tileKey } from '../lib/capture/gps.js';

// GPS once a second from a list of [seconds, km/h, heading] legs. Positions
// follow the heading and speed, starting in Toronto.
function drive(legs, start = { lat: 43.65, lng: -79.38 }) {
  const out = [];
  let t = 0, { lat, lng } = start, h = legs[0][2];
  for (const [secs, kmh, heading, turnPerSec = 0] of legs) {
    h = heading ?? h;
    for (let i = 0; i < secs; i++, t++) {
      out.push({ t, lat, lng, speed: kmh, heading: (h + 360) % 360, acc: 5 });
      const m = kmh / 3.6;
      lat += (m * Math.cos(h * Math.PI / 180)) / 111320;
      lng += (m * Math.sin(h * Math.PI / 180)) / (111320 * Math.cos(lat * Math.PI / 180));
      h += turnPerSec;
    }
  }
  return out;
}

test('a gentle curve at 50 km/h is fine; the same bend at 90 km/h is too fast', () => {
  const ok = curves(drive([[10, 50, 0], [8, 50, null, 6], [10, 50, null]]));
  assert.equal(ok.length, 1);
  assert.equal(ok[0].ok, true);
  const fast = curves(drive([[10, 90, 0], [6, 90, null, 12], [10, 90, null]]));
  assert.equal(fast.length, 1);
  assert.equal(fast[0].ok, false);
  assert.equal(fast[0].sure, true);
  assert.ok(fast[0].latG >= 0.4);
});

test('turns at an intersection (slow, tight) are not curves, and straight roads have none', () => {
  assert.equal(curves(drive([[10, 40, 0], [5, 15, null, 18], [10, 40, null]])).length, 0);
  assert.equal(curves(drive([[60, 60, 90]])).length, 0);
});

test('one noisy GPS heading cannot fail a curve', () => {
  const g = drive([[10, 50, 0], [8, 50, null, 6], [10, 50, null]]);
  g[13].heading = (g[13].heading + 40) % 360; // a single jump
  assert.ok(curves(g).every((c) => c.ok));
});

// A three-point turn: drive north, stop, pull forward left, stop, back up, stop, drive south.
const tpt = () => drive([[10, 30, 0], [3, 8, 0], [3, 0, 0], [4, 5, 270], [3, 0, 270], [3, 4, 45], [3, 0, 135], [4, 8, 180], [10, 30, 180]]);
const glance = (t, yaw) => ({ start: t, end: t + 0.8, yaw, zone: yaw > 0 ? 'right-shoulder' : 'left-shoulder', lost: false });
const faceSeen = (secs) => Array.from({ length: secs * 8 }, (_, i) => ({ t: i / 8, yaw: 0 }));

test('a three-point turn is found, and graded on looking around before each move', () => {
  const g = tpt();
  const stops = stopsFromGps(g);
  assert.ok(stops.length >= 3);
  const moveOffs = stops.filter((s) => s.start > 12).map((s) => s.end);
  const looked = threePointTurns(g, { driver: faceSeen(60), glances: moveOffs.map((t) => glance(t - 1.5, -60)), side: { confidence: 'high' } });
  assert.equal(looked.length, 1);
  assert.equal(looked[0].ok, true);
  const missed = threePointTurns(g, { driver: faceSeen(60), glances: moveOffs.slice(1).map((t) => glance(t - 1.5, -60)), side: { confidence: 'high' } });
  assert.equal(missed[0].ok, false);
  assert.equal(missed[0].sure, true);
  // no driver video: found, but not graded
  assert.equal(threePointTurns(g)[0].ok, null);
});

test('a U-turn (no stops) is not a three-point turn', () => {
  assert.equal(threePointTurns(drive([[10, 30, 0], [6, 12, null, 30], [10, 30, null]])).length, 0);
});

test('roadside stop: pull over right, wait, pull out left; a red light is not one', () => {
  const g = drive([[20, 40, 0], [10, 0, 0], [20, 40, 0]]);
  const into = { t: 15, kind: 'lane', direction: 'right', signal: true, shoulder: true, sure: { signal: true, shoulder: true } };
  const out = { t: 31, kind: 'lane', direction: 'left', signal: true, shoulder: false, sure: { signal: true, shoulder: true } };
  const r = roadsideStops(g, [into, out]);
  assert.equal(r.length, 1);
  assert.equal(r[0].ok, false, 'no shoulder check pulling out');
  assert.deepEqual(r[0].parts.find((p) => p.what === 'shoulder-out'), { what: 'shoulder-out', ok: false });
  assert.equal(roadsideStops(g, [into, { ...out, shoulder: true }])[0].ok, true);
  assert.equal(roadsideStops(g, []).length, 0, 'stopped in traffic');
  assert.equal(roadsideStops(g, [into, out], [{ t: 20 }]).length, 0, 'a stop sign');
});

test('intersections: looking both ways passes, no look at all fails, one way only is not called', () => {
  const g = drive([[40, 40, 0]]);
  const light = [[g[20].lat, g[20].lng]];
  const cams = (glances) => ({ driver: faceSeen(40), glances, side: { confidence: 'high' } });
  const both = throughIntersections(g, light, cams([{ start: 15, end: 16, yaw: -30, zone: 'left-mirror' }, { start: 17, end: 18, yaw: 30, zone: 'other' }]));
  assert.equal(both.length, 1);
  assert.equal(both[0].ok, true);
  const none = throughIntersections(g, light, cams([]));
  assert.equal(none[0].ok, false);
  assert.equal(none[0].sure, true);
  const one = throughIntersections(g, light, cams([{ start: 15, end: 16, yaw: -30, zone: 'left-mirror' }]));
  assert.equal(one[0].sure, false);
  assert.equal(throughIntersections(g, [[g[20].lat + 0.01, g[20].lng]], cams([])).length, 0, 'far from the light');
});

test('a turn at the lights is not "through the intersection"', () => {
  const g = drive([[20, 30, 0], [6, 15, null, 15], [20, 30, 90]]);
  assert.equal(throughIntersections(g, [[g[22].lat, g[22].lng]], {}).length, 0);
});

test('street kind: residential or business only when every nearby road agrees', () => {
  const fix = { lat: 43.65, lng: -79.38 };
  const road = (c, dLat = 0) => ({ s: 40, c, p: [[43.65 + dLat, -79.381], [43.65 + dLat, -79.379]] });
  const tiles = (ways) => ({ [tileKey(fix.lat, fix.lng)]: ways });
  assert.equal(roadKind(fix, tiles([road('r')])), 'r');
  assert.equal(roadKind(fix, tiles([road('b')])), 'b');
  assert.equal(roadKind(fix, tiles([road('r'), road('b', 0.0001)])), null, 'corner of two kinds');
  assert.equal(roadKind(fix, tiles([road(undefined)])), null);
  assert.equal(roadKind(fix, tiles([road('r', 0.001)])), null, '110 m away');
  // a moment on a residential street also counts toward that checklist item
  const [e] = addRoadKinds([{ id: 0, t: 1, skill: 'stop', ok: true, parts: [{ skill: 'stop', ok: true }] }], [{ t: 1, ...fix }], tiles([road('r')]));
  assert.deepEqual(e.parts.map((p) => p.skill), ['stop', 'residential']);
  const rep = summarise([e]);
  assert.equal(rep.score, 100);
  assert.deepEqual(rep.counts.residential, { total: 1, missed: 0 });
});

test('a fast curve becomes a fix; a clean one counts toward readiness', () => {
  const fused = fuseDrive({ road: [], gps: drive([[10, 90, 0], [6, 90, null, 12], [20, 50, null], [8, 50, null, 6], [10, 50, null]]) });
  const { events } = eventsFromFused(fused);
  const cs = events.filter((e) => e.kind === 'curve');
  assert.deepEqual(cs.map((e) => e.ok), [false, true]);
  const rep = summarise(events);
  assert.equal(rep.fixes[0].skill, 'curve');
  assert.equal(rep.fixes[0].title, 'Slow down before curves');
});

test('checklist items not seen yet (curves, three-point turns...) do not pull readiness down or block the verdict', () => {
  const ev = Array.from({ length: 3 }, (_, i) => ({ id: i, t: i * 10, skill: 'stop', ok: true, parts: [{ skill: 'stop', ok: true }] }));
  const d = { id: 'a', createdAt: 1, status: 'done', report: { ...summarise(ev), quality: { gps: true } } };
  const r = readiness([d]);
  // the 9 skills checked before stay in; the 6 route items only once seen
  assert.equal(r.measuredCount, 9);
  assert.equal(r.percent, Math.round(100 / 9));
  assert.equal(r.items.find((i) => i.id === 'curves').status, 'not-seen');
  assert.equal(r.items.find((i) => i.id === 'parallel').status, 'not-checked');
  const v = readyVerdict([d], r);
  assert.equal(v.items.find((i) => i.key === 'skills').value, 8, 'the 8 unseen original skills, not the route items');
  // once a curve has been seen it counts like any other skill
  const withCurve = { ...d, report: { ...summarise([...ev, { id: 3, t: 50, kind: 'curve', skill: 'curve', ok: true, parts: [{ skill: 'curve', ok: true }] }]), quality: { gps: true } } };
  assert.equal(readiness([withCurve]).measuredCount, 10);
});
