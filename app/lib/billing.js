// Test Pass payments. One pass, three ways to buy it, one record of who has it:
//   iPhone app  -> Apple in-app purchase   } through RevenueCat's plugin
//   Android app -> Google Play billing     } (native/, "Purchases")
//   dryv.ca     -> card checkout on RevenueCat's payment page (Stripe)
// RevenueCat tells our Firebase project about every purchase, and its function
// there puts "test_pass" on the person's sign-in (a custom claim that only the
// server can set). That claim is the source of truth. The App User ID is always
// the Firebase uid, so a pass bought in one place works in all three.
//
// Until the keys in config.js (billingConfig) are filled in, billing is off for
// that platform and nobody is limited: the app works exactly as before.

import { billingConfig } from '../config.js';
import * as cloud from './cloud.js';
import { isNativeApp as nativeShell } from './native.js';
import { local } from './store.js';
import { PASS, freeLeft } from './pass.js';

const B = billingConfig || {};
const isNativeApp = () => typeof window !== 'undefined' && nativeShell();
export const ENTITLEMENT = B.entitlement || 'test_pass';
const platform = () => window.Capacitor?.getPlatform?.() || 'web';
const nativeKey = () => ({ ios: B.iosKey, android: B.androidKey }[platform()] || null);

export const billingReady = () => cloud.cloudEnabled && (isNativeApp() ? !!nativeKey() : !!B.webLink);
export const isWeb = () => !isNativeApp();

// Drives shorter than this (a mis-tap, a phone that fell) don't use up a free drive.
export const MIN_COUNTED_SEC = 60;

// --- RevenueCat in the phone apps --------------------------------------------
let rc = null, rcUser = null, configured = false;
async function purchases() {
  const uid = cloud.user()?.uid;
  if (!isNativeApp() || !nativeKey() || !uid) return null;
  rc ||= window.Capacitor.registerPlugin('Purchases');
  if (!configured) { await rc.configure({ apiKey: nativeKey(), appUserID: uid }); configured = true; }
  else if (rcUser !== uid) await rc.logIn({ appUserID: uid });
  rcUser = uid;
  return rc;
}
const activeIn = (info) => !!info?.entitlements?.active?.[ENTITLEMENT];
export const isCancel = (e) => !!e && (e.userCancelled === true || String(e.code) === '1' || e.errorCode === 1);

// --- the person's pass state ---------------------------------------------------
// Kept on the phone too, so Home opens straight away and works offline.
const key = () => `pass:${cloud.user()?.uid || 'none'}`;
async function saved() {
  try { return { hasPass: false, used: 0, pending: 0, ...(await local.get(key())) }; } catch { return { hasPass: false, used: 0, pending: 0 }; }
}
async function save(s) { try { await local.set(key(), s); } catch { /* only a speed-up */ } }

const view = (s) => ({ ready: true, hasPass: !!s.hasPass, used: s.used, left: freeLeft(s.used, s.hasPass) });
const OFF = { ready: false, hasPass: false, used: 0, left: Infinity };

// Fast: what we knew last time. Starts a check in the background and fires
// "drives-changed" if it learns something new, so Home redraws.
let checking = null;
export async function passState() {
  if (!billingReady() || !cloud.user()) return OFF;
  const s = await saved();
  checking ||= refresh(false).then((n) => {
    if (n && (n.hasPass !== s.hasPass || n.used !== s.used)) dispatchEvent(new CustomEvent('drives-changed'));
  }).catch(() => {}).finally(() => { checking = null; });
  return view(s);
}

// Thorough: asks the account (and the store, in the apps). Used before a drive
// starts and after a purchase. Never waits more than `wait` ms for the network.
export async function freshPassState({ wait = 4000, force = true } = {}) {
  if (!billingReady() || !cloud.user()) return OFF;
  const s = await Promise.race([refresh(force), new Promise((r) => setTimeout(() => r(null), wait))]);
  return view(s || await saved());
}

async function refresh(force) {
  const s = await saved();
  // Drives counted while offline go up to the account now.
  while (s.pending > 0) {
    try { await cloud.countDrive(); s.pending -= 1; } catch { break; }
  }
  let claim = null, store = null, used = null;
  try { claim = await cloud.passClaims(ENTITLEMENT, force); } catch { /* offline */ }
  try { used = await cloud.drivesUsed(); } catch { /* offline */ }
  if (isNativeApp()) {
    try { const p = await purchases(); if (p) store = activeIn((await p.getCustomerInfo()).customerInfo); } catch { /* offline */ }
  }
  // The account's claim decides. The store's own receipt covers the minute
  // between paying and the account hearing about it.
  if (claim !== null || store !== null) s.hasPass = !!(claim || store);
  if (used !== null) s.used = used + s.pending; // pending: counted here, not on the account yet
  await save(s);
  return s;
}

// Call once when a new drive is saved.
export async function countDrive(durationSec) {
  if (!billingReady() || !cloud.user()) return;
  if (durationSec != null && durationSec < MIN_COUNTED_SEC) return;
  const s = await saved();
  if (s.hasPass) return;
  s.used += 1;
  try { await cloud.countDrive(); } catch { s.pending += 1; }
  await save(s);
}

export async function mayStartDrive() {
  if (!billingReady() || !cloud.user()) return true;
  const st = await freshPassState({ force: false });
  return st.hasPass || st.left > 0;
}

// --- buying --------------------------------------------------------------------
// The price to show: the store's own text in the apps (Apple and Google require
// their price), our price on the web.
export async function storePackage() {
  const p = await purchases();
  if (!p) return null;
  const offerings = await p.getOfferings();
  const pkgs = offerings?.current?.availablePackages || [];
  return pkgs.find((x) => x.product?.identifier === B.productId) || pkgs[0] || null;
}

// Returns 'done', 'cancelled' or 'redirecting'. Throws on a real failure.
export async function buyPass() {
  const uid = cloud.user()?.uid;
  if (!uid) throw new Error('Sign in first');
  if (isNativeApp()) {
    const p = await purchases();
    const pkg = await storePackage();
    if (!p || !pkg) throw new Error('The store is not available right now.');
    try {
      const { customerInfo } = await p.purchasePackage({ aPackage: pkg });
      if (!activeIn(customerInfo)) throw new Error('The purchase did not finish.');
    } catch (e) { if (isCancel(e)) return 'cancelled'; throw e; }
    await save({ ...(await saved()), hasPass: true });
    return 'done';
  }
  location.href = webCheckoutUrl(uid, cloud.user()?.email);
  return 'redirecting';
}

// RevenueCat's hosted checkout. The success page is set in RevenueCat to
// https://dryv.ca/?paid=1 (it adds &app_user_id=...), and the app takes it from there.
export function webCheckoutUrl(uid, email, link = B.webLink) {
  const q = new URLSearchParams({ currency: 'CAD' });
  if (email) q.set('email', email);
  return `${String(link).replace(/\/+$/, '')}/${encodeURIComponent(uid)}?${q}`;
}

// After paying on the web, or "Restore purchase": ask again until the account
// shows the pass. RevenueCat usually tells us within seconds.
export async function waitForPass({ tries = 20, every = 3000 } = {}) {
  for (let i = 0; i < tries; i++) {
    const s = await refresh(true).catch(() => null);
    if (s?.hasPass) return true;
    await new Promise((r) => setTimeout(r, every));
  }
  return false;
}

export async function restorePass() {
  if (isNativeApp()) {
    const p = await purchases();
    if (p) {
      const { customerInfo } = await p.restorePurchases();
      if (activeIn(customerInfo)) { await save({ ...(await saved()), hasPass: true }); return true; }
    }
  }
  const s = await refresh(true).catch(() => null);
  return !!s?.hasPass;
}

// Signed out: the phone app forgets the store account too.
export async function forgetStoreUser() {
  if (rc && rcUser) { try { await rc.logOut(); } catch { /* already anonymous */ } }
  rcUser = null;
}

export { PASS };
