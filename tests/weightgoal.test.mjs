// Gewichtsziel: Grundumsatz, Tempo-Vorschläge, Grenzen (zu schnell, Kalorien-Untergrenze) und automatische Anpassung.
// Heute ist im Test 2026-12-09. Nur erfundene Testdaten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers/app.mjs';

const TODAY = '2026-12-09';
const app = await loadApp({ state: { days: {}, profile: { weight: 80, sex: 'm', height: 180, birthYear: 1990 } } });
const plan = (w, o) => app.callJson('wgPlan', w, Object.assign({ src: 'watch', maint: 2500 }, o), TODAY);

test('Grundumsatz nach DGE-Formel (Müller et al. 2004)', () => {
  const f = (0.047 * 80 - 0.01452 * 36 + 3.21) * 239;
  assert.equal(app.call('wgBmrEst', 80, 'f', 36), Math.round(f));
  assert.equal(app.call('wgBmrEst', 80, 'm', 36), Math.round(f + 1.009 * 239));
  assert.equal(app.call('wgBmrEst', 80, null, 36), Math.round(f + 1.009 * 239 / 2), 'ohne Geschlecht: Mittel');
  assert.equal(app.call('wgBmrEst', 80, 'm', null), null, 'ohne Alter keine Schätzung');
});

test('Erhaltungsbedarf aus Uhr, Grundumsatz × PAL oder Schätzung', () => {
  assert.equal(app.call('wgMaint', { src: 'watch', maint: 2600 }, 80), 2600);
  assert.equal(app.call('wgMaint', { src: 'bmr', bmr: 1700, pal: 1.6, sport: true }, 80), Math.round(1700 * 1.9));
  assert.equal(app.call('wgMaint', { src: 'bmr', bmr: null }, 80), null);
  assert.equal(app.call('wgMaint', { src: 'est', pal: 1.4 }, 80), Math.round(app.call('wgBmrEst', 80) * 1.4));
});

test('Plan im erlaubten Tempo: Defizit = kg × 7.700 / Tage', () => {
  const p = plan(80, { target: 75, date: '2027-02-17' }); // 70 Tage
  assert.equal(p.days, 70);
  assert.equal(p.dir, 'lose');
  assert.equal(p.goal, 1950); // 2500 − 5 · 7700 / 70 = 1950
  assert.equal(p.tooFast, false);
  assert.equal(p.floorHit, false);
  assert.deepEqual(p.warn, []);
});

test('Zu schnell abnehmen: auf 1 % pro Woche begrenzt, frühestes Datum genannt', () => {
  const p = plan(80, { target: 70, date: '2027-01-13' }); // 35 Tage, 2,5 %/Woche
  assert.equal(p.tooFast, true);
  assert.equal(p.earliest, app.call('addDays', TODAY, Math.ceil(10 / 0.8 * 7)));
  assert.equal(p.goal, 2500 - Math.round(0.8 * 7700 / 7 / 10) * 10);
  assert.match(p.warn[0], /Zu schnell/);
});

test('Zu schnell zunehmen: höchstens 0,5 % pro Woche', () => {
  const p = plan(70, { target: 75, date: '2027-01-06', maint: 2400 });
  assert.equal(p.dir, 'gain');
  assert.equal(p.tooFast, true);
  assert.equal(p.goal, Math.round((2400 + 0.35 * 7700 / 7) / 10) * 10);
});

test('Kalorien-Untergrenze: Frauen 1.200, Männer 1.500 – nie darunter', async () => {
  const a = await loadApp({ state: { days: {}, profile: { weight: 64, sex: 'f' } } });
  const p = a.callJson('wgPlan', 64, { src: 'watch', maint: 1800, target: 60, date: '2027-01-06' }, TODAY);
  assert.equal(p.floorHit, true);
  assert.equal(p.goal, 1200);
  assert.equal(p.reach, a.call('addDays', TODAY, Math.ceil(4 * 7700 / 600)));
  a.run('state.profile.sex = "m"');
  assert.equal(a.callJson('wgPlan', 64, { src: 'watch', maint: 1800, target: 60, date: '2027-01-06' }, TODAY).goal, 1500);
  a.run('state.profile.sex = null');
  assert.equal(a.call('wgFloor'), 1200, 'ohne Angabe die niedrigere Grenze');
});

test('Ziel erreicht, Datum vorbei, fehlende Angaben', () => {
  assert.equal(plan(75.2, { target: 75, date: '2027-02-17' }).keep, true);
  assert.equal(plan(75.2, { target: 75, date: '2027-02-17' }).goal, 2500);
  assert.deepEqual(plan(80, { target: 75, date: TODAY }), { past: true });
  assert.equal(plan(80, { target: 75, date: null }), null);
  assert.equal(plan(80, { target: 75, date: '2027-02-17', maint: null }), null);
});

test('Tempo-Vorschläge: gemächlich/empfohlen/zügig, Warnung unter der Untergrenze', () => {
  const o = app.callJson('wgOptions', 80, { src: 'watch', maint: 2500, target: 75 }, TODAY);
  assert.deepEqual(o.list.map((x) => x.k), ['slow', 'rec', 'fast']);
  const rec = o.list[1];
  assert.equal(rec.days, Math.ceil(5 / 0.6 * 7));
  assert.equal(rec.goal, 1840); // 2500 − 0,6 · 7700 / 7 = 1840
  assert.equal(o.list.every((x, i, l) => i === 0 || x.days < l[i - 1].days), true, 'zügiger = kürzer');
  const low = app.callJson('wgOptions', 80, { src: 'watch', maint: 1900, target: 60 }, TODAY);
  assert.equal(low.list.find((x) => x.k === 'fast').low, true);
});

test('Neues Gewicht mit „automatisch anpassen“: Kalorienziel ab heute neu, Makros mitgerechnet', async () => {
  const a = await loadApp({ state: {
    days: {}, profile: { weight: 80, sex: 'm' },
    goalHistory: [{ from: '2026-11-01', goal: 2300, preset: 'dge', pf: 0.8, ff: 1, weight: 80, protein: 64, fat: 80, carbs: 231 }],
    wgoal: { on: true, auto: true, src: 'watch', maint: 2500, target: 75, date: '2027-02-17' },
  } });
  const msg = a.call('applyProfileWeight', 79);
  assert.match(msg, /Kalorienziel ab heute 2\.060 kcal/); // 2500 − 4 · 7700 / 70 = 2060
  const h = a.json('state.goalHistory');
  assert.equal(h.length, 2);
  assert.equal(h[0].goal, 2300, 'frühere Ziele bleiben');
  assert.equal(h[1].from, TODAY);
  assert.equal(h[1].goal, 2060);
  assert.equal(h[1].protein, Math.round(0.8 * 79));
  assert.equal(a.json('state.weightLog')[TODAY], 79);
});

test('Ohne „automatisch anpassen“ bleibt das Kalorienziel', async () => {
  const a = await loadApp({ state: { days: {}, profile: { weight: 80 }, goalHistory: [{ from: '2026-11-01', goal: 2300 }], wgoal: { on: true, auto: false, maint: 2500, target: 75, date: '2027-02-17' } } });
  assert.equal(a.call('wgOnWeight', 79), null);
  assert.equal(a.run('goalsFor("2026-12-09").goal'), 2300);
});
