// Copies the web app (../app) into www/, which Capacitor puts inside the phone app.
// Tests, dev tools and the speed tiles stay out: tiles are fetched from dryv.ca.
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const src = join(root, '..', 'app'), out = join(root, 'www');
const skip = new Set(['test', 'tools', 'node_modules', 'speed', 'package.json', 'package-lock.json', 'lab']);
rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true, filter: (p) => { const r = relative(src, p); return !r || (!skip.has(r.split(sep)[0]) && !r.split(sep).some((x) => x.startsWith('.'))); } });
console.log('Copied app/ to native/www');
