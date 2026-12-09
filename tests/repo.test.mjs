// Repo-Regeln: Offline-Cache vollständig, Datenschutz (ein Speicher-Key, eine externe Anfrage), Versionsangaben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, SCRIPTS } from './helpers/app.mjs';

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const sw = read('sw.js');
const ASSETS = [...sw.match(/const ASSETS = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const ls = (dir, rx) => readdirSync(join(ROOT, dir)).filter((f) => rx.test(f)).map((f) => `${dir}/${f}`);

test('Service Worker: jede App-Datei steht im Precache', () => {
  const need = [...ls('js', /\.js$/), ...ls('css', /\.css$/), ...ls('fonts', /\.woff2$/), ...ls('vendor', /\.js$/), ...ls('data', /\.json$/), ...ls('icons', /\.png$/), 'index.html', 'manifest.webmanifest'];
  const missing = need.filter((f) => !ASSETS.includes(f));
  assert.deepEqual(missing, [], 'in sw.js ASSETS eintragen und CACHE erhöhen');
});

test('Service Worker: jede Precache-Datei existiert', () => {
  assert.deepEqual(ASSETS.filter((f) => f !== './' && !existsSync(join(ROOT, f))), []);
});

test('Service Worker: eigener Cache-Name, löscht nur eigene Caches', () => {
  assert.match(sw, /const CACHE = 'ct-cache-v\d+';/);
  assert.match(sw, /k\.startsWith\('ct-cache-'\)/, 'die Origin teilen sich mehrere Apps');
});

test('index.html lädt jedes Skript aus js/ genau einmal, app.js zuletzt', () => {
  assert.deepEqual([...SCRIPTS].sort(), ls('js', /\.js$/).sort());
  assert.equal(SCRIPTS.at(-1), 'js/app.js');
});

test('Datenschutz: Speicher nur unter Keys mit Präfix ct.', () => {
  const src = [...ls('js', /\.js$/), 'index.html'].map(read).join('\n');
  // Konstanten auflösen, z. B. STORE_KEY = 'ct.v1', RESCUE_KEY = STORE_KEY + '.rettung'
  const consts = {};
  for (const m of src.matchAll(/const (\w+_KEY) = ([^;\n]+);/g)) consts[m[1]] = m[2];
  const val = (expr) => expr.split('+').map((x) => x.trim()).map((x) => (/^'[^']*'$/.test(x) ? x.slice(1, -1) : consts[x] ? val(consts[x]) : `?${x}`)).join('');
  const keys = [...src.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(([^,)]+)/g)].map((m) => val(m[1].trim()));
  assert.ok(keys.length > 0, 'Prüfung findet die Zugriffe');
  assert.deepEqual(keys.filter((k) => !k.startsWith('ct.')), []);
});

test('Datenschutz: einzige Netzwerkanfrage nach außen ist Open Food Facts', () => {
  const calls = [];
  for (const f of ls('js', /\.js$/)) for (const m of read(f).matchAll(/fetch\(\s*([`'"])([^`'"]*)/g)) calls.push(m[2]);
  assert.ok(calls.length >= 3, 'Prüfung findet die Aufrufe');
  assert.deepEqual(calls.filter((u) => /^https?:/.test(u) && !u.startsWith('https://world.openfoodfacts.org/')), []);
  assert.equal(/sendBeacon|XMLHttpRequest|WebSocket|EventSource/.test(ls('js', /\.js$/).map(read).join('\n')), false);
});

test('Keine Emoji in der Oberfläche (eigene Icons; Textzeichen wie ★ sind erlaubt)', () => {
  const rx = /\p{Emoji_Presentation}|\uFE0F/u;
  assert.equal(rx.test('Kaffee \u{2615}'), true, 'Muster erkennt Emoji');
  assert.equal(rx.test('\u2605 Favorit'), false);
  const hits = ls('js', /\.js$/).filter((f) => rx.test(read(f)));
  assert.deepEqual(hits, [], 'Emoji gefunden');
});

test('Bestehende Insights-Tests (tools/test_insights.js) laufen weiter', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'tools/test_insights.js')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Alle Tests bestanden/);
  assert.ok((r.stdout.match(/^ok /gm) || []).length >= 20, 'misst tatsächlich etwas');
});

test('Backup-Tests (tools/test_backup.js) laufen weiter', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'tools/test_backup.js')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Alle Tests bestanden/);
});
