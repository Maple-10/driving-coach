// Moves a video to the next moment we want to look at, as fast as the video allows.
//
// Why: phone browsers record video with very few "key frames" (sometimes only
// one at the start). Jumping (seeking) to a moment then means decoding
// everything since the last key frame, so each jump gets slower the further
// into the drive it is. Checking a 1-minute test video that way took 3.5
// minutes on a computer. Playing forward fast and stopping on the right frame
// took 16 seconds.
//
// Playing forward stops on a frame up to about 0.13 s after the moment asked
// for (median 0.07 s in the test above), well inside the 0.125 s between the
// driver frames we look at and far inside the 5 s shoulder-check window.
//
// So: start by jumping; if jumps turn out slow, switch to playing forward at
// 4x speed and pausing on the first frame at or after each moment. Anything
// odd (a frame that never arrives, play() refused) falls back to jumping.

export const FRAMES = {
  rate: 4,           // faster than 4x and the pause lands too late (checked: 8x was off by seconds)
  slowSeekMs: 40,    // a median jump slower than this means "few key frames"
  probe: 6,          // jumps to time before deciding
  maxAheadSec: 3,    // further than this ahead: jump instead
  frameWaitMs: 4000, // give up waiting for a frame after this long
  lateSec: 0.2,      // paused further past the moment than this: jump back to it
  drawWaitMs: 250,   // after a jump, wait this long for the new picture to be drawable
  firstWaitMs: 3000, // the first jump in a video: iPhones sometimes never finish it, so reopen sooner
  seekWaitMs: 8000,  // a jump that takes longer than this is stuck
  maxStuck: 3,       // still stuck after opening it again this many times: stop with an error instead of hanging
};

// Resolves true when the video is there, false if it never arrived.
//
// On iPhone "seeked" can fire while the video still draws the picture from
// before the jump (the simulator check read a picture 40 s old). So where the
// browser can tell us which picture is up, wait for the right one too.
export function seek(video, t, waitMs = FRAMES.seekWaitMs, o = FRAMES) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return resolve(true);
    const canTell = typeof video.requestVideoFrameCallback === 'function' && (video.frameNews || !(video.noFrameNews >= 5));
    let arrived = false, drawn = !canTell, over = false, drawTimer = null, ask = null;
    const end = (ok) => {
      if (over) return;
      over = true;
      clearTimeout(timer); clearTimeout(drawTimer); video.removeEventListener('seeked', done);
      if (ask != null) video.cancelVideoFrameCallback?.(ask);
      resolve(ok);
    };
    const onFrame = (_now, meta) => {
      if (over) return;
      // news about an older picture can still be on its way: only the right one counts
      if (Math.abs(meta.mediaTime - t) < 0.1) { drawn = true; video.noFrameNews = 0; if (o.sure) video.frameNews = true; }
      if (arrived && drawn) end(true);
      else if (!drawn) ask = video.requestVideoFrameCallback(onFrame);
    };
    const done = () => {
      arrived = true;
      if (drawn) return end(true);
      // no news of a picture: it may be the same one as before, or this browser doesn't say
      drawTimer = setTimeout(() => { video.noFrameNews = (video.noFrameNews || 0) + 1; end(true); }, o.drawWaitMs);
    };
    const timer = setTimeout(() => end(false), waitMs);
    video.addEventListener('seeked', done);
    if (canTell) ask = video.requestVideoFrameCallback(onFrame);
    video.currentTime = t;
  });
}

// Open the same video again. iOS can drop a video's player (memory, a phone
// call, the app in the background), and then no jump ever finishes until this.
export async function reopen(video, waitMs = FRAMES.seekWaitMs) {
  const until = performance.now() + waitMs;
  video.pause();
  video.load();
  while (performance.now() < until) {
    if (video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

// Jump, and if the video is stuck, open it again and jump once more.
export async function seekSure(video, t, o = FRAMES) {
  if (await seek(video, t, o.firstWaitMs, o)) return true;
  return await reopen(video, o.seekWaitMs) && await seek(video, t, o.seekWaitMs, o);
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// Pure decision, tested in Node: should we switch to playing forward?
export function shouldPlay(seekTimesMs, o = FRAMES) {
  return seekTimesMs.length >= o.probe && median(seekTimesMs.slice(-o.probe)) > o.slowSeekMs;
}

export class FrameStepper {
  // exact: only ever jump. For drives recorded by the phone app, which have a key
  // frame every second: jumps are quick there and always land on the right picture,
  // while playing forward can pause late on a busy or hot phone.
  constructor(video, o = FRAMES, { exact = false } = {}) {
    // recorded at 24 pictures a second, so every moment has a new picture: wait longer for it
    this.v = video; this.o = exact ? { ...o, sure: true, drawWaitMs: o.drawWaitMs * 4 } : o;
    this.mode = 'seek'; this.seekMs = []; this.reopened = 0; this.moved = false;
    this.canPlay = !exact && typeof video.requestVideoFrameCallback === 'function';
  }

  async to(t) {
    const v = this.v, ahead = t - v.currentTime;
    if (this.mode === 'play' && ahead > -0.001 && ahead <= this.o.maxAheadSec && t < (v.duration || Infinity) - 0.05) {
      if (ahead < 0.01) return; // already there
      if (await this.playTo(t)) {
        const off = v.currentTime - t;   // a busy phone can pause well past the moment, or slip back before it
        if (off > this.o.lateSec || off < -0.06) await seek(v, t, this.o.seekWaitMs, this.o);
        return;
      }
      this.mode = 'seek'; this.canPlay = false; // playing didn't work here: jump from now on
    }
    const t0 = performance.now();
    const wait = this.o.seekWaitMs;
    let there = await seek(v, t, this.moved ? wait : this.o.firstWaitMs, this.o);
    // never carry on with the wrong picture: open the video again until it is there
    for (let i = 0; !there && i < this.o.maxStuck; i++) {
      this.reopened++;
      there = await reopen(v, wait) && await seek(v, t, wait, this.o);
    }
    if (!there) throw new Error('The video stopped loading');
    this.moved = true;
    if (this.mode === 'seek' && this.canPlay) {
      this.seekMs.push(performance.now() - t0);
      if (shouldPlay(this.seekMs, this.o)) this.mode = 'play';
    }
  }

  // Play at 4x and pause on the first frame at or after t. false if it didn't work.
  playTo(t) {
    const v = this.v;
    return new Promise((resolve) => {
      let finished = false;
      const end = (ok) => {
        if (finished) return;
        finished = true; clearTimeout(timer); v.pause();
        resolve(ok);
      };
      const timer = setTimeout(() => end(false), this.o.frameWaitMs);
      const onFrame = (_now, meta) => {
        if (finished) return;
        if (meta.mediaTime + 0.001 >= t) end(true);
        else v.requestVideoFrameCallback(onFrame);
      };
      v.playbackRate = this.o.rate;
      v.requestVideoFrameCallback(onFrame);
      const p = v.play();
      if (p?.catch) p.catch(() => end(false));
    });
  }
}
