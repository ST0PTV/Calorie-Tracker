// Browser-Prüfung (Playwright/Chromium): alle Reiter, Plus-Menü, Analytics-Seiten und Backup-Import
// in Hell und Dunkel, bei 390 und 320 px. Prüft auf JS-Fehler, Konsolenfehler und waagerechtes Überlaufen
// und speichert Screenshots zum Ansehen.
// Aufruf: npm run test:browser   (Ausgabe: CT_OUT oder <tmp>/ct-browser)
// Keine Abhängigkeiten im Repo: Playwright wird in der Umgebung gesucht (PLAYWRIGHT_MODULE setzt den Ordner).
// Nur erfundene Testdaten.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = process.env.CT_OUT || join(tmpdir(), 'ct-browser');
mkdirSync(OUT, { recursive: true });
const VERSION = readFileSync(join(ROOT, 'js/app.js'), 'utf8').match(/APP_VERSION = '([^']+)'/)[1];

async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* weiter */ }
  for (const c of [process.env.PLAYWRIGHT_MODULE, '/opt/npm-tools/node_modules/playwright', '/opt/node-tools/node_modules/playwright'].filter(Boolean)) {
    if (existsSync(c)) return import(pathToFileURL(join(c, 'index.mjs')).href);
  }
  throw new Error('Playwright nicht gefunden (PLAYWRIGHT_MODULE setzen oder "npm i playwright" außerhalb des Repos).');
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html';
  try {
    const body = await readFile(join(ROOT, p));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// Testdaten relativ zu heute (lokale Zeit), damit Journal und Analytics etwas zeigen
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const day = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return iso(d); };
function fixture(theme) {
  const days = {}, water = {}, caf = {}, weightLog = {};
  for (let i = -40; i <= 0; i++) {
    if (i % 5 === 3) continue;
    days[day(i)] = [
      { id: `b${i}`, meal: 'breakfast', grams: 60, ref: 'bls:C133000', src: 'bls', n: 'Hafer Flocken', k: 348, p: 13.2, c: 53.3, f: 6.7, fi: 11, su: 0.7, fs: 0 },
      { id: `l${i}`, meal: 'lunch', grams: 250 + (i % 3) * 40, src: 'custom', n: 'Testgericht', k: 160, p: 9, c: 18, f: 5, fi: 3, su: 2 },
      { id: `d${i}`, meal: 'dinner', grams: 300, src: 'custom', n: 'Abendessen Test', k: 140, p: 8, c: 14, f: 6, fi: 2, su: 3 },
    ];
    water[day(i)] = [{ id: `w${i}`, ml: 1000 + (i % 4) * 250, min: 600 }];
    caf[day(i)] = [{ id: `k${i}`, min: 480, mg: 90, n: 'Kaffee', dur: 15, ml: 200, kcal: 4, tr: true }];
    if (i % 2 === 0) weightLog[day(i)] = 80 - i * -0.03;
  }
  return {
    theme, days, weightLog, lastBackup: Date.now(),
    goalHistory: [{ from: day(-60), goal: 2300, protein: 64, carbs: 320, fat: 80, preset: 'dge', pf: 0.8, ff: 1, weight: 80 }],
    profile: { weight: 79, sex: 'm', height: 180, birthYear: 1990 },
    water: { goal: 1500, step: 250, log: water, hist: [{ from: '2000-01-01', goal: 1500 }] },
    caffeine: { log: caf },
    custom: [{ id: 'c1', src: 'custom', n: 'Testgericht', k: 160, p: 9, c: 18, f: 5 }],
  };
}

const pw = await loadPlaywright();
const browser = await pw.chromium.launch();
const problems = [];
let shots = 0, checks = 0;
const fail = (msg) => { problems.push(msg); console.log('FEHLER ' + msg); };

async function overflow(page, where) {
  checks++;
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  if (o.sw > o.w + 1) fail(`${where}: waagerechtes Überlaufen (${o.sw} px > ${o.w} px)`);
}

for (const theme of ['dark', 'light']) {
  for (const width of [390, 320]) {
    const tag = `${theme}-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'de-DE', timezoneId: 'Europe/Berlin' });
    const state = JSON.stringify(fixture(theme));
    await ctx.addInitScript((s) => { if (!localStorage.getItem('ct.v1')) localStorage.setItem('ct.v1', s); }, state);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => fail(`${tag}: JS-Fehler ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') fail(`${tag}: Konsole ${m.text()}`); });
    page.on('dialog', (d) => d.accept());
    await page.route(/openfoodfacts\.org/, (r) => r.abort());
    await page.goto(BASE);
    await page.waitForSelector('.tabbar [data-tab="diary"]');
    await page.waitForFunction(() => typeof blsReady !== 'undefined' && blsReady);

    checks++;
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== theme) fail(`${tag}: Theme nicht gesetzt`);

    for (const t of ['diary', 'food', 'history', 'settings']) {
      await page.click(`.tabbar [data-tab="${t}"]`);
      await page.waitForTimeout(150);
      checks++;
      const len = await page.evaluate(() => document.querySelector('#view').innerText.trim().length);
      if (len < 20) fail(`${tag}/${t}: Ansicht leer`);
      const active = await page.evaluate(() => document.querySelector('.tabbar .active')?.dataset.tab);
      checks++;
      if (active !== t) fail(`${tag}/${t}: Reiter nicht aktiv (${active})`);
      await overflow(page, `${tag}/${t}`);
      await page.screenshot({ path: join(OUT, `${tag}-${t}.png`), fullPage: true }); shots++;
    }

    // Analytics-Detailseiten über die Kacheln
    await page.click('.tabbar [data-tab="history"]');
    const pages = await page.evaluate(() => Object.keys(HIST_PAGES));
    for (const p of pages) {
      await page.evaluate((x) => { histPage = x; render(); }, p);
      await page.waitForTimeout(100);
      await overflow(page, `${tag}/analytics-${p}`);
      if (width === 320) { await page.screenshot({ path: join(OUT, `${tag}-analytics-${p}.png`), fullPage: true }); shots++; }
    }

    // Plus-Menü
    await page.click('.tabbar [data-tab="diary"]');
    await page.click('#plusBtn');
    await page.waitForTimeout(250);
    checks++;
    const plus = await page.evaluate(() => { const el = document.getElementById('plusSheet'); return el ? el.querySelectorAll('button').length : 0; });
    if (plus < 3) fail(`${tag}: Plus-Menü öffnet nicht (${plus} Knöpfe)`);
    await overflow(page, `${tag}/plus`);
    await page.screenshot({ path: join(OUT, `${tag}-plus.png`) }); shots++;

    await ctx.close();
  }
}

// Backup-Import im Browser: Datei wählen → Bestätigen → Zustand ersetzt und gespeichert
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail(`Backup: JS-Fehler ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.route(/openfoodfacts\.org/, (r) => r.abort());
  await page.goto(BASE);
  await page.click('.tabbar [data-tab="settings"]');
  const backup = fixture('light');
  backup.custom.push({ id: 'c-import', src: 'custom', n: 'Aus dem Backup', k: 111 });
  await page.setInputFiles('#imp', { name: 'kalorien-backup-test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.waitForTimeout(300);
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('ct.v1') || '{}'));
  checks++;
  if (!st.custom || !st.custom.some((f) => f.id === 'c-import')) fail('Backup: Import nicht gespeichert');
  checks++;
  if (Object.keys(st.days || {}).length !== Object.keys(backup.days).length) fail('Backup: Journal-Tage fehlen nach dem Import');
  checks++;
  if (st.theme !== 'light') fail('Backup: Einstellungen nicht übernommen');

  // Ungültige Datei darf nichts ändern
  const before = await page.evaluate(() => localStorage.getItem('ct.v1'));
  await page.setInputFiles('#imp', { name: 'kaputt.json', mimeType: 'application/json', buffer: Buffer.from('{"keinBackup":true}') });
  await page.waitForTimeout(200);
  checks++;
  if ((await page.evaluate(() => localStorage.getItem('ct.v1'))) !== before) fail('Backup: ungültige Datei hat Daten verändert');
  checks++;
  const msg = await page.evaluate(() => { const t = document.querySelector('#toast'); return t.hidden ? '' : t.textContent.trim(); });
  if (!msg || /importiert/.test(msg)) fail(`Backup: keine Fehlermeldung bei ungültiger Datei („${msg}“)`);
  await ctx.close();
}

await browser.close();
server.close();
console.log(`\nVersion ${VERSION}: ${checks} Prüfungen, ${shots} Screenshots in ${OUT}`);
if (checks < 20 || shots < 10) { console.log('FEHLER: zu wenig geprüft'); process.exit(1); }
if (problems.length) { console.log(`${problems.length} Problem(e).`); process.exit(1); }
console.log('BROWSER-CHECK OK');
