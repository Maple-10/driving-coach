import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPlay, FRAMES, FrameStepper } from '../lib/frames.js';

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
const quick = { ...FRAMES, seekWaitMs: 20 };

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
