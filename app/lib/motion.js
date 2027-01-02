// The app's feel: smooth screen transitions, 3D tilt that follows your
// finger or the phone's angle, and a tiny tap of haptic feedback on presses.
// Everything here switches off when the phone asks for reduced motion.

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Which way the next screen change goes, so transitions slide the right way.
let direction = 'forward';
export const setDirection = (d) => { direction = d; };

// The newest screen change always wins: a slower, older one must not draw over it.
let latest = 0;
export const dropPending = () => { latest++; };

// Swap screens inside a View Transition where the browser supports it. If the
// browser hasn't got round to the swap after 0.7 s, swap without the animation,
// so a screen can never get stuck.
export function transition(swap) {
  const id = ++latest;
  if (!document.startViewTransition || reducedMotion() || document.visibilityState !== 'visible') { swap(); return false; }
  document.documentElement.dataset.nav = direction;
  let ran = false;
  const once = () => { if (ran) return; ran = true; if (id === latest) swap(); };
  const vt = document.startViewTransition(once);
  setTimeout(once, 700);
  vt.ready?.catch(() => {}); // skipped by a newer change: fine
  vt.finished.catch(() => {}).finally(() => { delete document.documentElement.dataset.nav; });
  direction = 'forward';
  return true;
}

// A short haptic tap on Android (iPhones ignore this; their browsers have no vibration).
export function haptic(ms = 8) {
  try { navigator.vibrate?.(ms); } catch { /* ignore */ }
}

// 3D tilt for elements marked data-tilt="<max degrees>". Follows the pointer,
// and on phones also the device's angle (on phones that allow it without asking).
export function wireTilt(root) {
  if (reducedMotion()) return () => {};
  const els = [...root.querySelectorAll('[data-tilt]')];
  const offs = [];
  for (const el of els) {
    const max = Number(el.dataset.tilt) || 8;
    const set = (x, y) => { el.style.setProperty('--ry', `${(x * max).toFixed(2)}deg`); el.style.setProperty('--rx', `${(-y * max).toFixed(2)}deg`); };
    const move = (e) => {
      const r = el.getBoundingClientRect();
      set(((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2);
      el.classList.add('tilting');
    };
    const reset = () => { el.classList.remove('tilting'); set(0, 0); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', reset);
    el.addEventListener('pointercancel', reset);
    offs.push(() => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', reset); el.removeEventListener('pointercancel', reset); });
  }
  // Hero objects also lean with the phone itself.
  const heroes = els.filter((el) => el.hasAttribute('data-tilt-device'));
  if (heroes.length && 'DeviceOrientationEvent' in window) {
    let base = null;
    const orient = (e) => {
      if (e.beta == null) return;
      base ??= { b: e.beta, g: e.gamma };
      const x = Math.max(-1, Math.min(1, (e.gamma - base.g) / 25));
      const y = Math.max(-1, Math.min(1, (e.beta - base.b) / 25));
      for (const el of heroes) {
        if (el.classList.contains('tilting')) continue;
        const max = Number(el.dataset.tilt) || 8;
        el.style.setProperty('--ry', `${(x * max).toFixed(2)}deg`);
        el.style.setProperty('--rx', `${(-y * max).toFixed(2)}deg`);
      }
    };
    addEventListener('deviceorientation', orient);
    offs.push(() => removeEventListener('deviceorientation', orient));
  }
  return () => offs.forEach((f) => f());
}

// Haptics on every press, app-wide (one listener).
export function wirePresses() {
  document.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('button:not(:disabled), a.card, .btn');
    if (t) haptic();
  }, { passive: true });
}

// An extruded 3D block: a stack of thin layers behind a face, so it has real depth.
export function slab(face, { cls = '', layers = 12 } = {}) {
  const sides = Array.from({ length: layers }, (_, i) => `<i style="--z:${i + 1}"></i>`).join('');
  return `<div class="slab ${cls}"><div class="slab-sides" aria-hidden="true">${sides}</div><div class="slab-face">${face}</div></div>`;
}
