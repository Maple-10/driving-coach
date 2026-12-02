// What the phone's GPS adds: speed against the posted limit, hard braking and
// hard acceleration. Pure functions (unit tested) plus a small tile loader.
//
// Speed limits come from OpenStreetMap, cut into small tiles that the app
// downloads for the area you drive in (tools/build-speed-tiles.mjs). Your
// position never leaves the phone: only "which ~2 km square" is fetched,
// from Dryv's own site. Where a road has no limit in the map, we say nothing.

export const GPS = {
  maxAccM: 12,            // ignore fixes less accurate than this
  matchM: 18,             // a road must be this close to count
  ambiguousM: 30,         // another road with a DIFFERENT limit this close = not sure which road
  headingTolDeg: 35,
  overSure: 6,            // km/h over the limit (beyond GPS error) for a fault...
  overSureSec: 5,         // ...held this long
  overAdvice: 1,          // smaller overs are tips, not faults
  hardBrakeG: 0.45,       // telematics insurers use about 0.4-0.45 g for "hard braking"
  hardBrakeAdviceG: 0.32,
  hardAccelG: 0.4,
  tileDeg: 0.02,          // tile size, about 2.2 km north-south
};

const G = 9.81;
const R = 6371000;
const rad = Math.PI / 180;

export const tileKey = (lat, lng, o = GPS) => `${Math.floor(lat / o.tileDeg)}_${Math.floor(lng / o.tileDeg)}`;

// Metres between two points, and the distance from a point to a segment.
function toXY(lat, lng, lat0) { return [lng * rad * R * Math.cos(lat0 * rad), lat * rad * R]; }
export function pointSegM(p, a, b) {
  const lat0 = p[0];
  const [px, py] = toXY(p[0], p[1], lat0), [ax, ay] = toXY(a[0], a[1], lat0), [bx, by] = toXY(b[0], b[1], lat0);
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  const k = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return { d: Math.hypot(px - (ax + k * dx), py - (ay + k * dy)), bearing: (Math.atan2(dx, dy) / rad + 360) % 360 };
}

const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// The posted limit (km/h) at one GPS fix, or null when we can't be sure.
// ways: [{ s: limit km/h | null, p: [[lat, lng], ...], oneway?: bool, c?: 'r' | 'b' }]
export function limitAt(fix, ways, o = GPS) {
  if (fix.lat == null || (fix.acc != null && fix.acc > o.maxAccM)) return null;
  const p = [fix.lat, fix.lng];
  const near = [];
  for (const w of ways) {
    if (w.s == null) continue; // a mapped street with no posted limit: never guess
    let best = null;
    for (let i = 1; i < w.p.length; i++) {
      const r = pointSegM(p, w.p[i - 1], w.p[i]);
      if (!best || r.d < best.d) best = r;
    }
    if (best && best.d <= o.ambiguousM) near.push({ s: w.s, d: best.d, bearing: best.bearing, oneway: w.oneway });
  }
  // the road we're on: close, and pointing the way we're driving
  const fits = near.filter((n) => n.d <= o.matchM && (fix.heading == null ||
    angDiff(n.bearing, fix.heading) <= o.headingTolDeg || (!n.oneway && angDiff(n.bearing + 180, fix.heading) <= o.headingTolDeg)));
  if (!fits.length) return null;
  // bridges, ramps and side streets: if any nearby road has a different limit, stay quiet
  const limits = new Set(near.map((n) => n.s));
  return limits.size === 1 ? fits[0].s : null;
}

// Speeding stretches from GPS fixes that have a limit attached.
// fixes: [{ t, speed (km/h), limit (km/h) | null }]
// Returns [{ start, end, limit, maxKmh, sure }]
export function speedingEpisodes(fixes, o = GPS) {
  const out = [];
  let cur = null;
  const close = () => {
    if (!cur) return;
    const dur = cur.end - cur.start;
    const sure = cur.maxOver >= o.overSure && cur.sureSec >= o.overSureSec;
    if (dur >= 2) out.push({ start: cur.start, end: cur.end, limit: cur.limit, maxKmh: Math.round(cur.maxKmh), sure });
    cur = null;
  };
  for (let i = 0; i < fixes.length; i++) {
    const f = fixes[i];
    const over = f.limit != null && f.speed != null ? f.speed - f.limit : null;
    if (over != null && over >= o.overAdvice && (!cur || cur.limit === f.limit)) {
      if (!cur) cur = { start: f.t, end: f.t, limit: f.limit, maxKmh: f.speed, maxOver: over, sureSec: 0, lastT: f.t };
      if (over >= o.overSure) cur.sureSec += f.t - cur.lastT;
      cur.end = f.t; cur.lastT = f.t;
      cur.maxKmh = Math.max(cur.maxKmh, f.speed); cur.maxOver = Math.max(cur.maxOver, over);
    } else close();
  }
  close();
  return out;
}

// Hard braking and hard acceleration from GPS speed (1 fix a second is enough:
// a hard stop lasts a couple of seconds). Two checks keep GPS glitches out:
// the fixes must be accurate, and the change must last two intervals in a row.
// Returns [{ t, kind: 'brake'|'accel', g, sure }]
export function harshEvents(gps, o = GPS) {
  const f = (gps || []).filter((g) => g.speed != null && (g.acc == null || g.acc <= o.maxAccM));
  const acc = [];
  for (let i = 1; i < f.length; i++) {
    const dt = f[i].t - f[i - 1].t;
    if (dt <= 0 || dt > 2.5) { acc.push(null); continue; }
    acc.push({ t: f[i - 1].t, a: ((f[i].speed - f[i - 1].speed) / 3.6) / dt });
  }
  const out = [];
  for (let i = 1; i < acc.length; i++) {
    const a = acc[i - 1], b = acc[i];
    if (!a || !b) continue;
    const both = Math.sign(a.a) === Math.sign(b.a) ? Math.min(Math.abs(a.a), Math.abs(b.a)) / G : 0;
    const kind = a.a < 0 ? 'brake' : 'accel';
    const limit = kind === 'brake' ? o.hardBrakeAdviceG : o.hardAccelG;
    if (both < limit) continue;
    if (out.length && a.t - out[out.length - 1].t < 4) {
      const last = out[out.length - 1];
      if (last.kind === kind) { last.g = Math.max(last.g, Math.round(both * 100) / 100); last.sure ||= kind === 'brake' ? both >= o.hardBrakeG : true; continue; }
    }
    out.push({ t: a.t, kind, g: Math.round(both * 100) / 100, sure: kind === 'brake' ? both >= o.hardBrakeG : true });
  }
  return out;
}

// Attach limits to fixes using whatever tiles are loaded.
export function withLimits(gps, tiles) {
  return (gps || []).map((g) => {
    if (g.lat == null) return { ...g, limit: null };
    const ways = tiles[tileKey(g.lat, g.lng)] || [];
    return { ...g, limit: ways.length ? limitAt(g, ways) : null };
  });
}

// --- browser: fetch the speed-limit tiles a drive passed through ------------------
// Returns { key: ways[] }. Missing tiles (no data) are simply empty.
export async function loadSpeedTiles(gps, base = new URL('../../speed/', import.meta.url)) {
  const keys = new Set();
  for (const g of gps || []) if (g.lat != null) keys.add(tileKey(g.lat, g.lng));
  const tiles = {};
  await Promise.all([...keys].map(async (k) => {
    try {
      const res = await fetch(new URL(`${k}.json`, base));
      tiles[k] = res.ok ? await res.json() : [];
    } catch { tiles[k] = []; }
  }));
  return tiles;
}
