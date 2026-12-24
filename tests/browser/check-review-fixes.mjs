// Browser-Check für die Fixes aus dem Code-Review (2.4.1): Rettungskopie, „Wie gestern“ ohne Alkohol, Backup-Import.
// Start: node tests/browser/check-review-fixes.mjs  (startet selbst einen kleinen Server auf dem Repo-Ordner)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
let broken = false; // simuliert einen Serverfehler für js/app.js
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = p === '/' ? 'index.html' : p;
  if (broken && p === '/js/app.js') { res.writeHead(503); res.end(); return; }
  try { const b = await readFile(join(ROOT, f)); res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const URL0 = `http://localhost:${server.address().port}/`;

let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const iso = (d) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };
const today = iso(new Date()), yest = iso(new Date(Date.now() - 864e5));

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
async function page(seed) {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await pg.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); if (s != null) localStorage.setItem('ct.v1', s); } }, seed);
  await pg.goto(URL0); await pg.waitForTimeout(400);
  return { pg, ctx, errors };
}

// 1) Unlesbare Daten: Kopie unter ct.v1.rettung, Hinweis sichtbar, Kopie bleibt nach dem nächsten Speichern erhalten
{
  const bad = '{"days":{"2026-01-01":[{"id":"a"'; // abgeschnittenes JSON
  const { pg, ctx, errors } = await page(bad);
  ok(await pg.evaluate(() => localStorage.getItem('ct.v1.rettung')) === bad, 'Rettungskopie enthält die unveränderten Rohdaten');
  ok(await pg.locator('#rescueExp').count() === 1, 'Hinweis „Rohdaten sichern“ im Journal');
  await pg.evaluate(() => { waterAdd(isoDate(new Date()), 250); });
  ok(await pg.evaluate(() => localStorage.getItem('ct.v1.rettung')) === bad, 'Kopie bleibt nach save() erhalten');
  ok(errors.length === 0, `keine Konsolenfehler (${errors.join(' | ')})`);
  await ctx.close();
}
// 1b) Daten, die normalizeState früher abstürzen ließen (Ziel ohne Datum): werden gelesen, nicht verworfen
{
  const seed = JSON.stringify({ days: { [yest]: [{ id: 'f1', meal: 'lunch', grams: 100, n: 'Brot', k: 250, p: 8, c: 48, f: 2 }] }, goalHistory: [{ goal: 2000 }, { from: '2026-01-01', goal: 2100 }], custom: [] });
  const { pg, ctx, errors } = await page(seed);
  const r = await pg.evaluate(() => ({ failed: loadFailed, n: Object.keys(state.days).length, g: state.goalHistory.length }));
  ok(!r.failed && r.n === 1 && r.g === 1, `Ziel ohne Datum wird verworfen, Rest bleibt (${JSON.stringify(r)})`);
  ok(errors.length === 0, `keine Konsolenfehler (${errors.join(' | ')})`);
  await ctx.close();
}
// 2) „Ganzen Vortag übernehmen“: Essen ja, Alkohol nicht (früher: unsichtbarer Eintrag mit kcal)
{
  const seed = JSON.stringify({
    days: { [yest]: [
      { id: 'f1', meal: 'lunch', grams: 100, n: 'Brot', k: 250, p: 8, c: 48, f: 2, fi: 0, su: 0 },
      { id: 'd1', alcId: 'a1', meal: 'snack', grams: 500, ref: 'alc:a1', src: 'alc', n: 'Pils 0,5 l', liq: true, k: 38, p: 0, c: 0, f: 0, fi: 0, su: 0, fs: 0 },
    ] },
    alcohol: { enabled: true, beta: 0.15, log: { [yest]: [{ id: 'a1', min: 1200, ml: 500, vol: 4.9, kcal: 190, n: 'Pils 0,5 l', fed: true }] } },
    goalHistory: [{ from: '2026-01-01', goal: 2000 }], custom: [],
  });
  const { pg, ctx, errors } = await page(seed);
  await pg.evaluate(() => { currentDate = isoDate(new Date()); copyEntries(addDays(currentDate, -1), null); });
  const r = await pg.evaluate((t) => ({ days: (state.days[t] || []).map((e) => e.n), alc: (state.alcohol.log[t] || []).length, orphan: (state.days[t] || []).filter((e) => e.alcId).length }), today);
  ok(r.days.length === 1 && r.days[0] === 'Brot' && r.orphan === 0 && r.alc === 0, `nur Essen übernommen (${JSON.stringify(r)})`);
  ok(errors.length === 0, `keine Konsolenfehler (${errors.join(' | ')})`);
  await ctx.close();
}
// 3) Backup-Import: ungültige Datei ändert nichts
{
  const seed = JSON.stringify({ days: { [yest]: [{ id: 'f1', meal: 'lunch', grams: 100, n: 'Brot', k: 250, p: 8, c: 48, f: 2 }] }, goalHistory: [{ from: '2026-01-01', goal: 2000 }], custom: [] });
  const { pg, ctx, errors } = await page(seed);
  await pg.evaluate(() => { tab = 'settings'; render(); });
  let asked = 0; pg.on('dialog', (d) => { asked++; d.accept(); });
  const before = await pg.evaluate(() => localStorage.getItem('ct.v1'));
  await pg.setInputFiles('#imp', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"days":[1,2,3]}') });
  await pg.waitForTimeout(300);
  ok(asked === 0, 'kein Ersetzen-Dialog bei ungültiger Datei');
  ok(await pg.evaluate(() => localStorage.getItem('ct.v1')) === before, 'Daten unverändert');
  ok(errors.length === 0, `keine Konsolenfehler (${errors.join(' | ')})`);
  await ctx.close();
}
// 4) CSP: Seite läuft ohne Verstöße durch alle Reiter (Konsolenfehler würden Verstöße zeigen)
{
  const { pg, ctx, errors } = await page(null);
  const csp = await pg.evaluate(() => (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || '');
  ok(/connect-src[^;]*openfoodfacts/.test(csp), 'CSP-Meta vorhanden');
  ok(await pg.evaluate(() => document.documentElement.dataset.theme) === 'auto', 'Theme-Skript läuft trotz CSP');
  for (const t of ['diary', 'food', 'history', 'settings']) { await pg.evaluate((x) => goTab(x), t); await pg.waitForTimeout(150); }
  await pg.evaluate(() => { goTab('diary'); openAdd('breakfast'); });
  await pg.fill('#q', 'Haferflocken'); await pg.waitForTimeout(200);
  ok(await pg.locator('#results li').count() > 0, 'BLS-Suche liefert Treffer (fetch erlaubt)');
  ok(errors.length === 0, `keine Konsolenfehler/CSP-Verstöße (${errors.join(' | ')})`);
  await ctx.close();
}
// 5) Speicher fast voll / Speichern gescheitert: Hinweis, „Platz schaffen“ räumt ungenutzte Barcode-Produkte
{
  const off = {}; for (let i = 0; i < 4000; i++) off['400' + i] = { src: 'off', id: 'off:400' + i, n: 'Produkt ' + i, k: 100, pad: 'x'.repeat(400) };
  const seed = JSON.stringify({ days: {}, goalHistory: [{ from: '2026-01-01', goal: 2000 }], custom: [], offCache: off, favs: [{ id: 'off:4001', src: 'off', n: 'Produkt 1', k: 100 }] });
  const { pg, ctx, errors } = await page(seed);
  ok(await pg.locator('#storeFree').count() === 1, 'Hinweis „Speicher fast voll“ sichtbar');
  await pg.click('#storeFree'); await pg.waitForTimeout(200);
  const r = await pg.evaluate(() => ({ keys: Object.keys(state.offCache), size: storeSize }));
  ok(r.keys.length === 1 && r.keys[0] === '4001' && r.size < 1500000, `nur der Favorit bleibt (${r.keys.length}, ${r.size} Zeichen)`);
  ok(await pg.locator('#storeFree').count() === 0, 'Hinweis danach weg');
  await pg.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('voll', 'QuotaExceededError'); }; waterAdd(isoDate(new Date()), 250); renderDiary(); });
  ok(await pg.locator('#storeFree').count() === 1 && (await pg.textContent('.notice strong')).includes('Speichern fehlgeschlagen'), 'Hinweis bei gescheitertem Speichern');
  ok(errors.length === 0, `keine Konsolenfehler (${errors.join(' | ')})`);
  await ctx.close();
}
// 6) Alte verwaiste Alkohol-Einträge werden beim Start entfernt, echte bleiben
{
  const seed = JSON.stringify({
    days: { [yest]: [
      { id: 'f1', meal: 'lunch', grams: 100, n: 'Brot', k: 250, p: 8, c: 48, f: 2 },
      { id: 'd1', alcId: 'a1', meal: 'snack', grams: 500, src: 'alc', n: 'Pils', liq: true, k: 38 },
    ], [today]: [
      { id: 'd2', alcId: 'a1', meal: 'snack', grams: 500, src: 'alc', n: 'Pils', liq: true, k: 38 },
    ] },
    alcohol: { enabled: true, beta: 0.15, log: { [yest]: [{ id: 'a1', min: 1200, ml: 500, vol: 4.9, kcal: 190, n: 'Pils', fed: true }] } },
    goalHistory: [{ from: '2026-01-01', goal: 2000 }], custom: [],
  });
  const { pg, ctx, errors } = await page(seed);
  const r = await pg.evaluate(([y, t]) => { const st = JSON.parse(localStorage.getItem('ct.v1')); return { y: (st.days[y] || []).length, t: (st.days[t] || []).length }; }, [yest, today]);
  ok(r.y === 2 && r.t === 0, `Waise heute entfernt und gespeichert, echter Eintrag gestern bleibt (${JSON.stringify(r)})`);
  ok((await pg.textContent('#toast')).includes('1 alte Alkohol'), 'Hinweis mit Anzahl');
  ok(errors.length === 0, `keine Konsolenfehler (${errors.join(' | ')})`);
  await ctx.close();
}
// 7) Rettungskopie bleibt nach Speichern und Neustart erreichbar (Ich → Backup) und lässt sich löschen
{
  const { pg, ctx, errors } = await page('{kaputt');
  pg.on('dialog', (d) => d.accept());
  await pg.evaluate(() => save()); await pg.reload(); await pg.waitForTimeout(300);
  ok(await pg.locator('#rescueExp').count() === 0, 'nach Neustart kein Hinweis mehr im Journal');
  await pg.evaluate(() => goTab('settings'));
  ok(await pg.locator('[data-rexp]').count() === 1, 'Rettungskopie steht unter „Backup“');
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.evaluate(() => document.querySelector('[data-rexp]').click())]);
  ok(await readFile(await dl.path(), 'utf8') === '{kaputt', 'Sichern liefert die unveränderten Rohdaten');
  await pg.evaluate(() => document.querySelector('[data-rdel]').click());
  ok(await pg.locator('[data-rexp]').count() === 0 && await pg.evaluate(() => localStorage.getItem('ct.v1.rettung')) === null, 'Löschen entfernt die Kopie');
  ok(errors.length === 0, `keine Konsolenfehler (${errors.join(' | ')})`);
  await ctx.close();
}
// 8) Tageswechsel bei offener App: Journal geht mit, ein bewusst gewählter Tag und ein offener Dialog bleiben
async function overnight(before) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Europe/Berlin' });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-08T22:00:00+01:00') });
  await pg.goto(URL0); await pg.clock.runFor(500);
  await pg.evaluate(before);
  await pg.clock.setSystemTime(new Date('2026-12-09T08:00:00+01:00'));
  await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  return { pg, ctx };
}
{
  let { pg, ctx } = await overnight(() => {});
  await pg.evaluate(() => waterAdd(currentDate, 250));
  ok(await pg.evaluate(() => Object.keys(state.water.log).join()) === '2026-12-09', 'Tageswechsel: Eintrag landet auf dem neuen Tag');
  ok((await pg.textContent('.topbar')).includes('9. Dezember'), 'Tageswechsel: Kopf zeigt den neuen Tag');
  await ctx.close();
  ({ pg, ctx } = await overnight(() => { currentDate = '2026-12-05'; render(); }));
  ok(await pg.evaluate(() => currentDate) === '2026-12-05', 'Tageswechsel: gewählter Tag bleibt');
  await ctx.close();
  ({ pg, ctx } = await overnight(() => openQuick('dinner')));
  ok(await pg.evaluate(() => currentDate) === '2026-12-08', 'Tageswechsel: offener Dialog bleibt auf seinem Tag');
  await pg.evaluate(() => closeSheet()); await pg.clock.runFor(61000);
  ok(await pg.evaluate(() => currentDate) === '2026-12-09', 'Tageswechsel: nach dem Schließen neuer Tag');
  await ctx.close();
}
// 9) Kamera: Dialog geschlossen, bevor sie bereit ist → aus; schnell neu geöffnet → genau ein Stream
{
  const ctx = await browser.newContext({ serviceWorkers: 'block', permissions: ['camera'] });
  const pg = await ctx.newPage();
  await pg.addInitScript(() => {
    window.streams = []; const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => { await new Promise((r) => setTimeout(r, 300)); const s = await orig(c); window.streams.push(s); return s; };
  });
  await pg.goto(URL0);
  const live = () => pg.evaluate(() => window.streams.filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length);
  const n = (k) => pg.waitForFunction((x) => window.streams.length >= x, k);
  await pg.evaluate(() => { addTab = 'scan'; openAdd('lunch'); closeSheet(); });
  await n(1); await pg.waitForTimeout(300);
  ok(await live() === 0, 'Kamera aus nach frühem Schließen');
  await pg.evaluate(() => { addTab = 'scan'; openAdd('lunch'); closeSheet(); addTab = 'scan'; openAdd('lunch'); });
  await n(3); await pg.waitForTimeout(300);
  ok(await live() === 1, 'schnell neu geöffnet: genau ein Stream läuft');
  await pg.evaluate(() => closeSheet());
  ok(await live() === 0, 'danach alles aus');
  await ctx.close();
}
// 10) Barcode-Suche: Antwort nach dem Schließen öffnet keinen Dialog, das Produkt bleibt gemerkt. Farben nach Import und Löschen
{
  const { pg, ctx } = await page(JSON.stringify({ days: {}, custom: [], theme: 'dark', goalHistory: [{ from: '2026-01-01', goal: 2000 }] }));
  pg.on('dialog', (d) => d.accept());
  let go; const asked = new Promise((r) => { go = r; }); let answer;
  await pg.route(/openfoodfacts/, async (r) => { const wait = new Promise((x) => { answer = x; }); go(); await wait; await r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ status: 1, product: { product_name: 'Testprodukt', nutriments: { 'energy-kcal_100g': 100 } } }) }); });
  await pg.evaluate(() => { addTab = 'scan'; openAdd('lunch'); lookupBarcode('4000000000001'); });
  await asked; await pg.evaluate(() => closeSheet()); answer();
  await pg.waitForFunction(() => state.offCache['4000000000001']);
  ok(await pg.evaluate(() => document.querySelector('#sheet').hidden), 'kein Dialog nach dem Schließen');
  await pg.evaluate(() => goTab('settings'));
  await pg.setInputFiles('#imp', { name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ days: {}, custom: [], theme: 'light' })) });
  await pg.waitForFunction(() => state.theme === 'light');
  ok(await pg.evaluate(() => document.documentElement.dataset.theme) === 'light', 'Farben gelten sofort nach dem Import');
  await ctx.close();
}
// 11) Analytics: Detailseite zählt nur Tage mit Essen, wie die Übersicht (ein Tag nur mit Kaffee zieht den Schnitt nicht herunter)
{
  const ctx = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Europe/Berlin' });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-09T10:00:00+01:00') });
  await pg.addInitScript((s) => localStorage.setItem('ct.v1', s), JSON.stringify({ custom: [], goalHistory: [{ from: '2026-01-01', goal: 2000 }], days: {
    '2026-12-07': [{ id: 'f', meal: 'lunch', grams: 100, src: 'custom', n: 'Essen', k: 2000, p: 1, c: 1, f: 1 }],
    '2026-12-08': [{ id: 'c', cafId: 'k', meal: 'snack', grams: 100, src: 'caf', n: 'Kaffee', k: 2, p: 0, c: 0, f: 0 }] },
  caffeine: { log: { '2026-12-08': [{ id: 'k', min: 480, mg: 90, ml: 100, kcal: 2, tr: true, n: 'Kaffee' }] } } }));
  await pg.goto(URL0);
  await pg.evaluate(() => { goTab('history'); histPage = 'cal'; render(); });
  const txt = await pg.textContent('#view');
  ok(txt.includes('2.000') && !txt.includes('1.001'), 'Ø Kalorien 2.000 statt 1.001');
  await ctx.close();
}
// 12) Service Worker (sonst in allen Prüfungen blockiert): Serverfehler und offline → App startet aus dem Cache
{
  const ctx = await browser.newContext(); const pg = await ctx.newPage();
  await pg.goto(URL0); await pg.evaluate(() => navigator.serviceWorker.ready);
  await pg.waitForFunction(() => navigator.serviceWorker.controller); await pg.reload();
  const runs = () => pg.evaluate(() => typeof state !== 'undefined' && !!document.querySelector('.topbar'));
  broken = true; await pg.reload(); ok(await runs(), 'app.js mit Fehler 503: App startet aus dem Cache'); broken = false;
  await ctx.setOffline(true); await pg.reload(); ok(await runs(), 'offline: App startet');
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `\n${fails} Prüfung(en) fehlgeschlagen` : '\nREVIEW-CHECK BESTANDEN');
process.exit(fails ? 1 : 0);
