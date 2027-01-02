// The phone's motion sensors (gyroscope + accelerometer) during a drive.
// The gyroscope measures the car turning directly, so it is the most reliable
// way to find turns and lane changes. It works in any mount position: we use
// gravity to find which way is "up" and measure rotation around that.
//
// Pure functions first (unit tested), then the browser recorder.

export const IMU = {
  rate: 20,               // samples kept per second
  turnDeg: 60,            // heading change for a turn...
  turnWithinSec: 12,      // ...within this long
  turnStartDegPerSec: 4,  // the turn begins once rotating faster than this
  laneMinM: 2.2,          // lane change: sideways move of 2.2-5 m...
  laneMaxM: 5.0,
  laneWithinSec: 8,       // ...within this long...
  laneReturnDeg: 6,       // ...ending pointed the same way (within 6 degrees)
  laneMinPeakDeg: 2.5,    // and steering at least this much on the way
  stillWindowSec: 1,
};

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);

// Rotation rate around "up", in deg/s. + = turning left (counter-clockwise
// seen from above), by the W3C DeviceMotion conventions. gravity: the device's
// accelerationIncludingGravity averaged (points up when the phone is at rest).
// rot: rotationRate { alpha (z), beta (x), gamma (y) } in deg/s.
export function yawRate(rot, gravity) {
  const g = norm(gravity);
  if (!g || !rot) return null;
  const w = [rot.beta ?? 0, rot.gamma ?? 0, rot.alpha ?? 0]; // x, y, z
  return dot(w, gravity) / g;
}

// Gyros drift a little (a constant offset) and are noisy. Most of a drive is
// straight, so the median rate is the offset; a 0.5 s moving average removes
// the noise. Returns new samples with a cleaned yawRate.
export function cleanYaw(samples, o = IMU) {
  const rates = samples.map((s) => s.yawRate).filter((x) => x != null).sort((a, b) => a - b);
  const bias = rates.length ? rates[rates.length >> 1] : 0;
  const half = Math.max(1, Math.round(o.rate * 0.25));
  const raw = samples.map((s) => (s.yawRate == null ? 0 : s.yawRate - bias));
  const out = [];
  let sum = 0;
  for (let i = 0; i < raw.length + half; i++) {
    if (i < raw.length) sum += raw[i];
    if (i - 2 * half - 1 >= 0) sum -= raw[i - 2 * half - 1];
    const c = i - half;
    if (c >= 0 && c < raw.length) {
      const n = Math.min(raw.length - 1, c + half) - Math.max(0, c - half) + 1;
      out.push({ ...samples[c], yawRate: sum / n });
    }
  }
  return out;
}

// Heading (degrees) over time from yaw-rate samples [{ t, yawRate }].
export function integrateHeading(samples) {
  let h = 0;
  return samples.map((s, i) => {
    if (i) h += ((s.yawRate ?? 0) + (samples[i - 1].yawRate ?? 0)) / 2 * (s.t - samples[i - 1].t);
    return { t: s.t, heading: h };
  });
}

// Turns: heading changes by >= turnDeg within turnWithinSec.
// sign: +1 if + yaw rate = left (spec), -1 if this phone reports it reversed.
export function turnsFromGyro(rawSamples, { sign = 1 } = {}, o = IMU) {
  const samples = cleanYaw(rawSamples, o);
  const hd = integrateHeading(samples);
  const out = [];
  let i = 0;
  while (i < hd.length) {
    let found = null;
    for (let j = i + 1; j < hd.length && hd[j].t - hd[i].t <= o.turnWithinSec; j++) {
      const d = hd[j].heading - hd[i].heading;
      if (Math.abs(d) >= o.turnDeg) { found = { j, d }; break; }
    }
    if (!found) { i++; continue; }
    // start = first sample in the window rotating faster than turnStartDegPerSec
    let k = i;
    while (k < found.j && Math.abs(samples[k].yawRate ?? 0) < o.turnStartDegPerSec) k++;
    // end = when rotation settles again
    let e = found.j;
    while (e < hd.length - 1 && Math.abs(samples[e].yawRate ?? 0) >= o.turnStartDegPerSec) e++;
    const total = hd[e].heading - hd[k].heading;
    out.push({
      t: hd[k].t, end: hd[e].t, kind: 'turn',
      direction: total * sign > 0 ? 'left' : 'right',
      degrees: Math.round(Math.abs(total)), source: 'gyro', confidence: 'high',
    });
    i = e + 1;
  }
  return out;
}

// Lane changes: an S-shaped steer. Heading swings out and back, and the car
// ends up 2.2-5 m to one side (sideways distance = speed x sin(heading)).
// speedAt(t) -> km/h | null. Without speed, lane changes are not looked for.
export function laneChangesFromGyro(rawSamples, speedAt, { sign = 1, exclude = [] } = {}, o = IMU) {
  const samples = cleanYaw(rawSamples, o);
  const hd = integrateHeading(samples);
  const out = [];
  const dt = samples.length > 1 ? samples[1].t - samples[0].t : 1 / o.rate;
  for (let i = 0; i < hd.length; i++) {
    const t0 = hd[i].t;
    if (exclude.some((x) => t0 >= x.t - 2 && t0 <= (x.end ?? x.t) + 2)) continue;
    if (out.length && t0 < out[out.length - 1].end) continue;
    if (Math.abs(samples[i].yawRate ?? 0) < 1) continue; // must start with a steer
    let lateral = 0, peak = 0;
    for (let j = i + 1; j < hd.length && hd[j].t - t0 <= o.laneWithinSec; j++) {
      const v = speedAt(hd[j].t);
      if (v == null || v < 15) { lateral = NaN; break; }
      const rel = hd[j].heading - hd[i].heading;
      if (Math.abs(rel) > Math.abs(peak)) peak = rel;
      lateral += (v / 3.6) * Math.sin((rel * Math.PI) / 180) * dt;
      // S-shape: steered out by at least laneMinPeakDeg, then came back to
      // within a quarter of that (a curve or a slow drift never comes back)
      const back = Math.abs(peak) >= o.laneMinPeakDeg && Math.abs(rel) <= Math.min(o.laneReturnDeg / 3, Math.abs(peak) * 0.25);
      if (back && Math.abs(lateral) >= o.laneMinM && Math.abs(lateral) <= o.laneMaxM && hd[j].t - t0 >= 2) {
        out.push({
          t: t0, end: hd[j].t, kind: 'lane',
          direction: lateral * sign > 0 ? 'left' : 'right',
          lateralM: Math.round(Math.abs(lateral) * 10) / 10, source: 'gyro', confidence: 'high',
        });
        break;
      }
      if (Math.abs(rel) > 25) break; // that's a turn or a curve, not a lane change
    }
  }
  return out;
}

// Is the gyro's left/right reversed on this phone? Compare with GPS heading
// changes (compass headings grow clockwise, so a left turn makes them SHRINK).
// Returns +1 (as specified), -1 (reversed) or 0 (can't tell).
export function gyroSignFromGps(samples, gps) {
  const hd = integrateHeading(cleanYaw(samples));
  const at = (t) => { let b = null; for (const h of hd) { if (h.t > t) break; b = h; } return b?.heading ?? null; };
  let agree = 0, n = 0;
  const fixes = (gps || []).filter((g) => g.heading != null && (g.speed ?? 0) >= 10);
  for (let i = 1; i < fixes.length; i++) {
    const a = fixes[i - 1], b = fixes[i];
    if (b.t - a.t > 3) continue;
    const dGps = ((b.heading - a.heading + 540) % 360) - 180;
    const ha = at(a.t), hb = at(b.t);
    if (ha == null || hb == null || Math.abs(dGps) < 8) continue;
    agree += Math.sign(hb - ha) === -Math.sign(dGps) ? 1 : -1;
    n++;
  }
  if (n < 3) return 0;
  return agree / n > 0.5 ? 1 : agree / n < -0.5 ? -1 : 0;
}

// Stillness from the accelerometer: road vibration stops when the car stops.
// Returns [{ t, still }] once per second, relative to this drive's own vibration.
export function stillness(samples, o = IMU) {
  const mags = samples.map((s) => s.accMag).filter((x) => x != null);
  if (mags.length < o.rate * 10) return [];
  const per = Math.round(o.rate * o.stillWindowSec);
  const stds = [];
  for (let i = 0; i + per <= samples.length; i += per) {
    const w = samples.slice(i, i + per).map((s) => s.accMag ?? 0);
    const m = w.reduce((a, b) => a + b, 0) / w.length;
    stds.push({ t: samples[i].t, sd: Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / w.length) });
  }
  const sorted = stds.map((s) => s.sd).sort((a, b) => a - b);
  const moving = sorted[Math.floor(sorted.length * 0.75)];
  return stds.map((s) => ({ t: s.t, still: s.sd < moving * 0.25 }));
}

// --- browser ------------------------------------------------------------------

// iPhones need a tap-triggered permission request before motion data flows.
export async function askMotionPermission() {
  const D = window.DeviceMotionEvent;
  if (D && typeof D.requestPermission === 'function') {
    try { return (await D.requestPermission()) === 'granted'; } catch { return false; }
  }
  return !!D;
}

// Record motion during a drive. elapsed() -> seconds since the drive began.
// Keeps 20 samples a second: { t, yawRate, accMag }.
export function recordMotion(elapsed, o = IMU) {
  const samples = [];
  let gravity = null, last = -1;
  const onMotion = (e) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null) return;
    const v = [g.x, g.y, g.z];
    gravity = gravity ? gravity.map((x, i) => x * 0.98 + v[i] * 0.02) : v; // slow average = gravity
    const t = elapsed();
    if (t - last < 1 / o.rate) return;
    last = t;
    const a = e.acceleration;
    const accMag = a && a.x != null ? Math.hypot(a.x, a.y, a.z) : Math.abs(Math.hypot(...v) - 9.81);
    const yr = yawRate(e.rotationRate, gravity);
    samples.push({ t: Math.round(t * 100) / 100, yawRate: yr == null ? null : Math.round(yr * 100) / 100, accMag: Math.round(accMag * 1000) / 1000 });
  };
  addEventListener('devicemotion', onMotion);
  return { stop() { removeEventListener('devicemotion', onMotion); return samples; }, samples, get count() { return samples.length; } };
}
