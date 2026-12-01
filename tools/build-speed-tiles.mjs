// Builds the speed-limit tiles the app uses (app/lib/capture/gps.js) from
// OpenStreetMap roads that have a posted limit (the maxspeed tag).
//
// Input: newline-separated GeoJSON features, as made by
//   osmium tags-filter ontario-latest.osm.pbf w/highway w/maxspeed -o roads.pbf
//   osmium export roads.pbf -f geojsonseq -o roads.geojsonseq
// Output: one small JSON file per ~2 km square in OUT_DIR, named like the app
// expects ("<lat index>_<lng index>.json"), each a list of
//   { s: limit in km/h, p: [[lat, lng], ...], oneway?: true }
//
// Usage: node tools/build-speed-tiles.mjs roads.geojsonseq app/speed

import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { tileKey, GPS } from '../app/lib/capture/gps.js';

// "50", "50 km/h", "30 mph", "CA:urban" (Ontario default 50), etc.
export function parseMaxspeed(v) {
  if (!v) return null;
  const s = String(v).trim().toLowerCase();
  if (s === 'ca:on:urban' || s === 'ca:urban') return 50;
  if (s === 'ca:on:rural' || s === 'ca:rural') return 80;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(km\/h|kmh|kph|mph)?$/);
  if (!m) return null; // "signals", "none", "variable", ranges: skip, never guess
  const n = parseFloat(m[1]);
  const kmh = m[2] === 'mph' ? Math.round(n * 1.609) : Math.round(n);
  return kmh >= 10 && kmh <= 130 ? kmh : null;
}

const r5 = (x) => Math.round(x * 1e5) / 1e5; // about 1 m

// Drop points that sit within ~2 m of the straight line between neighbours.
export function simplify(pts, tolDeg = 0.00002) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, bd = tolDeg;
    for (let i = a + 1; i < b; i++) {
      const [y0, x0] = pts[a], [y1, x1] = pts[b], [y, x] = pts[i];
      const L = Math.hypot(y1 - y0, x1 - x0) || 1e-12;
      const d = Math.abs((x1 - x0) * (y0 - y) - (x0 - x) * (y1 - y0)) / L;
      if (d > bd) { bd = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// Split one road into the tiles it passes through. A piece of road is copied
// into every tile it touches (plus neighbours of its end points), so a fix
// near a tile edge still finds it.
export function addRoad(tiles, limit, coords, oneway) {
  const p = simplify(coords.map(([lng, lat]) => [r5(lat), r5(lng)]));
  const keys = new Set();
  for (const [lat, lng] of p) {
    for (const dy of [-0.0003, 0, 0.0003]) for (const dx of [-0.0004, 0, 0.0004]) keys.add(tileKey(lat + dy, lng + dx));
  }
  // long straight pieces can cross a tile without a point in it: sample along them
  for (let i = 1; i < p.length; i++) {
    const steps = Math.ceil(Math.max(Math.abs(p[i][0] - p[i - 1][0]), Math.abs(p[i][1] - p[i - 1][1])) / (GPS.tileDeg / 4));
    for (let k = 1; k < steps; k++) keys.add(tileKey(p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / steps, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / steps));
  }
  const way = oneway ? { s: limit, p, oneway: true } : { s: limit, p };
  for (const k of keys) (tiles[k] ||= []).push(way);
}

async function main() {
  const [input, outDir] = process.argv.slice(2);
  if (!input || !outDir) { console.error('Usage: node tools/build-speed-tiles.mjs roads.geojsonseq app/speed'); process.exit(1); }
  const tiles = {};
  let roads = 0, skipped = 0;
  const rl = createInterface({ input: createReadStream(input), crlfDelay: Infinity });
  for await (let line of rl) {
    line = line.replace(/^\x1e/, '').trim(); // geojsonseq record separator
    if (!line) continue;
    const f = JSON.parse(line);
    const props = f.properties || {};
    const limit = parseMaxspeed(props.maxspeed);
    if (!limit || f.geometry?.type !== 'LineString') { skipped++; continue; }
    addRoad(tiles, limit, f.geometry.coordinates, props.oneway === 'yes');
    roads++;
  }
  mkdirSync(outDir, { recursive: true });
  for (const [k, ways] of Object.entries(tiles)) writeFileSync(`${outDir}/${k}.json`, JSON.stringify(ways));
  writeFileSync(`${outDir}/index.json`, JSON.stringify({ built: new Date().toISOString().slice(0, 10), roads, tiles: Object.keys(tiles).length, source: 'OpenStreetMap contributors, ODbL' }));
  console.log(`${roads} roads with a posted limit, ${skipped} skipped, ${Object.keys(tiles).length} tiles`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
