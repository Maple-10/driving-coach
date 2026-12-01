import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectHeadChecks, detectManeuvers, detectStops, findMissedChecks,
  yawFromLandmarks, horizontalShift, motionScore,
} from '../lib/analysis.js';

const STEP = 0.25;
const times = (secs) => Array.from({ length: Math.round(secs / STEP) }, (_, i) => +(i * STEP).toFixed(2));

test('yaw is 0 when the nose is centred and grows as it moves toward an edge', () => {
  const lm = []; lm[234] = { x: 0.3 }; lm[454] = { x: 0.7 };
  lm[1] = { x: 0.5 }; assert.ok(Math.abs(yawFromLandmarks(lm)) < 1e-9);
  lm[1] = { x: 0.6 }; assert.ok(yawFromLandmarks(lm) > 40);
});

test('head checks: a turn away from the normal position, and a face lost mid-turn', () => {
  const driver = times(20).map((t) => ({ t, yaw: 10 })); // phone off to the side: normal yaw is 10
  for (const s of driver) if (s.t >= 5 && s.t < 6) s.yaw = 55;        // clear head turn
  for (const s of driver) if (s.t >= 12 && s.t < 12.5) s.yaw = 30;    // starting to turn...
  for (const s of driver) if (s.t >= 12.5 && s.t < 13.5) s.yaw = null; // ...face leaves the picture
  const checks = detectHeadChecks(driver);
  assert.equal(checks.length, 2);
  assert.equal(checks[0].start, 5);
  assert.equal(checks[1].start, 12.5);
});

test('a face lost while looking straight ahead is not a head check', () => {
  const driver = times(10).map((t) => ({ t, yaw: (t >= 4 && t < 5) ? null : 0 }));
  assert.equal(detectHeadChecks(driver).length, 0);
});

test('turns and lane changes are found from the sideways slide of the road picture', () => {
  const road = times(40).map((t) => ({ t, motion: 20, shift: 0, stopSign: 0 }));
  for (const r of road) if (r.t >= 5 && r.t < 8) r.shift = 5;          // 12 samples * 5 = 60 -> turn right
  for (const r of road) if (r.t >= 20 && r.t < 21.5) r.shift = -2;     // drift left...
  for (const r of road) if (r.t >= 22 && r.t < 23.5) r.shift = 2;      // ...and back = lane change
  const m = detectManeuvers(road);
  assert.deepEqual(m.map((x) => [x.kind, x.direction]), [['turn', 'right'], ['lane', 'left']]);
});

test('a manoeuvre with a head check shortly before is fine, one without is flagged', () => {
  const res = findMissedChecks([{ t: 10, kind: 'turn' }, { t: 30, kind: 'lane' }], [{ start: 7, end: 7.5 }]);
  assert.equal(res[0].checked, true);
  assert.equal(res[1].checked, false);
});

test('stop signs: full stop vs rolling stop', () => {
  const road = times(60).map((t) => ({ t, motion: 20, shift: 0, stopSign: 0 }));
  // sign 1 at 10-13 s, car stops for 2 s at 13-15
  for (const r of road) if (r.t >= 10 && r.t < 13) r.stopSign = 0.8;
  for (const r of road) if (r.t >= 13 && r.t < 15) r.motion = 1;
  // sign 2 at 40-43 s, car only slows to 40% of normal
  for (const r of road) if (r.t >= 40 && r.t < 43) r.stopSign = 0.7;
  for (const r of road) if (r.t >= 42 && r.t < 44) r.motion = 8;
  const stops = detectStops(road);
  assert.equal(stops.length, 2);
  assert.equal(stops[0].fullStop, true);
  assert.equal(stops[1].fullStop, false);
  assert.equal(stops[1].lowestMotionPct, 40);
});

test('a single stray stop-sign detection is ignored', () => {
  const road = times(20).map((t) => ({ t, motion: 20, shift: 0, stopSign: t === 5 ? 0.9 : 0 }));
  assert.equal(detectStops(road).length, 0);
});

test('image helpers: sideways shift and motion', () => {
  const w = 40, h = 20;
  const a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    a[y * w + x] = (x * 37 + y * 11) % 97;
    b[y * w + x] = ((x + 3) * 37 + y * 11) % 97; // b(x) = a(x+3): scene slid left by 3
  }
  assert.equal(horizontalShift(a, b, w, h), 3);
  assert.equal(motionScore(a, a, w, h), 0);
  assert.ok(motionScore(a, b, w, h) > 0);
});
