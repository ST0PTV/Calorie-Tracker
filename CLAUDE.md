# Hinweise für Claude

- Öffentliches Repo: niemals persönliche Daten, Backups, Namen, Orte oder Gesundheitsangaben einchecken. Vor jedem Push `npm run privacy` (Begriffe in `.privacy-terms.local`, nie einchecken).
- Sprache: Oberfläche und Kommentare auf Deutsch, kurze Sätze.
- Kein Build-Schritt, keine Abhängigkeiten zur Laufzeit. Klassische Skripte in `index.html`, gemeinsamer globaler Bereich.
- Speicher nur unter `ct.v1` (localStorage). Einzige Anfrage nach außen: Open Food Facts.
- Neue Datei in `js/`, `css/` oder `data/` → in `ASSETS` von `sw.js` eintragen und `CACHE` erhöhen (`npm run check` prüft das).
- Neue Rechen- oder Datenfunktion → Test in `tests/*.test.mjs` (Helfer `tests/helpers/app.mjs` lädt die App ohne Browser).
- Bekannte Bugs stehen als `todo`-Tests in `tests/`. Nach dem Beheben `todo` entfernen.
- Vor dem Commit: `npm run vorab` (Tests, Check, Datenschutz) und nur bei „VORABCHECK BESTANDEN“ committen. Vor Release `npm run vorab -- --browser` und die Screenshots ansehen (hell, dunkel, 320 px).
