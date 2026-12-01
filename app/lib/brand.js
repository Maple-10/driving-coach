// Dryv brand marks, drawn as SVG (no font, no images).
// The Dial: a D whose curve is a gauge. Its needle shows G2 readiness.

const f = (n) => n.toFixed(2);

// Dial geometry on a 100 box; the visible mark spans x 22..72, y 16..84.
let dN = 0; // each 3D Dial gets its own gradient ids
export function dialSVG({ pct = 0.72, size = 48, mode = 'full', label = 'Dryv', cls = '', depth = false } = {}) {
  const cx = 36, cy = 50, R = 34, stem = 10, ring = 3;
  let ticks = '';
  for (let i = 1; i <= 11; i++) {
    const major = i % 3 === 0;
    if (mode === 'major' && !major) continue;
    const a = (90 - i * 15) * Math.PI / 180, r1 = R - ring - 3.2, l = major ? 8 : 4.2;
    ticks += `<line x1="${f(cx + r1 * Math.cos(a))}" y1="${f(cy + r1 * Math.sin(a))}" x2="${f(cx + (r1 - l) * Math.cos(a))}" y2="${f(cy + (r1 - l) * Math.sin(a))}" stroke-width="${major ? 2.6 : 1.5}"/>`;
  }
  const nl = R - ring - 3.2 - 8 - 2.2, tail = 5;
  const p = Math.max(0, Math.min(1, pct ?? 0));
  const deg = 72 - p * 144; // SVG degrees from 3 o'clock: +72 = bottom (0%), -72 = top (100%)
  const shell = `<rect x="${cx - stem}" y="${cy - R}" width="${stem}" height="${2 * R}" stroke="none"/>
    <path d="M${cx} ${cy - R + ring / 2} A${R - ring / 2} ${R - ring / 2} 0 0 1 ${cx} ${cy + R - ring / 2}" fill="none" stroke-width="${ring}"/>`;
  const body = `${shell}${ticks}`;
  const needle = (paint) => `<line x1="${cx - tail}" y1="${cy}" x2="${cx + nl}" y2="${cy}" stroke="${paint}" stroke-width="2.6" stroke-linecap="round"/>`;
  const open = `<svg class="dial ${cls}${depth ? ' dial-3d' : ''}" viewBox="22 16 50 68" width="${f(size * 50 / 68)}" height="${size}" role="img" aria-label="${label}" style="--needle:${f(deg)}deg">`;
  const turn = `transform="rotate(${f(deg)} ${cx} ${cy})"`;
  if (!depth) return `${open}
    <g fill="currentColor" stroke="currentColor">${body}</g>
    <g class="needle" ${turn}>${needle('var(--needle-color, currentColor)')}</g>
    <circle cx="${cx}" cy="${cy}" r="3.8" fill="var(--needle-color, currentColor)"/>
  </svg>`;
  // 3D: the mark is a thick gold plate. Stacked copies make its side wall,
  // a light-to-shade sheen makes the face look polished, and the needle casts a shadow.
  const id = `dial3d-${++dN}`, dx = 0.42, dy = 0.6, layers = 6;
  let side = '';
  for (let k = layers; k >= 1; k--) side += `<use href="#${id}-s" x="${f(k * dx)}" y="${f(k * dy)}"/>`;
  return `${open}
    <defs>
      <g id="${id}-s">${shell}</g><g id="${id}-t">${ticks}</g><g id="${id}-b">${body}</g>
      <linearGradient id="${id}-sheen" gradientUnits="userSpaceOnUse" x1="22" y1="16" x2="72" y2="84">
        <stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".38" stop-color="#fff" stop-opacity=".08"/>
        <stop offset=".62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/>
      </linearGradient>
      <radialGradient id="${id}-face" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${R}">
        <stop offset="0" stop-color="currentColor" stop-opacity=".16"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <path d="M${cx} ${cy - R + ring} A${R - ring} ${R - ring} 0 0 1 ${cx} ${cy + R - ring} Z" fill="url(#${id}-face)"/>
    <g fill="currentColor" stroke="currentColor">${side}</g>
    <g fill="#000" stroke="#000" opacity=".42">${side}</g>
    <use href="#${id}-t" x=".5" y=".75" stroke="#000" opacity=".45"/>
    <use href="#${id}-b" fill="currentColor" stroke="currentColor"/>
    <use href="#${id}-b" fill="url(#${id}-sheen)" stroke="url(#${id}-sheen)"/>
    <g transform="translate(1.1 1.6)" opacity=".38"><g class="needle" ${turn}>${needle('#000')}</g></g>
    <g class="needle" ${turn}>${needle('var(--needle-color, currentColor)')}${needle(`url(#${id}-sheen)`)}</g>
    <circle cx="${cx + 0.5}" cy="${cy + 0.7}" r="3.8" fill="#000" opacity=".35"/>
    <circle cx="${cx}" cy="${cy}" r="3.8" fill="var(--needle-color, currentColor)"/>
    <circle cx="${cx}" cy="${cy}" r="3.8" fill="url(#${id}-sheen)"/>
  </svg>`;
}

// Custom DRYV capitals: one stroke weight, the R's leg on the V's angle.
let wmN = 0; // each wordmark gets its own clip id, so two on one screen never share one
export function wordmarkSVG({ height = 18, label = 'Dryv', weight = 10.5 } = {}) {
  const H = 100, w = weight, h = w / 2, track = 46;
  const glyphs = {
    D: () => { const R = (H - w) / 2, d = 10; return [`<path d="M${h} ${-H} V${2 * H}"/><path d="M${h} ${h} H${d} A${R} ${R} 0 0 1 ${d} ${H - h} H${h}"/>`, d + R + h]; },
    R: () => { const r = 27 - h, bx = 24, by = h + 2 * r, lx = bx - h * 0.2, s = 0.36; return [`<path d="M${h} ${-H} V${2 * H}"/><path d="M${h} ${h} H${bx} A${r} ${r} 0 0 1 ${bx} ${by} H${h}"/><path d="M${lx} ${by - 2} L${f(lx + (150 - by) * s)} 150"/>`, Math.max(bx + r + h, lx + (H - by) * s + h)]; },
    Y: () => { const W = 62, j = 50; return [`<path d="M${-W * 0.2} ${-j * 0.4} L${W / 2} ${j} L${W * 1.2} ${-j * 0.4}" stroke-linejoin="miter" stroke-miterlimit="30"/><path d="M${W / 2} ${j} V${2 * H}"/>`, W]; },
    V: () => { const W = 66; return [`<path d="M${-W * 0.25} ${-H * 0.5} L${W / 2} ${H} L${W * 1.25} ${-H * 0.5}" stroke-linejoin="miter" stroke-miterlimit="30"/>`, W]; },
  };
  let x = 0, inner = '';
  for (const ch of 'DRYV') { const [g, adv] = glyphs[ch](); inner += `<g transform="translate(${f(x)} 0)">${g}</g>`; x += adv + track; }
  x -= track;
  const vw = x + 2 * w, cid = `wm-clip-${++wmN}`;
  return `<svg class="wordmark" viewBox="${-w} 0 ${f(vw)} ${H}" width="${f(height * vw / H)}" height="${height}" role="img" aria-label="${label}">
    <clipPath id="${cid}"><rect x="${-w * 4}" y="0" width="${f(vw + w * 8)}" height="${H}"/></clipPath>
    <g clip-path="url(#${cid})" fill="none" stroke="currentColor" stroke-width="${w}">${inner}</g></svg>`;
}

// The lockup used in the top bar: Dial beside the wordmark, a little heavier so it reads at a glance.
export const brandHTML = () => `<div class="brand">${dialSVG({ size: 44, mode: 'major', label: '' })}${wordmarkSVG({ height: 23, weight: 12.5 })}</div>`;

// The big centred lockup for first impressions (welcome, sign-in): Dial above the wordmark.
export const brandHeroHTML = ({ dial = 124, word = 38 } = {}) =>
  `<div class="brand-hero">${dialSVG({ size: dial, mode: 'full', label: '', depth: true, cls: 'sweep' })}${wordmarkSVG({ height: word, weight: 12.5 })}</div>`;
