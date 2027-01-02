// Watches a drive's videos on the phone and turns them into numbers
// (samples) that lib/analysis.js and lib/coach.js understand.
// Uses MediaPipe models bundled in /vendor and /models. Nothing is uploaded.

import { FilesetResolver, FaceLandmarker, ObjectDetector } from '../vendor/vision_bundle.mjs';
import { motionScore, horizontalShift } from './analysis.js';
import { driverSample } from './capture/headpose.js';
import { LaneTracker } from './capture/lanes.js';
import { leadVehicle, distanceM } from './capture/headway.js';
import { FrameStepper, seek } from './frames.js';
export { seek };

const SAMPLE_EVERY = 0.25;  // road: seconds between analysed frames (4 per second)
const DRIVER_EVERY = 0.125; // driver: 8 per second, so quick mirror glances aren't missed
const SMALL_W = 160, SMALL_H = 90;   // picture motion and slide
const LANE_W = 320, LANE_H = 180;    // lane lines need a little more detail
const VEHICLES = ['car', 'truck', 'bus', 'motorcycle'];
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
    // head angle in 3D and eye direction, for mirror checks
    outputFacialTransformationMatrixes: true, outputFaceBlendshapes: true,
  });
  const objects = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: await fetchModel('models/efficientdet_lite0.tflite') },
    runningMode: 'VIDEO', scoreThreshold: 0.3, categoryAllowlist: ['stop sign', ...VEHICLES], maxResults: 8,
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
    video.src = typeof blob === 'string' ? blob : URL.createObjectURL(blob);
  });
}

// iPhones may not draw a video that has never played: play a moment of it first.
export async function primeVideo(video) {
  try { await Promise.race([video.play(), new Promise((r) => setTimeout(r, 1500))]); } catch { /* fine elsewhere */ }
  video.pause();
}

// Watch both videos and return samples.
// driverBlob may be null (road-only drive). offset: the driver video started
// this many seconds after the road video. onProgress(fraction, secondsDone, secondsTotal).
// onPartial({ road, driver, next }) is called once per minute of video; passing it
// back as `from` carries on from there, so a long check never starts over.
export async function watchDrive({ roadBlob, driverBlob, offset = 0, onProgress = () => {}, onPartial = null, from = null }) {
  const { face, objects } = await loadModels();
  const roadVideo = document.createElement('video');
  const driverVideo = driverBlob ? document.createElement('video') : null;
  const roadDur = await openVideo(roadVideo, roadBlob);
  const driverDur = driverVideo ? await openVideo(driverVideo, driverBlob) : Infinity;
  await primeVideo(roadVideo);
  if (driverVideo) await primeVideo(driverVideo);
  const start = Math.max(0, offset);
  const end = Math.min(roadDur, driverDur + offset);

  const canvas = document.createElement('canvas');
  canvas.width = LANE_W; canvas.height = LANE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const lanes = new LaneTracker();
  let prevGrey = null;
  const road = from?.road || [], driver = driverVideo ? from?.driver || [] : null;
  let sinceSave = 0;
  // steps forward through each video (fast even when it has few key frames)
  // (drives from the phone app come as file addresses: jump exactly, see frames.js)
  const how = (src) => ({ exact: typeof src === 'string' });
  const roadStep = new FrameStepper(roadVideo, undefined, how(roadBlob)), driverStep = driverVideo ? new FrameStepper(driverVideo, undefined, how(driverBlob)) : null;
  const greyOf = (px, n) => { const g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]; return g; };
  // 160x90 from 320x180 by averaging 2x2 blocks
  const half = (g) => { const o = new Float32Array(SMALL_W * SMALL_H); for (let y = 0; y < SMALL_H; y++) for (let x = 0; x < SMALL_W; x++) { const i = 2 * y * LANE_W + 2 * x; o[y * SMALL_W + x] = (g[i] + g[i + 1] + g[i + LANE_W] + g[i + LANE_W + 1]) / 4; } return o; };

  for (let t = from?.next ?? start; t < end; t += SAMPLE_EVERY) {
    const ts = nextTs(Math.round(SAMPLE_EVERY * 1000));
    await roadStep.to(t);
    ctx.drawImage(roadVideo, 0, 0, LANE_W, LANE_H);
    const big = greyOf(ctx.getImageData(0, 0, LANE_W, LANE_H).data, LANE_W * LANE_H);
    const grey = half(big);
    const det = objects.detectForVideo(roadVideo, ts);
    const vw = roadVideo.videoWidth || LANE_W, vh = roadVideo.videoHeight || LANE_H;
    const dets = det.detections.map((d) => ({ label: d.categories[0]?.categoryName, score: d.categories[0]?.score || 0,
      box: { x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height } }));
    const stopSign = Math.max(0, ...dets.filter((d) => d.label === 'stop sign').map((d) => d.score));
    const ln = lanes.push(big, LANE_W, LANE_H);
    // lane edges in the full video's pixels, for picking the car in our lane
    const k = vw / LANE_W;
    const lead = leadVehicle(dets, vw, vh, ln.xl != null && ln.xr != null ? { xl: ln.xl * k, xr: ln.xr * k } : null);
    road.push({
      t: +t.toFixed(2),
      motion: round1(motionScore(prevGrey, grey, SMALL_W, SMALL_H)),
      shift: horizontalShift(prevGrey, grey, SMALL_W, SMALL_H),
      stopSign: round2(stopSign),
      offset: ln.offset,
      lead: lead ? { label: lead.label, distM: round1(distanceM(lead, vw)) } : null,
    });
    prevGrey = grey;

    if (driverVideo) {
      for (let dt = 0; dt < SAMPLE_EVERY - 1e-6; dt += DRIVER_EVERY) {
        const td = t + dt;
        if (td >= end) break;
        await driverStep.to(td - offset);
        const fr = face.detectForVideo(driverVideo, nextTs(Math.round(DRIVER_EVERY * 1000)));
        driver.push(driverSample(+td.toFixed(3), fr));
      }
    }
    onProgress((t - start) / (end - start), t - start, end - start);
    if (onPartial && ++sinceSave * SAMPLE_EVERY >= 60) { sinceSave = 0; await onPartial({ road, driver, next: t + SAMPLE_EVERY }); }
  }
  if (onPartial) await onPartial({ road, driver, next: end });
  if (road.length) road[0].motion = road[1]?.motion ?? 0;
  URL.revokeObjectURL(roadVideo.src);
  if (driverVideo) URL.revokeObjectURL(driverVideo.src);
  return { road, driver, durationSec: end - start, engine: 2 };
}

// Quick check before a drive: can the front camera see a face?
export async function faceVisible(video) {
  const { face } = await loadModels();
  const r = face.detectForVideo(video, nextTs(100));
  return !!(r.faceLandmarks && r.faceLandmarks.length);
}

const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const round2 = (x) => Math.round(x * 100) / 100;
