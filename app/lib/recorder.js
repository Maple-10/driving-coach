// Records a drive in the browser: the back camera (road), the front camera
// (driver) when the phone allows both at once, and GPS speed and heading.
// Pieces are saved to the phone every few seconds, so a crash loses little.

import { local } from './store.js';
import { recordMotion } from './capture/imu.js';
import { listenForSignal } from './capture/signal.js';
import { isNativeApp, openNativeCameras } from './native.js';

const CHUNK_MS = 4000;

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
    this.gps = [];
    this.recorders = [];
    this.startedAt = 0;
    this.gpsStatus = 'waiting';
    this.wakeLock = null;
    this.pending = [];
  }

  async start() {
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
      await (await import('./native.js')).dualCamera().startRecording();
      this.startedAt = performance.now();
    } else {
      this.startedAt = performance.now();
      add('road', this.cams.road, 2_000_000);
      add('driver', this.cams.driver, 600_000);
    }
    this.startGps();
    // motion sensors (turns, lane changes) and the turn-signal listener. Both
    // are optional: the drive still works without them.
    this.motion = recordMotion(() => this.elapsed());
    if (!this.cams.native) try { this.signal = await listenForSignal(); } catch { this.signal = null; }
    await this.keepAwake();
    document.addEventListener('visibilitychange', this.onVis = () => { if (document.visibilityState === 'visible') this.keepAwake(); });
  }

  elapsed() { return (performance.now() - this.startedAt) / 1000; }

  startGps() {
    if (!navigator.geolocation) { this.gpsStatus = 'unavailable'; return; }
    this.watchId = navigator.geolocation.watchPosition((p) => {
      const c = p.coords;
      this.gpsStatus = 'on';
      this.gps.push({
        t: +this.elapsed().toFixed(2),
        lat: c.latitude, lng: c.longitude, acc: Math.round(c.accuracy),
        speed: c.speed == null || Number.isNaN(c.speed) ? null : Math.round(c.speed * 3.6 * 10) / 10,
        heading: c.heading == null || Number.isNaN(c.heading) ? null : Math.round(c.heading),
      });
    }, () => { this.gpsStatus = 'off'; }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }

  async keepAwake() {
    try { this.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  }

  // Stop everything and return { videos: {road, driver}, gps, imu, signal, durationSec, offset }.
  // offset: seconds the driver video started after the road video.
  async stop() {
    const durationSec = this.elapsed();
    const imu = this.motion ? this.motion.stop() : [];
    let signal = null;
    try { signal = this.signal ? await this.signal.stop() : null; } catch { signal = null; }
    let nativeFiles = null;
    if (this.cams.native) {
      const { dualCamera } = await import('./native.js');
      nativeFiles = await dualCamera().stopRecording();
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
    if (nativeFiles) {
      const { road, driver = null, audio = null, driverOffsetSec = 0 } = nativeFiles;
      return { videos: { native: true, road, driver, audio }, gps: this.gps, imu, signal, durationSec, offset: driverOffsetSec || 0 };
    }
    const videos = await local.takeChunks(this.rec);
    return { videos, gps: this.gps, imu, signal, durationSec, offset: 0 };
  }
}
