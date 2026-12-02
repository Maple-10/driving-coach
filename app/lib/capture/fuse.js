// Puts every sensor together into one picture of the drive, and decides how
// sure we are about each finding. Pure functions, unit tested.
//
// THE RULE: a mistake is only shown to the driver when the evidence is clear.
// Anything less is kept as "unsure" (used for testing and training, never
// scored, never shown as a fault). A wrong "you missed it" costs more trust
// than a missed catch.
//
// Inputs (all optional except road):
//   road:   [{ t, motion, shift, stopSign, offset, lead: { label, distM } | null }]
//   driver: [{ t, yaw, pitch, eyeYaw, eyePitch }]          (headpose.driverSample)
//   gps:    [{ t, speed (km/h), heading, acc }]
//   imu:    [{ t, yawRate, accMag }]                         (imu.recordMotion)
//   signal: { spans: [{ start, end }], reliable }            (signal.detectSignal)

import { detectStops, detectManeuvers, detectTurnsFromHeading, speedAt } from '../analysis.js';
import { analyseGlances, gaze, GLANCE } from './glance.js';
import { laneChangesFromOffsets, laneKeeping } from './lanes.js';
import { turnsFromGyro, laneChangesFromGyro, gyroSignFromGps, stillness } from './imu.js';
import { signalBetween, faintSignalBetween } from './signal.js';
import { followingEpisodes, gapSec } from './headway.js';
import { withLimits, speedingEpisodes, harshEvents } from './gps.js';
import { curves, threePointTurns, roadsideStops, throughIntersections } from './route.js';

export const FUSE = {
  shoulderBefore: 5, shoulderAfter: 1,   // shoulder check: 5 s before to 1 s after the steer starts
  mirrorBefore: 10,                       // mirror check: within 10 s before
  signalBefore: 10, signalAfter: 1,
  signalEarlySec: 1,                      // the signal should be on at least 1 s before steering
  faceCoverage: 0.8,                      // driver video must show the face (or a turned head) 80% of the window
  mergeSec: 4,
};

const conf = (...cs) => (cs.includes('high') ? 'high' : cs.includes('medium') ? 'medium' : 'low');

// All manoeuvres from all sources, merged. Each: { t, kind, direction, confidence, sources }
export function fuseManeuvers({ road = [], gps = null, imu = null }, o = FUSE) {
  const cands = [];
  const speed = (t) => (gps ? speedAt(gps, t) : null);
  let gyroSign = 1, gyroOk = false;
  if (imu && imu.length > 100 && imu.some((s) => s.yawRate != null)) {
    gyroOk = true;
    const s = gyroSignFromGps(imu, gps);
    if (s) gyroSign = s;
    const turns = turnsFromGyro(imu, { sign: gyroSign });
    cands.push(...turns.map((m) => ({ ...m, confidence: s || !gps ? 'high' : 'medium' })));
    if (gps) cands.push(...laneChangesFromGyro(imu, speed, { sign: gyroSign, exclude: turns }).map((m) => ({ ...m, confidence: s ? 'high' : 'medium' })));
  }
  const hasHeading = (gps || []).filter((g) => g.heading != null).length >= 10;
  if (hasHeading) cands.push(...detectTurnsFromHeading(gps).map((m) => ({ ...m, confidence: 'medium' })));
  const lanes = laneKeeping(road);
  if (lanes && lanes.coverage > 0.4) cands.push(...laneChangesFromOffsets(road, { baseline: lanes.baseline }));
  // the old picture-slide method: only a weak hint now
  if (!gyroOk) cands.push(...detectManeuvers(road).map((m) => ({ ...m, source: 'picture', confidence: 'low' })));

  cands.sort((a, b) => a.t - b.t);
  const out = [];
  for (const c of cands) {
    const twin = out.find((m) => Math.abs(m.t - c.t) <= o.mergeSec && (m.kind === c.kind || c.source === 'lanes' || m.sources.includes('lanes')));
    if (!twin) { out.push({ t: c.t, end: c.end ?? c.t, kind: c.kind, direction: c.direction, confidence: c.confidence, sources: [c.source] }); continue; }
    twin.sources.push(c.source);
    if (twin.kind !== c.kind) {
      // a turn and a lane change at the same moment: trust the gyro/GPS kind
      if (['gyro', 'gps'].includes(c.source)) twin.kind = c.kind;
    }
    if (twin.direction !== c.direction) twin.conflict = true;
    twin.t = Math.min(twin.t, c.t);
    twin.confidence = twin.conflict ? 'low' : conf(twin.confidence, c.confidence, twin.sources.length >= 2 ? 'high' : 'low');
  }
  return { maneuvers: out, gyroSign, gyroOk, lanes };
}

// Share of the window where the driver camera tells us something (face found,
// or the face is out of view in the middle of a glance).
function faceCoverage(driver, glances, from, to) {
  const win = driver.filter((s) => s.t >= from && s.t <= to);
  if (!win.length) return 0;
  const known = win.filter((s) => s.yaw != null || glances.some((g) => g.lost && s.t >= g.start && s.t <= g.end));
  return known.length / win.length;
}

// Check one manoeuvre for mirror, signal and shoulder check (Ontario's
// "mirror, signal, shoulder check" routine).
// Each part is true / false / null (couldn't tell). `sure` says which falses
// are solid enough to show as mistakes.
export function checkManeuver(m, { driver, glances, side, signal, base = null, gopts = GLANCE }, o = FUSE) {
  const res = { mirror: null, signal: null, shoulder: null, order: null, sure: {} };
  const dir = m.direction;
  if (driver && driver.length) {
    const cover = faceCoverage(driver, glances, m.t - o.mirrorBefore, m.t + o.shoulderAfter);
    const sideKnown = side.confidence !== 'none';
    const inWin = (g, before, after) => g.end >= m.t - before && g.start <= m.t + after;
    const shoulder = glances.find((g) => inWin(g, o.shoulderBefore, o.shoulderAfter) &&
      (sideKnown ? g.zone === `${dir}-shoulder` : /shoulder/.test(g.zone)));
    // anything that might have been a shoulder check (a big turn, or the face
    // leaving the picture mid-turn) blocks a "missed" call
    const otherShoulder = glances.find((g) => inWin(g, o.shoulderBefore, o.shoulderAfter) &&
      (/shoulder/.test(g.zone) || Math.abs(g.yaw) >= 45 || g.lost));
    const mirror = glances.find((g) => inWin(g, o.mirrorBefore, 0) &&
      (g.zone === 'rear-mirror' || g.zone === `${dir}-mirror` || (!sideKnown && /mirror/.test(g.zone))));
    // any look away from the road (other than down) before moving might have
    // been a mirror check we couldn't place: then we never call it missed
    // a "shoulder check" that never turned past the mirror band may really have
    // been a mirror look with the face briefly lost: it counts as a maybe
    const definiteShoulder = (g) => /shoulder/.test(g.zone) && Math.abs(g.yaw) >= GLANCE.shoulderYaw;
    const anyLook = glances.find((g) => inWin(g, o.mirrorBefore, 0) && g.zone !== 'down' && !definiteShoulder(g));
    // samples inside a clear shoulder check or eyes-down glance don't count as
    // "might have been a mirror look"
    const known = (x) => glances.some((g) => (definiteShoulder(g) || g.zone === 'down') && x.t >= g.start - 0.6 && x.t <= g.end + 0.6);
    res.shoulder = !!shoulder;
    res.mirror = !!mirror;
    res.shoulderAt = shoulder?.start ?? null;
    res.mirrorAt = mirror?.start ?? null;
    if (shoulder && mirror) res.order = mirror.start <= shoulder.start ? 'ok' : 'shoulder-first';
    const solid = m.confidence === 'high' && cover >= o.faceCoverage;
    // a shoulder check to the wrong side is not "no check": don't call it missed
    res.sure.shoulder = solid && sideKnown && !otherShoulder;
    // mirror glances are small, so we only call one missed when side is known
    // and the face was in view the whole time
    // and the eyes never even came close (80% of the way) to a glance in those 10 s
    const quiet = driver.filter((x) => x.t >= m.t - o.mirrorBefore && x.t <= m.t && !known(x));
    const seen = quiet.filter((x) => x.yaw != null);
    const eyeMed = (k) => { const a = seen.map((x) => x[k]).filter((v) => v != null).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : 0; };
    const emY = eyeMed('eyeYaw'), emP = eyeMed('eyePitch');
    // a real glance lasts at least 0.3 s, so 2+ frames in a row outside 80% of
    // the "looking ahead" zone = maybe a glance; a lone noisy frame doesn't count
    let run = 0, drift = false;
    for (const x of base ? seen : []) {
      const g = gaze(x, gopts);
      const e = ((g.yaw - base.yaw) / GLANCE.aheadYaw) ** 2 + ((g.pitch - base.pitch) / GLANCE.aheadPitch) ** 2;
      // eyes alone moving a lot also counts, whichever way they're reported
      const eyes = Math.abs((x.eyeYaw ?? emY) - emY) >= 10 || Math.abs((x.eyePitch ?? emP) - emP) >= 10;
      run = e >= 0.8 ** 2 || eyes ? run + 1 : 0;
      if (run >= 2) { drift = true; break; }
    }
    const stillEyes = !!base && quiet.length > 0 && seen.length >= quiet.length * 0.9 && !drift;
    res.sure.mirror = solid && sideKnown && side.confidence === 'high' && !anyLook && !!stillEyes;
    res.faceCoverage = Math.round(cover * 100) / 100;
  }
  if (signal) {
    const span = signalBetween(signal, m.t - o.signalBefore, m.t + o.signalAfter);
    if (span === undefined) res.signal = null;
    else {
      res.signal = !!span;
      res.signalLate = !!span && span.start > m.t - o.signalEarlySec;
      // only say "no signal" once we've heard this car's signal at least twice
      // in the drive: proof the phone can hear it over this car's noise
      res.sure.signal = m.confidence === 'high' && signal.reliable && signal.spans.length >= 2 &&
        !faintSignalBetween(signal, m.t - o.signalBefore, m.t + o.signalAfter);
    }
  }
  return res;
}

// Moving / stopped from GPS speed (null when unknown).
export function movingFn(gps) {
  if (!gps || !gps.length) return () => null;
  return (t) => {
    const v = speedAt(gps, t);
    return v == null ? null : v > 5 ? true : v < 2 ? false : null;
  };
}

// Full stops at stop signs, with a second opinion from the motion sensors.
export function fuseStops(road, gps, imu) {
  const withSpeed = gps ? road.map((r) => ({ ...r, speed: speedAt(gps, r.t) })) : road;
  const still = imu ? stillness(imu) : [];
  return detectStops(withSpeed).map((s) => {
    const usedGps = s.lowestKmh != null;
    const stillSeen = still.some((x) => x.still && x.t >= s.t && x.t <= s.signLastSeen + 4);
    let sure;
    if (usedGps) sure = s.fullStop ? true : !stillSeen;   // GPS says rolled AND sensors never felt a stop
    else sure = s.fullStop ? stillSeen || !imu : false;    // picture-only: never call a rolling stop on its own
    return { ...s, sure, evidence: [usedGps ? 'gps' : 'picture', still.length ? 'motion-sensors' : null].filter(Boolean) };
  });
}

// Following distance per road sample, then episodes. Also how long we had a
// car ahead to measure (seconds), so a clean result means something.
export function fuseFollowing(road, gps) {
  if (!gps) return { episodes: [], trackedSec: 0 };
  const samples = road.map((r) => {
    const kmh = speedAt(gps, r.t);
    return { t: r.t, kmh, gap: r.lead?.distM != null ? gapSec(r.lead.distM, kmh) : null };
  });
  const step = road.length > 1 ? road[1].t - road[0].t : 0.25;
  const trackedSec = samples.filter((s) => s.gap != null && s.kmh >= 30).length * step;
  return { episodes: followingEpisodes(samples), trackedSec };
}

// Everything, in one call. This is what coach.js uses.
// speedTiles: speed-limit map tiles for the drive's area (gps.loadSpeedTiles), optional.
// signals: traffic lights from the map (route.loadSignals), optional.
export function fuseDrive({ road = [], driver = null, gps = null, imu = null, signal = null, speedTiles = null, signals = null }) {
  const moving = movingFn(gps);
  const { maneuvers, gyroSign, gyroOk, lanes } = fuseManeuvers({ road, gps, imu });
  const gl = driver && driver.length ? analyseGlances(driver, { maneuvers, moving }) : { glances: [], side: { confidence: 'none', sign: 1 }, eyesOff: [] };
  const following = fuseFollowing(road, gps);
  const limited = gps && speedTiles ? withLimits(gps, speedTiles) : null;
  const speeding = limited ? speedingEpisodes(limited) : [];
  const limitSec = limited ? limited.filter((g) => g.limit != null && g.speed != null).length : 0;
  const checked = maneuvers.map((m) => ({ ...m, ...checkManeuver(m, { driver, glances: gl.glances, side: gl.side, signal, base: gl.base, gopts: gl.opts }) }));
  const stops = fuseStops(road, gps, imu);
  const cams = { driver, glances: gl.glances, side: gl.side };
  return {
    maneuvers: checked,
    stops,
    // the rest of the road-test checklist (route.js)
    curves: gps ? curves(gps) : [],
    threePoint: gps ? threePointTurns(gps, cams) : [],
    roadside: gps ? roadsideStops(gps, checked, stops) : [],
    intersections: gps && signals?.length ? throughIntersections(gps, signals, cams) : [],
    following: following.episodes,
    speeding,
    harsh: gps ? harshEvents(gps) : [],
    eyesOff: gps ? gl.eyesOff : [],  // only judged when we know the car was moving
    glances: gl.glances,
    side: gl.side,
    quality: {
      gyro: gyroOk, gyroSign,
      gps: !!(gps && gps.length),
      signalHeard: signal ? signal.reliable : null,
      followSec: Math.round(following.trackedSec),
      limitSec,
      laneCoverage: lanes ? Math.round(lanes.coverage * 100) / 100 : 0,
      faceSeen: driver && driver.length ? Math.round(driver.filter((s) => s.yaw != null).length / driver.length * 100) / 100 : 0,
    },
  };
}
