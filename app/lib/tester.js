// Tester mode: checking Dryv against real drives. Pure functions (tested in Node).
//
// On a real drive the tester answers "Did Dryv get this right?" on each moment
// and adds anything Dryv missed. The drive's numbers (never video) can then be
// downloaded as one file, and tools/real-drive-report.mjs adds up how often
// Dryv was right across many drives.

export const EXPORT_FORMAT = 'dryv-drive-v1';

// What a tester can say Dryv missed. `skill` matches the report's skills.
export const MISSED_KINDS = [
  { skill: 'check-turn', label: 'A turn' },
  { skill: 'check-lane', label: 'A lane change' },
  { skill: 'stop', label: 'A stop sign' },
  { skill: 'signal', label: 'A missing signal' },
  { skill: 'mirror', label: 'A missing mirror check' },
  { skill: 'speed', label: 'Speeding' },
  { skill: 'braking', label: 'Hard braking' },
  { skill: 'following', label: 'Following too closely' },
  { skill: 'eyes', label: 'Eyes off the road' },
  { skill: 'other', label: 'Something else' },
];

// "4:05" or "245" -> 245 seconds. null when it doesn't read as a time.
export function parseClock(s) {
  const m = String(s ?? '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})$|^(\d+)$/);
  if (!m) return null;
  if (m[4] != null) return +m[4];
  const [h, mi, se] = [+(m[1] || 0), +m[2], +m[3]];
  if (se >= 60 || (m[1] != null && mi >= 60)) return null;
  return h * 3600 + mi * 60 + se;
}

// One drive as a file: everything Dryv measured and decided, plus the tester's
// answers. Never any video or sound.
export function driveExport(drive, { version = null, now = Date.now() } = {}) {
  return {
    format: EXPORT_FORMAT,
    appVersion: version,
    exportedAt: new Date(now).toISOString(),
    drive: {
      id: drive.id, createdAt: drive.createdAt, durationSec: drive.durationSec ?? null,
      source: drive.source ?? null, mode: drive.mode || 'practice', offset: drive.offset ?? 0, hasDriverVideo: !!drive.hasDriverVideo,
    },
    verdicts: drive.verdicts || {},
    missed: drive.missed || [],
    report: drive.report ?? null,
    samples: drive.samples ? { road: drive.samples.road || [], driver: drive.samples.driver || null, engine: drive.samples.engine ?? null } : null,
    gps: drive.gps || null,
    gpsSource: drive.gpsSource ?? null,
    capture: drive.capture || null, // camera frame counts, interruptions, heat
    imu: drive.imu || null,
    signal: drive.signal || null,
  };
}

// Every moment Dryv showed, good or bad, with the tester's answer.
function moments(ex) {
  const r = ex.report || {};
  return [...(r.events || []), ...(r.dismissed || [])].map((e) => ({ ...e, verdict: ex.verdicts?.[e.id] ?? e.verdict ?? null }));
}

// Adds up many exported drives. Per skill:
//   flagged:      mistakes Dryv showed           (answered: how many got an answer)
//   flaggedRight: ...that the tester agreed with  -> precision = flaggedRight / answered
//   passed:       moments Dryv said were done right (answered / passedRight the same way)
//   missedByDryv: mistakes the tester added that Dryv never showed
// A moment with several parts (mirror, signal, shoulder check) counts once
// for each part, with the answer given for the moment.
export function realDriveReport(exports) {
  const skills = {};
  const row = (k) => (skills[k] ||= { skill: k, flagged: 0, flaggedAnswered: 0, flaggedRight: 0, passed: 0, passedAnswered: 0, passedRight: 0, missedByDryv: 0 });
  let drives = 0, minutes = 0;
  for (const ex of exports) {
    if (ex?.format !== EXPORT_FORMAT) continue;
    drives++; minutes += (ex.drive?.durationSec || 0) / 60;
    for (const e of moments(ex)) {
      for (const p of e.parts || [{ skill: e.skill, ok: e.ok }]) {
        const s = row(p.skill);
        if (p.ok) { s.passed++; if (e.verdict) { s.passedAnswered++; if (e.verdict === 'right') s.passedRight++; } }
        else { s.flagged++; if (e.verdict) { s.flaggedAnswered++; if (e.verdict === 'right') s.flaggedRight++; } }
      }
    }
    for (const m of ex.missed || []) row(m.skill).missedByDryv++;
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  const rows = Object.values(skills).map((s) => ({
    ...s,
    // of the mistakes Dryv showed (and the tester answered), how many were real
    precision: pct(s.flaggedRight, s.flaggedAnswered),
    // of all real mistakes we know about, how many Dryv caught
    recall: pct(s.flaggedRight, s.flaggedRight + s.missedByDryv),
    // of the "done right" calls that were answered, how many were really right
    passAccuracy: pct(s.passedRight, s.passedAnswered),
  })).sort((a, b) => a.skill.localeCompare(b.skill));
  return { drives, minutes: Math.round(minutes), rows };
}
