// Watches a drive's videos on the phone and turns them into numbers
// (samples) that lib/analysis.js and lib/coach.js understand.
// Uses MediaPipe models bundled in /vendor and /models. Nothing is uploaded.

import { FilesetResolver, FaceLandmarker, ObjectDetector } from '../vendor/vision_bundle.mjs';
import { yawFromLandmarks, motionScore, horizontalShift } from './analysis.js';

const SAMPLE_EVERY = 0.25; // seconds between analysed frames (4 per second)
const SMALL_W = 160, SMALL_H = 90;
const BASE = new URL('../', import.meta.url);

let models = null;
// MediaPipe needs timestamps that only ever go up, across every call.
let clockMs = 0;
const nextTs = (stepMs = 1) => (clockMs += stepMs);

// Some hosts won't serve unknown binary types, so a model file may also be
// published with an extra ".wasm" on its name.
async function fetchModel(path) {
  for (const url of [new URL(path, BASE), new URL(`${path}.wasm`, BASE)]) {
    try {
      const res = await fetch(url);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    } catch { /* try the next name */ }
  }
  throw new Error(`Could not load ${path}`);
}

export async function loadModels() {
  if (models) return models;
  const fileset = await FilesetResolver.forVisionTasks(new URL('vendor/wasm', BASE).href);
  const face = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: await fetchModel('models/face_landmarker.task') },
    runningMode: 'VIDEO', numFaces: 1,
  });
  const objects = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: await fetchModel('models/efficientdet_lite0.tflite') },
    runningMode: 'VIDEO', scoreThreshold: 0.3, categoryAllowlist: ['stop sign'], maxResults: 3,
  });
  models = { face, objects };
  return models;
}

// Open a video. Recordings made in the browser (webm) often have no length
// stored in them; jumping to the far end makes the browser work it out.
export function openVideo(video, blob) {
  return new Promise((resolve, reject) => {
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    video.onerror = () => reject(new Error('Could not open this video. Try an .mp4 or .mov file.'));
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) return resolve(video.duration);
      video.ondurationchange = () => {
        if (!Number.isFinite(video.duration)) return;
        video.ondurationchange = null;
        video.currentTime = 0;
        resolve(video.duration);
      };
      video.currentTime = 1e7;
    };
    video.src = URL.createObjectURL(blob);
  });
}

export function seek(video, t) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return resolve();
    const done = () => { video.removeEventListener('seeked', done); resolve(); };
    video.addEventListener('seeked', done);
    video.currentTime = t;
  });
}

// Watch both videos and return samples.
// driverBlob may be null (road-only drive). offset: the driver video started
// this many seconds after the road video. onProgress(fraction, secondsDone, secondsTotal).
export async function watchDrive({ roadBlob, driverBlob, offset = 0, onProgress = () => {} }) {
  const { face, objects } = await loadModels();
  const roadVideo = document.createElement('video');
  const driverVideo = driverBlob ? document.createElement('video') : null;
  const roadDur = await openVideo(roadVideo, roadBlob);
  const driverDur = driverVideo ? await openVideo(driverVideo, driverBlob) : Infinity;
  const start = Math.max(0, offset);
  const end = Math.min(roadDur, driverDur + offset);

  const canvas = document.createElement('canvas');
  canvas.width = SMALL_W; canvas.height = SMALL_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let prevGrey = null;
  const road = [], driver = driverVideo ? [] : null;

  for (let t = start; t < end; t += SAMPLE_EVERY) {
    const ts = nextTs(Math.round(SAMPLE_EVERY * 1000));
    await seek(roadVideo, t);
    ctx.drawImage(roadVideo, 0, 0, SMALL_W, SMALL_H);
    const px = ctx.getImageData(0, 0, SMALL_W, SMALL_H).data;
    const grey = new Float32Array(SMALL_W * SMALL_H);
    for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    const det = objects.detectForVideo(roadVideo, ts);
    const stopSign = Math.max(0, ...det.detections.map((d) => d.categories[0]?.score || 0));
    road.push({
      t: +t.toFixed(2),
      motion: round1(motionScore(prevGrey, grey, SMALL_W, SMALL_H)),
      shift: horizontalShift(prevGrey, grey, SMALL_W, SMALL_H),
      stopSign: round2(stopSign),
    });
    prevGrey = grey;

    if (driverVideo) {
      await seek(driverVideo, t - offset);
      const fr = face.detectForVideo(driverVideo, nextTs());
      const lm = fr.faceLandmarks && fr.faceLandmarks[0];
      driver.push({ t: +t.toFixed(2), yaw: lm ? round1(yawFromLandmarks(lm)) : null });
    }
    onProgress((t - start) / (end - start), t - start, end - start);
  }
  if (road.length) road[0].motion = road[1]?.motion ?? 0;
  URL.revokeObjectURL(roadVideo.src);
  if (driverVideo) URL.revokeObjectURL(driverVideo.src);
  return { road, driver, durationSec: end - start };
}

// Quick check before a drive: can the front camera see a face?
export async function faceVisible(video) {
  const { face } = await loadModels();
  const r = face.detectForVideo(video, nextTs(100));
  return !!(r.faceLandmarks && r.faceLandmarks.length);
}

const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const round2 = (x) => Math.round(x * 100) / 100;
