import test from 'node:test';
import assert from 'node:assert/strict';
import { drivesFromParts, pickGps } from '../lib/drivesave.js';
import { fixTime } from '../lib/recorder.js';
import { currentPath } from '../lib/native.js';

const secs = (a, b) => Array.from({ length: b - a }, (_, i) => ({ t: a + i, speed: 40 }));
const base = { id: 'd1', createdAt: 1_000_000, mode: 'practice', owner: 'u' };
const ids = () => { let n = 1; return () => `x${++n}`; };

test('a normal drive is one drive with all its readings', () => {
  const [d, ...rest] = drivesFromParts(base, [{ road: 'r', driver: 'd', audio: 'a', start: 0, duration: 600 }], { gps: secs(0, 600), gpsWeb: secs(0, 600), imu: secs(0, 600) }, ids());
  assert.equal(rest.length, 0);
  assert.equal(d.drive.id, 'd1'); assert.equal(d.drive.gps.length, 600); assert.equal(d.drive.gpsSource, 'navigation');
  assert.deepEqual(d.videos, { native: true, road: 'r', driver: 'd', audio: 'a' });
});

test('an interrupted drive keeps both halves, each lined up with its own video', () => {
  const out = drivesFromParts(base, [
    { road: 'r0', driver: 'd0', start: 0, duration: 100 },
    { road: 'r1', driver: 'd1', start: 130, duration: 400 },
    { road: 'r2', start: 540, duration: 4 },
  ], { gps: secs(0, 550), gpsWeb: [], imu: secs(0, 550) }, ids());
  assert.equal(out.length, 2); // the 4-second leftover is dropped
  assert.equal(out[0].drive.id, 'd1'); assert.equal(out[0].videos.road, 'r1');
  assert.equal(out[0].drive.gps[0].t, 0); assert.equal(out[0].drive.gps.at(-1).t, 400);
  assert.equal(out[0].drive.createdAt, base.createdAt + 130000);
  assert.equal(out[1].drive.id, 'x2'); assert.equal(out[1].drive.gps.length, 101);
});

test('the browser GPS takes over when the navigation feed gave nothing or stopped early', () => {
  assert.equal(pickGps([], secs(0, 50)).gpsSource, 'web');
  assert.equal(pickGps(secs(0, 10), secs(0, 50)).gpsSource, 'web');
  assert.equal(pickGps(secs(0, 48), secs(0, 50)).gpsSource, 'navigation');
  assert.deepEqual(pickGps(undefined, undefined).gps, []);
});

test('GPS fixes are timed by when they were measured', () => {
  assert.equal(fixTime(10, 9_300, 10_000), 9.3);
  assert.equal(fixTime(10, 10_500, 10_000), 10);  // clock ahead
  assert.equal(fixTime(10, 1_000, 99_000), 10);   // an old or odd timestamp
});

test('saved videos are found after an app update moved the folder', () => {
  const old = '/var/mobile/A/Library/Application Support/drives/UUID-1/road.mp4';
  assert.equal(currentPath(old, '/var/mobile/B/Library/Application Support/drives'), '/var/mobile/B/Library/Application Support/drives/UUID-1/road.mp4');
  assert.equal(currentPath(old, null), old);
});

test('the camera recorder is found the way the phone app really provides it', async () => {
  const { dualCamera } = await import('../lib/native.js');
  const DualCamera = { open() {} };
  // what Capacitor's native bridge sets up: Plugins, and no registerPlugin()
  globalThis.window = { Capacitor: { isNativePlatform: () => true, Plugins: { DualCamera } } };
  try { assert.equal(dualCamera(), DualCamera); } finally { delete globalThis.window; }
});
