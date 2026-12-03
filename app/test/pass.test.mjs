// Test Pass rules: free drives, price text, the web checkout link.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PASS, freeLeft, canStartDrive, priceText } from '../lib/pass.js';
import { webCheckoutUrl, isCancel, billingReady, MIN_COUNTED_SEC } from '../lib/billing.js';

test('three free drives, then the pass', () => {
  assert.equal(PASS.freeDrives, 3);
  assert.equal(PASS.priceCad, 39);
  assert.equal(freeLeft(0, false), 3);
  assert.equal(freeLeft(2, false), 1);
  assert.equal(freeLeft(3, false), 0);
  assert.equal(freeLeft(9, false), 0);
  assert.equal(freeLeft(-4, false), 3);
  assert.equal(freeLeft(50, true), Infinity);
  assert.equal(canStartDrive(2, false), true);
  assert.equal(canStartDrive(3, false), false);
  assert.equal(canStartDrive(3, true), true);
});

test('price reads naturally in each language', () => {
  assert.equal(priceText('en-CA'), '$39');
  assert.match(priceText('fr-CA'), /^39\s\$$/);
  assert.match(priceText('zh-CN'), /39/);
  assert.equal(priceText('not-a-locale!!'), 'CA$39');
});

test('web checkout link carries the account id in the path, encoded', () => {
  const url = new URL(webCheckoutUrl('ab/c d', 'me@x.ca', 'https://pay.rev.cat/tok123/'));
  assert.equal(url.origin, 'https://pay.rev.cat');
  assert.equal(url.pathname, '/tok123/ab%2Fc%20d');
  assert.equal(url.searchParams.get('email'), 'me@x.ca');
  assert.equal(url.searchParams.get('currency'), 'CAD');
  assert.equal(new URL(webCheckoutUrl('u1', null, 'https://pay.rev.cat/t')).searchParams.has('email'), false);
});

test('a cancelled store purchase is not an error', () => {
  assert.equal(isCancel({ code: '1' }), true);
  assert.equal(isCancel({ userCancelled: true }), true);
  assert.equal(isCancel({ code: '2' }), false);
  assert.equal(isCancel(null), false);
});

test('nobody is limited until payments are set up', () => {
  // config.js ships with no RevenueCat keys, and outside a browser there is no account.
  assert.equal(billingReady(), false);
  assert.equal(MIN_COUNTED_SEC, 60);
});
