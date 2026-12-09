// Lebensmittel teilen (Export/Import ohne persönliche Daten) und Pflege eigener Lebensmittel. Nur erfundene Testdaten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers/app.mjs';

const own = { id: 'c1', src: 'custom', n: 'Eigenes Brot', brand: '', k: 250, p: 9, c: 45, f: 3, fi: 6, su: 2 };
const offFood = { id: 'off:4012345678901', src: 'off', n: 'Joghurt Natur', brand: 'Testmarke', k: 65, p: 4, c: 5, f: 3, su: 5, sliceG: null };
const source = () => ({
  custom: [own],
  pantry: [{ id: 'bls:C133000', src: 'bls', n: 'Hafer Flocken', k: 348, p: 13, c: 53, f: 7, added: 1 }],
  offCache: { 4012345678901: offFood },
  recent: [],
  favs: [{ id: 'c1', src: 'custom', n: 'Eigenes Brot', k: 250 }],
  slices: { 'off:4012345678901': 12, 'bls:W000000': 9 },
  profile: { weight: 81, sex: 'm', height: 180, birthYear: 1990 },
  goalHistory: [{ from: '2026-01-01', goal: 2500, weight: 81 }],
  weightLog: { '2026-12-01': 81 },
  days: {
    '2026-12-01': [
      { id: 'e1', meal: 'breakfast', grams: 73, ref: 'bls:M111000', src: 'bls', n: 'Vollmilch', k: 64, p: 3, c: 5, f: 4, t: '07:41' },
      { id: 'e2', meal: 'snack', grams: 100, quick: true, n: 'Schnelleintrag', k: 333 },
      { id: 'e3', meal: 'snack', grams: 250, ref: 'caff:k1', cafId: 'k1', src: 'caff', n: 'Kaffee', k: 2 },
      { id: 'e4', meal: 'snack', grams: 500, ref: 'alc:a1', alcId: 'a1', src: 'alc', n: 'Bier', k: 42 },
    ],
  },
});

test('Export enthält nur Lebensmittel, keine persönlichen Daten', async () => {
  const a = await loadApp({ state: source() });
  const p = a.json('foodsPayload()');
  assert.equal(p.format, 'kalorien-tracker-lebensmittel');
  assert.deepEqual(Object.keys(p).sort(), ['custom', 'exported', 'foods', 'format', 'off', 'slices', 'v']);
  assert.deepEqual(p.custom.map((f) => f.id), ['c1']);
  assert.deepEqual(p.foods.map((f) => f.id).sort(), ['bls:C133000', 'bls:M111000', 'off:4012345678901']);
  const txt = JSON.stringify(p);
  for (const leak of ['"grams"', '"meal"', '"t":', '07:41', '2026-12-01', '"weight"', '"goal"', '"added"', '"lastGrams"', 'Schnelleintrag', '"quick"']) {
    assert.equal(txt.includes(leak), false, `Export verrät ${leak}`);
  }
  assert.deepEqual(p.slices, { 'off:4012345678901': 12 }, 'nur Scheibengewichte exportierter Lebensmittel');
  assert.deepEqual(Object.keys(p.off), ['4012345678901']);
});

test('Tracker-Getränke (Koffein, Alkohol) und Schnelleinträge werden nicht geteilt', async () => {
  const a = await loadApp({ state: source() });
  const ids = a.json('foodsPayload().foods.map((f) => f.id)');
  assert.equal(ids.some((id) => /^(caff|alc):/.test(id)), false);
});

test('Import einer Lebensmittel-Datei: eigene → „Eigene“, Rest → „Vorgemerkt“, Vorhandenes bleibt', async () => {
  const a = await loadApp({ state: source() });
  const payload = a.json('foodsPayload()');
  const b = await loadApp({ state: { days: {}, custom: [{ id: 'x9', src: 'custom', n: 'Eigenes BROT', k: 250.4 }], slices: { 'off:4012345678901': 20 } } });
  b.call('importFoods', payload);
  assert.match(b.dialogs[0], /Hinzufügen: 0 eigene Lebensmittel und 3 weitere/, 'gleicher Name + kcal gilt als schon vorhanden');
  assert.deepEqual(b.json('state.custom.map((f) => f.id)'), ['x9']);
  assert.deepEqual(b.json('state.pantry.map((f) => f.id)').sort(), ['bls:C133000', 'bls:M111000', 'off:4012345678901']);
  assert.equal(b.run('state.slices["off:4012345678901"]'), 20, 'eigenes Scheibengewicht wird nicht überschrieben');
  assert.equal(b.run('state.offCache["4012345678901"].n'), 'Joghurt Natur');
  assert.match(b.lastToast(), /3 Lebensmittel übernommen/);
  assert.equal(b.stored().pantry.length, 3, 'gespeichert');

  b.call('importFoods', payload);
  assert.match(b.lastToast(), /Alles schon vorhanden/, 'zweiter Import ändert nichts');
  assert.equal(b.json('state.pantry').length, 3);
});

test('Import abbrechen ändert nichts', async () => {
  const a = await loadApp({ state: source() });
  const payload = a.json('foodsPayload()');
  const b = await loadApp({ confirm: false });
  b.call('importFoods', payload);
  assert.equal(b.dialogs.length, 1);
  assert.deepEqual(b.json('state.custom'), []);
  assert.deepEqual(b.json('state.pantry'), []);
  assert.equal(b.ls.getItem('ct.v1'), null);
});

test('Vollständiges Backup als Lebensmittel-Datei: nur Lebensmittel werden übernommen', async () => {
  const b = await loadApp({ state: { days: {}, goalHistory: [{ from: '2026-05-01', goal: 1800 }] } });
  b.call('importFoods', source());
  assert.match(b.dialogs[0], /vollständiges Backup – übernommen werden nur Lebensmittel/);
  assert.deepEqual(b.json('state.custom.map((f) => f.id)'), ['c1']);
  assert.deepEqual(b.json('state.days'), {}, 'Journal bleibt leer');
  assert.equal(b.run('state.goalHistory[0].goal'), 1800, 'Ziele bleiben');
  assert.equal(b.run('state.profile.weight'), null, 'Profil bleibt');
});

test('Keine Lebensmittel-Datei: Hinweis, keine Änderung', async () => {
  const b = await loadApp();
  b.call('importFoods', { foo: 1 });
  assert.match(b.lastToast(), /Keine Lebensmittel-Datei/);
  b.call('importFoods', null);
  assert.equal(b.dialogs.length, 0);
});

test('Eigenes Lebensmittel bearbeiten aktualisiert Favoriten, Zuletzt und Vorgemerkt, nicht das Journal', async () => {
  const s = source();
  s.recent = [{ id: 'c1', src: 'custom', n: 'Eigenes Brot', k: 250, lastGrams: 80 }];
  s.pantry.push({ id: 'c1', src: 'custom', n: 'Eigenes Brot', k: 250, added: 5 });
  s.days['2026-12-01'].push({ id: 'e5', meal: 'lunch', grams: 80, ref: 'c1', src: 'custom', n: 'Eigenes Brot', k: 250 });
  const a = await loadApp({ state: s });
  a.call('saveOwnFood', Object.assign({}, own, { n: 'Eigenes Brot (neu)', k: 240 }));
  assert.equal(a.run('state.custom[0].k'), 240);
  assert.equal(a.run('state.favs[0].n'), 'Eigenes Brot (neu)');
  assert.equal(a.run('state.recent[0].k'), 240);
  assert.equal(a.run('state.recent[0].lastGrams'), 80, 'zuletzt verwendete Menge bleibt');
  assert.equal(a.run('state.pantry.find((x) => x.id === "c1").added'), 5, 'Vormerk-Zeitpunkt bleibt');
  assert.equal(a.run('state.days["2026-12-01"].find((e) => e.id === "e5").k'), 250, 'eingetragene Tage bleiben unverändert');
});

test('Eigenes Lebensmittel löschen: aus Listen entfernt, Journal-Einträge bleiben', async () => {
  const s = source();
  s.days['2026-12-01'].push({ id: 'e5', meal: 'lunch', grams: 80, ref: 'c1', src: 'custom', n: 'Eigenes Brot', k: 250 });
  const a = await loadApp({ state: s });
  a.call('removeOwnFood', 'c1');
  assert.deepEqual(a.json('state.custom'), []);
  assert.deepEqual(a.json('state.favs'), []);
  assert.equal(a.run('state.days["2026-12-01"].some((e) => e.ref === "c1")'), true);
});

test('Gespeicherte Kopie zeigt aktuelle Werte des Originals', async () => {
  const a = await loadApp({ state: source() });
  const live = a.callJson('liveFood', { id: 'c1', n: 'Altes Brot', k: 999, lastGrams: 60 });
  assert.equal(live.n, 'Eigenes Brot');
  assert.equal(live.k, 250);
  assert.equal(live.lastGrams, 60);
  assert.deepEqual(a.callJson('liveFood', { id: 'off:0000', n: 'Weg', k: 1 }), { id: 'off:0000', n: 'Weg', k: 1 }, 'fehlt das Original, bleibt die Kopie');
});
