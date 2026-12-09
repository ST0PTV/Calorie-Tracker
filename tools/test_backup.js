// Tests für js/backup.js – Aufruf: node tools/test_backup.js (nur erfundene Testdaten)
'use strict';
const B = require('../js/backup.js');
let fail = 0;
const ok = (name, cond, info = '') => { if (!cond) fail++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : ' ' + info}`); };
const parse = (o) => B.ctParseBackup(typeof o === 'string' ? o : JSON.stringify(o));

const STATE = {
  days: { '2026-11-01': [{ id: 'e1', ref: 'bls:X', n: 'Testbrot', grams: 50, meal: 'lunch', k: 240 }], '2026-11-02': [] },
  custom: [{ id: 'c1', n: 'Eigenes Müsli', k: 380, src: 'custom' }],
  weightLog: { '2026-11-01': 70 }, recent: [], favs: [], offCache: {}, lastBackup: null, theme: 'dark',
};

// 1) Neues Format: Kopf nach Konvention
const b = B.ctBuildBackup(STATE, '2.5.0', new Date('2026-12-01T08:00:00Z'));
ok('Kopf: app', b.app === 'calorie-tracker');
ok('Kopf: schemaVersion', b.schemaVersion === B.CT_SCHEMA && B.CT_SCHEMA === 1);
ok('Kopf: exportedAt ISO UTC', b.exportedAt === '2026-12-01T08:00:00.000Z');
ok('Kopf: data = Zustand', b.data === STATE);

// 2) Rundweg neu
let r = parse(b);
ok('neues Backup wird gelesen', r.ok, r.error);
ok('Inhalt bleibt gleich', r.ok && JSON.stringify(r.data) === JSON.stringify(STATE));
ok('Übersicht', r.ok && r.summary.days === 1 && r.summary.weights === 1 && r.summary.ownFoods === 1 && r.summary.exportedAt === b.exportedAt);
ok('Bestätigungstext', r.ok && /Backup vom .*1 Tag im Tagebuch, 1 Gewichtseintrag, 1 eigene Lebensmittel\./.test(B.ctSummaryText(r.summary)), r.ok && B.ctSummaryText(r.summary));

// 3) Altes Backup (bis 2.4.0, nackter Zustand) bleibt lesbar
r = parse(STATE);
ok('altes Backup wird gelesen', r.ok, r.error);
ok('altes Backup: Schema 0, Inhalt gleich', r.ok && r.fromSchema === 0 && JSON.stringify(r.data) === JSON.stringify(STATE));
ok('altes Backup: ohne Datum', r.ok && r.summary.exportedAt === null && /ohne Datum/.test(B.ctSummaryText(r.summary)));
ok('altes Backup mit leeren Tagen (null)', parse({ days: { '2026-01-01': null } }).ok);

// 4) Ablehnen
const err = (o) => (parse(o).error || '');
ok('leer', /leer/.test(err('')));
ok('kein JSON', /kein JSON/.test(err('{kaputt')));
ok('Liste statt Objekt', /kein gültiges/.test(err([])));
ok('andere App', /kein Backup des Calorie/.test(err({ app: 'workout-tracker', schemaVersion: 1, data: { days: {} } })));
ok('The Tracker', /kein Backup des Calorie/.test(err({ app: 'the-tracker', schemaVersion: 1, format: 1, data: { days: {} } })));
ok('neueres Schema', /neueren Version/.test(err({ ...b, schemaVersion: 2 })));
ok('Schema fehlt', /Unbekanntes Format/.test(err({ ...b, schemaVersion: undefined })));
ok('Schema 0 mit Kopf', /Unbekanntes Format/.test(err({ ...b, schemaVersion: 0 })));
ok('Lebensmittel-Datei', /Lebensmittel-Datei/.test(err({ format: 'kalorien-tracker-lebensmittel', v: 2, custom: [] })));
ok('ohne Tagebuch', /kein Tagebuch/.test(err({ custom: [] })));
ok('Tagebuch als Liste', /kein Tagebuch/.test(err({ days: [] })));
ok('Tag ohne Liste', /falsche Form/.test(err({ days: { '2026-01-01': 'x' } })));
ok('custom als Objekt', /„custom“/.test(err({ days: {}, custom: {} })));
ok('weightLog als Liste', /„weightLog“/.test(err({ ...b, data: { days: {}, weightLog: [] } })));
ok('zu langer Text', /länger als/.test(err({ days: {}, custom: [{ id: 'a', n: 'x'.repeat(B.CT_MAX_TEXT + 1) }] })));
ok('Text an der Grenze erlaubt', parse({ days: {}, custom: [{ id: 'a', n: 'x'.repeat(B.CT_MAX_TEXT) }] }).ok);
ok('__proto__ abgelehnt', /ungültige Felder/.test(err('{"days":{},"__proto__":{"polluted":1}}')));
ok('__proto__ tief abgelehnt', /ungültige Felder/.test(err('{"days":{"2026-01-01":[{"__proto__":{"x":1}}]}}')));
ok('nichts verschmutzt', ({}).polluted === undefined);
ok('zu groß', /20 MB/.test(err('x'.repeat(B.CT_MAX_BYTES + 1))));

// 5) Migration: fehlender Schritt wird gemeldet
ok('Migration 0→1', B.ctMigrate({ days: {} }, 0).ok);

// 6) Lebensmittel teilen liest beide Formen
ok('ctBackupState neu', B.ctBackupState(b) === STATE);
ok('ctBackupState alt', B.ctBackupState(STATE) === STATE);

console.log(fail ? `\n${fail} Fehler` : '\nAlle Tests bestanden.');
process.exit(fail ? 1 : 0);
