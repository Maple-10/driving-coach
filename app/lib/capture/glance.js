// Turns head + eye angles into glances: "looked at the left mirror for 0.6 s",
// "left shoulder check", "eyes down for 2.4 s". Pure functions, unit tested.
//
// Input: driver samples from headpose.driverSample(), ~4-10 per second:
//   { t, yaw, pitch, eyeYaw, eyePitch }   (image-frame degrees; null = no face)
//
// Everything is measured relative to the driver's own "eyes on the road"
// position, because the phone can be mounted anywhere.

export const GLANCE = {
  eyeWeight: 0.7,        // how much eye movement adds to head movement
  aheadYaw: 12,          // within this many degrees of normal = looking ahead
  aheadPitch: 10,
  minGlanceSec: 0.15,    // shorter excursions are noise
  mirrorMaxYaw: 55,      // beyond this, a glance is a shoulder check, not a mirror
  shoulderYaw: 60,       // gaze turned at least this far = shoulder check
  rearMirrorMinUp: 4,    // rear-view mirror is above the road ahead
  downPitch: -18,        // gaze this far below normal = eyes down (lap, phone)
  sideMinGlances: 3,     // glances needed to work out left/right on our own
  maxLostSec: 3,         // face gone longer than this = phone covered/moved, not a glance
};

const median = (xs) => {
  const a = xs.filter((x) => x != null && Number.isFinite(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// Combined gaze (head + eyes) for one sample, image frame. Null when no face.
export function gaze(s, o = GLANCE) {
  if (s.yaw == null) return null;
  return {
    yaw: s.yaw + o.eyeWeight * (s.eyeYaw ?? 0),
    pitch: (s.pitch ?? 0) + o.eyeWeight * (s.eyePitch ?? 0),
  };
}

// The driver's normal "looking at the road" gaze: the median while the car moves.
// moving(t) -> boolean | null; when unknown every sample counts.
export function baseline(driver, moving = () => null, o = GLANCE) {
  const pts = driver.map((s) => ({ s, g: gaze(s, o) })).filter((p) => p.g && moving(p.s.t) !== false);
  if (pts.length < 5) return null;
  return { yaw: median(pts.map((p) => p.g.yaw)), pitch: median(pts.map((p) => p.g.pitch)) };
}

// Split the drive into glances away from the road. Each glance:
// { start, end, dur, peakYaw, peakPitch, lost }  (yaw/pitch relative to baseline,
// still image frame; lost = the face left the picture during the glance, which
// happens on big shoulder checks).
export function findGlances(driver, base, o = GLANCE) {
  if (!base) return [];
  const rel = driver.map((s) => {
    const g = gaze(s, o);
    return { t: s.t, g: g && { yaw: g.yaw - base.yaw, pitch: g.pitch - base.pitch } };
  });
  // "ahead" is an ellipse around the normal gaze; outside it = a glance
  const away = (g) => g && (g.yaw / o.aheadYaw) ** 2 + (g.pitch / o.aheadPitch) ** 2 > 1;
  const out = [];
  let cur = null;
  for (let i = 0; i < rel.length; i++) {
    const { t, g } = rel[i];
    // a lost face continues a glance that was already under way (a shoulder
    // check turns the face out of view); otherwise it is just a gap
    // the face can vanish between two frames on a fast shoulder check: if the
    // last sample was already turning, the loss starts a glance
    const prev = rel[i - 1]?.g;
    const turning = !g && prev && Math.abs(prev.yaw) >= o.aheadYaw * 0.5;
    let isAway = g ? away(g) : !!cur || turning;
    // a face missing for ages is a covered or moved phone, not a glance
    if (!g && cur && cur.lostSince != null && t - cur.lostSince > o.maxLostSec) {
      close(cur, cur.lostSince);
      cur = null;
      isAway = false;
    }
    if (isAway) {
      if (!cur) cur = { start: t, end: t, peakYaw: 0, peakPitch: 0, lost: false, samples: 0 };
      cur.end = t;
      cur.samples++;
      if (!g) { cur.lost = true; cur.lostSince ??= t; cur.lostN = (cur.lostN || 0) + 1; }
      else {
        cur.lostSince = null;
        if (Math.abs(g.yaw) > Math.abs(cur.peakYaw)) cur.peakYaw = g.yaw;
        if (Math.abs(g.pitch) > Math.abs(cur.peakPitch)) cur.peakPitch = g.pitch;
      }
    } else if (cur) {
      close(cur, rel[i].t);
      cur = null;
    }
  }
  if (cur) close(cur, cur.end + stepOf(rel));
  return out.filter((x) => x.dur >= o.minGlanceSec);

  function close(c, endT) {
    c.dur = +(endT - c.start).toFixed(2);
    c.end = endT;
    // a face lost with almost no turn first is a hand or a glare, not a glance
    // (Errors here lean toward "a check was seen": we would rather miss a
    // mistake than blame the driver for one they didn't make.)
    if (c.lost && Math.abs(c.peakYaw) < o.aheadYaw * 0.5 && Math.abs(c.peakPitch) < o.aheadPitch) return;
    // one missing frame is a blink of the detector; a real out-of-view head
    // turn loses the face for several frames in a row
    c.lostLong = (c.lostN || 0) >= 2;
    delete c.samples; delete c.lostSince; delete c.lostN;
    out.push(c);
  }
}

const stepOf = (xs) => (xs.length > 1 ? xs[1].t - xs[0].t : 0.25);

// Which image direction is the driver's RIGHT? +1 = image right, -1 = image left.
// Clue 1: the rear-view mirror is up and toward the car's centre, i.e. the
// driver's right in Canada. Glances that go up and a little sideways point there.
// Clue 2 (stronger, when manoeuvres are known): drivers turn their head toward
// the side they turn or change lanes to.
// Returns { sign, confidence: 'high'|'low'|'none', votes }.
export function calibrateSide(glances, maneuvers = [], o = GLANCE) {
  let score = 0, votes = 0;
  for (const m of maneuvers) {
    if (!m.direction || m.confidence === 'low') continue;
    const want = m.direction === 'right' ? 1 : -1;
    const near = glances.filter((g) => g.end >= m.t - 6 && g.start <= m.t + 1 && Math.abs(g.peakYaw) >= 25);
    if (!near.length) continue;
    const big = near.reduce((a, g) => (Math.abs(g.peakYaw) > Math.abs(a.peakYaw) ? g : a));
    score += 2 * want * Math.sign(big.peakYaw);
    votes++;
  }
  const mirrorish = glances.filter((g) => !g.lost && g.peakPitch >= o.rearMirrorMinUp + 2 &&
    Math.abs(g.peakYaw) >= o.aheadYaw && Math.abs(g.peakYaw) <= 40);
  for (const g of mirrorish) { score += Math.sign(g.peakYaw); votes++; }
  if (!votes || score === 0) return { sign: 1, confidence: 'none', votes };
  const strength = Math.abs(score) / (2 * Math.max(1, votes));
  const confidence = votes >= o.sideMinGlances && strength >= 0.35 ? 'high' : 'low';
  return { sign: Math.sign(score), confidence, votes };
}

// Name each glance from the driver's point of view, using the side found above.
// zone: 'left-mirror' | 'rear-mirror' | 'right-mirror' | 'left-shoulder' |
//       'right-shoulder' | 'down' | 'other'
export function labelGlances(glances, side, o = GLANCE) {
  return glances.map((g) => {
    const yaw = g.peakYaw * side.sign;  // + = driver's right
    const pitch = g.peakPitch;
    const ay = Math.abs(yaw);
    let zone = 'other', sure = true;
    if (pitch <= o.downPitch && ay < 35) zone = 'down';
    else if (ay >= o.shoulderYaw || (g.lostLong && ay >= 25)) zone = yaw > 0 ? 'right-shoulder' : 'left-shoulder';
    else if (yaw > 0 && pitch >= o.rearMirrorMinUp && ay <= 40) zone = 'rear-mirror';
    else if (ay >= o.aheadYaw && ay <= o.mirrorMaxYaw) {
      zone = yaw > 0 ? 'right-mirror' : 'left-mirror';
      // a sideways look in the 45-60 degree band could be either
      sure = ay < o.mirrorMaxYaw - 5;
    }
    if (side.confidence === 'none' && zone !== 'down' && zone !== 'other') sure = false;
    return { ...g, yaw: Math.round(yaw), pitch: Math.round(pitch), zone, sure };
  });
}

// Eyes-off-road moments: looking down for 2 s or more while moving.
// (2 s is the threshold road-safety research ties to a sharp rise in crash risk.)
export function eyesOffRoad(labelled, moving = () => null, minSec = 2) {
  return labelled.filter((g) => g.zone === 'down' && g.dur >= minSec && moving(g.start) !== false)
    .map((g) => ({ t: g.start, dur: g.dur, sure: g.sure }));
}

// Everything above in one call.
// People turn their eyes the same way as their head. If, over a drive, the
// eye reading runs opposite to the head, this phone/video reports eyes the
// other way round, so flip it. Returns +1, -1, or 0 (not enough to tell:
// then eyes are left out of the angle and only used as a "maybe looked" hint).
export function eyeSign(driver) {
  const pts = driver.filter((s) => s.yaw != null && s.eyeYaw != null);
  if (pts.length < 20) return 0;
  const hm = median(pts.map((s) => s.yaw)), em = median(pts.map((s) => s.eyeYaw));
  let agree = 0, n = 0;
  for (const s of pts) {
    const dh = s.yaw - hm, de = s.eyeYaw - em;
    if (Math.abs(dh) < 10 || Math.abs(de) < 3) continue;
    n++; if (Math.sign(dh) === Math.sign(de)) agree++;
  }
  if (n < 10) return 0;
  return agree / n >= 0.7 ? 1 : agree / n <= 0.3 ? -1 : 0;
}

export function analyseGlances(driver, { maneuvers = [], moving = () => null } = {}, o0 = GLANCE) {
  const es = eyeSign(driver);
  const o = { ...o0, eyeWeight: o0.eyeWeight * es };
  const base = baseline(driver, moving, o);
  const raw = findGlances(driver, base, o);
  const side = calibrateSide(raw, maneuvers, o);
  const glances = labelGlances(raw, side, o);
  return { base, side, glances, eyesOff: eyesOffRoad(glances, moving), opts: o, eyeSign: es };
}
