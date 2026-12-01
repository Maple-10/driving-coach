// Following distance: how many seconds behind the car ahead you are.
// Ontario's Driver's Handbook asks for at least 2 seconds in good conditions.
//
// From the object detector's car/truck/bus boxes on the road camera:
//   distance ~= real vehicle width * focal length / box width in pixels
//   gap in seconds = distance / your speed (GPS)
// A monocular estimate is rough (+/- 20-25%), so only clear cases are flagged:
// under 1.2 s, held for 3 s or more, above 30 km/h. Pure functions, unit tested.

export const HEADWAY = {
  hfovDeg: 68,            // typical phone main camera, landscape
  widthM: { car: 1.8, truck: 2.5, bus: 2.55, motorcycle: 0.8 },
  laneHalfFrac: 0.16,     // without lane lines: the middle third of the picture is our lane
  minKmh: 30,
  tooCloseSec: 1.2,       // flagged as a fault
  closeSec: 2.0,          // the handbook's 2-second rule: shown as advice only
  minHoldSec: 3,
};

// The vehicle directly ahead in our lane, or null.
// dets: [{ label, score, box: { x, y, w, h } }] in pixels of a frame frameW wide.
// lane (optional): { xl, xr } where our lane lines reach the bottom of the frame.
export function leadVehicle(dets, frameW, frameH, lane = null, o = HEADWAY) {
  const cands = dets.filter((d) => o.widthM[d.label] && d.score >= 0.4);
  const mid = frameW / 2;
  const inLane = (d) => {
    const cx = d.box.x + d.box.w / 2;
    if (lane && lane.xl != null && lane.xr != null) {
      // lane edges at the box's bottom row, by straight-line perspective toward the middle
      const bottom = d.box.y + d.box.h;
      const k = Math.max(0, Math.min(1, bottom / frameH));
      const l = mid + (lane.xl - mid) * k, r = mid + (lane.xr - mid) * k;
      return cx > l && cx < r;
    }
    return Math.abs(cx - mid) < frameW * o.laneHalfFrac;
  };
  const ahead = cands.filter(inLane);
  if (!ahead.length) return null;
  // closest = lowest in the picture
  return ahead.reduce((a, d) => (d.box.y + d.box.h > a.box.y + a.box.h ? d : a));
}

export function distanceM(det, frameW, o = HEADWAY) {
  const f = (frameW / 2) / Math.tan((o.hfovDeg * Math.PI) / 360);
  const w = o.widthM[det.label];
  if (!w || det.box.w <= 1) return null;
  return (w * f) / det.box.w;
}

// Seconds of gap at a speed in km/h.
export function gapSec(dist, kmh) {
  if (dist == null || kmh == null || kmh < 1) return null;
  return dist / (kmh / 3.6);
}

// Episodes of following too closely.
// samples: [{ t, gap (s) | null, kmh | null }]
// Returns [{ start, end, minGap, level: 'too-close' | 'close' }]
export function followingEpisodes(samples, o = HEADWAY) {
  const out = [];
  const run = (limit, level) => {
    let cur = null;
    for (const s of samples) {
      const bad = s.gap != null && s.kmh != null && s.kmh >= o.minKmh && s.gap < limit;
      if (bad) {
        if (!cur) cur = { start: s.t, end: s.t, minGap: s.gap, level };
        cur.end = s.t; cur.minGap = Math.min(cur.minGap, s.gap);
      } else if (cur && (s.t - cur.end > 1)) { // allow 1 s of missed detections
        if (cur.end - cur.start >= o.minHoldSec) out.push(cur);
        cur = null;
      }
    }
    if (cur && cur.end - cur.start >= o.minHoldSec) out.push(cur);
  };
  run(o.tooCloseSec, 'too-close');
  const tight = out.slice();
  run(o.closeSec, 'close');
  // drop 'close' episodes already covered by a 'too-close' one
  return out.filter((e) => e.level === 'too-close' || !tight.some((x) => x.start <= e.end && x.end >= e.start))
    .map((e) => ({ ...e, minGap: Math.round(e.minGap * 10) / 10 }))
    .sort((a, b) => a.start - b.start);
}
