// The small live line on the welcome screen: city, the time there, the weather.
// It never asks for the phone's location. The city starts from the phone's time
// zone (Toronto for most of Ontario) and people can tap it to pick their own.
// Weather: Environment and Climate Change Canada, free for commercial use with
// credit (https://eccc-msc.github.io/open-data/licence/readme_en).
const API = 'https://api.weather.gc.ca/collections/citypageweather-realtime/items/';
const ET = 'America/Toronto';
// Kenora stays on daylight time (UTC-5) all year since November 2026. A fixed
// offset keeps it right on phones whose time zone data predates that change.
const KENORA = 'Etc/GMT+5';

// name, weather service city code, time zone
export const CITIES = [
  ['Barrie', 'on-151', ET], ['Brampton', 'on-4', ET], ['Brantford', 'on-86', ET], ['Burlington', 'on-95', ET],
  ['Cambridge', 'on-81', ET], ['Chatham-Kent', 'on-11', ET], ['Guelph', 'on-5', ET], ['Hamilton', 'on-77', ET],
  ['Kenora', 'on-96', KENORA], ['Kingston', 'on-69', ET], ['Kitchener', 'on-82', ET], ['London', 'on-137', ET],
  ['Markham', 'on-85', ET], ['Mississauga', 'on-24', ET], ['Newmarket', 'on-25', ET], ['Niagara Falls', 'on-125', ET],
  ['North Bay', 'on-139', ET], ['Oakville', 'on-79', ET], ['Orangeville', 'on-140', ET], ['Orillia', 'on-13', ET],
  ['Oshawa', 'on-117', ET], ['Ottawa', 'on-118', ET], ['Owen Sound', 'on-7', ET], ['Peterborough', 'on-121', ET],
  ['Richmond Hill', 'on-59', ET], ['Sarnia', 'on-147', ET], ['Sault Ste. Marie', 'on-162', ET], ['St. Catharines', 'on-107', ET],
  ['Stratford', 'on-116', ET], ['Sudbury', 'on-40', ET], ['Thunder Bay', 'on-100', ET], ['Timmins', 'on-127', ET], ['Toronto', 'on-143', ET],
  ['Vaughan', 'on-64', ET], ['Windsor', 'on-94', ET], ['Woodstock', 'on-15', ET],
].map(([name, id, tz]) => ({ name, id, tz }));

const byId = (id) => CITIES.find((c) => c.id === id);
export function startCity(savedId, zone) {
  return byId(savedId) || byId(['America/Winnipeg', 'America/Rainy_River'].includes(zone) ? 'on-96' : 'on-143');
}

// The service's picture number, grouped into the few kinds we draw. Numbers we
// don't draw return null: the temperature then shows on its own, never a guess.
const KINDS = {
  clear: [0, 1], night: [30, 31], partly: [2, 3, 4, 5, 32, 33, 34, 35], cloudy: [10],
  rain: [6, 11, 12, 13, 28, 36], snow: [8, 16, 17, 18, 25, 38, 40], ice: [7, 14, 15, 27, 37], fog: [23, 24], storm: [9, 19, 39, 46, 47],
};
export const weatherKind = (code) => Object.keys(KINDS).find((k) => KINDS[k].includes(code)) || null;

// Reads the service's answer. Returns null if there's no temperature or the
// reading is over 3 hours old, so old weather is never shown as current.
export function readWeather(item, now = Date.now()) {
  const c = item?.properties?.currentConditions;
  const temp = c?.temperature?.value?.en, at = Date.parse(c?.timestamp?.en);
  if (typeof temp !== 'number' || !Number.isFinite(temp) || !(now - at < 3 * 3600e3)) return null;
  return { temp: Math.round(temp) || 0, kind: weatherKind(c.iconCode?.value) }; // "|| 0" turns -0 into 0
}

const cache = new Map(); // city id -> { at, item }
export async function fetchWeather(id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 10 * 60e3) return readWeather(hit.item);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(`${API}${id}?f=json`, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) return null;
    const item = await r.json();
    cache.set(id, { at: Date.now(), item });
    return readWeather(item);
  } catch { return null; } // no signal: the line shows city and time only
  finally { clearTimeout(timer); }
}

export const cityTime = (tz, locale, now = new Date()) => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(now);

// Keeps the line up to date until the returned function is called.
export function runCityBar(root, { city, locale, icons, names, onPick }) {
  const q = (s) => root.querySelector(s);
  let alive = true, tick, poll;
  const clock = () => { q('.cb-time').textContent = cityTime(city.tz, locale); tick = setTimeout(clock, 60000 - (Date.now() % 60000) + 50); };
  const weather = async () => {
    const mine = city, w = document.hidden ? undefined : await fetchWeather(mine.id);
    if (!alive || mine !== city || w === undefined) return;
    const el = q('.cb-weather');
    el.hidden = !w;
    if (w) {
      el.innerHTML = `${w.kind ? `<span class="cb-ico" role="img" aria-label="${names[w.kind]}">${icons[w.kind]}</span>` : ''}<bdi>${w.temp}°C</bdi>`;
    }
  };
  const show = () => { q('.cb-name').textContent = city.name; clearTimeout(tick); clock(); weather(); };
  const back = () => { if (!document.hidden) { clearTimeout(tick); clock(); weather(); } };
  q('select').onchange = (e) => { city = byId(e.target.value); q('.cb-weather').hidden = true; show(); onPick(city.id); };
  document.addEventListener('visibilitychange', back);
  poll = setInterval(weather, 10 * 60e3 + 5000);
  show();
  return () => { alive = false; clearTimeout(tick); clearInterval(poll); document.removeEventListener('visibilitychange', back); };
}
