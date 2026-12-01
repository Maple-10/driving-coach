// Bridge to the Dryv phone app (the web app wrapped in a native shell, see
// native/). In the phone app both cameras record at the same time through the
// DualCamera plugin, on every iPhone from the XS/XR on and on Android phones
// that allow two cameras at once. In a normal browser nothing here is used.
//
// Plugin calls (native/ios/.../DualCameraPlugin.swift, native/android/.../DualCameraPlugin.kt):
//   open()            -> { driver: bool, reason? }   starts both cameras, sends 'preview' events
//   startRecording()  -> {}                          previews pause while recording
//   stopRecording()   -> { road, driver?, audio?, driverOffsetSec }   file paths
//   close()           -> {}
//   deleteFiles({ paths })

let plugin = null;
export const isNativeApp = () => !!window.Capacitor?.isNativePlatform?.();
export function dualCamera() {
  if (!isNativeApp()) return null;
  return (plugin ||= window.Capacitor.registerPlugin('DualCamera'));
}

// The setup screen shows the cameras in <video> elements and checks the face
// with the same code as the browser, so the plugin's small preview pictures
// are painted onto canvases that act as live video streams.
function frameStream(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = new Image();
  let busy = false;
  img.onload = () => {
    if (canvas.width !== img.naturalWidth) { canvas.width = img.naturalWidth; canvas.height = img.naturalHeight; }
    ctx.drawImage(img, 0, 0); busy = false;
  };
  img.onerror = () => { busy = false; };
  const stream = canvas.captureStream(10);
  return { stream, draw: (src) => { if (busy) return; busy = true; img.src = src; } };
}

export async function openNativeCameras() {
  const p = dualCamera();
  const info = await p.open();
  const road = frameStream(320, 180);
  const driver = info.driver ? frameStream(240, 180) : null;
  const sub = await p.addListener('preview', (e) => {
    if (e.road) road.draw(e.road);
    if (e.driver && driver) driver.draw(e.driver);
  });
  let closed = false;
  return {
    native: true,
    road: road.stream,
    driver: driver ? driver.stream : null,
    reason: info.reason || null,
    async close() {
      if (closed) return; closed = true;
      sub.remove();
      for (const s of [road.stream, driver?.stream]) s?.getTracks().forEach((t) => t.stop());
      try { await p.close(); } catch { /* already closed */ }
    },
  };
}

// Saved drives keep file paths; the web view reads the files through these URLs.
export const fileUrl = (path) => (path ? window.Capacitor.convertFileSrc(path) : null);

export async function deleteNativeFiles(v) {
  const paths = [v?.road, v?.driver, v?.audio].filter(Boolean);
  if (paths.length) try { await dualCamera()?.deleteFiles({ paths }); } catch { /* best effort */ }
}
