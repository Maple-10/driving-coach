// In-memory stand-in for the Firebase bundle, for the Test Pass browser test.
const F = (window.__fake ||= { claims: [], docs: {}, user: { uid: 'u_test', email: 'maple.test@example.com', emailVerified: true, providerData: [], metadata: {} }, writes: 0 });
export const initializeApp = () => ({});
export const getAuth = () => ({});
export const onAuthStateChanged = (a, fn) => { setTimeout(() => fn(F.user), 0); return () => {}; };
export class GoogleAuthProvider {}
export const signInWithPopup = async () => {}; export const signInWithRedirect = async () => {}; export const getRedirectResult = async () => null;
export const signInWithEmailAndPassword = async () => {}; export const createUserWithEmailAndPassword = async () => {};
export const sendPasswordResetEmail = async () => {}; export const sendEmailVerification = async () => {}; export const reload = async () => {};
export const signOut = async () => {}; export const deleteUser = async () => {};
export const indexedDBLocalPersistence = {}; export const browserLocalPersistence = {}; export const setPersistence = async () => {};
export const getIdTokenResult = async (u, force) => { F.tokenRefreshes = (F.tokenRefreshes || 0) + (force ? 1 : 0); return { claims: F.claims.length ? { revenueCatEntitlements: [...F.claims] } : {} }; };
export const getFirestore = () => ({});
export const doc = (db, ...p) => ({ path: p.join('/') });
export const collection = (db, ...p) => ({ path: p.join('/') });
export const query = (c) => c; export const orderBy = () => null; export const limit = () => null;
export const getDocs = async () => ({ docs: [] });
export const getDoc = async (r) => { if (F.offline) throw new Error('offline'); return ({ exists: () => r.path in F.docs, data: () => F.docs[r.path] }); };
export const increment = (n) => ({ __inc: n });
export const setDoc = async (r, data, opts) => {
  if (F.offline) throw new Error('offline');
  const cur = F.docs[r.path] || {};
  const out = opts?.merge ? { ...cur } : {};
  for (const [k, v] of Object.entries(data)) out[k] = v && v.__inc ? (cur[k] || 0) + v.__inc : v;
  F.docs[r.path] = out; F.writes++;
};
export const deleteDoc = async (r) => { delete F.docs[r.path]; };
export const writeBatch = () => ({ set() {}, delete() {}, commit: async () => {} });
