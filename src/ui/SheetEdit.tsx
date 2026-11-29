// Edición a mano de las láminas: cualquier texto de la hoja (cajetín, títulos, tablas, notas) se puede
// reemplazar haciendo clic en él, se pueden poner textos libres y moverlos, y dibujar líneas (rectas,
// polilíneas, curvas, arcos, rectángulos y círculos) continuas, discontinuas o punteadas. Los textos que pinta React
// no se tocan como nodos: solo se cambia su valor, para que React siga reconociéndolos.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { dashOf, linePath, textKey, type LineKind, type LineStyle, type SheetLine, type SheetNote } from "../core/sheetEdits";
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

/** Herramienta de dibujo de la lámina: "sel" selecciona y mueve; las demás dibujan ese tipo de línea. */
export type DrawTool = "sel" | LineKind;
export interface DrawState { tool: DrawTool; style: LineStyle; w: number; color: string; arrow: boolean }
export const DRAW0: DrawState = { tool: "sel", style: "solid", w: 0.25, color: "#111111", arrow: false };
type Pt = [number, number];
/** Puntos que pide cada herramienta antes de terminar sola; 0 = hasta doble clic o Enter. */
const NEED: Record<LineKind, number> = { line: 2, rect: 2, circle: 2, arc: 3, poly: 0, curve: 0 };

type Editing = { kind: "text"; key: string; orig: string } | { kind: "note"; id: string };
type Box = { x: number; y: number; w: number; h: number; font: string; size: string; align: string };

/** Capa de edición de una lámina: textos libres, el cuadro para escribir y los clics sobre los textos. */
export function SheetEditLayer({ ed, sheet, root, editing, zoom, size, draw = DRAW0, sel = null, setSel }: {
  ed: Editor; sheet: string; root: RefObject<HTMLElement | null>; editing: boolean; zoom: number; size: { w: number; h: number };
  draw?: DrawState; sel?: string | null; setSel?: (id: string | null) => void;
}) {
  const notes = ed.project.info.sheetEdits?.notes?.[sheet] ?? [];
  const lines = ed.project.info.sheetEdits?.lines?.[sheet] ?? [];
  const tool = editing ? draw.tool : "sel";
  // puntos de la línea que se está dibujando, y dónde está el puntero
  const [pts, setPts] = useState<Pt[]>([]);
  const [hover, setHover] = useState<Pt | null>(null);
  // línea que se mueve (entera o un punto); se guarda al soltar
  const ldrag = useRef<{ id: string; i: number; p0: Pt; pts: Pt[]; moved: boolean } | null>(null);
  const lastDown = useRef<{ t: number; p: Pt } | null>(null);
  const [lprev, setLprev] = useState<{ id: string; pts: Pt[] } | null>(null);
  const [cur, setCur] = useState<(Editing & { box: Box; value: string }) | null>(null);
  const drag = useRef<{ id: string; x0: number; y0: number; nx: number; ny: number; moved: boolean } | null>(null);
  // posición mientras se arrastra; se guarda en el proyecto al soltar
  const [pos, setPos] = useState<{ id: string; x: number; y: number } | null>(null);

  // clic en un texto de la hoja: el cuadro de edición se pone encima, con su letra
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !editing) return;
    const click = (e: MouseEvent) => {
      if ((e.target as Element).closest(".sheetnote, .shedit, .shlines")) return;
      setSel?.(null);
      const t = textAt(e), m = t && META.get(t);
      if (!t || !m?.key || !el.contains(t)) return;
      e.preventDefault(); e.stopPropagation();
      const r = document.createRange();
      r.selectNodeContents(t);
      setCur({ kind: "text", key: m.key, orig: m.orig, value: t.nodeValue ?? "", box: boxOf(el, t.parentElement!, zoom, r.getBoundingClientRect()) });
    };
    el.addEventListener("click", click, true);
    return () => el.removeEventListener("click", click, true);
  }, [editing, zoom, root, setSel]);
  useLayoutEffect(() => { if (!editing) { setCur(null); setSel?.(null); } }, [editing, setSel]);
  useLayoutEffect(() => { setPts([]); }, [tool, sheet]);

  /** Punto de la hoja en mm bajo el puntero; con Shift va en ángulos de 15° desde el punto anterior, y se pega a los puntos de las otras líneas. */
  const mm = (e: { clientX: number; clientY: number; shiftKey: boolean }, from?: Pt): Pt => {
    // escala real en pantalla, medida de la hoja (el zoom puede venir ya ajustado a la ventana)
    const r = root.current!.getBoundingClientRect(), k = r.width / size.w;
    let p: Pt = [(e.clientX - r.left) / k, (e.clientY - r.top) / k];
    if (e.shiftKey && from) {
      const a = Math.round(Math.atan2(p[1] - from[1], p[0] - from[0]) / (Math.PI / 12)) * (Math.PI / 12), d = Math.hypot(p[0] - from[0], p[1] - from[1]);
      return [from[0] + d * Math.cos(a), from[1] + d * Math.sin(a)];
    }
    const tol = 6 / k;
    let best = tol;
    for (const l of lines) for (const q of l.pts) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best) { best = d; p = [q[0], q[1]]; } }
    return p;
  };
  const finish = (all: Pt[]) => {
    setPts([]);
    if (tool === "sel") return;
    const clean = all.filter((q, i) => !i || Math.hypot(q[0] - all[i - 1][0], q[1] - all[i - 1][1]) > 0.3);
    if (clean.length < (NEED[tool] || 2)) return;
    const id = `l${Date.now().toString(36)}`;
    ed.setSheetLine(sheet, id, { kind: tool, pts: clean, style: draw.style, w: draw.w, color: draw.color, arrow: draw.arrow });
  };
  const drawDown = (e: React.PointerEvent) => {
    if (tool === "sel" || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    // que Enter y Esc lleguen a la lámina aunque el foco haya quedado en la lista de herramientas
    (document.activeElement as HTMLElement | null)?.blur?.();
    const p = mm(e, pts[pts.length - 1]), next = [...pts, p], t = performance.now(), lc = lastDown.current;
    lastDown.current = { t, p };
    // doble clic (dos pulsaciones seguidas en el mismo lugar) termina la polilínea o la curva
    if (!NEED[tool] && lc && t - lc.t < 400 && Math.hypot(p[0] - lc.p[0], p[1] - lc.p[1]) < 1.5) { lastDown.current = null; return finish(pts); }
    if (NEED[tool] && next.length >= NEED[tool]) return finish(next);
    setPts(next);
    if (next.length === 1) (e.target as Element).setPointerCapture(e.pointerId);
  };
  const drawUp = (e: React.PointerEvent) => {
    // recta, rectángulo y círculo también se pueden arrastrar de un solo trazo
    if (tool === "sel" || pts.length !== 1 || NEED[tool] !== 2) return;
    const p = mm(e, pts[0]);
    if (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > 2) finish([pts[0], p]);
  };

  // teclado: Enter termina, Esc cancela, Retroceso quita el último punto o borra la línea elegida
  useEffect(() => {
    if (!editing) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
      if (pts.length) {
        if (e.key === "Escape") setPts([]);
        else if (e.key === "Enter") finish(pts);
        else if (e.key === "Backspace") setPts(pts.slice(0, -1));
        else return;
        e.preventDefault();
      } else if (sel && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault(); ed.setSheetLine(sheet, sel, null); setSel?.(null);
      } else if (sel && e.key === "Escape") setSel?.(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const lineDown = (l: SheetLine, i: number, e: React.PointerEvent) => {
    if (tool !== "sel" || !editing || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur?.();
    setSel?.(l.id);
    (e.target as Element).setPointerCapture(e.pointerId);
    ldrag.current = { id: l.id, i, p0: mm({ ...e, shiftKey: false }), pts: l.pts, moved: false };
  };
  const lineMove = (e: React.PointerEvent) => {
    const d = ldrag.current;
    if (!d) return;
    const p = mm({ clientX: e.clientX, clientY: e.clientY, shiftKey: false }), dx = p[0] - d.p0[0], dy = p[1] - d.p0[1];
    if (Math.hypot(dx, dy) > 0.3) d.moved = true;
    if (!d.moved) return;
    const pts = d.i < 0 ? d.pts.map((q): Pt => [q[0] + dx, q[1] + dy]) : d.pts.map((q, j): Pt => j === d.i ? (e.shiftKey && d.pts.length > 1 ? mm(e, d.pts[j ? j - 1 : 1]) : p) : q);
    setLprev({ id: d.id, pts });
  };
  const lineUp = () => {
    const d = ldrag.current;
    ldrag.current = null;
    if (d?.moved && lprev) ed.setSheetLine(sheet, d.id, { pts: lprev.pts });
    setLprev(null);
  };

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

  const drawing = editing && tool !== "sel";
  const shown = lines.map((l) => (lprev?.id === l.id ? { ...l, pts: lprev.pts } : l));
  const ghost: SheetLine | null = drawing && pts.length ? { id: "_", kind: tool as LineKind, pts: hover ? [...pts, hover] : pts, style: draw.style, w: draw.w, color: draw.color, arrow: draw.arrow } : null;
  const one = (l: SheetLine, cls = "") => (
    <path key={l.id + cls} className={cls} d={linePath(l)} fill="none" stroke={l.color} strokeWidth={l.w} strokeDasharray={dashOf(l.style, l.w)}
      strokeLinecap={l.style === "dotted" || l.style === "dashdot" ? "round" : "butt"} strokeLinejoin="round" markerEnd={l.arrow ? `url(#sharw-${l.color.slice(1)})` : undefined} />
  );
  const colors = [...new Set([...shown, ...(ghost ? [ghost] : [])].filter((l) => l.arrow).map((l) => l.color))];

  return <>
    {(shown.length > 0 || editing) && (
      <svg className={`shlines${drawing ? " drawing" : ""}`} viewBox={`0 0 ${size.w} ${size.h}`} style={{ width: `${size.w}mm`, height: `${size.h}mm` }}
        onPointerDown={drawDown} onPointerUp={drawUp} onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => { if (drawing) setHover(mm(e, pts[pts.length - 1])); else lineMove(e); }}>
        <defs>{colors.map((c) => (
          <marker key={c} id={`sharw-${c.slice(1)}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse" markerUnits="strokeWidth">
            <path d="M0 1L10 5L0 9Z" fill={c} />
          </marker>
        ))}</defs>
        {shown.map((l) => one(l))}
        {editing && tool === "sel" && shown.map((l) => (
          <path key={`h${l.id}`} className="shl-hit" d={linePath(l)} fill="none" stroke="transparent" strokeWidth={Math.max(2.5, 8 / zoom / PX_MM)}
            onPointerDown={(e) => lineDown(l, -1, e)} onPointerMove={lineMove} onPointerUp={lineUp}><title>Arrastra para mover; Supr para borrar</title></path>
        ))}
        {editing && tool === "sel" && shown.filter((l) => l.id === sel).map((l) => <g key="sel">
          <path className="shl-sel" d={linePath(l)} fill="none" strokeWidth={Math.max(l.w + 0.6, 1)} />
          {l.pts.map((q, i) => <circle key={i} className="shl-h" cx={q[0]} cy={q[1]} r={Math.max(0.9, 5 / zoom / PX_MM)}
            onPointerDown={(e) => lineDown(l, i, e)} onPointerMove={lineMove} onPointerUp={lineUp} />)}
        </g>)}
        {ghost && one(ghost, "shl-ghost")}
        {drawing && pts.map((q, i) => <circle key={`p${i}`} className="shl-pt" cx={q[0]} cy={q[1]} r={0.7} />)}
      </svg>
    )}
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
