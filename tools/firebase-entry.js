// Bundled into app/vendor/firebase.mjs by tools/build-firebase.sh, so the app
// needs no build step and no outside script hosts.
export { initializeApp } from 'firebase/app';
export {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  getRedirectResult, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, sendEmailVerification, reload, signOut, deleteUser, getIdTokenResult, indexedDBLocalPersistence, browserLocalPersistence, setPersistence,
} from 'firebase/auth';
export {
  getFirestore, doc, setDoc, getDoc, getDocs, deleteDoc, increment, collection, query, orderBy, limit, writeBatch,
} from 'firebase/firestore';
