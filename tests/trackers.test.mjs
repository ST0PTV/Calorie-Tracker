// Wasser, Koffein, Alkohol, Supplements, Magen-Modell und „Vom Vortag übernehmen“. Nur erfundene Testdaten.
// Heute ist im Test immer Mittwoch, 2026-12-09, 10:00 Uhr (Europe/Berlin).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers/app.mjs';

const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, `${msg || ''} ${got} ≠ ${want} ± ${tol}`);

/* ---------- Wasser ---------- */
test('Wasser: eigene Einträge + Koffein-Getränke + Journal-Getränke, ohne Doppelzählung', async () => {
  const a = await loadApp({ state: {
    days: { '2026-12-08': [
      { id: 'd1', meal: 'lunch', grams: 300, liq: true, water: true, n: 'Schorle', k: 25 },
      { id: 'd2', meal: 'lunch', grams: 200, liq: true, n: 'Saft (zählt nicht)', k: 45 },
      { id: 'd3', meal: 'snack', grams: 250, liq: true, water: true, cafId: 'k1', n: 'Kaffee', k: 2 },
      { id: 'd4', meal: 'snack', grams: 500, liq: true, water: true, alcId: 'a1', n: 'Bier', k: 42 },
      { id: 'd5', meal: 'lunch', grams: 150, liq: false, water: true, n: 'Suppe fest', k: 80 },
    ] },
    water: { log: { '2026-12-08': [500, { id: 'w2', ml: 250, min: 600 }] } },
    caffeine: { log: { '2026-12-08': [{ id: 'k1', min: 480, mg: 90, ml: 250, tr: true }, { id: 'k2', min: 500, mg: 60, ml: 100, tr: false }] } },
  } });
  assert.equal(a.call('waterManual', '2026-12-08'), 750, 'alte Einträge als Zahl zählen mit');
  assert.equal(a.call('caffWater', '2026-12-08'), 250, 'nur Koffein-Getränke mit „zählt zum Wasser“');
  assert.equal(a.call('foodWater', '2026-12-08'), 300, 'Koffein/Alkohol-Einträge im Journal und Feststoffe zählen nicht');
  assert.equal(a.call('waterOf', '2026-12-08'), 1300);
  assert.equal(a.call('waterOf', '2026-12-07'), 0);
});

test('Wasserziel gilt ab dem Tag der Änderung', async () => {
  const a = await loadApp({ state: { days: {}, water: { goal: 2500, hist: [{ from: '2026-06-01', goal: 2500 }, { from: '2000-01-01', goal: 1500 }] } } });
  assert.equal(a.call('waterGoalFor', '2026-05-31'), 1500);
  assert.equal(a.call('waterGoalFor', '2026-06-01'), 2500);
});

test('Wasser-Serie: heute zählt erst, wenn erreicht', async () => {
  const log = {}; for (const d of ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08']) log[d] = [1500];
  log['2026-12-03'] = [1500]; log['2026-12-09'] = [300];
  const a = await loadApp({ state: { days: {}, water: { goal: 1500, log } } });
  assert.deepEqual(a.callJson('waterStreaks', '2026-12-09'), { cur: 4, best: 4 });
  a.run('state.water.log["2026-12-09"].push(1200)');
  assert.deepEqual(a.callJson('waterStreaks', '2026-12-09'), { cur: 5, best: 5 });
});

/* ---------- Koffein ---------- */
test('Koffein-Modell: Halbwertszeit wirkt wie eingestellt', async () => {
  const a = await loadApp();
  const ke = Math.log(2) / 5;
  const l5 = a.call('caffLevel', [{ t: 0, mg: 100, dur: 0 }], 5, ke);
  const l10 = a.call('caffLevel', [{ t: 0, mg: 100, dur: 0 }], 10, ke);
  near(l10 / l5, 0.5, 0.001, 'nach Aufnahme halbiert sich der Pegel alle 5 h');
  near(l5, 50 * 8 / (8 - ke), 0.1, 'Bateman-Funktion, Aufnahmekonstante 8/h');
  assert.equal(a.call('caffLevel', [{ t: 3, mg: 100, dur: 0 }], 3, ke), 0, 'vor/bei der Einnahme 0');
  const slow = a.call('caffLevel', [{ t: 0, mg: 100, dur: 0.25 }], 0.1, ke);
  const fast = a.call('caffLevel', [{ t: 0, mg: 100, dur: 0 }], 0.1, ke);
  assert.ok(slow < fast, 'langsam getrunken steigt der Pegel langsamer');
});

test('Koffein: „unter X mg ab“ liegt dort, wo der Pegel die Schwelle verlässt', async () => {
  const a = await loadApp();
  const ke = Math.log(2) / 5, d = [{ t: 0, mg: 200, dur: 0 }];
  const t = a.call('caffClear', d, 0, 50, ke);
  const exact = Math.log(200 * 8 / (8 - ke) / 50) / ke; // analytisch ≈ 10,1 h
  assert.ok(t >= exact && t - exact <= 1 / 6, `${t} h: höchstens 10 min nach ${exact} h (5-min-Raster, aufgerundet)`);
  assert.ok(a.call('caffLevel', d, t, ke) < 50);
  assert.ok(a.call('caffLevel', d, t - 1 / 6, ke) >= 50);
  near(t * 12, Math.round(t * 12), 1e-6, 'auf 5 min gerundet');
  assert.equal(a.call('caffClear', [{ t: 0, mg: 20, dur: 0 }], 0, 50, ke), 0, 'nie über der Schwelle');
});

test('Koffein-Getränk legt den kcal-Eintrag im Journal an, ändert und entfernt ihn', async () => {
  const a = await loadApp();
  a.call('caffSyncDiary', '2026-12-09', { id: 'k1', n: 'Latte', ml: 300, kcal: 120, tr: true });
  let day = a.json('state.days["2026-12-09"]');
  assert.equal(day.length, 1);
  assert.equal(day[0].cafId, 'k1');
  near(day[0].k * day[0].grams / 100, 120, 1e-9, 'kcal bleiben gleich');
  a.call('caffSyncDiary', '2026-12-09', { id: 'k1', n: 'Latte', ml: 300, kcal: 150, tr: true });
  day = a.json('state.days["2026-12-09"]');
  assert.equal(day.length, 1, 'Ändern ersetzt statt zu verdoppeln');
  a.call('caffSyncDiary', '2026-12-09', { id: 'k1', tr: false });
  assert.equal(a.run('"2026-12-09" in state.days'), false, 'leerer Tag wird entfernt');
});

test('Koffein aus dem Journal: mg aus Gehalt × Menge, verknüpft und ohne doppelte kcal', async () => {
  const a = await loadApp();
  a.call('caffSyncFood', '2026-12-09', { id: 'e1', meal: 'snack', t: '15:30', grams: 250, cf: 32, liq: true, n: 'Energy' });
  const c = a.json('state.caffeine.log["2026-12-09"]');
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].mg, c[0].min, c[0].ml, c[0].dur, c[0].kcal, c[0].tr, c[0].fe], [80, 930, 250, 15, 0, false, 'e1']);
  a.call('caffSyncFood', '2026-12-09', { id: 'e1', meal: 'snack', t: '15:30', grams: 500, cf: 32, liq: true, n: 'Energy' });
  assert.equal(a.json('state.caffeine.log["2026-12-09"]').length, 1);
  assert.equal(a.run('state.caffeine.log["2026-12-09"][0].mg'), 160);
  a.call('caffSyncFood', '2026-12-09', { id: 'e1', grams: 500, cf: 0 });
  assert.equal(a.run('"2026-12-09" in state.caffeine.log'), false);
});

test('Koffein-Vorschlag nur für Getränke, nicht für koffeinfreie', async () => {
  const a = await loadApp();
  assert.equal(a.callJson('caffGuess', { n: 'Cold Brew', liq: true }).v, 45);
  assert.equal(a.callJson('caffGuess', { n: 'Espresso doppio', liq: true }).v, 200);
  assert.equal(a.callJson('caffGuess', { n: 'Kaffee entkoffeiniert', liq: true }), null);
  assert.equal(a.callJson('caffGuess', { n: 'Kaffeebohnen', liq: false }), null);
  assert.equal(a.callJson('caffGuess', { n: 'Schokolade', liq: true }), null);
  a.run('state.cafFoods["off:1"] = 12');
  assert.deepEqual(a.callJson('caffPer100', { id: 'off:1', n: 'Cola', liq: true }), { v: 12, src: 'own' }, 'eigener Wert hat Vorrang');
});

/* ---------- Alkohol ---------- */
test('Alkohol: Gramm aus Menge und Vol.-%', async () => {
  const a = await loadApp();
  near(a.call('alcGrams', 500, 5), 19.725, 1e-9);
  assert.equal(a.call('alcGrams', null, 5), 0);
});

test('Alkohol: Verteilungsfaktor nach Geschlecht und BMI, begrenzt auf 0,4–0,8', async () => {
  const a = await loadApp();
  a.run('state.profile = { weight: 80, sex: "m", height: null }');
  assert.equal(a.run('alcR()'), 0.7);
  a.run('state.profile.sex = "f"');
  assert.equal(a.run('alcR()'), 0.6);
  a.run('state.profile = { weight: 80, sex: "m", height: 180 }');
  near(a.run('alcR()'), 0.8202 - 0.009 * 80 / 1.8 ** 2, 1e-9);
  a.run('state.profile = { weight: 200, sex: "f", height: 150 }');
  assert.equal(a.run('alcR()'), 0.4);
});

test('Alkohol: Promille-Verlauf steigt, fällt mit β und ist dann 0', async () => {
  const a = await loadApp({ state: { days: {}, profile: { weight: 80, sex: 'm' }, alcohol: { beta: 0.15, log: { '2026-12-08': [{ id: 'a1', min: 1200, ml: 500, vol: 5, fed: false, kcal: 210 }] } } } });
  const doses = a.json('alcDoses("2026-12-08")');
  assert.equal(doses.length, 1);
  const t0 = doses[0].t;
  const s = a.json(`alcSeries(alcDoses("2026-12-08"), ${t0}, ${t0 + 4}, 1 / 12)`);
  const peak = Math.max(...s.map((x) => x[1]));
  const widmarkMax = 19.725 * 0.9 / (0.7 * 80);
  assert.ok(peak > 0.6 * widmarkMax && peak < widmarkMax, `Spitze ${peak} unter Widmark-Maximum ${widmarkMax}`);
  assert.equal(s[0][1], 0, 'beim ersten Schluck noch 0');
  const sober = a.run(`alcSober(alcDoses("2026-12-08"), ${t0})`);
  near(sober - t0, widmarkMax / 0.15, 0.6, 'nüchtern etwa nach Menge/β');
  assert.equal(a.run(`alcLevelAt(alcDoses("2026-12-08"), ${sober + 0.5})`), 0);
  a.run('state.profile.weight = null');
  assert.equal(a.run(`alcLevelAt(alcDoses("2026-12-08"), ${t0 + 1})`), 0, 'ohne Gewicht keine Schätzung');
});

test('Alkohol: mit Essen langsamer und niedriger', async () => {
  const st = (fed) => ({ days: {}, profile: { weight: 70, sex: 'f' }, alcohol: { log: { '2026-12-08': [{ id: 'a1', min: 1200, ml: 200, vol: 12, fed }] } } });
  const peak = async (fed) => { const a = await loadApp({ state: st(fed) }); const t0 = a.json('alcDoses("2026-12-08")')[0].t; return Math.max(...a.json(`alcSeries(alcDoses("2026-12-08"), ${t0}, ${t0 + 4}, 1 / 12)`).map((x) => x[1])); };
  assert.ok(await peak(true) < await peak(false));
});

test('Alkohol-Getränk legt den kcal-Eintrag im Journal mit Uhrzeit an', async () => {
  const a = await loadApp();
  a.call('alcSyncDiary', '2026-12-09', { id: 'a1', n: 'Bier', ml: 500, min: 1215, kcal: 210 });
  const e = a.json('state.days["2026-12-09"]')[0];
  assert.deepEqual([e.alcId, e.t, e.grams, e.liq], ['a1', '20:15', 500, true]);
  near(e.k * e.grams / 100, 210, 1e-9);
  a.call('alcSyncDiary', '2026-12-09', { id: 'a1', del: true });
  assert.equal(a.run('"2026-12-09" in state.days'), false);
});

/* ---------- Vom Vortag übernehmen ---------- */
test('Mahlzeit vom Vortag übernehmen: neue IDs, Koffein-Getränk einmal, Koffein aus Essen verknüpft', async () => {
  const a = await loadApp({ state: {
    days: { '2026-12-08': [
      { id: 'e1', meal: 'breakfast', grams: 60, n: 'Müsli', k: 370 },
      { id: 'e2', meal: 'breakfast', grams: 300, ref: 'caff:k1', cafId: 'k1', src: 'caff', liq: true, n: 'Latte', k: 40 },
      { id: 'e3', meal: 'breakfast', grams: 250, cf: 32, liq: true, n: 'Energy', k: 45 },
      { id: 'e4', meal: 'lunch', grams: 200, n: 'Nudeln', k: 150 },
    ] },
    caffeine: { log: { '2026-12-08': [{ id: 'k1', min: 480, mg: 120, ml: 300, kcal: 120, tr: true, n: 'Latte' }] } },
  } });
  assert.equal(a.call('copyEntries', '2026-12-08', 'breakfast'), 3);
  const today = a.json('state.days["2026-12-09"]');
  assert.equal(today.length, 3, 'Frühstück: Müsli, Energy, Latte (nicht doppelt)');
  assert.equal(today.some((e) => ['e1', 'e2', 'e3'].includes(e.id)), false, 'neue IDs');
  assert.equal(today.filter((e) => e.cafId).length, 1);
  const caf = a.json('state.caffeine.log["2026-12-09"]');
  assert.equal(caf.length, 2, 'Latte-Eintrag + verknüpfter Koffein-Eintrag des Energy');
  assert.equal(caf.find((c) => c.fe).fe, today.find((e) => e.n === 'Energy').id);
  assert.equal(a.json('state.days["2026-12-08"]').length, 4, 'Vortag unverändert');
  assert.equal(a.call('copyEntries', '2026-12-07', null), 0, 'leerer Tag kopiert nichts');
});

// Erlaubt sind beide Wege: Getränk samt Promille-Eintrag kopieren oder Alkohol beim Übernehmen auslassen.
// Nicht erlaubt: ein kcal-Eintrag, dessen alcId auf keinen Alkohol-Eintrag des Tages zeigt.
test('Alkohol-Getränk vom Vortag übernehmen hinterlässt keinen verwaisten Eintrag', async () => {
  const a = await loadApp({ state: {
    days: { '2026-12-08': [{ id: 'e1', meal: 'snack', grams: 500, ref: 'alc:a1', alcId: 'a1', src: 'alc', liq: true, n: 'Bier', k: 42 }] },
    alcohol: { log: { '2026-12-08': [{ id: 'a1', min: 1200, ml: 500, vol: 5, kcal: 210, n: 'Bier' }] } },
  } });
  a.call('copyEntries', '2026-12-08', 'snack');
  const orphans = a.json('(state.days["2026-12-09"] || []).filter((e) => e.alcId && !(state.alcohol.log["2026-12-09"] || []).some((x) => x.id === e.alcId))');
  assert.deepEqual(orphans, []);
});

test('Verwaiste Koffein-Einträge werden beim Start gelöscht und gespeichert, alles andere bleibt', async () => {
  const D = '2026-12-07', E = '2026-12-08';
  const latte = { id: 'e1', meal: 'snack', grams: 300, ref: 'caff:k1', cafId: 'k1', src: 'caff', liq: true, n: 'Latte', k: 40 };
  const a = await loadApp({ state: {
    days: {
      [D]: [latte, { id: 'e2', meal: 'snack', grams: 250, src: 'custom', liq: true, n: 'Energy', k: 45, cf: 32 }],
      [E]: [Object.assign({}, latte, { id: 'e3' }), { id: 'e4', meal: 'snack', grams: 100, src: 'custom', n: 'Keks', k: 400 }],
    },
    // Tracker aus: Einträge mit Gegenstück am selben Tag bleiben trotzdem. E hat nur ein fremdes Getränk.
    caffeine: { enabled: false, log: { [D]: [{ id: 'k1', min: 480, mg: 90, ml: 300, kcal: 120, tr: true, n: 'Latte' }], [E]: [{ id: 'k2', min: 480, mg: 90, n: 'Kaffee' }] } },
  } });
  const ids = (s) => Object.fromEntries(Object.entries(s.days).map(([d, l]) => [d, l.map((e) => e.id)]));
  assert.deepEqual(ids(a.stored()), { [D]: ['e1', 'e2'], [E]: ['e4'] });
  assert.equal(a.stored().caffeine.log[E].length, 1, 'Koffein-Tracker unverändert');
  assert.equal(a.lastToast(), '1 alte Koffein-Einträge ohne Getränk entfernt');
});

test('Echter Koffein-Eintrag übersteht den Neustart', async () => {
  const a = await loadApp();
  a.run(`state.caffeine.log['2026-12-09'] = [{ id: 'k', min: 480, mg: 90, ml: 200, kcal: 60, tr: true, n: 'Latte' }];
    caffSyncDiary('2026-12-09', state.caffeine.log['2026-12-09'][0]); save()`);
  const b = await loadApp({ state: a.stored() });
  assert.equal(b.json('state.days["2026-12-09"]').length, 1, 'echter Eintrag übersteht den Neustart');
  assert.equal(b.run('orphanCafRemoved'), 0);
});

test('Koffein-Getränk ohne Eintrag im Tracker wird nicht weiterkopiert', async () => {
  const a = await loadApp();
  a.run(`state.days = { '2026-12-08': [
    { id: 'e1', meal: 'snack', grams: 300, cafId: 'weg', src: 'caff', liq: true, n: 'Latte', k: 40 },
    { id: 'e2', meal: 'snack', grams: 100, src: 'custom', n: 'Keks', k: 400 },
  ] }`);
  assert.equal(a.call('copyEntries', '2026-12-08', null), 1);
  assert.deepEqual(a.json('state.days["2026-12-09"].map((e) => e.n)'), ['Keks']);
});

/* ---------- Supplements ---------- */
test('Supplements: täglich, jeden 2. Tag, Wochentage, ab Datum, aus', async () => {
  const a = await loadApp();
  const due = (x, iso) => a.call('suppDue', Object.assign({ on: true, from: '2026-12-01', mode: 'daily' }, x), iso);
  assert.equal(a.call('suppDow', '2026-12-07'), 1, 'Montag = 1');
  assert.equal(a.call('suppDow', '2026-12-13'), 7, 'Sonntag = 7');
  assert.equal(due({}, '2026-12-09'), true);
  assert.equal(due({}, '2026-11-30'), false, 'vor dem Start');
  assert.equal(due({ on: false }, '2026-12-09'), false);
  assert.equal(due({ mode: 'every2', anchor: '2026-12-01' }, '2026-12-03'), true);
  assert.equal(due({ mode: 'every2', anchor: '2026-12-01' }, '2026-12-04'), false);
  assert.equal(due({ mode: 'every2', anchor: '2026-12-02' }, '2026-12-01'), false, 'vor dem Anker nie');
  assert.equal(due({ mode: 'every2', from: '2026-03-28', anchor: '2026-03-28' }, '2026-03-30'), true, 'über die Zeitumstellung');
  assert.equal(due({ mode: 'days', days: [1, 3] }, '2026-12-09'), true, 'Mittwoch');
  assert.equal(due({ mode: 'days', days: [1, 3] }, '2026-12-10'), false, 'Donnerstag');
});

test('Supplements: abhaken, zurücknehmen, leere Tage entfernen', async () => {
  const a = await loadApp();
  a.call('suppSetTaken', '2026-12-09', 's-cr', true);
  a.call('suppSetTaken', '2026-12-09', 's-cr', true);
  assert.deepEqual(a.json('state.supp.log["2026-12-09"]'), ['s-cr'], 'doppelt abhaken bleibt einmal');
  a.call('suppSetTaken', '2026-12-09', 's-cr', false);
  assert.equal(a.run('"2026-12-09" in state.supp.log'), false);
});

test('Koffein-Tablette zählt im Koffein-Tracker mit', async () => {
  const a = await loadApp();
  const x = { id: 'tab', kind: 'caffeine', unit: 'mg', amount: 200, name: 'Koffein-Tablette', time: '08:00' };
  a.call('suppCafSync', '2026-12-09', x, true);
  assert.deepEqual(a.json('state.caffeine.log["2026-12-09"]'), [{ id: 'supp-tab', min: 600, mg: 200, n: 'Koffein-Tablette', dur: 0 }]);
  a.call('suppCafSync', '2026-12-08', x, true);
  assert.equal(a.run('state.caffeine.log["2026-12-08"][0].min'), 480, 'anderer Tag: geplante Uhrzeit');
  a.call('suppCafSync', '2026-12-09', x, false);
  assert.equal(a.run('"2026-12-09" in state.caffeine.log'), false);
  a.call('suppCafSync', '2026-12-09', Object.assign({}, x, { unit: 'Tabl.' }), true);
  assert.equal(a.run('"2026-12-09" in state.caffeine.log'), false, 'nur mit Einheit mg');
});

test('Supplements normalisieren: Standardliste, kaputte Einträge raus, fehlende Felder ergänzt', async () => {
  const a = await loadApp();
  assert.deepEqual(a.json('suppNormalize(undefined).items.map((x) => x.id)'), ['s-cr', 's-b12', 's-om', 's-fe']);
  const s = a.json('suppNormalize({ items: [null, { name: "ohne id" }, { id: "x", name: "Zink" }], log: 5 })');
  assert.deepEqual(s.items.map((x) => x.id), ['x']);
  assert.equal(s.items[0].mode, 'daily');
  assert.deepEqual(s.log, {});
  assert.equal(a.run('SUPP_CAT.every((c) => c.ev === undefined || ["gut", "teil", "nicht"].includes(c.ev))'), true, 'Studienlage nur mit erlaubten Werten');
});

/* ---------- Magen-Modell und Uhrzeiten ---------- */
test('Magen-Modell: 250 kcal liegen nach 1/2/4 h in den Szintigrafie-Normalwerten (Abell 2008)', async () => {
  const a = await loadApp();
  const ev = { h: 12, kcal: 250, f: 0, liq: false };
  const left = (dt) => a.call('tlRemain', ev, 12 + dt) / 250;
  assert.ok(left(1) >= 0.37 && left(1) <= 0.90, `1 h: ${left(1)}`);
  assert.ok(left(2) >= 0.30 && left(2) <= 0.60, `2 h: ${left(2)}`);
  assert.ok(left(4) >= 0 && left(4) <= 0.10, `4 h: ${left(4)}`);
  assert.equal(a.call('tlRemain', ev, 11), 0, 'vor dem Essen leer');
  const end = a.callJson('tlPhases', ev).stomachEnd;
  near(a.call('tlRemain', ev, end) / 250, 0.1, 0.01, 'Ende der Magenphase = 90 % entleert');
});

test('Magen-Modell: Getränke schnell, große fettreiche Mahlzeiten länger, Grenzen 0,75–4,5 h', async () => {
  const a = await loadApp();
  assert.equal(a.call('tlHalf', { liq: true, kcal: 500, f: 30 }), 0.4);
  const small = a.call('tlHalf', { kcal: 250, f: 0 });
  const big = a.call('tlHalf', { kcal: 1200, f: 60 });
  assert.ok(big > small);
  assert.equal(a.call('tlHalf', { kcal: 20000, f: 2000 }), 4.5);
  assert.equal(a.call('tlHalf', { kcal: 1, f: 0 }) >= 0.75, true);
});

test('Uhrzeit eines Eintrags: eigene Zeit > Koffein-Zeit > Mahlzeit-Zeit > Standard', async () => {
  const a = await loadApp({ state: { days: {}, caffeine: { log: { '2026-12-09': [{ id: 'k1', min: 555, mg: 80 }] } }, timeline: { times: { '2026-12-09': { lunch: '13:15' } } } } });
  assert.equal(a.call('tlEntryTime', '2026-12-09', { t: '09:45', meal: 'lunch' }), 9.75);
  assert.equal(a.call('tlEntryTime', '2026-12-09', { cafId: 'k1', meal: 'snack' }), 9.25);
  assert.equal(a.call('tlEntryTime', '2026-12-09', { meal: 'lunch' }), 13.25);
  assert.equal(a.call('tlEntryTime', '2026-12-09', { meal: 'dinner' }), 19);
  assert.equal(a.call('tlHM', 25.5), '01:30');
  assert.equal(a.call('tlHM', -0.5), '23:30');
  assert.equal(a.json('tlNormalize({ preset: "gibtsnicht", times: 3 }).preset'), 'balanced');
  assert.equal(a.run('Object.values(TL_PRESETS).filter((p) => p.split).every((p) => Object.values(p.split).reduce((s, v) => s + v, 0) === 100)'), true, 'Verteilungen ergeben 100 %');
});
