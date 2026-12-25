// Portions-Schnellwahl (LARN-Standardportionen), Stückgewichte und Scheibengewichte. Nutzt data/bls.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers/app.mjs';

const app = await loadApp({ bls: true });
const byName = (n) => { const f = app.json(`bls.find((x) => x.n === ${JSON.stringify(n)})`); assert.ok(f, `BLS enthält „${n}“`); return f; };
const opts = (n) => app.callJson('portionOptions', byName(n));
const grams = (n) => opts(n).map((o) => o.grams);

test('Standardportionen je BLS-Gruppe', () => {
  assert.deepEqual(grams('Hühnerei roh'), [50]);
  assert.deepEqual(grams('Hafer Flocken'), [30]);
  assert.deepEqual(grams('Teigwaren eifrei, roh'), [80]);
  assert.deepEqual(grams('Lachs roh'), [150]);
  assert.deepEqual(grams('Olivenöl'), [9]);
  assert.deepEqual(grams('Linse reif, gekocht'), [150], 'Hülsenfrüchte gegart: Portion direkt, ohne Umrechnung');
});

test('Gegarte Lebensmittel: Rohportion über das Energieverhältnis umgerechnet', () => {
  const o = opts('Reis unpoliert, gekocht');
  assert.equal(o.length, 1);
  assert.match(o[0].label, /\(gegart\)/);
  assert.match(o[0].hint, /80 g roh umgerechnet/);
  // Erwartung unabhängig nachgerechnet: 80 g roh × kcal(roh) / kcal(gekocht), auf 5 g gerundet
  const raw = app.json('bls.find((x) => x.id[4] === "C" && (x.n === "Reis unpoliert, roh" || x.n === "Reis unpoliert roh" || x.n === "Reis unpoliert"))');
  const cooked = byName('Reis unpoliert, gekocht');
  assert.ok(raw, 'Roh-Gegenstück vorhanden');
  assert.equal(o[0].grams, Math.round((80 * raw.k / cooked.k) / 5) * 5);
  assert.ok(o[0].grams > 150 && o[0].grams < 300, 'plausibel: gekochter Reis wiegt etwa das 2–3-Fache');
});

test('Stückgewicht zusätzlich zur Portion', () => {
  const o = opts('Tomate roh');
  assert.deepEqual(o.map((x) => [x.grams, x.label]), [[200, '1 Portion'], [80, '1 Tomate']]);
});

test('Scheibengewicht: Wurst und Käse bekommen „1 Scheibe“ an erster Stelle', () => {
  const s = opts('Salami (Schwein)');
  assert.deepEqual(s[0], { grams: 9, label: '1 Scheibe', hint: 'Richtwert Salami/Rohwurst (LARN-Haushaltsmaß)', larn: true, slice: true });
  assert.equal(opts('Gouda 48 % Fett i. Tr.')[0].grams, 25);
});

test('Scheibengewicht: eigene Angabe > Open Food Facts > Richtwert', async () => {
  const a = await loadApp({ bls: true });
  const salami = a.json('bls.find((x) => x.n === "Salami (Schwein)")');
  assert.deepEqual(a.callJson('sliceInfo', salami), { g: 9, src: 'larn', kind: 'Salami/Rohwurst' });
  assert.deepEqual(a.callJson('sliceInfo', Object.assign({}, salami, { sliceG: 6 })), { g: 6, src: 'off' });
  a.run(`state.slices[${JSON.stringify(salami.id)}] = 7.5`);
  assert.deepEqual(a.callJson('sliceInfo', Object.assign({}, salami, { sliceG: 6 })), { g: 7.5, src: 'own' });
});

test('Scheibenregel greift nicht bei Aufstrich, Pulver, Gerichten oder falscher BLS-Gruppe', () => {
  assert.equal(app.call('sliceRule', { n: 'Salami-Pizza' }), null);
  assert.equal(app.call('sliceRule', { n: 'Gouda gerieben' }), null);
  assert.equal(app.call('sliceRule', { id: 'bls:G100000', n: 'Schinken-Gemüse' }), null, 'nur Gruppen W, U, M');
  assert.equal(app.call('sliceRule', { id: 'off:1', n: 'Kochschinken' })[1], 15, 'Barcode-Produkte nach Name');
  assert.equal(app.call('sliceRule', { id: 'off:2', n: 'Schinkenwurst' })[1], 25, 'Schinkenwurst ist Brühwurst');
});

test('Open-Food-Facts-Portion „Scheibe“ lesen', () => {
  assert.equal(app.call('offSliceG', '1 Scheibe (20 g)'), 20);
  assert.equal(app.call('offSliceG', '3 slices (45 g)'), 15);
  assert.equal(app.call('offSliceG', '2 Scheiben (25,5 g)'), 12.8);
  assert.equal(app.call('offSliceG', '100 g'), null, 'keine Scheibe');
  assert.equal(app.call('offSliceG', '1 Scheibe'), null, 'ohne Gramm');
  assert.equal(app.call('offSliceG', '1 Scheibe (250 g)'), null, 'unplausibel groß');
});

test('Packungsportion von Open Food Facts', () => {
  const o = app.callJson('portionOptions', { src: 'off', id: 'off:4000000000000', n: 'Müsliriegel', k: 400, serving: 25 });
  assert.deepEqual(o, [{ grams: 25, label: 'Packungsportion', hint: 'laut Open Food Facts' }]);
});

test('Keine Portion für Würzzutaten', () => {
  for (const n of ['Speisezwiebel roh', 'Knoblauch roh']) assert.equal(app.callJson('larnPortion', byName(n)), null, n);
});

// Regression (behoben in 2.4.1): Die Ausschluss-Muster in larnPortion() müssen auch Komposita treffen
// („Apfelsaft“, „Vollkornmehl“, „Kartoffelstärke“), deren Grundwort klein geschrieben ist.
test('Fruchtsäfte bekommen keine Portion „1 Stück Obst“', () => {
  assert.equal(app.callJson('larnPortion', byName('Apfelsaft')), null);
  assert.equal(app.callJson('larnPortion', byName('Orangensaft')), null);
});

test('Mehl und Stärke bekommen keine Getreide- oder Kartoffelportion', () => {
  assert.equal(app.callJson('larnPortion', byName('Weizen Vollkornmehl')), null);
  assert.equal(app.callJson('larnPortion', byName('Kartoffelstärke (Kartoffelmehl)')), null);
});

// Regression 2.6.2: Muster trafen zu viel („Nektar“ in „Nektarine“, „Butter“ in „Buttermilch“) oder zu wenig („Schlagsahne“, „Kabeljaurogen“)
test('Nektarine, Buttermilch und Sahnejoghurt bekommen ihre Portion', () => {
  const g = (n) => (app.callJson('larnPortion', byName(n)) || {}).grams;
  assert.equal(g('Nektarine roh'), 150);
  assert.equal(g('Buttermilch'), 125);
  assert.equal(g('Sahnejoghurt mind. 10 % Fett'), 125);
  assert.equal(g('Joghurt mind. 3,5 % Fett, mit Magermilchpulverzusatz'), 125);
});

test('Sahne, Milchpulver, Rogen, Chips und Aufstriche bekommen keine fremde Portion', () => {
  for (const n of ['Schlagsahne mind. 30 % Fett', 'Kaffeesahne mind. 10 % Fett', 'Sauerrahm/Schmand, mind. 20 % Fett', 'Vollmilchpulver', 'Magermilchpulver',
    'Kabeljaurogen roh', 'Dorschleber roh', 'Sardellenpaste', 'Popcorn ungesüßt', 'Tortillachips (Nachos)', 'Bananenchips frittiert, gesüßt',
    'Vegetarische Pastete, Brotaufstrich hefebasiert']) assert.equal(app.callJson('larnPortion', byName(n)), null, n);
});
