// Draws every Dryv icon and splash image from the Dial logo in app/lib/brand.js,
// so the browser tab, home screen, link previews and phone apps all match.
//
// Run from the repo root:  node tools/make-icons.mjs
// Needs Playwright with Chromium (npm i -g playwright && npx playwright install chromium).
// The link-preview picture loads the Figtree font from Google Fonts, so it needs internet.
//
// Writes:
//   app/favicon.ico                 16, 32 and 48 px (browsers and Google search ask for /favicon.ico)
//   app/apple-touch-icon.png        180 px, for iPhones and link previews that look for it by name
//   app/icons/logo-512.png          512 px square, the logo Google shows for the site
//   app/icons/og-image.png          1200 x 630 link preview (WhatsApp, iMessage, Facebook, X, LinkedIn...)
//   native/ios/.../AppIcon          1024 px iPhone app icon (no transparency, Apple rounds the corners)
//   native/ios/.../Splash           launch screen
//   native/android/.../mipmap-*     launcher icons: square, round and adaptive (with a themed-icon layer)
//   native/android/.../drawable-*   splash_mark.png, the logo in the middle of the launch screen
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dialSVG, wordmarkSVG } from '../app/lib/brand.js';
// createRequire also finds a globally installed Playwright, which `import` would not.
const { chromium } = createRequire(import.meta.url)('playwright');

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const MIDNIGHT = '#0E1A2B', GOLD = '#D6C29F';
const PCT = 0.72; // the needle position used by app/icons/icon.svg

// The Dial's visible mark is 50 x 68 units (viewBox 22 16 50 68).
// `h` is the mark's height as a share of the canvas.
const mark = (S, h, { mode = 'major', depth = false } = {}) => {
  const px = S * h;
  return `<div style="position:absolute;inset:0;display:grid;place-items:center;color:${GOLD}">${dialSVG({ pct: PCT, size: px, mode, label: '', depth })}</div>`;
};

// For 16-48 px the full Dial turns to mush, so the favicon is drawn bolder:
// a thicker stem, arc and needle, and only the three main ticks (none at 16 px).
const tinyDial = (S) => {
  const cx = 36, cy = 50, R = 34, stem = 12, ring = S <= 16 ? 7 : 6;
  const ticks = S <= 16 ? '' : [3, 6, 9].map((i) => {
    const a = (90 - i * 15) * Math.PI / 180, r1 = R - ring - 3, l = 9;
    return `<line x1="${cx + r1 * Math.cos(a)}" y1="${cy + r1 * Math.sin(a)}" x2="${cx + (r1 - l) * Math.cos(a)}" y2="${cy + (r1 - l) * Math.sin(a)}" stroke-width="4.5"/>`;
  }).join('');
  const deg = 72 - PCT * 144, nl = R - ring - 6;
  return `<svg viewBox="22 16 50 68" width="${S * 0.78 * 50 / 68}" height="${S * 0.78}">
    <g fill="${GOLD}" stroke="${GOLD}">
      <rect x="${cx - stem}" y="${cy - R}" width="${stem}" height="${2 * R}" stroke="none"/>
      <path d="M${cx} ${cy - R + ring / 2} A${R - ring / 2} ${R - ring / 2} 0 0 1 ${cx} ${cy + R - ring / 2}" fill="none" stroke-width="${ring}"/>
      ${ticks}
      <line x1="${cx - 4}" y1="${cy}" x2="${cx + nl}" y2="${cy}" stroke-width="5" stroke-linecap="round" transform="rotate(${deg} ${cx} ${cy})"/>
      <circle cx="${cx}" cy="${cy}" r="5.5" stroke="none"/>
    </g></svg>`;
};

const page = (W, H, body, bg = 'transparent') => `<!doctype html><html><head>
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@300;400;500&display=block" rel="stylesheet">
<style>html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${bg}}*{box-sizing:border-box}</style></head>
<body><div style="position:relative;width:${W}px;height:${H}px">${body}</div></body></html>`;

// Icon shapes. `full` = edge to edge (iOS and iPhone home screens round it themselves).
const square = (S, h, opts) => page(S, S, mark(S, h, opts), MIDNIGHT);
const rounded = (S, h, inset, radius) => page(S, S,
  `<div style="position:absolute;inset:${S * inset}px;border-radius:${S * radius}px;background:${MIDNIGHT}"></div>${mark(S, h)}`);
const circle = (S, h, inset) => page(S, S,
  `<div style="position:absolute;inset:${S * inset}px;border-radius:50%;background:${MIDNIGHT}"></div>${mark(S, h)}`);
const favicon = (S) => page(S, S,
  `<div style="position:absolute;inset:0;border-radius:${S * 0.22}px;background:${MIDNIGHT}"></div><div style="position:absolute;inset:0;display:grid;place-items:center">${tinyDial(S)}</div>`);

// The Dial above the DRYV wordmark, as on the welcome screen. `d` = Dial height in px.
const lockup = (d) => `<div style="display:flex;flex-direction:column;align-items:center;gap:${d * 0.2}px;color:${GOLD}">
  ${dialSVG({ pct: PCT, size: d, mode: 'full', label: '' })}${wordmarkSVG({ height: d * 0.26, weight: 12.5 })}</div>`;
const splash = (W, H, d, bg = MIDNIGHT) => page(W, H,
  `<div style="position:absolute;inset:0;display:grid;place-items:center">${lockup(d)}</div>`, bg);

// Faint maple-leaf outlines, the same shape as the app's falling leaves (app/lib/leaves.js).
const LEAF = 'M0.000 -0.405 L0.060 -0.285 L0.150 -0.325 L0.120 -0.105 L0.250 -0.235 L0.280 -0.155 L0.430 -0.185 L0.380 -0.055 L0.450 -0.025 L0.250 0.145 L0.300 0.245 L0.030 0.215 L0.030 0.405 L-0.030 0.405 L-0.030 0.215 L-0.300 0.245 L-0.250 0.145 L-0.450 -0.025 L-0.380 -0.055 L-0.430 -0.185 L-0.280 -0.155 L-0.250 -0.235 L-0.120 -0.105 L-0.150 -0.325 L-0.060 -0.285 Z';
const leaves = [[95, 120, 46, 20, .22], [110, 560, 30, -35, .14], [1080, 95, 38, 40, .18], [1110, 555, 44, -15, .18], [150, 330, 22, 65, .1], [1140, 300, 24, -60, .12]]
  .map(([x, y, s, r, o]) => `<path d="${LEAF}" transform="translate(${x} ${y}) rotate(${r}) scale(${s})" fill="none" stroke="${GOLD}" stroke-opacity="${o}" stroke-width="${1.6 / s}" stroke-linejoin="round"/>`).join('');

// Link preview. Everything important sits in the middle, so apps that crop it
// to a square (WhatsApp's small preview) still show the logo and name.
const ogImage = page(1200, 630, `
  <div style="position:absolute;inset:0;background:radial-gradient(60% 75% at 50% 42%, #1B2C44 0%, ${MIDNIGHT} 70%)"></div>
  <svg width="1200" height="630" style="position:absolute;inset:0">${leaves}</svg>
  <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;color:${GOLD};font-family:Figtree,sans-serif">
    ${dialSVG({ pct: PCT, size: 250, mode: 'full', label: '', depth: true })}
    <div style="margin-top:30px">${wordmarkSVG({ height: 58, weight: 12.5 })}</div>
    <div style="margin-top:34px;font-size:34px;font-weight:300;color:#EDE6D8;letter-spacing:.005em">Your AI driving coach for the Ontario G2 and G road tests</div>
  </div>`, MIDNIGHT);

// ICO files can hold PNGs directly (Windows Vista+ and every current browser).
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(([size, buf], i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(buf.length, e + 8); head.writeUInt32LE(off, e + 12);
    off += buf.length;
  });
  return Buffer.concat([head, ...pngs.map(([, b]) => b)]);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ deviceScaleFactor: 1 });
const tab = await ctx.newPage();
async function shot(html, W, H, { alpha = true } = {}) {
  await tab.setViewportSize({ width: W, height: H });
  await tab.setContent(html, { waitUntil: 'networkidle' });
  await tab.evaluate(() => document.fonts.ready);
  return tab.screenshot({ type: 'png', omitBackground: alpha, clip: { x: 0, y: 0, width: W, height: H } });
}
function save(rel, buf) { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, buf); console.log('wrote', rel); }

// Web
const favs = [];
for (const s of [16, 32, 48]) favs.push([s, await shot(favicon(s), s, s)]);
save('app/favicon.ico', ico(favs));
save('app/apple-touch-icon.png', await shot(square(180, 0.57), 180, 180, { alpha: false }));
save('app/icons/logo-512.png', await shot(square(512, 0.57), 512, 512, { alpha: false }));
save('app/icons/og-image.png', await shot(ogImage, 1200, 630, { alpha: false }));

// iPhone
const ios = 'native/ios/App/App/Assets.xcassets';
save(`${ios}/AppIcon.appiconset/AppIcon-512@2x.png`, await shot(square(1024, 0.57), 1024, 1024, { alpha: false }));
const iosSplash = await shot(splash(2732, 2732, 330), 2732, 2732, { alpha: false });
for (const n of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) save(`${ios}/Splash.imageset/${n}`, iosSplash);

// Android. Sizes per density: launcher 48dp, adaptive layer 108dp (logo kept inside the 66dp safe circle).
const res = 'native/android/app/src/main/res';
for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  const L = 48 * k, A = 108 * k;
  save(`${res}/mipmap-${d}/ic_launcher.png`, await shot(rounded(L, 0.5, 0.04, 0.2), L, L));
  save(`${res}/mipmap-${d}/ic_launcher_round.png`, await shot(circle(L, 0.48, 0.02), L, L));
  save(`${res}/mipmap-${d}/ic_launcher_foreground.png`, await shot(page(A, A, mark(A, 0.44)), A, A));
  // Launch-screen logo: 160dp tall lockup on a transparent 200 x 230dp tile, centred by drawable/splash.xml.
  save(`${res}/drawable-${d}/splash_mark.png`, await shot(splash(200 * k, 230 * k, 130 * k, 'transparent'), 200 * k, 230 * k));
}
await browser.close();
