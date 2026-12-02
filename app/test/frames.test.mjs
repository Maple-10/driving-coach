import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPlay, FRAMES } from '../lib/frames.js';

test('switches to playing forward only when jumps are clearly slow', () => {
  assert.equal(shouldPlay([10, 12, 9]), false, 'too few jumps to tell');
  assert.equal(shouldPlay([10, 12, 9, 15, 11, 14]), false, 'fast jumps: keep jumping');
  assert.equal(shouldPlay([30, 60, 90, 120, 150, 180]), true, 'jumps getting slower: few key frames');
  assert.equal(shouldPlay([300, 8, 9, 10, 11, 12]), false, 'one slow jump (first load) is not enough');
  assert.equal(FRAMES.rate, 4);
});
