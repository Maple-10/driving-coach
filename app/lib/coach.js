// Turns raw findings into what the driver sees: one score, the top 3 fixes,
// and G2 readiness. Pure functions, no browser APIs (tested in Node).

import {
  detectHeadChecks, detectStops, findMissedChecks, combineManeuvers, attachSpeed, distanceKm,
} from './analysis.js';
import { fuseDrive } from './capture/fuse.js';
import { eventsFromFused } from './capture/events.js';
import { roadKind } from './capture/route.js';

// How much each mistake costs. Rolling stops cost more: examiners treat them
// as a serious error on the Ontario test.
export const PENALTY = { 'check-lane': 6, 'check-turn': 6, stop: 10, mirror: 4, signal: 6, following: 8, eyes: 10, speed: 8, braking: 5,
  curve: 6, threepoint: 6, intersection: 4,
  // checklist-only: their mistakes are already scored as a signal, shoulder check, stop...
  roadside: 0, residential: 0, business: 0 };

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
  speed: {
    title: 'Keep to the speed limit',
    tip: 'Watch for limit signs, and check your speed after every turn onto a new road.',
    why: 'Going over the limit is marked on the test, even by a little.',
  },
  braking: {
    title: 'Smooth braking',
    tip: 'Look well ahead so you can start slowing early, then brake gently and steadily.',
    why: 'Sudden stops are marked as poor judgement and can cause a rear-end crash.',
  },
  eyes: {
    title: 'Eyes on the road',
    tip: 'Keep glances down short, under 2 seconds. Set things up before you drive.',
    why: 'Looking down for 2 seconds or more sharply raises crash risk.',
  },
  curve: {
    title: 'Slow down before curves',
    tip: 'Brake before the curve while the wheel is straight, then hold a steady speed through it.',
    why: 'Taking a curve too fast is marked on the test and can push the car out of its lane.',
  },
  threepoint: {
    title: 'Look all around in a three-point turn',
    tip: 'Before each of the three moves, check both shoulders and your mirrors, then move slowly.',
    why: 'Examiners watch for a full look around before every move.',
  },
  intersection: {
    title: 'Look left and right at intersections',
    tip: 'As you near the lights, glance left, ahead and right, even on a green.',
    why: 'Examiners watch your head at every intersection. Red-light runners are a top cause of crashes.',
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
  events = placeEvents(events, samples.gps);
  if (samples.engine >= 2) events = addRoadKinds(events, samples.gps, samples.speedTiles);
  return {
    ...summarise(events, driveParts),
    hasDriver,
    unsure,
    quality,
    km: samples.gps ? Math.round(distanceKm(samples.gps) * 10) / 10 : null,
    durationSec: meta.durationSec ?? null,
  };
}

// Score, top 3 fixes, what went well and per-skill counts, from the events the
// driver sees plus the skills judged over the whole drive (driveParts).
// Skills with no penalty (checklist-only items, whose mistakes are already
// scored under another skill) count for readiness but never become a fix.
export function summarise(events, driveParts = []) {
  const bySkill = {};
  const count = (part, id) => {
    const s = (bySkill[part.skill] ||= { skill: part.skill, total: 0, missed: 0, events: [] });
    s.total++; if (!part.ok) { s.missed++; if (id != null) s.events.push(id); }
  };
  for (const e of events) for (const p of e.parts || [{ skill: e.skill, ok: e.ok }]) count(p, e.id);
  for (const p of driveParts) count(p, null);
  const pen = (s) => s.missed * (PENALTY[s.skill] ?? 0);
  const penalty = Object.values(bySkill).reduce((p, s) => p + pen(s), 0);
  const scored = events.some((e) => (e.parts || [e]).some((p) => PENALTY[p.skill])) || driveParts.some((p) => PENALTY[p.skill]);
  const score = scored ? Math.max(0, 100 - penalty) : null;

  const fixes = Object.values(bySkill)
    .filter((s) => s.missed > 0 && PENALTY[s.skill] > 0)
    .sort((a, b) => pen(b) - pen(a))
    .slice(0, 3)
    .map((s) => ({ ...SKILL_COPY[s.skill], skill: s.skill, eventIds: s.events, summary: fixSummary(s, events), missed: s.missed, total: s.total, maxKmh: maxKmh(s, events) }));

  const wentWell = Object.values(bySkill).filter((s) => s.missed === 0 && SKILL_COPY[s.skill])
    .map((s) => wellSummary(s));

  return {
    score,
    events,
    fixes,
    wentWell,
    counts: Object.fromEntries(Object.values(bySkill).map((s) => [s.skill, { total: s.total, missed: s.missed }])),
    driveParts,
  };
}

// --- "Was this right?" -------------------------------------------------------------
// The driver can mark any moment as wrong. A moment marked wrong leaves the
// score, the fixes, readiness, streaks and trouble spots (it moves from
// `events` to `dismissed`), and can be put back. Works on reports made before
// this existed too: their whole-drive results are worked out from the counts.
// verdicts: { [eventId]: 'right' | 'wrong' }
export function applyFeedback(report, verdicts = {}) {
  if (!report) return report;
  const all = [...(report.events || []), ...(report.dismissed || [])].sort((a, b) => a.id - b.id);
  const driveParts = report.driveParts || drivePartsFromCounts(report.counts, all);
  const keep = [], dismissed = [];
  for (const e of all) {
    const v = verdicts[e.id] ?? null;
    const ev = { ...e, verdict: v };
    if (!v) delete ev.verdict;
    (v === 'wrong' ? dismissed : keep).push(ev);
  }
  return { ...report, ...summarise(keep, driveParts), dismissed };
}

// Older reports didn't keep their whole-drive results: they are whatever the
// counts hold beyond the events.
export function drivePartsFromCounts(counts = {}, events = []) {
  const fromEvents = {};
  for (const e of events) for (const p of e.parts || [{ skill: e.skill, ok: e.ok }]) {
    const c = (fromEvents[p.skill] ||= { total: 0, missed: 0 });
    c.total++; if (!p.ok) c.missed++;
  }
  const out = [];
  for (const [skill, c] of Object.entries(counts || {})) {
    const e = fromEvents[skill] || { total: 0, missed: 0 };
    const missed = Math.max(0, c.missed - e.missed), total = Math.max(0, c.total - e.total);
    for (let i = 0; i < total; i++) out.push({ skill, ok: i >= missed });
  }
  return out;
}

const byId = (events, id) => events.find((e) => e.id === id) || {};
function maxKmh(s, events) {
  const kmh = s.events.map((id) => byId(events, id).kmh).filter((k) => k != null);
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

// Residential streets and business areas are on the road test: each moment
// that happened on one also counts toward that checklist item.
const KIND_SKILL = { r: 'residential', b: 'business' };
export function addRoadKinds(events, gps, tiles) {
  if (!gps?.length || !tiles) return events;
  return events.map((e) => {
    let best = null, bd = 3;
    for (const g of gps) { const d = Math.abs(g.t - e.t); if (g.lat != null && d < bd) { best = g; bd = d; } }
    const kind = best && roadKind(best, tiles);
    if (!KIND_SKILL[kind]) return e;
    const parts = e.parts || [{ skill: e.skill, ok: e.ok }];
    return { ...e, road: kind, parts: [...parts, { skill: KIND_SKILL[kind], ok: e.ok }] };
  });
}

function fixSummary(s, events) {
  const noun = { 'check-lane': 'lane change', 'check-turn': 'turn', stop: 'stop sign', mirror: 'move', signal: 'move' }[s.skill];
  if (s.skill === 'following') return `Too close ${s.missed} time${s.missed > 1 ? 's' : ''} this drive.`;
  if (s.skill === 'speed') return `Over the limit ${s.missed} time${s.missed > 1 ? 's' : ''} this drive.`;
  if (s.skill === 'braking') return `${s.missed} hard stop${s.missed > 1 ? 's' : ''} this drive.`;
  if (s.skill === 'eyes') return `Eyes down for 2 s or more ${s.missed} time${s.missed > 1 ? 's' : ''}.`;
  if (s.skill === 'curve') return `Too fast in ${s.missed} of ${s.total} curve${s.total > 1 ? 's' : ''}.`;
  if (s.skill === 'threepoint') return `No look around in ${s.missed} of ${s.total} three-point turn${s.total > 1 ? 's' : ''}.`;
  if (s.skill === 'intersection') return `No look left and right at ${s.missed} of ${s.total} intersection${s.total > 1 ? 's' : ''}.`;
  let text = `Missed on ${s.missed} of ${s.total} ${noun}${s.total > 1 ? 's' : ''}.`;
  if (s.skill === 'stop') {
    const kmh = s.events.map((id) => byId(events, id).kmh).filter((k) => k != null);
    if (kmh.length) text += ` Rolled through at up to ${Math.max(...kmh)} km/h.`;
  }
  return text;
}

function wellSummary(s) {
  if (s.total === 1) {
    return { 'check-lane': 'a shoulder check on your lane change', 'check-turn': 'a shoulder check on your turn', stop: 'a full stop at the stop sign',
      mirror: 'a mirror check before you moved', signal: 'your signal before you moved', following: 'a safe gap behind other cars', eyes: 'eyes on the road the whole drive',
      speed: 'staying at or under the limit', braking: 'smooth braking',
      curve: 'a steady speed through the curve', threepoint: 'a look around in your three-point turn', intersection: 'a look left and right at the intersection' }[s.skill];
  }
  return {
    'check-lane': `shoulder checks on all ${s.total} lane changes`,
    'check-turn': `shoulder checks on all ${s.total} turns`,
    stop: `full stops at ${s.total > 1 ? `all ${s.total} stop signs` : 'the stop sign'}`,
    mirror: `mirror checks before all ${s.total} moves`,
    signal: `signals before all ${s.total} moves`,
    following: 'a safe gap behind other cars',
    eyes: 'eyes on the road the whole drive',
    speed: 'staying at or under the limit',
    braking: 'smooth braking',
    curve: `a steady speed through all ${s.total} curves`,
    threepoint: `a look around in all ${s.total} three-point turns`,
    intersection: `a look left and right at all ${s.total} intersections`,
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
  { id: 'speed', label: 'Speed limits', skill: 'speed' },
  { id: 'braking', label: 'Smooth braking', skill: 'braking' },
  { id: 'intersections', label: 'Through intersections', skill: 'intersection' },
  { id: 'curves', label: 'Curves', skill: 'curve' },
  { id: 'residential', label: 'Residential streets', skill: 'residential' },
  { id: 'business', label: 'Business areas', skill: 'business' },
  { id: 'roadside', label: 'Roadside stop', skill: 'roadside' },
  { id: 'parallel', label: 'Parallel parking' },
  { id: 'threepoint', label: 'Three-point turn', skill: 'threepoint' },
];

// Checklist items that depend on the route (not every practice drive has a
// three-point turn or a business area): until one has been seen they show
// "Not seen yet" but don't pull readiness down or block the G2 verdict.
export const ROUTE_SKILLS = ['intersection', 'curve', 'residential', 'business', 'roadside', 'threepoint'];
export const countsForReadiness = (i) => !!i.skill && i.status !== 'not-checked' && !(ROUTE_SKILLS.includes(i.skill) && i.status === 'not-seen');

// Readiness from the last 5 drives. Each measured skill scores its pass rate,
// but only counts as fully trusted after 3 attempts (fewer attempts are scaled
// down, so one lucky drive cannot show 100%).
const CAPTURE_SKILLS = ['mirror', 'signal', 'following', 'eyes', 'speed', 'braking', ...ROUTE_SKILLS];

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
  const measured = items.filter(countsForReadiness);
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
