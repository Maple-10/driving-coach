import { FilesetResolver, FaceLandmarker, ObjectDetector } from '../vendor/vision_bundle.mjs';
import {
  DEFAULTS, yawFromLandmarks, detectHeadChecks, detectManeuvers, detectStops,
  findMissedChecks, motionScore, horizontalShift,
} from '../lib/analysis.js';

const SAMPLE_EVERY = 0.25; // seconds between analysed frames (4 per second)
const SMALL_W = 160, SMALL_H = 90;

const $ = (id) => document.getElementById(id);
const roadVideo = $('roadVideo'), driverVideo = $('driverVideo');
let models = null;
let lastRun = null;

function fmt(t) {
  t = Math.max(0, t);
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function setStatus(text, pct) {
  $('status').textContent = text;
  if (pct != null) { $('bar').style.width = `${Math.round(pct * 100)}%`; }
}

// Fetch a model file. Some hosts won't serve unknown binary types, so the
// same file may also be published with an extra ".wasm" on its name.
async function fetchModel(path) {
  for (const url of [path, `${path}.wasm`]) {
    try {
      const res = await fetch(url);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    } catch (e) { /* try the next name */ }
  }
  throw new Error(`Could not load ${path}`);
}

async function loadModels() {
  if (models) return models;
  setStatus('Loading the face and stop-sign models (about 9 MB, first time only)…', 0);
  const fileset = await FilesetResolver.forVisionTasks(new URL('../vendor/wasm', location.href).href);
  const face = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: await fetchModel('../models/face_landmarker.task') },
    runningMode: 'VIDEO', numFaces: 1,
  });
  const objects = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: await fetchModel('../models/efficientdet_lite0.tflite') },
    runningMode: 'VIDEO', scoreThreshold: 0.3, categoryAllowlist: ['stop sign'], maxResults: 3,
  });
  models = { face, objects };
  return models;
}

function loadVideo(video, file) {
  return new Promise((resolve, reject) => {
    video.src = URL.createObjectURL(file);
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    video.onloadedmetadata = () => resolve(video.duration);
    video.onerror = () => reject(new Error(`Could not open ${file.name}. Try an .mp4 or .mov file.`));
  });
}

function seek(video, t) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return resolve();
    const done = () => { video.removeEventListener('seeked', done); resolve(); };
    video.addEventListener('seeked', done);
    video.currentTime = t;
  });
}

async function analyse() {
  const roadFile = $('roadFile').files[0], driverFile = $('driverFile').files[0];
  if (!roadFile || !driverFile) { setStatus('Pick both videos first.'); return; }
  const offset = parseFloat($('offset').value) || 0; // driver video started this many s after road video
  $('analyse').disabled = true;
  $('results').hidden = true;
  try {
    const { face, objects } = await loadModels();
    const roadDur = await loadVideo(roadVideo, roadFile);
    const driverDur = await loadVideo(driverVideo, driverFile);
    const end = Math.min(roadDur, driverDur + offset);
    const start = Math.max(0, offset);

    const canvas = document.createElement('canvas');
    canvas.width = SMALL_W; canvas.height = SMALL_H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let prevGrey = null;
    const road = [], driver = [];
    let ts = 0;

    for (let t = start; t < end; t += SAMPLE_EVERY) {
      ts += Math.round(SAMPLE_EVERY * 1000);
      // Road: picture change, sideways slide, stop sign
      await seek(roadVideo, t);
      ctx.drawImage(roadVideo, 0, 0, SMALL_W, SMALL_H);
      const px = ctx.getImageData(0, 0, SMALL_W, SMALL_H).data;
      const grey = new Float32Array(SMALL_W * SMALL_H);
      for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
      const det = objects.detectForVideo(roadVideo, ts);
      const stopSign = Math.max(0, ...det.detections.map((d) => d.categories[0]?.score || 0));
      road.push({ t, motion: motionScore(prevGrey, grey, SMALL_W, SMALL_H), shift: horizontalShift(prevGrey, grey, SMALL_W, SMALL_H), stopSign });
      prevGrey = grey;

      // Driver: which way the head is pointing
      await seek(driverVideo, t - offset);
      const fr = face.detectForVideo(driverVideo, ts);
      const lm = fr.faceLandmarks && fr.faceLandmarks[0];
      driver.push({ t, yaw: lm ? yawFromLandmarks(lm) : null });

      setStatus(`Watching your drive… ${fmt(t - start)} of ${fmt(end - start)}`, (t - start) / (end - start));
    }
    if (road.length) road[0].motion = road[1]?.motion ?? 0;

    lastRun = { road, driver, offset, manual: [], files: { road: roadFile.name, driver: driverFile.name } };
    showResults();
    setStatus('Done.', 1);
  } catch (err) {
    console.error(err);
    setStatus(`Something went wrong: ${err.message}`);
  } finally {
    $('analyse').disabled = false;
  }
}

function computeFindings() {
  const { road, driver, manual } = lastRun;
  const headChecks = detectHeadChecks(driver);
  const auto = detectManeuvers(road);
  const maneuvers = [...auto, ...manual].sort((a, b) => a.t - b.t);
  const checks = findMissedChecks(maneuvers, headChecks);
  const stops = detectStops(road);
  return { headChecks, checks, stops };
}

function showResults() {
  const { headChecks, checks, stops } = computeFindings();
  const items = [];
  for (const c of checks) {
    const what = c.kind === 'turn' ? `${cap(c.direction)} turn` : c.kind === 'lane' ? `Lane change ${c.direction}` : 'Lane change (you marked)';
    items.push({ t: c.t, bad: !c.checked, title: c.checked ? `${what}: shoulder check seen` : `${what}: no shoulder check`,
      detail: c.checked ? `Head turned at ${fmt(c.checkAt)}.` : 'No head turn in the 5 seconds before.' });
  }
  for (const s of stops) {
    items.push({ t: s.t, bad: !s.fullStop, title: s.fullStop ? 'Stop sign: full stop' : 'Stop sign: rolling stop',
      detail: s.fullStop ? `Stopped for about ${s.stoppedFor.toFixed(1)} s.` : `Car kept moving (slowest: ${s.lowestMotionPct ?? '?'}% of normal movement).` });
  }
  items.sort((a, b) => (b.bad - a.bad) || (a.t - b.t));
  const bad = items.filter((i) => i.bad).length;

  $('summary').textContent = items.length
    ? `${bad === 0 ? 'No mistakes found' : `${bad} thing${bad > 1 ? 's' : ''} to look at`} · ${checks.length} turns/lane changes · ${stops.length} stop sign${stops.length === 1 ? '' : 's'} · ${headChecks.length} head checks seen`
    : `No turns, lane changes or stop signs found. ${headChecks.length} head checks seen. You can mark a lane change by hand in the player.`;
  const list = $('list');
  list.innerHTML = '';
  for (const it of items) {
    const li = document.createElement('li');
    li.className = it.bad ? 'item bad' : 'item ok';
    li.innerHTML = `<div class="when">${fmt(it.t)}</div><div class="body"><div class="title"></div><div class="detail"></div></div>`;
    li.querySelector('.title').textContent = it.title;
    li.querySelector('.detail').textContent = it.detail;
    const btn = document.createElement('button');
    btn.className = 'watch'; btn.textContent = 'Watch';
    btn.onclick = () => playAround(it.t);
    li.appendChild(btn);
    list.appendChild(li);
  }
  $('results').hidden = false;
}

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : ''; }

let stopTimer = null;
async function playAround(t) {
  const from = Math.max(0, t - 4);
  $('player').hidden = false;
  $('player').scrollIntoView({ behavior: 'smooth', block: 'start' });
  roadVideo.pause(); driverVideo.pause();
  await Promise.all([seek(roadVideo, from), seek(driverVideo, Math.max(0, from - lastRun.offset))]);
  roadVideo.play(); driverVideo.play();
  clearTimeout(stopTimer);
  stopTimer = setTimeout(() => { roadVideo.pause(); driverVideo.pause(); }, 6000);
}

function markLaneChange() {
  if (!lastRun) return;
  lastRun.manual.push({ t: roadVideo.currentTime, kind: 'manual', direction: '' });
  showResults();
  setStatus(`Marked a lane change at ${fmt(roadVideo.currentTime)}.`);
}

function syncPlay() {
  // keep the driver video in step when the road video is played or scrubbed
  if (!lastRun) return;
  const want = roadVideo.currentTime - lastRun.offset;
  if (Math.abs(driverVideo.currentTime - want) > 0.3) driverVideo.currentTime = Math.max(0, want);
  if (roadVideo.paused !== driverVideo.paused) roadVideo.paused ? driverVideo.pause() : driverVideo.play();
}

function downloadData() {
  if (!lastRun) return;
  const blob = new Blob([JSON.stringify({ settings: DEFAULTS, ...lastRun, findings: computeFindings() }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'drive-analysis.json'; a.click();
}

$('analyse').onclick = analyse;
$('mark').onclick = markLaneChange;
$('download').onclick = downloadData;
// Saving files is blocked when the page is embedded (e.g. shared as a preview)
try { if (window.top !== window) $('download').hidden = true; } catch { $('download').hidden = true; }
roadVideo.addEventListener('play', syncPlay);
roadVideo.addEventListener('pause', syncPlay);
roadVideo.addEventListener('seeked', syncPlay);

// for automated tests
window.__driveTest = { analyse, get lastRun() { return lastRun; }, computeFindings };
