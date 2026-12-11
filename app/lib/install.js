// Getting Dryv onto a phone without an app store.
// iPhone: the web app, added to the Home Screen from Safari.
// Android: the Dryv app (.apk) from dryv.ca/android.apk, or the web app installed by Chrome.
// Each Android build is published as a GitHub release by the "Deploy app" workflow;
// dryv.ca/android.apk redirects to the newest one (see firebase.json).

export const APK_URL = 'https://dryv.ca/android.apk';
const LATEST = 'https://api.github.com/repos/Maple-10/driving-coach/releases/latest';

// Which kind of phone (or computer) this is.
export function device(ua = navigator.userAgent, platform = navigator.platform, touch = navigator.maxTouchPoints) {
  if (/iPhone|iPod/.test(ua) || /iPad/.test(ua) || (platform === 'MacIntel' && touch > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

// Opened inside Instagram, Facebook, TikTok and the like: those can't install anything.
export const inAppBrowser = (ua = navigator.userAgent) => /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|Snapchat|LinkedInApp/i.test(ua);

// Already running from the home screen, or as the Android app.
export const isInstalled = () => !!(window.Capacitor?.isNativePlatform?.()
  || matchMedia('(display-mode: standalone)').matches || navigator.standalone);

// The newest Android build: { code, name, size, date } or null if there isn't one yet
// or GitHub can't be reached.
export async function latestAndroid({ timeout = 6000 } = {}) {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    const res = await fetch(LATEST, { signal: ctl.signal, headers: { Accept: 'application/vnd.github+json' } });
    clearTimeout(timer);
    if (!res.ok) return null;
    return parseRelease(await res.json());
  } catch { return null; }
}

export function parseRelease(r) {
  const m = /^android-(\d+)$/.exec(r?.tag_name || '');
  const apk = r?.assets?.find((a) => a.name === 'dryv.apk');
  if (!m || !apk || r.draft || r.prerelease) return null;
  return { code: Number(m[1]), name: (r.name || '').replace(/^Dryv\s*/i, '') || m[1], size: apk.size, date: r.published_at };
}

// The build inside this copy of the Android app (written by native/scripts/copy-web.mjs).
export async function installedBuild() {
  try {
    const res = await fetch('build.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const b = await res.json();
    return Number.isFinite(b?.code) ? b : null;
  } catch { return null; }
}

// Chrome on Android (and desktop) offers its own install prompt; keep it for our button.
let prompt = null;
const waiting = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; waiting.forEach((f) => f(true)); });
  window.addEventListener('appinstalled', () => { prompt = null; waiting.forEach((f) => f(false)); });
}
export const canPrompt = () => !!prompt;
export const onPromptChange = (f) => { waiting.add(f); return () => waiting.delete(f); };
export async function promptInstall() {
  if (!prompt) return false;
  const p = prompt;
  prompt = null;
  p.prompt();
  const { outcome } = await p.userChoice;
  return outcome === 'accepted';
}
