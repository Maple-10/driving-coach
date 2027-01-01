// Bundled into app/vendor/firebase.mjs by tools/build-firebase.sh, so the app
// needs no build step and no outside script hosts.
export { initializeApp } from 'firebase/app';
export {
  getAuth, initializeAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  getRedirectResult, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, sendEmailVerification, reload, signOut, deleteUser, indexedDBLocalPersistence, browserLocalPersistence, setPersistence,
} from 'firebase/auth';
export {
  getFirestore, doc, setDoc, getDocs, deleteDoc, collection, query, orderBy, limit, writeBatch,
} from 'firebase/firestore';
