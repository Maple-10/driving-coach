import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES, startCity, readWeather, weatherKind, cityTime } from '../lib/citybar.js';

const now = Date.parse('2027-01-02T00:30:00Z');
const item = (temp, code, ts = '2027-01-02T00:00:00Z') => ({ properties: { currentConditions: { timestamp: { en: ts }, temperature: { value: { en: temp } }, iconCode: { value: code } } } });

test('weather: reads temperature and kind', () => {
  assert.deepEqual(readWeather(item(0.5, 16), now), { temp: 1, kind: 'snow' });
  assert.deepEqual(readWeather(item(-5.6, 32), now), { temp: -6, kind: 'partly' });
});
test('weather: a little below zero is 0, never -0', () => assert.ok(Object.is(readWeather(item(-0.3, 16), now).temp, 0)));
test('weather: no picture code still gives the temperature', () => assert.deepEqual(readWeather(item(2.7, undefined), now), { temp: 3, kind: null }));
test('weather: missing or old readings show nothing', () => {
  for (const bad of [null, {}, item(undefined, 1), item(null, 1), item(3, 1, '2027-01-01T20:00:00Z'), item(3, 1, 'x')]) assert.equal(readWeather(bad, now), null);
});
test('weather: unknown picture codes are not guessed', () => { assert.equal(weatherKind(29), null); assert.equal(weatherKind(99), null); });
test('city: saved choice wins, then the time zone, then Toronto', () => {
  assert.equal(startCity('on-118', 'America/Toronto').name, 'Ottawa');
  assert.equal(startCity(null, 'America/Winnipeg').name, 'Kenora');
  assert.equal(startCity('gone', 'Africa/Lagos').name, 'Toronto');
});
test('city: codes are unique and the time is the city\'s own', () => {
  assert.equal(new Set(CITIES.map((c) => c.id)).size, CITIES.length);
  assert.match(cityTime('America/Toronto', 'en-CA', new Date(now)), /^7:30/);
  // Kenora: UTC-5 all year, so level with Toronto in winter and an hour behind in summer.
  const at = (name, iso) => cityTime(CITIES.find((c) => c.name === name).tz, 'en-CA', new Date(iso));
  assert.match(at('Kenora', '2027-01-02T00:30:00Z'), /^7:30/);
  assert.match(at('Kenora', '2027-07-02T00:30:00Z'), /^7:30/);
  assert.match(at('Toronto', '2027-07-02T00:30:00Z'), /^8:30/);
});
