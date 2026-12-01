// Accuracy check for the capture engine on simulated drives.
//   node tools/eval-capture.mjs            (prints a table, writes eval-results.json)
//
// Every scenario is randomised from a fixed seed, so results are repeatable.
// These are SIMULATED sensors. They prove the logic is right and show how it
// behaves with noise; they do not replace testing on real drives
// (see tools/eval-real.mjs for scoring labelled real drives).

import { writeFileSync } from 'node:fs';
import { rng, renderRoad, simulateDriver, simulateRoute, simulateAudio } from '../test/sim.mjs';
import { clickEnvelope, detectSignal } from '../lib/capture/signal.js';
import { LaneTracker, laneChangesFromOffsets, laneKeeping } from '../lib/capture/lanes.js';
import { turnsFromGyro, laneChangesFromGyro, gyroSignFromGps } from '../lib/capture/imu.js';
import { analyseGlances } from '../lib/capture/glance.js';
import { fuseDrive } from '../lib/capture/fuse.js';
import { eventsFromFused } from '../lib/capture/events.js';
import { speedAt } from '../lib/analysis.js';

// optional: only run some sections, e.g. node tools/eval-capture.mjs signal lanes
const only = process.argv.slice(2);
const run = (name) => !only.length || only.includes(name);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const results = {};

// ---------------------------------------------------------------- turn signal
if (run('signal')) {
  let truthN = 0, found = 0, detN = 0, correct = 0, onsetErr = [], musicDrives = 0, musicHandled = 0;
  for (let k = 0; k < 150; k++) {
    const r = rng(1000 + k);
    const secs = 90;
    const spans = [];
    let t = r.between(3, 10);
    const n = Math.floor(r.between(0, 4.99));
    for (let i = 0; i < n && t < secs - 12; i++) { const d = r.between(3, 8); spans.push({ start: +t.toFixed(2), end: +(t + d).toFixed(2) }); t += d + r.between(6, 20); }
    const music = r() < 0.12, talk = !music && r() < 0.35;
    const audio = simulateAudio({ secs, signalSpans: spans, r, flashesPerMin: r.between(60, 120), clickLevel: r.between(0.08, 0.4), noise: r.between(0.03, 0.12), music, talk });
    const res = detectSignal(clickEnvelope(audio, 16000));
    if (music) { musicDrives++; if (!res.reliable || !res.spans.length) musicHandled++; continue; }
    truthN += spans.length; detN += res.spans.length;
    for (const s of spans) {
      const d = res.spans.find((x) => x.end >= s.start && x.start <= s.end);
      if (d) { found++; onsetErr.push(Math.abs(d.start - s.start)); }
    }
    for (const d of res.spans) if (spans.some((s) => d.end >= s.start && d.start <= s.end)) correct++;
  }
  onsetErr.sort((a, b) => a - b);
  results.signal = {
    what: 'Turn signal heard (tick-tock), 150 simulated 90 s drives with road noise, engine hum, talking',
    recall: pct(found, truthN), precision: pct(correct, detN), signals: truthN,
    medianOnsetErrSec: onsetErr[onsetErr.length >> 1], musicDrivesSafelyIgnored: `${musicHandled}/${musicDrives}`,
  };
}

// ---------------------------------------------------------------- lane lines
if (run('lanes')) {
  let errs = [], frames = 0, foundFrames = 0, truthLC = 0, foundLC = 0, detLC = 0, dirOk = 0, highLC = 0, highWrong = 0;
  for (let k = 0; k < 30; k++) {
    const r = rng(2000 + k);
    const tr = new LaneTracker();
    const fps = 4, secs = 30, dir = r() < 0.5 ? 'left' : 'right';
    const lcAt = r.between(12, 18), lcDur = r.between(3, 5);
    const base = r.between(-0.5, 0.5), wobble = r.between(0, 0.25);
    const shadows = Math.floor(r.between(0, 4)), noise = r.between(4, 10), bright = r.between(150, 220);
    const samples = [];
    for (let i = 0; i < secs * fps; i++) {
      const t = i / fps;
      let x = base + wobble * Math.sin(t / 3);
      if (t > lcAt) x += (dir === 'left' ? -3.5 : 3.5) * Math.min(1, (t - lcAt) / lcDur) ** 1 * 1;
      // carX relative to the CURRENT lane centre (after crossing, the new lane)
      const lane = Math.round(x / 3.5), xin = x - lane * 3.5;
      const img = renderRoad({ carX: xin, travel: t * 14, r, shadows, noise, lineBrightness: bright });
      const res = tr.push(img, 320, 180);
      samples.push({ t, offset: res.offset });
      if (i >= 8) {
        frames++;
        if (res.offset != null) { foundFrames++; errs.push(Math.abs(res.offset - xin / 3.5)); }
      }
    }
    truthLC++;
    const keep = laneKeeping(samples);
    const lc = laneChangesFromOffsets(samples, { baseline: 0 });
    detLC += lc.length;
    const hit = lc.find((m) => Math.abs(m.t - lcAt) < 4);
    if (hit) { foundLC++; if (hit.direction === dir) dirOk++; }
    for (const m of lc) if (m.confidence === 'high') { highLC++; if (!(Math.abs(m.t - lcAt) < 4 && m.direction === dir)) highWrong++; }
    void keep;
  }
  errs.sort((a, b) => a - b);
  results.lanes = {
    what: 'Lane position and lane changes from the road camera, 30 simulated 30 s clips (dashed lines, shadows, noise)',
    framesWithPosition: pct(foundFrames, frames),
    medianPositionErrorLaneWidths: Math.round(errs[errs.length >> 1] * 1000) / 1000,
    p95PositionErrorLaneWidths: Math.round(errs[Math.floor(errs.length * 0.95)] * 1000) / 1000,
    laneChangeRecall: pct(foundLC, truthLC), laneChangeDirectionCorrect: pct(dirOk, foundLC),
    laneChangePrecision: pct(foundLC, detLC), highConfidenceWrong: `${highWrong}/${highLC}`,
  };
}

// ---------------------------------------------------------------- gyro manoeuvres
if (run('gyro')) {
  const tally = { turn: { truth: 0, found: 0, dir: 0, det: 0, ok: 0, startErr: [] }, lane: { truth: 0, found: 0, dir: 0, det: 0, ok: 0, startErr: [] } };
  let signRight = 0, signN = 0;
  for (let k = 0; k < 150; k++) {
    const r = rng(3000 + k);
    const plan = [{ kind: 'straight', secs: r.between(8, 20) }];
    for (let i = 0; i < 8; i++) {
      const p = r();
      if (p < 0.25) plan.push({ kind: 'turn', dir: r() < 0.5 ? 'left' : 'right', secs: r.between(4, 8), deg: r.between(75, 100) });
      else if (p < 0.5) plan.push({ kind: 'lane', dir: r() < 0.5 ? 'left' : 'right', secs: r.between(3, 6) });
      else if (p < 0.7) plan.push({ kind: 'curve', deg: r.between(-40, 40), secs: r.between(6, 15) });
      else if (p < 0.8) plan.push({ kind: 'stop', secs: r.between(2, 8) });
      plan.push({ kind: 'straight', secs: r.between(6, 15) });
    }
    const reversed = r() < 0.2;
    const route = simulateRoute({ plan, kmh: r.between(35, 80), r, gyroNoise: r.between(0.3, 1.2), gyroBias: r.between(-0.5, 0.5), reversed });
    const sign = gyroSignFromGps(route.imu, route.gps);
    if (sign) { signN++; if (sign === (reversed ? -1 : 1)) signRight++; }
    const turns = turnsFromGyro(route.imu, { sign: sign || 1 });
    const lanes = laneChangesFromGyro(route.imu, (t) => speedAt(route.gps, t), { sign: sign || 1, exclude: turns });
    for (const [kind, det] of [['turn', turns], ['lane', lanes]]) {
      const T = tally[kind];
      const truth = route.truth.filter((x) => x.kind === kind);
      T.truth += truth.length; T.det += det.length;
      for (const x of truth) {
        const d = det.find((m) => Math.abs(m.t - x.t) < 3);
        if (d) { T.found++; T.startErr.push(Math.abs(d.t - x.t)); if (d.direction === x.direction) T.dir++; }
      }
      for (const d of det) if (truth.some((x) => Math.abs(d.t - x.t) < 3)) T.ok++;
    }
  }
  const sum = (T) => {
    T.startErr.sort((a, b) => a - b);
    return { recall: pct(T.found, T.truth), precision: pct(T.ok, T.det), directionCorrect: pct(T.dir, T.found), medianStartErrSec: Math.round(T.startErr[T.startErr.length >> 1] * 100) / 100, count: T.truth };
  };
  results.gyro = {
    what: 'Turns and lane changes from the phone gyroscope + GPS, 150 simulated routes with curves, stops, drift and noise (20% of phones report reversed)',
    turns: sum(tally.turn), laneChanges: sum(tally.lane), reversedPhonesDetected: pct(signRight, signN),
  };
}

// ---------------------------------------------------------------- glances
if (run('glances')) {
  const zones = ['left-mirror', 'rear-mirror', 'right-mirror', 'left-shoulder', 'right-shoulder', 'down'];
  const conf = Object.fromEntries(zones.map((z) => [z, { n: 0, right: 0, unsure: 0, missed: 0, wrong: 0 }]));
  let sideOk = 0, sideN = 0, spurious = 0;
  for (let k = 0; k < 150; k++) {
    const r = rng(4000 + k);
    const glances = [];
    let t = 3;
    while (t < 110) {
      const zone = zones[Math.floor(r() * zones.length)];
      const dur = zone === 'down' ? r.between(0.6, 3) : /shoulder/.test(zone) ? r.between(0.5, 1.2) : r.between(0.4, 1.0);
      glances.push({ t: +t.toFixed(2), dur, zone });
      t += dur + r.between(1.5, 6);
    }
    const mirrored = r() < 0.5;
    const driver = simulateDriver({ secs: 115, glances, mirrored, r, base: { yaw: r.between(-20, 20), pitch: r.between(-10, 5) }, noiseDeg: r.between(1.5, 4), dropout: r.between(0, 0.05) });
    // a few known manoeuvres help work out left/right, like in a real drive
    const maneuvers = glances.filter((g) => /shoulder/.test(g.zone)).slice(0, 3).map((g) => ({ t: g.t + 1, kind: 'lane', direction: g.zone.split('-')[0], confidence: 'high' }));
    const res = analyseGlances(driver, { maneuvers });
    sideN++; if (res.side.sign === (mirrored ? 1 : -1)) sideOk++;
    for (const g of glances) {
      const d = res.glances.find((x) => x.end >= g.t && x.start <= g.t + g.dur);
      const c = conf[g.zone]; c.n++;
      if (!d) c.missed++;
      else if (d.zone === g.zone) { c.right++; if (!d.sure) c.unsure++; }
      else c.wrong++;
    }
    spurious += res.glances.filter((d) => !glances.some((g) => d.end >= g.t && d.start <= g.t + g.dur)).length;
  }
  results.glances = {
    what: 'Where the driver looked, from head + eye angles, 150 simulated drivers (phone anywhere, mirrored or not, noisy)',
    leftRightWorkedOut: pct(sideOk, sideN),
    byZone: Object.fromEntries(zones.map((z) => [z, { correct: pct(conf[z].right, conf[z].n), missed: pct(conf[z].missed, conf[z].n), wrongZone: pct(conf[z].wrong, conf[z].n) }])),
    falseGlancesPerDrive: Math.round((spurious / 150) * 100) / 100,
  };
}

// ---------------------------------------------------------------- end to end
// Simulated drives where the driver sometimes skips the mirror, the signal or
// the shoulder check. What matters most: never blaming a driver who did it.
if (run('e2e')) {
  let shownFaults = 0, wrongFaults = 0, realMisses = 0, caught = 0, unsureCount = 0;
  const bySkill = {};
  for (let k = 0; k < 120; k++) {
    const r = rng(5000 + k);
    const plan = [{ kind: 'straight', secs: 15 }];
    for (let i = 0; i < 6; i++) {
      plan.push(r() < 0.5 ? { kind: 'turn', dir: r() < 0.5 ? 'left' : 'right', secs: r.between(4, 7), deg: r.between(80, 95) } : { kind: 'lane', dir: r() < 0.5 ? 'left' : 'right', secs: r.between(3, 5) });
      plan.push({ kind: 'straight', secs: r.between(12, 20) });
    }
    const route = simulateRoute({ plan, kmh: r.between(40, 70), r, gyroNoise: r.between(0.3, 1), gyroBias: r.between(-0.4, 0.4) });
    const did = route.truth.map(() => ({ mirror: r() < 0.75, signal: r() < 0.8, shoulder: r() < 0.7 }));
    const glances = [], spans = [];
    route.truth.forEach((m, i) => {
      if (did[i].mirror) glances.push({ t: m.t - r.between(4, 7), dur: r.between(0.5, 0.9), zone: r() < 0.5 ? 'rear-mirror' : `${m.direction}-mirror` });
      if (did[i].signal) spans.push({ start: m.t - r.between(2, 5), end: m.t + r.between(2, 4) });
      if (did[i].shoulder) glances.push({ t: m.t - r.between(0.8, 2.5), dur: r.between(0.5, 1), zone: `${m.direction}-shoulder` });
    });
    glances.sort((a, b) => a.t - b.t);
    const mirrored = r() < 0.5;
    const driver = simulateDriver({ secs: route.duration, glances, mirrored, r, noiseDeg: r.between(1.5, 3.5) });
    const audio = simulateAudio({ secs: route.duration, signalSpans: spans, r, sampleRate: 8000, clickLevel: r.between(0.12, 0.4), talk: r() < 0.3 });
    const signal = detectSignal(clickEnvelope(audio, 8000));
    const fused = fuseDrive({ road: [], driver, gps: route.gps, imu: route.imu, signal });
    const { events, unsure } = eventsFromFused(fused);
    unsureCount += unsure.length;
    route.truth.forEach((m, i) => {
      const e = events.find((x) => Math.abs(x.t - m.t) < 3 && x.parts);
      for (const [skill, key] of [[m.kind === 'turn' ? 'check-turn' : 'check-lane', 'shoulder'], ['mirror', 'mirror'], ['signal', 'signal']]) {
        const S = (bySkill[key] ||= { shown: 0, wrong: 0, misses: 0, caught: 0 });
        const part = e?.parts.find((p) => p.skill === skill);
        if (!did[i][key]) { realMisses++; S.misses++; if (part && !part.ok) { caught++; S.caught++; } }
        if (part && !part.ok) { shownFaults++; S.shown++; if (did[i][key]) { wrongFaults++; S.wrong++; } }
      }
    });
  }
  results.endToEnd = {
    what: '120 simulated drives, 6 turns/lane changes each; the driver randomly skips mirror (25%), signal (20%), shoulder check (30%)',
    faultsShown: shownFaults, faultsShownThatWereWrong: wrongFaults,
    wrongFaultRate: pct(wrongFaults, shownFaults),
    realMistakesCaught: pct(caught, realMisses),
    perSkill: Object.fromEntries(Object.entries(bySkill).map(([k, S]) => [k, { caught: pct(S.caught, S.misses), wrongWhenShown: pct(S.wrong, S.shown) }])),
    keptAsUnsurePerDrive: Math.round((unsureCount / 120) * 10) / 10,
  };
}

console.log(JSON.stringify(results, null, 2));
if (!only.length) writeFileSync(new URL('../test/eval-results.json', import.meta.url), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), ...results }, null, 2) + '\n');
