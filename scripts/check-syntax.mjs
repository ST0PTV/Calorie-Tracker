// Syntaxprüfung aller JS-Dateien (node --check) und Abgleich: Jede App-Datei muss im Precache von sw.js stehen.
// Übernommen aus The-Tracker-/scripts/check-syntax.mjs (MIT, ST0PTV); hier klassische Skripte statt Modulen.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

let failed = 0;
const files = [...walk(join(root, 'js')), ...walk(join(root, 'tests')), ...walk(join(root, 'scripts')), ...walk(join(root, 'tools')), join(root, 'sw.js')]
  .filter((f) => /\.m?js$/.test(f));
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) {
    failed++;
    console.error(`Syntaxfehler: ${relative(root, f)}\n${e.stderr}`);
  }
}

const sw = readFileSync(join(root, 'sw.js'), 'utf8');
for (const f of [...walk(join(root, 'js')), ...walk(join(root, 'css')), ...walk(join(root, 'data'))]) {
  const rel = relative(root, f).split(sep).join('/');
  if (!sw.includes(`'${rel}'`)) { failed++; console.error(`Fehlt im Precache von sw.js: ${rel}`); }
}

if (files.length < 15) { failed++; console.error('Zu wenig Dateien gefunden – prüft die Prüfung noch etwas?'); }
console.log(failed ? `${failed} Problem(e).` : `OK: ${files.length} Dateien geprüft.`);
process.exit(failed ? 1 : 0);
