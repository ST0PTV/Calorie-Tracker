// Speicher, Laden, Backup-Import (normalizeState) und Backup-Erinnerung. Nur erfundene Testdaten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers/app.mjs';

const entry = (o) => Object.assign({ id: 'e' + Math.random().toString(36).slice(2, 7), meal: 'lunch', grams: 100, src: 'custom', n: 'Testessen', k: 200, p: 10, c: 20, f: 5, fi: 2, su: 3 }, o);

test('Leerer Speicher startet mit leerem Zustand', async () => {
  const a = await loadApp();
  assert.deepEqual(a.json('state.days'), {});
  assert.deepEqual(a.json('state.goalHistory'), []);
  assert.equal(a.run('state.theme'), 'auto');
  assert.equal(a.ls.getItem('ct.v1'), null, 'Start allein darf nichts speichern');
});

test('Gespeicherter Zustand wird beim Start gelesen', async () => {
  const a = await loadApp({ state: { days: { '2026-12-08': [entry({ k: 300 })] }, custom: [], theme: 'light' } });
  assert.equal(a.run('state.theme'), 'light');
  assert.equal(a.run('dayTotals("2026-12-08").k'), 300);
});

test('Kaputte Daten im Speicher: App startet leer statt abzustürzen', async () => {
  const a = await loadApp({ storage: { 'ct.v1': '{kaputt' } });
  assert.deepEqual(a.json('state.days'), {});
});

// Wie die Daten gerettet werden (gleicher Key oder Sicherungskopie), legt der Test nicht fest – nur, dass sie bleiben.
test('Kaputte Daten im Speicher gehen beim nächsten Speichern nicht verloren', async () => {
  const a = await loadApp({ storage: { 'ct.v1': '{kaputt' } });
  a.run('save()');
  assert.equal([...a.ls.m.values()].includes('{kaputt'), true);
});

test('Zweites unlesbares Laden: auch der neue Stand bleibt erhalten', async () => {
  const a = await loadApp({ storage: { 'ct.v1': '{neu kaputt', 'ct.v1.rettung': '{alt kaputt' } });
  a.run('save()');
  const all = [...a.ls.m.values()];
  assert.ok(all.includes('{alt kaputt'), 'alte Kopie unverändert');
  assert.ok(all.includes('{neu kaputt'), 'neuer Stand gesichert');
});

test('Derselbe unlesbare Stand wird nur einmal kopiert', async () => {
  const a = await loadApp({ storage: { 'ct.v1': '{kaputt', 'ct.v1.rettung': '{kaputt' } });
  assert.equal(a.ls.m.size, 2);
});

test('Kein Platz für eine weitere Rettungskopie: App speichert nicht über die Rohdaten', async () => {
  const storage = { 'ct.v1': '{neu', 'ct.v1.rettung': '{1' };
  for (let i = 2; i <= 9; i++) storage['ct.v1.rettung.' + i] = '{' + i;
  const a = await loadApp({ storage });
  a.run('save()');
  assert.equal(a.ls.getItem('ct.v1'), '{neu');
});

test('Alle Daten löschen entfernt auch die Rettungskopien, fremde Keys bleiben', async () => {
  const a = await loadApp({ storage: { 'ct.v1': '{b', 'ct.v1.rettung': '{a', tt_demo: '1' } });
  a.run('wipeAll()');
  assert.deepEqual([...a.ls.m.keys()].sort(), ['ct.v1', 'tt_demo']);
  assert.deepEqual(a.stored().days, {});
});

// Ein einziger kaputter Teil darf weder den Start noch die Anzeige abbrechen, und Gültiges daneben bleibt.
test('Kaputte Teile in Listen und Protokollen werden verworfen, Rest bleibt', async () => {
  const D = '2026-12-09', E = '2026-12-08';
  const a = await loadApp({ state: {
    days: { [D]: [null, entry({ id: 'ok' }), 5], [E]: [entry({ id: 'x' })] },
    custom: [null, { id: 'c1', n: 'Eigenes', k: 100 }], favs: [null], recent: [3], pantry: ['x'],
    water: { log: { [D]: [250, null, { id: 'w', ml: 300, min: 1 }], [E]: { a: 1 } } },
    caffeine: { log: { [D]: [null, { id: 'k', min: 480, mg: 90, n: 'Kaffee' }], [E]: 7 } },
    alcohol: { log: { [D]: [null], [E]: { a: 1 } } },
    supp: { items: [], log: { [D]: 4, [E]: ['s1', null] } },
  } });
  assert.equal(a.run('loadFailed'), false);
  assert.deepEqual(a.json(`state.days["${D}"].map((e) => e.id)`), ['ok']);
  assert.deepEqual(a.json('[state.custom.length, state.favs, state.recent, state.pantry]'), [1, [], [], []]);
  assert.deepEqual(a.json('state.water.log'), { [D]: [250, { id: 'w', ml: 300, min: 1 }] });
  assert.deepEqual(a.json(`state.caffeine.log["${D}"].map((e) => e.id)`), ['k']);
  assert.equal(a.run(`state.caffeine.log["${E}"]`), undefined);
  assert.deepEqual(a.json('state.supp.log'), { [E]: ['s1'] });
  for (const t of ['diary', 'food', 'history', 'settings']) a.run(`goTab('${t}')`);
});

test('save() schreibt nur ct.v1 und lässt fremde Keys in Ruhe', async () => {
  const a = await loadApp({ storage: { tt_demo: '1', wt_settings: '{"a":1}', 'rezeptbuch-x': 'y' } });
  a.run('state.theme = "dark"; save()');
  assert.equal(a.stored().theme, 'dark');
  assert.equal(a.ls.getItem('tt_demo'), '1');
  assert.equal(a.ls.getItem('wt_settings'), '{"a":1}');
  assert.equal(a.ls.getItem('rezeptbuch-x'), 'y');
});

test('Speicher voll: save() meldet es statt still zu scheitern', async () => {
  const a = await loadApp();
  a.ls.full = true;
  a.run('save()');
  assert.match(a.lastToast(), /Speichern fehlgeschlagen/);
});

test('normalizeState füllt fehlende Bereiche mit Standardwerten', async () => {
  const a = await loadApp();
  a.setState({ days: {} });
  const s = a.json('state');
  for (const k of ['water', 'supp', 'timeline', 'profile', 'alcohol', 'caffeine', 'wgoal']) assert.equal(typeof s[k], 'object', k);
  assert.deepEqual(s.water.hist, [{ from: '2000-01-01', goal: 1500 }]);
  assert.deepEqual(s.caffeine.log, {});
  assert.deepEqual(s.alcohol.log, {});
  assert.equal(s.sugarPct, 10);
});

test('normalizeState repariert ungültige Werte', async () => {
  const a = await loadApp();
  a.setState({ days: {}, theme: 'neon', sugarPct: 7, meals: [null, { id: 'm1', items: [] }, { id: 'm2', items: [{ n: 'x' }] }], weekSeen: 5, dayDone: 3, slices: 'x', water: { log: null, hist: [] }, caffeine: { log: 'x' } });
  const s = a.json('state');
  assert.equal(s.theme, 'auto');
  assert.equal(s.sugarPct, 10);
  assert.deepEqual(s.meals.map((m) => m.id), ['m2'], 'leere und kaputte Mahlzeiten fallen weg');
  assert.equal(s.weekSeen, null);
  assert.equal(s.dayDone, null);
  assert.deepEqual(s.slices, {});
  assert.deepEqual(s.water.log, {});
  assert.deepEqual(s.caffeine.log, {});
});

test('Entfernte Funktionen (2.3.0) werden aufgeräumt, Level-Daten (2.4.0) bleiben', async () => {
  const a = await loadApp();
  a.setState({ days: {}, sug: [1], diet: 'vegan', sugRatings: {}, level: { xp: 12 } });
  const s = a.json('state');
  assert.equal('sug' in s, false);
  assert.equal('diet' in s, false);
  assert.equal('sugRatings' in s, false);
  assert.deepEqual(s.level, { xp: 12 });
});

test('Altes Backup ohne Ziel-Historie: Ziel gilt ab dem ersten Journal-Tag', async () => {
  const a = await loadApp();
  a.setState({ settings: { goal: 2100, protein: 120, carbs: 230, fat: 70 }, days: { '2026-03-05': [entry()], '2026-02-10': [entry()], '2026-01-01': [] } });
  const h = a.json('state.goalHistory');
  assert.equal(h.length, 1);
  assert.equal(h[0].from, '2026-02-10', 'leere Tage zählen nicht als erster Tag');
  assert.equal(h[0].goal, 2100);
  assert.equal(h[0].protein, 120);
  assert.equal(h[0].weight, null);
});

test('Ziel-Historie wird nach Datum sortiert, Gewicht kommt ins Profil', async () => {
  const a = await loadApp();
  a.setState({ days: {}, goalHistory: [{ from: '2026-06-01', goal: 2000, weight: 72 }, { from: '2026-01-01', goal: 2200, weight: 75 }] });
  assert.deepEqual(a.json('state.goalHistory.map((h) => h.from)'), ['2026-01-01', '2026-06-01']);
  assert.equal(a.run('state.profile.weight'), 72, 'jüngstes Gewicht aus der Historie');
});

test('Backup-Rundreise: Export → Import ergibt denselben Zustand', async () => {
  const a = await loadApp({ state: {
    days: { '2026-12-01': [entry({ k: 150 }), entry({ meal: 'snack', k: 90 })] },
    goalHistory: [{ from: '2026-11-01', goal: 2300, protein: 130, carbs: 260, fat: 75, preset: 'muscle', pf: 1.6, ff: 1, weight: 80 }],
    custom: [{ id: 'c1', src: 'custom', n: 'Eigenes Müsli', k: 380, p: 12, c: 60, f: 9 }],
    water: { goal: 2000, step: 300, log: { '2026-12-01': [{ id: 'w1', ml: 500, min: 600 }] }, hist: [{ from: '2026-01-01', goal: 2000 }] },
    caffeine: { log: { '2026-12-01': [{ id: 'k1', min: 480, mg: 90, n: 'Kaffee', dur: 15 }] } },
    profile: { weight: 80, sex: 'm', height: 182, birthYear: 1990 },
    weightLog: { '2026-12-01': 80 }, theme: 'dark', zukunft: { neu: true },
  } });
  const exported = a.json('state');
  const b = await loadApp();
  b.setState(exported);
  assert.deepEqual(b.json('state'), exported, 'Import eines frischen Exports darf nichts verändern');
  assert.deepEqual(exported.zukunft, { neu: true }, 'unbekannte Felder (neuere Version) bleiben erhalten');
});

test('normalizeState ist idempotent', async () => {
  const a = await loadApp();
  a.setState({ settings: { goal: 1900 }, days: { '2026-05-05': [entry()] }, supp: { items: [{ id: 'x' }] } });
  const once = a.json('state');
  a.setState(once);
  assert.deepEqual(a.json('state'), once);
});

test('Backup-Erinnerung nach 7 Tagen, nicht ohne Daten', async () => {
  const a = await loadApp();
  assert.equal(a.run('backupDue()'), false, 'ohne Daten keine Erinnerung');
  a.run('state.days["2026-12-08"] = [{ grams: 100, k: 100 }]');
  assert.equal(a.run('backupDue()'), true, 'Daten, aber noch nie gesichert');
  a.run('state.lastBackup = Date.now() - 6 * 864e5');
  assert.equal(a.run('backupDue()'), false);
  assert.equal(a.run('backupText()'), 'Letztes Backup: vor 6 Tagen.');
  a.run('state.lastBackup = Date.now() - 7 * 864e5');
  assert.equal(a.run('backupDue()'), true);
  a.run('state.lastBackup = Date.now()');
  assert.equal(a.run('backupText()'), 'Letztes Backup: heute.');
});
