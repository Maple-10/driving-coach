// Shared bits for the Privacy, Terms and Safety pages. The app links here with
// ?lang=xx&theme=yy so the page matches what the person picked in the app.
// The legal text itself is English only for now; other languages get a short
// note saying so. Those notes were drafted with AI and need a fluent review.

const NOTES = {
  fr: { note: 'Cette page est seulement en anglais pour le moment.', back: 'Retour à Dryv' },
  pa: { note: 'ਇਹ ਪੰਨਾ ਹਾਲ ਦੀ ਘੜੀ ਸਿਰਫ਼ ਅੰਗਰੇਜ਼ੀ ਵਿੱਚ ਹੈ।', back: 'Dryv ’ਤੇ ਵਾਪਸ' },
  zh: { note: '本页面目前只有英文版。', back: '返回 Dryv' },
  ar: { note: 'هذه الصفحة متاحة باللغة الإنجليزية فقط حاليًا.', back: 'العودة إلى Dryv', rtl: true },
  es: { note: 'Por ahora, esta página solo está disponible en inglés.', back: 'Volver a Dryv' },
};

const params = new URLSearchParams(location.search);
const theme = params.get('theme');
document.documentElement.dataset.theme = ['light', 'dark', 'auto'].includes(theme) ? theme : 'dark';

const code = params.get('lang');
const n = NOTES[code];
if (n) {
  const box = document.getElementById('lang-note');
  if (box) {
    box.lang = code;
    box.dir = n.rtl ? 'rtl' : 'ltr';
    box.querySelector('p').textContent = n.note;
    box.hidden = false;
  }
  const label = document.querySelector('.back span');
  if (label) { label.textContent = n.back; label.lang = code; }
}

// Keep ?lang and ?theme when moving between the legal pages.
if (location.search) {
  document.querySelectorAll('a[data-keep]').forEach((a) => { a.href = a.getAttribute('href') + location.search; });
}

// "Back" returns to wherever the person came from inside the app, or opens the app.
const back = document.querySelector('.back');
back?.addEventListener('click', (e) => {
  const ref = document.referrer && new URL(document.referrer);
  if (ref && ref.origin === location.origin && history.length > 1) { e.preventDefault(); history.back(); }
});
