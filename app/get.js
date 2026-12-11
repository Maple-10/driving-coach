// dryv.ca/get: how to put Dryv on your phone without an app store.
// Shows the steps for the phone you're holding first; the other phone is one tap away.
import { LANGS, pickLang, setLang, t, locale } from './lib/i18n.js';
import { dialSVG, sweepDial } from './lib/brand.js';
import { APK_URL, device, inAppBrowser, isInstalled, latestAndroid, canPrompt, onPromptChange, promptInstall } from './lib/install.js';

const params = new URLSearchParams(location.search);
const theme = params.get('theme');
document.documentElement.dataset.theme = ['light', 'dark', 'auto'].includes(theme) ? theme : 'dark';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = {
  share: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H16"/></svg>',
  add: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>',
  dots: '<svg class="ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="18.5" r="1.8"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12M6 10l6 6 6-6M4 20h16"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  yes: '<svg class="mark yes" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  apple: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.4 12.6c0-2.4 2-3.6 2.1-3.7a4.5 4.5 0 0 0-3.5-1.9c-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8a4.7 4.7 0 0 0-4 2.4c-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8 1.5 0 1.9.8 3.2.8 1.3 0 2.2-1.2 3-2.4a10.5 10.5 0 0 0 1.4-2.8 4.3 4.3 0 0 1-2.6-3.9zM14 5.5A4.3 4.3 0 0 0 15 2.4a4.4 4.4 0 0 0-2.9 1.5 4.1 4.1 0 0 0-1 3 3.6 3.6 0 0 0 2.9-1.4z"/></svg>',
  android: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.6 9.5l1.7-3a.4.4 0 0 0-.7-.4l-1.8 3a10.7 10.7 0 0 0-9.6 0l-1.8-3a.4.4 0 0 0-.7.4l1.7 3A9.8 9.8 0 0 0 1.5 17h21a9.8 9.8 0 0 0-4.9-7.5zM7 14.4a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm10 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/></svg>',
};

let tab; // which phone's steps are showing
let rel; // the newest Android build, once known (null: none yet)
const step = (n, html) => `<li><span class="n">${n}</span><span>${html}</span></li>`;
const mb = (bytes) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

function iosPanel() {
  return `
    ${inAppBrowser() ? `<div class="notice warn"><p>${t('This page is open inside another app, which can\'t add Dryv. Tap {dots} or {share} and choose Open in Safari first.', { dots: icon.dots, share: icon.share })}</p></div>` : ''}
    <div class="card">
      <h2>${t('Add Dryv to your Home Screen')}</h2>
      <p class="muted small">${t('It opens full screen like any app and works with no signal.')}</p>
      <ol class="steps">
        ${step(1, t('Open {site} in Safari.', { site: '<strong>dryv.ca</strong>' }))}
        ${step(2, t('Tap Share {icon} at the bottom of the screen.', { icon: icon.share }))}
        ${step(3, t('Scroll down and tap {label}.', { label: `<strong class="nowrap">${icon.add} ${t('Add to Home Screen')}</strong>` }))}
        ${step(4, t('Tap Add. Dryv is now with your other apps.'))}
      </ol>
    </div>
    <div class="notice"><p class="small">${t('Add Dryv before your first drive. Your iPhone keeps drives recorded in Safari apart from the Home Screen app.')}</p></div>`;
}

function androidPanel(rel) {
  const web = `
    <div class="card">
      <h2>${rel ? t('Or use Dryv in Chrome') : t('Add Dryv to your home screen')}</h2>
      <p class="muted small">${t('No download. It opens full screen and works with no signal.')}</p>
      <button class="btn secondary" id="pwa" hidden>${icon.add} ${t('Add to Home screen')}</button>
      <p class="small" id="pwa-steps">${t('In Chrome, tap {dots} then {label}.', { dots: icon.dots, label: `<strong>${t('Add to Home screen')}</strong>` })}</p>
    </div>`;
  if (!rel) return `<div class="notice"><p class="small">${t('The Android app is almost ready. Until then, add Dryv to your home screen from Chrome.')}</p></div>${web}`;
  const date = rel.date ? new Date(rel.date).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  return `
    <div class="card app">
      <div class="app-head">
        <img src="icons/icon-192.png" alt="" width="64" height="64">
        <div><h2>${t('Dryv for Android')}</h2><p class="muted small">${t('Records the road and you at the same time.')}</p></div>
      </div>
      <a class="btn primary" id="apk" href="${APK_URL}" download="dryv.apk">${icon.down} ${t('Download for Android')}</a>
      <p class="muted small center">${esc(t('Version {v}', { v: rel.name }))} · ${mb(rel.size)}${date ? ` · ${esc(t('Updated {date}', { date }))}` : ''}</p>
      <ol class="steps">
        ${step(1, t('Tap Download. It takes a minute on mobile data.'))}
        ${step(2, t('Open the file from your notifications or your Downloads.'))}
        ${step(3, t('If your phone asks, allow your browser to install apps, then go back.'))}
        ${step(4, t('Tap Install, then Open.'))}
      </ol>
    </div>
    <div class="notice"><p class="small">${t('Android warns you about apps from outside Google Play. That is normal. Only download Dryv from dryv.ca.')}</p></div>
    ${web}`;
}

const compare = () => `
  <h2 class="section">${t('What works where')}</h2>
  <div class="table-wrap"><table class="compare">
    <thead><tr><th></th><th>${t('Android app')}</th><th>${t('iPhone and web')}</th></tr></thead>
    <tbody>
      <tr><th>${t('Coaching from the road camera: stops, speed, lanes')}</th><td>${icon.yes}</td><td>${icon.yes}</td></tr>
      <tr><th>${t('Mirror and shoulder checks, from the front camera at the same time')}</th><td>${icon.yes}</td><td class="small">${t('Not on iPhone yet. Some Android phones.')}</td></tr>
      <tr><th>${t('Works with no signal')}</th><td>${icon.yes}</td><td>${icon.yes}</td></tr>
      <tr><th>${t('Updates')}</th><td class="small">${t('Dryv tells you when one is ready')}</td><td class="small">${t('Automatic')}</td></tr>
    </tbody>
  </table></div>
  <p class="muted small">${t('Your scores and progress follow your account on every phone. Drive videos stay on the phone that recorded them.')}</p>`;

async function draw() {
  const code = pickLang(params.get('lang'), navigator.languages || [navigator.language]);
  await setLang(code);
  const kind = device();
  tab ??= params.get('phone') === 'iphone' ? 'ios' : params.get('phone') === 'android' ? 'android' : kind === 'ios' ? 'ios' : 'android';
  const root = document.getElementById('get');
  const render = () => {
    root.innerHTML = `
      <div class="bar">
        <a class="back" href="./">${icon.back}<span>${t('Open Dryv')}</span></a>
        <select id="lang" aria-label="${t('Language')}">${LANGS.map((l) => `<option value="${l.code}" ${l.code === code ? 'selected' : ''}>${l.name}</option>`).join('')}</select>
      </div>
      <header class="hero">
        ${dialSVG({ size: 104, mode: 'full', label: 'Dryv', depth: true, cls: 'sweep' })}
        <h1>${t('Get Dryv on your phone')}</h1>
        <p class="muted">${t('Free to start. No app store needed.')}</p>
      </header>
      ${isInstalled() ? `<div class="notice"><p>${t('Dryv is already on this phone.')} <a href="./">${t('Open Dryv')}</a></p></div>` : ''}
      ${kind === 'desktop' ? `
        <div class="card qr-card">
          <div class="qr-box">${QR}</div>
          <div><h2>${t('Point your phone camera here')}</h2><p class="muted small">${t('Or open {site} on your phone.', { site: '<strong>dryv.ca/get</strong>' })}</p></div>
        </div>` : ''}
      <div class="seg" role="tablist" aria-label="${t('Your phone')}">
        <button role="tab" data-tab="ios" aria-selected="${tab === 'ios'}">${icon.apple} iPhone</button>
        <button role="tab" data-tab="android" aria-selected="${tab === 'android'}">${icon.android} Android</button>
      </div>
      <section class="panel" role="tabpanel">${tab === 'ios' ? iosPanel() : rel === undefined ? '<div class="card loading" aria-busy="true"></div>' : androidPanel(rel)}</section>
      ${compare()}
      <p class="muted small center legal">${t('Dryv is a practice tool. It is not affiliated with the Government of Ontario, the Ministry of Transportation or DriveTest.')}</p>
      <nav class="legal-links"><a href="support.html">${t('Help and contact')}</a><a href="privacy.html">${t('Privacy Policy')}</a><a href="terms.html">${t('Terms of Use')}</a></nav>`;
    root.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); });
    root.querySelector('#lang').onchange = (e) => { params.set('lang', e.target.value); history.replaceState(null, '', `?${params}`); draw(); };
    const pwa = root.querySelector('#pwa');
    if (pwa) {
      const show = (on) => { pwa.hidden = !on; root.querySelector('#pwa-steps').hidden = on; };
      show(canPrompt());
      onPromptChange(show);
      pwa.onclick = () => promptInstall();
    }
    const sweep = root.querySelector('.hero .dial.sweep');
    if (sweep) sweepDial(sweep);
  };
  render();
  if (rel === undefined) { rel = await latestAndroid(); render(); }
}

const QR = `<svg class="qr" viewBox="0 0 25 25" role="img" aria-label="QR code for dryv.ca/get" shape-rendering="crispEdges"><path fill="currentColor" d="M0 0h1v1h-1zM1 0h1v1h-1zM2 0h1v1h-1zM3 0h1v1h-1zM4 0h1v1h-1zM5 0h1v1h-1zM6 0h1v1h-1zM8 0h1v1h-1zM9 0h1v1h-1zM10 0h1v1h-1zM11 0h1v1h-1zM13 0h1v1h-1zM14 0h1v1h-1zM18 0h1v1h-1zM19 0h1v1h-1zM20 0h1v1h-1zM21 0h1v1h-1zM22 0h1v1h-1zM23 0h1v1h-1zM24 0h1v1h-1zM0 1h1v1h-1zM6 1h1v1h-1zM10 1h1v1h-1zM11 1h1v1h-1zM14 1h1v1h-1zM16 1h1v1h-1zM18 1h1v1h-1zM24 1h1v1h-1zM0 2h1v1h-1zM2 2h1v1h-1zM3 2h1v1h-1zM4 2h1v1h-1zM6 2h1v1h-1zM8 2h1v1h-1zM10 2h1v1h-1zM12 2h1v1h-1zM13 2h1v1h-1zM18 2h1v1h-1zM20 2h1v1h-1zM21 2h1v1h-1zM22 2h1v1h-1zM24 2h1v1h-1zM0 3h1v1h-1zM2 3h1v1h-1zM3 3h1v1h-1zM4 3h1v1h-1zM6 3h1v1h-1zM9 3h1v1h-1zM10 3h1v1h-1zM11 3h1v1h-1zM13 3h1v1h-1zM14 3h1v1h-1zM18 3h1v1h-1zM20 3h1v1h-1zM21 3h1v1h-1zM22 3h1v1h-1zM24 3h1v1h-1zM0 4h1v1h-1zM2 4h1v1h-1zM3 4h1v1h-1zM4 4h1v1h-1zM6 4h1v1h-1zM9 4h1v1h-1zM11 4h1v1h-1zM13 4h1v1h-1zM18 4h1v1h-1zM20 4h1v1h-1zM21 4h1v1h-1zM22 4h1v1h-1zM24 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h1v1h-1zM10 5h1v1h-1zM11 5h1v1h-1zM14 5h1v1h-1zM16 5h1v1h-1zM18 5h1v1h-1zM24 5h1v1h-1zM0 6h1v1h-1zM1 6h1v1h-1zM2 6h1v1h-1zM3 6h1v1h-1zM4 6h1v1h-1zM5 6h1v1h-1zM6 6h1v1h-1zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h1v1h-1zM19 6h1v1h-1zM20 6h1v1h-1zM21 6h1v1h-1zM22 6h1v1h-1zM23 6h1v1h-1zM24 6h1v1h-1zM9 7h1v1h-1zM11 7h1v1h-1zM15 7h1v1h-1zM16 7h1v1h-1zM0 8h1v1h-1zM2 8h1v1h-1zM6 8h1v1h-1zM7 8h1v1h-1zM9 8h1v1h-1zM11 8h1v1h-1zM12 8h1v1h-1zM13 8h1v1h-1zM14 8h1v1h-1zM16 8h1v1h-1zM19 8h1v1h-1zM22 8h1v1h-1zM24 8h1v1h-1zM1 9h1v1h-1zM2 9h1v1h-1zM3 9h1v1h-1zM4 9h1v1h-1zM7 9h1v1h-1zM11 9h1v1h-1zM12 9h1v1h-1zM13 9h1v1h-1zM15 9h1v1h-1zM17 9h1v1h-1zM18 9h1v1h-1zM19 9h1v1h-1zM21 9h1v1h-1zM23 9h1v1h-1zM24 9h1v1h-1zM0 10h1v1h-1zM2 10h1v1h-1zM4 10h1v1h-1zM5 10h1v1h-1zM6 10h1v1h-1zM8 10h1v1h-1zM9 10h1v1h-1zM12 10h1v1h-1zM15 10h1v1h-1zM17 10h1v1h-1zM18 10h1v1h-1zM19 10h1v1h-1zM20 10h1v1h-1zM21 10h1v1h-1zM22 10h1v1h-1zM24 10h1v1h-1zM0 11h1v1h-1zM1 11h1v1h-1zM2 11h1v1h-1zM3 11h1v1h-1zM4 11h1v1h-1zM8 11h1v1h-1zM12 11h1v1h-1zM13 11h1v1h-1zM18 11h1v1h-1zM19 11h1v1h-1zM21 11h1v1h-1zM3 12h1v1h-1zM4 12h1v1h-1zM6 12h1v1h-1zM8 12h1v1h-1zM9 12h1v1h-1zM12 12h1v1h-1zM13 12h1v1h-1zM15 12h1v1h-1zM16 12h1v1h-1zM18 12h1v1h-1zM19 12h1v1h-1zM24 12h1v1h-1zM1 13h1v1h-1zM2 13h1v1h-1zM3 13h1v1h-1zM8 13h1v1h-1zM10 13h1v1h-1zM12 13h1v1h-1zM15 13h1v1h-1zM16 13h1v1h-1zM17 13h1v1h-1zM18 13h1v1h-1zM19 13h1v1h-1zM23 13h1v1h-1zM24 13h1v1h-1zM0 14h1v1h-1zM1 14h1v1h-1zM5 14h1v1h-1zM6 14h1v1h-1zM8 14h1v1h-1zM10 14h1v1h-1zM12 14h1v1h-1zM13 14h1v1h-1zM14 14h1v1h-1zM15 14h1v1h-1zM17 14h1v1h-1zM21 14h1v1h-1zM22 14h1v1h-1zM24 14h1v1h-1zM3 15h1v1h-1zM4 15h1v1h-1zM8 15h1v1h-1zM9 15h1v1h-1zM11 15h1v1h-1zM12 15h1v1h-1zM14 15h1v1h-1zM15 15h1v1h-1zM17 15h1v1h-1zM19 15h1v1h-1zM20 15h1v1h-1zM21 15h1v1h-1zM0 16h1v1h-1zM1 16h1v1h-1zM2 16h1v1h-1zM3 16h1v1h-1zM4 16h1v1h-1zM5 16h1v1h-1zM6 16h1v1h-1zM7 16h1v1h-1zM9 16h1v1h-1zM10 16h1v1h-1zM13 16h1v1h-1zM14 16h1v1h-1zM15 16h1v1h-1zM16 16h1v1h-1zM17 16h1v1h-1zM18 16h1v1h-1zM19 16h1v1h-1zM20 16h1v1h-1zM23 16h1v1h-1zM8 17h1v1h-1zM9 17h1v1h-1zM13 17h1v1h-1zM14 17h1v1h-1zM16 17h1v1h-1zM20 17h1v1h-1zM24 17h1v1h-1zM0 18h1v1h-1zM1 18h1v1h-1zM2 18h1v1h-1zM3 18h1v1h-1zM4 18h1v1h-1zM5 18h1v1h-1zM6 18h1v1h-1zM8 18h1v1h-1zM9 18h1v1h-1zM10 18h1v1h-1zM11 18h1v1h-1zM16 18h1v1h-1zM18 18h1v1h-1zM20 18h1v1h-1zM24 18h1v1h-1zM0 19h1v1h-1zM6 19h1v1h-1zM10 19h1v1h-1zM13 19h1v1h-1zM15 19h1v1h-1zM16 19h1v1h-1zM20 19h1v1h-1zM23 19h1v1h-1zM24 19h1v1h-1zM0 20h1v1h-1zM2 20h1v1h-1zM3 20h1v1h-1zM4 20h1v1h-1zM6 20h1v1h-1zM11 20h1v1h-1zM12 20h1v1h-1zM13 20h1v1h-1zM15 20h1v1h-1zM16 20h1v1h-1zM17 20h1v1h-1zM18 20h1v1h-1zM19 20h1v1h-1zM20 20h1v1h-1zM23 20h1v1h-1zM24 20h1v1h-1zM0 21h1v1h-1zM2 21h1v1h-1zM3 21h1v1h-1zM4 21h1v1h-1zM6 21h1v1h-1zM9 21h1v1h-1zM12 21h1v1h-1zM16 21h1v1h-1zM17 21h1v1h-1zM20 21h1v1h-1zM22 21h1v1h-1zM23 21h1v1h-1zM0 22h1v1h-1zM2 22h1v1h-1zM3 22h1v1h-1zM4 22h1v1h-1zM6 22h1v1h-1zM8 22h1v1h-1zM9 22h1v1h-1zM12 22h1v1h-1zM13 22h1v1h-1zM14 22h1v1h-1zM19 22h1v1h-1zM20 22h1v1h-1zM21 22h1v1h-1zM23 22h1v1h-1zM24 22h1v1h-1zM0 23h1v1h-1zM6 23h1v1h-1zM10 23h1v1h-1zM11 23h1v1h-1zM12 23h1v1h-1zM14 23h1v1h-1zM16 23h1v1h-1zM17 23h1v1h-1zM19 23h1v1h-1zM20 23h1v1h-1zM0 24h1v1h-1zM1 24h1v1h-1zM2 24h1v1h-1zM3 24h1v1h-1zM4 24h1v1h-1zM5 24h1v1h-1zM6 24h1v1h-1zM8 24h1v1h-1zM9 24h1v1h-1zM10 24h1v1h-1zM13 24h1v1h-1zM14 24h1v1h-1zM15 24h1v1h-1zM16 24h1v1h-1zM17 24h1v1h-1zM21 24h1v1h-1zM24 24h1v1h-1z"/></svg>`;
draw();
