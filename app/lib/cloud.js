// Sign-in and syncing on Google Cloud (Firebase Auth and Firestore).
// Sign-in and syncing fit Firebase's free allowance. The Test Pass needs the
// pay-as-you-go (Blaze) plan for one small function that RevenueCat calls.
// Only scores, mistakes and the drive's numbers are synced. Videos never leave
// the phone. If app/config.js has no settings, the app runs on this phone only.

import { firebaseConfig } from '../config.js';

let fb = null, app, auth, firestore;
let currentUser = null;
const listeners = new Set();

export const cloudEnabled = !!firebaseConfig;

export async function initCloud() {
  if (!cloudEnabled) return null;
  fb = await import('../vendor/firebase.mjs');
  app = fb.initializeApp(firebaseConfig);
  auth = fb.getAuth(app);
  try { await fb.setPersistence(auth, fb.indexedDBLocalPersistence); } catch { await fb.setPersistence(auth, fb.browserLocalPersistence); }
  firestore = fb.getFirestore(app);
  try { await fb.getRedirectResult(auth); } catch { /* shown on the sign-in screen instead */ }
  await new Promise((resolve) => {
    fb.onAuthStateChanged(auth, (u) => {
      currentUser = u;
      listeners.forEach((fn) => fn(u));
      resolve();
    });
  });
  return currentUser;
}

export const user = () => currentUser;
export const onUser = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

// Installed home-screen apps on iPhone block pop-ups, so use a full-page redirect there.
export async function signInGoogle() {
  const provider = new fb.GoogleAuthProvider();
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return fb.signInWithRedirect(auth, provider);
  return fb.signInWithPopup(auth, provider);
}
export const signInEmail = (email, pw) => fb.signInWithEmailAndPassword(auth, email, pw);
// New email accounts get Google's free "confirm your email" message, in the
// app's language. A failed send never stops the sign-up; Settings offers a resend.
export async function signUpEmail(email, pw, langCode) {
  const cred = await fb.createUserWithEmailAndPassword(auth, email, pw);
  try { await sendVerification(langCode, cred.user); } catch (e) { console.warn('Confirmation email not sent', e); }
  return cred;
}
export async function sendVerification(langCode, u = currentUser) {
  if (!u) return;
  if (langCode) auth.languageCode = langCode;
  await fb.sendEmailVerification(u);
}
// Email-and-password accounts that haven't tapped the link yet (Google accounts are already confirmed).
export const needsEmailCheck = (u = currentUser) => !!u && !u.emailVerified && (u.providerData || []).some((p) => p.providerId === 'password');
// Ask Google whether the link has been tapped since sign-in.
export async function refreshUser() {
  if (!currentUser) return false;
  await fb.reload(currentUser);
  return !!currentUser.emailVerified;
}
export const resetPassword = (email) => fb.sendPasswordResetEmail(auth, email);
export const signOutUser = () => fb.signOut(auth);

export function friendlyAuthError(err) {
  const code = err?.code || '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'That email and password don\'t match. Try again or reset your password.';
  if (code.includes('email-already-in-use')) return 'There\'s already an account with that email. Sign in instead.';
  if (code.includes('weak-password')) return 'Use a password with at least 6 characters.';
  if (code.includes('invalid-email')) return 'That email doesn\'t look right.';
  if (code.includes('popup-closed')) return 'Sign-in was closed before it finished.';
  if (code.includes('network')) return 'No connection. Check your internet and try again.';
  return 'Sign-in didn\'t work. Please try again.';
}

// --- drive sync ---------------------------------------------------------------
// users/{uid}/drives/{driveId}               summary + report (small)
// users/{uid}/drives/{driveId}/parts/{n}     the drive's raw numbers, split into
//                                            pieces (kept for tuning and training later)

const PART = 2500; // samples per piece, keeps each piece well under Firestore's 1 MB limit

export function summaryOf(drive) {
  return {
    id: drive.id,
    createdAt: drive.createdAt,
    durationSec: drive.durationSec ?? null,
    source: drive.source,
    mode: drive.mode || 'practice',
    status: drive.status,
    report: drive.report ?? null,
    hasVideoOnDevice: true,
  };
}

// Firestore can't store lists of lists, so each field becomes its own list.
function columns(rows, fields) {
  const out = {};
  for (const f of fields) out[f] = rows.map((r) => (r[f] ?? null));
  return out;
}

export function partsOf(drive) {
  const parts = [];
  const add = (kind, rows, fields) => {
    for (let i = 0; i < (rows || []).length; i += PART) {
      parts.push({ kind, from: i, ...columns(rows.slice(i, i + PART), fields) });
    }
  };
  add('road', drive.samples?.road, ['t', 'motion', 'shift', 'stopSign']);
  add('driver', drive.samples?.driver, ['t', 'yaw']);
  add('gps', drive.gps, ['t', 'lat', 'lng', 'acc', 'speed', 'heading']);
  return parts;
}

export async function pushDrive(drive) {
  if (!currentUser) return;
  const uid = currentUser.uid;
  const batch = fb.writeBatch(firestore);
  batch.set(fb.doc(firestore, 'users', uid, 'drives', drive.id), summaryOf(drive));
  partsOf(drive).forEach((p, n) => batch.set(fb.doc(firestore, 'users', uid, 'drives', drive.id, 'parts', String(n)), { ...p, version: 1 }));
  await batch.commit();
}

export async function pullDrives() {
  if (!currentUser) return [];
  const q = fb.query(fb.collection(firestore, 'users', currentUser.uid, 'drives'), fb.orderBy('createdAt', 'desc'), fb.limit(100));
  const snap = await fb.getDocs(q);
  return snap.docs.map((d) => d.data());
}

export async function removeDrive(id) {
  if (!currentUser) return;
  const uid = currentUser.uid;
  const parts = await fb.getDocs(fb.collection(firestore, 'users', uid, 'drives', id, 'parts'));
  const batch = fb.writeBatch(firestore);
  parts.docs.forEach((d) => batch.delete(d.ref));
  batch.delete(fb.doc(firestore, 'users', uid, 'drives', id));
  await batch.commit();
}

// --- error reports (lib/errors.js) ---------------------------------------------
// errors/{auto id}: write-only from the app (the rules allow create, never read).
export async function pushError(note) {
  if (!currentUser) return;
  await fb.setDoc(fb.doc(fb.collection(firestore, 'errors')), { ...note, uid: currentUser.uid });
}

// --- account deletion -----------------------------------------------------------
// Deletes every synced drive (and its pieces), then the sign-in account itself.
// Firebase only lets an account be deleted soon after signing in, so check
// first and stop before anything is deleted; the caller asks the person to
// sign in again. Firebase allows about 5 minutes; we use 4.
export const RECENT_MS = 4 * 60 * 1000;
export function signedInRecently(u = currentUser) {
  const at = Date.parse(u?.metadata?.lastSignInTime || '');
  return Number.isFinite(at) && Date.now() - at < RECENT_MS;
}
// --- Test Pass ---------------------------------------------------------------
// Who has the pass: RevenueCat's function on our Firebase project puts the
// active entitlements on the person's sign-in token (custom claim). Only that
// function can set it, so the account is the source of truth.
export async function passClaims(entitlement, refresh = false) {
  if (!currentUser) return false;
  const { claims } = await fb.getIdTokenResult(currentUser, refresh);
  return Array.isArray(claims.revenueCatEntitlements) && claims.revenueCatEntitlements.includes(entitlement);
}

// Free drives used, kept on the account so deleting drives doesn't reset it.
// firestore.rules only lets this number go up by one at a time.
export async function drivesUsed() {
  if (!currentUser) return null;
  const snap = await fb.getDoc(fb.doc(firestore, 'users', currentUser.uid));
  const n = snap.exists() ? snap.data().drivesUsed : 0;
  return Number.isInteger(n) ? n : 0;
}
export async function countDrive() {
  if (!currentUser) return;
  await fb.setDoc(fb.doc(firestore, 'users', currentUser.uid), { drivesUsed: fb.increment(1) }, { merge: true });
}

export async function deleteAccount() {
  if (!currentUser) return;
  if (!signedInRecently()) throw Object.assign(new Error('Sign in again first'), { code: 'auth/requires-recent-login' });
  const uid = currentUser.uid;
  const refs = [];
  const drives = await fb.getDocs(fb.collection(firestore, 'users', uid, 'drives'));
  for (const d of drives.docs) {
    const parts = await fb.getDocs(fb.collection(firestore, 'users', uid, 'drives', d.id, 'parts'));
    parts.docs.forEach((p) => refs.push(p.ref));
    refs.push(d.ref);
  }
  refs.push(fb.doc(firestore, 'users', uid));
  for (let i = 0; i < refs.length; i += 400) {
    const batch = fb.writeBatch(firestore);
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
  await fb.deleteUser(currentUser);
}
