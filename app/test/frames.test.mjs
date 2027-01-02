import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPlay, FRAMES, FrameStepper, seek } from '../lib/frames.js';

test('switches to playing forward only when jumps are clearly slow', () => {
  assert.equal(shouldPlay([10, 12, 9]), false, 'too few jumps to tell');
  assert.equal(shouldPlay([10, 12, 9, 15, 11, 14]), false, 'fast jumps: keep jumping');
  assert.equal(shouldPlay([30, 60, 90, 120, 150, 180]), true, 'jumps getting slower: few key frames');
  assert.equal(shouldPlay([300, 8, 9, 10, 11, 12]), false, 'one slow jump (first load) is not enough');
  assert.equal(FRAMES.rate, 4);
});

// a stand-in video whose player can die: jumps never finish until it is opened again
function fakeVideo({ dead, revives }) {
  const on = new Set();
  return {
    dead, loads: 0, duration: 60, readyState: 4, _t: 0,
    get currentTime() { return this._t; },
    set currentTime(t) { this._t = t; if (!this.dead) setTimeout(() => [...on].forEach((f) => f()), 1); },
    addEventListener(_, f) { on.add(f); }, removeEventListener(_, f) { on.delete(f); },
    pause() {}, load() { this.loads++; this._t = 0; if (revives) this.dead = false; },
  };
}
const quick = { ...FRAMES, seekWaitMs: 20, firstWaitMs: 20, drawWaitMs: 5 };

test('a video whose player died is opened again and carries on', async () => {
  const v = fakeVideo({ dead: true, revives: true }), s = new FrameStepper(v, quick);
  await s.to(5);
  assert.equal(v.currentTime, 5);
  assert.equal(s.reopened, 1);
  await s.to(6);
  assert.equal(v.loads, 1);
});

test('a video that stays dead ends with an error, not a hang', async () => {
  const s = new FrameStepper(fakeVideo({ dead: true, revives: false }), quick);
  await assert.rejects(async () => { for (let t = 1; t < 20; t++) await s.to(t); }, /stopped loading/);
});

test('a jump waits until the new picture is the one being shown', async () => {
  const v = fakeVideo({ dead: false });
  let shown = 0; const asks = [];
  v.requestVideoFrameCallback = (f) => asks.push(f);
  const p = seek(v, 50, 200, { ...quick, drawWaitMs: 150 }).then(() => { assert.equal(shown, 50); });
  setTimeout(() => { shown = 50; asks.splice(0).forEach((f) => f(0, { mediaTime: 49.98 })); }, 30);   // 'seeked' fired long before
  await p;
});

test('a browser that never says which picture is up is not waited for every time', async () => {
  const v = fakeVideo({ dead: false });
  v.requestVideoFrameCallback = () => 1;
  for (let t = 1; t <= 5; t++) assert.equal(await seek(v, t, 200, quick), true);
  assert.equal(v.noFrameNews, 5);
  const t0 = performance.now();
  await seek(v, 6, 200, { ...quick, drawWaitMs: 1000 });
  assert.ok(performance.now() - t0 < 500);
});

test('late news about an older picture does not end the wait', async () => {
  const v = fakeVideo({ dead: false });
  const asks = []; let right = false;
  v.requestVideoFrameCallback = (f) => asks.push(f);
  const tell = (mediaTime) => asks.splice(0).forEach((f) => f(0, { mediaTime }));
  const p = seek(v, 23.25, 400, { ...quick, drawWaitMs: 300 }).then(() => assert.ok(right));
  setTimeout(() => tell(22.81), 20);
  setTimeout(() => { right = true; tell(23.25); }, 50);
  await p;
});

test('drives from the phone app are only ever jumped through', async () => {
  const v = fakeVideo({ dead: false });
  v.requestVideoFrameCallback = () => 1;
  const s = new FrameStepper(v, { ...quick, firstWaitMs: 200, seekWaitMs: 200, slowSeekMs: 0 }, { exact: true });
  for (let t = 1; t < 12; t++) await s.to(t);
  assert.equal(s.mode, 'seek');
});

test('a slow spell does not stop phone-app drives from waiting for the right picture', async () => {
  const v = fakeVideo({ dead: false });
  let quiet = false, right = null;
  v.requestVideoFrameCallback = (f) => { if (!quiet) setTimeout(() => { right = v.currentTime; f(0, { mediaTime: right }); }, 8); };
  const s = new FrameStepper(v, { ...quick, firstWaitMs: 200, seekWaitMs: 200 }, { exact: true });
  await s.to(1);
  quiet = true; for (let t = 2; t < 9; t++) await s.to(t);
  quiet = false; await s.to(20);
  assert.equal(right, 20);
});
