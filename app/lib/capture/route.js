// More of the Ontario road-test checklist, from GPS, the map and the cameras:
// curves, three-point turns, roadside stops, going through intersections, and
// which kind of street each moment happened on (residential or business).
// Pure functions, unit tested with simulated drives (test/route.test.mjs).
//
// Same rule as fuse.js: a mistake is only called when the evidence is clear.
// Anything less goes to `unsure`, never scored.

import { pointSegM, tileKey, GPS } from './gps.js';

export const ROUTE = {
  maxAccM: 12,
  // curves: a bend taken at speed (intersection turns are slower and tighter)
  curveMinKmh: 30, curveRateDegS: 3, curveMinSec: 3, curveMinDeg: 25,
  curveTooFast: 4.0,      // m/s^2 sideways (about 0.4 g): too fast, called as a mistake
  curveAdvice: 3.5,       // between this and curveTooFast: a tip, not a mistake
  // three-point turn: facing the other way, slow the whole time, 2+ stops, in a small space
  tptMaxSec: 90, tptMaxKmh: 15, tptMinStops: 2, tptMaxM: 40, tptMinDeg: 150,
  stopKmh: 2, stopSec: 1,
  lookBeforeMove: 3,      // seconds before each move to look around
  // roadside stop: pull over to the right, wait, pull back out
  roadsideStopSec: 5, roadsideBefore: 15, roadsideAfter: 25, signSec: 8,
  // intersections (with traffic lights, from the map): look both ways before entering
  junctionM: 20, straightDeg: 30, lookBefore: 6, lookAfter: 1, sideYaw: 20, faceCoverage: 0.8,
  // road kind at a moment: nearest mapped road within this distance
  roadM: 18,
};

const rad = Math.PI / 180;
const R = 6371000;
const signedDiff = (a, b) => ((b - a + 540) % 360) - 180;   // from a to b, -180..180
const metres = (a, b) => {
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const good = (gps, o) => (gps || []).filter((g) => g.speed != null && (g.acc == null || g.acc <= o.maxAccM));
const meanHeading = (fixes) => {
  const hs = fixes.filter((f) => f.heading != null);
  if (!hs.length) return null;
  const x = hs.reduce((s, f) => s + Math.sin(f.heading * rad), 0), y = hs.reduce((s, f) => s + Math.cos(f.heading * rad), 0);
  return (Math.atan2(x, y) / rad + 360) % 360;
};

// --- curves -----------------------------------------------------------------------
// Returns [{ t, end, deg, kmh, latG, ok, sure }]. Sideways pull = speed x turn rate.
export function curves(gps, o = ROUTE) {
  const f = good(gps, o).filter((g) => g.heading != null);
  const out = [];
  let cur = null;
  const close = () => {
    if (cur && cur.end - cur.t >= o.curveMinSec && Math.abs(cur.deg) >= o.curveMinDeg && cur.n >= 3) {
      const lat = cur.lat.sort((a, b) => b - a);
      const peak = lat[1] ?? lat[0];   // second highest: one noisy fix can't fail a curve
      const ok = peak < o.curveTooFast;
      out.push({ t: cur.t, end: cur.end, deg: Math.round(cur.deg), kmh: Math.round(cur.kmh), latG: Math.round(peak / 9.81 * 100) / 100,
        ok, sure: ok || cur.n >= 4, advice: ok && peak >= o.curveAdvice });
    }
    cur = null;
  };
  for (let i = 1; i < f.length; i++) {
    const a = f[i - 1], b = f[i], dt = b.t - a.t;
    if (dt <= 0 || dt > 2.5) { close(); continue; }
    const rate = signedDiff(a.heading, b.heading) / dt;          // deg/s
    const kmh = (a.speed + b.speed) / 2;
    const bending = kmh >= o.curveMinKmh && Math.abs(rate) >= o.curveRateDegS && (!cur || Math.sign(rate) === Math.sign(cur.deg));
    if (!bending) { close(); continue; }
    if (!cur) cur = { t: a.t, end: b.t, deg: 0, kmh: 0, lat: [], n: 1 };
    cur.end = b.t; cur.deg += rate * dt; cur.kmh = Math.max(cur.kmh, kmh); cur.n++;
    cur.lat.push((kmh / 3.6) * Math.abs(rate) * rad);
  }
  close();
  return out;
}

// --- stops (any reason) -------------------------------------------------------------
export function stopsFromGps(gps, o = ROUTE) {
  const f = good(gps, o);
  const out = [];
  let cur = null;
  for (const g of f) {
    if (g.speed <= o.stopKmh) { if (!cur) cur = { start: g.t, end: g.t }; cur.end = g.t; }
    else if (cur) { if (cur.end - cur.start >= o.stopSec) out.push(cur); cur = null; }
  }
  if (cur && cur.end - cur.start >= o.stopSec) out.push(cur);
  return out;
}

// Did the driver look around in the seconds before t? true / false / null (can't tell).
function lookedAround(t, before, { driver, glances, side }, o) {
  if (!driver?.length) return null;
  const win = driver.filter((s) => s.t >= t - before && s.t <= t);
  if (!win.length) return null;
  const inWin = (g) => g.end >= t - before && g.start <= t;
  const big = glances.some((g) => inWin(g) && (/shoulder/.test(g.zone) || Math.abs(g.yaw) >= 45 || g.lost));
  if (big) return true;
  const cover = win.filter((s) => s.yaw != null).length / win.length;
  const anyLook = glances.some((g) => inWin(g) && g.zone !== 'down');
  // only "no" when the face was in view and there was no glance at all
  if (cover >= o.faceCoverage && side.confidence !== 'none' && !anyLook) return false;
  return null;
}

// --- three-point turns ----------------------------------------------------------------
// Returns [{ t, end, moves, looks: [true|false|null], ok, sure }]
export function threePointTurns(gps, cams = {}, o = ROUTE) {
  const f = good(gps, o);
  const stops = stopsFromGps(f, o);
  const out = [];
  let skipUntil = -Infinity;
  for (let i = 0; i < stops.length; i++) {
    const first = stops[i];
    if (first.start < skipUntil) continue;
    // back up to where the car slowed below the limit
    const before = f.filter((g) => g.t < first.start);
    let k = before.length - 1;
    while (k >= 0 && before[k].speed <= o.tptMaxKmh) k--;
    if (k < 0) continue;
    const startT = before[k].t;
    const inH = meanHeading(before.slice(Math.max(0, k - 3), k + 1));
    // forward to where it speeds up again
    const after = f.filter((g) => g.t > first.end);
    const j = after.findIndex((g) => g.speed > o.tptMaxKmh);
    if (j < 0) continue;
    const endT = after[j].t;
    if (endT - startT > o.tptMaxSec) continue;
    const outH = meanHeading(after.slice(j, j + 4));
    if (inH == null || outH == null || Math.abs(signedDiff(inH, outH)) < o.tptMinDeg) continue;
    const inside = stops.filter((s) => s.start >= startT && s.end <= endT);
    if (inside.length < o.tptMinStops) continue;   // a U-turn doesn't stop twice
    const a = before[k], b = after[j];
    if (a.lat != null && b.lat != null && metres(a, b) > o.tptMaxM) continue;
    // each move starts when the car pulls away from a stop
    const looks = inside.map((s) => lookedAround(s.end, o.lookBeforeMove, cams, o));
    const known = looks.filter((l) => l != null);
    const ok = known.length ? known.every(Boolean) : null;
    out.push({ t: startT, end: endT, moves: inside.length + 1, looks, ok, sure: ok === false ? looks.every((l) => l != null) : ok === true });
    skipUntil = endT;
  }
  return out;
}

// --- roadside stops ----------------------------------------------------------------------
// The examiner asks you to pull over on the right, stop, then move back into traffic.
// maneuvers: fuse.js checked manoeuvres; signStops: stop-sign stops (times to skip).
// Returns [{ t, end, parts: [{ what, ok }], ok, sure }]
export function roadsideStops(gps, maneuvers = [], signStops = [], o = ROUTE) {
  const out = [];
  for (const s of stopsFromGps(gps, o)) {
    if (s.end - s.start < o.roadsideStopSec) continue;
    if (signStops.some((x) => Math.abs(x.t - s.start) <= o.signSec)) continue;
    const into = maneuvers.filter((m) => m.kind === 'lane' && m.direction === 'right' && m.t <= s.start && m.t >= s.start - o.roadsideBefore).pop();
    const outOf = maneuvers.find((m) => m.kind === 'lane' && m.direction === 'left' && m.t >= s.end && m.t <= s.end + o.roadsideAfter);
    if (!into || !outOf) continue;   // stopped in traffic (a light, a queue): not a roadside stop
    const parts = [];
    const add = (what, v, sure) => { if (v === true || (v === false && sure)) parts.push({ what, ok: v }); };
    add('signal-in', into.signal, into.sure?.signal);
    add('signal-out', outOf.signal, outOf.sure?.signal);
    add('shoulder-out', outOf.shoulder, outOf.sure?.shoulder);
    const ok = parts.length ? parts.every((p) => p.ok) : null;
    out.push({ t: into.t, end: outOf.t, parts, ok, sure: ok != null });
  }
  return out;
}

// --- intersections ------------------------------------------------------------------------
// signals: [[lat, lng], ...] traffic lights from the map. Going straight through
// one: did the driver look left and right before entering?
// Returns [{ t, kmh, left, right, ok, sure }]
export function throughIntersections(gps, signals = [], cams = {}, o = ROUTE) {
  const f = good(gps, o).filter((g) => g.lat != null);
  if (!signals.length || !f.length) return [];
  const out = [];
  let skipUntil = -Infinity;
  for (const [lat, lng] of signals) {
    const p = { lat, lng };
    let best = null, bd = o.junctionM;
    for (const g of f) { const d = metres(g, p); if (d < bd) { bd = d; best = g; } }
    if (!best || best.t < skipUntil) continue;
    const near = f.filter((g) => Math.abs(g.t - best.t) <= 6 && metres(g, p) <= 60);
    const hIn = meanHeading(near.filter((g) => g.t < best.t)), hOut = meanHeading(near.filter((g) => g.t > best.t));
    if (hIn == null || hOut == null || Math.abs(signedDiff(hIn, hOut)) > o.straightDeg) continue;   // turns are checked elsewhere
    // when the car entered: the last stop before the light, or the closest point
    const enterT = best.t;
    let left = null, right = null, sure = false;
    const { driver, glances = [], side = { confidence: 'none' } } = cams;
    if (driver?.length) {
      const inWin = (g) => g.end >= enterT - o.lookBefore && g.start <= enterT + o.lookAfter && g.zone !== 'down';
      const looks = glances.filter(inWin);
      left = looks.some((g) => g.yaw <= -o.sideYaw || /^left/.test(g.zone));
      right = looks.some((g) => g.yaw >= o.sideYaw || /^right/.test(g.zone));
      const win = driver.filter((s) => s.t >= enterT - o.lookBefore && s.t <= enterT + o.lookAfter);
      const cover = win.length ? win.filter((s) => s.yaw != null).length / win.length : 0;
      // "didn't look" only when the face was in view and there was no glance at all
      sure = cover >= o.faceCoverage && side.confidence !== 'none' && (left && right || !looks.length);
    }
    const ok = left == null ? null : left && right;
    out.push({ t: enterT, kmh: Math.round(best.speed), left, right, ok, sure: ok == null ? false : sure });
    skipUntil = best.t + 10;
  }
  return out.sort((a, b) => a.t - b.t);
}

// --- what kind of street ---------------------------------------------------------------------
// ways carry c: 'r' (residential street) or 'b' (business area) from the map tiles.
// Returns 'r' | 'b' | null for a GPS fix. Only when every nearby mapped road agrees.
export function roadKind(fix, tiles, o = ROUTE) {
  if (!fix || fix.lat == null || !tiles) return null;
  const ways = tiles[tileKey(fix.lat, fix.lng, GPS)] || [];
  const kinds = new Set();
  for (const w of ways) {
    if (!w.p) continue;
    let d = Infinity;
    for (let i = 1; i < w.p.length; i++) d = Math.min(d, pointSegM([fix.lat, fix.lng], w.p[i - 1], w.p[i]).d);
    if (d <= o.roadM) kinds.add(w.c || null);
  }
  return kinds.size === 1 ? [...kinds][0] : null;
}

// The traffic lights in the tiles a drive passed through (signals/<key>.json).
export async function loadSignals(gps, base) {
  const keys = new Set();
  for (const g of gps || []) if (g.lat != null) keys.add(tileKey(g.lat, g.lng, GPS));
  const all = [];
  await Promise.all([...keys].map(async (k) => {
    try { const r = await fetch(new URL(`${k}.json`, base)); if (r.ok) all.push(...(await r.json())); } catch { /* no data there */ }
  }));
  return all;
}
