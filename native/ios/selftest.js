// The web half of the iPhone simulator check (see App/SelfTest.swift). CI copies
// this into the debug app; it is never part of a build people install.
import { watchDrive, openVideo } from './engine.js';
import { FrameStepper } from './frames.js';
import { signalFromVideoFile } from './capture/signal.js';
import { nativeInfo, setNativeRoot, fileUrl, dualCamera } from './native.js';

export async function run(part, short, crash) {
  const out = { ok: false, steps: [] };
  window.selftestNow = () => JSON.stringify(out);   // read by SelfTest.swift while this runs
  const at = (name) => { out.now = name; };
  const within = (ms, what, job) => Promise.race([job, new Promise((_, no) => setTimeout(() => no(new Error(`stuck on ${what}`)), ms))]);
  try {
    const info = await nativeInfo();
    setNativeRoot(info.root);
    out.steps.push(`info ${JSON.stringify(info)}`);
    // jump around the long video and read the time off the picture
    const check = (path, times) => within(60000, path.split('/').pop(), look(path, times));
    const look = async (path, times) => {
      const v = document.createElement('video');
      const dur = await openVideo(v, fileUrl(path));
      const c = document.createElement('canvas'); c.width = 320; c.height = 180;
      const x = c.getContext('2d', { willReadFrequently: true });
      const step = new FrameStepper(v);
      let worst = 0;
      const t0 = performance.now();
      for (const t of times) {
        await step.to(t);
        x.drawImage(v, 0, 0, 320, 180);
        const px = x.getImageData(0, 20, 320, 1).data;
        let bar = 0; while (bar < 320 && px[bar * 4] > 130) bar++;
        const err = Math.abs((bar / 320) * 20 - (t % 20));
        worst = Math.max(worst, Math.min(err, 20 - err));
      }
      return { dur: +dur.toFixed(2), worst: +worst.toFixed(3), msPerStep: Math.round((performance.now() - t0) / times.length), mode: step.mode };
    };
    const jumps = [1, 50, 35, 12.5, 7, 55, 30, 48.25];
    const steady = Array.from({ length: 60 }, (_, i) => 20 + i * 0.25);
    out.road = await check(part.road, jumps);
    out.steady = await check(part.road, steady);
    out.driver = await check(part.driver, jumps);
    out.crash = await check(crash.road, [1, crash.duration / 2, crash.duration - 2]);
    at('signal');
    const sig = await signalFromVideoFile(await (await fetch(fileUrl(part.audio))).blob());
    out.signal = sig.spans;
    // location before the slow part, so one cannot hide the other
    at('location');
    let fixes = 0;
    const sub = await dualCamera().addListener('location', () => { fixes++; });
    await dualCamera().startLocation();
    await new Promise((s) => setTimeout(s, 6000));
    await dualCamera().stopLocation(); sub.remove();
    out.locationFixes = fixes;
    at('watch');
    const t1 = performance.now();
    const r = await within(200000, 'watching the drive', watchDrive({ roadBlob: fileUrl(short.road), driverBlob: fileUrl(short.driver), onProgress: (p) => { out.progress = p; } }));
    out.watchMs = Math.round(performance.now() - t1);
    out.watched = { road: r.road.length, driver: r.driver.length, sec: r.durationSec };
    const near = (o) => o.worst < 0.3;
    out.ok = near(out.road) && near(out.steady) && near(out.driver) && near(out.crash) && r.road.length > 100 && r.driver.length > 200 && fixes > 0;
  } catch (e) { out.error = `${e.message} ${e.stack || ''}`; }
  return JSON.stringify(out);
}
