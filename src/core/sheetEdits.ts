// Cambios hechos a mano sobre las láminas: textos reemplazados (cajetín, títulos, notas, tablas) y textos
// libres agregados con su posición. Van en el proyecto, por lámina, y salen al imprimir y en el PDF.
// Un texto reemplazado se reconoce por su texto original y por cuál aparición es en la lámina; si el modelo
// cambia ese texto (otra área, otro nombre) el reemplazo deja de aplicar y la lámina vuelve a lo calculado.

/** Texto libre puesto en la lámina, en mm desde la esquina superior izquierda de la hoja. */
export interface SheetNote { id: string; x: number; y: number; text: string; /** Tamaño de letra en pt */ size: number; bold?: boolean }

/** Tipos de línea de dibujo, como en una plantilla de CAD. */
export const LINE_STYLES = { solid: "Continua", dashed: "Discontinua", dotted: "Punteada", dashdot: "Trazo y punto", hidden: "Oculta (corta)" } as const;
export type LineStyle = keyof typeof LINE_STYLES;
export const LINE_KINDS = { line: "Recta", poly: "Polilínea", curve: "Curva", arc: "Arco", rect: "Rectángulo", circle: "Círculo" } as const;
export type LineKind = keyof typeof LINE_KINDS;
/** Grosores de pluma en mm */
export const LINE_WIDTHS = [0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1];
export const LINE_COLORS = { "#111111": "Negro", "#777777": "Gris", "#c62828": "Rojo", "#1f5fbf": "Azul", "#2e7d32": "Verde" } as const;

/**
 * Línea dibujada a mano en la lámina, con sus puntos en mm de la hoja. line: 2 puntos; poly y curve: 2 o más
 * (la curva pasa suave por todos); arc: inicio, un punto del arco y final; rect: dos esquinas; circle: centro y
 * un punto del borde.
 */
export interface SheetLine { id: string; kind: LineKind; pts: [number, number][]; style: LineStyle; /** Grosor en mm */ w: number; color: string; /** Flecha al final */ arrow?: boolean }

export interface SheetEdits {
  /** Por lámina: clave "texto original#aparición" → texto nuevo ("" lo oculta) */
  text?: Record<string, Record<string, string>>;
  notes?: Record<string, SheetNote[]>;
  lines?: Record<string, SheetLine[]>;
}

const MIN_PTS: Record<LineKind, number> = { line: 2, poly: 2, curve: 2, arc: 3, rect: 2, circle: 2 };

function cleanLine(x: unknown): SheetLine | null {
  const l = x as SheetLine;
  if (!l || typeof l !== "object" || !(l.kind in LINE_KINDS) || !Array.isArray(l.pts)) return null;
  const pts = l.pts.filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).slice(0, 500).map((q) => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100] as [number, number]);
  if (pts.length < MIN_PTS[l.kind]) return null;
  const n = l.kind === "line" || l.kind === "rect" || l.kind === "circle" ? 2 : l.kind === "arc" ? 3 : pts.length;
  return {
    id: String(l.id ?? Math.random().toString(36).slice(2)), kind: l.kind, pts: pts.slice(0, n),
    style: l.style in LINE_STYLES ? l.style : "solid",
    w: Number.isFinite(l.w) && l.w > 0.05 && l.w <= 3 ? l.w : 0.25,
    color: typeof l.color === "string" && /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : "#111111",
    ...(l.arrow && l.kind !== "rect" && l.kind !== "circle" ? { arrow: true } : {}),
  };
}

/** Clave de una lámina: su contenido y su nivel (o parte, en fachadas). */
export const sheetKey = (content: string, level: number) => `${content}:${level}`;

/** Clave de un texto dentro de la lámina. */
export const textKey = (orig: string, n: number) => `${orig}#${n}`;

const MAX_TEXT = 2000;

/** Limpia lo que venga de un archivo: solo cadenas, notas con posición válida. */
export function cleanSheetEdits(raw: unknown): SheetEdits | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as SheetEdits, out: SheetEdits = {};
  if (r.text && typeof r.text === "object") {
    const t: Record<string, Record<string, string>> = {};
    for (const [k, m] of Object.entries(r.text)) {
      if (!m || typeof m !== "object") continue;
      const e = Object.entries(m).filter(([, v]) => typeof v === "string").map(([a, v]) => [a, (v as string).slice(0, MAX_TEXT)]);
      if (e.length) t[k] = Object.fromEntries(e);
    }
    if (Object.keys(t).length) out.text = t;
  }
  if (r.notes && typeof r.notes === "object") {
    const n: Record<string, SheetNote[]> = {};
    for (const [k, list] of Object.entries(r.notes)) {
      if (!Array.isArray(list)) continue;
      const ok = list.filter((x) => x && Number.isFinite(x.x) && Number.isFinite(x.y) && typeof x.text === "string")
        .map((x) => ({ id: String(x.id ?? Math.random().toString(36).slice(2)), x: x.x, y: x.y, text: x.text.slice(0, MAX_TEXT), size: Number.isFinite(x.size) && x.size > 2 && x.size < 72 ? x.size : 9, ...(x.bold ? { bold: true } : {}) }));
      if (ok.length) n[k] = ok;
    }
    if (Object.keys(n).length) out.notes = n;
  }
  if (r.lines && typeof r.lines === "object") {
    const n: Record<string, SheetLine[]> = {};
    for (const [k, list] of Object.entries(r.lines)) {
      if (!Array.isArray(list)) continue;
      const ok = list.map(cleanLine).filter((l): l is SheetLine => !!l);
      if (ok.length) n[k] = ok;
    }
    if (Object.keys(n).length) out.lines = n;
  }
  return out.text || out.notes || out.lines ? out : undefined;
}

/** Reemplaza (o con null restituye) un texto de la lámina. */
export function withText(e: SheetEdits | undefined, sheet: string, key: string, value: string | null): SheetEdits | undefined {
  const text = { ...(e?.text ?? {}) }, m = { ...(text[sheet] ?? {}) };
  if (value === null) delete m[key]; else m[key] = value.slice(0, MAX_TEXT);
  if (Object.keys(m).length) text[sheet] = m; else delete text[sheet];
  return cleanSheetEdits({ ...e, text });
}

/** Agrega, cambia o (con null) quita un texto libre. */
export function withNote(e: SheetEdits | undefined, sheet: string, id: string, patch: Partial<SheetNote> | null): SheetEdits | undefined {
  const notes = { ...(e?.notes ?? {}) }, list = [...(notes[sheet] ?? [])], i = list.findIndex((n) => n.id === id);
  if (patch === null) { if (i >= 0) list.splice(i, 1); }
  else if (i >= 0) list[i] = { ...list[i], ...patch };
  else list.push({ id, x: 40, y: 40, text: "Texto", size: 9, ...patch });
  if (list.length) notes[sheet] = list; else delete notes[sheet];
  return cleanSheetEdits({ ...e, notes });
}

/** Agrega, cambia o (con null) quita una línea dibujada. */
export function withLine(e: SheetEdits | undefined, sheet: string, id: string, patch: Partial<SheetLine> | null): SheetEdits | undefined {
  const lines = { ...(e?.lines ?? {}) }, list = [...(lines[sheet] ?? [])], i = list.findIndex((n) => n.id === id);
  if (patch === null) { if (i >= 0) list.splice(i, 1); }
  else if (i >= 0) list[i] = { ...list[i], ...patch };
  else list.push({ id, kind: "line", pts: [], style: "solid", w: 0.25, color: "#111111", ...patch });
  if (list.length) lines[sheet] = list; else delete lines[sheet];
  return cleanSheetEdits({ ...e, lines });
}

/** Quita todos los cambios de una lámina. */
export function clearSheet(e: SheetEdits | undefined, sheet: string): SheetEdits | undefined {
  const text = { ...(e?.text ?? {}) }, notes = { ...(e?.notes ?? {}) }, lines = { ...(e?.lines ?? {}) };
  delete text[sheet]; delete notes[sheet]; delete lines[sheet];
  return cleanSheetEdits({ text, notes, lines });
}

export const sheetEditCount = (e: SheetEdits | undefined, sheet: string) => Object.keys(e?.text?.[sheet] ?? {}).length + (e?.notes?.[sheet]?.length ?? 0) + (e?.lines?.[sheet]?.length ?? 0);

/** Patrón de guiones en mm para un tipo de línea; crece un poco con el grosor para que se lea igual. */
export function dashOf(style: LineStyle, w: number): string | undefined {
  const k = Math.max(1, w / 0.35);
  const d = { solid: undefined, dashed: [3, 1.5], dotted: [0.01, 1], dashdot: [5, 1.2, 0.01, 1.2], hidden: [1.5, 0.9] }[style];
  return d?.map((v) => +(v * k).toFixed(2)).join(" ");
}

const f = (v: number) => +v.toFixed(2);

/** Trazo SVG (en mm) de una línea dibujada. La curva pasa por todos sus puntos (Catmull-Rom). */
export function linePath(l: Pick<SheetLine, "kind" | "pts">): string {
  const P = l.pts;
  if (P.length < 2) return "";
  const [a, b] = P;
  switch (l.kind) {
    case "rect": return `M${f(a[0])} ${f(a[1])}H${f(b[0])}V${f(b[1])}H${f(a[0])}Z`;
    case "circle": {
      const r = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return `M${f(a[0] - r)} ${f(a[1])}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
    }
    case "arc": {
      if (P.length < 3) return `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
      const [s, m, e] = P, c = circum(s, m, e);
      if (!c) return `M${f(s[0])} ${f(s[1])}L${f(e[0])} ${f(e[1])}`;
      // en SVG (y hacia abajo) sweep 1 es el sentido de ángulo creciente; se elige el que pasa por m
      const T = 2 * Math.PI, ang = (q: [number, number]) => Math.atan2(q[1] - c[1], q[0] - c[0]), nrm = (v: number) => ((v % T) + T) % T;
      const dm = nrm(ang(m) - ang(s)), de = nrm(ang(e) - ang(s)), sweep = dm < de ? 1 : 0, span = sweep ? de : T - de, large = span > Math.PI ? 1 : 0;
      return `M${f(s[0])} ${f(s[1])}A${f(c[2])} ${f(c[2])} 0 ${large} ${sweep} ${f(e[0])} ${f(e[1])}`;
    }
    case "curve": {
      if (P.length === 2) return `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
      let d = `M${f(a[0])} ${f(a[1])}`;
      for (let i = 0; i < P.length - 1; i++) {
        const p0 = P[i - 1] ?? P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] ?? p2;
        d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
      }
      return d;
    }
    default: return P.map((q, i) => `${i ? "L" : "M"}${f(q[0])} ${f(q[1])}`).join("");
  }
}

/** Centro y radio del círculo que pasa por tres puntos; null si están alineados. */
function circum(a: [number, number], b: [number, number], c: [number, number]): [number, number, number] | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-6) return null;
  const A = a[0] ** 2 + a[1] ** 2, B = b[0] ** 2 + b[1] ** 2, C = c[0] ** 2 + c[1] ** 2;
  const x = (A * (b[1] - c[1]) + B * (c[1] - a[1]) + C * (a[1] - b[1])) / d, y = (A * (c[0] - b[0]) + B * (a[0] - c[0]) + C * (b[0] - a[0])) / d;
  return [x, y, Math.hypot(a[0] - x, a[1] - y)];
}
