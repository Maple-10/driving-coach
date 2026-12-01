// Hears the turn signal. Every car's indicator makes a steady tick-tock while it
// flashes, 60 to 120 flashes a minute (the legal range in Canada and Europe).
// We listen for sharp clicks that repeat at that steady rate.
//
// Privacy: only a click-strength number per 10 ms is kept while listening, and
// only the on/off times are saved. No sound is ever recorded or stored.
//
// Pure functions first (unit tested), then the browser part (listenForSignal,
// signalFromVideoFile).

export const SIGNAL = {
  rate: 400,             // envelope frames per second (2.5 ms each)
  highpassHz: 1500,      // relay clicks are sharp and high; road and engine noise are low
  clickOverBg: 3,        // a click is this many times louder than the background
  windowSec: 4,          // look at 4 s of sound at a time
  hopSec: 0.5,
  minPeriod: 0.45,       // 0.45 to 1.05 s per flash = 57 to 133 flashes a minute
  maxPeriod: 1.05,
  tolSec: 0.01,          // clicks must repeat within 10 ms (relays keep near-perfect time)
  minRepeat: 0.6,        // share of clicks that repeat one period later
  minClicks: 5,          // clicks needed in a window
  foldRun: 3,            // ...in this many windows in a row, at the same period
  minFold: 7,           // folded click strength (in noise units) for a quiet signal
  minOnSec: 1.5,         // shorter "signals" are ignored
  mergeGapSec: 1.2,
  musicShare: 0.5,       // ticking for more than half the drive = music, not a signal
};

// Second-order high-pass filter (RBJ biquad), applied in place.
function highpass(x, sampleRate, hz) {
  const w0 = 2 * Math.PI * hz / sampleRate, q = Math.SQRT1_2;
  const alpha = Math.sin(w0) / (2 * q), cw = Math.cos(w0);
  const a0 = 1 + alpha;
  const b0 = (1 + cw) / 2 / a0, b1 = -(1 + cw) / a0, b2 = (1 + cw) / 2 / a0;
  const a1 = -2 * cw / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

// Loudness of the high-pitched part of the sound, one number per 5 ms.
// samples: Float32Array mono; sampleRate in Hz.
export function clickEnvelope(samples, sampleRate, o = SIGNAL) {
  return envelopeFrames(highpass(highpass(samples, sampleRate, o.highpassHz), sampleRate, o.highpassHz), sampleRate, o);
}

// RMS per 5 ms frame of already-filtered sound.
export function envelopeFrames(hp, sampleRate, o = SIGNAL) {
  const hop = Math.round(sampleRate / o.rate);
  const n = Math.floor(hp.length / hop);
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) e += hp[j] * hp[j];
    env[i] = Math.sqrt(e / hop);
  }
  return env;
}

// Click times (s): frames much louder than the typical background around them.
export function findClicks(env, o = SIGNAL) {
  const clicks = [];
  const half = Math.round(o.rate * 0.4);
  // background = a low percentile of the nearby frames, so clicks don't raise it
  const bgAt = new Float32Array(env.length);
  const blk = Math.round(o.rate * 0.2);
  for (let s = 0; s < env.length; s += blk) {
    const win = Array.from(env.slice(Math.max(0, s - half), Math.min(env.length, s + blk + half))).sort((a, b) => a - b);
    const bg = win[Math.floor(win.length * 0.3)] || 0;
    for (let i = s; i < Math.min(env.length, s + blk); i++) bgAt[i] = bg;
  }
  let lastClick = -1;
  for (let i = 1; i < env.length - 1; i++) {
    if (env[i] < env[i - 1] || env[i] < env[i + 1]) continue;
    if (env[i] < bgAt[i] * o.clickOverBg || env[i] < 1e-4) continue;
    if (lastClick >= 0 && i - lastClick < o.rate * 0.06) continue; // one click, not its echo
    clicks.push(i / o.rate);
    lastClick = i;
  }
  return clicks;
}

// How regularly a set of click times repeats with one flash period.
// For each candidate period, the share of clicks that have another click one
// period later AND two periods later (within 20 ms). A relay scores near 1;
// speech, bumps and random noise score near 0.
export function periodicity(clicks, o = SIGNAL) {
  if (clicks.length < o.minClicks) return { strength: 0, period: null };
  const has = (t) => {
    let lo = 0, hi = clicks.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (clicks[m] < t - o.tolSec) lo = m + 1; else if (clicks[m] > t + o.tolSec) hi = m - 1; else return true; }
    return false;
  };
  let best = { strength: 0, period: null };
  const last = clicks[clicks.length - 1];
  for (let p = o.minPeriod; p <= o.maxPeriod + 1e-9; p += 0.005) {
    let n = 0, hit = 0;
    for (const c of clicks) {
      if (c + 2 * p > last + o.tolSec) continue; // can't check the end of the window
      n++;
      if (has(c + p) && has(c + 2 * p)) hit++;
    }
    if (n >= 3) {
      const strength = hit / n;
      if (strength > best.strength + 1e-9) best = { strength, period: Math.round(p * 1000) / 1000, p };
    }
  }
  if (best.p) {
    // the clicks that are part of the rhythm (not a word or a bump just before)
    const p = best.p;
    best.regular = clicks.filter((c) => (has(c + p) && has(c + 2 * p)) || (has(c - p) && has(c + p)) || (has(c - p) && has(c - 2 * p)));
    delete best.p;
  }
  return best;
}

// Fold the envelope at every candidate period and see if one phase stands out.
// Returns { score (noise units), period }. A steady tick every P seconds adds
// up in one bin of the folded profile, while noise averages out.
export function foldScore(env, from, to, o = SIGNAL) {
  const n = to - from;
  if (n <= 0) return { score: 0, period: null };
  // one loud bang (a pothole, a word) must not look like a rhythm: cap each
  // frame at a few times the typical level before stacking
  const win = Array.from(env.slice(from, to));
  const sortedW = [...win].sort((a, c) => a - c);
  const q50 = sortedW[n >> 1], q75 = sortedW[Math.floor(n * 0.75)];
  const cap = q50 + 6 * Math.max(q75 - q50, 1e-9);
  const x = win.map((v) => Math.min(v, cap));
  let best = { score: 0, period: null };
  const binFrames = 2;
  for (let p = o.minPeriod; p <= o.maxPeriod + 1e-9; p += 0.005) {
    const P = p * o.rate; // period in frames (fractional)
    const bins = Math.max(8, Math.floor(P / binFrames));
    const sum = new Float64Array(bins), cnt = new Uint16Array(bins);
    for (let i = 0; i < n; i++) {
      const b = Math.floor((i % P) / P * bins);
      sum[b] += x[i]; cnt[b]++;
    }
    const prof = [];
    let peakBin = 0, peak = -Infinity;
    for (let b = 0; b < bins; b++) if (cnt[b]) { const v = sum[b] / cnt[b]; prof.push(v); if (v > peak) { peak = v; peakBin = b; } }
    const sorted = [...prof].sort((a, c) => a - c);
    const med = sorted[sorted.length >> 1];
    const mad = sorted.map((v) => Math.abs(v - med)).sort((a, c) => a - c)[sorted.length >> 1] * 1.4826 || 1e-12;
    const score = (peak - med) / mad;
    if (score <= best.score) continue;
    // the beat must be there in most periods, not just a few
    const periods = Math.floor(n / P);
    let present = 0;
    for (let k = 0; k < periods; k++) {
      const c = Math.round(k * P + (peakBin + 0.5) * (P / bins));
      let m = 0;
      for (let j = c - binFrames; j <= c + binFrames; j++) if (j >= 0 && j < n) m = Math.max(m, x[j]);
      if (m > q75) present++;
    }
    if (periods >= 3 && present / periods >= 0.6) best = { score, period: Math.round(p * 1000) / 1000 };
  }
  return best;
}

// Signal-on periods from a whole envelope. Returns
// { spans: [{ start, end, period }], reliable, reason }.
export function detectSignal(env, o = SIGNAL) {
  const clicks = findClicks(env, o);
  const total = env.length / o.rate;
  const on = [], folded = [], faint = [];
  for (let t0 = 0; t0 + o.windowSec <= total + 1e-9; t0 += o.hopSec) {
    const t1 = t0 + o.windowSec;
    const inWin = clicks.filter((c) => c >= t0 && c < t1);
    // loud enough to pick out each click: check they repeat like a relay
    if (inWin.length >= o.minClicks) {
      const p = periodicity(inWin, o);
      if (p.strength >= o.minRepeat && p.regular.length >= 3) {
        // the span is where the regular clicks are, not the whole window
        on.push({ start: p.regular[0], end: p.regular[p.regular.length - 1], period: p.period });
        continue;
      }
    }
    // too quiet for single clicks: stack the window's sound period by period
    // ("folding"), which lifts a steady rhythm out of the noise
    const f = foldScore(env, Math.round(t0 * o.rate), Math.round(t1 * o.rate), o);
    if (f.score >= o.minFold) folded.push({ t0, t1, period: f.period });
    else if (f.score >= o.minFold * 0.7) faint.push({ start: t0, end: t1, period: f.period });
  }
  // A folded (quiet) rhythm only counts when the same period shows up in at
  // least 3 overlapping windows in a row: a relay keeps perfect time, while
  // chance patterns in talk or road noise change from window to window.
  let run = [];
  const flush = () => {
    if (run.length >= o.foldRun) on.push({ start: run[0].t0 + 0.5, end: run[run.length - 1].t1 - 0.5, period: run[run.length >> 1].period });
    run = [];
  };
  for (const f of folded) {
    const last = run[run.length - 1];
    if (last && Math.abs(f.t0 - last.t0 - o.hopSec) < 1e-6 && Math.abs(f.period - last.period) <= 0.015) run.push(f);
    else { flush(); run = [f]; }
  }
  flush();
  on.sort((a, b) => a.start - b.start);
  const spans = [];
  for (const w of on) {
    const last = spans[spans.length - 1];
    if (last && w.start - last.end <= o.mergeGapSec) { last.end = Math.max(last.end, w.end); last.periods.push(w.period); }
    else spans.push({ start: w.start, end: w.end, periods: [w.period] });
  }
  const out = spans.filter((s) => s.end - s.start >= o.minOnSec).map((s) => ({
    start: +s.start.toFixed(2), end: +s.end.toFixed(2),
    period: +(s.periods.sort((a, b) => a - b)[s.periods.length >> 1]).toFixed(3),
  }));
  const onSec = out.reduce((a, s) => a + s.end - s.start, 0);
  if (total > 30 && onSec / total > o.musicShare) {
    return { spans: [], reliable: false, reason: 'steady beat for most of the drive (music?)' };
  }
  // this car's own relay rhythm, and faint hints of it that didn't make the
  // cut: used so we never say "no signal" where a faint one might have been
  const periods = out.map((x) => x.period).sort((a, b) => a - b);
  const carPeriod = periods.length ? periods[periods.length >> 1] : null;
  return { spans: out, reliable: true, reason: null, carPeriod, faint: faint.map((f) => ({ start: f.start, end: f.end, period: f.period })) };
}

// Was the signal on at some point in [from, to]? Returns the first span or null.
// Could there have been a signal we didn't quite hear? (a faint rhythm at this
// car's own flash rate)
export function faintSignalBetween(signal, from, to) {
  if (!signal?.faint || !signal.carPeriod) return false;
  const P = signal.carPeriod;
  return signal.faint.some((f) => f.end >= from && f.start <= to &&
    Math.abs(f.period - P) <= 0.02);
}

export function signalBetween(signal, from, to) {
  if (!signal?.reliable) return undefined; // unknown
  return signal.spans.find((s) => s.end >= from && s.start <= to) || null;
}

// --- browser ------------------------------------------------------------------

// Listen to the microphone during a drive. Returns { stop(): Promise<signal> }.
// Keeps only the click envelope in memory (100 numbers a second).
export async function listenForSignal() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  // the same high-pass as clickEnvelope, done by the browser so it runs
  // continuously across chunks
  const hp1 = new BiquadFilterNode(ctx, { type: 'highpass', frequency: SIGNAL.highpassHz, Q: Math.SQRT1_2 });
  const hp2 = new BiquadFilterNode(ctx, { type: 'highpass', frequency: SIGNAL.highpassHz, Q: Math.SQRT1_2 });
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const mute = new GainNode(ctx, { gain: 0 }); // keeps the graph running, makes no sound
  const parts = [];
  let carry = new Float32Array(0);
  const frame = Math.round(ctx.sampleRate / SIGNAL.rate);
  proc.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0);
    const buf = new Float32Array(carry.length + input.length);
    buf.set(carry); buf.set(input, carry.length);
    const usable = Math.floor(buf.length / frame) * frame;
    parts.push(envelopeFrames(buf.subarray(0, usable), ctx.sampleRate));
    carry = buf.slice(usable);
  };
  src.connect(hp1).connect(hp2).connect(proc).connect(mute).connect(ctx.destination);
  return {
    async stop() {
      src.disconnect(); proc.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
      return detectSignal(concat(parts));
    },
  };
}

// For uploaded drives: read the sound track of a video file, if it has one.
export async function signalFromVideoFile(blob) {
  try {
    const ctx = new OfflineAudioContext(1, 1, 16000);
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    return detectSignal(clickEnvelope(audio.getChannelData(0), audio.sampleRate));
  } catch {
    return { spans: [], reliable: false, reason: 'no sound track' };
  }
}

function concat(parts) {
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
