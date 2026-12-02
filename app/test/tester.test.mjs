import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClock, driveExport, realDriveReport, EXPORT_FORMAT } from '../lib/tester.js';
import { summarise, applyFeedback } from '../lib/coach.js';

test('times are read as m:ss, h:mm:ss or plain seconds', () => {
  assert.equal(parseClock('4:05'), 245);
  assert.equal(parseClock(' 1:02:03 '), 3723);
  assert.equal(parseClock('90'), 90);
  assert.equal(parseClock('4:75'), null);
  assert.equal(parseClock('abc'), null);
  assert.equal(parseClock(''), null);
});

test('an export holds the numbers and answers, never video', () => {
  const drive = { id: 'd1', createdAt: 5, durationSec: 600, source: 'app', samples: { road: [{ t: 0 }], driver: [], engine: 2 }, gps: [], verdicts: { 0: 'wrong' }, missed: [{ t: 30, skill: 'stop' }], report: { events: [] } };
  const ex = driveExport({ ...drive, videoBlob: 'x' }, { version: 'v13', now: 0 });
  assert.equal(ex.format, EXPORT_FORMAT);
  assert.equal(ex.appVersion, 'v13');
  assert.deepEqual(ex.missed, drive.missed);
  assert.ok(!JSON.stringify(ex).includes('videoBlob'));
});

test('real-drive report: precision, recall and accuracy per skill', () => {
  const events = [
    { id: 0, skill: 'stop', ok: false, parts: [{ skill: 'stop', ok: false }] },
    { id: 1, skill: 'stop', ok: false, parts: [{ skill: 'stop', ok: false }] },
    { id: 2, skill: 'stop', ok: true, parts: [{ skill: 'stop', ok: true }] },
    { id: 3, skill: 'check-lane', ok: false, parts: [{ skill: 'check-lane', ok: false }, { skill: 'signal', ok: true }] },
  ];
  const verdicts = { 0: 'right', 1: 'wrong', 2: 'right', 3: 'right' };
  const report = applyFeedback(summarise(events), verdicts);
  const ex = driveExport({ id: 'a', durationSec: 1200, report, verdicts, missed: [{ t: 9, skill: 'stop' }] });
  const r = realDriveReport([ex, { format: 'something-else' }]);
  assert.equal(r.drives, 1);
  assert.equal(r.minutes, 20);
  const stop = r.rows.find((x) => x.skill === 'stop');
  assert.equal(stop.flagged, 2);
  assert.equal(stop.precision, 50);     // 1 of the 2 answered was real
  assert.equal(stop.recall, 50);        // 1 caught, 1 added by the tester
  assert.equal(stop.passAccuracy, 100);
  const sig = r.rows.find((x) => x.skill === 'signal');
  assert.equal(sig.passed, 1);
  assert.equal(sig.passAccuracy, 100);
});
