// Unit tests for the capture engine (lib/capture). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { rng, renderRoad, simulateDriver, simulateRoute, simulateAudio } from './sim.mjs';
import { poseFromMatrix, matrixRows, eyesFromBlendshapes, yawFromLandmarks, driverSample } from '../lib/capture/headpose.js';
import { analyseGlances } from '../lib/capture/glance.js';
import { clickEnvelope, detectSignal, signalBetween } from '../lib/capture/signal.js';
import { findLanes, LaneTracker, laneChangesFromOffsets } from '../lib/capture/lanes.js';
import { leadVehicle, distanceM, gapSec, followingEpisodes } from '../lib/capture/headway.js';
import { turnsFromGyro, laneChangesFromGyro, gyroSignFromGps, yawRate } from '../lib/capture/imu.js';
import { fuseDrive } from '../lib/capture/fuse.js';
import { eventsFromFused } from '../lib/capture/events.js';
import { buildReport } from '../lib/coach.js';
import { speedAt } from '../lib/analysis.js';

const D = Math.PI / 180;

// R = Ry(yaw) Rx(pitch) Rz(roll), with a translation of 50 cm in front of the camera
function matrix(yaw, pitch, roll, colMajor = true) {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw * D), Math.sin(yaw * D), Math.cos(pitch * D), Math.sin(pitch * D), Math.cos(roll * D), Math.sin(roll * D)];
  const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  const Rx = [[1, 0, 0], [0, cp, -sp], [0, sp, cp]];
  const Rz = [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]];
  const mul = (A, B) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
  const R = mul(mul(Ry, Rx), Rz);
  const M = [[...R[0], 1.5], [...R[1], -2], [...R[2], -50], [0, 0, 0, 1]];
  const out = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out.push(colMajor ? M[j][i] : M[i][j]);
  return { data: out };
}

test('head pose: yaw, pitch and roll come back from the face matrix, either packing', () => {
  for (const colMajor of [true, false]) {
    for (const [y, p, r] of [[0, 0, 0], [35, -10, 5], [-70, 15, -8], [80, 0, 0], [-20, -25, 12]]) {
      const pose = poseFromMatrix(matrix(y, p, r, colMajor));
      assert.ok(Math.abs(pose.yaw - y) < 0.01, `yaw ${pose.yaw} vs ${y}`);
      assert.ok(Math.abs(pose.pitch - p) < 0.01);
      assert.ok(Math.abs(pose.roll - r) < 0.01);
      assert.ok(Math.abs(pose.distCm - 50) < 0.01);
    }
  }
  assert.equal(matrixRows([1, 2]), null);
});

test('eyes: looking toward the person\'s right is negative (image left), like the head', () => {
  const cats = (o) => Object.entries({ eyeLookOutRight: 0, eyeLookInLeft: 0, eyeLookOutLeft: 0, eyeLookInRight: 0, eyeLookUpLeft: 0, eyeLookUpRight: 0, eyeLookDownLeft: 0, eyeLookDownRight: 0, eyeBlinkLeft: 0, eyeBlinkRight: 0, ...o }).map(([categoryName, score]) => ({ categoryName, score }));
  assert.ok(eyesFromBlendshapes(cats({ eyeLookOutRight: 0.8, eyeLookInLeft: 0.8 })).yaw < -20);
  assert.ok(eyesFromBlendshapes(cats({ eyeLookOutLeft: 0.8, eyeLookInRight: 0.8 })).yaw > 20);
  assert.ok(eyesFromBlendshapes(cats({ eyeLookUpLeft: 0.6, eyeLookUpRight: 0.6 })).pitch > 15);
  // nose toward the image's left edge = person turned to their right = negative too
  const lm = []; lm[234] = { x: 0.3 }; lm[454] = { x: 0.7 }; lm[1] = { x: 0.4 };
  assert.ok(yawFromLandmarks(lm) < 0);
  assert.equal(driverSample(1, { faceLandmarks: [] }).yaw, null);
});

test('glances: mirrors, shoulder checks and eyes-down are named right, mirrored video or not', () => {
  const plan = [
    { t: 5, dur: 0.8, zone: 'left-mirror' }, { t: 10, dur: 0.7, zone: 'rear-mirror' }, { t: 12, dur: 1, zone: 'left-shoulder' },
    { t: 20, dur: 0.6, zone: 'rear-mirror' }, { t: 30, dur: 0.8, zone: 'right-mirror' }, { t: 33, dur: 1, zone: 'right-shoulder' },
    { t: 40, dur: 2.6, zone: 'down' }, { t: 50, dur: 0.6, zone: 'rear-mirror' },
  ];
  for (const mirrored of [false, true]) {
    const driver = simulateDriver({ secs: 60, glances: plan, mirrored, r: rng(9) });
    const res = analyseGlances(driver, { maneuvers: [{ t: 13, kind: 'lane', direction: 'left', confidence: 'high' }, { t: 34, kind: 'turn', direction: 'right', confidence: 'high' }] });
    assert.equal(res.side.confidence, 'high');
    for (const g of plan) {
      const d = res.glances.find((x) => x.end >= g.t && x.start <= g.t + g.dur);
      assert.ok(d, `missed ${g.zone} at ${g.t} (mirrored=${mirrored})`);
      assert.equal(d.zone, g.zone, `at ${g.t}`);
    }
    assert.equal(res.glances.length, plan.length, 'no made-up glances');
    assert.equal(res.eyesOff.length, 1);
  }
});

test('glances: a face lost while looking ahead is not a shoulder check', () => {
  const driver = simulateDriver({ secs: 30, glances: [], r: rng(3), dropout: 0 });
  for (const s of driver) if (s.t >= 10 && s.t < 11) { s.yaw = null; s.pitch = null; s.eyeYaw = null; s.eyePitch = null; }
  const res = analyseGlances(driver);
  assert.equal(res.glances.filter((g) => /shoulder/.test(g.zone)).length, 0);
});

test('turn signal: hears the tick-tock through road noise and ignores talking', () => {
  const spans = [{ start: 4, end: 10 }, { start: 22, end: 28 }];
  const a = simulateAudio({ secs: 40, signalSpans: spans, r: rng(5), talk: true });
  const res = detectSignal(clickEnvelope(a, 16000));
  assert.equal(res.reliable, true);
  assert.equal(res.spans.length, 2);
  // each real signal is covered (talking just before can stretch a span's start)
  for (const [i, s] of spans.entries()) assert.ok(res.spans[i].start <= s.start + 0.5 && res.spans[i].end >= s.end - 1 && res.spans[i].start > s.start - 2.5);
  assert.ok(signalBetween(res, 8, 9));
  assert.equal(signalBetween(res, 14, 18), null);
});

test('turn signal: no signal in plain road noise or talking', () => {
  for (const seed of [1, 2, 3]) {
    const res = detectSignal(clickEnvelope(simulateAudio({ secs: 40, r: rng(seed), talk: seed !== 1 }), 16000));
    assert.equal(res.spans.length, 0, `seed ${seed}`);
  }
});

test('turn signal: music with a steady beat makes the signal "unknown", never "missed"', () => {
  const res = detectSignal(clickEnvelope(simulateAudio({ secs: 60, music: true, r: rng(8) }), 16000));
  assert.equal(res.reliable, false);
  assert.equal(signalBetween(res, 10, 20), undefined);
});

test('lanes: position in the lane from solid and dashed lines', () => {
  for (const carX of [-1.2, -0.6, 0, 0.6, 1.2]) {
    const solid = findLanes(renderRoad({ carX, r: rng(7), dashed: [false, false, false, false] }), 320, 180);
    assert.ok(Math.abs(solid.offset - carX / 3.5) < 0.02, `solid ${carX}: ${solid.offset}`);
    const tr = new LaneTracker(); const r = rng(11); let res;
    for (let k = 0; k < 16; k++) res = tr.push(renderRoad({ carX, travel: k * 3.5, r, shadows: 2 }), 320, 180);
    assert.ok(res.offset != null && Math.abs(res.offset - carX / 3.5) < 0.05, `dashed ${carX}: ${res.offset}`);
  }
});

test('lanes: a lane change is found with the right direction', () => {
  for (const dir of ['left', 'right']) {
    const tr = new LaneTracker(); const r = rng(21); const samples = [];
    for (let i = 0; i < 120; i++) {
      const t = i / 4;
      let x = 0.2;
      if (t > 12) x += (dir === 'left' ? -3.5 : 3.5) * Math.min(1, (t - 12) / 4);
      const lane = Math.round(x / 3.5);
      samples.push({ t, offset: tr.push(renderRoad({ carX: x - lane * 3.5, travel: t * 14, r }), 320, 180).offset });
    }
    const lc = laneChangesFromOffsets(samples);
    assert.equal(lc.length, 1);
    assert.equal(lc[0].direction, dir);
    assert.equal(lc[0].confidence, 'high');
    assert.ok(lc[0].t >= 11 && lc[0].t <= 14.5, `started ${lc[0].t}`);
  }
});

test('following distance: lead car in our lane, gap in seconds, only long close runs count', () => {
  const dets = [
    { label: 'car', score: 0.8, box: { x: 140, y: 100, w: 40, h: 30 } },   // ahead, in lane
    { label: 'car', score: 0.9, box: { x: 10, y: 120, w: 60, h: 40 } },    // next lane
    { label: 'person', score: 0.9, box: { x: 150, y: 90, w: 10, h: 30 } },
  ];
  const lead = leadVehicle(dets, 320, 180);
  assert.equal(lead.box.x, 140);
  const d = distanceM(lead, 320);                  // 1.8 m * 237 px / 40 px = 10.7 m
  assert.ok(d > 10 && d < 11.5);
  assert.ok(Math.abs(gapSec(d, 50) - d / (50 / 3.6)) < 1e-9);
  const samples = [];
  for (let t = 0; t < 20; t += 0.25) samples.push({ t, kmh: 60, gap: t >= 5 && t < 10 ? 0.9 : t >= 12 && t < 13 ? 0.8 : 2.5 });
  const eps = followingEpisodes(samples);
  assert.equal(eps.length, 1);
  assert.equal(eps[0].level, 'too-close');
  assert.equal(eps[0].start, 5);
});

test('gyro: turns and lane changes, not curves or stops, and reversed phones are caught', () => {
  for (const reversed of [false, true]) {
    const route = simulateRoute({ reversed, r: rng(12), plan: [
      { kind: 'straight', secs: 15 }, { kind: 'turn', dir: 'left', secs: 5 }, { kind: 'straight', secs: 15 },
      { kind: 'lane', dir: 'right', secs: 4 }, { kind: 'straight', secs: 15 }, { kind: 'curve', deg: 30, secs: 10 },
      { kind: 'straight', secs: 10 }, { kind: 'stop', secs: 5 }, { kind: 'straight', secs: 10 }, { kind: 'turn', dir: 'right', secs: 6 },
      { kind: 'straight', secs: 10 }, { kind: 'lane', dir: 'left', secs: 5 }, { kind: 'straight', secs: 10 },
    ] });
    const sign = gyroSignFromGps(route.imu, route.gps);
    assert.equal(sign, reversed ? -1 : 1);
    const turns = turnsFromGyro(route.imu, { sign });
    const lanes = laneChangesFromGyro(route.imu, (t) => speedAt(route.gps, t), { sign, exclude: turns });
    const found = [...turns, ...lanes].sort((a, b) => a.t - b.t).map((m) => `${m.kind}-${m.direction}`);
    assert.deepEqual(found, route.truth.map((m) => `${m.kind}-${m.direction}`));
    for (const m of [...turns, ...lanes]) assert.ok(route.truth.some((x) => Math.abs(x.t - m.t) < 1.5));
  }
  // rotation around "up", whatever way the phone is mounted
  assert.ok(Math.abs(yawRate({ alpha: 10, beta: 0, gamma: 0 }, [0, 0, 9.8]) - 10) < 1e-9);
  assert.ok(Math.abs(yawRate({ alpha: 0, beta: 0, gamma: 10 }, [0, 9.8, 0]) - 10) < 1e-9);
});

// One simulated drive with everything: 4 manoeuvres, some steps skipped.
function fullDrive(seed = 31, { faceGone = false } = {}) {
  const r = rng(seed);
  const route = simulateRoute({ r, plan: [
    { kind: 'straight', secs: 15 }, { kind: 'lane', dir: 'left', secs: 4 }, { kind: 'straight', secs: 15 },
    { kind: 'turn', dir: 'right', secs: 6 }, { kind: 'straight', secs: 15 }, { kind: 'lane', dir: 'right', secs: 4 },
    { kind: 'straight', secs: 15 }, { kind: 'turn', dir: 'left', secs: 5 }, { kind: 'straight', secs: 12 },
  ] });
  const [m1, m2, m3, m4] = route.truth;
  // m1: everything right. m2: no shoulder check. m3: no mirror. m4: no signal.
  const glances = [
    { t: m1.t - 6, dur: 0.7, zone: 'left-mirror' }, { t: m1.t - 1.5, dur: 0.8, zone: 'left-shoulder' },
    { t: m2.t - 6, dur: 0.7, zone: 'rear-mirror' },
    { t: m3.t - 1.5, dur: 0.8, zone: 'right-shoulder' },
    { t: m4.t - 6, dur: 0.7, zone: 'rear-mirror' }, { t: m4.t - 1.5, dur: 0.8, zone: 'left-shoulder' },
  ];
  const spans = [m1, m2, m3].map((m) => ({ start: m.t - 4, end: m.t + 3 }));
  let driver = simulateDriver({ secs: route.duration, glances, r });
  if (faceGone) driver = driver.map((s) => (s.t > m2.t - 8 && s.t < m2.t + 2 ? { t: s.t, yaw: null, pitch: null, eyeYaw: null, eyePitch: null } : s));
  const signal = detectSignal(clickEnvelope(simulateAudio({ secs: route.duration, signalSpans: spans, r, sampleRate: 8000 }), 8000));
  return { route, driver, signal, truth: route.truth };
}

test('end to end: each skipped step is shown, nothing the driver did is blamed', () => {
  const { route, driver, signal, truth } = fullDrive();
  const fused = fuseDrive({ road: [], driver, gps: route.gps, imu: route.imu, signal });
  const { events } = eventsFromFused(fused);
  const near = (m) => events.find((e) => Math.abs(e.t - m.t) < 2);
  const missed = (m) => near(m).parts.filter((p) => !p.ok).map((p) => p.skill).sort();
  assert.equal(events.length, 4);
  assert.deepEqual(missed(truth[0]), []);
  assert.deepEqual(missed(truth[1]), ['check-turn']);
  assert.deepEqual(missed(truth[2]), ['mirror']);
  assert.deepEqual(missed(truth[3]), ['signal']);
  assert.equal(near(truth[0]).ok, true);
});

test('end to end: with the face out of view, a missing shoulder check is "unsure", not a fault', () => {
  const { route, driver, signal, truth } = fullDrive(31, { faceGone: true });
  const { events, unsure } = eventsFromFused(fuseDrive({ road: [], driver, gps: route.gps, imu: route.imu, signal }));
  const e = events.find((x) => Math.abs(x.t - truth[1].t) < 2);
  assert.ok(!e || !e.parts.some((p) => p.skill === 'check-turn' && !p.ok));
  assert.ok(unsure.some((u) => Math.abs(u.t - truth[1].t) < 2));
});

test('coach: full-engine drives get a score, fixes and the new skills', () => {
  const { route, driver, signal } = fullDrive();
  const rep = buildReport({ engine: 2, road: [], driver, gps: route.gps, imu: route.imu, signal }, { durationSec: route.duration });
  assert.equal(rep.score, 100 - 6 - 4 - 6);
  assert.deepEqual(rep.fixes.map((f) => f.skill).sort(), ['check-turn', 'mirror', 'signal']);
  assert.equal(rep.counts.signal.total, 4);
  assert.ok(rep.quality.gyro);
});
