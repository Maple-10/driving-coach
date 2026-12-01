// The 10-second shoulder-check test: reads the driver's head angle live from
// the front camera. Its own small face model instance, so it never touches the
// drive engine. Nothing is recorded or uploaded.

import { FilesetResolver, FaceLandmarker } from '../vendor/vision_bundle.mjs';

const BASE = new URL('../', import.meta.url);
let landmarker = null;
let clock = 0;

async function fetchModel(path) {
  for (const url of [new URL(path, BASE), new URL(`${path}.wasm`, BASE)]) {
    try { const res = await fetch(url); if (res.ok) return new Uint8Array(await res.arrayBuffer()); } catch { /* next */ }
  }
  throw new Error(`Could not load ${path}`);
}

export async function loadFaceModel() {
  if (landmarker) return landmarker;
  const fileset = await FilesetResolver.forVisionTasks(new URL('vendor/wasm', BASE).href);
  landmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: await fetchModel('models/face_landmarker.task') },
    runningMode: 'VIDEO', numFaces: 1,
  });
  return landmarker;
}

// Same measure the coach uses: where the nose sits between the face's edges.
export function yawOf(lm) {
  const nose = lm?.[1], left = lm?.[234], right = lm?.[454];
  if (!nose || !left || !right) return null;
  const width = right.x - left.x;
  if (Math.abs(width) < 1e-6) return null;
  return Math.max(-90, Math.min(90, ((nose.x - left.x) / width - 0.5) * 180));
}

export async function readYaw(video) {
  const lm = (await loadFaceModel()).detectForVideo(video, (clock += 66)).faceLandmarks?.[0];
  return lm ? yawOf(lm) : null;
}

// The test itself, as a small state machine fed one reading at a time.
// Steps: settle (learn the straight-ahead angle) -> first shoulder -> back to
// centre -> the other shoulder -> done. A face that turns past halfway and
// then leaves the picture also counts, as on a real drive.
export const TURN_DEG = 30;
export function createTest({ turnDeg = TURN_DEG } = {}) {
  const st = { step: 'settle', base: null, settle: [], firstSide: 0, peak: 0, lastOff: 0, sawFace: false };
  return {
    state: st,
    feed(yaw) {
      if (yaw != null) st.sawFace = true;
      if (st.step === 'settle') {
        if (yaw == null) { st.settle = []; return st; }
        st.settle.push(yaw);
        if (st.settle.length >= 8) {
          const a = [...st.settle].sort((x, y) => x - y);
          st.base = a[Math.floor(a.length / 2)];
          st.step = 'first';
        }
        return st;
      }
      const off = yaw == null ? null : yaw - st.base;
      const turned = off != null ? Math.abs(off) >= turnDeg : Math.abs(st.lastOff) >= turnDeg / 2;
      const side = off != null ? Math.sign(off) : Math.sign(st.lastOff);
      st.peak = off != null ? Math.min(1, Math.abs(off) / (turnDeg * 1.5)) : (turned ? 1 : 0);
      if (off != null) st.lastOff = off;
      if (st.step === 'first' && turned && side) { st.firstSide = side; st.step = 'centre'; }
      else if (st.step === 'centre' && off != null && Math.abs(off) < turnDeg / 3) st.step = 'second';
      else if (st.step === 'second' && turned && side === -st.firstSide) st.step = 'done';
      return st;
    },
  };
}
