import test from 'node:test';
import assert from 'node:assert/strict';
import { GPS, tileKey, limitAt, speedingEpisodes, harshEvents, withLimits } from '../lib/capture/gps.js';
import { parseMaxspeed, simplify, addRoad } from '../../tools/build-speed-tiles.mjs';

test('posted limits are read from OpenStreetMap tags, and odd ones are skipped', () => {
  assert.equal(parseMaxspeed('50'), 50);
  assert.equal(parseMaxspeed('80 km/h'), 80);
  assert.equal(parseMaxspeed('30 mph'), 48);
  assert.equal(parseMaxspeed('CA:ON:urban'), 50);
  assert.equal(parseMaxspeed('CA:rural'), 80);
  for (const v of ['signals', 'none', 'variable', '40;60', '', null, '5', '300']) assert.equal(parseMaxspeed(v), null, String(v));
});

test('simplify keeps the shape of a road', () => {
  const straight = Array.from({ length: 20 }, (_, i) => [43.6 + i * 0.0001, -79.4]);
  assert.equal(simplify(straight).length, 2);
  const bend = [[43.6, -79.4], [43.601, -79.4], [43.601, -79.399]];
  assert.equal(simplify(bend).length, 3);
});

// A north-south 60 road and a parallel 80 road 200 m east, both crossing tile edges.
function tiles() {
  const t = {};
  addRoad(t, 60, [[-79.3999, 43.55], [-79.3999, 43.65]], false);    // [lng, lat], like GeoJSON
  addRoad(t, 80, [[-79.3974, 43.55], [-79.3974, 43.65]], true);
  return t;
}

test('the limit is found in every tile a long road crosses, including near edges', () => {
  const t = tiles();
  for (let lat = 43.552; lat < 43.648; lat += 0.0013) {
    const g = withLimits([{ t: 0, lat, lng: -79.3999, heading: 0, speed: 50 }], t)[0];
    assert.equal(g.limit, 60, `lat ${lat.toFixed(4)} tile ${tileKey(lat, -79.3999)}`);
  }
});

test('one-way roads only match when driven the right way; unsure spots say nothing', () => {
  const t = tiles();
  const at = (lng, heading) => withLimits([{ t: 0, lat: 43.6, lng, heading }], t)[0].limit;
  assert.equal(at(-79.3974, 0), 80);
  assert.equal(at(-79.3974, 180), null);       // against a one-way: not this road
  assert.equal(at(-79.3999, 180), 60);         // two-way road, either direction
  assert.equal(at(-79.3987, 0), null);         // halfway between roads: on neither
  assert.equal(limitAt({ lat: 43.6, lng: -79.3999, acc: 40 }, t[tileKey(43.6, -79.3999)]), null); // poor fix
  // a road with a different limit within 30 m (ramp, bridge): stay quiet
  const ramp = {}; addRoad(ramp, 60, [[-79.3999, 43.59], [-79.3999, 43.61]], false); addRoad(ramp, 100, [[-79.3996, 43.59], [-79.3996, 43.61]], false);
  assert.equal(withLimits([{ t: 0, lat: 43.6, lng: -79.3999, heading: 0 }], ramp)[0].limit, null);
});

test('speeding is only a fault when well over the limit for a while', () => {
  const run = (over, secs) => speedingEpisodes(Array.from({ length: secs + 1 }, (_, i) => ({ t: i, speed: 60 + over, limit: 60 })));
  assert.equal(run(4, 20)[0].sure, false);              // inside GPS error: tip only
  assert.equal(run(GPS.overSure + 2, 3)[0].sure, false); // too short
  assert.equal(run(GPS.overSure + 2, 8)[0].sure, true);
  assert.equal(run(0, 30).length, 0);
});

test('hard braking needs a real, sustained stop; one bad GPS reading is ignored', () => {
  const brake = (perSec) => harshEvents(Array.from({ length: 8 }, (_, i) => ({ t: i, speed: Math.max(0, 60 - (i >= 2 ? (i - 1) * perSec : 0)) })));
  const hard = brake(0.5 * 9.81 * 3.6);   // 0.5 g
  assert.equal(hard.length, 1); assert.equal(hard[0].kind, 'brake'); assert.equal(hard[0].sure, true);
  assert.equal(brake(0.2 * 9.81 * 3.6).length, 0); // gentle stop
  const glitch = [0, 1, 2, 3, 4].map((t) => ({ t, speed: t === 2 ? 20 : 60 }));
  assert.equal(harshEvents(glitch).length, 0);
  const inaccurate = Array.from({ length: 6 }, (_, i) => ({ t: i, speed: 60 - i * 18, acc: 50 }));
  assert.equal(harshEvents(inaccurate).length, 0);
});
