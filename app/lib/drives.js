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
export async function listDrives() {
  const mine = await ownLocal();
  if (!cloud.user()) return mine;
  try {
    const remote = await cloud.pullDrives();
    const ids = new Set(mine.map((d) => d.id));
    const extra = remote.filter((d) => !ids.has(d.id)).map((d) => ({ ...d, remoteOnly: true }));
    return [...mine, ...extra].sort((a, b) => b.createdAt - a.createdAt);
  } catch (e) {
    console.warn('Could not load synced drives', e);
    return mine;
  }
}

export async function getDrive(id) {
  const d = await local.getDrive(id);
  if (d && (d.owner || null) === owner()) return d;
  return (await listDrives()).find((x) => x.id === id) || null;
}

export async function deleteDrive(id) {
  await local.deleteDrive(id);
  if (cloud.user()) { try { await cloud.removeDrive(id); } catch (e) { console.warn(e); } }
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
