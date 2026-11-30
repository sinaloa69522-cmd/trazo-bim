// Interfaz en inglés para los proyectos de EE.UU.: la app está escrita en español y, con el país en EE.UU.,
// cada texto visible (botones, menús, paneles, avisos, títulos de ayuda) se cambia por su versión en inglés
// en el DOM. Igual que en las láminas editables, solo se cambia el valor de los nodos de texto, así React los
// sigue reconociendo; al volver a México se restituye el español. Las láminas no se tocan: ya salen en inglés.

import DICT from "./i18n-en.json";
import { FINISH_NAMES_EN } from "../core/finishes";
import { WALL_TYPES } from "../core/wallTypes";
import { MEP } from "../core/mep";
import { MEP_EN } from "./Sidebar";
import { SHEET_TITLES } from "./PermitSheets";

const exact = new Map<string, string>();
const pats: { re: RegExp; en: string; len: number }[] = [];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

function addPair(es: string, en: string) {
  if (!es || !en || es === en) return;
  if (/\{\d\}/.test(es)) {
    const src = esc(norm(es)).replace(/\\\{(\d)\\\}/g, (_, i) => `(?<p${i}>[\\s\\S]*?)`);
    try { pats.push({ re: new RegExp(`^${src}$`), en, len: es.replace(/\{\d\}/g, "").length }); } catch { /* patrón raro */ }
  } else exact.set(norm(es), en);
}
// catálogos que ya traen su nombre en inglés
for (const [es, en] of FINISH_NAMES_EN) addPair(es, en);
for (const t of WALL_TYPES) { addPair(t.name, t.en); addPair(t.material, t.enMat); }
for (const m of MEP) { const en = MEP_EN[m.kind]; if (en) { addPair(m.label, en); addPair(m.label.toLowerCase(), en.toLowerCase()); } }
for (const t of Object.values(SHEET_TITLES)) addPair(t.es, t.en);
for (const [es, en] of [["Canalización eléctrica", "Electrical conduit"], ["Agua fría", "Cold water"], ["Agua caliente", "Hot water"], ["Saneamiento", "Sanitary drain"]]) { addPair(es, en); addPair(es.toLowerCase(), en.toLowerCase()); }
for (const [es, en] of Object.entries(DICT as Record<string, string>)) addPair(es, en);
// los patrones más específicos (con más texto fijo) primero
pats.sort((a, b) => b.len - a.len);

const cache = new Map<string, string>();
/** Texto en inglés; sin traducción conocida, el mismo texto. */
export function toEn(s: string): string {
  const core = norm(s);
  if (!core || !/[a-záéíóúñ]/i.test(core)) return s;
  let out = cache.get(core);
  if (out === undefined) {
    out = find(core) ?? core;
    if (cache.size > 20000) cache.clear();
    cache.set(core, out);
  }
  if (out === core) return s;
  // conserva los espacios de los lados (texto pegado a otro nodo en JSX)
  const lead = /^\s*/.exec(s)![0], trail = /\s*$/.exec(s)![0];
  return lead + out + trail;
}

function find(core: string, depth = 0): string | undefined {
  const e = exact.get(core);
  if (e !== undefined) return e;
  // nombre de catálogo en minúsculas dentro de una frase ("deck de madera tratada")
  if (/^[a-záéíóúñ]/.test(core)) { const c = exact.get(core[0].toUpperCase() + core.slice(1)); if (c) return c[0].toLowerCase() + c.slice(1); }
  if (depth <= 1) for (const p of pats) {
    const m = p.re.exec(core);
    if (!m) continue;
    return p.en.replace(/\{(\d)\}/g, (_, i) => {
      const v = m.groups?.[`p${i}`] ?? "", [, a, mid, z] = /^([\s,;]*)([\s\S]*?)(\s*)$/.exec(v)!;
      return mid ? a + (find(mid, depth + 1) ?? mid) + z : v;
    });
  }
  // "Ancho (ft)", "Escala:", "Guardar…": la parte de texto, con su sufijo
  const suf = /^(.+?)(\s*\([^()]{1,14}\)|:|…|\.|,)$/.exec(core);
  if (suf) {
    const b = exact.get(suf[1]) ?? exact.get(`${suf[1]} (m)`)?.replace(/\s*\(m\)$/, "") ?? (depth < 2 ? find(suf[1], depth + 1) : undefined);
    if (b) return b + suf[2];
  }
  return undefined;
}

/** Fuera de la traducción: láminas y documentos (ya en inglés), lo que el usuario escribe. */
const SKIP = ".sheet, .docpage, .pdfset, [data-noi18n], textarea, script, style, [contenteditable]";
const ATTRS = ["title", "placeholder", "aria-label", "alt"];
const TXT = new WeakMap<Text, { es: string; en: string }>();
const ATT = new WeakMap<Element, Record<string, { es: string; en: string }>>();

function fixText(n: Text) {
  const v = n.nodeValue ?? "", m = TXT.get(n);
  if (m && v === m.en) return;
  if (n.parentElement?.closest(SKIP)) return;
  const en = toEn(v);
  if (en === v) { TXT.delete(n); return; }
  TXT.set(n, { es: v, en });
  n.nodeValue = en;
}
function fixAttr(el: Element, a: string) {
  const v = el.getAttribute(a);
  if (v === null) return;
  const rec = ATT.get(el) ?? {}, m = rec[a];
  if (m && v === m.en) return;
  if (el.closest(SKIP)) return;
  const en = toEn(v);
  if (en === v) return;
  rec[a] = { es: v, en }; ATT.set(el, rec);
  el.setAttribute(a, en);
}
function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return fixText(root as Text);
  if (!(root instanceof Element)) return;
  if (root.closest(SKIP)) return;
  for (const a of ATTRS) if (root.hasAttribute(a)) fixAttr(root, a);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n instanceof Element && n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) fixText(n as Text);
    else for (const a of ATTRS) if ((n as Element).hasAttribute(a)) fixAttr(n as Element, a);
  }
}
/** Devuelve el español a lo que se tradujo. */
function revert(root: Element) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) { const m = TXT.get(n as Text); if (m && n.nodeValue === m.en) n.nodeValue = m.es; TXT.delete(n as Text); }
    else { const rec = ATT.get(n as Element); if (rec) for (const [a, m] of Object.entries(rec)) if ((n as Element).getAttribute(a) === m.en) (n as Element).setAttribute(a, m.es); ATT.delete(n as Element); }
  }
}

let obs: MutationObserver | null = null;
const native = typeof window !== "undefined" ? { alert: window.alert, confirm: window.confirm, prompt: window.prompt } : ({} as Pick<Window, "alert" | "confirm" | "prompt">);

/** Activa o quita la interfaz en inglés. */
export function setUiEnglish(on: boolean, root: Element = document.body) {
  document.documentElement.lang = on ? "en" : "es";
  if (on && !obs) {
    walk(root);
    obs = new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === "characterData") fixText(m.target as Text);
        else if (m.type === "attributes") fixAttr(m.target as Element, m.attributeName!);
        else m.addedNodes.forEach(walk);
      }
    });
    obs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    window.alert = (msg?: unknown) => native.alert.call(window, toEn(String(msg ?? "")));
    window.confirm = (msg?: string) => native.confirm.call(window, toEn(String(msg ?? "")));
    window.prompt = (msg?: string, def?: string) => native.prompt.call(window, toEn(String(msg ?? "")), def);
  } else if (!on && obs) {
    obs.disconnect(); obs = null;
    revert(root);
    Object.assign(window, native);
  }
}
