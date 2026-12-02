// Error reports: when the app breaks on someone's phone, a short note lands in
// our Firebase (Firestore collection "errors"), so we hear about it before
// anyone has to tell us. Only while signed in (the database rules require it).
//
// What a note holds: the error message (email addresses removed, web addresses
// cut to the file name), where in the app (screen name only, no ids), the app
// version, language, phone/browser type and time. Never pictures, sound,
// location or drive details. At most 5 notes per app session, no repeats.

import { APP_VERSION } from './version.js';

export const LIMITS = { perSession: 5, msg: 300, stack: 1500, ua: 200 };

// Remove anything personal or long from text that leaves the phone.
export function scrub(text, max) {
  let s = String(text ?? '');
  s = s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]');
  // https://dryv.ca/lib/engine.js?x=1:10:5 -> engine.js:10:5 ; blob: and data: links -> [link]
  s = s.replace(/\b(?:blob|data):[^\s)]+/g, '[link]');
  s = s.replace(/\b(?:https?|capacitor|file):\/\/[^\s)]*?([\w.-]+\.(?:m?js|html|wasm))(\?[^\s:)]*)?/g, '$1');
  s = s.replace(/\b(?:https?|capacitor|file):\/\/[^\s)]+/g, '[link]');
  // long letter-number strings (drive ids, tokens) -> [id]
  s = s.replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-zA-Z])[\w-]{16,}\b/g, '[id]');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// The note itself. Pure, so it can be tested.
export function errorNote(err, { kind = 'error', hash = '', lang = null, ua = '', native = false, now = Date.now() } = {}) {
  const e = err instanceof Error ? err : { message: typeof err === 'string' ? err : (err?.message ?? safeString(err)), stack: err?.stack };
  return {
    v: APP_VERSION,
    at: now,
    kind,
    msg: scrub(`${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message ?? ''}`, LIMITS.msg),
    stack: scrub(e.stack || '', LIMITS.stack),
    screen: String(hash || '').replace(/^#\/?/, '').split('/')[0].slice(0, 30) || 'home',
    lang: lang ? String(lang).slice(0, 8) : null,
    ua: String(ua || '').slice(0, LIMITS.ua),
    native: !!native,
  };
}
function safeString(x) { try { return JSON.stringify(x)?.slice(0, 200) ?? String(x); } catch { return String(x); } }

// Errors that aren't ours to fix (or carry no information).
export function ignorable(note) {
  return !note.msg || /ResizeObserver loop|Script error\.?$|AbortError|NotAllowedError|The play\(\) request was interrupted/.test(note.msg);
}

// Sends notes through `send(note)` (cloud.pushError), with the session limit.
// ready(): false while a note can't be sent (signed out), so it isn't counted.
export function createReporter(send, ctx = () => ({}), ready = () => true) {
  let sent = 0;
  const seen = new Set();
  return async function report(err, kind = 'error') {
    try {
      if (!ready()) return false;
      const note = errorNote(err, { kind, ...ctx() });
      if (ignorable(note)) return false;
      const key = note.msg;
      if (seen.has(key) || sent >= LIMITS.perSession) return false;
      seen.add(key); sent++;
      await send(note);
      return true;
    } catch { return false; } // reporting must never break the app
  };
}

// Browser wiring: catch errors nobody else caught.
export function watchErrors(report) {
  addEventListener('error', (e) => report(e.error || e.message, 'error'));
  addEventListener('unhandledrejection', (e) => report(e.reason, 'promise'));
}
