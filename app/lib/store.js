// Everything kept on this phone, in the browser's own database (IndexedDB).
//   drives : one record per drive (report, samples, GPS, status)
//   videos : the drive's road and driver videos (never leave the phone)
//   chunks : pieces of a recording in progress, so a crash loses little
//   kv     : small settings (consent, theme)

const DB_NAME = 'driving-coach';
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('drives', { keyPath: 'id' });
      d.createObjectStore('videos');
      const c = d.createObjectStore('chunks', { autoIncrement: true });
      c.createIndex('byRec', 'rec');
      d.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((r) => { out = r; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Storage was refused. Your phone may be out of space.'));
  });
}

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const local = {
  async putDrive(drive) { await tx('drives', 'readwrite', (s) => s.put(drive)); return drive; },
  async getDrive(id) { return tx('drives', 'readonly', (s) => req2p(s.get(id))); },
  async listDrives() {
    const all = await tx('drives', 'readonly', (s) => req2p(s.getAll()));
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async deleteDrive(id) {
    const v = await tx('videos', 'readonly', (s) => req2p(s.get(id)));
    if (v?.native) await (await import('./native.js')).deleteNativeFiles(v);
    await tx('drives', 'readwrite', (s) => s.delete(id));
    await tx('videos', 'readwrite', (s) => s.delete(id));
  },
  async putVideos(id, videos) { await tx('videos', 'readwrite', (s) => s.put(videos, id)); },
  // Videos recorded by the phone app are files; they come back as URLs (strings),
  // which play and analyse the same way as the browser's Blobs.
  async getVideos(id) {
    const v = await tx('videos', 'readonly', (s) => req2p(s.get(id)));
    if (!v?.native) return v;
    const { fileUrl, nativeInfo, setNativeRoot } = await import('./native.js');
    setNativeRoot((await nativeInfo())?.root);
    return { native: true, road: fileUrl(v.road), driver: fileUrl(v.driver), audio: fileUrl(v.audio) };
  },

  async addChunk(rec, cam, blob) { await tx('chunks', 'readwrite', (s) => s.add({ rec, cam, blob })); },
  // Join the saved pieces of a recording back into one video per camera.
  async takeChunks(rec) {
    const rows = await tx('chunks', 'readonly', (s) => req2p(s.index('byRec').getAll(rec)));
    const by = {};
    for (const r of rows) if (r.blob) (by[r.cam] ||= []).push(r.blob);
    const out = {};
    for (const [cam, blobs] of Object.entries(by)) out[cam] = new Blob(blobs, { type: blobs[0].type });
    return out;
  },
  // GPS and motion readings are saved every few seconds too, beside the video pieces.
  async addSensors(rec, rows) { await tx('chunks', 'readwrite', (s) => s.add({ rec, cam: 'sensors', ...rows })); },
  async takeSensors(rec) {
    const rows = await tx('chunks', 'readonly', (s) => req2p(s.index('byRec').getAll(rec)));
    const out = { gps: [], gpsWeb: [], imu: [] };
    for (const r of rows) if (r.cam === 'sensors') for (const k of Object.keys(out)) for (const x of r[k] || []) out[k].push(x);
    return out;
  },
  async clearChunks(rec) {
    const keys = await tx('chunks', 'readonly', (s) => req2p(s.index('byRec').getAllKeys(rec)));
    await tx('chunks', 'readwrite', (s) => keys.forEach((k) => s.delete(k)));
  },

  async get(key) { return tx('kv', 'readonly', (s) => req2p(s.get(key))); },
  async set(key, value) { await tx('kv', 'readwrite', (s) => s.put(value, key)); },
};

// Ask the browser not to clear our storage when space runs low.
export async function askPersistentStorage() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch { /* ignore */ }
  return false;
}

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
