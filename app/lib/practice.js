// Practice features built on the camera evidence: the mock G2 test, skill
// streaks, badges, trouble spots and the supervising driver's brief.
// Pure functions, no browser APIs (tested in Node).

import { countsForReadiness } from './coach.js';

const CHECK_SKILLS = new Set(['check-turn', 'check-lane']);
const doneOldestFirst = (drives) => drives.filter((d) => d.status === 'done' && d.report).sort((a, b) => a.createdAt - b.createdAt);

// --- mock G2 test ----------------------------------------------------------
// A G2 road test takes about 20 minutes. Dryv's own practice rule (not the
// official marking sheet, which DriveTest does not publish): a rolling stop
// fails, and so do 3 or more missed shoulder checks. Every mark links to the
// moment on video, which is what no examiner can give you.
export const MOCK = { minutes: 20, minSeconds: 12 * 60, maxMissedChecks: 2, minMoments: 3 };

export function mockVerdict(report, durationSec) {
  const ev = report?.events || [];
  const rows = [
    { id: 'turns', skill: 'check-turn', label: 'Left and right turns' },
    { id: 'lanes', skill: 'check-lane', label: 'Lane changes' },
    { id: 'stops', skill: 'stop', label: 'Stop signs' },
  ].map((r) => {
    const mine = ev.filter((e) => e.skill === r.skill);
    const marks = mine.filter((e) => !e.ok);
    return { ...r, total: mine.length, marks: marks.length, markIds: marks.map((e) => e.id) };
  });
  const rolling = rows.find((r) => r.skill === 'stop').marks;
  const missedChecks = rows.filter((r) => CHECK_SKILLS.has(r.skill)).reduce((n, r) => n + r.marks, 0);
  const reasons = [];
  if (rolling) reasons.push({ key: 'rolling', n: rolling });
  if (missedChecks > MOCK.maxMissedChecks) reasons.push({ key: 'checks', n: missedChecks });
  let result = reasons.length ? 'fail' : 'pass';
  if (!reasons.length && ((durationSec ?? 0) < MOCK.minSeconds || ev.length < MOCK.minMoments)) result = 'incomplete';
  return { result, reasons, rows, marks: rows.reduce((n, r) => n + r.marks, 0) };
}

// --- skill streaks -----------------------------------------------------------
// Not "days in a row" (that pushes learners to drive just to keep a number).
// Instead: shoulder checks and full stops done right in a row, on camera.
export function skillStreaks(drives) {
  const out = { checks: { current: 0, best: 0 }, stops: { current: 0, best: 0 } };
  for (const d of doneOldestFirst(drives)) {
    for (const e of [...d.report.events].sort((a, b) => a.t - b.t)) {
      const s = e.skill === 'stop' ? out.stops : CHECK_SKILLS.has(e.skill) ? out.checks : null;
      if (!s) continue;
      s.current = e.ok ? s.current + 1 : 0;
      s.best = Math.max(s.best, s.current);
    }
  }
  return out;
}

// --- badges ------------------------------------------------------------------
// Few on purpose, and each one is earned by something the cameras saw.
export const BADGES = [
  { id: 'first', title: 'First drive', how: 'Finish your first checked drive.' },
  { id: 'clean', title: 'Clean drive', how: 'A drive with at least 3 checked moments and nothing to fix.' },
  { id: 'checks10', title: 'Head on a swivel', how: '10 shoulder checks in a row.' },
  { id: 'stops10', title: 'Full stop', how: '10 full stops in a row.' },
  { id: 'mock', title: 'Mock test passed', how: 'Pass a mock G2 test.' },
  { id: 'mock3', title: 'Test ready', how: 'Pass 3 mock tests in a row.' },
];

export function earnedBadges(drives) {
  const list = doneOldestFirst(drives);
  const got = new Set();
  let mockRun = 0;
  const run = { checks: 0, stops: 0 };
  for (const d of list) {
    got.add('first');
    const r = d.report;
    if (r.events.length >= 3 && !r.fixes.length) got.add('clean');
    for (const e of [...r.events].sort((a, b) => a.t - b.t)) {
      const k = e.skill === 'stop' ? 'stops' : CHECK_SKILLS.has(e.skill) ? 'checks' : null;
      if (!k) continue;
      run[k] = e.ok ? run[k] + 1 : 0;
      if (run.checks >= 10) got.add('checks10');
      if (run.stops >= 10) got.add('stops10');
    }
    if (d.mode === 'mock') {
      const v = mockVerdict(r, d.durationSec);
      if (v.result === 'pass') { got.add('mock'); mockRun++; if (mockRun >= 3) got.add('mock3'); }
      else if (v.result === 'fail') mockRun = 0;
    }
  }
  return got;
}

// Badges this drive earned that weren't earned before it.
export function newBadgesFor(drive, drives) {
  const before = earnedBadges(drives.filter((d) => d.id !== drive.id && d.createdAt < drive.createdAt));
  const after = earnedBadges(drives.filter((d) => d.createdAt <= drive.createdAt));
  return BADGES.filter((b) => after.has(b.id) && !before.has(b.id));
}

// --- trouble spots -------------------------------------------------------------
// Corners where the same mistake keeps happening, from GPS + camera. Only
// places you actually drove; no invented test routes.
export function metres(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Every place you've driven through a checked moment, with its history in
// order. A spot is "trouble" after 2+ misses, and "fixed" once the last two
// times there were done right.
function spotHistory(drives, radius) {
  const spots = [];
  for (const d of doneOldestFirst(drives)) {
    for (const e of [...d.report.events].sort((a, b) => a.t - b.t)) {
      if (e.lat == null) continue;
      let s = spots.find((x) => metres(x, e) <= radius);
      if (!s) { s = { lat: e.lat, lng: e.lng, total: 0, missed: 0, skills: {}, last: null, history: [] }; spots.push(s); }
      s.total++;
      s.history.push({ ok: e.ok, driveId: d.id, eventId: e.id });
      if (!e.ok) {
        s.missed++;
        s.skills[e.skill] = (s.skills[e.skill] || 0) + 1;
        s.last = { driveId: d.id, eventId: e.id };
      }
    }
  }
  return spots
    .filter((s) => s.missed >= 2)
    .map((s) => {
      const tail = s.history.slice(-2);
      const fixed = tail.length === 2 && tail.every((h) => h.ok) && s.history.findLastIndex((h) => !h.ok) < s.history.length - 2;
      return { ...s, fixed, fixedBy: fixed ? tail[1].driveId : null, skill: Object.entries(s.skills).sort((a, b) => b[1] - a[1])[0][0] };
    });
}

const withCentre = (centre) => (s) => ({ ...s, fromCentre: centre?.lat != null ? Math.round(metres(centre, s)) : null });

export function troubleSpots(drives, { radius = 60, centre = null } = {}) {
  return spotHistory(drives, radius)
    .filter((s) => !s.fixed)
    .map(withCentre(centre))
    .sort((a, b) => b.missed - a.missed || b.missed / b.total - a.missed / a.total)
    .slice(0, 5);
}

// Corners you used to miss and have now done right twice in a row.
export function fixedSpots(drives, { radius = 60, centre = null } = {}) {
  return spotHistory(drives, radius).filter((s) => s.fixed).map(withCentre(centre));
}

// Spots this drive turned from trouble into fixed.
export function spotsFixedBy(drive, drives, opts = {}) {
  const upTo = drives.filter((d) => d.createdAt <= drive.createdAt);
  return fixedSpots(upTo, opts).filter((s) => s.fixedBy === drive.id);
}

// One thing to work on next drive, chosen from this learner's own evidence:
// a corner they keep missing first, then their weakest skill, then a mock
// test if the test is close and they haven't passed one yet.
export function todaysFocus(drives, readinessResult, { centre = null, daysToTest = null } = {}) {
  const done = drives.filter((d) => d.status === 'done' && d.report);
  if (!done.length) return null;
  const spots = troubleSpots(done, { centre });
  if (spots.length) {
    const skill = spots[0].skill;
    return { kind: 'spot', skill, spots: spots.filter((s) => s.skill === skill).length };
  }
  const items = (readinessResult?.items || []).filter((i) => i.skill);
  const practise = items.filter((i) => i.status === 'practise').sort((a, b) => a.score - b.score)[0];
  if (practise) return { kind: 'skill', skill: practise.skill };
  const mockPassed = done.some((d) => d.mode === 'mock' && mockVerdict(d.report, d.durationSec).result === 'pass');
  if (daysToTest != null && daysToTest >= 0 && daysToTest <= 21 && !mockPassed) return { kind: 'mock' };
  const unseen = items.find((i) => i.status === 'not-seen');
  if (unseen) return { kind: 'unseen', skill: unseen.skill };
  return null;
}

// An honest answer to "am I ready for the G2?". Every line must pass.
export const READY_RULES = { percent: 85, mocksInARow: 2 };
export function readyVerdict(drives, readinessResult) {
  const done = doneOldestFirst(drives);
  const mocks = done.filter((d) => d.mode === 'mock').map((d) => mockVerdict(d.report, d.durationSec).result).filter((r) => r !== 'incomplete');
  let run = 0;
  for (const r of mocks) run = r === 'pass' ? run + 1 : 0;
  // A skill still marked "Practise" (or never seen) blocks a yes, even at 85%+.
  // 'not-checked' skills (the coach couldn't measure them on these drives) don't count either way.
  const notReady = (readinessResult?.items || []).filter((i) => countsForReadiness(i) && i.status !== 'ready').length;
  const spots = troubleSpots(done).length;
  const items = [
    { key: 'percent', ok: (readinessResult?.percent ?? 0) >= READY_RULES.percent, value: readinessResult?.percent ?? null },
    { key: 'mocks', ok: run >= READY_RULES.mocksInARow, value: run },
    { key: 'spots', ok: done.length > 0 && spots === 0, value: spots },
    { key: 'skills', ok: done.length > 0 && notReady === 0, value: notReady },
  ];
  return { ready: items.every((i) => i.ok), items };
}

// How many checked drives started near the test centre.
export function drivesNearCentre(drives, centre, km = 5) {
  if (centre?.lat == null) return 0;
  return doneOldestFirst(drives).filter((d) => {
    const p = d.report.events.find((e) => e.lat != null);
    return p && metres(centre, p) <= km * 1000;
  }).length;
}

export function daysUntil(dateStr, now = Date.now()) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(+d)) return null;
  return Math.round((d - new Date(new Date(now).toDateString())) / 864e5 - 0.5);
}

export const mapsLink = (s) => `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`;
