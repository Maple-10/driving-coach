// One place to save and load drives: always on this phone, and synced to the
// account when signed in.

import { local } from './store.js';
import * as cloud from './cloud.js';

const owner = () => cloud.user()?.uid || null;
// Only show drives that belong to whoever is signed in on this phone.
const ownLocal = async () => (await local.listDrives()).filter((d) => (d.owner || null) === owner());

export async function saveDrive(drive) {
  if (drive.owner === undefined) drive.owner = owner();
  await local.putDrive(drive);
  if (cloud.user() && drive.status === 'done') {
    try { await cloud.pushDrive(drive); drive.synced = true; await local.putDrive(drive); }
    catch (e) { console.warn('Sync failed, will retry later', e); }
  }
  return drive;
}

// Drives from this phone plus any synced from other devices (those have no video here).
// Screens must open straight away, so the synced list comes from a copy kept on
// this phone and is refreshed in the background. Only the very first load (no
// copy yet) waits for the cloud, and never longer than a few seconds. When a
// refresh brings something new, a "drives-changed" event lets the open screen redraw.
const remoteKey = (uid) => `remoteDrives:${uid}`;
const REFRESH_MS = 15000;   // don't ask the cloud again more often than this
const FIRST_WAIT_MS = 2500; // first load: wait this long for the cloud, then show what's here
let remote = { uid: null, list: null, at: 0 };
let pulling = null;

function refreshRemote(uid) {
  if (pulling) return pulling;
  pulling = (async () => {
    try {
      const list = await cloud.pullDrives();
      if (cloud.user()?.uid !== uid) return null; // signed out or switched while waiting
      const before = JSON.stringify(remote.uid === uid ? remote.list : null);
      remote = { uid, list, at: Date.now() };
      try { await local.set(remoteKey(uid), list); } catch { /* the copy is only a speed-up */ }
      if (before !== JSON.stringify(list)) dispatchEvent(new CustomEvent('drives-changed'));
      return list;
    } catch (e) {
      console.warn('Could not load synced drives', e);
      return null;
    } finally { pulling = null; }
  })();
  return pulling;
}

async function remoteDrives(uid) {
  if (remote.uid !== uid) {
    let saved = null;
    try { saved = await local.get(remoteKey(uid)); } catch { /* none */ }
    remote = { uid, list: Array.isArray(saved) ? saved : null, at: 0 };
  }
  if (remote.list) {
    if (Date.now() - remote.at > REFRESH_MS) refreshRemote(uid);
    return remote.list;
  }
  const first = refreshRemote(uid);
  const list = await Promise.race([first, new Promise((r) => setTimeout(() => r(null), FIRST_WAIT_MS))]);
  return list || [];
}

export async function listDrives() {
  const mine = await ownLocal();
  const uid = cloud.user()?.uid;
  if (!uid) return mine;
  const ids = new Set(mine.map((d) => d.id));
  const extra = (await remoteDrives(uid)).filter((d) => !ids.has(d.id)).map((d) => ({ ...d, remoteOnly: true }));
  return [...mine, ...extra].sort((a, b) => b.createdAt - a.createdAt);
}

// Forget the copy of synced drives (on sign-out and account deletion).
export async function forgetSynced(uid) {
  if (!uid) return;
  if (remote.uid === uid) remote = { uid: null, list: null, at: 0 };
  try { await local.set(remoteKey(uid), null); } catch { /* fine */ }
}

export async function getDrive(id) {
  const d = await local.getDrive(id);
  if (d && (d.owner || null) === owner()) return d;
  return (await listDrives()).find((x) => x.id === id) || null;
}

export async function deleteDrive(id) {
  await local.deleteDrive(id);
  const uid = cloud.user()?.uid;
  if (uid && remote.uid === uid && remote.list) {
    remote.list = remote.list.filter((d) => d.id !== id);
    try { await local.set(remoteKey(uid), remote.list); } catch { /* fine */ }
  }
  if (uid) { try { await cloud.removeDrive(id); } catch (e) { console.warn(e); } }
}

// Push anything that finished while offline.
export async function syncPending() {
  if (!cloud.user()) return;
  for (const d of await ownLocal()) {
    if (d.status === 'done' && !d.synced) {
      try { await cloud.pushDrive(d); d.synced = true; await local.putDrive(d); } catch { return; }
    }
  }
}
