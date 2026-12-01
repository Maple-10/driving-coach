// Turns the fused drive (fuse.js) into the events the driver sees.
// Only SURE findings become events. Unsure ones go to `unsure`, which is kept
// for testing and for training Dryv's own model, never scored or shown as a fault.
//
// An event can cover several skills ("parts"): one lane change is checked for
// mirror, signal and shoulder check. coach.js scores each part.

const fmt = (t) => { t = Math.max(0, Math.round(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

export function eventsFromFused(f) {
  const events = [], unsure = [];

  for (const m of f.maneuvers) {
    const what = m.kind === 'turn' ? `${cap(m.direction)} turn` : `Lane change${m.direction ? ` ${m.direction}` : ''}`;
    const checkSkill = m.kind === 'turn' ? 'check-turn' : 'check-lane';
    const parts = [];
    const add = (skill, ok, sure) => {
      if (ok == null) return;
      if (ok || sure) parts.push({ skill, ok });
      else unsure.push({ t: m.t, skill, what, reason: 'not clear enough to call' });
    };
    if (m.confidence !== 'high') {
      unsure.push({ t: m.t, skill: checkSkill, what, reason: `${m.kind} itself not certain (${m.sources.join('+')})` });
      continue;
    }
    add(checkSkill, m.shoulder, m.sure.shoulder);
    add('mirror', m.mirror, m.sure.mirror);
    add('signal', m.signal, m.sure.signal);
    if (!parts.length) continue;
    const missed = parts.filter((p) => !p.ok);
    const names = { 'check-turn': 'shoulder check', 'check-lane': 'shoulder check', mirror: 'mirror check', signal: 'signal' };
    let title, detail;
    if (!missed.length) {
      title = `${what}: ${parts.map((p) => names[p.skill]).join(', ')} seen`;
      const bits = [];
      if (m.mirrorAt != null && m.mirror) bits.push(`mirror at ${fmt(m.mirrorAt)}`);
      if (m.signal) bits.push(m.signalLate ? 'signal on (a bit late)' : 'signal on in time');
      if (m.shoulderAt != null && m.shoulder) bits.push(`shoulder check at ${fmt(m.shoulderAt)}`);
      detail = bits.length ? `${cap(bits.join(', '))}.` : 'All good.';
    } else {
      title = `${what}: no ${missed.map((p) => names[p.skill]).join(', no ')}`;
      const seen = parts.filter((p) => p.ok).map((p) => names[p.skill]);
      detail = seen.length ? `${cap(seen.join(' and '))} seen. ` : '';
      detail += missed.some((p) => p.skill === checkSkill) ? 'No look over your shoulder in the 5 seconds before.' : '';
      detail += missed.some((p) => p.skill === 'signal') ? ' No signal heard before you moved.' : '';
      detail += missed.some((p) => p.skill === 'mirror') ? ' No mirror glance before.' : '';
      detail = detail.trim();
    }
    events.push({
      t: m.t, kind: m.kind, side: m.direction || '', parts,
      skill: missed[0]?.skill || checkSkill, ok: !missed.length, title, detail,
      direction: m.direction || null, checkAt: m.shoulder ? m.shoulderAt : null, mirrorAt: m.mirror ? m.mirrorAt : null,
      signalLate: !!m.signalLate, evidence: m.sources,
    });
  }

  for (const s of f.stops) {
    if (!s.fullStop && !s.sure) { unsure.push({ t: s.t, skill: 'stop', what: 'Stop sign', reason: 'speed not measured well enough' }); continue; }
    let detail;
    if (s.fullStop) detail = `Stopped for about ${s.stoppedFor.toFixed(1)} s.`;
    else detail = s.lowestKmh != null ? `Rolled through at ${s.lowestKmh} km/h.` : 'The car kept moving past the sign.';
    events.push({ t: s.t, kind: 'stop', skill: 'stop', ok: s.fullStop, parts: [{ skill: 'stop', ok: s.fullStop }], stoppedFor: s.fullStop ? +s.stoppedFor.toFixed(1) : null,
      title: s.fullStop ? 'Stop sign: full stop' : 'Stop sign: rolling stop', detail, kmh: s.lowestKmh, evidence: s.evidence });
  }

  for (const e of f.following) {
    if (e.level !== 'too-close') { unsure.push({ t: e.start, skill: 'following', what: 'Following distance', reason: `about ${e.minGap} s gap: advice only` }); continue; }
    events.push({ t: e.start, kind: 'following', skill: 'following', ok: false, parts: [{ skill: 'following', ok: false }], gap: e.minGap, durSec: Math.round(e.end - e.start),
      title: 'Following too closely', detail: `About ${e.minGap} s behind the car ahead for ${Math.round(e.end - e.start)} s. Aim for at least 2 s.` });
  }

  for (const e of f.eyesOff) {
    if (!e.sure) { unsure.push({ t: e.t, skill: 'eyes', what: 'Eyes down', reason: 'side/angle not calibrated' }); continue; }
    events.push({ t: e.t, kind: 'eyes', skill: 'eyes', ok: false, parts: [{ skill: 'eyes', ok: false }], durSec: e.dur,
      title: 'Eyes off the road', detail: `Looked down for ${e.dur.toFixed(1)} s while moving.` });
  }

  for (const e of f.speeding || []) {
    if (!e.sure) { unsure.push({ t: e.start, skill: 'speed', what: 'Speed', reason: `up to ${e.maxKmh} in a ${e.limit} zone: tip only` }); continue; }
    events.push({ t: e.start, kind: 'speed', skill: 'speed', ok: false, parts: [{ skill: 'speed', ok: false }],
      limit: e.limit, kmh: e.maxKmh, durSec: Math.round(e.end - e.start),
      title: 'Over the speed limit', detail: `Up to ${e.maxKmh} km/h in a ${e.limit} km/h zone for ${Math.round(e.end - e.start)} s.` });
  }

  for (const e of f.harsh || []) {
    if (e.kind !== 'brake') continue; // hard acceleration is kept as a tip
    if (!e.sure) { unsure.push({ t: e.t, skill: 'braking', what: 'Braking', reason: `${e.g} g: firm, not harsh` }); continue; }
    events.push({ t: e.t, kind: 'braking', skill: 'braking', ok: false, parts: [{ skill: 'braking', ok: false }], g: e.g,
      title: 'Hard braking', detail: `Slowed at ${e.g} g. Look further ahead and brake earlier and more gently.` });
  }

  // Skills judged over the whole drive: a clean drive counts as one success,
  // but only when we actually watched for it.
  const driveParts = [];
  if (f.quality.followSec >= 30 && !events.some((e) => e.skill === 'following')) driveParts.push({ skill: 'following', ok: true });
  if (f.quality.limitSec >= 60 && !events.some((e) => e.skill === 'speed')) driveParts.push({ skill: 'speed', ok: true });
  if (f.quality.gps && !events.some((e) => e.skill === 'braking')) driveParts.push({ skill: 'braking', ok: true });
  if (f.quality.gps && f.quality.faceSeen >= 0.8 && f.side.confidence !== 'none' && !events.some((e) => e.skill === 'eyes')) driveParts.push({ skill: 'eyes', ok: true });

  events.sort((a, b) => a.t - b.t).forEach((e, i) => { e.id = i; });
  return { events, unsure, driveParts };
}
