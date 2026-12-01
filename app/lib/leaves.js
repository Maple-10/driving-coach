// Dryv falling leaves: a calm, slow live background drawn on one <canvas>.
// Champagne maple-leaf outlines drift down with a gentle sway. Pauses when the
// tab is hidden and stays still when the phone asks for reduced motion.
export function startLeaves(canvas, { count = 14 } = {}) {
  let color = '214,194,159', paused = false;
  const readColor = () => { color = getComputedStyle(document.documentElement).getPropertyValue('--leaf').trim() || color; };
  readColor(); new MutationObserver(readColor).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // One maple leaf, unit size (about 1 x 1), centred on 0,0.
  const leaf = new Path2D('M0.000 -0.405 L0.060 -0.285 L0.150 -0.325 L0.120 -0.105 L0.250 -0.235 L0.280 -0.155 L0.430 -0.185 L0.380 -0.055 L0.450 -0.025 L0.250 0.145 L0.300 0.245 L0.030 0.215 L0.030 0.405 L-0.030 0.405 L-0.030 0.215 L-0.300 0.245 L-0.250 0.145 L-0.450 -0.025 L-0.380 -0.055 L-0.430 -0.185 L-0.280 -0.155 L-0.250 -0.235 L-0.120 -0.105 L-0.150 -0.325 L-0.060 -0.285 Z');
  let W, H, dpr, leaves = [], raf, last = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const make = (y) => {
    const depth = Math.random();                      // 0 far, 1 near
    return { x: rnd(0, W), y: y ?? rnd(-H, H), s: 16 + depth * 22, d: depth,
      vy: 8 + depth * 14, sway: rnd(10, 26), ph: rnd(0, 6.28), sp: rnd(.3, .7),
      r: rnd(0, 6.28), vr: rnd(-.35, .35), flip: rnd(0, 6.28) };
  };
  function size() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;               // the canvas is fixed to the viewport (and may be hidden)
    canvas.width = W * dpr; canvas.height = H * dpr;
    if (!leaves.length) leaves = Array.from({ length: count }, () => make());
    else for (const l of leaves) if (l.x > W) l.x = rnd(0, W);
    if (reduce) draw(0);                              // still leaves: redraw at the new size
  }
  function draw(t) {
    const dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    for (const l of leaves) {
      if (!reduce) { l.y += l.vy * dt; l.ph += l.sp * dt; l.r += l.vr * dt; l.flip += .9 * dt; }
      if (l.y > H + 40) Object.assign(l, make(-40));
      const x = l.x + Math.sin(l.ph) * l.sway;
      ctx.save(); ctx.translate(x, l.y); ctx.rotate(l.r + Math.sin(l.ph) * .4);
      ctx.scale(l.s * Math.cos(l.flip) , l.s);            // slow 3D flip
      ctx.lineWidth = 1.2 / l.s; ctx.strokeStyle = `rgba(${color},${.4 + l.d * .35})`;
      ctx.fillStyle = `rgba(${color},${.12 + l.d * .16})`;
      ctx.fill(leaf); ctx.stroke(leaf); ctx.restore();
    }
    if (!reduce) raf = requestAnimationFrame(draw);
  }
  addEventListener('resize', size);
  const vis = () => { cancelAnimationFrame(raf); if (!document.hidden && !paused) { last = performance.now(); raf = requestAnimationFrame(draw); } };
  document.addEventListener('visibilitychange', vis);
  size(); vis();
  canvas.hidden = false;
  // Pause while the cameras run, to save battery.
  return { pause() { paused = true; canvas.hidden = true; cancelAnimationFrame(raf); }, resume() { if (!paused) return; paused = false; canvas.hidden = false; vis(); } };
}
