// Nährwerte, Makro-Presets, Ziele mit Datum und Tagesbewertung. Nur erfundene Testdaten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers/app.mjs';

const app = await loadApp({ bls: true });
const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, `${msg || ''} ${got} ≠ ${want} ± ${tol}`);

test('per(): Nährwerte je 100 g auf die Menge umrechnen', () => {
  const v = app.callJson('per', { k: 350, p: 12, c: 60, f: 7, fi: 10, su: 4 }, 40);
  near(v.k, 140, 1e-9); near(v.p, 4.8, 1e-9); near(v.c, 24, 1e-9); near(v.f, 2.8, 1e-9); near(v.fi, 4, 1e-9);
  assert.deepEqual(app.callJson('per', { k: 100 }, 0), { k: 0, p: 0, c: 0, f: 0, fi: 0, su: 0, fs: 0 });
});

test('Freier Zucker: gespeicherter Wert höchstens Gesamtzucker, sonst BLS, sonst Gesamtzucker', () => {
  assert.equal(app.call('fsOf', { su: 5, fs: 9 }), 5, 'fs > su wird gekappt');
  assert.equal(app.call('fsOf', { su: 5, fs: 2 }), 2);
  assert.equal(app.call('fsOf', { id: 'off:123', su: 7 }), 7, 'ohne Angabe konservativ = Gesamtzucker');
  const apfel = app.json('bls.find((f) => /^Apfel/.test(f.n) && f.su > 5 && f.fs === 0)');
  assert.ok(apfel, 'BLS-Apfel mit natürlichem Zucker gefunden');
  assert.equal(app.call('fsOf', { ref: apfel.id, su: apfel.su }), 0, 'Obst: Zucker zählt nicht als frei');
});

test('sumEntries(): Summe über Einträge, leere Liste = 0', () => {
  const t = app.callJson('sumEntries', [{ grams: 200, k: 50, p: 1, c: 10, f: 0, su: 8 }, { grams: 50, k: 400, p: 20, c: 0, f: 30 }]);
  near(t.k, 300, 1e-9); near(t.p, 12, 1e-9); near(t.f, 15, 1e-9); near(t.su, 16, 1e-9);
  assert.deepEqual(app.callJson('sumEntries', []), { k: 0, p: 0, c: 0, f: 0, fi: 0, su: 0, fs: 0 });
});

test('calcMacros(): Eiweiß und Fett aus g/kg, Kohlenhydrate aus dem Rest (Atwater 4/4/9)', () => {
  const m = app.callJson('calcMacros', 2000, 80, 0.8, 1.0);
  assert.equal(m.protein, 64);
  assert.equal(m.fat, 80);
  assert.equal(m.carbs, 256); // (2000 − 64·4 − 80·9) / 4
  assert.equal(m.carbsNegative, false);
  near(m.pctP + m.pctF + m.pctC, 100, 0.5, 'Anteile ergeben 100 %');
  assert.equal(app.call('calcMacros', 2000, null, 0.8, 1), null, 'ohne Gewicht keine Berechnung');
  assert.equal(app.call('calcMacros', 2000, 80, null, 1), null);
});

test('calcMacros(): Eiweiß + Fett über dem Kalorienziel → KH 0 und Warnflag', () => {
  const m = app.callJson('calcMacros', 1200, 120, 2.2, 1.0);
  assert.equal(m.carbs, 0);
  assert.equal(m.carbsNegative, true);
});

test('Presets passen zu den Faktoren im README', () => {
  assert.deepEqual(app.json('[PRESETS.dge.pf, PRESETS.dge.ff, PRESETS.muscle.pf, PRESETS.muscle.ff, PRESETS.cut.pf, PRESETS.cut.ff]'), [0.8, 1, 1.6, 1, 2.2, 0.8]);
  assert.equal(app.run('Object.values(PRESETS).flatMap((p) => p.refs).every((r) => REFS[r])'), true, 'jede Quelle existiert');
});

test('Ballaststoff- und Zuckerziel: Presets automatisch (DGE/WHO), Eigene manuell', () => {
  app.run('state.sugarPct = 10');
  assert.deepEqual(app.callJson('sfTargets', { preset: 'dge', goal: 2000 }), { fiber: 30, sugar: 50 }); // 10 % von 2000 kcal / 4
  app.run('state.sugarPct = 5');
  assert.deepEqual(app.callJson('sfTargets', { preset: 'cut', goal: 2000 }), { fiber: 30, sugar: 25 });
  assert.deepEqual(app.callJson('sfTargets', { preset: 'custom', fiber: 25, sugar: 40 }), { fiber: 25, sugar: 40 });
  app.run('state.sugarPct = 10');
});

test('goalsFor(): Ziel gilt ab seinem Datum, davor das erste Ziel', async () => {
  const a = await loadApp({ state: { days: {}, goalHistory: [{ from: '2026-03-01', goal: 2400 }, { from: '2026-01-01', goal: 2200 }, { from: '2026-06-15', goal: 2000 }] } });
  assert.equal(a.call('goalsFor', '2025-12-31').goal, 2200, 'vor dem ersten Ziel');
  assert.equal(a.call('goalsFor', '2026-02-28').goal, 2200);
  assert.equal(a.call('goalsFor', '2026-03-01').goal, 2400, 'am Stichtag gilt das neue Ziel');
  assert.equal(a.call('goalsFor', '2026-06-14').goal, 2400);
  assert.equal(a.call('goalsFor', '2026-12-31').goal, 2000);
  const b = await loadApp();
  assert.equal(b.call('goalsFor', '2026-01-01').goal, null, 'ohne Ziel: leere Einstellungen');
});

test('Neues Gewicht: Makros ab heute neu, frühere Tage unverändert, Gewichtsverlauf ergänzt', async () => {
  const a = await loadApp({ state: { days: {}, goalHistory: [{ from: '2026-11-01', goal: 2000, protein: 64, fat: 80, carbs: 256, preset: 'dge', pf: 0.8, ff: 1, weight: 80 }] } });
  const msg = a.call('applyProfileWeight', 75);
  assert.match(msg, /Makroziele ab heute angepasst/);
  const h = a.json('state.goalHistory');
  assert.equal(h.length, 2);
  assert.deepEqual(h[0], { from: '2026-11-01', goal: 2000, protein: 64, fat: 80, carbs: 256, preset: 'dge', pf: 0.8, ff: 1, weight: 80 }, 'altes Ziel unberührt');
  assert.equal(h[1].from, '2026-12-09');
  assert.equal(h[1].protein, 60);
  assert.equal(h[1].fat, 75);
  assert.equal(h[1].carbs, Math.round((2000 - 60 * 4 - 75 * 9) / 4));
  assert.equal(a.run('state.profile.weight'), 75);
  assert.deepEqual(a.json('state.weightLog'), { '2026-12-09': 75 });
  a.call('applyProfileWeight', 74);
  assert.equal(a.json('state.goalHistory').length, 2, 'zweites Wiegen am selben Tag ersetzt den Tageseintrag');
});

test('Tagesbewertung: grün nur ±10 %, darüber gelb, deutlich darunter neutral', () => {
  assert.equal(app.call('dayGoalState', '2026-12-01', 2000, 2000), 'ok');
  assert.equal(app.call('dayGoalState', '2026-12-01', 2200, 2000), 'ok', 'Grenze +10 % zählt noch');
  assert.equal(app.call('dayGoalState', '2026-12-01', 1800, 2000), 'ok', 'Grenze −10 % zählt noch');
  assert.equal(app.call('dayGoalState', '2026-12-01', 2201, 2000), 'over');
  assert.equal(app.call('dayGoalState', '2026-12-01', 1000, 2000), 'low', 'wenig essen ist kein Erfolg');
  assert.equal(app.call('dayGoalState', '2026-12-09', 1000, 2000), 'open', 'heute läuft noch');
  assert.equal(app.call('dayGoalState', '2026-12-01', 1500, null), null);
});

test('Flüssigkeiten im BLS erkennen (ml statt g)', () => {
  const liq = (id, n) => app.call('blsLiquid', id, n);
  assert.equal(liq('bls:N100000', 'Mineralwasser'), true);
  assert.equal(liq('bls:N200000', 'Kakaopulver'), false);
  assert.equal(liq('bls:N200001', 'Kakaopulver-Getränk'), true);
  assert.equal(liq('bls:F100000', 'Apfelsaft'), true);
  assert.equal(liq('bls:F100001', 'Apfelsaft Konzentrat'), false);
  assert.equal(liq('bls:F100002', 'Orangennektarine'), false);
  assert.equal(liq('bls:M100000', 'Vollmilch 3,5 % Fett'), true);
  assert.equal(liq('bls:M100001', 'Kondensmilch 7,5 % Fett'), false);
  assert.equal(liq('bls:H100000', 'Haferdrink'), true);
  assert.equal(liq('bls:C100000', 'Hafer Flocken'), false);
  assert.equal(liq('off:123', 'Cola'), false, 'nur BLS-IDs');
  assert.equal(app.call('unitOf', { id: 'off:1', n: 'Cola', liq: true }), 'ml', 'eigenes Häkchen hat Vorrang');
  assert.equal(app.call('unitOf', { id: 'bls:P100000', n: 'Bier', liq: false }), 'g');
});

test('Open Food Facts: Ernährungsform und Allergene', () => {
  assert.deepEqual(app.callJson('offDiet', { ingredients_analysis_tags: ['en:vegan'], allergens_tags: ['en:soybeans', 'en:unbekannt'] }), { d: 2, a: ['so'] });
  assert.deepEqual(app.callJson('offDiet', { ingredients_analysis_tags: ['en:non-vegetarian'], allergens_tags: ['en:fish'] }), { d: 0, a: ['fi'] });
  assert.deepEqual(app.callJson('offDiet', { allergens_tags: ['en:milk'] }), { d: null, a: null }, 'ohne Ernährungsform keine Allergen-Aussage');
});

test('Suche: ganze Wörter und zusammengeschriebene Begriffe, eigene Lebensmittel zuerst', () => {
  const names = (q) => app.json(`searchFoods(${JSON.stringify(q)}).slice(0, 5).map((f) => f.n)`);
  assert.equal(names('haferflocken')[0], 'Hafer Flocken');
  assert.equal(names('Vollmilch')[0].startsWith('Vollmilch'), true);
  assert.deepEqual(names('   '), []);
  assert.deepEqual(names('xyzqwv'), []);
  app.run('state.custom = [{ id: "c-test", src: "custom", n: "Hafer Flocken Spezial", k: 370 }]');
  assert.equal(names('hafer')[0], 'Hafer Flocken Spezial');
  app.run('state.custom = []');
});

test('Formatierung: deutsches Zahlenformat und echtes Minus', () => {
  assert.equal(app.call('fmt', 1234.4), '1.234');
  assert.equal(app.call('fmt', -50), '−50');
  assert.equal(app.call('fmtS', 12), '+12');
  assert.equal(app.call('r1', 2.25), '2,3');
  assert.equal(app.call('num', '2,5'), 2.5);
  assert.equal(app.call('num', 'abc'), null);
  assert.equal(app.call('esc', '<b a="x">&\''), '&lt;b a=&quot;x&quot;&gt;&amp;&#39;');
  assert.equal(app.call('norm', 'Käse-Brötchen Straße'), 'kaesebroetchen strasse');
});

test('Datum: addDays über Monats- und Sommerzeitgrenzen', () => {
  assert.equal(app.call('addDays', '2026-03-28', 1), '2026-03-29');
  assert.equal(app.call('addDays', '2026-03-29', 1), '2026-03-30', 'Zeitumstellung');
  assert.equal(app.call('addDays', '2026-10-25', 1), '2026-10-26');
  assert.equal(app.call('addDays', '2026-12-31', 1), '2027-01-01');
  assert.equal(app.call('addDays', '2026-03-01', -1), '2026-02-28');
});
