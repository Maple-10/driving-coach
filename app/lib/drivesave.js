// Turns what the recorder hands over into saved drives, and brings back a drive
// that was never finished (the app was closed, or the phone ran out of battery).

import { local, newId } from './store.js';

const MIN_PART_SEC = 20; // shorter leftovers around an interruption aren't worth a drive of their own

// Times shifted so 0 is the start of this part, and only what happened in it.
const within = (rows, start, len) => (rows || [])
  .filter((r) => r.t >= start && r.t <= start + len)
  .map((r) => ({ ...r, t: Math.round((r.t - start) * 1000) / 1000 }));

// Pure (tested in Node). A recording is one part, or several when the phone
// interrupted it. parts: [{ road, driver?, audio?, start, duration }].
// The longest part keeps the drive's id; other long ones become drives of their own.
export function drivesFromParts(base, parts, { gps, gpsWeb, imu }, makeId) {
  const good = [...parts].sort((a, b) => b.duration - a.duration).filter((p, i) => i === 0 || p.duration >= MIN_PART_SEC);
  return good.map((p, i) => {
    const mine = within(gps, p.start, p.duration);
    return {
      videos: { native: true, road: p.road, driver: p.driver || null, audio: p.audio || null },
      drive: {
        ...base, id: i === 0 ? base.id : makeId(), createdAt: base.createdAt + p.start * 1000, durationSec: p.duration,
        source: 'app', status: 'analysing', offset: 0, signal: null, hasDriverVideo: !!p.driver,
        // the navigation feed when it worked, else the web view's own GPS
        ...pickGps(mine, within(gpsWeb, p.start, p.duration)),
        imu: within(imu, p.start, p.duration),
      },
    };
  });
}

// The navigation-grade feed wins unless it clearly missed part of the drive.
export function pickGps(nav, web) {
  const useNav = (nav?.length || 0) > 0 && nav.length >= 0.6 * (web?.length || 0);
  return { gps: useNav ? nav : web || [], gpsSource: useNav ? 'navigation' : 'web' };
}

// Saves the drive(s), then forgets the safety copy. saveDrive is passed in (lib/drives.js).
export async function keepDrive(active, rec, saveDrive) {
  const base = { id: active.id, createdAt: active.createdAt, mode: active.mode, owner: active.owner, capture: rec.capture || null };
  let list;
  if (rec.parts) list = drivesFromParts(base, rec.parts, rec, newId);
  else {
    const { videos, gps, gpsWeb, imu, signal, durationSec, offset } = rec;
    list = [{ videos, drive: { ...base, durationSec, source: videos.native ? 'app' : 'recorded', status: 'analysing', ...pickGps(gps, gpsWeb), imu, signal, offset, hasDriverVideo: !!videos.driver } }];
  }
  for (const { videos, drive } of list) { await local.putVideos(drive.id, videos); await saveDrive(drive); }
  await local.set('activeDrive', null);
  await local.clearChunks(active.id);
  return list[0].drive.id;
}

// Called when the app starts. Returns { resume } when the phone is still
// recording (only the screen was reloaded), { id } for a drive that was brought
// back, or null. Never throws: starting the app matters more.
export async function rescueDrive(saveDrive) {
  try {
    const active = await local.get('activeDrive');
    if (!active) return null;
    if (active.native) {
      const { dualCamera, nativeInfo } = await import('./native.js');
      const info = await nativeInfo();
      if (info?.recording && info.folder === active.folder) return { resume: { active, info } };
      const { parts = [] } = active.folder ? await dualCamera().recover({ folder: active.folder }) : {};
      if (parts.length) return { id: await keepDrive(active, { parts, ...(await local.takeSensors(active.id)) }, saveDrive) };
    } else {
      const videos = await local.takeChunks(active.id);
      if (videos.road) {
        const s = await local.takeSensors(active.id);
        const last = Math.max(0, ...[s.gpsWeb, s.imu].map((r) => r[r.length - 1]?.t || 0));
        return { id: await keepDrive(active, { videos, ...s, signal: null, durationSec: last || null, offset: 0 }, saveDrive) };
      }
    }
    await local.set('activeDrive', null); // nothing was filmed
    await local.clearChunks(active.id);
  } catch (e) { console.warn('Could not bring back the last drive', e); }
  return null;
}
