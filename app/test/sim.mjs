// Simulated drives for testing the capture engine. Each generator returns the
// sensor data AND the truth, so tests and tools/eval-capture.mjs can score
// the detectors. Seeded random numbers: every run gives the same results.

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  const next = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  next.gauss = () => { const u = next() || 1e-9, v = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  next.between = (a, b) => a + (b - a) * next();
  return next;
}

// --- road camera: a drawn road with lane lines in perspective -------------------
// carX: car's sideways position in metres from the centre of lane 0 (+ = right).
// Lanes are 3.5 m wide; lines are at +/-1.75, +/-5.25, ...
export function renderRoad({ w = 320, h = 180, carX = 0, travel = 0, r = rng(1), dashed = [false, true, true, false], shadows = 0, noise = 6, lineBrightness = 200 }) {
  const img = new Float32Array(w * h);
  const horizon = h * 0.42, f = w * 0.74, camH = 1.3, cx = w / 2;
  const asphalt = 85;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      img[y * w + x] = y < horizon ? 170 + 20 * (y / horizon) : asphalt + noise * r.gauss();
    }
  }
  // lines at lateral positions -5.25, -1.75, 1.75, 5.25 (world, relative to lane 0 centre)
  const lines = [-5.25, -1.75, 1.75, 5.25];
  for (let y = Math.ceil(horizon + 2); y < h; y++) {
    const Z = (f * camH) / (y - horizon);      // ground distance for this row
    for (let li = 0; li < lines.length; li++) {
      const X = lines[li] - carX;
      if (dashed[li]) { const ph = (Z + travel) % 12; if (ph > 3) continue; } // 3 m dashes, 9 m gaps
      const u = cx + (f * X) / Z;
      const halfW = Math.max(0.6, (f * 0.075) / Z);
      for (let x = Math.floor(u - halfW); x <= Math.ceil(u + halfW); x++) {
        if (x < 0 || x >= w) continue;
        const cover = Math.max(0, Math.min(1, halfW + 0.5 - Math.abs(x - u)));
        const i = y * w + x;
        img[i] = img[i] * (1 - cover) + (lineBrightness + noise * r.gauss()) * cover;
      }
    }
  }
  // tree shadows: dark blobs across the road
  for (let k = 0; k < shadows; k++) {
    const sx = r.between(0, w), sy = r.between(horizon + 10, h), rad = r.between(10, 40);
    for (let y = Math.max(0, Math.floor(sy - rad)); y < Math.min(h, sy + rad); y++) {
      for (let x = Math.max(0, Math.floor(sx - rad * 2)); x < Math.min(w, sx + rad * 2); x++) {
        if (((x - sx) / 2) ** 2 + (y - sy) ** 2 < rad * rad) img[y * w + x] *= 0.55;
      }
    }
  }
  return img;
}

// --- driver camera: head + eye angles over time ---------------------------------
// Builds driver samples (as headpose.driverSample would) from a list of glances.
// glances: [{ t, dur, zone }] with zone in left-mirror | rear-mirror | right-mirror |
//   left-shoulder | right-shoulder | down
// mirrored: true flips image left/right (selfie-mirrored video).
export function simulateDriver({ secs, step = 0.1, ramp = 0.3, glances = [], base = { yaw: 14, pitch: -6 }, mirrored = false, r = rng(2), noiseDeg = 2.5, dropout = 0.02 }) {
  // driver-frame targets (+yaw = driver's right): [headYaw, headPitch, eyeYaw, eyePitch]
  const target = {
    'left-mirror': [-22, -2, -14, -2],
    'rear-mirror': [14, 6, 10, 8],
    'right-mirror': [38, -3, 14, -2],
    'left-shoulder': [-78, 0, -20, 0],
    'right-shoulder': [76, 0, 20, 0],
    down: [0, -25, 0, -10],
  };
  const out = [];
  // the driver's right is image-left for unmirrored front-camera video
  const flip = mirrored ? 1 : -1;
  for (let t = 0; t < secs; t = +(t + step).toFixed(3)) {
    let hy = 0, hp = 0, ey = 0, ep = 0, lost = false;
    for (const g of glances) {
      if (t < g.t || t >= g.t + g.dur) continue;
      const k = Math.min(1, (t - g.t) / ramp, (g.t + g.dur - t) / ramp); // ramp in/out
      const [a, b, c, d] = target[g.zone];
      hy = a * k; hp = b * k; ey = c / 30 * k; ep = d / 30 * k;
      if (/shoulder/.test(g.zone) && k >= 1 && g.lose !== false) lost = true; // face turns out of view
    }
    if (lost || r() < dropout) { out.push({ t, yaw: null, pitch: null, eyeYaw: null, eyePitch: null }); continue; }
    out.push({
      t,
      yaw: +(base.yaw + flip * hy + noiseDeg * r.gauss()).toFixed(1),
      pitch: +(base.pitch + hp + noiseDeg * r.gauss()).toFixed(1),
      eyeYaw: +(flip * ey * 30 + 2 * r.gauss()).toFixed(1),
      eyePitch: +(ep * 30 + 2 * r.gauss()).toFixed(1),
    });
  }
  return out;
}

// --- motion sensors + GPS: a route made of straights, turns and lane changes ---------
// plan: [{ kind: 'straight', secs } | { kind: 'turn', dir, secs, deg } |
//        { kind: 'lane', dir, secs } | { kind: 'curve', deg, secs } | { kind: 'stop', secs }]
// Returns { imu, gps, truth: [{ t, kind, direction }] }.
export function simulateRoute({ plan, kmh = 50, rate = 20, r = rng(3), gyroNoise = 0.6, gyroBias = 0.15, reversed = false }) {
  const imu = [], gps = [], truth = [];
  let t = 0, heading = 90, speed = kmh;
  const dt = 1 / rate;
  const push = (yawRate, v) => {
    // + yaw rate = left by spec; compass heading grows clockwise
    heading = (heading - yawRate * dt + 360) % 360;
    const reported = (reversed ? -1 : 1) * yawRate + gyroBias + gyroNoise * r.gauss();
    imu.push({ t: +t.toFixed(2), yawRate: +reported.toFixed(2), accMag: +(v > 1 ? 0.35 + 0.15 * Math.abs(r.gauss()) : 0.02 + 0.01 * Math.abs(r.gauss())).toFixed(3) });
    if (Math.abs(t - Math.round(t)) < dt / 2) gps.push({ t: Math.round(t), speed: +(v + r.gauss() * 0.8).toFixed(1), heading: v > 3 ? Math.round(heading) : null, acc: 6 });
    t += dt;
  };
  for (const p of plan) {
    const n = Math.round(p.secs * rate);
    if (p.kind === 'turn') {
      truth.push({ t: +t.toFixed(2), kind: 'turn', direction: p.dir });
      const deg = p.deg ?? 90, sgn = p.dir === 'left' ? 1 : -1;
      for (let i = 0; i < n; i++) push(sgn * deg / p.secs * Math.PI / 2 * Math.sin(Math.PI * i / n), 20);
    } else if (p.kind === 'lane') {
      truth.push({ t: +t.toFixed(2), kind: 'lane', direction: p.dir });
      // heading makes one smooth bump, psi = A sin(pi t / T), back to straight;
      // sideways distance = v A 2T / pi = 3.5 m
      const sgn = p.dir === 'left' ? 1 : -1;
      const v = speed / 3.6, A = (3.5 * Math.PI) / (2 * v * p.secs);
      for (let i = 0; i < n; i++) {
        const rateRad = A * (Math.PI / p.secs) * Math.cos(Math.PI * (i / n));
        push(sgn * rateRad * 180 / Math.PI, speed);
      }
    } else if (p.kind === 'curve') {
      for (let i = 0; i < n; i++) push(p.deg / p.secs, speed);
    } else if (p.kind === 'stop') {
      for (let i = 0; i < n; i++) push(0, 0);
    } else {
      for (let i = 0; i < n; i++) push(0, speed);
    }
  }
  return { imu, gps, truth, duration: t };
}

// --- sound: road noise, engine hum and the turn-signal relay -------------------------
export function simulateAudio({ secs, sampleRate = 16000, signalSpans = [], flashesPerMin = 85, r = rng(4), noise = 0.05, clickLevel = 0.25, music = false, talk = false }) {
  const n = Math.round(secs * sampleRate);
  const x = new Float32Array(n);
  let brown = 0;
  for (let i = 0; i < n; i++) {
    brown = brown * 0.995 + r.gauss() * 0.02;
    x[i] = noise * (brown * 3 + 0.3 * r.gauss()) + 0.03 * Math.sin(2 * Math.PI * 32 * i / sampleRate);
  }
  const click = (at, level) => {
    const i0 = Math.round(at * sampleRate);
    for (let k = 0; k < sampleRate * 0.006 && i0 + k < n; k++) {
      x[i0 + k] += level * Math.exp(-k / (sampleRate * 0.0012)) * Math.sin(2 * Math.PI * 2400 * k / sampleRate);
    }
  };
  const period = 60 / flashesPerMin;
  for (const s of signalSpans) {
    for (let t = s.start; t < s.end; t += period) {
      click(t, clickLevel);                // tick (relay on)
      click(t + period * 0.5, clickLevel * 0.8); // tock (relay off)
    }
  }
  if (music) {
    const beat = 60 / 100;
    for (let t = 0.2; t < secs; t += beat) click(t, clickLevel * 1.2);
    for (let i = 0; i < n; i++) x[i] += 0.08 * Math.sin(2 * Math.PI * 220 * i / sampleRate) * Math.sin(2 * Math.PI * 0.5 * i / sampleRate);
  }
  if (talk) {
    // speech-ish: random bursts of syllables, irregular timing
    let t = 0.3;
    while (t < secs) { click(t, clickLevel * r.between(0.3, 0.9)); t += r.between(0.12, 0.6); }
  }
  return x;
}
