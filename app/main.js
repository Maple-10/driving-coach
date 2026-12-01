// Dryv app: screens and navigation. Plain JavaScript, no build step.
import { local, newId, askPersistentStorage } from './lib/store.js';
import * as cloud from './lib/cloud.js';
import { saveDrive, listDrives, getDrive, deleteDrive, syncPending } from './lib/drives.js';
import { buildReport, readiness, readinessLine } from './lib/coach.js';
import { transition, setDirection, wireTilt, wirePresses, slab } from './lib/motion.js';
import { brandHTML, dialSVG } from './lib/brand.js';
import { startLeaves } from './lib/leaves.js';
import { MOCK, mockVerdict, skillStreaks, BADGES, earnedBadges, newBadgesFor, troubleSpots, drivesNearCentre, daysUntil, mapsLink } from './lib/practice.js';

const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- icons ----------------------------------------------------------------------
const I = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 12h12"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M6 10l6-6 6 6M4 20h16"/></svg>',
};

// --- helpers --------------------------------------------------------------------
const fmtClock = (t) => {
  t = Math.max(0, Math.floor(t));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const dayName = (ms) => {
  const d = new Date(ms), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};
const partOfDay = () => {
  const h = new Date().getHours();
  const day = new Date().toLocaleDateString(undefined, { weekday: 'long' });
  return `${day} ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}`;
};
const driveMeta = (d) => [dayName(d.createdAt), d.durationSec ? `${Math.max(1, Math.round(d.durationSec / 60))} min` : null, d.report?.km ? `${d.report.km} km` : null].filter(Boolean).join(' · ');

function scoreNote(score, prev) {
  if (score == null) return 'Nothing to score this time.';
  const base = score >= 90 ? 'Great drive.' : score >= 75 ? 'Good drive.' : score >= 60 ? 'Getting there.' : 'A few things to work on.';
  if (prev == null) return base;
  const diff = score - prev;
  if (diff > 0) return `${base}<br>Up ${diff} from last time.`;
  if (diff < 0) return `${base}<br>Down ${-diff} from last time.`;
  return `${base}<br>Same as last time.`;
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

let leaves = null; // the falling-leaves background
const go = (hash) => { location.hash = hash; };
// Builds the next screen off to the side, then swaps it in with a smooth
// transition. Returns the new screen so callers can wire it up right away.
function render(html, { dark = false } = {}) {
  const next = document.createElement('div');
  next.className = 'screen';
  next.innerHTML = html;
  const swap = () => {
    document.body.classList.toggle('dark', dark);
    $app.className = dark ? 'dark-screen' : '';
    $app.replaceChildren(next);
    leaves?.[dark ? 'pause' : 'resume']();
    window.scrollTo(0, 0);
  };
  if (!$app.firstChild || !transition(swap)) { next.classList.add('enter'); swap(); }
  onLeave(wireTilt(next));
  return next;
}
const topBar = (back, title = '', right = '') => `
  <div class="top">
    ${back ? `<button class="icon-btn" data-back="${esc(back)}" aria-label="Back">${I.back}</button>` : '<span></span>'}
    <span class="top-title">${title}</span>
    ${right || '<span style="width:44px"></span>'}
  </div>`;
function wireCommon(root) {
  root.querySelectorAll('[data-back]').forEach((b) => b.onclick = () => { setDirection('back'); history.length > 1 && b.dataset.back === 'history' ? history.back() : go(b.dataset.back); });
  root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => go(b.dataset.go));
}

// Things a screen started (cameras, timers) that must stop when leaving it.
let cleanup = [];
function onLeave(fn) { cleanup.push(fn); }
function leave() { cleanup.forEach((fn) => { try { fn(); } catch (e) { console.warn(e); } }); cleanup = []; }

// --- theme ----------------------------------------------------------------------
async function applyTheme() {
  const t = (await local.get('theme')) || 'dark'; // Midnight is the brand default
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  return t;
}

// --- screens --------------------------------------------------------------------
const screens = {};

screens.welcome = async () => {
  const root = render(`
    ${brandHTML()}
    <div class="stack" style="gap:10px;margin-top:8px">
      <h1>Pass your G2 with fewer surprises.</h1>
      <p class="muted">Your phone watches the road and you, then shows the few things that matter most for the Ontario road test.</p>
    </div>
    <div class="card steps">
      <div class="step"><span class="ic">${I.phone}</span><div><h3>Mount your phone</h3><p class="muted small">On the dash or windshield, facing forward, before you start the car. Never hold it while driving.</p></div></div>
      <div class="step"><span class="ic">${I.eye}</span><div><h3>Both cameras record</h3><p class="muted small">The back camera films the road, the front camera films you to see your shoulder checks. GPS measures your speed.</p></div></div>
      <div class="step"><span class="ic">${I.lock}</span><div><h3>Videos stay on your phone</h3><p class="muted small">Only your scores and progress are saved to your account. You can delete any drive.</p></div></div>
    </div>
    <label class="consent card">
      <input type="checkbox" id="agree">
      <span>I agree to record video of myself and the road while I drive. I'll tell anyone riding with me that the phone is recording, and I'll follow the law and keep my hands off the phone.</span>
    </label>
    <div class="spacer"></div>
    <button class="primary full" id="go" disabled>Continue</button>
  `);
  const agree = root.querySelector('#agree'), btn = root.querySelector('#go');
  agree.onchange = () => { btn.disabled = !agree.checked; };
  btn.onclick = async () => {
    await local.set('consent', { at: Date.now(), version: 1 });
    askPersistentStorage();
    go(cloud.cloudEnabled && !cloud.user() ? '#/signin' : '#/');
  };
};

screens.signin = async () => {
  let mode = 'in';
  const draw = (err = '') => {
    const root = render(`
      ${brandHTML()}
      <div class="stack" style="gap:8px">
        <h1>${mode === 'in' ? 'Sign in' : 'Create your account'}</h1>
        <p class="muted">Your account keeps your scores and G2 progress safe if you change phones.</p>
      </div>
      <button class="secondary full" id="google">
        <svg viewBox="0 0 24 24"><path fill="#4285F4" d="M22.5 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>
        Continue with Google
      </button>
      <div class="divider">or with email</div>
      <form class="stack" id="form">
        <label class="field">Email<input type="email" id="email" autocomplete="email" required></label>
        <label class="field">Password<input type="password" id="pw" autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}" minlength="6" required></label>
        ${err ? `<p class="error" role="alert">${esc(err)}</p>` : ''}
        <button class="primary full" type="submit">${mode === 'in' ? 'Sign in' : 'Create account'}</button>
      </form>
      <div class="stack" style="gap:0;align-items:center">
        <button class="ghost" id="switch">${mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
        ${mode === 'in' ? '<button class="ghost" id="forgot">Forgot password</button>' : ''}
      </div>
    `);
    root.querySelector('#google').onclick = async () => {
      try { await cloud.signInGoogle(); } catch (e) { draw(cloud.friendlyAuthError(e)); }
    };
    root.querySelector('#switch').onclick = () => { mode = mode === 'in' ? 'up' : 'in'; draw(); };
    root.querySelector('#forgot')?.addEventListener('click', async () => {
      const email = root.querySelector('#email').value.trim();
      if (!email) return draw('Type your email above first, then tap Forgot password.');
      try { await cloud.resetPassword(email); toast('Check your email for a reset link.'); } catch (e) { draw(cloud.friendlyAuthError(e)); }
    });
    root.querySelector('#form').onsubmit = async (e) => {
      e.preventDefault();
      const email = root.querySelector('#email').value.trim(), pw = root.querySelector('#pw').value;
      try { mode === 'in' ? await cloud.signInEmail(email, pw) : await cloud.signUpEmail(email, pw); }
      catch (err) { draw(cloud.friendlyAuthError(err)); }
    };
  };
  draw();
};

function ringSvg(pct) {
  const r = 46, c = 2 * Math.PI * r, off = c * (1 - (pct ?? 0) / 100);
  return `<div class="ring"><svg viewBox="0 0 104 104"><circle class="track" cx="52" cy="52" r="${r}"/><circle class="fill" cx="52" cy="52" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${c}" data-off="${off}"/></svg><div class="pct">${pct == null ? '–' : `${pct}%`}</div></div>`;
}
const animateRings = (root) => requestAnimationFrame(() => requestAnimationFrame(() => root.querySelectorAll('.ring .fill').forEach((c) => { c.style.strokeDashoffset = c.dataset.off; })));

screens.home = async () => {
  const drives = await listDrives();
  const done = drives.filter((d) => d.status === 'done');
  const waiting = drives.find((d) => d.status === 'analysing' && !d.remoteOnly);
  const r = readiness(done);
  const last = done[0];
  const test = (await local.get('test')) || {};
  const root = render(`
    <div class="top">${brandHTML()}<button class="icon-btn right" data-go="#/settings" aria-label="Settings">${I.gear}</button></div>
    <div class="stack" style="gap:4px">
      <p class="eyebrow">${esc(partOfDay())}</p>
      <h1>${done.length ? 'Ready when you are.' : 'Let\'s do your first drive.'}</h1>
    </div>
    <a class="hero" href="#/readiness" aria-label="G2 readiness ${r.percent ?? 0} percent">
      <div class="dial-hero">
        ${dialSVG({ pct: (r.percent ?? 0) / 100, size: 190, cls: `start${r.percent >= 100 ? ' ready' : ''}`, label: 'Readiness dial' })}
        <div><div class="lbl">G2 readiness</div><div class="pct">${r.percent == null ? '–' : `${r.percent}<small>%</small>`}</div></div>
      </div>
      <div class="hero-text">
        <p class="muted">${esc(readinessLine(r))}</p>
        <span class="hero-link">See what counts ${I.chev}</span>
      </div>
    </a>
    ${waiting ? `
      <a class="card link" data-tilt="5" href="#/analyse/${esc(waiting.id)}">
        <div class="grow"><h3>${esc(driveMeta(waiting))}</h3><p class="muted small">Not checked yet. Tap to finish checking.</p></div>
        <span class="badge-wait">Waiting</span>${I.chev}
      </a>` : ''}
    ${progressCard(done, test)}
    ${last ? `
      <div class="stack" style="gap:10px">
        <div class="row" style="justify-content:space-between"><p class="eyebrow">Last drive</p>${done.length > 1 ? '<a class="ghost small" href="#/drives">All drives</a>' : ''}</div>
        <a class="card link" data-tilt="5" href="#/drive/${esc(last.id)}">
          <div class="grow"><h3>${esc(driveMeta(last))}</h3><p class="muted small">${last.report.fixes.length ? `${last.report.fixes.length} thing${last.report.fixes.length > 1 ? 's' : ''} to work on` : 'Nothing to fix'}</p></div>
          ${scoreChip(last, true)}${I.chev}
        </a>
      </div>` : ''}
    <div class="spacer"></div>
    <div class="stack" style="gap:6px">
      <button class="primary full" data-go="#/setup">${I.play} Start a drive</button>
      <button class="ghost" data-go="#/upload">${I.upload} Upload videos instead</button>
      <p class="muted small center">Mount your phone first. The coach stays quiet until you park.</p>
    </div>
  `);
  // Swing the needle up to the reader's readiness once the screen is in.
  requestAnimationFrame(() => requestAnimationFrame(() => root.querySelector('.dial.start')?.classList.remove('start')));
  wireCommon(root);
  animateRings(root);
};

screens.setup = async (mode = 'practice') => {
  const mock = mode === 'mock';
  const { openCameras, closeCameras } = await import('./lib/recorder.js');
  const root = render(`
    ${topBar('#/', 'Before you drive')}
    <div class="seg" role="group" aria-label="Kind of drive">
      <button data-mode="practice" aria-pressed="${!mock}">Practice drive</button>
      <button data-mode="mock" aria-pressed="${mock}">Mock G2 test</button>
    </div>
    ${mock ? `<p class="note">Drive about ${MOCK.minutes} minutes, like the real test: turns, stop signs and lane changes. Ask your supervising driver to give directions like an examiner. You'll get a pass or fail card when you park.</p>` : ''}
    <h2>Check your view</h2>
    <div class="previews">
      <div class="preview road"><video id="road" autoplay muted playsinline></video><span class="label">Road</span></div>
      <div class="preview driver" id="driverBox"><video id="driver" autoplay muted playsinline></video><span class="label">You</span></div>
    </div>
    <div class="stack" id="checks">
      <div class="status-line no" id="c-road">${I.dash}<span>Opening the road camera…</span></div>
      <div class="status-line no" id="c-driver">${I.dash}<span>Opening the driver camera…</span></div>
      <div class="status-line no" id="c-gps">${I.dash}<span>Finding GPS…</span></div>
    </div>
    <p class="note" id="oneCam" hidden>Your phone can only use one camera at a time here, so this drive will check stop signs but not shoulder checks. For shoulder checks too, record with a dual-camera app and use <a href="#/upload">Upload videos</a>.</p>
    <p class="error" id="err" hidden></p>
    <div class="spacer"></div>
    <button class="primary full" id="start" disabled>${I.play} Start recording</button>
    <p class="muted small center">Put the car in park before you tap. Nothing will pop up while you drive.</p>
  `, { dark: true });
  wireCommon(root);
  root.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { if (b.dataset.mode !== mode) location.replace(`#/setup/${b.dataset.mode}`); });
  const set = (id, ok, text) => { const el = root.querySelector(id); el.className = `status-line ${ok ? 'ok' : 'no'}`; el.innerHTML = `${ok ? I.check : I.dash}<span>${esc(text)}</span>`; };
  let cams = null, gpsWatch = null, alive = true, faceTimer = null;
  onLeave(() => { alive = false; if (!window.__handoffCams) closeCameras(cams); if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch); clearInterval(faceTimer); });

  if (navigator.geolocation) {
    gpsWatch = navigator.geolocation.watchPosition(() => set('#c-gps', true, 'GPS is on'), () => set('#c-gps', false, 'GPS is off. Stops will be judged from video only.'), { enableHighAccuracy: true });
  } else set('#c-gps', false, 'No GPS on this device');

  try {
    cams = await openCameras();
    if (!alive) return closeCameras(cams);
    root.querySelector('#road').srcObject = cams.road;
    set('#c-road', true, 'Road camera is on');
    if (cams.driver) {
      const v = root.querySelector('#driver');
      v.srcObject = cams.driver;
      set('#c-driver', false, 'Looking for your face…');
      const { faceVisible } = await import('./lib/engine.js');
      const look = async () => {
        if (!alive || v.readyState < 2) return;
        try { set('#c-driver', ...(await faceVisible(v) ? [true, 'Driver camera can see you'] : [false, 'Driver camera can\'t see your face yet. Adjust the phone.'])); } catch { set('#c-driver', true, 'Driver camera is on'); }
      };
      faceTimer = setInterval(look, 1500); look();
    } else {
      root.querySelector('#driverBox').hidden = true;
      root.querySelector('#oneCam').hidden = false;
      set('#c-driver', false, 'Driver camera not available on this phone');
    }
    root.querySelector('#start').disabled = false;
  } catch (e) {
    const err = root.querySelector('#err');
    err.hidden = false;
    err.textContent = e.name === 'NotAllowedError' ? 'Camera access was blocked. Allow the camera for this site in your browser settings, then try again.' : (e.message || 'Could not open the camera.');
    set('#c-road', false, 'Road camera is off');
  }
  root.querySelector('#start').onclick = () => { window.__handoffCams = cams; go(`#/recording/${mock ? 'mock' : 'practice'}`); };
};

screens.recording = async (mode = 'practice') => {
  const mock = mode === 'mock';
  const cams = window.__handoffCams; window.__handoffCams = null;
  if (!cams) return go(`#/setup/${mock ? 'mock' : 'practice'}`);
  const { DriveRecorder } = await import('./lib/recorder.js');
  const id = newId();
  const recorder = new DriveRecorder(id, cams);
  const root = render(`
    <div class="rec" style="margin-top:12px">${mock ? 'Mock G2 test' : 'Recording'}</div>
    <div class="timer" id="timer">0:00</div>
    ${mock ? `<p class="muted" id="mockLeft">About ${MOCK.minutes} minutes. Park safely, then end the test.</p>` : ''}
    <div class="stack">
      <div class="status-line ok">${I.check}<span>Road camera is on</span></div>
      <div class="status-line ${cams.driver ? 'ok' : 'no'}">${cams.driver ? I.check : I.dash}<span>${cams.driver ? 'Driver camera is on' : 'Driver camera off (stop signs only)'}</span></div>
      <div class="status-line no" id="gps">${I.dash}<span>Finding GPS…</span></div>
    </div>
    <div class="spacer"></div>
    <p class="muted" style="font-size:18px">Eyes on the road. Nothing will pop up while you drive. Your feedback will be ready when you park.</p>
    <button class="primary full hold" id="end"><span class="fillbar"></span><span>Hold to end drive</span></button>
  `, { dark: true });
  await recorder.start();
  const timer = root.querySelector('#timer'), gpsEl = root.querySelector('#gps');
  const tick = setInterval(() => {
    timer.textContent = fmtClock(recorder.elapsed());
    const on = recorder.gpsStatus === 'on';
    gpsEl.className = `status-line ${on ? 'ok' : 'no'}`;
    gpsEl.innerHTML = `${on ? I.check : I.dash}<span>${on ? 'GPS is on' : recorder.gpsStatus === 'waiting' ? 'Finding GPS…' : 'GPS is off'}</span>`;
  }, 500);
  let stopped = false;
  const finish = async () => {
    if (stopped) return; stopped = true;
    clearInterval(tick);
    root.querySelector('#end span:last-child').textContent = 'Saving…';
    const { videos, gps, durationSec } = await recorder.stop();
    const drive = { id, createdAt: Date.now() - durationSec * 1000, durationSec, source: 'recorded', mode: mock ? 'mock' : 'practice', status: 'analysing', gps, offset: 0, hasDriverVideo: !!videos.driver };
    await local.putVideos(id, videos);
    await saveDrive(drive);
    await local.clearChunks(id);
    go(`#/analyse/${id}`);
  };
  onLeave(() => { if (!stopped) finish(); });
  // Press and hold for one second, so a bump can't end the drive.
  const btn = root.querySelector('#end'), fill = btn.querySelector('.fillbar');
  let holdT = null;
  const startHold = (e) => { e.preventDefault(); fill.style.transition = 'transform 1s linear'; fill.style.transform = 'scaleX(1)'; holdT = setTimeout(finish, 1000); };
  const endHold = () => { clearTimeout(holdT); if (!stopped) { fill.style.transition = 'transform .2s'; fill.style.transform = 'scaleX(0)'; } };
  btn.addEventListener('pointerdown', startHold);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, endHold));
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') finish(); });
};

screens.upload = async () => {
  const root = render(`
    ${topBar('#/', 'Upload a drive')}
    <div class="stack" style="gap:8px">
      <h2>Use videos you already recorded</h2>
      <p class="muted">Pick the road video and the video of you from the same drive. A dual-camera app (on iPhone, for example DoubleTake) records both at once.</p>
    </div>
    <div class="card stack" style="gap:16px">
      <label class="field">Road video <span>Back camera, looking out the windshield</span><input id="road" type="file" accept="video/*"></label>
      <label class="field">Video of you <span>Front camera. Optional, but needed for shoulder checks.</span><input id="driver" type="file" accept="video/*"></label>
      <details><summary class="muted small">Videos didn't start at the same moment?</summary>
        <label class="field" style="margin-top:10px">The video of you started this many seconds after the road video<input id="offset" type="number" step="0.1" value="0" inputmode="decimal"></label>
      </details>
    </div>
    <p class="error" id="err" hidden></p>
    <div class="spacer"></div>
    <button class="primary full" id="go">Check this drive</button>
  `);
  wireCommon(root);
  root.querySelector('#go').onclick = async () => {
    const road = root.querySelector('#road').files[0], driver = root.querySelector('#driver').files[0];
    const err = root.querySelector('#err');
    if (!road) { err.hidden = false; err.textContent = 'Pick the road video first.'; return; }
    const id = newId();
    const createdAt = road.lastModified || Date.now();
    await local.putVideos(id, { road, driver: driver || null });
    await saveDrive({ id, createdAt, durationSec: null, source: 'upload', status: 'analysing', gps: null, offset: parseFloat(root.querySelector('#offset').value) || 0, hasDriverVideo: !!driver });
    go(`#/analyse/${id}`);
  };
};

screens.analyse = async (id) => {
  const drive = await local.getDrive(id);
  if (!drive) return go('#/');
  if (drive.status === 'done') return go(`#/drive/${id}`);
  const root = render(`
    ${topBar('#/', '')}
    <div class="progress-big" style="margin-top:20px">
      <h1>Checking your drive</h1>
      <p class="muted" id="msg">Loading the coach (about 9 MB the first time)…</p>
      <div class="bar"><div id="bar" style="width:0"></div></div>
      <p class="muted small">This takes about as long as the drive. Keep this screen open and the phone plugged in if you can. Everything happens on your phone.</p>
    </div>
    <p class="error" id="err" hidden></p>
  `);
  wireCommon(root);
  let wake = null;
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* fine */ }
  let alive = true;
  onLeave(() => { alive = false; wake?.release?.().catch(() => {}); });
  try {
    const videos = await local.getVideos(id);
    if (!videos?.road) throw new Error('The video for this drive is missing from this phone.');
    const { watchDrive } = await import('./lib/engine.js');
    const samples = await watchDrive({
      roadBlob: videos.road, driverBlob: videos.driver || null, offset: drive.offset || 0,
      onProgress: (f, done, total) => {
        if (!alive) return;
        root.querySelector('#bar').style.width = `${Math.round(f * 100)}%`;
        root.querySelector('#msg').textContent = `${fmtClock(done)} of ${fmtClock(total)} watched`;
      },
    });
    drive.samples = { road: samples.road, driver: samples.driver, manual: [] };
    drive.durationSec = drive.durationSec || samples.durationSec;
    drive.report = buildReport({ ...drive.samples, gps: drive.gps }, { durationSec: drive.durationSec });
    drive.status = 'done';
    await saveDrive(drive);
    if (alive) go(`#/drive/${id}`);
  } catch (e) {
    console.error(e);
    if (!alive) return;
    const err = root.querySelector('#err');
    err.hidden = false; err.textContent = `Something went wrong: ${e.message}`;
  }
};

screens.drive = async (id) => {
  const drive = await getDrive(id);
  if (!drive) return go('#/');
  if (drive.status !== 'done') return go(`#/analyse/${id}`);
  const rep = drive.report;
  const all = (await listDrives()).filter((d) => d.status === 'done');
  const prev = all.filter((d) => d.createdAt < drive.createdAt)[0];
  const fixes = rep.fixes;
  const canWatch = !drive.remoteOnly;
  const bad = rep.events.filter((e) => !e.ok).length;
  const mock = drive.mode === 'mock' ? mockVerdict(rep, drive.durationSec) : null;
  const fresh = newBadgesFor(drive, all);
  const root = render(`
    ${topBar('#/', '')}
    <p class="eyebrow" style="margin-top:-8px">${mock ? 'Mock G2 test · ' : ''}${esc(driveMeta(drive))}</p>
    ${mock ? mockCard(mock, drive, canWatch) : `
    <div class="score-row">
      <div class="score-stage" data-tilt="14" style="view-transition-name:score-${esc(drive.id)}">${slab(`<span class="score-num${rep.score >= 100 ? ' wide' : ''}">${rep.score ?? '–'}</span>`, { cls: `score-block ${rep.score == null ? 'none' : ''}`, layers: 10 })}</div>
      <p class="score-note">${scoreNote(rep.score, prev?.report?.score ?? null)}</p>
    </div>`}
    ${fresh.map((b) => `<a class="card link new-badge" href="#/progress">${badgeIcon(b.id, true)}<div class="grow"><p class="eyebrow">New badge</p><h3>${esc(b.title)}</h3></div>${I.chev}</a>`).join('')}
    ${rep.score == null && !mock ? `<p class="muted">No turns${rep.hasDriver ? ', lane changes' : ''} or stop signs were found on this drive. Try a route with a few stop signs and turns.</p>` : ''}
    ${!rep.hasDriver ? '<p class="note">This drive had no video of you, so shoulder checks weren\'t checked.</p>' : ''}
    ${fixes.length ? `
      <h2>${['', 'One thing', 'Two things', 'Three things'][fixes.length]} to work on</h2>
      <div class="list">${fixes.map((f, i) => `
        <div class="card fix">
          <span class="num">${i + 1}</span>
          <div class="body">
            <h3>${esc(f.title)}</h3>
            <p class="muted">${esc(f.summary)} ${esc(f.why)}</p>
            ${canWatch ? `<button class="secondary watch" data-go="#/replay/${esc(drive.id)}/${i}">${I.play} Watch 5 seconds</button>` : ''}
          </div>
        </div>`).join('')}
      </div>` : rep.score != null ? '<div class="good"><h3>Nothing to fix on this drive.</h3></div>' : ''}
    ${rep.wentWell.length ? `<p class="muted">Went well: ${esc(rep.wentWell.join(', '))}.</p>` : ''}
    ${!canWatch ? '<p class="muted small">Replays are on the phone that recorded this drive.</p>' : ''}
    ${rep.events.length ? `
      <details class="more card" style="padding:6px 18px">
        <summary>Every moment checked (${rep.events.length}${bad ? `, ${bad} to look at` : ''})</summary>
        <div>${rep.events.map((e) => `
          <div class="event ${e.ok ? 'ok' : 'bad'}">
            <span class="when">${fmtClock(e.t)}</span>
            <div class="grow" style="flex:1;min-width:0"><div class="title" style="font-weight:600">${esc(e.title)}</div><div class="muted small">${esc(e.detail)}</div></div>
            ${canWatch ? `<button class="soft watch-sm" data-go="#/replay/${esc(drive.id)}/e${e.id}">Watch</button>` : ''}
          </div>`).join('')}
        </div>
      </details>` : ''}
    <div class="spacer"></div>
    <button class="primary full" data-go="#/readiness">See G2 readiness</button>
    <button class="ghost danger" id="del">Delete this drive</button>
  `);
  wireCommon(root);
  root.querySelector('#del').onclick = async () => {
    if (!confirm('Delete this drive and its videos? This can\'t be undone.')) return;
    await deleteDrive(drive.id);
    toast('Drive deleted');
    go('#/');
  };
};

screens.replay = async (id, which) => {
  const drive = await local.getDrive(id);
  const videos = drive && await local.getVideos(id);
  if (!drive || !videos?.road) { toast('The video for this drive isn\'t on this phone.'); return go(`#/drive/${id}`); }
  const rep = drive.report;
  // Either a fix (0..2) or one event ("e12").
  let ev, fix, fixIndex = null;
  if (String(which).startsWith('e')) {
    ev = rep.events.find((e) => e.id === Number(String(which).slice(1)));
    fix = rep.fixes.find((f) => f.skill === ev?.skill);
  } else {
    fixIndex = Number(which);
    fix = rep.fixes[fixIndex];
    ev = fix && rep.events.find((e) => e.id === fix.eventIds[0]);
  }
  if (!ev) return go(`#/drive/${id}`);
  const from = Math.max(0, ev.t - 3.5), to = ev.t + 1.5, span = to - from;
  const offset = drive.offset || 0;
  // head-turn moments in the window, for the timeline
  const heads = [];
  if (drive.samples?.driver) {
    const { detectHeadChecks } = await import('./lib/analysis.js');
    for (const h of detectHeadChecks(drive.samples.driver)) if (h.end >= from && h.start <= to) heads.push(h);
  }
  const pct = (t) => `${Math.max(0, Math.min(100, ((t - from) / span) * 100))}%`;
  const isCheck = ev.skill !== 'stop';
  const n = rep.fixes.length;
  const title = fixIndex != null ? `Fix ${fixIndex + 1} of ${n} · at ${fmtClock(ev.t)}` : `At ${fmtClock(ev.t)}`;
  const root = render(`
    ${topBar(`#/drive/${id}`, esc(title))}
    <div class="replay-videos">
      <div class="preview road"><video id="rv" muted playsinline></video><span class="label">Road</span><span class="tag right" id="kmh" hidden></span></div>
      ${videos.driver ? `<div class="preview driver"><video id="dv" muted playsinline></video><span class="label">You</span><span class="tag right" id="head">Head: facing forward</span></div>` : ''}
    </div>
    <div class="timeline">
      <button class="play" id="play" aria-label="Play">${I.play}</button>
      <div class="track-wrap">
        <div class="track-label"><span>${isCheck ? (ev.skill === 'check-turn' ? 'Turn' : 'Lane change') : 'Stop sign'}</span><span>${isCheck ? 'Blue = head turned' : ''}</span></div>
        <div class="track" id="track">
          ${heads.map((h) => `<div class="head" style="left:${pct(h.start)};width:calc(${pct(h.end)} - ${pct(h.start)} + 4px)"></div>`).join('')}
          <div class="mark" style="left:${pct(ev.t)}"></div>
          <div class="pos" id="pos" style="left:0"></div>
        </div>
      </div>
    </div>
    <div class="stack" style="gap:8px">
      <h2>${esc(ev.ok ? ev.title : (fix?.title || ev.title))}</h2>
      <p class="muted">${esc(ev.detail)} ${ev.ok ? '' : esc(fix?.why || '')}</p>
    </div>
    ${!ev.ok && fix ? `<div class="tip"><strong>Next time:</strong> ${esc(fix.tip)}</div>` : ''}
    <div class="spacer"></div>
    ${fixIndex != null && n > 1 ? `
      <div class="row">
        <button class="secondary grow" ${fixIndex === 0 ? 'disabled' : ''} data-go="#/replay/${id}/${fixIndex - 1}">Previous</button>
        <button class="primary grow" style="min-height:52px;font-size:16px" ${fixIndex >= n - 1 ? 'disabled' : ''} data-go="#/replay/${id}/${fixIndex + 1}">Next fix</button>
      </div>` : `<button class="primary full" data-go="#/drive/${id}">Back to summary</button>`}
  `);
  wireCommon(root);
  const { openVideo, seek } = await import('./lib/engine.js');
  const rv = root.querySelector('#rv'), dv = root.querySelector('#dv');
  await openVideo(rv, videos.road);
  if (dv) await openVideo(dv, videos.driver);
  const gps = drive.gps || [];
  const speedNear = (t) => { let b = null, bd = 2; for (const g of gps) { const d = Math.abs(g.t - t); if (d < bd && g.speed != null) { b = g.speed; bd = d; } } return b; };
  const yawAt = (t) => { const s = drive.samples?.driver?.reduce((a, x) => (Math.abs(x.t - t) < Math.abs((a?.t ?? 1e9) - t) ? x : a), null); return s; };
  const baseline = heads[0]?.baseline ?? null;
  const kmhEl = root.querySelector('#kmh'), headEl = root.querySelector('#head'), pos = root.querySelector('#pos');
  const playBtn = root.querySelector('#play');
  let raf = null, playing = false;
  const update = () => {
    const t = rv.currentTime;
    pos.style.left = pct(t);
    const k = speedNear(t);
    if (k != null) { kmhEl.hidden = false; kmhEl.textContent = `${Math.round(k)} km/h`; }
    if (headEl) {
      const s = yawAt(t);
      const turned = heads.some((h) => t >= h.start - 0.15 && t <= h.end + 0.15);
      headEl.textContent = turned ? 'Head: shoulder check' : s?.yaw == null ? 'Head: out of view' : 'Head: facing forward';
    }
    if (t >= to) { stop(); return; }
    if (playing) raf = requestAnimationFrame(update);
  };
  const stop = () => { playing = false; rv.pause(); dv?.pause(); cancelAnimationFrame(raf); playBtn.innerHTML = I.play; playBtn.setAttribute('aria-label', 'Play'); };
  const play = async () => {
    if (rv.currentTime >= to - 0.05 || rv.currentTime < from) {
      await Promise.all([seek(rv, from), dv ? seek(dv, Math.max(0, from - offset)) : null]);
    }
    playing = true; playBtn.innerHTML = I.pause; playBtn.setAttribute('aria-label', 'Pause');
    await Promise.all([rv.play(), dv?.play()]).catch(() => {});
    raf = requestAnimationFrame(update);
  };
  playBtn.onclick = () => (playing ? stop() : play());
  await Promise.all([seek(rv, from), dv ? seek(dv, Math.max(0, from - offset)) : null]);
  update();
  onLeave(() => { stop(); URL.revokeObjectURL(rv.src); if (dv) URL.revokeObjectURL(dv.src); });
  play();
};

screens.readiness = async () => {
  const done = (await listDrives()).filter((d) => d.status === 'done');
  const r = readiness(done);
  const label = { ready: 'Ready', practise: 'Practise', 'not-seen': 'Not seen yet', 'not-checked': 'Not checked yet' };
  const root = render(`
    ${topBar('history', '')}
    <div class="stack" style="gap:10px;margin-top:-8px">
      <p class="eyebrow">G2 road test readiness</p>
      <div class="big-pct">${r.percent == null ? '–' : `${r.percent}%`}</div>
      <div class="bar"><div id="fill" style="width:0"></div></div>
      <p class="muted">${r.drivesUsed ? `Based on your last ${r.drivesUsed === 1 ? 'drive' : `${r.drivesUsed} drives`}, checked against what the examiner marks on the Ontario G2 test. The percentage covers the ${r.measuredCount} skills the coach can check today.` : 'Do a drive and your readiness will show here.'}</p>
    </div>
    <div class="card checklist">
      ${r.items.map((i) => `
        <div class="check-item">
          <span class="dot ${i.status}"></span>
          <span style="flex:1">${esc(i.label)}${i.total ? `<br><span class="muted small">${i.total - i.missed} of ${i.total} done right</span>` : ''}</span>
          <span class="chip ${i.status}">${label[i.status]}</span>
        </div>`).join('')}
    </div>
    <p class="muted small">"Not checked yet" items are on the test but the coach can't judge them from video yet. Practise them with a supervising driver. Freeway driving is on the G test, not the G2.</p>
  `);
  wireCommon(root);
  requestAnimationFrame(() => requestAnimationFrame(() => { root.querySelector('#fill').style.width = `${r.percent ?? 0}%`; }));
};

screens.drives = async () => {
  const drives = await listDrives();
  const root = render(`
    ${topBar('#/', 'All drives')}
    ${drives.length ? `<div class="list">${drives.map((d) => `
      <a class="card link" data-tilt="5" href="#/${d.status === 'done' ? 'drive' : 'analyse'}/${esc(d.id)}">
        <div class="grow"><h3>${esc(driveMeta(d))}</h3><p class="muted small">${d.status !== 'done' ? 'Not checked yet' : d.report.fixes.length ? `${d.report.fixes.length} thing${d.report.fixes.length > 1 ? 's' : ''} to work on` : 'Nothing to fix'}${d.remoteOnly ? ' · recorded on another phone' : ''}</p></div>
        ${d.status === 'done' ? scoreChip(d) : '<span class="badge-wait">Waiting</span>'}${I.chev}
      </a>`).join('')}</div>` : '<p class="muted">No drives yet.</p>'}
  `);
  wireCommon(root);
};

screens.settings = async () => {
  const theme = await applyTheme();
  const u = cloud.user();
  let est = null;
  try { est = await navigator.storage?.estimate?.(); } catch { /* ignore */ }
  const root = render(`
    ${topBar('#/', 'Settings')}
    <div class="card stack">
      <h3>Account</h3>
      ${cloud.cloudEnabled
        ? (u ? `<p class="muted">Signed in as ${esc(u.email || u.displayName || 'you')}</p><button class="secondary" id="out">Sign out</button>`
             : '<button class="primary" data-go="#/signin">Sign in</button>')
        : '<p class="muted">This version keeps everything on this phone. Accounts turn on once the app is connected to Google Cloud.</p>'}
    </div>
    <div class="card stack">
      <h3>Look</h3>
      <div class="seg" role="group" aria-label="Theme">
        ${['auto', 'light', 'dark'].map((t) => `<button data-theme-btn="${t}" aria-pressed="${t === theme}">${{ auto: 'Match phone', light: 'Light', dark: 'Midnight' }[t]}</button>`).join('')}
      </div>
    </div>
    <div class="card stack">
      <h3>Privacy</h3>
      <p class="muted small">Drive videos stay on this phone${est ? ` (using about ${Math.round((est.usage || 0) / 1e6)} MB)` : ''}. Your scores, mistakes and the drive's measurements (speed, head angle, no pictures) are saved to your account so your progress follows you.</p>
    </div>
    <div class="card stack">
      <h3>For testing</h3>
      <a class="ghost" href="./lab/">Open the camera test lab</a>
    </div>
  `);
  wireCommon(root);
  root.querySelectorAll('[data-theme-btn]').forEach((b) => b.onclick = async () => { await local.set('theme', b.dataset.themeBtn); screens.settings(); });
  root.querySelector('#out')?.addEventListener('click', async () => { await cloud.signOutUser(); go('#/signin'); });
};

// --- practice: mock test, streaks, badges, trouble spots, supervisor brief ---------
function scoreChip(d, named = false) {
  if (d.mode === 'mock') {
    const v = mockVerdict(d.report, d.durationSec).result;
    return `<span class="mock-chip ${v}">${esc({ pass: 'Mock: Pass', fail: 'Mock: Fail', incomplete: 'Mock: Too short' }[v])}</span>`;
  }
  return `<span class="drive-score"${named ? ` style="view-transition-name:score-${esc(d.id)}"` : ''}>${d.report.score ?? '–'}</span>`;
}

const SKILL_SHORT = { 'check-turn': 'Shoulder check on a turn', 'check-lane': 'Shoulder check on a lane change', stop: 'Full stop at a stop sign' };

function mockCard(v, drive, canWatch) {
  const head = { pass: 'Pass', fail: 'Fail', incomplete: 'Not enough to grade' }[v.result];
  const why = v.result === 'pass'
    ? 'No rolling stops, and no more than 2 missed shoulder checks.'
    : v.result === 'incomplete'
      ? `Drive at least ${MOCK.minSeconds / 60} minutes with turns and stop signs so there's enough to grade.`
      : v.reasons.map((r) => (r.key === 'rolling' ? (r.n === 1 ? 'A rolling stop.' : `${r.n} rolling stops.`) : `${r.n} missed shoulder checks.`)).join(' ');
  return `
    <div class="mock-card card ${v.result}">
      <div class="mock-head">
        <span class="mock-verdict">${esc(head)}</span>
        <span class="muted small">${v.marks === 1 ? '1 mark' : `${v.marks} marks`}</span>
      </div>
      <p>${esc(why)}</p>
      <div class="mock-rows">${v.rows.map((r) => `
        <div class="mock-row">
          <span class="grow">${esc(r.label)}<br><span class="muted small">${r.total ? `${r.total - r.marks} of ${r.total} done right` : 'None on this drive'}</span></span>
          ${r.marks && canWatch ? `<button class="soft watch-sm" data-go="#/replay/${esc(drive.id)}/e${r.markIds[0]}">${I.play} Watch</button>` : ''}
          <span class="chip ${r.marks ? 'practise' : r.total ? 'ready' : 'not-seen'}">${r.marks ? (r.marks === 1 ? '1 mark' : `${r.marks} marks`) : r.total ? 'No marks' : '–'}</span>
        </div>`).join('')}
      </div>
    </div>
    <p class="muted small">This is Dryv's practice rule, not the official marking sheet. A rolling stop fails, and so do 3 or more missed shoulder checks. The real test also has a roadside stop, parallel parking and a three-point turn, which the coach can't grade yet.</p>`;
}

const BADGE_GLYPH = {
  first: '<path d="M9.5 7.5L13 5v14M9.5 19h7"/>',
  clean: '<path d="M6 12.5l4 4L18 8"/>',
  checks10: '<path d="M4 12h3l2-5 3 10 2-5h6"/>',
  stops10: '<path d="M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7z"/>',
  mock: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
  mock3: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"/>',
};
const badgeIcon = (id, on) => `<span class="badge-ic ${on ? 'on' : ''}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${BADGE_GLYPH[id]}</svg></span>`;

function testLine(test) {
  const days = daysUntil(test.date);
  if (days == null) return null;
  if (days < 0) return 'Your test date has passed. Update it in Progress.';
  if (days === 0) return 'Your G2 test is today. Good luck!';
  return days === 1 ? 'G2 test tomorrow' : `G2 test in ${days} days`;
}

function progressCard(done, test) {
  if (!done.length && !test.date) return '';
  const st = skillStreaks(done);
  const bits = [];
  if (st.checks.current >= 2) bits.push(`${st.checks.current} shoulder checks in a row`);
  else if (st.stops.current >= 2) bits.push(`${st.stops.current} full stops in a row`);
  const tl = testLine(test);
  if (tl) bits.push(tl);
  return `
    <a class="card link" data-tilt="5" href="#/progress">
      <div class="grow"><h3>Your progress</h3><p class="muted small">${esc(bits.join(' · ') || 'Streaks, badges and trouble spots')}</p></div>
      ${I.chev}
    </a>`;
}

function supervisorBrief(done, test) {
  const r = readiness(done);
  const st = skillStreaks(done);
  const spots = troubleSpots(done, { centre: test });
  const lastMock = done.find((d) => d.mode === 'mock');
  const lines = ['Dryv practice update', ''];
  if (r.percent != null) lines.push(`G2 readiness: ${r.percent}%`);
  if (lastMock) {
    const v = mockVerdict(lastMock.report, lastMock.durationSec);
    lines.push(`Last mock test (${dayName(lastMock.createdAt)}): ${{ pass: 'Pass', fail: 'Fail', incomplete: 'Not enough to grade' }[v.result]}`);
  }
  lines.push(`Shoulder checks in a row: ${st.checks.current} (best ${st.checks.best})`);
  lines.push(`Full stops in a row: ${st.stops.current} (best ${st.stops.best})`);
  const tl = testLine(test);
  if (tl) lines.push(tl);
  const watch = [];
  const fix = done[0]?.report?.fixes?.[0];
  if (fix) watch.push(`${fix.title} (missed ${fix.missed ?? '?'} of ${fix.total ?? '?'} on the last drive)`);
  for (const s of spots.slice(0, 2)) watch.push(`${SKILL_SHORT[s.skill]} at this spot, missed ${s.missed} of ${s.total} times: ${mapsLink(s)}`);
  if (watch.length) { lines.push('', 'Please watch for on the next drive:'); watch.forEach((w, i) => lines.push(`${i + 1}. ${w}`)); }
  lines.push('', 'Videos stay on my phone. Only scores are shared.');
  return lines.join('\n');
}

screens.progress = async () => {
  const done = (await listDrives()).filter((d) => d.status === 'done');
  const test = (await local.get('test')) || {};
  const st = skillStreaks(done);
  const got = earnedBadges(done);
  const spots = troubleSpots(done, { centre: test });
  const near = drivesNearCentre(done, test);
  const tl = testLine(test);
  const root = render(`
    ${topBar('#/', 'Progress')}
    <div class="card stack" id="testCard">
      <div class="row"><span class="ic-soft">${I.flag}</span><div class="grow"><h3>${esc(tl || 'Your G2 test')}</h3>
        <p class="muted small">${test.centre ? esc(test.centre) : 'Add your test date and DriveTest centre.'}${test.lat != null ? ` · ${near === 1 ? '1 drive' : `${near} drives`} within 5 km` : ''}</p></div>
        <button class="secondary small-btn" id="editTest">${test.date || test.centre ? 'Edit' : 'Add'}</button></div>
      <form class="stack" id="testForm" hidden>
        <label class="field">Test date<input type="date" id="tDate" value="${esc(test.date || '')}"></label>
        <label class="field">DriveTest centre<input type="text" id="tCentre" value="${esc(test.centre || '')}" placeholder="For example: Downsview" maxlength="60"></label>
        <button type="button" class="secondary" id="tHere">${I.pin} ${test.lat != null ? 'Update location: I\'m at the centre now' : 'I\'m at the centre now: save its location'}</button>
        <p class="muted small" id="tHereMsg">${test.lat != null ? 'Location saved.' : 'Optional. Lets Dryv show how far your trouble spots are from the centre.'} <a href="https://www.drivetest.ca/" target="_blank" rel="noopener">Find DriveTest centres</a></p>
        <button class="primary" type="submit">Save</button>
      </form>
    </div>

    <div class="stack" style="gap:10px">
      <p class="eyebrow">Streaks</p>
      <div class="streaks">
        <div class="card streak"><span class="streak-n">${st.checks.current}</span><span>shoulder checks in a row</span><span class="muted small">Best ${st.checks.best}</span></div>
        <div class="card streak"><span class="streak-n">${st.stops.current}</span><span>full stops in a row</span><span class="muted small">Best ${st.stops.best}</span></div>
      </div>
      <p class="muted small">Counted from what the cameras saw, across all your drives. One miss starts it again.</p>
    </div>

    <div class="stack" style="gap:10px">
      <p class="eyebrow">Trouble spots</p>
      ${spots.length ? `<div class="list">${spots.map((s) => `
        <div class="card spot">
          <span class="ic-soft red">${I.pin}</span>
          <div class="grow">
            <h3>${esc(SKILL_SHORT[s.skill])}</h3>
            <p class="muted small">Missed ${s.missed} of ${s.total} times here${s.fromCentre != null ? ` · ${s.fromCentre < 1000 ? `${Math.round(s.fromCentre / 10) * 10} m` : `${(s.fromCentre / 1000).toFixed(1)} km`} from your test centre` : ''}</p>
            <div class="row" style="gap:8px;margin-top:8px">
              <a class="soft btn watch-sm" href="${mapsLink(s)}" target="_blank" rel="noopener">Map</a>
              ${s.last && !done.find((d) => d.id === s.last.driveId)?.remoteOnly ? `<button class="soft watch-sm" data-go="#/replay/${esc(s.last.driveId)}/e${s.last.eventId}">${I.play} Watch last time</button>` : ''}
            </div>
          </div>
        </div>`).join('')}</div>` : '<p class="muted">No trouble spots. When the same corner trips you up twice, it shows here so you can go back and practise it.</p>'}
    </div>

    <div class="stack" style="gap:10px">
      <p class="eyebrow">Badges · ${got.size} of ${BADGES.length}</p>
      <div class="badges">${BADGES.map((b) => `
        <div class="badge ${got.has(b.id) ? 'on' : ''}">${badgeIcon(b.id, got.has(b.id))}<strong>${esc(b.title)}</strong><span class="muted small">${esc(b.how)}</span></div>`).join('')}
      </div>
    </div>

    <div class="card stack">
      <h3>Share with your supervising driver</h3>
      <p class="muted small">Sends your readiness, streaks and what to watch for on the next drive. No videos.</p>
      <button class="secondary" id="share">${I.share} Share progress</button>
    </div>
  `);
  wireCommon(root);
  const form = root.querySelector('#testForm');
  root.querySelector('#editTest').onclick = () => { form.hidden = !form.hidden; };
  let here = test.lat != null ? { lat: test.lat, lng: test.lng } : null;
  root.querySelector('#tHere').onclick = () => {
    const msg = root.querySelector('#tHereMsg');
    if (!navigator.geolocation) { msg.textContent = 'This device has no GPS.'; return; }
    msg.textContent = 'Finding your location…';
    navigator.geolocation.getCurrentPosition(
      (p) => { here = { lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }; msg.textContent = 'Location found. Tap Save.'; },
      () => { msg.textContent = 'Couldn\'t get your location. Allow location for this site and try again.'; },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    await local.set('test', { date: root.querySelector('#tDate').value || null, centre: root.querySelector('#tCentre').value.trim() || null, lat: here?.lat ?? null, lng: here?.lng ?? null });
    toast('Saved');
    leave(); screens.progress();
  };
  root.querySelector('#share').onclick = async () => {
    const text = supervisorBrief(done, test);
    try {
      if (navigator.share) { await navigator.share({ title: 'Dryv practice update', text }); return; }
      await navigator.clipboard.writeText(text);
      toast('Copied. Paste it into a message.');
    } catch (err) { if (err?.name !== 'AbortError') toast('Couldn\'t share. Try again.'); }
  };
};

// --- router ---------------------------------------------------------------------
async function route() {
  leave();
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
  const name = parts[0] || 'home';
  const consent = await local.get('consent');
  if (!consent && name !== 'welcome') return go('#/welcome');
  if (cloud.cloudEnabled && !cloud.user() && !['welcome', 'signin'].includes(name)) return go('#/signin');
  if (name === 'signin' && cloud.user()) return go('#/');
  const fn = screens[name] || screens.home;
  try { await fn(...parts.slice(1).map(decodeURIComponent)); }
  catch (e) { console.error(e); wireCommon(render(`${topBar('#/', '')}<h2>Something went wrong</h2><p class="muted">${esc(e.message)}</p>`)); }
}

async function boot() {
  await applyTheme();
  const canvas = document.getElementById('leaves');
  if (canvas) leaves = startLeaves(canvas);
  if (cloud.cloudEnabled) {
    try { await cloud.initCloud(); } catch (e) { console.error('Cloud sign-in unavailable', e); }
    cloud.onUser(() => { syncPending(); route(); });
    syncPending();
  }
  addEventListener('hashchange', route);
  wirePresses();
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}

window.__coach = { local, buildReport, saveDrive, newId };
boot();
