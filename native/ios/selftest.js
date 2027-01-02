// The web half of the iPhone simulator check (see App/SelfTest.swift). CI copies
// this into the debug app; it is never part of a build people install.
import { watchDrive, openVideo, primeVideo } from './engine.js';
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
    const check = (path, times, { prime = false, keep = false } = {}) => within(120000, path.split('/').pop(), look(path, times, { prime, keep }));
    const look = async (path, times, { prime = false, keep = false } = {}) => {
      const v = document.createElement('video');
      const dur = await openVideo(v, fileUrl(path));
      const c = document.createElement('canvas'); c.width = 320; c.height = 180;
      const x = c.getContext('2d', { willReadFrequently: true });
      const step = new FrameStepper(v, undefined, { exact: true });
      let worst = 0;
      const log = [];
      const state = () => `ready${v.readyState} net${v.networkState} err${v.error?.code || 0} seeking${+v.seeking} buf${v.buffered.length ? v.buffered.end(v.buffered.length - 1).toFixed(1) : '-'}`;
      if (prime) await primeVideo(v);
      const t0 = performance.now();
      try {
      for (const t of times) {
        const s0 = performance.now();
        await step.to(t);
        if (performance.now() - s0 > 3000) log.push(`${t}s took ${Math.round(performance.now() - s0)} ms ${state()}`);
        x.drawImage(v, 0, 0, 320, 180);
        const px = x.getImageData(0, 20, 320, 1).data;
        let bar = 0; while (bar < 320 && px[bar * 4] > 130) bar++;
        const err = Math.abs((bar / 320) * 20 - (t % 20));
        const off = Math.min(err, 20 - err);
        if (off > 0.3) log.push(`${t}s was ${off.toFixed(2)} s off, currentTime ${v.currentTime.toFixed(2)}`);
        worst = Math.max(worst, off);
      }
      } catch (e) { return { worst: 99, error: e.message, state: state(), log }; } finally {
        if (!keep) { v.removeAttribute('src'); v.load(); }
      }
      return { dur: +dur.toFixed(2), worst: +worst.toFixed(3), msPerStep: Math.round((performance.now() - t0) / times.length), mode: step.mode, reopened: step.reopened, noNews: v.noFrameNews || 0, log };
    };
    const jumps = [1, 50, 35, 12.5, 7, 55, 30, 48.25];
    const steady = Array.from({ length: 60 }, (_, i) => 20 + i * 0.25);
    // each on its own, so one fault doesn't hide the rest
    const stage = async (name, job) => { at(name); try { out[name] = await job(); } catch (e) { out[name] = { worst: 99, error: e.message }; } };
    await stage('driverFirst', () => check(part.driver, jumps));
    await stage('road', () => check(part.road, jumps, { keep: true }));
    await stage('steady', () => check(part.road, steady, { keep: true }));
    await stage('driver', () => check(part.driver, jumps));          // with two other videos still open
    await stage('driverPrimed', () => check(part.driver, jumps, { prime: true }));
    await stage('driverSteady', () => check(part.driver, steady, { prime: true }));
    await stage('crash', () => check(crash.road, [1, crash.duration / 2, crash.duration - 2]));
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
    const r = await within(300000, 'watching the drive', watchDrive({ roadBlob: fileUrl(short.road), driverBlob: fileUrl(short.driver), onProgress: (p) => { out.progress = p; } }));
    out.watchMs = Math.round(performance.now() - t1);
    out.watched = { road: r.road.length, driver: r.driver.length, sec: r.durationSec };
    const near = (o) => o.worst < 0.3;
    out.ok = near(out.road) && near(out.steady) && near(out.driver) && near(out.driverFirst) && near(out.driverPrimed) && near(out.driverSteady) && near(out.crash) && r.road.length >= 100 && r.driver.length >= 200 && fixes > 0;
  } catch (e) { out.error = `${e.message} ${e.stack || ''}`; }
  return JSON.stringify(out);
}
