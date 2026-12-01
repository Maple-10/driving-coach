// Account deletion only goes ahead right after a sign-in (Firebase's rule),
// so the app checks first instead of deleting data and then failing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signedInRecently, RECENT_MS } from '../lib/cloud.js';

const at = (msAgo) => ({ metadata: { lastSignInTime: new Date(Date.now() - msAgo).toUTCString() } });

test('a sign-in a minute ago counts as recent', () => {
  assert.equal(signedInRecently(at(60_000)), true);
});

test('a sign-in longer ago than the limit does not', () => {
  assert.equal(signedInRecently(at(RECENT_MS + 60_000)), false);
});

test('no user or no sign-in time is never recent', () => {
  assert.equal(signedInRecently(null), false);
  assert.equal(signedInRecently({ metadata: {} }), false);
});
