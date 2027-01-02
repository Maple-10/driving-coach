// The live background on the welcome and sign-in screens: a short, silent loop
// of a real person driving, tinted to Dryv's colours, behind the falling leaves.
// It never gets in the way: a still picture shows first and stays if the video
// can't play (no signal, Low Power Mode), if the phone asks for reduced motion,
// or if the person has turned on data saving.
const SRC = './media/welcome.mp4';

export function createLiveBg(el, { src = SRC } = {}) {
  let video = null, on = false;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const stillOnly = () => reduce.matches || !!navigator.connection?.saveData;
  const play = () => { if (on && video && !document.hidden) video.play().catch(() => {}); }; // refused: the still stays
  function load() {
    if (video || stillOnly()) return;
    video = document.createElement('video');
    // Phones only autoplay a silent, inline video.
    video.muted = true; video.defaultMuted = true; video.loop = true; video.playsInline = true;
    video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
    video.disablePictureInPicture = true; video.tabIndex = -1; video.preload = 'auto';
    // Fade in only once frames are really moving.
    video.addEventListener('playing', () => video?.classList.add('on'));
    video.src = src;
    (el.querySelector('.shot') || el).append(video);
  }
  function unload() {
    if (!video) return;
    video.pause(); video.removeAttribute('src'); video.load(); video.remove(); video = null;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) video?.pause(); else play(); });
  // Low Power Mode blocks autoplay until the first touch.
  addEventListener('pointerup', () => { if (video?.paused) play(); });
  reduce.addEventListener?.('change', () => { if (!on) return; if (stillOnly()) unload(); else { load(); play(); } });
  return {
    show() { if (on) return; on = true; el.hidden = false; load(); play(); },
    // Off the welcome and sign-in screens the video is dropped, so it costs no battery.
    hide() { if (!on) return; on = false; el.hidden = true; unload(); },
  };
}
