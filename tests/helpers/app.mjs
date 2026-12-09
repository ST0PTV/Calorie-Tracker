// Lädt die App-Skripte (klassische Skripte, gemeinsamer globaler Bereich) in einen Node-vm-Kontext.
// Kein Browser nötig: document ist ein kleiner Ersatz, der alles schluckt. So lassen sich die Rechen- und
// Datenfunktionen aus js/app.js und den Tracker-Modulen ohne Umbau des App-Codes testen.
// Nur erfundene Testdaten verwenden.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Feste Zeitzone wie auf dem iPhone, damit Datumsgrenzen und Sommerzeit in jedem Lauf gleich sind.
process.env.TZ = 'Europe/Berlin';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// Reihenfolge wie in index.html (eine Quelle der Wahrheit).
export const SCRIPTS = [...readFileSync(join(ROOT, 'index.html'), 'utf8').matchAll(/<script src="(js\/[^"]+)"/g)].map((m) => m[1]);
const SOURCES = new Map(SCRIPTS.map((s) => [s, new vm.Script(readFileSync(join(ROOT, s), 'utf8'), { filename: s })]));

// Element-Ersatz: Lesen liefert wieder einen Ersatz, Schreiben wird gemerkt, Aufrufen tut nichts.
function stub() {
  const box = {};
  const target = function () {};
  return new Proxy(target, {
    get(_, k) {
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'then') return undefined;
      if (k === Symbol.iterator) return function* () {};
      if (k === 'length') return 0;
      if (!(k in box)) box[k] = stub();
      return box[k];
    },
    set(_, k, v) { box[k] = v; return true; },
    has() { return true; },
    apply() { return stub(); },
    construct() { return stub(); },
  });
}

class MemoryStorage {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { if (this.full) throw new Error('QuotaExceededError'); this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

/**
 * Startet die App in einem frischen Kontext.
 * @param {object} o
 * @param {object} [o.state]   gespeicherter Zustand unter ct.v1 (wird wie beim echten Start über load() gelesen)
 * @param {string} [o.now]     feste lokale Uhrzeit, Standard 2026-12-09T10:00:00
 * @param {boolean} [o.bls]    data/bls.json laden (für Suche, Portionen, freien Zucker)
 * @param {boolean} [o.confirm] Antwort auf confirm()-Dialoge
 */
export async function loadApp({ state, now = '2026-12-09T10:00:00', bls = false, confirm = true, storage } = {}) {
  const NOW = new Date(now).getTime();
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(NOW); }
    static now() { return NOW; }
  }
  const ls = new MemoryStorage(storage || (state ? { 'ct.v1': JSON.stringify(state) } : {}));
  const toasts = [];
  const els = new Map();
  const el = (key) => { if (!els.has(key)) els.set(key, stub()); return els.get(key); };
  const document = {
    querySelector: (s) => el(s), querySelectorAll: () => [], getElementById: (id) => (id === 'infoSheet' ? null : el('#' + id)),
    createElement: () => stub(), addEventListener() {}, removeEventListener() {},
    body: stub(), documentElement: stub(), hidden: false, visibilityState: 'visible',
  };
  const dialogs = [];
  const ctx = {
    console, Date: FakeDate, Intl, URL, Math, JSON, Promise, Map, Set,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    localStorage: ls, document, navigator: {},
    confirm: (msg) => { dialogs.push(msg); return confirm; }, alert: (msg) => { dialogs.push(msg); },
    scrollTo() {}, scrollY: 0, innerWidth: 390, innerHeight: 844,
    getComputedStyle: () => stub(), matchMedia: undefined,
    Blob: class {}, File: class {}, FileReader: class {},
    fetch: (url) => {
      if (bls && /data\/bls(_micro)?\.json$/.test(url)) {
        const txt = readFileSync(join(ROOT, url), 'utf8');
        return Promise.resolve({ ok: true, json: async () => JSON.parse(txt) });
      }
      return new Promise(() => {}); // Netz gibt es in den Tests nicht
    },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const s of SCRIPTS) SOURCES.get(s).runInContext(ctx);

  const run = (code) => vm.runInContext(code, ctx);
  // toast() schreibt in #toast; Text vor jedem Lesen abholen
  const lastToast = () => { const t = el('#toast').textContent; return typeof t === 'string' ? t : null; };
  if (bls) { for (let i = 0; i < 50 && !run('blsReady'); i++) await new Promise((r) => setImmediate(r)); }

  return {
    ctx, run, ls, dialogs, toasts, lastToast,
    /** Wert aus dem Kontext als normales Objekt (ohne fremde Prototypen, damit deepEqual greift). */
    json: (code) => { const v = run(`JSON.stringify(${code})`); return v === undefined ? undefined : JSON.parse(v); },
    /** Funktion im Kontext mit Argumenten aus dem Test aufrufen. */
    call: (fn, ...args) => { ctx.__args = JSON.parse(JSON.stringify(args)); return run(`${fn}(...__args)`); },
    callJson: (fn, ...args) => { ctx.__args = JSON.parse(JSON.stringify(args)); const v = run(`JSON.stringify(${fn}(...__args))`); return v === undefined ? undefined : JSON.parse(v); },
    setState: (s) => { ctx.__s = JSON.parse(JSON.stringify(s)); run('state = normalizeState(__s)'); },
    stored: () => JSON.parse(ls.getItem('ct.v1')),
  };
}
