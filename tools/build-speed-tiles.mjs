// Builds the speed-limit tiles the app uses (app/lib/capture/gps.js) from
// OpenStreetMap roads that have a posted limit (the maxspeed tag).
//
// Input: newline-separated GeoJSON features, as made by
//   osmium tags-filter ontario-latest.osm.pbf w/highway w/maxspeed -o roads.pbf
//   osmium export roads.pbf -f geojsonseq -o roads.geojsonseq
// Output: one small JSON file per ~2 km square in OUT_DIR, named like the app
// expects ("<lat index>_<lng index>.json"), each a list of
//   { s: limit in km/h | null, p: [[lat, lng], ...], oneway?: true, c?: 'r' | 'b' }
// c (for the road-test checklist): 'r' a residential street, 'b' a road in a
// business area (inside land mapped as commercial or retail). Residential
// streets with no posted limit are kept too, with s: null (the app never
// guesses a limit from them).
//
// Optional extras:
//   --landuse shops.geojsonseq   commercial/retail areas, to mark business roads
//   --signals lights.geojsonseq app/signals
//                                traffic lights, one file per tile: [[lat, lng], ...]
//
// Usage: node tools/build-speed-tiles.mjs roads.geojsonseq app/speed [--landuse f] [--signals f dir]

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
export function addRoad(tiles, limit, coords, oneway, kind = null) {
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
  const way = { s: limit ?? null, p };
  if (oneway) way.oneway = true;
  if (kind) way.c = kind;
  for (const k of keys) (tiles[k] ||= []).push(way);
  return way;
}

export const RESIDENTIAL = new Set(['residential', 'living_street']);

// --- business areas: is a point inside a commercial/retail polygon? ----------------
// rings are GeoJSON [lng, lat] lists; polygons: [[outer, hole, ...], ...]
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function inPolygons(pt, polygons) {
  return polygons.some((rings) => inRing(pt, rings[0]) && !rings.slice(1).some((h) => inRing(pt, h)));
}
export function polygonsOf(geometry) {
  if (geometry?.type === 'Polygon') return [geometry.coordinates];
  if (geometry?.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

// Index areas by tile, then mark each road whose middle lies inside one.
export function markBusiness(ways, polygons) {
  const index = {};
  for (const rings of polygons) {
    const keys = new Set(rings[0].map(([lng, lat]) => tileKey(lat, lng)));
    for (const k of keys) (index[k] ||= []).push(rings);
  }
  let n = 0;
  for (const w of ways) {
    const m = w.p[Math.floor(w.p.length / 2)];
    const mid = w.p.length % 2 ? m : [(w.p[w.p.length / 2 - 1][0] + m[0]) / 2, (w.p[w.p.length / 2 - 1][1] + m[1]) / 2];
    const near = index[tileKey(mid[0], mid[1])];
    if (near && inPolygons([mid[1], mid[0]], near)) { w.c = 'b'; n++; }
  }
  return n;
}

// Traffic lights per tile, rounded to about 1 m.
export function signalTiles(points) {
  const out = {};
  for (const [lng, lat] of points) (out[tileKey(lat, lng)] ||= []).push([r5(lat), r5(lng)]);
  return out;
}

async function* features(file) {
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (let line of rl) {
    line = line.replace(/^\x1e/, '').trim(); // geojsonseq record separator
    if (line) yield JSON.parse(line);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, n = 1) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, n + 1).slice(1); };
  const landuse = opt('--landuse')?.[0];
  const [signalsIn, signalsOut] = opt('--signals', 2) || [];
  const [input, outDir] = args;
  if (!input || !outDir) { console.error('Usage: node tools/build-speed-tiles.mjs roads.geojsonseq app/speed [--landuse shops.geojsonseq] [--signals lights.geojsonseq app/signals]'); process.exit(1); }
  const tiles = {};
  const ways = [];
  let roads = 0, residential = 0, skipped = 0;
  for await (const f of features(input)) {
    const props = f.properties || {};
    const limit = parseMaxspeed(props.maxspeed);
    const kind = RESIDENTIAL.has(props.highway) ? 'r' : null;
    if ((!limit && !kind) || f.geometry?.type !== 'LineString') { skipped++; continue; }
    ways.push(addRoad(tiles, limit, f.geometry.coordinates, props.oneway === 'yes', kind));
    if (limit) roads++;
    if (kind) residential++;
  }
  let business = 0;
  if (landuse) {
    const polys = [];
    for await (const f of features(landuse)) polys.push(...polygonsOf(f.geometry));
    business = markBusiness(ways, polys);
    console.log(`${polys.length} business areas`);
  }
  mkdirSync(outDir, { recursive: true });
  for (const [k, w] of Object.entries(tiles)) writeFileSync(`${outDir}/${k}.json`, JSON.stringify(w));
  writeFileSync(`${outDir}/index.json`, JSON.stringify({ built: new Date().toISOString().slice(0, 10), roads, residential, business, tiles: Object.keys(tiles).length, source: 'OpenStreetMap contributors, ODbL' }));
  console.log(`${roads} roads with a posted limit, ${residential} residential streets, ${business} roads in business areas, ${skipped} skipped, ${Object.keys(tiles).length} tiles`);
  if (signalsIn && signalsOut) {
    const pts = [];
    for await (const f of features(signalsIn)) if (f.geometry?.type === 'Point') pts.push(f.geometry.coordinates);
    const st = signalTiles(pts);
    mkdirSync(signalsOut, { recursive: true });
    for (const [k, p] of Object.entries(st)) writeFileSync(`${signalsOut}/${k}.json`, JSON.stringify(p));
    console.log(`${pts.length} traffic lights in ${Object.keys(st).length} tiles`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
