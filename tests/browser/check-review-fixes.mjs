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
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = p === '/' ? 'index.html' : p;
  try { const b = await readFile(join(ROOT, f)); res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const URL0 = `http://localhost:${server.address().port}/`;

let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const iso = (d) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };
const today = iso(new Date()), yest = iso(new Date(Date.now() - 864e5));

const browser = await chromium.launch();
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
await browser.close(); server.close();
console.log(fails ? `\n${fails} Prüfung(en) fehlgeschlagen` : '\nREVIEW-CHECK BESTANDEN');
process.exit(fails ? 1 : 0);
