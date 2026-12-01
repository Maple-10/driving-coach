// Turns raw findings into what the driver sees: one score, the top 3 fixes,
// and G2 readiness. Pure functions, no browser APIs (tested in Node).

import {
  detectHeadChecks, detectStops, findMissedChecks, combineManeuvers, attachSpeed, distanceKm,
} from './analysis.js';
import { fuseDrive } from './capture/fuse.js';
import { eventsFromFused } from './capture/events.js';

// How much each mistake costs. Rolling stops cost more: examiners treat them
// as a serious error on the Ontario test.
export const PENALTY = { 'check-lane': 6, 'check-turn': 6, stop: 10, mirror: 4, signal: 6, following: 8, eyes: 10 };

const SKILL_COPY = {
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
  mirror: {
    title: 'Mirror check before you move',
    tip: 'Glance at the rear-view mirror, then the side mirror, before you signal.',
    why: 'Examiners watch your eyes. Moving without a mirror check is marked every time.',
  },
  signal: {
    title: 'Signal before you move',
    tip: 'Signal a few seconds before you turn or change lanes, after your mirror check.',
    why: 'Other drivers need time to see it. A missing or late signal is marked on the test.',
  },
  following: {
    title: 'Keep a 2-second gap',
    tip: 'Pick a sign the car ahead passes, then count "one-thousand-one, one-thousand-two" before you reach it.',
    why: 'Following too closely leaves no time to stop. Examiners mark it.',
  },
  eyes: {
    title: 'Eyes on the road',
    tip: 'Keep glances down short, under 2 seconds. Set things up before you drive.',
    why: 'Looking down for 2 seconds or more sharply raises crash risk.',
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
      side: c.direction || '',
    });
  }
  for (const s of findings.stops) {
    let detail;
    if (s.fullStop) detail = `Stopped for about ${s.stoppedFor.toFixed(1)} s.`;
    else if (s.lowestKmh != null) detail = `Rolled through at ${s.lowestKmh} km/h.`;
    else detail = 'The car kept moving past the sign.';
    events.push({ t: s.t, skill: 'stop', ok: s.fullStop, title: s.fullStop ? 'Stop sign: full stop' : 'Stop sign: rolling stop', detail, kmh: s.lowestKmh });
  }
  return events.sort((a, b) => a.t - b.t).map((e, i) => ({ ...e, id: i }));
}

// The drive report: score, top 3 fixes, what went well.
// samples.engine >= 2 means the drive was captured with the full capture
// engine (lib/capture): eyes, mirrors, signal sound, lanes, gyro, headway.
export function buildReport(samples, meta = {}) {
  let events, unsure = [], driveParts = [], hasDriver, quality = null;
  if (samples.engine >= 2) {
    const fused = fuseDrive({ ...samples, road: samples.road || [] });
    ({ events, unsure, driveParts } = eventsFromFused(fused));
    hasDriver = !!(samples.driver && samples.driver.length);
    quality = fused.quality;
  } else {
    const findings = findAll(samples);
    events = toEvents(findings);
    hasDriver = findings.hasDriver;
  }
  const bySkill = {};
  const count = (part, id) => {
    const s = (bySkill[part.skill] ||= { skill: part.skill, total: 0, missed: 0, events: [] });
    s.total++; if (!part.ok) { s.missed++; if (id != null) s.events.push(id); }
  };
  for (const e of events) for (const p of e.parts || [{ skill: e.skill, ok: e.ok }]) count(p, e.id);
  for (const p of driveParts) count(p, null);
  const penalty = Object.values(bySkill).reduce((p, s) => p + s.missed * PENALTY[s.skill], 0);
  const score = events.length || driveParts.length ? Math.max(0, 100 - penalty) : null;

  const fixes = Object.values(bySkill)
    .filter((s) => s.missed > 0)
    .sort((a, b) => b.missed * PENALTY[b.skill] - a.missed * PENALTY[a.skill])
    .slice(0, 3)
    .map((s) => ({ ...SKILL_COPY[s.skill], skill: s.skill, eventIds: s.events, summary: fixSummary(s, events) }));

  const wentWell = Object.values(bySkill).filter((s) => s.missed === 0)
    .map((s) => wellSummary(s));

  return {
    score,
    events,
    fixes,
    wentWell,
    counts: Object.fromEntries(Object.values(bySkill).map((s) => [s.skill, { total: s.total, missed: s.missed }])),
    hasDriver,
    unsure,
    quality,
    km: samples.gps ? Math.round(distanceKm(samples.gps) * 10) / 10 : null,
    durationSec: meta.durationSec ?? null,
  };
}

function fixSummary(s, events) {
  const noun = { 'check-lane': 'lane change', 'check-turn': 'turn', stop: 'stop sign', mirror: 'move', signal: 'move' }[s.skill];
  if (s.skill === 'following') return `Too close ${s.missed} time${s.missed > 1 ? 's' : ''} this drive.`;
  if (s.skill === 'eyes') return `Eyes down for 2 s or more ${s.missed} time${s.missed > 1 ? 's' : ''}.`;
  let text = `Missed on ${s.missed} of ${s.total} ${noun}${s.total > 1 ? 's' : ''}.`;
  if (s.skill === 'stop') {
    const kmh = s.events.map((id) => events[id].kmh).filter((k) => k != null);
    if (kmh.length) text += ` Rolled through at up to ${Math.max(...kmh)} km/h.`;
  }
  return text;
}

function wellSummary(s) {
  if (s.total === 1) {
    return { 'check-lane': 'a shoulder check on your lane change', 'check-turn': 'a shoulder check on your turn', stop: 'a full stop at the stop sign',
      mirror: 'a mirror check before you moved', signal: 'your signal before you moved', following: 'a safe gap behind other cars', eyes: 'eyes on the road the whole drive' }[s.skill];
  }
  return {
    'check-lane': `shoulder checks on all ${s.total} lane changes`,
    'check-turn': `shoulder checks on all ${s.total} turns`,
    stop: `full stops at ${s.total > 1 ? `all ${s.total} stop signs` : 'the stop sign'}`,
    mirror: `mirror checks before all ${s.total} moves`,
    signal: `signals before all ${s.total} moves`,
    following: 'a safe gap behind other cars',
    eyes: 'eyes on the road the whole drive',
  }[s.skill];
}

// --- G2 readiness ------------------------------------------------------------
// The Ontario G2 road test checklist. `skill` links an item to what the app
// can measure today; items without one are shown as "Not checked yet".
export const G2_CHECKLIST = [
  { id: 'turns', label: 'Left and right turns', skill: 'check-turn' },
  { id: 'stops', label: 'Stop signs', skill: 'stop' },
  { id: 'lanes', label: 'Lane changes', skill: 'check-lane' },
  { id: 'mirrors', label: 'Mirror checks', skill: 'mirror' },
  { id: 'signals', label: 'Signals', skill: 'signal' },
  { id: 'following', label: 'Following distance', skill: 'following' },
  { id: 'eyes', label: 'Eyes on the road', skill: 'eyes' },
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
const CAPTURE_SKILLS = ['mirror', 'signal', 'following', 'eyes'];

export function readiness(drives) {
  const recent = [...drives].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
  // Mirror, signal, following and eyes need the full capture engine; drives
  // recorded before it can't say anything about them.
  const fullEngine = recent.some((d) => d.report?.quality);
  const items = G2_CHECKLIST.map((item) => {
    if (!item.skill || (CAPTURE_SKILLS.includes(item.skill) && !fullEngine)) return { ...item, status: 'not-checked' };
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
  const measured = items.filter((i) => i.skill && i.status !== 'not-checked');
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
