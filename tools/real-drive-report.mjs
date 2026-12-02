// Adds up drives exported from Dryv's tester mode (Settings > Tester mode,
// then "Download this drive's data" on each drive).
//
// Usage: node tools/real-drive-report.mjs drive-1.json drive-2.json ...
//        node tools/real-drive-report.mjs folder-of-drives/
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { realDriveReport } from '../app/lib/tester.js';

const files = process.argv.slice(2).flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.json')).map((f) => join(p, f)) : [p]));
if (!files.length) { console.error('Usage: node tools/real-drive-report.mjs drive.json [more.json | folder]'); process.exit(1); }
const r = realDriveReport(files.map((f) => JSON.parse(readFileSync(f, 'utf8'))));
const cell = (v) => (v == null ? '–' : `${v}%`);
console.log(`${r.drives} drives, ${r.minutes} minutes\n`);
console.log('Skill        Shown wrong  Answered  Real  Precision | Dryv missed  Recall | Shown right  Answered  Accuracy');
for (const s of r.rows) {
  console.log(`${s.skill.padEnd(12)} ${String(s.flagged).padStart(11)} ${String(s.flaggedAnswered).padStart(9)} ${String(s.flaggedRight).padStart(5)} ${cell(s.precision).padStart(10)} | ${String(s.missedByDryv).padStart(11)} ${cell(s.recall).padStart(7)} | ${String(s.passed).padStart(11)} ${String(s.passedAnswered).padStart(9)} ${cell(s.passAccuracy).padStart(9)}`);
}
console.log('\nPrecision: of the mistakes Dryv showed, how many were real. Recall: of the real mistakes, how many Dryv caught.');
console.log('Aim before launch: precision 95%+ on every skill that can cost points (a wrong "you missed it" hurts trust most).');
