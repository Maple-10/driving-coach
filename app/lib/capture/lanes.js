// Finds the painted lane lines in a road frame and works out where the car
// sits in its lane. Lane changes show up as the car crossing a line.
// Pure functions on plain grey pixel arrays, unit tested with drawn roads.
//
// Method (classic and fast enough for a phone at 4-10 frames a second):
//  1. In the lower part of the picture, find thin bright stripes: a pixel much
//     brighter than the road a little to its left and right (paint on asphalt).
//  2. Split the points into left and right of the car, and fit a straight line
//     through each side with RANSAC (ignores stray bright spots).
//  3. Where the lines meet the bottom of the picture tells the car's position.

export const LANES = {
  roiTop: 0.58,          // look below this fraction of the height (road surface)
  rowStep: 2,
  minContrast: 18,       // paint must be this much brighter than the road beside it
  minPoints: 6,
  minLinePts: 9,        // a lane line needs at least this many paint points
  ransacIters: 60,
  inlierPx: 2.5,         // at 320 px wide
  minInlierShare: 0.5,
  crossFrac: 0.5,        // centre within this lane fraction of a line = crossing
};

// Thin bright stripe points in rows of the region of interest. Paint looks
// wider closer to the car, so several stripe widths are tried; a stripe counts
// at the smallest width that fits it.
const GAPS = [2, 3, 5, 8, 12];
export function stripePoints(grey, w, h, o = LANES) {
  const pts = [];
  const y0 = Math.floor(h * o.roiTop);
  const scale = w / 320;
  const sm = new Float32Array(w);
  for (let y = y0; y < h; y += o.rowStep) {
    // light horizontal smoothing: camera noise and road grain average out,
    // paint (several pixels wide) stays
    const r0 = y * w;
    for (let x = 1; x < w - 1; x++) sm[x] = (grey[r0 + x - 1] + 2 * grey[r0 + x] + grey[r0 + x + 1]) / 4;
    sm[0] = grey[r0]; sm[w - 1] = grey[r0 + w - 1];
    for (const g0 of GAPS) {
      const gap = Math.max(1, Math.round(g0 * scale));
      let runStart = -1;
      for (let x = gap; x < w - gap; x++) {
        const c = sm[x];
        const ok = c - sm[x - gap] >= o.minContrast && c - sm[x + gap] >= o.minContrast;
        if (ok && runStart < 0) runStart = x;
        if ((!ok || x === w - gap - 1) && runStart >= 0) {
          const end = ok ? x : x - 1;
          const cx = (runStart + end) / 2;
          // keep stripes no wider than this gap allows, and don't repeat one
          // already found at a smaller width
          if (end - runStart <= gap * 2 && !pts.some((p) => p.y === y && Math.abs(p.x - cx) <= gap)) pts.push({ x: cx, y });
          runStart = -1;
        }
      }
    }
  }
  return pts;
}

// Fit x = a*y + b through points with RANSAC. Deterministic (seeded) so tests
// and replays give the same answer.
export function fitLine(pts, o = LANES, w = 320) {
  if (pts.length < o.minPoints) return null;
  const tol = o.inlierPx * (w / 320);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let best = null;
  for (let k = 0; k < o.ransacIters; k++) {
    const p = pts[Math.floor(rnd() * pts.length)], q = pts[Math.floor(rnd() * pts.length)];
    if (Math.abs(p.y - q.y) < 4) continue;
    const a = (q.x - p.x) / (q.y - p.y), b = p.x - a * p.y;
    let n = 0;
    for (const r of pts) if (Math.abs(a * r.y + b - r.x) <= tol) n++;
    if (!best || n > best.n) best = { a, b, n };
  }
  if (!best || best.n < o.minPoints) return null;
  // refine with least squares on the inliers
  const inl = pts.filter((r) => Math.abs(best.a * r.y + best.b - r.x) <= tol);
  const my = inl.reduce((s, r) => s + r.y, 0) / inl.length, mx = inl.reduce((s, r) => s + r.x, 0) / inl.length;
  let num = 0, den = 0;
  for (const r of inl) { num += (r.y - my) * (r.x - mx); den += (r.y - my) ** 2; }
  const a = den ? num / den : best.a;
  return { a, b: mx - a * my, inliers: inl.length };
}

// All real lane lines meet at one vanishing point (VP) above the road. Seen from
// the VP, each line is a single "ray", so every paint point can be projected
// along its ray down to the bottom row. Points on the same line all land on
// the same spot; noise lands anywhere. Lines are the peaks of that histogram.
function bottomHistogram(pts, vp, w, h, binPx) {
  const bottom = h - 1;
  const lo = -w, hi = 2 * w;              // lines can meet the bottom off-screen
  const n = Math.ceil((hi - lo) / binPx);
  const hist = new Float32Array(n);
  for (const p of pts) {
    if (p.y <= vp.y + 2) continue;
    const xb = vp.x + (p.x - vp.x) * (bottom - vp.y) / (p.y - vp.y);
    const i = Math.floor((xb - lo) / binPx);
    if (i >= 0 && i < n) hist[i]++;
  }
  // smooth over neighbouring bins (a line's points spread a little)
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) sm[i] = (hist[i - 1] || 0) * 0.5 + hist[i] + (hist[i + 1] || 0) * 0.5;
  return { hist: sm, lo, binPx };
}

// Vanishing point candidates: fit straight lines through the paint (RANSAC,
// up to 4 per side), and intersect every pair. Real lane lines all cross at
// the same spot; the median of many crossings over many frames is very stable.
export function vpCandidates(pts, w, h, o = LANES) {
  const lines = [];
  for (const side of [pts.filter((p) => p.x < w / 2), pts.filter((p) => p.x >= w / 2)]) {
    let rest = side;
    for (let k = 0; k < 4 && rest.length >= o.minPoints; k++) {
      const ln = fitLine(rest, o, w);
      if (!ln) break;
      const tol = o.inlierPx * (w / 320) * 1.5;
      rest = rest.filter((p) => Math.abs(ln.a * p.y + ln.b - p.x) > tol);
      if (ln.inliers >= o.minLinePts * 1.5) lines.push(ln);
    }
  }
  const out = [];
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const p = lines[i], q = lines[j];
    if (Math.abs(p.a - q.a) < 0.3) continue;
    const y = (q.b - p.b) / (p.a - q.a), x = p.a * y + p.b;
    if (y > h * 0.1 && y < h * o.roiTop && x > w * 0.2 && x < w * 0.8) out.push({ x, y });
  }
  return out;
}

export function findVanishingPoint(pts, w, h, o = LANES) {
  const c = vpCandidates(pts, w, h, o);
  if (!c.length) return null;
  const med = (k) => { const a = c.map((v) => v[k]).sort((p, q) => p - q); return a[a.length >> 1]; };
  return { x: med('x'), y: med('y'), n: c.length };
}

// Lane lines and car position for one frame, given paint points and (if known)
// the vanishing point. Returns { xl, xr, offset, vp, support } where xl/xr are
// where the ego lane's lines reach the bottom row and offset = the car's
// position in the lane (-0.5 = on the left line, 0 = centred, +0.5 = on the
// right line), null when both lines aren't found clearly.
export function lanesFromPoints(pts, w, h, vp = null, o = LANES, expectWidth = null) {
  const mid = w / 2;
  vp = vp || findVanishingPoint(pts, w, h, o);
  const none = { xl: null, xr: null, offset: null, vp, support: [0, 0], laneWidthPx: null };
  if (!vp) return none;
  const binPx = 3 * (w / 320);
  const { hist, lo } = bottomHistogram(pts, vp, w, h, binPx);
  const peaks = [];
  for (let i = 1; i < hist.length - 1; i++) {
    if (hist[i] >= o.minLinePts && hist[i] >= hist[i - 1] && hist[i] > hist[i + 1]) {
      peaks.push({ x: lo + (i + 0.5) * binPx, n: hist[i] });
    }
  }
  // merge peaks closer than 4 bins (one wide line)
  const lines = [];
  for (const p of peaks) {
    const last = lines[lines.length - 1];
    if (last && p.x - last.x < binPx * 4) { if (p.n > last.n) { last.x = p.x; last.n = p.n; } }
    else lines.push({ ...p });
  }
  // weak peaks are chance alignments of noise: a line needs a third of the
  // strongest line's support
  const strongest = Math.max(0, ...lines.map((l) => l.n));
  const real = lines.filter((l) => l.n >= Math.max(o.minLinePts, strongest * 0.33));
  const L = real.filter((l) => l.x < mid), R = real.filter((l) => l.x >= mid);
  let l = L[L.length - 1], r = R[0];
  // When we know this camera's usual lane width (in pixels at the bottom row),
  // pick the pair that matches it; a shadow edge or a crack rarely does.
  if (expectWidth && L.length && R.length) {
    let best = null;
    for (const a of L) for (const b of R) {
      const err = Math.abs((b.x - a.x) - expectWidth) / expectWidth;
      if (err > 0.2) continue;
      const score = Math.min(a.n, b.n) * (1 - err);
      if (!best || score > best.score) best = { a, b, score };
    }
    if (!best) return { ...none, xl: l.x, xr: r.x };
    l = best.a; r = best.b;
  }
  if (!l || !r) return { ...none, xl: l?.x ?? null, xr: r?.x ?? null };
  const width = r.x - l.x;
  if (width < w * 0.3 || width > w * 4) return none;
  const offset = (mid - (l.x + r.x) / 2) / width;
  return { xl: l.x, xr: r.x, offset: Math.round(offset * 1000) / 1000, vp, support: [l.n, r.n], laneWidthPx: width };
}

export function findLanes(grey, w, h, o = LANES) {
  return lanesFromPoints(stripePoints(grey, w, h, o), w, h, null, o);
}

// Follows the lanes over a drive. Two things make it far steadier than single
// frames:
//  - Dashed lines can be missing from any one frame (gaps are 3x the dashes),
//    so paint points from the last few frames are pooled. As the car moves the
//    dashes slide down the picture and fill in the line.
//  - The phone doesn't move in its mount, so the vanishing point is fixed:
//    it is averaged over time instead of re-guessed each frame.
export class LaneTracker {
  constructor({ frames = 4, vpFrames = 40, o = LANES } = {}) {
    Object.assign(this, { frames, vpFrames, o, hist: [], vpHist: [], widths: [], vp: null, n: 0 });
  }
  push(grey, w, h) {
    const own = stripePoints(grey, w, h, this.o);
    const pts = this.hist.flat().concat(own);
    // The vanishing point is fixed while the phone stays in its mount, so it
    // is the median of line crossings from the last ~100 frames.
    for (const c of vpCandidates(pts, w, h, this.o)) this.vpHist.push(c);
    if (this.vpHist.length > 300) this.vpHist.splice(0, this.vpHist.length - 300);
    if (this.vpHist.length) {
      const med = (k) => { const a = this.vpHist.map((v) => v[k]).sort((p, q) => p - q); return a[a.length >> 1]; };
      this.vp = { x: med('x'), y: med('y'), n: this.vpHist.length };
    }
    this.n++;
    const widthNow = this.widths.length >= 5 ? [...this.widths].sort((a, b) => a - b)[this.widths.length >> 1] : null;
    // this frame alone first (sharpest when the car is moving sideways); the
    // pooled points only fill in when dashes are missing from this frame
    let res = lanesFromPoints(own, w, h, this.vp, this.o, widthNow);
    if (res.offset == null) res = lanesFromPoints(pts, w, h, this.vp, this.o, widthNow);
    // a jump in position (lane change) means older points belong to the old lane
    if (this.last != null && res.offset != null && Math.abs(res.offset - this.last) > 0.3 && this.hist.length) {
      this.hist = [];
      res = lanesFromPoints(own, w, h, this.vp, this.o, widthNow);
    }
    if (res.offset != null && Math.min(...res.support) >= 20) {
      this.widths.push(res.laneWidthPx);
      if (this.widths.length > 60) this.widths.shift();
    }
    this.hist.push(own);
    if (this.hist.length > this.frames - 1) this.hist.shift();
    if (res.offset != null) this.last = res.offset;
    return res;
  }
}

// Lane changes from a series of { t, offset } samples. When the car drifts
// toward a line and crosses it, the camera starts seeing the next lane, so the
// offset jumps by about one lane width. Offset sign: + = car right of the lane
// centre. Moving LEFT, the offset falls to about -0.5 (on the left line), then
// wraps to about +0.5 in the new lane: a jump UP. Moving right: a jump DOWN.
// Returns [{ t, direction, confidence }]. direction: the side the car moved to.
export function laneChangesFromOffsets(samples, { baseline = 0 } = {}) {
  const valid = samples.filter((s) => s.offset != null).map((s) => ({ t: s.t, o: s.offset - baseline }));
  const out = [];
  for (let i = 1; i < valid.length; i++) {
    const a = valid[i - 1], b = valid[i];
    if (b.t - a.t > 1.5) continue;
    const jump = b.o - a.o;
    if (Math.abs(jump) < 0.45) continue; // a wrap is about 1 lane, less any movement during a short gap
    const direction = jump > 0 ? 'left' : 'right';
    // look for the build-up before the jump: drift toward the crossed line
    const before = valid.filter((s) => s.t >= a.t - 3 && s.t <= a.t);
    const drift = before.length >= 2 ? before[before.length - 1].o - before[0].o : 0;
    const consistent = direction === 'left' ? drift < -0.1 : drift > 0.1;
    // and a settle afterwards in the new lane
    const after = valid.filter((s) => s.t > b.t && s.t <= b.t + 3);
    const settled = after.length >= 2 && after.every((s) => Math.abs(s.o) < 0.55);
    if (out.length && a.t - out[out.length - 1].crossAt < 4) continue;
    // when the steering began: first moment the car moved 0.1 lane toward the line
    const lead = valid.filter((s) => s.t >= a.t - 5 && s.t <= a.t);
    const sign = direction === 'left' ? -1 : 1;
    const startO = lead.length ? lead[0].o : a.o;
    const began = lead.find((s) => (s.o - startO) * sign >= 0.1) || a;
    out.push({ t: began.t, crossAt: a.t, direction, confidence: consistent && settled ? 'high' : 'low', source: 'lanes' });
  }
  return out;
}

// How steady the car stays in its lane: share of valid samples within
// +/-0.25 of the driver's usual position, and the biggest drift.
export function laneKeeping(samples) {
  const v = samples.map((s) => s.offset).filter((x) => x != null);
  if (v.length < 20) return null;
  const sorted = [...v].sort((a, b) => a - b);
  const base = sorted[sorted.length >> 1];
  const within = v.filter((x) => Math.abs(x - base) <= 0.25).length / v.length;
  return { baseline: base, steadyShare: Math.round(within * 100) / 100, coverage: v.length / samples.length };
}
