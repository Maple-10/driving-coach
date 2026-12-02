// Builds the built-in sample drive (app/sample/drive.json) that anyone can open
// from the welcome screen, home or Settings, without driving. App Store
// reviewers sit at a desk, so this is how they see what a drive summary looks like.
//   node tools/make-sample.mjs
//
// The drive is SIMULATED with the same sensor simulator the tests use, then run
// through the real coach (fuseDrive + buildReport), so the summary on screen is
// exactly what the app would show for such a drive. Only the report is saved:
// no samples, no video. Seeded, so every run writes the same file.

import { writeFileSync, mkdirSync } from 'node:fs';
import { rng, simulateDriver, simulateRoute, simulateAudio } from '../test/sim.mjs';
import { clickEnvelope, detectSignal } from '../lib/capture/signal.js';
import { buildReport } from '../lib/coach.js';

export function sampleDrive(seed = 31) {
  const r = rng(seed);
  const route = simulateRoute({ r, plan: [
    { kind: 'straight', secs: 20 }, { kind: 'turn', dir: 'right', secs: 6 }, { kind: 'straight', secs: 25 },
    { kind: 'lane', dir: 'left', secs: 4 }, { kind: 'straight', secs: 30 }, { kind: 'turn', dir: 'left', secs: 6 },
    { kind: 'straight', secs: 25 }, { kind: 'lane', dir: 'right', secs: 4 }, { kind: 'straight', secs: 30 },
    { kind: 'turn', dir: 'right', secs: 6 }, { kind: 'straight', secs: 25 }, { kind: 'lane', dir: 'left', secs: 4 },
    { kind: 'straight', secs: 30 }, { kind: 'turn', dir: 'left', secs: 6 }, { kind: 'straight', secs: 20 },
  ] });
  // What the driver did at each of the 7 manoeuvres (4 turns, 3 lane changes):
  //   ok = mirror, signal and shoulder check all done
  //   noShoulder / noMirror / noSignal = that one step skipped
  const did = ['ok', 'noShoulder', 'ok', 'noMirror', 'ok', 'noShoulder', 'noSignal'];
  const glances = [], spans = [];
  route.truth.forEach((m, i) => {
    const side = m.direction === 'left' ? 'left' : 'right';
    if (did[i] !== 'noMirror') glances.push({ t: m.t - 6, dur: 0.7, zone: i % 2 ? 'rear-mirror' : `${side}-mirror` });
    if (did[i] !== 'noShoulder') glances.push({ t: m.t - 1.5, dur: 0.8, zone: `${side}-shoulder` });
    if (did[i] !== 'noSignal') spans.push({ start: m.t - 4, end: m.t + 3 });
  });
  const driver = simulateDriver({ secs: route.duration, glances, r });
  const signal = detectSignal(clickEnvelope(simulateAudio({ secs: route.duration, signalSpans: spans, r, sampleRate: 8000 }), 8000));
  // Place the route on a map (a quiet start point in Toronto) so distance shows.
  let lat = 43.7, lng = -79.4;
  const gps = route.gps.map((g, i) => {
    if (i) {
      const dt = g.t - route.gps[i - 1].t, h = (route.gps[i - 1].heading ?? 90) * Math.PI / 180, m = (route.gps[i - 1].speed / 3.6) * dt;
      lat += (m * Math.cos(h)) / 111320; lng += (m * Math.sin(h)) / (111320 * Math.cos(lat * Math.PI / 180));
    }
    return { ...g, lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
  });
  const report = buildReport({ engine: 2, road: [], driver, gps, imu: route.imu, signal }, { durationSec: Math.round(route.duration) });
  return { durationSec: Math.round(route.duration), report };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = sampleDrive();
  mkdirSync(new URL('../sample/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../sample/drive.json', import.meta.url), JSON.stringify(out));
  const rep = out.report;
  console.log(`score ${rep.score}, ${rep.events.length} moments, fixes: ${rep.fixes.map((f) => f.skill).join(', ')}, ${rep.km} km, ${out.durationSec} s`);
}
