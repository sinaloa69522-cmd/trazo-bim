// Edición a mano de las láminas: cualquier texto de la hoja (cajetín, títulos, tablas, notas) se puede
// reemplazar haciendo clic en él, y se pueden poner textos libres y moverlos. Los textos que pinta React
// no se tocan como nodos: solo se cambia su valor, para que React siga reconociéndolos.

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { textKey, type SheetNote } from "../core/sheetEdits";
import type { Editor } from "../editor/Editor";

const PX_MM = 96 / 25.4;

/** Textos de la hoja, fuera del dibujo y de los textos libres. Cada nodo de texto es una pieza editable. */
function texts(root: HTMLElement): Text[] {
  const out: Text[] = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest("canvas, svg, style, .sheetnote, .shedit")) continue;
    out.push(n as Text);
  }
  return out;
}

/** Original y reemplazo de cada nodo de texto; React no ve estos datos. */
const META = new WeakMap<Text, { orig: string; over?: string; key?: string }>();

/**
 * Aplica los textos cambiados de la lámina después de cada render, cambiando solo el valor de los nodos
 * de texto. Si React puso un valor distinto del original y del reemplazo, ese es el nuevo original.
 */
export function useSheetText(root: RefObject<HTMLElement | null>, map: Record<string, string> | undefined, editing: boolean) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    el.classList.toggle("editing", editing);
    const seen = new Map<string, number>();
    for (const t of texts(el)) {
      const now = t.nodeValue ?? "", m = META.get(t);
      const orig = m && (now === m.orig || now === m.over) ? m.orig : now;
      if (!orig.trim()) { META.set(t, { orig }); continue; }
      const n = seen.get(orig) ?? 0;
      seen.set(orig, n + 1);
      const key = textKey(orig, n), over = map?.[key];
      META.set(t, { orig, over, key });
      const want = over ?? orig;
      if (t.nodeValue !== want) t.nodeValue = want;
      t.parentElement?.classList.toggle("sh-own", over !== undefined);
    }
  });
}

/** Nodo de texto bajo el puntero, o el primero del elemento. */
function textAt(e: MouseEvent): Text | null {
  const d = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null; caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node } | null };
  const node = d.caretRangeFromPoint?.(e.clientX, e.clientY)?.startContainer ?? d.caretPositionFromPoint?.(e.clientX, e.clientY)?.offsetNode;
  if (node?.nodeType === Node.TEXT_NODE && META.get(node as Text)?.key) return node as Text;
  const el = e.target as HTMLElement;
  return [...el.childNodes].find((c): c is Text => c.nodeType === Node.TEXT_NODE && !!META.get(c as Text)?.key) ?? null;
}

type Editing = { kind: "text"; key: string; orig: string } | { kind: "note"; id: string };
type Box = { x: number; y: number; w: number; h: number; font: string; size: string; align: string };

/** Capa de edición de una lámina: textos libres, el cuadro para escribir y los clics sobre los textos. */
export function SheetEditLayer({ ed, sheet, root, editing, zoom }: { ed: Editor; sheet: string; root: RefObject<HTMLElement | null>; editing: boolean; zoom: number }) {
  const notes = ed.project.info.sheetEdits?.notes?.[sheet] ?? [];
  const [cur, setCur] = useState<(Editing & { box: Box; value: string }) | null>(null);
  const drag = useRef<{ id: string; x0: number; y0: number; nx: number; ny: number; moved: boolean } | null>(null);
  // posición mientras se arrastra; se guarda en el proyecto al soltar
  const [pos, setPos] = useState<{ id: string; x: number; y: number } | null>(null);

  // clic en un texto de la hoja: el cuadro de edición se pone encima, con su letra
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !editing) return;
    const click = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest(".sheetnote, .shedit")) return;
      const t = textAt(e), m = t && META.get(t);
      if (!t || !m?.key || !el.contains(t)) return;
      e.preventDefault(); e.stopPropagation();
      const r = document.createRange();
      r.selectNodeContents(t);
      setCur({ kind: "text", key: m.key, orig: m.orig, value: t.nodeValue ?? "", box: boxOf(el, t.parentElement!, zoom, r.getBoundingClientRect()) });
    };
    el.addEventListener("click", click, true);
    return () => el.removeEventListener("click", click, true);
  }, [editing, zoom, root]);
  useLayoutEffect(() => { if (!editing) setCur(null); }, [editing]);

  const commit = (value: string) => {
    if (!cur) return;
    setCur(null);
    if (cur.kind === "text") ed.setSheetText(sheet, cur.key, value === cur.orig ? null : value);
    else if (value.trim()) ed.setSheetNote(sheet, cur.id, { text: value });
    else ed.setSheetNote(sheet, cur.id, null);
  };

  const down = (n: SheetNote, e: React.PointerEvent) => {
    if (!editing) return;
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: n.id, x0: e.clientX, y0: e.clientY, nx: n.x, ny: n.y, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x0) / zoom / PX_MM, dy = (e.clientY - d.y0) / zoom / PX_MM;
    if (Math.hypot(dx, dy) > 0.5) d.moved = true;
    if (d.moved) setPos({ id: d.id, x: d.nx + dx, y: d.ny + dy });
  };
  const up = (n: SheetNote, e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    setPos(null);
    if (d.moved && pos) ed.setSheetNote(sheet, n.id, { x: Math.round(pos.x * 10) / 10, y: Math.round(pos.y * 10) / 10 });
    else setCur({ kind: "note", id: n.id, value: n.text, box: boxOf(root.current!, e.currentTarget as HTMLElement, zoom) });
  };

  return <>
    {notes.map((n) => pos?.id === n.id ? { ...n, x: pos.x, y: pos.y } : n).map((n) => (
      <div key={n.id} className={`sheetnote${editing ? " sh-edit" : ""}`} style={{ left: `${n.x}mm`, top: `${n.y}mm`, fontSize: `${n.size}pt`, fontWeight: n.bold ? 600 : 400 }}
        onPointerDown={(e) => down(n, e)} onPointerMove={move} onPointerUp={(e) => up(n, e)}
        title={editing ? "Arrastra para moverlo; clic para cambiar el texto" : undefined}>{n.text}</div>
    ))}
    {cur && <textarea className="shedit" autoFocus defaultValue={cur.value}
      style={{ left: cur.box.x, top: cur.box.y, minWidth: Math.max(60, cur.box.w + 12), minHeight: cur.box.h + 4, font: cur.box.font, fontSize: cur.box.size, textAlign: cur.box.align as "left" }}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); setCur(null); }
        else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commit(e.currentTarget.value); }
        e.stopPropagation();
      }}
      onBlur={(e) => commit(e.currentTarget.value)} />}
  </>;
}

/** Posición y letra de un elemento de la hoja, en px sin el zoom. */
function boxOf(root: HTMLElement, el: HTMLElement, zoom: number, rect?: DOMRect): Box {
  const a = root.getBoundingClientRect(), b = rect && rect.width ? rect : el.getBoundingClientRect(), cs = getComputedStyle(el);
  return { x: (b.left - a.left) / zoom - 3, y: (b.top - a.top) / zoom - 2, w: b.width / zoom, h: b.height / zoom, font: cs.font, size: cs.fontSize, align: cs.textAlign };
}
