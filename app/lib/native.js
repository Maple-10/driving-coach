// Bridge to the Dryv phone app (the web app wrapped in a native shell, see
// native/). In the phone app both cameras record at the same time through the
// DualCamera plugin, on every iPhone from the XS/XR on and on Android phones
// that allow two cameras at once. In a normal browser nothing here is used.
//
// Plugin calls (native/ios/.../DualCameraPlugin.swift, native/android/.../DualCameraPlugin.kt):
//   open()            -> { driver: bool, reason? }   starts both cameras, sends 'preview' events
//   startRecording()  -> {}                          previews pause while recording
//   stopRecording()   -> Android: { road, driver?, audio?, driverOffsetSec }   file paths
//                        iPhone: { parts: [{ road, driver?, audio?, start, duration }], capture }
//   close()           -> {}
//   deleteFiles({ paths })
// iPhone only: info(), recover({ folder }), keepAwake({ on }), shareText({ name, text }),
//   startLocation() / stopLocation() with 'location' events (navigation-grade GPS)

let plugin = null;
export const isNativeApp = () => !!window.Capacitor?.isNativePlatform?.();
export function dualCamera() {
  if (!isNativeApp()) return null;
  // The phone app puts its plugins on Capacitor.Plugins. registerPlugin() only
  // exists in Capacitor's own npm package, which this app doesn't load.
  plugin ||= window.Capacitor.Plugins?.DualCamera;
  if (!plugin) throw new Error('The camera recorder is missing from this version of the app.');
  return plugin;
}

// The setup screen shows the plugin's small preview pictures on canvases, which
// the face check can read just like a video.
function painter(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = new Image();
  let busy = false;
  img.onload = () => {
    if (canvas.width !== img.naturalWidth) { canvas.width = img.naturalWidth; canvas.height = img.naturalHeight; }
    ctx.drawImage(img, 0, 0); busy = false; out.frames++;
  };
  img.onerror = () => { busy = false; };
  const out = { canvas, frames: 0, draw: (src) => { if (busy) return; busy = true; img.src = src; } };
  return out;
}

export async function openNativeCameras() {
  const p = dualCamera();
  const info = await p.open();
  const road = painter(320, 180);
  const driver = info.driver ? painter(240, 180) : null;
  const sub = await p.addListener('preview', (e) => {
    if (e.road) road.draw(e.road);
    if (e.driver && driver) driver.draw(e.driver);
  });
  let closed = false;
  return {
    native: true,
    road,
    driver,
    reason: info.reason || null,
    async close() {
      if (closed) return; closed = true;
      sub.remove();
      try { await p.close(); } catch { /* already closed */ }
    },
  };
}

// What the phone app knows: { root, freeMB, testFlight, recording, ... }. null in
// a browser and on Android, which doesn't have this call.
export async function nativeInfo() {
  try { return await dualCamera().info(); } catch { return null; }
}
export async function keepScreenOn(on) {
  if (isNativeApp()) try { await dualCamera().keepAwake({ on }); } catch { /* the web wake lock is the fallback */ }
}

// iPhones move an app's folder when the app updates, so the folder in a saved
// path may be out of date. Keep only ".../drives/<drive>/<file>" from it.
let root = null;
export const setNativeRoot = (r) => { root = r || null; };
export const currentPath = (path, base = root) => {
  const m = base && /\/drives\/([^/]+\/[^/]+)$/.exec(path || '');
  return m ? `${base}/${m[1]}` : path;
};
// Saved drives keep file paths; the web view reads the files through these URLs.
export const fileUrl = (path) => (path ? window.Capacitor.convertFileSrc(currentPath(path)) : null);

export async function deleteNativeFiles(v) {
  const paths = [v?.road, v?.driver, v?.audio].filter(Boolean);
  if (paths.length) try { await dualCamera()?.deleteFiles({ paths }); } catch { /* best effort */ }
}
