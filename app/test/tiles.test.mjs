import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { addRoad, inPolygons, markBusiness, signalTiles } from '../../tools/build-speed-tiles.mjs';
import { tileKey, limitAt } from '../lib/capture/gps.js';
import { roadKind } from '../lib/capture/route.js';

const square = (lng, lat, d) => [[[lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]]];

test('points inside a business area, not in its hole', () => {
  const shop = [square(-79.38, 43.65, 0.001)[0], square(-79.38, 43.65, 0.0002)[0]];
  assert.equal(inPolygons([-79.3805, 43.6505], [shop]), true);
  assert.equal(inPolygons([-79.38, 43.65], [shop]), false, 'in the hole');
  assert.equal(inPolygons([-79.37, 43.65], [shop]), false);
});

test('roads through a business area are marked b; the rest keep their kind', () => {
  const tiles = {};
  const main = addRoad(tiles, 50, [[-79.3809, 43.6505], [-79.3801, 43.6505]], false);
  const side = addRoad(tiles, null, [[-79.39, 43.66], [-79.389, 43.66]], false, 'r');
  assert.equal(markBusiness([main, side], [square(-79.3805, 43.6505, 0.001)]), 1);
  assert.equal(main.c, 'b');
  assert.equal(side.c, 'r');
  assert.equal(side.s, null);
});

test('a street with no posted limit never changes the speed limit the app finds', () => {
  const p = [[43.65, -79.381], [43.65, -79.379]];
  const fix = { lat: 43.65, lng: -79.38, heading: 90, acc: 5 };
  assert.equal(limitAt(fix, [{ s: 40, p }, { s: null, c: 'r', p }]), 40);
  assert.equal(limitAt(fix, [{ s: null, c: 'r', p }]), null);
});

test('traffic lights are cut into the same tiles', () => {
  const st = signalTiles([[-79.375, 43.655], [-79.3751, 43.6551], [-75.7, 45.42]]);
  assert.equal(Object.keys(st).length, 2);
  assert.equal(st[tileKey(43.655, -79.375)].length, 2);
});

test('the tile builder end to end: limits, street kinds and traffic lights', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dryv-tiles-'));
  const line = (props, coords) => `\x1e${JSON.stringify({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } })}\n`;
  writeFileSync(join(dir, 'roads.geojsonseq'),
    line({ highway: 'secondary', maxspeed: '60' }, [[-79.3809, 43.6505], [-79.3801, 43.6505]]) +
    line({ highway: 'residential' }, [[-79.39, 43.66], [-79.389, 43.66]]) +
    line({ highway: 'service' }, [[-79.37, 43.64], [-79.369, 43.64]]));
  writeFileSync(join(dir, 'shops.geojsonseq'), `${JSON.stringify({ type: 'Feature', properties: { landuse: 'retail' }, geometry: { type: 'Polygon', coordinates: square(-79.3805, 43.6505, 0.001) } })}\n`);
  writeFileSync(join(dir, 'lights.geojsonseq'), `${JSON.stringify({ type: 'Feature', properties: { highway: 'traffic_signals' }, geometry: { type: 'Point', coordinates: [-79.3805, 43.6505] } })}\n`);
  const tool = new URL('../../tools/build-speed-tiles.mjs', import.meta.url).pathname;
  execFileSync('node', [tool, join(dir, 'roads.geojsonseq'), join(dir, 'speed'), '--landuse', join(dir, 'shops.geojsonseq'), '--signals', join(dir, 'lights.geojsonseq'), join(dir, 'signals')]);
  const idx = JSON.parse(readFileSync(join(dir, 'speed', 'index.json'), 'utf8'));
  assert.deepEqual([idx.roads, idx.residential, idx.business], [1, 1, 1]);
  const tiles = {};
  for (const f of readdirSync(join(dir, 'speed')).filter((x) => x !== 'index.json')) tiles[f.replace('.json', '')] = JSON.parse(readFileSync(join(dir, 'speed', f), 'utf8'));
  assert.equal(roadKind({ lat: 43.6505, lng: -79.3805 }, tiles), 'b');
  assert.equal(roadKind({ lat: 43.66, lng: -79.3895 }, tiles), 'r');
  assert.equal(limitAt({ lat: 43.6505, lng: -79.3805, heading: 90, acc: 5 }, tiles[tileKey(43.6505, -79.3805)]), 60);
  const lights = JSON.parse(readFileSync(join(dir, 'signals', `${tileKey(43.6505, -79.3805)}.json`), 'utf8'));
  assert.deepEqual(lights, [[43.6505, -79.3805]]);
});
