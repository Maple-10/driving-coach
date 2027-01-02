// Dryv app: screens and navigation. Plain JavaScript, no build step.
import { local, newId, askPersistentStorage } from './lib/store.js';
import * as cloud from './lib/cloud.js';
import { saveDrive, listDrives, getDrive, deleteDrive, syncPending, forgetSynced } from './lib/drives.js';
import { buildReport, readiness, readinessLine, applyFeedback } from './lib/coach.js';
import { transition, dropPending, setDirection, wireTilt, wirePresses, slab, haptic } from './lib/motion.js';
import { brandHTML, brandHeroHTML, dialSVG, startSweeps, wakeDial, followDial } from './lib/brand.js';
import { startLeaves } from './lib/leaves.js';
import { createLiveBg } from './lib/livebg.js';
import { CITIES, startCity, runCityBar } from './lib/citybar.js';
import { t, setLang, pickLang, LANGS, lang, locale } from './lib/i18n.js';
import { isNativeApp, dualCamera, nativeInfo, keepScreenOn } from './lib/native.js';
import { keepDrive, rescueDrive } from './lib/drivesave.js';
import { device, isInstalled, latestAndroid, installedBuild, APK_URL } from './lib/install.js';
import { APP_VERSION } from './lib/version.js';
import { createReporter, watchErrors } from './lib/errors.js';
import { MISSED_KINDS, parseClock, driveExport } from './lib/tester.js';
import { MOCK, mockVerdict, skillStreaks, BADGES, earnedBadges, newBadgesFor, troubleSpots, fixedSpots, spotsFixedBy, todaysFocus, readyVerdict, READY_RULES, drivesNearCentre, daysUntil, mapsLink } from './lib/practice.js';

const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- icons ----------------------------------------------------------------------
const I = {
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M5.3 18.7l1.5-1.5M17.2 6.8l1.5-1.5"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2z"/></svg>',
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
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5"/><rect x="4" y="17" width="16" height="3" rx="1.5"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M6 10l6-6 6 6M4 20h16"/></svg>',
};

// --- helpers --------------------------------------------------------------------
const fmtClock = (t) => {
  t = Math.max(0, Math.floor(t));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
// Day and month names come from our own translations: some phones' browsers
// don't carry date names for every language (Punjabi often falls back to English).
const weekday = (d) => [t('Sunday'), t('Monday'), t('Tuesday'), t('Wednesday'), t('Thursday'), t('Friday'), t('Saturday')][d.getDay()];
const monthShort = (d) => [t('Jan'), t('Feb'), t('Mar'), t('Apr'), t('May'), t('Jun'), t('Jul'), t('Aug'), t('Sep'), t('Oct'), t('Nov'), t('Dec')][d.getMonth()];
const dayName = (ms) => {
  const d = new Date(ms), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 0) return t('Today');
  if (days === 1) return t('Yesterday');
  if (days < 7) return weekday(d);
  return t('{month} {day}', { month: monthShort(d), day: d.getDate() });
};
const partOfDay = () => {
  const h = new Date().getHours();
  const day = weekday(new Date());
  return h < 12 ? t('{day} morning', { day }) : h < 17 ? t('{day} afternoon', { day }) : t('{day} evening', { day });
};
const driveMeta = (d) => [dayName(d.createdAt), d.durationSec ? t('{n} min', { n: Math.max(1, Math.round(d.durationSec / 60)) }) : null, d.report?.km ? t('{n} km', { n: d.report.km }) : null].filter(Boolean).join(' · ');

function scoreNote(score, prev) {
  if (score == null) return t('Nothing to score this time.');
  const base = score >= 90 ? t('Great drive.') : score >= 75 ? t('Good drive.') : score >= 60 ? t('Getting there.') : t('A few things to work on.');
  if (prev == null) return base;
  const diff = score - prev;
  if (diff > 0) return `${base}<br>${t('Up {n} from last time.', { n: diff })}`;
  if (diff < 0) return `${base}<br>${t('Down {n} from last time.', { n: -diff })}`;
  return `${base}<br>${t('Same as last time.')}`;
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

// Error reports: a short technical note to our Firebase when something breaks
// (lib/errors.js says exactly what's in it). Only while signed in.
const reportError = createReporter((note) => cloud.pushError(note),
  () => ({ hash: location.hash, lang: lang()?.code, ua: navigator.userAgent, native: isNativeApp() }),
  () => cloud.cloudEnabled && !!cloud.user());

let leaves = null; // the falling-leaves background
let liveBg = null; // the person driving, behind the welcome and sign-in screens
const go = (hash) => { location.hash = hash; };
// The screen being opened right now. A screen that finishes loading after the
// person has already moved on must not cover the newer screen (render() stops it).
let routeHash = null;
const STALE = Symbol('stale screen');
// Counts screen changes: a screen that waits for data first checks nobody moved on meanwhile.
let visit = 0;
const stillHere = (mine) => { if (mine !== visit) throw STALE; };
// Set while a screen is redrawn in place with fresher data: no slide, keep the scroll.
let quiet = null; // the hash of the screen being redrawn quietly
// True once the person has moved between screens in this visit, so "Back" can use
// the browser's history without ever leaving Dryv.
let movedInApp = false;
// Builds the next screen off to the side, then swaps it in with a smooth
// transition. Returns the new screen so callers can wire it up right away.
function render(html, { dark = false, live = false } = {}) {
  if (routeHash !== null && routeHash !== location.hash) throw STALE;
  const calm = quiet === location.hash;
  const next = document.createElement('div');
  next.className = 'screen';
  next.innerHTML = html;
  const swap = () => {
    document.body.classList.toggle('dark', dark);
    $app.className = dark ? 'dark-screen' : '';
    $app.replaceChildren(next);
    leaves?.[dark ? 'pause' : 'resume']();
    document.body.classList.toggle('live', live);
    liveBg?.[live ? 'show' : 'hide']();
    if (!calm) window.scrollTo(0, 0);
  };
  if (calm) { const y = scrollY; dropPending(); swap(); scrollTo(0, y); }
  else if (!$app.firstChild || !transition(swap)) { next.classList.add('enter'); swap(); }
  onLeave(wireTilt(next));
  return next;
}
const topBar = (back, title = '', right = '') => `
  <div class="top">
    ${back ? `<button class="icon-btn" data-back="${esc(back)}" aria-label="${t('Back')}">${I.back}</button>` : '<span></span>'}
    <span class="top-title">${title}</span>
    ${right || '<span style="width:44px"></span>'}
  </div>`;
function wireCommon(root) {
  root.querySelectorAll('[data-back]').forEach((b) => b.onclick = () => { setDirection('back'); b.dataset.back === 'history' ? (movedInApp ? history.back() : go('#/')) : go(b.dataset.back); });
  root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => go(b.dataset.go));
}

// Things a screen started (cameras, timers) that must stop when leaving it.
let cleanup = [];
function onLeave(fn) { cleanup.push(fn); }
function leave() { cleanup.forEach((fn) => { try { fn(); } catch (e) { console.warn(e); } }); cleanup = []; }

// --- theme ----------------------------------------------------------------------
let currentTheme = 'dark';
async function applyTheme() {
  const theme = (await local.get('theme')) || 'dark'; // Midnight is the brand default
  currentTheme = theme;
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
  // The browser's own bar follows the page colour.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isLight() ? '#F4F2EE' : '#0E1A2B');
  return theme;
}
const isLight = () => currentTheme === 'light' || (currentTheme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);

// The sun/moon switch on the welcome and sign-in screens. It changes the look in
// place, without redrawing, so nothing typed or ticked is lost and the video keeps
// playing. The same choice shows in Settings.
const WX = (() => {
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const cloud = '<path d="M7 15.5a3.8 3.8 0 0 1 .3-7.6 5.2 5.2 0 0 1 10 1.2 3.3 3.3 0 0 1-.3 6.4z"/>';
  return { clear: I.sun, night: I.moon, cloudy: svg('<path d="M7 18.5a4 4 0 0 1 .3-8 5.5 5.5 0 0 1 10.5 1.3 3.4 3.4 0 0 1-.3 6.7z"/>'),
    partly: svg('<path d="M8.5 4.2V2.8M4.2 8.5H2.8M5.5 5.5l-1-1M12 5l.8-.8"/><path d="M6.2 10.6a3.3 3.3 0 0 1 5.5-3.3"/><path d="M9 19.5a3.6 3.6 0 0 1 .3-7.2 4.9 4.9 0 0 1 9.3 1.2 3 3 0 0 1-.3 6z"/>'),
    rain: svg(`${cloud}<path d="M8.5 18.5l-.8 2M12.5 18.5l-.8 2M16.5 18.5l-.8 2"/>`), snow: svg(`${cloud}<path d="M8 19.5h.01M12 19h.01M16 19.5h.01M10 21.8h.01M14 21.8h.01"/>`),
    ice: svg(`${cloud}<path d="M9 18.5l-.8 2M15.5 18.5l-.8 2M12 20.2h.01"/>`), fog: svg('<path d="M4 9h13M7 13h13M4 17h12"/>'), storm: svg(`${cloud}<path d="M12.8 13.5l-2.3 4h3l-2.2 4"/>`) };
})();
const wxNames = () => ({ clear: t('Clear'), night: t('Clear'), cloudy: t('Cloudy'), partly: t('Partly cloudy'), rain: t('Rain'), snow: t('Snow'), ice: t('Freezing rain or sleet'), fog: t('Fog'), storm: t('Thunderstorm') });
// City, its time and its weather (lib/citybar.js). The whole line is one picker.
const cityBar = (city) => `<label class="city-bar">
  <span class="cb-name">${esc(city.name)}</span><svg class="cb-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
  <span class="cb-time"></span><span class="cb-weather" hidden></span>
  <select aria-label="${esc(t('City'))}">${CITIES.map((c) => `<option value="${c.id}" ${c === city ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
</label>`;
const themeSwitch = () => `<div class="theme-switch" role="group">
  ${[['light', I.sun, t('Light')], ['dark', I.moon, t('Midnight')]].map(([k, icon, name]) => `<button type="button" data-look="${k}" aria-label="${esc(name)}" title="${esc(name)}" aria-pressed="${(k === 'light') === isLight()}">${icon}</button>`).join('')}
</div>`;
function wireThemeSwitch(root) {
  const btns = [...root.querySelectorAll('[data-look]')];
  for (const b of btns) b.onclick = async () => {
    await local.set('theme', b.dataset.look);
    await applyTheme();
    for (const x of btns) x.setAttribute('aria-pressed', String(x === b));
  };
}

// --- legal pages (privacy.html, terms.html, safety.html) ---------------------------
// Plain pages outside the app, so app stores and visitors can read them too.
// They get the app's language and theme so they look and read the same.
const legalHref = (page) => `${page}.html?lang=${encodeURIComponent(lang().code)}&theme=${encodeURIComponent(currentTheme)}`;
const agreeLine = () => `<p class="muted small center legal-line">${t('By continuing, you agree to the {terms} and {privacy}.', {
  terms: `<a href="${legalHref('terms')}">${t('Terms of Use')}</a>`,
  privacy: `<a href="${legalHref('privacy')}">${t('Privacy Policy')}</a>`,
})}</p>`;

const notOfficialLine = () => `<p class="muted small center legal-line">${t('Dryv is a practice tool. It is not affiliated with the Government of Ontario, the Ministry of Transportation or DriveTest.')}</p>`;

// The built-in sample drive (made by tools/make-sample.mjs), so anyone can see a
// drive summary without driving, App Store reviewers included. It is never saved,
// synced or counted toward readiness.
async function loadSampleDrive() {
  const res = await fetch('./sample/drive.json');
  if (!res.ok) throw new Error(t("Couldn't open the sample drive."));
  const { durationSec, report } = await res.json();
  return { id: 'sample', sample: true, status: 'done', mode: 'practice', createdAt: Date.now(), durationSec, report, hasDriverVideo: true };
}

// --- language ---------------------------------------------------------------------
const langSelect = (cls = '') => `<select class="lang-select ${cls}" aria-label="${t('Language')}">${LANGS.map((l) => `<option value="${l.code}" ${l.code === lang().code ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`;
function wireLangSelect(root, redraw) {
  root.querySelector('.lang-select')?.addEventListener('change', async (e) => {
    await local.set('lang', e.target.value);
    await setLang(e.target.value);
    redraw();
  });
}

// --- screens --------------------------------------------------------------------
const screens = {};

screens.welcome = async () => {
  const city = startCity(await local.get('city'), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const root = render(`
    <div class="top">${themeSwitch()}${langSelect('compact')}</div>
    ${brandHeroHTML()}
    ${cityBar(city)}
    <div class="stack" style="gap:10px;margin-top:4px">
      <h1>${t('Pass your G2 with fewer surprises.')}</h1>
      <p class="muted">${t('Your phone watches the road and you, then shows the few things that matter most for the Ontario road test.')}</p>
    </div>
    <div class="card steps">
      <div class="step"><span class="ic">${I.phone}</span><div><h3>${t('Mount your phone')}</h3><p class="muted small">${t('On the dash or windshield, facing forward, before you start the car. Never hold it while driving.')}</p></div></div>
      <div class="step"><span class="ic">${I.eye}</span><div><h3>${t('Both cameras record')}</h3><p class="muted small">${t('The back camera films the road, the front camera films you to see your shoulder checks. GPS measures your speed.')}</p></div></div>
      <div class="step"><span class="ic">${I.lock}</span><div><h3>${t('Videos stay on your phone')}</h3><p class="muted small">${t("Your account saves your scores and each drive's measurements, like speed and route. No pictures. You can delete any drive.")}</p></div></div>
    </div>
    <label class="consent card">
      <input type="checkbox" id="agree">
      <span>${t("I agree to record video of myself and the road while I drive. I'll tell anyone riding with me that the phone is recording, and I'll follow the law and keep my hands off the phone.")}</span>
    </label>
    <div class="spacer"></div>
    <button class="primary full" id="go" disabled>${t('Continue')}</button>
    <a class="ghost center" href="#/try">${t('Or try the 10-second shoulder check first')}</a>
    <a class="ghost center" href="#/sample">${t('See a sample drive')}</a>
    ${agreeLine()}
    ${notOfficialLine()}
    <p class="muted small center"><a href="https://weather.gc.ca/" target="_blank" rel="noopener">${t('Weather data source: Environment and Climate Change Canada')}</a></p>
  `, { live: true });
  onLeave(runCityBar(root.querySelector('.city-bar'), { city, locale: locale(), icons: WX, names: wxNames(), onPick: (id) => local.set('city', id) }));
  startSweeps(root);
  wireThemeSwitch(root);
  wireLangSelect(root, () => { leave(); screens.welcome(); });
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
      <div class="top">${themeSwitch()}</div>
      ${brandHeroHTML({ dial: 100, word: 32 })}
      <div class="stack" style="gap:8px">
        <h1>${mode === 'in' ? t('Sign in') : t('Create your account')}</h1>
        <p class="muted">${t('Your account keeps your scores and G2 progress safe if you change phones.')}</p>
      </div>
      ${isNativeApp() ? '' : `
      <button class="secondary full" id="google">
        <svg viewBox="0 0 24 24"><path fill="#4285F4" d="M22.5 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>
        ${t('Continue with Google')}
      </button>
      <div class="divider">${t('or with email')}</div>
      `}
      <form class="stack" id="form">
        <label class="field">${t('Email')}<input type="email" id="email" autocomplete="email" required></label>
        <label class="field">${t('Password')}<input type="password" id="pw" autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}" minlength="6" required></label>
        ${err ? `<p class="error" role="alert">${esc(err)}</p>` : ''}
        <button class="primary full" type="submit">${mode === 'in' ? t('Sign in') : t('Create account')}</button>
      </form>
      <div class="stack" style="gap:0;align-items:center">
        <button class="ghost" id="switch">${mode === 'in' ? t('New here? Create an account') : t('Have an account? Sign in')}</button>
        ${mode === 'in' ? `<button class="ghost" id="forgot">${t('Forgot password')}</button>` : ''}
      </div>
      ${agreeLine()}
    `, { live: true });
    startSweeps(root);
    wireThemeSwitch(root);
    if (root.querySelector('#google')) root.querySelector('#google').onclick = async () => {
      try { await cloud.signInGoogle(); } catch (e) { draw(t(cloud.friendlyAuthError(e))); }
    };
    root.querySelector('#switch').onclick = () => { mode = mode === 'in' ? 'up' : 'in'; draw(); };
    root.querySelector('#forgot')?.addEventListener('click', async () => {
      const email = root.querySelector('#email').value.trim();
      if (!email) return draw(t('Type your email above first, then tap Forgot password.'));
      try { await cloud.resetPassword(email); toast(t('Check your email for a reset link.')); } catch (e) { draw(t(cloud.friendlyAuthError(e))); }
    });
    root.querySelector('#form').onsubmit = async (e) => {
      e.preventDefault();
      const email = root.querySelector('#email').value.trim(), pw = root.querySelector('#pw').value;
      try { if (mode === 'in') await cloud.signInEmail(email, pw); else { await cloud.signUpEmail(email, pw, lang().code); toast(t('We sent you an email. Tap the link in it to confirm your address.')); } }
      catch (err) { draw(t(cloud.friendlyAuthError(err))); }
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
  const mine = visit;
  const drives = await listDrives();
  const done = drives.filter((d) => d.status === 'done');
  const waiting = drives.find((d) => d.status === 'analysing' && !d.remoteOnly);
  const r = readiness(done);
  const last = done[0];
  const test = (await local.get('test')) || {};
  const redraw = quiet === location.hash; // a quiet refresh while the person is looking: don't replay the sweep
  stillHere(mine);
  const root = render(`
    <div class="top">${brandHTML()}<button class="icon-btn right" data-go="#/settings" aria-label="${t('Settings')}">${I.gear}</button></div>
    <div class="stack" style="gap:4px">
      <p class="eyebrow">${esc(partOfDay())}</p>
      <h1>${done.length ? t('Ready when you are.') : t("Let's do your first drive.")}</h1>
    </div>
    <a class="hero" href="#/readiness" aria-label="${esc(t('G2 readiness {n} percent', { n: r.percent ?? 0 }))}">
      <div class="dial-hero">
        ${dialSVG({ pct: (r.percent ?? 0) / 100, size: 216, cls: r.percent >= 100 ? 'ready' : '', label: t('Readiness dial') })}
        <div><div class="lbl">${t('G2 readiness')}</div><div class="pct">${r.percent == null ? '–' : `${r.percent}<small>%</small>`}</div></div>
      </div>
      <div class="hero-text">
        <p class="muted">${esc(readyLine(r))}</p>
        <span class="hero-link">${t('See what counts')} ${I.chev}</span>
      </div>
    </a>
    <div id="getApp" hidden></div>
    ${waiting ? `
      <a class="card link" data-tilt="5" href="#/analyse/${esc(waiting.id)}">
        <div class="grow"><h3>${esc(driveMeta(waiting))}</h3><p class="muted small">${t('Not checked yet. Tap to finish checking.')}</p></div>
        <span class="badge-wait">${t('Waiting')}</span>${I.chev}
      </a>` : ''}
    ${done.length ? focusCard(done, r, test) : tryCard()}
    ${last ? `
      <div class="stack" style="gap:10px">
        <div class="row" style="justify-content:space-between"><p class="eyebrow">${t('Last drive')}</p><span class="row" style="gap:14px"><a class="ghost small" href="#/progress">${t('Progress')}</a>${done.length > 1 ? `<a class="ghost small" href="#/drives">${t('All drives')}</a>` : ''}</span></div>
        <a class="card link" data-tilt="5" href="#/drive/${esc(last.id)}">
          <div class="grow"><h3>${esc(driveMeta(last))}</h3><p class="muted small">${fixCount(last.report.fixes.length)}</p></div>
          ${scoreChip(last, true)}${I.chev}
        </a>
      </div>` : ''}
    <div class="spacer"></div>
    <div class="stack" style="gap:6px">
      <button class="primary full" data-go="#/setup">${I.play} ${t('Start a drive')}</button>
      <button class="ghost" data-go="#/upload">${I.upload} ${t('Upload videos instead')}</button>
      ${done.length ? '' : `<a class="ghost center" href="#/sample">${t('See a sample drive')}</a>`}
      <p class="muted small center">${t('Mount your phone first. The coach stays quiet until you park.')}</p>
    </div>
  `);
  // The needle wakes up: sweeps to the top, then settles on the reader's readiness.
  if (!redraw) wakeDial(root.querySelector('.dial-hero .dial'), (r.percent ?? 0) / 100);
  wireCommon(root);
  animateRings(root);
  getAppCard(root.querySelector('#getApp'));
};

// One quiet card on home, only when it helps:
// - in a phone's browser: put Dryv on your home screen (until closed)
// - in the Android app: a newer version is ready (the app can't update itself from a store)
let newerBuild; // checked once per app start
async function getAppCard(box) {
  if (!box) return;
  let html = '';
  if (isNativeApp()) {
    if (newerBuild === undefined) {
      const [mine, latest] = await Promise.all([installedBuild(), latestAndroid()]);
      newerBuild = mine && latest && latest.code > mine.code ? latest : null;
    }
    if (newerBuild && (await local.get('updateClosed')) !== newerBuild.code) html = `
      <a class="card link get-app" href="${APK_URL}">
        <div class="grow"><h3>${t('A new version of Dryv is ready')}</h3><p class="muted small">${t('Tap to download it, then open the file and tap Update.')}</p></div>
        <button class="icon-btn" data-close aria-label="${t('Close')}">${I.x}</button>
      </a>`;
  } else if (!isInstalled() && device() !== 'desktop' && !(await local.get('installHintClosed'))) {
    html = `
      <a class="card link get-app" href="${legalHref('get')}">
        <span class="get-ico">${I.download}</span>
        <div class="grow"><h3>${t('Put Dryv on your home screen')}</h3><p class="muted small">${t('It opens like an app and works with no signal.')}</p></div>
        <button class="icon-btn" data-close aria-label="${t('Close')}">${I.x}</button>
      </a>`;
  }
  if (!html || !box.isConnected) return;
  box.innerHTML = html;
  box.hidden = false;
  box.querySelector('[data-close]').onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    box.hidden = true;
    if (isNativeApp()) await local.set('updateClosed', newerBuild?.code);
    else await local.set('installHintClosed', Date.now());
  };
}

screens.setup = async (mode = 'practice') => {
  const mock = mode === 'mock';
  const { openCameras, closeCameras } = await import('./lib/recorder.js');
  const { askMotionPermission } = await import('./lib/capture/imu.js');
  const root = render(`
    ${topBar('#/', t('Before you drive'))}
    <div class="seg" role="group" aria-label="${t('Kind of drive')}">
      <button data-mode="practice" aria-pressed="${!mock}">${t('Practice drive')}</button>
      <button data-mode="mock" aria-pressed="${mock}">${t('Mock G2 test')}</button>
    </div>
    ${mock ? `<p class="note">${t("Drive about {n} minutes, like the real test: turns, stop signs and lane changes. Ask your supervising driver to give directions like an examiner. You'll get a pass or fail card when you park.", { n: MOCK.minutes })}</p>` : ''}
    <h2>${t('Check your view')}</h2>
    <div class="previews">
      <div class="preview road"><video id="road" autoplay muted playsinline></video><span class="label">${t('Road')}</span></div>
      <div class="preview driver" id="driverBox"><video id="driver" autoplay muted playsinline></video><span class="label">${t('You')}</span></div>
    </div>
    <div class="stack" id="checks">
      <div class="status-line no" id="c-road">${I.dash}<span>${t('Opening the road camera…')}</span></div>
      <div class="status-line no" id="c-driver">${I.dash}<span>${t('Opening the driver camera…')}</span></div>
      <div class="status-line no" id="c-gps">${I.dash}<span>${t('Finding GPS…')}</span></div>
    </div>
    <p class="note" id="turn" hidden>${t('Turn the phone sideways so the cameras see more of the road.')}</p>
    <p class="note" id="space" hidden>${t('Your phone is low on space. Free up about 2 GB before a long drive.')}</p>
    <p class="note" id="oneCam" hidden>${t('Your phone can only use one camera at a time here, so this drive will check stop signs but not shoulder checks. For shoulder checks too, record with a dual-camera app and use {link}.', { link: `<a href="#/upload">${t('Upload videos')}</a>` })}</p>
    <p class="error" id="err" hidden></p>
    <div class="spacer"></div>
    <button class="primary full" id="start" disabled>${I.play} ${t('Start recording')}</button>
    <p class="muted small center">${t('Put the car in park before you tap. Nothing will pop up while you drive.')}</p>
  `, { dark: true });
  wireCommon(root);
  root.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { if (b.dataset.mode !== mode) location.replace(`#/setup/${b.dataset.mode}`); });
  const set = (id, ok, text) => { const el = root.querySelector(id); el.className = `status-line ${ok ? 'ok' : 'no'}`; el.innerHTML = `${ok ? I.check : I.dash}<span>${esc(text)}</span>`; };
  let cams = null, gpsWatch = null, alive = true, faceTimer = null;
  onLeave(() => { alive = false; if (!window.__handoffCams) closeCameras(cams); if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch); clearInterval(faceTimer); });

  if (navigator.geolocation) {
    gpsWatch = navigator.geolocation.watchPosition((p) => (p.coords.accuracy <= 50 ? set('#c-gps', true, t('GPS is on')) : set('#c-gps', false, t('GPS is weak here. It usually gets better outside.'))), () => set('#c-gps', false, t('GPS is off. Stops will be judged from video only.')), { enableHighAccuracy: true });
  } else set('#c-gps', false, t('No GPS on this device'));

  root.querySelector('#start').onclick = async () => {
    // iPhones only share motion data after a tap, and the microphone (for the
    // turn-signal tick) is asked for now, while parked, not mid-drive
    await askMotionPermission();
    if (!cams?.native) try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((tr) => tr.stop()); } catch { /* fine: signals just won't be checked */ }
    window.__handoffCams = cams; go(`#/recording/${mock ? 'mock' : 'practice'}`);
  };
  try {
    cams = await openCameras();
    if (!alive) return closeCameras(cams);
    // the phone app's pictures arrive on canvases, the browser's as live video
    const show = (id, src) => {
      const v = root.querySelector(id);
      if (!cams.native) { v.srcObject = src; return { el: v, ready: () => v.readyState >= 2 }; }
      src.canvas.id = v.id; v.replaceWith(src.canvas);
      return { el: src.canvas, ready: () => src.frames > 0 };
    };
    show('#road', cams.road);
    if (cams.native) {
      const portrait = matchMedia('(orientation: portrait)');
      const hint = () => { root.querySelector('#turn').hidden = !portrait.matches; };
      portrait.addEventListener('change', hint); onLeave(() => portrait.removeEventListener('change', hint)); hint();
      nativeInfo().then((i) => { if (i?.freeMB < 2000) root.querySelector('#space').hidden = false; });
    }
    set('#c-road', true, t('Road camera is on'));
    if (cams.driver) {
      const v = show('#driver', cams.driver);
      set('#c-driver', false, t('Looking for your face…'));
      const { faceVisible } = await import('./lib/engine.js');
      const look = async () => {
        if (!alive || !v.ready()) return;
        try { set('#c-driver', ...(await faceVisible(v.el) ? [true, t('Driver camera can see you')] : [false, t("Driver camera can't see your face yet. Adjust the phone.")])); } catch { set('#c-driver', true, t('Driver camera is on')); }
      };
      faceTimer = setInterval(look, 1500); look();
    } else {
      root.querySelector('#driverBox').hidden = true;
      root.querySelector('#oneCam').hidden = false;
      set('#c-driver', false, t('Driver camera not available on this phone'));
    }
    root.querySelector('#start').disabled = false;
  } catch (e) {
    const err = root.querySelector('#err');
    err.hidden = false;
    err.textContent = e.name === 'NotAllowedError' ? t('Camera access was blocked. Allow the camera for this site in your browser settings, then try again.') : (e.message || t('Could not open the camera.'));
    set('#c-road', false, t('Road camera is off'));
  }
};

screens.recording = async (mode = 'practice') => {
  const mock = mode === 'mock';
  let cams = window.__handoffCams; window.__handoffCams = null;
  // The screen was reloaded while the phone kept recording: pick the drive up again.
  const back = cams ? null : (await rescueDrive(saveDrive))?.resume;
  if (back) cams = { native: true, driver: back.info.driver, close: () => dualCamera().close().catch(() => {}) };
  if (!cams) return go(`#/setup/${mock ? 'mock' : 'practice'}`);
  const { DriveRecorder } = await import('./lib/recorder.js');
  const id = back?.active.id || newId();
  const recorder = new DriveRecorder(id, cams);
  const root = render(`
    <div class="rec" style="margin-top:12px">${mock ? t('Mock G2 test') : t('Recording')}</div>
    <div class="timer" id="timer">0:00</div>
    ${mock ? `<p class="muted" id="mockLeft">${t('About {n} minutes. Park safely, then end the test.', { n: MOCK.minutes })}</p>` : ''}
    <div class="stack">
      <div class="status-line ok">${I.check}<span>${t('Road camera is on')}</span></div>
      <div class="status-line ${cams.driver ? 'ok' : 'no'}">${cams.driver ? I.check : I.dash}<span>${cams.driver ? t('Driver camera is on') : t('Driver camera off (stop signs only)')}</span></div>
      <div class="status-line no" id="gps">${I.dash}<span>${t('Finding GPS…')}</span></div>
    </div>
    <div class="spacer"></div>
    <p class="muted" style="font-size:18px">${t('Eyes on the road. Nothing will pop up while you drive. Your feedback will be ready when you park.')}</p>
    <button class="primary full hold" id="end"><span class="fillbar"></span><span>${mock ? t('Hold to end the test') : t('Hold to end drive')}</span></button>
  `, { dark: true });
  try {
    if (back) await recorder.resume(back.active, back.info.elapsed);
    else await recorder.start({ id, mode: mock ? 'mock' : 'practice', owner: cloud.user()?.uid || null });
  } catch (e) { cams.close?.(); throw e; } // still parked: the screen says what went wrong
  const timer = root.querySelector('#timer'), gpsEl = root.querySelector('#gps');
  const tick = setInterval(() => {
    timer.textContent = fmtClock(recorder.elapsed());
    const on = recorder.gpsStatus === 'on';
    gpsEl.className = `status-line ${on ? 'ok' : 'no'}`;
    gpsEl.innerHTML = `${on ? I.check : I.dash}<span>${on ? t('GPS is on') : recorder.gpsStatus === 'waiting' ? t('Finding GPS…') : t('GPS is off')}</span>`;
  }, 500);
  let stopped = false;
  const finish = async () => {
    if (stopped) return; stopped = true;
    clearInterval(tick);
    root.querySelector('#end span:last-child').textContent = t('Saving…');
    try {
      go(`#/analyse/${await keepDrive(recorder.active, await recorder.stop(), saveDrive)}`);
    } catch (e) {
      console.error(e); reportError(e, 'saving');
      // whatever did reach the phone's storage can usually still be used
      const saved = await rescueDrive(saveDrive);
      if (saved?.id) return go(`#/analyse/${saved.id}`);
      toast(t('The drive could not be saved: {msg}', { msg: e.message }));
      go('#/');
    }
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
    ${topBar('#/', t('Upload a drive'))}
    <div class="stack" style="gap:8px">
      <h2>${t('Use videos you already recorded')}</h2>
      <p class="muted">${t('Pick the road video and the video of you from the same drive. A dual-camera app (on iPhone, for example DoubleTake) records both at once.')}</p>
    </div>
    <div class="card stack" style="gap:16px">
      <label class="field">${t('Road video')} <span>${t('Back camera, looking out the windshield')}</span><input id="road" type="file" accept="video/*"></label>
      <label class="field">${t('Video of you')} <span>${t('Front camera. Optional, but needed for shoulder checks.')}</span><input id="driver" type="file" accept="video/*"></label>
      <details><summary class="muted small">${t("Videos didn't start at the same moment?")}</summary>
        <label class="field" style="margin-top:10px">${t('The video of you started this many seconds after the road video')}<input id="offset" type="number" step="0.1" value="0" inputmode="decimal"></label>
      </details>
    </div>
    <p class="error" id="err" hidden></p>
    <div class="spacer"></div>
    <button class="primary full" id="go">${t('Check this drive')}</button>
  `);
  wireCommon(root);
  root.querySelector('#go').onclick = async () => {
    const road = root.querySelector('#road').files[0], driver = root.querySelector('#driver').files[0];
    const err = root.querySelector('#err');
    if (!road) { err.hidden = false; err.textContent = t('Pick the road video first.'); return; }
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
      <h1>${t('Checking your drive')}</h1>
      <p class="muted" id="msg">${t('Loading the coach (about 9 MB the first time)…')}</p>
      <div class="bar"><div id="bar" style="width:0"></div></div>
      <p class="muted small">${t('This takes about as long as the drive. Keep this screen open and the phone plugged in if you can. Everything happens on your phone.')}</p>
    </div>
    <p class="error" id="err" hidden></p>
  `);
  wireCommon(root);
  let wake = null;
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* fine */ }
  let alive = true;
  await keepScreenOn(true);
  onLeave(() => { alive = false; wake?.release?.().catch(() => {}); keepScreenOn(false); });
  try {
    const videos = await local.getVideos(id);
    if (!videos?.road) throw new Error(t('The video for this drive is missing from this phone.'));
    const { watchDrive } = await import('./lib/engine.js');
    // A long check is saved every minute, so it carries on where it stopped.
    const partKey = `partial:${id}`;
    const part = (await local.get(partKey)) || {};
    const samples = await watchDrive({
      from: part.road ? part : null, onPartial: (p) => local.set(partKey, Object.assign(part, p)),
      roadBlob: videos.road, driverBlob: videos.driver || null, offset: drive.offset || 0,
      onProgress: (f, done, total) => {
        if (!alive) return;
        root.querySelector('#bar').style.width = `${Math.round(f * 100)}%`;
        root.querySelector('#msg').textContent = t('{done} of {total} watched', { done: fmtClock(done), total: fmtClock(total) });
      },
    });
    drive.samples = { road: samples.road, driver: samples.driver, manual: [], engine: samples.engine };
    drive.durationSec = drive.durationSec || samples.durationSec;
    // uploaded drives: listen for the turn signal in the videos' own sound
    // and drives from the phone app, which records the sound in its own file
    // (once only: if listening ever makes the phone run out of memory, the next try skips it)
    if (!drive.signal && !part.listened && (drive.source === 'upload' || videos.native)) {
      await local.set(partKey, { ...part, listened: true });
      const { signalFromVideoFile } = await import('./lib/capture/signal.js');
      const file = videos.native ? videos.audio : videos.driver || videos.road;
      try { drive.signal = file && await signalFromVideoFile(typeof file === 'string' ? await (await fetch(file)).blob() : file); } catch { drive.signal = null; }
    }
    let speedTiles = null, signals = null;
    if (drive.gps?.length) {
      const { loadSpeedTiles } = await import('./lib/capture/gps.js');
      const { loadSignals } = await import('./lib/capture/route.js');
      // the phone app has no copy of the map pieces: fetch them from Dryv's site
      const site = isNativeApp() ? 'https://dryv.ca/' : new URL('./', location.href).href;
      [speedTiles, signals] = await Promise.all([loadSpeedTiles(drive.gps, new URL('speed/', site)), loadSignals(drive.gps, new URL('signals/', site))]);
    }
    drive.report = buildReport({ ...drive.samples, engine: samples.engine, gps: drive.gps, imu: drive.imu, signal: drive.signal, speedTiles, signals }, { durationSec: drive.durationSec });
    if (drive.verdicts) drive.report = applyFeedback(drive.report, drive.verdicts);
    drive.status = 'done';
    await saveDrive(drive);
    await local.set(partKey, null);
    if (alive) go(`#/drive/${id}`);
  } catch (e) {
    console.error(e);
    reportError(e, 'checking');
    if (!alive) return;
    const err = root.querySelector('#err');
    err.hidden = false; err.textContent = t('Something went wrong: {msg}', { msg: e.message });
  }
};

screens.sample = async () => screens.drive('sample', await loadSampleDrive());

screens.drive = async (id, sample = null) => {
  const mine = visit;
  const drive = sample || await getDrive(id);
  if (!drive) return go('#/');
  if (drive.status !== 'done') return go(`#/analyse/${id}`);
  const consent = sample ? !!(await local.get('consent')) : true;
  const rep = drive.report;
  const all = sample ? [drive] : (await listDrives()).filter((d) => d.status === 'done');
  const prev = all.filter((d) => d.createdAt < drive.createdAt)[0];
  const fixes = rep.fixes;
  const canWatch = !drive.remoteOnly && !sample;
  const bad = rep.events.filter((e) => !e.ok).length;
  const mock = drive.mode === 'mock' ? mockVerdict(rep, drive.durationSec) : null;
  const fresh = sample ? [] : newBadgesFor(drive, all);
  const fixedNow = drive.remoteOnly || sample ? [] : spotsFixedBy(drive, all);
  const tester = !drive.remoteOnly && !sample && !!(await local.get('tester'));
  stillHere(mine);
  const root = render(`
    ${topBar(consent ? '#/' : '#/welcome', '')}
    <p class="eyebrow" style="margin-top:-8px">${sample ? `${t('Sample drive')} · ` : ''}${mock ? `${t('Mock G2 test')} · ` : ''}${esc(driveMeta(drive))}</p>
    ${sample ? `<p class="note">${t('This is a sample drive, so you can see what Dryv shows after you park. On your own drives, tap Watch to see those 5 seconds from the road and from you, side by side.')}</p>` : ''}
    ${mock ? mockCard(mock, drive, canWatch) : `
    <div class="score-row">
      <div class="score-stage" data-tilt="14" style="view-transition-name:score-${esc(drive.id)}">${slab(`<span class="score-num${rep.score >= 100 ? ' wide' : ''}">${rep.score ?? '–'}</span>`, { cls: `score-block ${rep.score == null ? 'none' : ''}`, layers: 10 })}</div>
      <p class="score-note">${scoreNote(rep.score, prev?.report?.score ?? null)}</p>
    </div>`}
    ${fixedNow.map((sp) => `<a class="card link new-badge fixed-it" href="#/progress"><span class="badge-ic on" aria-hidden="true">${I.check}</span><div class="grow"><p class="eyebrow">${t('Fixed it')}</p><h3>${esc(skillShort(sp.skill))}</h3><p class="muted small">${t('Right twice in a row at a corner you used to miss.')}</p></div>${I.chev}</a>`).join('')}
    ${fresh.map((b) => `<a class="card link new-badge" href="#/progress">${badgeIcon(b.id, true)}<div class="grow"><p class="eyebrow">${t('New badge')}</p><h3>${esc(t(b.title))}</h3></div>${I.chev}</a>`).join('')}
    ${rep.score == null && !mock ? `<p class="muted">${rep.hasDriver ? t('No turns, lane changes or stop signs were found on this drive. Try a route with a few stop signs and turns.') : t('No turns or stop signs were found on this drive. Try a route with a few stop signs and turns.')}</p>` : ''}
    ${!rep.hasDriver ? `<p class="note">${t("This drive had no video of you, so shoulder checks weren't checked.")}</p>` : ''}
    ${fixes.length ? `
      <h2>${[null, t('One thing to work on'), t('Two things to work on'), t('Three things to work on')][fixes.length]}</h2>
      <div class="list">${fixes.map((f, i) => `
        <div class="card fix">
          <span class="num">${i + 1}</span>
          <div class="body">
            <h3>${esc(t(f.title))}</h3>
            <p class="muted">${esc(fixSummary(f, rep))} ${esc(t(f.why))}</p>
            ${canWatch ? `<button class="secondary watch" data-go="#/replay/${esc(drive.id)}/${i}">${I.play} ${t('Watch 5 seconds')}</button>` : ''}
          </div>
        </div>`).join('')}
      </div>` : rep.score != null ? `<div class="good"><h3>${t('Nothing to fix on this drive.')}</h3></div>` : ''}
    ${wentWell(rep)}
    ${drive.remoteOnly ? `<p class="muted small">${t('Replays are on the phone that recorded this drive.')}</p>` : ''}
    ${rep.events.length ? `
      <details class="more card" style="padding:6px 18px">
        <summary>${bad ? t('Every moment checked ({n}, {bad} to look at)', { n: rep.events.length, bad }) : t('Every moment checked ({n})', { n: rep.events.length })}</summary>
        <div>${rep.events.map((e) => `
          <div class="event ${e.ok ? 'ok' : 'bad'}">
            <span class="when">${fmtClock(e.t)}</span>
            <div class="grow" style="flex:1;min-width:0"><div class="title" style="font-weight:600">${esc(eventTitle(e))}</div><div class="muted small">${esc(eventDetail(e))}</div></div>
            ${canWatch ? `<button class="soft watch-sm" data-go="#/replay/${esc(drive.id)}/e${e.id}">${t('Watch')}</button>` : ''}
          </div>`).join('')}
        </div>
      </details>` : ''}
    ${rep.dismissed?.length ? `
      <details class="more card" style="padding:6px 18px">
        <summary>${t('Marked wrong by you ({n})', { n: rep.dismissed.length })}</summary>
        <p class="muted small">${t('These moments are left out of your score. Open one to put it back.')}</p>
        <div>${rep.dismissed.map((e) => `
          <div class="event">
            <span class="when">${fmtClock(e.t)}</span>
            <div class="grow" style="flex:1;min-width:0"><div class="title" style="font-weight:600">${esc(eventTitle(e))}</div></div>
            ${canWatch ? `<button class="soft watch-sm" data-go="#/replay/${esc(drive.id)}/e${e.id}">${t('Watch')}</button>` : ''}
          </div>`).join('')}
        </div>
      </details>` : ''}
    ${tester ? testerCard(drive) : ''}
    <div class="spacer"></div>
    ${sample ? `<button class="primary full" data-go="${consent ? '#/setup' : '#/welcome'}">${consent ? `${I.play} ${t('Start a drive')}` : t('Continue')}</button>` : `
    <button class="primary full" data-go="#/readiness">${t('See G2 readiness')}</button>
    <button class="ghost danger" id="del">${t('Delete this drive')}</button>`}
  `);
  wireCommon(root);
  if (tester) wireTester(root, drive);
  if (sample) return;
  root.querySelector('#del').onclick = async () => {
    if (!confirm(t("Delete this drive and its videos? This can't be undone."))) return;
    await deleteDrive(drive.id);
    toast(t('Drive deleted'));
    go('#/');
  };
};

screens.replay = async (id, which) => {
  const mine = visit;
  const drive = await local.getDrive(id);
  const videos = drive && await local.getVideos(id);
  if (!drive || !videos?.road) { toast(t("The video for this drive isn't on this phone.")); return go(`#/drive/${id}`); }
  const rep = drive.report;
  // Either a fix (0..2) or one event ("e12").
  let ev, fix, fixIndex = null;
  if (String(which).startsWith('e')) {
    const eid = Number(String(which).slice(1));
    ev = rep.events.find((e) => e.id === eid) || rep.dismissed?.find((e) => e.id === eid);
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
  const isCheck = ev.kind ? ev.kind === 'turn' || ev.kind === 'lane' : ev.skill !== 'stop';
  const n = rep.fixes.length;
  const title = fixIndex != null ? t('Fix {i} of {n} · at {time}', { i: fixIndex + 1, n, time: fmtClock(ev.t) }) : t('At {time}', { time: fmtClock(ev.t) });
  stillHere(mine);
  const root = render(`
    ${topBar(`#/drive/${id}`, esc(title))}
    <div class="replay-videos">
      <div class="preview road"><video id="rv" muted playsinline></video><span class="label">${t('Road')}</span><span class="tag right" id="kmh" hidden></span></div>
      ${videos.driver ? `<div class="preview driver"><video id="dv" muted playsinline></video><span class="label">${t('You')}</span><span class="tag right" id="head">${t('Head: facing forward')}</span></div>` : ''}
    </div>
    <div class="timeline">
      <button class="play" id="play" aria-label="${t('Play')}">${I.play}</button>
      <div class="track-wrap">
        <div class="track-label"><span>${trackLabel(ev)}</span><span>${isCheck ? t('Blue = head turned') : ''}</span></div>
        <div class="track" id="track">
          ${heads.map((h) => `<div class="head" style="left:${pct(h.start)};width:calc(${pct(h.end)} - ${pct(h.start)} + 4px)"></div>`).join('')}
          <div class="mark" style="left:${pct(ev.t)}"></div>
          <div class="pos" id="pos" style="left:0"></div>
        </div>
      </div>
    </div>
    <div class="stack" style="gap:8px">
      <h2>${esc(ev.ok || !fix ? eventTitle(ev) : t(fix.title))}</h2>
      <p class="muted">${esc(eventDetail(ev))} ${ev.ok ? '' : esc(fix ? t(fix.why) : '')}</p>
    </div>
    ${!ev.ok && fix && ev.verdict !== 'wrong' ? `<div class="tip"><strong>${t('Next time:')}</strong> ${esc(t(fix.tip))}</div>` : ''}
    <div class="card ask" id="ask">${askHTML(ev.verdict)}</div>
    <div class="spacer"></div>
    ${fixIndex != null && n > 1 ? `
      <div class="row">
        <button class="secondary grow" ${fixIndex === 0 ? 'disabled' : ''} data-go="#/replay/${id}/${fixIndex - 1}">${t('Previous')}</button>
        <button class="primary grow" style="min-height:52px;font-size:16px" ${fixIndex >= n - 1 ? 'disabled' : ''} data-go="#/replay/${id}/${fixIndex + 1}">${t('Next fix')}</button>
      </div>` : `<button class="primary full" data-go="#/drive/${id}">${t('Back to summary')}</button>`}
  `);
  wireCommon(root);
  wireAsk(root, drive, ev.id);
  const { openVideo } = await import('./lib/engine.js');
  const { seekSure } = await import('./lib/frames.js');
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
    const now = rv.currentTime; // not `t`: that's the translator
    pos.style.left = pct(now);
    const k = speedNear(now);
    if (k != null) { kmhEl.hidden = false; kmhEl.textContent = t('{n} km/h', { n: Math.round(k) }); }
    if (headEl) {
      const s = yawAt(now);
      const turned = heads.some((h) => now >= h.start - 0.15 && now <= h.end + 0.15);
      headEl.textContent = turned ? t('Head: shoulder check') : s?.yaw == null ? t('Head: out of view') : t('Head: facing forward');
    }
    if (now >= to) { stop(); return; }
    if (playing) raf = requestAnimationFrame(update);
  };
  const stop = () => { playing = false; rv.pause(); dv?.pause(); cancelAnimationFrame(raf); playBtn.innerHTML = I.play; playBtn.setAttribute('aria-label', t('Play')); };
  const play = async () => {
    if (rv.currentTime >= to - 0.05 || rv.currentTime < from) {
      await Promise.all([seekSure(rv, from), dv ? seekSure(dv, Math.max(0, from - offset)) : null]);
    }
    playing = true; playBtn.innerHTML = I.pause; playBtn.setAttribute('aria-label', t('Pause'));
    await Promise.all([rv.play(), dv?.play()]).catch(() => {});
    raf = requestAnimationFrame(update);
  };
  playBtn.onclick = () => (playing ? stop() : play());
  await Promise.all([seekSure(rv, from), dv ? seekSure(dv, Math.max(0, from - offset)) : null]);
  update();
  onLeave(() => { stop(); URL.revokeObjectURL(rv.src); if (dv) URL.revokeObjectURL(dv.src); });
  play();
};

// --- tester mode (Settings): checking Dryv on real drives --------------------------
function testerCard(drive) {
  const rep = drive.report;
  const all = [...rep.events, ...(rep.dismissed || [])];
  const answered = all.filter((e) => drive.verdicts?.[e.id]).length;
  const missed = drive.missed || [];
  const kindName = (k) => t(MISSED_KINDS.find((m) => m.skill === k)?.label || 'Something else');
  return `
    <div class="card stack tester-card">
      <p class="eyebrow">${t('Tester mode')}</p>
      <p class="muted small">${t('Open each moment with Watch and answer "Did Dryv get this right?". Add anything Dryv missed. Then download the numbers (never video) for the accuracy report.')}</p>
      <p><strong>${t('{a} of {n} moments answered', { a: answered, n: all.length })}</strong></p>
      ${missed.length ? `<div class="list">${missed.map((m, i) => `
        <div class="event bad"><span class="when">${fmtClock(m.t)}</span><div class="grow" style="flex:1">${esc(kindName(m.skill))}</div><button class="soft watch-sm" data-unmiss="${i}">${t('Remove')}</button></div>`).join('')}</div>` : ''}
      <details><summary>${t('Add a moment Dryv missed')}</summary>
        <div class="stack" style="gap:10px;margin-top:10px">
          <label class="field">${t('When (minutes:seconds into the drive)')}<input id="mt" placeholder="4:05" inputmode="numeric" autocomplete="off"></label>
          <label class="field">${t('What happened')}<select id="mk">${MISSED_KINDS.map((m) => `<option value="${m.skill}">${esc(t(m.label))}</option>`).join('')}</select></label>
          <p class="error" id="merr" hidden></p>
          <button class="secondary" id="madd">${t('Add')}</button>
        </div>
      </details>
      <button class="secondary" id="dl">${I.share} ${t("Download this drive's data")}</button>
    </div>`;
}
function wireTester(root, drive) {
  const redraw = () => { leave(); screens.drive(drive.id); };
  root.querySelector('#madd')?.addEventListener('click', async () => {
    const at = parseClock(root.querySelector('#mt').value);
    const err = root.querySelector('#merr');
    if (at == null || (drive.durationSec && at > drive.durationSec)) { err.hidden = false; err.textContent = t('Type a time in the drive, like 4:05.'); return; }
    drive.missed = [...(drive.missed || []), { t: at, skill: root.querySelector('#mk').value }].sort((a, b) => a.t - b.t);
    await saveDrive(drive);
    redraw();
  });
  root.querySelectorAll('[data-unmiss]').forEach((b) => b.onclick = async () => {
    drive.missed = (drive.missed || []).filter((_, i) => i !== Number(b.dataset.unmiss));
    await saveDrive(drive);
    redraw();
  });
  root.querySelector('#dl')?.addEventListener('click', async () => {
    const full = (await local.getDrive(drive.id)) || drive;
    const name = `dryv-drive-${new Date(full.createdAt).toISOString().slice(0, 16).replace(/[T:]/g, '-')}.json`;
    const text = JSON.stringify(driveExport(full, { version: APP_VERSION }));
    if (isNativeApp()) try { await dualCamera().shareText({ name, text }); return; } catch { /* not on this phone: share from the web view */ }
    const file = new File([text], name, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
    } catch (e) { if (e?.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });
}

// "Did Dryv get this right?" under every replay. A "no" takes the moment out
// of the score, fixes, readiness and streaks (coach.applyFeedback); it can be undone.
function askHTML(verdict) {
  if (verdict === 'wrong') return `<p><strong>${t('Thanks. This moment is left out of your score.')}</strong></p><button class="soft" data-verdict="">${t('Undo')}</button>`;
  if (verdict === 'right') return `<p><strong>${t('Thanks. Your answer helps Dryv get better.')}</strong></p><button class="soft" data-verdict="">${t('Undo')}</button>`;
  return `<p><strong>${t('Did Dryv get this right?')}</strong></p>
    <div class="row"><button class="secondary grow" data-verdict="right">${t('Yes')}</button><button class="secondary grow" data-verdict="wrong">${t('No, Dryv got it wrong')}</button></div>`;
}
function wireAsk(root, drive, eventId) {
  const box = root.querySelector('#ask');
  box?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-verdict]');
    if (!b) return;
    const v = b.dataset.verdict || null;
    await setVerdict(drive, eventId, v);
    box.innerHTML = askHTML(v);
    haptic(15);
  });
}
async function setVerdict(drive, eventId, verdict) {
  const verdicts = { ...(drive.verdicts || {}) };
  if (verdict) verdicts[eventId] = verdict; else delete verdicts[eventId];
  drive.verdicts = verdicts;
  drive.report = applyFeedback(drive.report, verdicts);
  drive.synced = false;
  await saveDrive(drive);
}

screens.readiness = async () => {
  const done = (await listDrives()).filter((d) => d.status === 'done');
  const r = readiness(done);
  const verdict = readyVerdict(done, r);
  const label = { ready: t('Ready'), practise: t('Practise'), 'not-seen': t('Not seen yet'), 'not-checked': t('Not checked yet') };
  const root = render(`
    ${topBar('history', '')}
    <div class="stack" style="gap:10px;margin-top:-8px">
      <p class="eyebrow">${t('G2 road test readiness')}</p>
      ${r.percent == null ? `<h1>${t('No drives yet')}</h1>` : `<div class="big-pct">${r.percent}%</div>`}
      <div class="bar"><div id="fill" style="width:0"></div></div>
      <p class="muted">${r.drivesUsed ? (r.drivesUsed === 1 ? t('Based on your last drive, checked against what the examiner marks on the Ontario G2 test. The percentage covers the {n} skills the coach can check today.', { n: r.measuredCount }) : t('Based on your last {d} drives, checked against what the examiner marks on the Ontario G2 test. The percentage covers the {n} skills the coach can check today.', { d: r.drivesUsed, n: r.measuredCount })) : t('Do a drive and your readiness will show here.')}</p>
    </div>
    ${verdictCard(verdict, done.length)}
    <div class="card checklist">
      ${r.items.map((i) => `
        <div class="check-item">
          <span class="dot ${i.status}"></span>
          <span style="flex:1">${esc(t(i.label))}${i.total ? `<br><span class="muted small">${t('{ok} of {n} done right', { ok: i.total - i.missed, n: i.total })}</span>` : ''}</span>
          <span class="chip ${i.status}">${label[i.status]}</span>
        </div>`).join('')}
    </div>
    <p class="muted small">${t('"Not checked yet" items are on the test but the coach can\'t judge them from video yet. Practise them with a supervising driver. Freeway driving is on the G test, not the G2.')}</p>
    <p class="muted small">${t('Curves, intersections, three-point turns, roadside stops, residential streets and business areas count toward your readiness once the coach has seen them on a drive. Street types and traffic lights come from OpenStreetMap.')}</p>
  `);
  wireCommon(root);
  requestAnimationFrame(() => requestAnimationFrame(() => { root.querySelector('#fill').style.width = `${r.percent ?? 0}%`; }));
};

screens.drives = async () => {
  const drives = await listDrives();
  const root = render(`
    ${topBar('#/', t('All drives'))}
    ${drives.length ? `<div class="list">${drives.map((d) => `
      <a class="card link" data-tilt="5" href="#/${d.status === 'done' ? 'drive' : 'analyse'}/${esc(d.id)}">
        <div class="grow"><h3>${esc(driveMeta(d))}</h3><p class="muted small">${d.status !== 'done' ? t('Not checked yet') : fixCount(d.report.fixes.length)}${d.remoteOnly ? ` · ${t('recorded on another phone')}` : ''}</p></div>
        ${d.status === 'done' ? scoreChip(d) : `<span class="badge-wait">${t('Waiting')}</span>`}${I.chev}
      </a>`).join('')}</div>` : `<p class="muted">${t('No drives yet.')}</p>`}
  `);
  wireCommon(root);
};

screens.settings = async () => {
  const theme = await applyTheme();
  const tester = !!(await local.get('tester'));
  const u = cloud.user();
  let est = null;
  try { est = await navigator.storage?.estimate?.(); } catch { /* ignore */ }
  const root = render(`
    ${topBar('#/', t('Settings'))}
    <div class="card stack">
      <h3>${t('Account')}</h3>
      ${cloud.cloudEnabled
        ? (u ? `<p class="muted">${t('Signed in as {name}', { name: esc(u.email || u.displayName || t('you')) })}</p>${cloud.needsEmailCheck(u) ? `<div class="email-check stack" style="gap:6px"><p class="small"><strong>${t('Confirm your email')}</strong><br><span class="muted">${t('We sent a link to {email}. Tap it to confirm this address is yours. Check your spam folder if you don\'t see it.', { email: esc(u.email) })}</span></p><button class="ghost" id="resend">${t('Send the email again')}</button></div>` : ''}<button class="secondary" id="out">${t('Sign out')}</button><button class="ghost danger" id="delAccount">${t('Delete account')}</button>`
             : `<button class="primary" data-go="#/signin">${t('Sign in')}</button>`)
        : `<p class="muted">${t('This version keeps everything on this phone. Accounts turn on once the app is connected to Google Cloud.')}</p>`}
    </div>
    <div class="card stack">
      <h3>${t('Language')}</h3>
      ${langSelect()}
      <p class="muted small">${t('Coaching tips and the supervising driver brief use this language too.')}</p>
    </div>
    <div class="card stack">
      <h3>${t('Look')}</h3>
      <div class="seg" role="group" aria-label="${t('Theme')}">
        ${['auto', 'light', 'dark'].map((k) => `<button data-theme-btn="${k}" aria-pressed="${k === theme}">${{ auto: t('Match phone'), light: t('Light'), dark: t('Midnight') }[k]}</button>`).join('')}
      </div>
    </div>
    <div class="card stack">
      <h3>${t('Privacy')}</h3>
      <p class="muted small">${est ? t("Drive videos stay on this phone (using about {n} MB). Your scores, mistakes and the drive's measurements (speed, route, head angle, no pictures) are saved to your account so your progress follows you.", { n: Math.round((est.usage || 0) / 1e6) }) : t("Drive videos stay on this phone. Your scores, mistakes and the drive's measurements (speed, route, head angle, no pictures) are saved to your account so your progress follows you.")}</p>
    </div>
    ${isNativeApp() ? '' : `
    <div class="card stack">
      <h3>${t('Get the app')}</h3>
      <p class="muted small">${isInstalled() ? t('Dryv is on your home screen.') : t('Put Dryv on your home screen. It opens like an app and works with no signal.')}</p>
      <a class="ghost" href="${legalHref('get')}">${t('How to install Dryv')}</a>
    </div>`}
    <div class="card stack">
      <h3>${t('Legal')}</h3>
      <a class="ghost" href="${legalHref('privacy')}">${t('Privacy Policy')}</a>
      <a class="ghost" href="${legalHref('terms')}">${t('Terms of Use')}</a>
      <a class="ghost" href="${legalHref('safety')}">${t('Driving safety')}</a>
      <a class="ghost" href="${legalHref('support')}">${t('Help and contact')}</a>
      <a class="ghost" href="#/sample">${t('See a sample drive')}</a>
      ${notOfficialLine()}
    </div>
    <div class="card stack">
      <h3>${t('For testing')}</h3>
      <label class="switch-row"><span class="grow"><strong>${t('Tester mode')}</strong><br><span class="muted small">${t('For checking Dryv on real drives: note what it missed on each drive and download the numbers (never video).')}</span></span>
        <input type="checkbox" id="tester" ${tester ? 'checked' : ''}></label>
      ${isNativeApp() ? '' : `<a class="ghost" href="./lab/">${t('Open the camera test lab')}</a>`}
    </div>
  `);
  wireCommon(root);
  wireLangSelect(root, () => { leave(); screens.settings(); });
  root.querySelectorAll('[data-theme-btn]').forEach((b) => b.onclick = async () => { await local.set('theme', b.dataset.themeBtn); screens.settings(); });
  root.querySelector('#out')?.addEventListener('click', async () => { const uid = cloud.user()?.uid; await cloud.signOutUser(); await forgetSynced(uid); go('#/signin'); });
  root.querySelector('#delAccount')?.addEventListener('click', deleteAccountFlow);
  root.querySelector('#resend')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await cloud.sendVerification(lang().code); toast(t('Sent. Check your inbox.')); }
    catch (err) { toast(String(err?.code || '').includes('too-many-requests') ? t('Already sent. Wait a few minutes before asking again.') : t("Couldn't send the email. Check your connection and try again.")); }
  });
  // Once the link has been tapped, take the reminder away.
  if (u && cloud.needsEmailCheck(u)) {
    const here = location.hash;
    cloud.refreshUser().then((ok) => { if (ok && location.hash === here) { quiet = here; screens.settings().finally(() => { quiet = null; }); } }).catch(() => {});
  }
  root.querySelector('#tester')?.addEventListener('change', async (e) => { await local.set('tester', e.target.checked); toast(e.target.checked ? t('Tester mode is on') : t('Tester mode is off')); });
};

// Deletes the account and everything synced to it. Firebase needs a recent
// sign-in for this, so check that before deleting anything.
async function deleteAccountFlow() {
  const u = cloud.user();
  if (!u) return;
  if (!confirm(t("Delete your account and all the drive results saved to it? This can't be undone."))) return;
  if (!cloud.signedInRecently()) {
    alert(t('For your security, sign in again, then go to Settings and tap Delete account.'));
    await cloud.signOutUser();
    return go('#/signin');
  }
  const uid = u.uid;
  const alsoPhone = confirm(t('Also delete the drives and videos on this phone? Tap Cancel to keep them on this phone.'));
  try {
    await cloud.deleteAccount();
    await forgetSynced(uid);
  } catch (e) {
    console.error(e);
    if (String(e?.code || '').includes('requires-recent-login')) {
      alert(t('For your security, sign in again, then go to Settings and tap Delete account.'));
      try { await cloud.signOutUser(); } catch { /* already out */ }
      return go('#/signin');
    }
    return toast(t("Couldn't delete your account. Check your connection and try again."));
  }
  if (alsoPhone) {
    for (const d of await local.listDrives()) if (d.owner === uid) await local.deleteDrive(d.id);
  }
  toast(t('Your account was deleted.'));
  go('#/signin');
}

// --- coaching text, in the chosen language ---------------------------------------
// Reports are saved in English; these rebuild the words from the numbers so a
// drive reads correctly in whatever language is picked later.
const fixCount = (n) => (n === 0 ? t('Nothing to fix') : n === 1 ? t('1 thing to work on') : t('{n} things to work on', { n }));

function fixSummary(f, rep) {
  if (f.total == null) return f.summary; // drives checked before this version
  if (f.skill === 'following') return t('Too close to the car ahead {n} times.', { n: f.missed });
  if (f.skill === 'eyes') return t('Eyes down for 2 s or more {n} times.', { n: f.missed });
  if (f.skill === 'speed') return t('Over the limit {n} times.', { n: f.missed });
  if (f.skill === 'braking') return t('Hard stops: {n}.', { n: f.missed });
  if (f.skill === 'curve') return t('Too fast in {m} of {n} curves.', { m: f.missed, n: f.total });
  if (f.skill === 'threepoint') return t('No look around in {m} of {n} three-point turns.', { m: f.missed, n: f.total });
  if (f.skill === 'intersection') return t('No look left and right at {m} of {n} intersections.', { m: f.missed, n: f.total });
  const label = { 'check-lane': t('Lane changes'), 'check-turn': t('Turns'), stop: t('Stop signs'), mirror: t('Mirror checks'), signal: t('Signals') }[f.skill];
  let s = t('{label}: missed {m} of {n}.', { label, m: f.missed, n: f.total });
  if (f.skill === 'stop' && f.maxKmh != null) s += ` ${t('Rolled through at up to {n} km/h.', { n: f.maxKmh })}`;
  return s;
}

function wentWell(rep) {
  const good = Object.entries(rep.counts || {}).filter(([, c]) => c.total && !c.missed);
  if (!good.length) return '';
  const name = { 'check-lane': t('shoulder checks on lane changes'), 'check-turn': t('shoulder checks on turns'), stop: t('full stops at stop signs'),
    mirror: t('mirror checks'), signal: t('signals'), following: t('a safe gap'), eyes: t('eyes on the road'), speed: t('speed limits'), braking: t('smooth braking'),
    curve: t('curves'), threepoint: t('three-point turns'), intersection: t('intersections'), roadside: t('roadside stops'), residential: t('residential streets'), business: t('business areas') };
  return `<p class="muted">${esc(t('Went well: {list}.', { list: good.map(([k, c]) => `${name[k]} (${c.total}/${c.total})`).join(', ') }))}</p>`;
}

function trackLabel(e) {
  const k = e.kind || (e.skill === 'stop' ? 'stop' : e.skill === 'check-turn' ? 'turn' : 'lane');
  return { turn: t('Turn'), lane: t('Lane change'), stop: t('Stop sign'), following: t('Following distance'), eyes: t('Eyes on the road'), speed: t('Speed limits'), braking: t('Smooth braking'),
    curve: t('Curves'), threepoint: t('Three-point turn'), roadside: t('Roadside stop'), intersection: t('Through intersections') }[k] || '';
}

function eventTitle(e) {
  if (e.kind === 'following') return t('Following too closely');
  if (e.kind === 'eyes') return t('Eyes off the road');
  if (e.kind === 'speed') return t('Over the speed limit');
  if (e.kind === 'braking') return t('Hard braking');
  if (e.kind === 'curve') return e.ok ? t('Curve: steady speed') : t('Curve: too fast');
  if (e.kind === 'threepoint') return e.ok ? t('Three-point turn: looked around') : t('Three-point turn: no look around');
  if (e.kind === 'roadside') return e.ok ? t('Roadside stop: done right') : t('Roadside stop: a step missed');
  if (e.kind === 'intersection') return e.ok ? t('Intersection: looked both ways') : t('Intersection: no look left and right');
  if (e.skill === 'stop') return e.ok ? t('Stop sign: full stop') : t('Stop sign: rolling stop');
  if (!e.kind) return e.title;
  const what = e.kind === 'turn'
    ? (e.direction === 'left' ? t('Left turn') : e.direction === 'right' ? t('Right turn') : t('Turn'))
    : (e.direction === 'left' ? t('Lane change left') : e.direction === 'right' ? t('Lane change right') : t('Lane change'));
  if (e.parts) {
    // full capture engine: one event checks shoulder, mirror and signal
    if (e.ok) return `${what}: ${t('all checks seen')}`;
    const miss = { 'check-turn': t('no shoulder check'), 'check-lane': t('no shoulder check'), mirror: t('no mirror check'), signal: t('no signal') };
    return `${what}: ${e.parts.filter((p) => !p.ok).map((p) => miss[p.skill]).join(', ')}`;
  }
  return `${what}: ${e.ok ? t('shoulder check seen') : t('no shoulder check')}`;
}

function eventDetail(e) {
  if (e.skill === 'stop') {
    if (e.ok) return e.stoppedFor != null ? t('Stopped for about {n} s.', { n: e.stoppedFor }) : e.detail;
    return e.kmh != null ? t('Rolled through at {n} km/h.', { n: e.kmh }) : t('The car kept moving past the sign.');
  }
  if (!e.kind) return e.detail;
  if (e.kind === 'following') return t('About {n} s behind the car ahead. Aim for at least 2 s.', { n: e.gap });
  if (e.kind === 'eyes') return t('Looked down for {n} s while moving.', { n: e.durSec });
  if (e.kind === 'speed') return t('Up to {kmh} km/h in a {limit} km/h zone.', { kmh: e.kmh, limit: e.limit }) + ' (© OpenStreetMap)';
  if (e.kind === 'braking') return t('Slowed at {g} g. Look further ahead and brake earlier and more gently.', { g: e.g });
  if (e.kind === 'curve') return e.ok ? t('Took the curve at up to {n} km/h.', { n: e.kmh }) : t('Up to {n} km/h in the curve, pulling {g} g sideways.', { n: e.kmh, g: e.g });
  if (e.kind === 'threepoint') return e.ok ? t('Looked around before every move ({n} moves).', { n: e.moves }) : t('No look around before one of the moves.');
  if (e.kind === 'roadside') return e.ok ? t('Signalled in and out, and checked before pulling back out.') : t('Missed a signal or shoulder check pulling in or out.');
  if (e.kind === 'intersection') return e.ok ? t('Looked left and right before going through.') : t('Went through the lights without looking left and right.');
  if (e.parts) {
    const bits = [];
    for (const p of e.parts) {
      if (p.skill === 'mirror') bits.push(p.ok ? t('Mirror check at {time}.', { time: fmtClock(e.mirrorAt ?? e.t) }) : t('No mirror glance in the 10 seconds before.'));
      else if (p.skill === 'signal') bits.push(p.ok ? (e.signalLate ? t('Signal on, but late.') : t('Signal on in time.')) : t('No signal heard before you moved.'));
      else bits.push(p.ok ? t('You turned your head at {time}.', { time: fmtClock(e.checkAt ?? e.t) }) : t('No head turn in the 5 seconds before.'));
    }
    return bits.join(' ');
  }
  return e.ok ? (e.checkAt != null ? t('You turned your head at {time}.', { time: fmtClock(e.checkAt) }) : e.detail) : t('No head turn in the 5 seconds before.');
}

function readyLine(r) {
  if (r.percent == null) return t('Do your first drive to see where you stand.');
  if (!r.weakest) return t('Everything the coach checks looks test-ready. Keep it up.');
  if (r.weakest.status === 'not-seen') return t("{skill} haven't come up yet. Try a route that has some.", { skill: t(r.weakest.label) });
  return t('{skill} are holding you back. Focus on those next drive.', { skill: t(r.weakest.label) });
}

// --- practice: mock test, streaks, badges, trouble spots, supervisor brief ---------
function scoreChip(d, named = false) {
  if (d.mode === 'mock') {
    const v = mockVerdict(d.report, d.durationSec).result;
    return `<span class="mock-chip ${v}">${esc({ pass: t('Mock: Pass'), fail: t('Mock: Fail'), incomplete: t('Mock: Too short') }[v])}</span>`;
  }
  return `<span class="drive-score"${named ? ` style="view-transition-name:score-${esc(d.id)}"` : ''}>${d.report.score ?? '–'}</span>`;
}

const skillShort = (k) => ({ 'check-turn': t('Shoulder check on a turn'), 'check-lane': t('Shoulder check on a lane change'), stop: t('Full stop at a stop sign'),
  curve: t('Steady speed in a curve'), threepoint: t('Look around in a three-point turn'), intersection: t('Look both ways at an intersection') }[k]);
const verdictWord = (v) => ({ pass: t('Pass'), fail: t('Fail'), incomplete: t('Not enough to grade') }[v]);
const marksText = (n) => (n === 0 ? t('No marks') : n === 1 ? t('1 mark') : t('{n} marks', { n }));

function mockCard(v, drive, canWatch) {
  const head = verdictWord(v.result);
  const why = v.result === 'pass'
    ? t('No rolling stops, and no more than 2 missed shoulder checks.')
    : v.result === 'incomplete'
      ? t("Drive at least {n} minutes with turns and stop signs so there's enough to grade.", { n: MOCK.minSeconds / 60 })
      : v.reasons.map((r) => (r.key === 'rolling' ? (r.n === 1 ? t('A rolling stop.') : t('{n} rolling stops.', { n: r.n })) : t('{n} missed shoulder checks.', { n: r.n }))).join(' ');
  return `
    <div class="mock-card card ${v.result}">
      <div class="mock-head">
        <span class="mock-verdict">${esc(head)}</span>
        <span class="muted small">${marksText(v.marks)}</span>
      </div>
      <p>${esc(why)}</p>
      <div class="mock-rows">${v.rows.map((r) => `
        <div class="mock-row">
          <span class="grow">${esc(t(r.label))}<br><span class="muted small">${r.total ? t('{ok} of {n} done right', { ok: r.total - r.marks, n: r.total }) : t('None on this drive')}</span></span>
          ${r.marks && canWatch ? `<button class="soft watch-sm" data-go="#/replay/${esc(drive.id)}/e${r.markIds[0]}">${I.play} ${t('Watch')}</button>` : ''}
          <span class="chip ${r.marks ? 'practise' : r.total ? 'ready' : 'not-seen'}">${r.marks ? marksText(r.marks) : r.total ? t('No marks') : '–'}</span>
        </div>`).join('')}
      </div>
    </div>
    <p class="muted small">${t("This is Dryv's practice rule, not the official marking sheet. A rolling stop fails, and so do 3 or more missed shoulder checks. The real test also has parallel parking, which the coach can't grade yet. Roadside stops and three-point turns show on your readiness checklist when the coach sees them.")}</p>`;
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
  if (days < 0) return t('Your test date has passed. Update it in Progress.');
  if (days === 0) return t('Your G2 test is today. Good luck!');
  return days === 1 ? t('G2 test tomorrow') : t('G2 test in {n} days', { n: days });
}

// Home's one coaching card: what to work on next drive, from your own evidence.
function focusCard(done, r, test) {
  const f = todaysFocus(done, r, { centre: test, daysToTest: daysUntil(test.date) });
  if (!f) return progressCard(done, test);
  const name = (k) => skillShort(k) || t(r.items.find((i) => i.skill === k)?.label || '');
  const title = f.kind === 'mock' ? t('Do a mock G2 test') : name(f.skill);
  const why = f.kind === 'spot' ? (f.spots === 1 ? t('You keep missing this at one corner. Drive past it again.') : t('You keep missing this at {n} corners. Drive past them again.', { n: f.spots }))
    : f.kind === 'skill' ? t('Your weakest skill on recent drives.')
      : f.kind === 'mock' ? t("Your test is close and you haven't passed a mock yet.")
        : t("The coach hasn't seen this yet. Pick a route that has it.");
  return `
    <a class="card link focus-card" data-tilt="5" href="${f.kind === 'mock' ? '#/setup/mock' : '#/progress'}">
      <span class="ic-soft">${I.flag}</span>
      <div class="grow"><p class="eyebrow">${t("Today's focus")}</p><h3>${esc(title)}</h3><p class="muted small">${esc(why)}</p></div>
      ${I.chev}
    </a>`;
}

function tryCard() {
  return `
    <a class="card link focus-card" data-tilt="5" href="#/try">
      <span class="ic-soft">${I.eye}</span>
      <div class="grow"><h3>${t('Try the 10-second shoulder check')}</h3><p class="muted small">${t('See the coach spot your head turn, live. Nothing is recorded.')}</p></div>
      ${I.chev}
    </a>`;
}

function verdictCard(v, drives) {
  if (!drives) return '';
  const line = {
    percent: (i) => t('Readiness at {n}% or more (now {now}%)', { n: READY_RULES.percent, now: i.value ?? 0 }),
    mocks: (i) => t('Pass {n} mock tests in a row (now {now})', { n: READY_RULES.mocksInARow, now: i.value }),
    spots: (i) => (i.value ? t('No trouble corners left (now {now})', { now: i.value }) : t('No trouble corners left')),
    skills: (i) => (i.value ? t('Every checked skill marked Ready ({now} not yet)', { now: i.value }) : t('Every checked skill marked Ready')),
  };
  return `
    <div class="card verdict ${v.ready ? 'yes' : 'no'}">
      <p class="eyebrow">${t('Ready to take the G2?')}</p>
      <h2>${v.ready ? t('Yes. Everything the coach checks says you are ready.') : t('Not yet. Here is what is left.')}</h2>
      <div class="verdict-rows">${v.items.map((i) => `
        <div class="verdict-row ${i.ok ? 'ok' : ''}"><span class="vr-ic">${i.ok ? I.check : I.dash}</span><span>${esc(line[i.key](i))}</span></div>`).join('')}
      </div>
      <p class="muted small">${t("Dryv's own bar, stricter than one good drive. It can't see everything an examiner sees.")}</p>
    </div>`;
}

function progressCard(done, test) {
  if (!done.length && !test.date) return '';
  const st = skillStreaks(done);
  const bits = [];
  if (st.checks.current >= 2) bits.push(t('{n} shoulder checks in a row', { n: st.checks.current }));
  else if (st.stops.current >= 2) bits.push(t('{n} full stops in a row', { n: st.stops.current }));
  const tl = testLine(test);
  if (tl) bits.push(tl);
  return `
    <a class="card link" data-tilt="5" href="#/progress">
      <div class="grow"><h3>${t('Your progress')}</h3><p class="muted small">${esc(bits.join(' · ') || t('Streaks, badges and trouble spots'))}</p></div>
      ${I.chev}
    </a>`;
}

function supervisorBrief(done, test) {
  const r = readiness(done);
  const st = skillStreaks(done);
  const spots = troubleSpots(done, { centre: test });
  const lastMock = done.find((d) => d.mode === 'mock');
  const lines = [t('Dryv practice update'), ''];
  if (r.percent != null) lines.push(t('G2 readiness: {n}%', { n: r.percent }));
  if (lastMock) {
    const v = mockVerdict(lastMock.report, lastMock.durationSec);
    lines.push(t('Last mock test ({day}): {result}', { day: dayName(lastMock.createdAt), result: verdictWord(v.result) }));
  }
  lines.push(t('Shoulder checks in a row: {n} (best {best})', { n: st.checks.current, best: st.checks.best }));
  lines.push(t('Full stops in a row: {n} (best {best})', { n: st.stops.current, best: st.stops.best }));
  const tl = testLine(test);
  if (tl) lines.push(tl);
  const watch = [];
  const fix = done[0]?.report?.fixes?.[0];
  if (fix) watch.push(fix.total ? t('{skill} (missed {m} of {n} on the last drive)', { skill: t(fix.title), m: fix.missed, n: fix.total }) : t(fix.title));
  for (const s of spots.slice(0, 2)) watch.push(t('{skill} at this spot, missed {m} of {n} times: {link}', { skill: skillShort(s.skill), m: s.missed, n: s.total, link: mapsLink(s) }));
  if (watch.length) { lines.push('', t('Please watch for on the next drive:')); watch.forEach((w, i) => lines.push(`${i + 1}. ${w}`)); }
  lines.push('', t('Videos stay on my phone and are never shared.'));
  return lines.join('\n');
}

screens.progress = async () => {
  const done = (await listDrives()).filter((d) => d.status === 'done');
  const test = (await local.get('test')) || {};
  const st = skillStreaks(done);
  const got = earnedBadges(done);
  const spots = troubleSpots(done, { centre: test });
  const fixed = fixedSpots(done, { centre: test });
  const near = drivesNearCentre(done, test);
  const tl = testLine(test);
  const root = render(`
    ${topBar('#/', t('Progress'))}
    <div class="card stack" id="testCard">
      <div class="row"><span class="ic-soft">${I.flag}</span><div class="grow"><h3>${esc(tl || t('Your G2 test'))}</h3>
        <p class="muted small">${test.centre ? `<bdi>${esc(test.centre)}</bdi>` : t('Add your test date and DriveTest centre.')}${test.lat != null ? ` · ${near === 1 ? t('1 drive within 5 km') : t('{n} drives within 5 km', { n: near })}` : ''}</p></div>
        <button class="secondary small-btn" id="editTest">${test.date || test.centre ? t('Edit') : t('Add')}</button></div>
      <form class="stack" id="testForm" hidden>
        <label class="field">${t('Test date')}<input type="date" id="tDate" value="${esc(test.date || '')}"></label>
        <label class="field">${t('DriveTest centre')}<input type="text" id="tCentre" value="${esc(test.centre || '')}" placeholder="${esc(t('For example: Downsview'))}" maxlength="60"></label>
        <button type="button" class="secondary" id="tHere">${I.pin} ${test.lat != null ? t("Update location: I'm at the centre now") : t("I'm at the centre now: save its location")}</button>
        <p class="muted small" id="tHereMsg">${test.lat != null ? t('Location saved.') : t('Optional. Lets Dryv show how far your trouble spots are from the centre.')} <a href="https://www.drivetest.ca/" target="_blank" rel="noopener">${t('Find DriveTest centres')}</a></p>
        <button class="primary" type="submit">${t('Save')}</button>
      </form>
    </div>

    ${!done.length ? `
    <div class="card stack empty-intro">
      <h3>${t('Your progress builds from your drives')}</h3>
      <p class="muted small">${t('After each drive, the coach counts your shoulder checks and full stops in a row, and remembers any corner you keep missing so you can go back and fix it.')}</p>
      <a class="secondary btn" href="#/try">${I.eye} ${t('Try the 10-second shoulder check')}</a>
    </div>` : `
    <div class="stack" style="gap:10px">
      <p class="eyebrow">${t('Streaks')}</p>
      <div class="streaks">
        <div class="card streak"><span class="streak-n">${st.checks.current}</span><span>${t('shoulder checks in a row')}</span><span class="muted small">${t('Best {n}', { n: st.checks.best })}</span></div>
        <div class="card streak"><span class="streak-n">${st.stops.current}</span><span>${t('full stops in a row')}</span><span class="muted small">${t('Best {n}', { n: st.stops.best })}</span></div>
      </div>
      <p class="muted small">${t('Counted from what the cameras saw, across all your drives. One miss starts it again.')}</p>
    </div>`}

    <div class="stack" style="gap:10px">
      <p class="eyebrow">${t('Trouble spots')}</p>
      ${spots.length ? `<div class="list">${spots.map((s) => `
        <div class="card spot">
          <span class="ic-soft red">${I.pin}</span>
          <div class="grow">
            <h3>${esc(skillShort(s.skill))}</h3>
            <p class="muted small">${t('Missed {m} of {n} times here', { m: s.missed, n: s.total })}${s.fromCentre != null ? ` · ${t('{d} from your test centre', { d: s.fromCentre < 1000 ? t('{n} m', { n: Math.round(s.fromCentre / 10) * 10 }) : t('{n} km', { n: (s.fromCentre / 1000).toFixed(1) }) })}` : ''}</p>
            <div class="row" style="gap:8px;margin-top:8px">
              <a class="soft btn watch-sm" href="${mapsLink(s)}" target="_blank" rel="noopener">${t('Map')}</a>
              ${s.last && !done.find((d) => d.id === s.last.driveId)?.remoteOnly ? `<button class="soft watch-sm" data-go="#/replay/${esc(s.last.driveId)}/e${s.last.eventId}">${I.play} ${t('Watch last time')}</button>` : ''}
            </div>
          </div>
        </div>`).join('')}</div>` : fixed.length ? `<p class="muted">${t('No trouble corners left. You fixed every one you used to miss.')}</p>` : `<p class="muted">${t('No trouble spots. When the same corner trips you up twice, it shows here so you can go back and practise it.')}</p>`}
      ${fixed.length ? `<div class="fixed-list">${fixed.map((s) => `
        <a class="fixed-row" href="${mapsLink(s)}" target="_blank" rel="noopener"><span class="vr-ic">${I.check}</span><span class="grow">${esc(skillShort(s.skill))}<br><span class="muted small">${t('Fixed: right the last 2 times, after {m} misses', { m: s.missed })}</span></span><span class="muted small">${t('Map')}</span></a>`).join('')}</div>` : ''}
    </div>

    <div class="stack" style="gap:10px">
      <p class="eyebrow">${t('Badges · {n} of {total}', { n: got.size, total: BADGES.length })}</p>
      <div class="badges">${BADGES.map((b) => `
        <div class="badge ${got.has(b.id) ? 'on' : ''}">${badgeIcon(b.id, got.has(b.id))}<strong>${esc(t(b.title))}</strong><span class="muted small">${esc(t(b.how))}</span></div>`).join('')}
      </div>
    </div>

    <div class="card stack">
      <h3>${t('Share with your supervising driver')}</h3>
      <p class="muted small">${t('Sends your readiness, streaks and what to watch for on the next drive. No videos.')}</p>
      <button class="secondary" id="share">${I.share} ${t('Share progress')}</button>
    </div>
  `);
  wireCommon(root);
  const form = root.querySelector('#testForm');
  root.querySelector('#editTest').onclick = () => { form.hidden = !form.hidden; };
  let here = test.lat != null ? { lat: test.lat, lng: test.lng } : null;
  root.querySelector('#tHere').onclick = () => {
    const msg = root.querySelector('#tHereMsg');
    if (!navigator.geolocation) { msg.textContent = t('This device has no GPS.'); return; }
    msg.textContent = t('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (p) => { here = { lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }; msg.textContent = t('Location found. Tap Save.'); },
      () => { msg.textContent = t("Couldn't get your location. Allow location for this site and try again."); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    await local.set('test', { date: root.querySelector('#tDate').value || null, centre: root.querySelector('#tCentre').value.trim() || null, lat: here?.lat ?? null, lng: here?.lng ?? null });
    toast(t('Saved'));
    leave(); screens.progress();
  };
  root.querySelector('#share').onclick = async () => {
    const text = supervisorBrief(done, test);
    try {
      if (navigator.share) { await navigator.share({ title: t('Dryv practice update'), text }); return; }
      await navigator.clipboard.writeText(text);
      toast(t('Copied. Paste it into a message.'));
    } catch (err) { if (err?.name !== 'AbortError') toast(t("Couldn't share. Try again.")); }
  };
};

// --- the 10-second shoulder-check test ------------------------------------------------
// The one thing no other driving app can do, shown before the first drive:
// look over each shoulder and watch the coach see it, live. Nothing is recorded.
screens.try = async () => {
  const consent = await local.get('consent');
  const root = render(`
    ${topBar(consent ? '#/' : '#/welcome', t('Shoulder check test'))}
    <div class="try-stage">
      <div class="try-cam"><video id="cam" autoplay muted playsinline></video>
        <div class="try-gauge" id="gauge">${dialSVG({ pct: 0, size: 120, mode: 'major', label: '' })}</div>
      </div>
      <div class="try-sides"><span class="try-side" id="s1">${I.dash}<span>${t('First shoulder')}</span></span><span class="try-side" id="s2">${I.dash}<span>${t('Other shoulder')}</span></span></div>
    </div>
    <h2 id="say" aria-live="polite">${t('Loading the coach (about 4 MB the first time)…')}</h2>
    <p class="muted" id="sub">${t('Hold the phone where it will sit in the car. Nothing is recorded.')}</p>
    <p class="error" id="err" hidden></p>
    <div class="spacer"></div>
    <div class="stack" id="after" hidden style="gap:6px">
      <button class="primary full" data-go="${consent ? '#/setup' : '#/welcome'}">${consent ? `${I.play} ${t('Start a drive')}` : t('Continue')}</button>
      <button class="ghost" id="again">${t('Try again')}</button>
    </div>
  `, { dark: true });
  wireCommon(root);
  const $ = (id) => root.querySelector(id);
  let stream = null, alive = true, timer = null;
  const gauge = followDial($('#gauge svg'));
  onLeave(() => { alive = false; clearTimeout(timer); stream?.getTracks().forEach((tr) => tr.stop()); });
  const words = {
    settle: [t('Look straight ahead.'), t('Hold still for a moment while the coach learns where "ahead" is.')],
    first: [t('Now look over one shoulder.'), t('Like you would before a lane change. Turn your head, not just your eyes.')],
    centre: [t('Good. Eyes back on the road.'), ''],
    second: [t('Now the other shoulder.'), ''],
    done: [t("That's a shoulder check."), t('Dryv looks for this before every turn and lane change, and shows you the 5 seconds whenever you skip one.')],
  };
  try {
    const { readYaw, createTest, loadFaceModel } = await import('./lib/shouldertest.js');
    [stream] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 } }, audio: false }), loadFaceModel()]);
    if (!alive) return stream.getTracks().forEach((tr) => tr.stop());
    const v = $('#cam'); v.srcObject = stream; await v.play().catch(() => {});
    const run = () => {
      const test = createTest();
      let last = '', noFaceSince = Date.now();
      $('#after').hidden = true;
      ['#s1', '#s2'].forEach((id) => { $(id).classList.remove('ok'); $(id).querySelector('svg').outerHTML = I.dash; });
      const tick = async () => {
        if (!alive) return;
        if (v.readyState >= 2) {
          const yaw = await readYaw(v).catch(() => null);
          const st = test.feed(yaw);
          if (yaw != null) noFaceSince = Date.now();
          gauge(st.peak);
          if (st.step !== last) {
            if (['centre', 'done'].includes(st.step)) { haptic(30); const id = st.step === 'centre' ? '#s1' : '#s2'; $(id).classList.add('ok'); $(id).querySelector('svg').outerHTML = I.check; }
            last = st.step;
            $('#say').textContent = words[st.step][0];
            $('#sub').textContent = words[st.step][1];
          }
          if (st.step === 'settle' && Date.now() - noFaceSince > 4000) $('#sub').textContent = t("Can't see your face yet. Move the phone so your whole face is in the picture.");
          if (st.step === 'done') { $('#after').hidden = false; root.classList.add('try-done'); return; }
        }
        timer = setTimeout(tick, 90);
      };
      root.classList.remove('try-done');
      tick();
    };
    $('#again').onclick = run;
    run();
  } catch (e) {
    console.error(e);
    const err = $('#err'); err.hidden = false;
    err.textContent = e?.name === 'NotAllowedError' ? t('Camera access was blocked. Allow the camera for this site in your browser settings, then try again.') : t('Could not open the camera.');
    $('#say').textContent = t('The test needs the front camera.');
  }
};

// --- router ---------------------------------------------------------------------
async function route() {
  routeHash = location.hash;
  visit++;
  leave();
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
  const name = parts[0] || 'home';
  const consent = await local.get('consent');
  const open = ['welcome', 'try', 'sample']; // these record nothing, so anyone can open them
  if (!consent && !open.includes(name)) return go('#/welcome');
  if (cloud.cloudEnabled && !cloud.user() && ![...open, 'signin'].includes(name)) return go('#/signin');
  if (name === 'signin' && cloud.user()) return go('#/');
  const fn = screens[name] || screens.home;
  try { await fn(...parts.slice(1).map(decodeURIComponent)); }
  catch (e) { if (e === STALE || routeHash !== location.hash) return; console.error(e); reportError(e, 'screen'); wireCommon(render(`${topBar('#/', '')}<h2>${t('Something went wrong')}</h2><p class="muted">${esc(e.message)}</p>`)); }
}

async function boot() {
  // A screen that finished loading after the person moved on stops quietly: not an error.
  addEventListener('unhandledrejection', (e) => { if (e.reason === STALE) e.preventDefault(); });
  watchErrors((err, where) => { if (err !== STALE) reportError(err, where); });
  await applyTheme();
  try { await setLang(pickLang(await local.get('lang'), navigator.languages || [navigator.language])); } catch (e) { console.error('Language failed to load', e); }
  const bg = document.getElementById('live-bg');
  if (bg) liveBg = createLiveBg(bg);
  const canvas = document.getElementById('leaves');
  if (canvas) leaves = startLeaves(canvas);
  if (cloud.cloudEnabled) {
    // Never leave the app blank: if sign-in takes longer than 8 seconds (a bad
    // connection, or Google's servers), show the app anyway. The screen
    // redraws on its own once sign-in finishes.
    const slow = new Promise((resolve) => setTimeout(() => resolve('slow'), 8000));
    try { if (await Promise.race([cloud.initCloud(), slow]) === 'slow') console.warn('Sign-in is slow; showing the app anyway'); }
    catch (e) { console.error('Cloud sign-in unavailable', e); }
    // never redraw over a drive being recorded: leaving that screen ends the drive
    cloud.onUser(() => { syncPending(); if (!location.hash.startsWith('#/recording')) route(); });
    syncPending();
  }
  addEventListener('hashchange', () => { movedInApp = true; route(); });
  // Fresh drive results arrived from the account: redraw the lists in place.
  addEventListener('drives-changed', async () => {
    const name = (location.hash.replace(/^#\/?/, '') || '').split('/')[0] || 'home';
    if (!['home', 'drives', 'progress', 'readiness'].includes(name) || routeHash !== location.hash) return;
    if (document.activeElement?.matches?.('input, select, textarea')) return; // don't redraw under someone typing
    quiet = location.hash;
    try { await route(); } finally { quiet = null; }
  });
  wirePresses();
  // A drive that never got finished (the app was closed, the battery died).
  const saved = await rescueDrive(saveDrive);
  if (saved?.resume) history.replaceState(null, '', `#/recording/${saved.resume.active.mode}`);
  else if (saved?.id) toast(t('Your last drive was saved.'));
  // test builds: tester mode is on unless it was switched off
  if (isNativeApp() && (await local.get('tester')) === undefined && (await nativeInfo())?.testFlight) await local.set('tester', true);
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}

window.__coach = { local, buildReport, saveDrive, newId };
boot();
