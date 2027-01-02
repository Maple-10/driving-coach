// Records a drive in the browser: the back camera (road), the front camera
// (driver) when the phone allows both at once, and GPS speed and heading.
// Pieces are saved to the phone every few seconds, so a crash loses little.

import { local } from './store.js';
import { recordMotion } from './capture/imu.js';
import { listenForSignal } from './capture/signal.js';
import { isNativeApp, openNativeCameras } from './native.js';

const CHUNK_MS = 4000;
const SAVE_MS = 5000; // GPS and motion readings are written to the phone this often

// When a GPS fix was really measured, in drive seconds. Fixes reach the app up to
// a second late, which at 50 km/h is 14 m. Ages that make no sense are ignored.
export function fixTime(elapsedSec, fixMs, nowMs = Date.now()) {
  const age = (nowMs - fixMs) / 1000;
  return Math.round((age > 0 && age < 5 ? elapsedSec - age : elapsedSec) * 100) / 100;
}
const num = (x, k = 1, digits = 1) => (x == null || Number.isNaN(x) ? null : Math.round(x * k * 10 ** digits) / 10 ** digits);

function pickType() {
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
}

async function camera(facingMode, width, height) {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode, width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 24, max: 30 } },
  });
}

const live = (stream) => stream && stream.getVideoTracks().some((t) => t.readyState === 'live');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Open the cameras. Returns { road, driver } streams; driver is null when the
// phone can only use one camera at a time (many phones, and all iPhones in a browser).
export async function openCameras() {
  // the Dryv phone app records both cameras natively, on iPhones too
  if (isNativeApp()) return openNativeCameras();
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera. Try Chrome or Safari.');
  const road = await camera({ ideal: 'environment' }, 1280, 720);
  let driver = null;
  try {
    driver = await camera('user', 640, 480);
    await wait(700);
    // Some phones quietly switch off the first camera when the second opens.
    if (!live(road)) { driver.getTracks().forEach((t) => t.stop()); driver = null; }
    else if (!live(driver)) driver = null;
  } catch { driver = null; }
  if (!live(road)) {
    road.getTracks().forEach((t) => t.stop());
    return { road: await camera({ ideal: 'environment' }, 1280, 720), driver: null };
  }
  return { road, driver };
}

export function closeCameras(cams) {
  if (cams?.native) { cams.close(); return; }
  for (const s of [cams?.road, cams?.driver]) s?.getTracks().forEach((t) => t.stop());
}

export class DriveRecorder {
  constructor(rec, cams) {
    this.rec = rec;
    this.cams = cams;
    this.gps = [];      // the phone app's navigation-grade feed (iPhone)
    this.gpsWeb = [];   // the browser's own GPS, always on as the fallback
    this.before = null; // readings from before the screen was reloaded mid-drive
    this.saved = { gps: 0, gpsWeb: 0, imu: 0 };
    this.recorders = [];
    this.startedAt = 0;
    this.gpsStatus = 'waiting';
    this.wakeLock = null;
    this.pending = [];
  }

  // active: { id, createdAt, mode, owner }, kept so an unfinished drive can be brought back.
  async start(active) {
    const mimeType = pickType();
    const add = (cam, stream, bps) => {
      if (!stream) return;
      // a key frame every second, so checking can jump through the video fast
      // (browsers otherwise add almost none; phones that don't know this option ignore it)
      const mr = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bps, videoKeyFrameIntervalDuration: 1000 });
      mr.ondataavailable = (e) => { if (e.data && e.data.size) this.pending.push(local.addChunk(this.rec, cam, e.data)); };
      mr.start(CHUNK_MS);
      this.recorders.push(mr);
    };
    if (this.cams.native) {
      // the phone app writes the video files itself; its road file has the sound,
      // so the turn signal is found from that file after the drive
      const r = await (await import('./native.js')).dualCamera().startRecording();
      this.startedAt = performance.now();
      this.active = { ...active, createdAt: Date.now(), native: true, folder: r?.folder || null };
    } else {
      this.startedAt = performance.now();
      this.active = { ...active, createdAt: Date.now(), native: false };
      add('road', this.cams.road, 2_000_000);
      add('driver', this.cams.driver, 600_000);
    }
    try { await local.set('activeDrive', this.active); } catch { /* the drive still records */ }
    await this.startSensors();
  }

  // The screen was reloaded while the phone kept recording: carry on with the same drive.
  async resume(active, elapsedSec) {
    this.startedAt = performance.now() - elapsedSec * 1000;
    this.active = active;
    this.before = await local.takeSensors(this.rec);
    await this.startSensors();
  }

  async startSensors() {
    this.startGps();
    // motion sensors (turns, lane changes) and the turn-signal listener. Both
    // are optional: the drive still works without them.
    this.motion = recordMotion(() => this.elapsed());
    if (!this.cams.native) try { this.signal = await listenForSignal(); } catch { this.signal = null; }
    await this.keepAwake();
    document.addEventListener('visibilitychange', this.onVis = () => { if (document.visibilityState === 'visible') this.keepAwake(); else this.saveSensors(); });
    this.saver = setInterval(() => this.saveSensors(), SAVE_MS);
  }

  // Write the readings that are new since last time.
  async saveSensors() {
    const all = { gps: this.gps, gpsWeb: this.gpsWeb, imu: this.motion?.samples || [] };
    const rows = {};
    for (const k of Object.keys(all)) { rows[k] = all[k].slice(this.saved[k]); this.saved[k] = all[k].length; }
    if (rows.gps.length + rows.gpsWeb.length + rows.imu.length === 0) return;
    try { await local.addSensors(this.rec, rows); } catch (e) { console.warn('Could not save readings', e); }
  }

  elapsed() { return (performance.now() - this.startedAt) / 1000; }

  startGps() {
    if (this.cams.native) this.startNavGps();
    if (!navigator.geolocation) { this.gpsStatus = 'unavailable'; return; }
    this.watchId = navigator.geolocation.watchPosition((p) => {
      const c = p.coords;
      this.gpsStatus = 'on';
      this.gpsWeb.push({
        t: fixTime(this.elapsed(), p.timestamp),
        lat: c.latitude, lng: c.longitude, acc: Math.round(c.accuracy),
        speed: c.speed == null || Number.isNaN(c.speed) ? null : Math.round(c.speed * 3.6 * 10) / 10,
        heading: c.heading == null || Number.isNaN(c.heading) ? null : Math.round(c.heading),
      });
    }, () => { if (!this.gps.length) this.gpsStatus = 'off'; }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }

  // iPhone's navigation-grade feed (native/ios/.../DriveLocation.swift). If it
  // gives nothing, the browser's GPS above is used.
  async startNavGps() {
    try {
      const p = (await import('./native.js')).dualCamera();
      this.navSub = await p.addListener('location', (f) => {
        this.gpsStatus = 'on';
        this.gps.push({
          t: fixTime(this.elapsed(), f.ms), lat: f.lat, lng: f.lng, acc: Math.round(f.acc),
          speed: num(f.speed, 3.6), heading: num(f.heading, 1, 0),
          speedAcc: num(f.speedAcc, 3.6), headingAcc: num(f.headingAcc, 1, 0),
        });
      });
      await p.startLocation();
    } catch { /* not on this phone */ }
  }

  async keepAwake() {
    try { this.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  }

  // Stop everything and return what lib/drivesave.js keeps: { videos: {road, driver}
  // or parts, gps, gpsWeb, imu, signal, durationSec, offset }. Throws if the video
  // couldn't be saved; the readings are on the phone by then.
  // offset: seconds the driver video started after the road video.
  async stop() {
    const durationSec = this.elapsed();
    clearInterval(this.saver);
    let imu = this.motion ? this.motion.stop() : [];
    await this.saveSensors();
    let signal = null;
    try { signal = this.signal ? await this.signal.stop() : null; } catch { signal = null; }
    let nativeFiles = null, failed = null;
    if (this.cams.native) {
      const { dualCamera } = await import('./native.js');
      this.navSub?.remove?.();
      dualCamera().stopLocation().catch(() => {});
      try { nativeFiles = await dualCamera().stopRecording(); } catch (e) { failed = e; }
    }
    await Promise.all(this.recorders.map((mr) => new Promise((resolve) => {
      if (mr.state === 'inactive') return resolve();
      mr.addEventListener('stop', () => setTimeout(resolve, 50), { once: true });
      mr.stop();
    })));
    await Promise.all(this.pending);
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    try { await this.wakeLock?.release(); } catch { /* ignore */ }
    document.removeEventListener('visibilitychange', this.onVis);
    closeCameras(this.cams);
    if (failed) throw failed;
    const join = (k, rows) => (this.before ? [...this.before[k], ...rows] : rows);
    const gps = join('gps', this.gps), gpsWeb = join('gpsWeb', this.gpsWeb);
    imu = join('imu', imu);
    if (nativeFiles?.parts) return { parts: nativeFiles.parts, capture: nativeFiles.capture || null, gps, gpsWeb, imu };
    if (nativeFiles) {
      const { road, driver = null, audio = null, driverOffsetSec = 0 } = nativeFiles;
      return { videos: { native: true, road, driver, audio }, gps, gpsWeb, imu, signal, durationSec, offset: driverOffsetSec || 0 };
    }
    const videos = await local.takeChunks(this.rec);
    return { videos, gps, gpsWeb, imu, signal, durationSec, offset: 0 };
  }
}
