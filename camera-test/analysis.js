// Pure analysis helpers for the camera test. No browser APIs here, so they
// can be unit tested with Node (see test/analysis.test.mjs).
//
// Inputs are "samples": one entry per analysed moment (about 4 per second).
//   driver sample: { t, yaw }   yaw in degrees, or null when no face is seen
//   road sample:   { t, motion, shift, stopSign }
//       motion   = how much the road picture changed since the last sample (0..255)
//       shift    = sideways picture shift in pixels since the last sample
//                  (the picture slides sideways when the car turns)
//       stopSign = detector confidence 0..1 that a stop sign is visible

export const DEFAULTS = {
  headTurnDeg: 30,        // head turned this far from normal counts as a check
  headCheckMinSec: 0.2,   // ...for at least this long
  checkBeforeSec: 5,      // a shoulder check must happen this long before a manoeuvre...
  checkAfterSec: 1,       // ...or up to this long after it starts
  turnShift: 40,          // total sideways shift (px at 160px width) over 3 s = a turn
  laneShift: 10,          // out-and-back sideways shift over ~4 s = possible lane change
  stopSignMin: 0.4,       // detector confidence for a stop sign
  stoppedRatio: 0.2,      // motion below 20% of normal driving motion = stopped
  stoppedMinSec: 0.75,    // must stay stopped this long to count as a full stop
};

// Head yaw from face landmarks. Uses the nose tip's position between the two
// sides of the face: centred = 0 deg, near either edge = about +/-90 deg.
// lm: array of {x, y} normalised landmarks from MediaPipe Face Landmarker.
export function yawFromLandmarks(lm) {
  const nose = lm[1], left = lm[234], right = lm[454];
  if (!nose || !left || !right) return null;
  const width = right.x - left.x;
  if (Math.abs(width) < 1e-6) return null;
  const ratio = (nose.x - left.x) / width; // 0.5 when facing the camera
  return Math.max(-90, Math.min(90, (ratio - 0.5) * 180));
}

export function median(xs) {
  const a = xs.filter((x) => x != null && !Number.isNaN(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// Find moments where the driver's head turned well away from their normal
// position. The phone is usually mounted off to one side, so "normal" is the
// driver's median yaw, not zero. A face that disappears after being seen also
// counts: a real shoulder check often turns the face out of the camera's view.
export function detectHeadChecks(driver, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const baseline = median(driver.map((s) => s.yaw)) ?? 0;
  const turned = [];
  for (let i = 0; i < driver.length; i++) {
    const s = driver[i];
    if (s.yaw != null) {
      turned.push(Math.abs(s.yaw - baseline) >= o.headTurnDeg);
    } else {
      // Face lost: counts only if the head was already turning away just
      // before (not, say, a hand passing in front of the camera mid-glance).
      const prev = driver[i - 1];
      if (!prev) turned.push(false);
      else if (prev.yaw != null) turned.push(Math.abs(prev.yaw - baseline) > o.headTurnDeg / 2);
      else turned.push(turned[i - 1]);
    }
  }
  return runs(driver, turned, o.headCheckMinSec).map((r) => ({ ...r, baseline }));
}

// Group consecutive true flags into { start, end } time ranges.
function runs(samples, flags, minSec) {
  const out = [];
  let start = null;
  for (let i = 0; i <= samples.length; i++) {
    const on = i < samples.length && flags[i];
    if (on && start == null) start = i;
    if (!on && start != null) {
      const s = samples[start].t;
      const e = samples[i - 1].t;
      const step = samples.length > 1 ? samples[1].t - samples[0].t : 0;
      if (e - s + step >= minSec) out.push({ start: s, end: e });
      start = null;
    }
  }
  return out;
}

function sumShift(road, from, to) {
  let s = 0;
  for (const r of road) if (r.t > from && r.t <= to) s += r.shift || 0;
  return s;
}

// Turns and possible lane changes, found from how the road picture slides
// sideways. A turn = a big one-way slide. A lane change = a smaller slide one
// way, then back the other way within a few seconds.
export function detectManeuvers(road, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const out = [];
  let skipUntil = -Infinity;
  for (const r of road) {
    if (r.t < skipUntil) continue;
    const t = r.t;
    const turn = sumShift(road, t, t + 3);
    if (Math.abs(turn) >= o.turnShift) {
      out.push({ t, kind: 'turn', direction: turn > 0 ? 'right' : 'left', amount: turn });
      skipUntil = t + 4;
      continue;
    }
    const out1 = sumShift(road, t, t + 2);
    const back = sumShift(road, t + 2, t + 4.5);
    if (Math.abs(out1) >= o.laneShift && Math.abs(back) >= o.laneShift * 0.6 &&
        Math.sign(out1) !== Math.sign(back) && Math.abs(out1 + back) < Math.abs(out1) * 0.6) {
      out.push({ t, kind: 'lane', direction: out1 > 0 ? 'right' : 'left', amount: out1 });
      skipUntil = t + 5;
    }
  }
  return out;
}

// For each stop sign the car approaches, did the car come to a full stop?
// "Stopped" = the road picture barely changes for a moment.
export function detectStops(road, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const moving = road.map((r) => r.motion).filter((m) => m != null);
  const normal = median(moving.filter((m) => m > (median(moving) ?? 0) * 0.5)) ?? 0;
  const stoppedBelow = normal * o.stoppedRatio;

  // group stop-sign sightings that are close together into one encounter
  const sightings = road.filter((r) => (r.stopSign || 0) >= o.stopSignMin);
  const encounters = [];
  for (const s of sightings) {
    const last = encounters[encounters.length - 1];
    if (last && s.t - last.lastSeen <= 3) { last.lastSeen = s.t; last.hits++; }
    else encounters.push({ firstSeen: s.t, lastSeen: s.t, hits: 1 });
  }

  return encounters.filter((e) => e.hits >= 2).map((e) => {
    // look from first sighting until 4 s after the sign leaves the picture
    const win = road.filter((r) => r.t >= e.firstSeen && r.t <= e.lastSeen + 4);
    const flags = win.map((r) => r.motion != null && r.motion <= stoppedBelow);
    const stops = runs(win, flags, o.stoppedMinSec);
    const minMotion = Math.min(...win.map((r) => r.motion ?? Infinity));
    return {
      t: e.firstSeen,
      signLastSeen: e.lastSeen,
      fullStop: stops.length > 0,
      stoppedFor: stops.length ? stops[0].end - stops[0].start : 0,
      lowestMotionPct: normal ? Math.round((minMotion / normal) * 100) : null,
    };
  });
}

// Match each manoeuvre to a head check close enough before it.
export function findMissedChecks(maneuvers, headChecks, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  return maneuvers.map((m) => {
    const from = m.t - o.checkBeforeSec, to = m.t + o.checkAfterSec;
    const check = headChecks.find((h) => h.end >= from && h.start <= to);
    return { ...m, checked: !!check, checkAt: check ? check.start : null };
  });
}

// --- image helpers (work on plain grey pixel arrays) -----------------------

// Average brightness change between two same-sized grey frames, looking only
// at the lower part of the picture (the road), where movement shows most.
export function motionScore(prev, cur, w, h) {
  if (!prev) return null;
  let sum = 0, n = 0;
  for (let y = Math.floor(h * 0.45); y < h; y++) {
    for (let x = 0; x < w; x++) { const i = y * w + x; sum += Math.abs(cur[i] - prev[i]); n++; }
  }
  return n ? sum / n : 0;
}

// How far the picture slid sideways between two frames, in pixels.
// Compares a band around the horizon at shifts of -maxShift..+maxShift and
// picks the best match. Positive = scene slid left = car turning right.
export function horizontalShift(prev, cur, w, h, maxShift = 8) {
  if (!prev) return 0;
  const y0 = Math.floor(h * 0.25), y1 = Math.floor(h * 0.55);
  let best = 0, bestErr = Infinity;
  for (let d = -maxShift; d <= maxShift; d++) {
    let err = 0, n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = maxShift; x < w - maxShift; x++) {
        err += Math.abs(cur[y * w + x] - prev[y * w + x + d]); n++;
      }
    }
    err /= n;
    if (err < bestErr - 1e-9 || (Math.abs(err - bestErr) < 1e-9 && Math.abs(d) < Math.abs(best))) { bestErr = err; best = d; }
  }
  return best;
}
