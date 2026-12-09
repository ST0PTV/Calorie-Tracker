/* Backup-Format (2.5.0): Kopf nach den Platform & Data Conventions der Apps (Regel 8 und 11).
   Datei: { app: 'calorie-tracker', schemaVersion, appVersion, exportedAt, data: <ganzer Zustand> }.
   Bis 2.4.0 war die Datei der nackte Zustand ohne Kopf. Solche Dateien gelten als Schema 0 und bleiben lesbar.
   Eine andere App oder ein neueres Schema wird abgelehnt. Prüfen ändert nichts; erst nach „Ersetzen“ wird gespeichert.
   Grenzen nach dem Vorbild von Workout-Tracker/js/backup.js 3.14 (MIT, ST0PTV). */
'use strict';

const CT_BACKUP_APP = 'calorie-tracker';
const CT_SCHEMA = 1;
const CT_MAX_BYTES = 20 * 1024 * 1024;
// Höher als in den anderen Apps (5000): Produktdaten von Open Food Facts liegen mit im Zustand.
// Ein altes Backup soll nicht an einem langen Produkttext scheitern.
const CT_MAX_TEXT = 20000;
// Listen im Zustand: fehlen darf jede, eine falsche Form wird abgelehnt (sonst bricht die App nach dem Import).
const CT_LISTS = ['custom', 'recent', 'favs', 'pantry', 'meals', 'goalHistory'];
const CT_OBJECTS = ['days', 'offCache', 'weightLog', 'slices', 'waterFoods', 'cafFoods', 'settings', 'profile', 'water', 'wgoal', 'alcohol', 'caffeine'];
const CT_BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Ein Schritt pro Version: hebt Daten von n auf n+1, Eingabe bleibt unverändert.
// 0 → 1: nur der Kopf kam dazu, der Inhalt ist gleich. Feldweise Anpassungen macht normalizeState() in app.js.
const CT_MIGRATIONS = {
  0: (d) => d,
};

const ctIsObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function ctBuildBackup(state, appVersion, now) {
  return { app: CT_BACKUP_APP, schemaVersion: CT_SCHEMA, appVersion: appVersion || null, exportedAt: (now || new Date()).toISOString(), data: state };
}

// Zu langer Text oder gefährlicher Key irgendwo in den Daten (iterativ, keine Rekursionstiefe).
function ctScan(root) {
  const stack = [root];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === 'string') { if (v.length > CT_MAX_TEXT) return `Ein Text in der Datei ist länger als ${CT_MAX_TEXT} Zeichen.`; continue; }
    if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) {
        if (CT_BAD_KEYS.has(k)) return 'Die Datei enthält ungültige Felder.';
        if (k.length > CT_MAX_TEXT) return `Ein Text in der Datei ist länger als ${CT_MAX_TEXT} Zeichen.`;
        stack.push(v[k]);
      }
    }
  }
  return null;
}

function ctMigrate(data, from) {
  let out = data;
  for (let v = from; v < CT_SCHEMA; v++) {
    if (typeof CT_MIGRATIONS[v] !== 'function') return { ok: false, error: `Keine Umwandlung von Schema ${v} vorhanden.` };
    out = CT_MIGRATIONS[v](out);
  }
  return { ok: true, data: out };
}

/* Prüft den Text einer Backup-Datei, ändert nichts.
   → { ok: true, data, fromSchema, summary } oder { ok: false, error: 'Text für die Meldung' } */
function ctParseBackup(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'Die Datei ist leer.' };
  if (text.length > CT_MAX_BYTES) return { ok: false, error: 'Die Datei ist größer als 20 MB.' };
  let b;
  try { b = JSON.parse(text); } catch (e) { return { ok: false, error: 'Die Datei ist kein gültiges Backup (kein JSON).' }; }
  if (!ctIsObj(b)) return { ok: false, error: 'Die Datei ist kein gültiges Backup.' };
  let schema, data;
  if ('app' in b || 'schemaVersion' in b) {
    if (b.app !== CT_BACKUP_APP) return { ok: false, error: 'Das ist kein Backup des Calorie Trackers.' };
    schema = b.schemaVersion;
    if (!Number.isInteger(schema) || schema < 1) return { ok: false, error: 'Unbekanntes Format des Backups.' };
    if (schema > CT_SCHEMA) return { ok: false, error: 'Das Backup stammt aus einer neueren Version. Bitte die App aktualisieren.' };
    data = b.data;
  } else if (b.format === 'kalorien-tracker-lebensmittel') {
    return { ok: false, error: 'Das ist eine Lebensmittel-Datei. Bitte unter „Lebensmittel teilen“ importieren.' };
  } else {
    schema = 0; data = b; // Backup bis 2.4.0: Zustand ohne Kopf
  }
  if (!ctIsObj(data) || !ctIsObj(data.days)) return { ok: false, error: 'Das Backup enthält kein Tagebuch.' };
  const bad = ctScan(data);
  if (bad) return { ok: false, error: bad };
  for (const k of CT_LISTS) if (data[k] != null && !Array.isArray(data[k])) return { ok: false, error: `Der Bereich „${k}“ hat eine falsche Form.` };
  for (const k of CT_OBJECTS) if (data[k] != null && !ctIsObj(data[k])) return { ok: false, error: `Der Bereich „${k}“ hat eine falsche Form.` };
  for (const [d, list] of Object.entries(data.days)) if (list != null && !Array.isArray(list)) return { ok: false, error: `Der Tag „${d.slice(0, 20)}“ hat eine falsche Form.` };
  const m = ctMigrate(data, schema);
  if (!m.ok) return m;
  return { ok: true, data: m.data, fromSchema: schema, summary: ctSummary(b, m.data, schema) };
}

function ctSummary(b, data, schema) {
  const days = Object.values(data.days).filter((x) => Array.isArray(x) && x.length).length;
  return {
    exportedAt: schema > 0 && typeof b.exportedAt === 'string' ? b.exportedAt : null,
    days,
    weights: ctIsObj(data.weightLog) ? Object.keys(data.weightLog).length : 0,
    ownFoods: Array.isArray(data.custom) ? data.custom.length : 0,
  };
}

// Bestätigungstext vor dem Ersetzen
function ctSummaryText(s) {
  const parts = [`${s.days} ${s.days === 1 ? 'Tag' : 'Tage'} im Tagebuch`];
  if (s.weights) parts.push(`${s.weights} ${s.weights === 1 ? 'Gewichtseintrag' : 'Gewichtseinträge'}`);
  if (s.ownFoods) parts.push(`${s.ownFoods} eigene Lebensmittel`);
  let when = 'Backup ohne Datum (ältere Version)';
  if (s.exportedAt) { const d = new Date(s.exportedAt); if (!Number.isNaN(+d)) when = `Backup vom ${d.toLocaleDateString('de-DE')}`; }
  return `${when}: ${parts.join(', ')}.`;
}

// Inhalt eines Backups (alt oder neu) für „Lebensmittel teilen“: nur der Zustand, ohne Kopf.
function ctBackupState(obj) {
  return ctIsObj(obj) && obj.app === CT_BACKUP_APP && ctIsObj(obj.data) ? obj.data : obj;
}

if (typeof module !== 'undefined') module.exports = { CT_BACKUP_APP, CT_SCHEMA, CT_MAX_BYTES, CT_MAX_TEXT, ctBuildBackup, ctParseBackup, ctSummaryText, ctBackupState, ctMigrate };
