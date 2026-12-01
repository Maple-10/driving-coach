// Turns raw findings into what the driver sees: one score, the top 3 fixes,
// and G2 readiness. Pure functions, no browser APIs (tested in Node).

import {
  detectHeadChecks, detectStops, findMissedChecks, combineManeuvers, attachSpeed, distanceKm,
} from './analysis.js';

// How much each mistake costs. Rolling stops cost more: examiners treat them
// as a serious error on the Ontario test.
export const PENALTY = { 'check-lane': 6, 'check-turn': 6, stop: 10 };

export const SKILL_COPY = {
  'check-lane': {
    title: 'Shoulder check before lane changes',
    tip: 'Mirror, signal, then a quick look over your shoulder before you steer.',
    why: 'Mirrors do not show the blind spot beside your rear door.',
  },
  'check-turn': {
    title: 'Shoulder check before turns',
    tip: 'Before turning, glance over the shoulder on the side you are turning to, for bikes and people.',
    why: 'Cyclists and pedestrians can be beside you where mirrors do not reach.',
  },
  stop: {
    title: 'Full stop at stop signs',
    tip: 'Stop fully behind the line, count "one-thousand-one", then go.',
    why: 'Examiners mark a rolling stop every time. It can fail the test on its own.',
  },
};

function fmtTime(t) {
  t = Math.max(0, Math.round(t));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

// Run every detector over a drive's samples.
// samples: { road: [...], driver: [...] | null, gps: [...] | null, manual: [...] }
export function findAll(samples) {
  const road = attachSpeed(samples.road || [], samples.gps);
  const driver = samples.driver && samples.driver.length ? samples.driver : null;
  const stops = detectStops(road);
  let checks = [], headChecks = [];
  if (driver) {
    headChecks = detectHeadChecks(driver);
    const maneuvers = [...combineManeuvers(road, samples.gps), ...(samples.manual || [])].sort((a, b) => a.t - b.t);
    checks = findMissedChecks(maneuvers, headChecks);
  }
  return { stops, checks, headChecks, hasDriver: !!driver };
}

// One list of events the driver can watch, good and bad.
export function toEvents(findings) {
  const events = [];
  for (const c of findings.checks) {
    const skill = c.kind === 'turn' ? 'check-turn' : 'check-lane';
    const what = c.kind === 'turn' ? `${cap(c.direction)} turn` : `Lane change${c.direction ? ` ${c.direction}` : ''}`;
    events.push({
      t: c.t, skill, ok: c.checked,
      title: c.checked ? `${what}: shoulder check seen` : `${what}: no shoulder check`,
      detail: c.checked ? `You turned your head at ${fmtTime(c.checkAt)}.` : 'No head turn in the 5 seconds before.',
      side: c.direction || '', kind: c.kind, direction: c.direction || null, checkAt: c.checkAt ?? null,
    });
  }
  for (const s of findings.stops) {
    let detail;
    if (s.fullStop) detail = `Stopped for about ${s.stoppedFor.toFixed(1)} s.`;
    else if (s.lowestKmh != null) detail = `Rolled through at ${s.lowestKmh} km/h.`;
    else detail = 'The car kept moving past the sign.';
    events.push({ t: s.t, skill: 'stop', ok: s.fullStop, title: s.fullStop ? 'Stop sign: full stop' : 'Stop sign: rolling stop', detail, kmh: s.lowestKmh, stoppedFor: s.fullStop ? +s.stoppedFor.toFixed(1) : null });
  }
  return events.sort((a, b) => a.t - b.t).map((e, i) => ({ ...e, id: i }));
}

// The drive report: score, top 3 fixes, what went well.
export function buildReport(samples, meta = {}) {
  const findings = findAll(samples);
  const events = placeEvents(toEvents(findings), samples.gps);
  const bySkill = {};
  for (const e of events) {
    const s = (bySkill[e.skill] ||= { skill: e.skill, total: 0, missed: 0, events: [] });
    s.total++; if (!e.ok) { s.missed++; s.events.push(e.id); }
  }
  const penalty = events.filter((e) => !e.ok).reduce((p, e) => p + PENALTY[e.skill], 0);
  const score = events.length ? Math.max(0, 100 - penalty) : null;

  const fixes = Object.values(bySkill)
    .filter((s) => s.missed > 0)
    .sort((a, b) => b.missed * PENALTY[b.skill] - a.missed * PENALTY[a.skill])
    .slice(0, 3)
    .map((s) => ({ ...SKILL_COPY[s.skill], skill: s.skill, eventIds: s.events, summary: fixSummary(s, events), missed: s.missed, total: s.total, maxKmh: maxKmh(s, events) }));

  const wentWell = Object.values(bySkill).filter((s) => s.missed === 0)
    .map((s) => wellSummary(s));

  return {
    score,
    events,
    fixes,
    wentWell,
    counts: Object.fromEntries(Object.values(bySkill).map((s) => [s.skill, { total: s.total, missed: s.missed }])),
    hasDriver: findings.hasDriver,
    km: samples.gps ? Math.round(distanceKm(samples.gps) * 10) / 10 : null,
    durationSec: meta.durationSec ?? null,
  };
}

function maxKmh(s, events) {
  const kmh = s.events.map((id) => events[id].kmh).filter((k) => k != null);
  return kmh.length ? Math.max(...kmh) : null;
}

// Where each moment happened (nearest GPS fix within 3 s), so repeat mistakes
// at the same corner can be found later. Rounded to about 10 m.
export function placeEvents(events, gps) {
  if (!gps?.length) return events;
  return events.map((e) => {
    let best = null, bd = 3;
    for (const g of gps) {
      if (g.lat == null) continue;
      const d = Math.abs(g.t - e.t);
      if (d < bd) { best = g; bd = d; }
    }
    return best ? { ...e, lat: +best.lat.toFixed(4), lng: +best.lng.toFixed(4) } : e;
  });
}

function fixSummary(s, events) {
  const noun = { 'check-lane': 'lane change', 'check-turn': 'turn', stop: 'stop sign' }[s.skill];
  let text = `Missed on ${s.missed} of ${s.total} ${noun}${s.total > 1 ? 's' : ''}.`;
  if (s.skill === 'stop') {
    const kmh = s.events.map((id) => events[id].kmh).filter((k) => k != null);
    if (kmh.length) text += ` Rolled through at up to ${Math.max(...kmh)} km/h.`;
  }
  return text;
}

function wellSummary(s) {
  if (s.total === 1) {
    return { 'check-lane': 'a shoulder check on your lane change', 'check-turn': 'a shoulder check on your turn', stop: 'a full stop at the stop sign' }[s.skill];
  }
  return {
    'check-lane': `shoulder checks on all ${s.total} lane changes`,
    'check-turn': `shoulder checks on all ${s.total} turns`,
    stop: `full stops at ${s.total > 1 ? `all ${s.total} stop signs` : 'the stop sign'}`,
  }[s.skill];
}

// --- G2 readiness ------------------------------------------------------------
// The Ontario G2 road test checklist. `skill` links an item to what the app
// can measure today; items without one are shown as "Not checked yet".
export const G2_CHECKLIST = [
  { id: 'turns', label: 'Left and right turns', skill: 'check-turn' },
  { id: 'stops', label: 'Stop signs', skill: 'stop' },
  { id: 'lanes', label: 'Lane changes', skill: 'check-lane' },
  { id: 'intersections', label: 'Through intersections' },
  { id: 'curves', label: 'Curves' },
  { id: 'residential', label: 'Residential streets' },
  { id: 'business', label: 'Business areas' },
  { id: 'roadside', label: 'Roadside stop' },
  { id: 'parallel', label: 'Parallel parking' },
  { id: 'threepoint', label: 'Three-point turn' },
];

// Readiness from the last 5 drives. Each measured skill scores its pass rate,
// but only counts as fully trusted after 3 attempts (fewer attempts are scaled
// down, so one lucky drive cannot show 100%).
export function readiness(drives) {
  const recent = [...drives].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
  const items = G2_CHECKLIST.map((item) => {
    if (!item.skill) return { ...item, status: 'not-checked' };
    let total = 0, missed = 0;
    for (const d of recent) {
      const c = d.report?.counts?.[item.skill];
      if (c) { total += c.total; missed += c.missed; }
    }
    if (!total) return { ...item, status: 'not-seen', total, missed, score: 0 };
    const rate = (total - missed) / total;
    const score = rate * Math.min(1, total / 3);
    const status = rate >= 0.9 && total >= 3 ? 'ready' : 'practise';
    return { ...item, status, total, missed, rate, score };
  });
  const measured = items.filter((i) => i.skill);
  const percent = recent.length ? Math.round((measured.reduce((p, i) => p + i.score, 0) / measured.length) * 100) : null;
  const weakest = measured.filter((i) => i.status !== 'ready').sort((a, b) => a.score - b.score)[0] || null;
  return { percent, items, drivesUsed: recent.length, weakest, measuredCount: measured.length };
}

export function readinessLine(r) {
  if (r.percent == null) return 'Do your first drive to see where you stand.';
  if (!r.weakest) return 'Everything the coach checks looks test-ready. Keep it up.';
  if (r.weakest.status === 'not-seen') return `${r.weakest.label} haven't come up yet. Try a route that has some.`;
  return `${r.weakest.label} are holding you back. Focus on those next drive.`;
}

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : ''; }
