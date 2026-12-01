// Languages. English text is the key; each language file maps it to a
// translation. Anything missing falls back to English, so the app never
// shows a blank. Only literal strings go into t(), so a test can check that
// every language has every string.

export const LANGS = [
  { code: 'en', name: 'English', locale: 'en-CA' },
  { code: 'fr', name: 'Français', locale: 'fr-CA' },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', locale: 'pa-IN' },
  { code: 'zh', name: '简体中文', locale: 'zh-CN' },
  { code: 'ar', name: 'العربية', locale: 'ar', rtl: true },
  { code: 'es', name: 'Español', locale: 'es' },
];

let dict = {};
let current = LANGS[0];

// The phone's language if we have it, else English.
export function pickLang(saved, preferred = []) {
  const codes = LANGS.map((l) => l.code);
  if (saved && codes.includes(saved)) return saved;
  for (const p of preferred) {
    const base = String(p).toLowerCase().split('-')[0];
    if (codes.includes(base)) return base;
  }
  return 'en';
}

export async function setLang(code) {
  current = LANGS.find((l) => l.code === code) || LANGS[0];
  dict = current.code === 'en' ? {} : (await import(`./i18n/${current.code}.js`)).default;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = current.code;
    document.documentElement.dir = current.rtl ? 'rtl' : 'ltr';
  }
  return current;
}

export const lang = () => current;
export const locale = () => current.locale;

export function t(key, params) {
  let s = dict[key] ?? key;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] ?? m));
  return s;
}
