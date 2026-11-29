// Cambios hechos a mano sobre las láminas: textos reemplazados (cajetín, títulos, notas, tablas) y textos
// libres agregados con su posición. Van en el proyecto, por lámina, y salen al imprimir y en el PDF.
// Un texto reemplazado se reconoce por su texto original y por cuál aparición es en la lámina; si el modelo
// cambia ese texto (otra área, otro nombre) el reemplazo deja de aplicar y la lámina vuelve a lo calculado.

/** Texto libre puesto en la lámina, en mm desde la esquina superior izquierda de la hoja. */
export interface SheetNote { id: string; x: number; y: number; text: string; /** Tamaño de letra en pt */ size: number; bold?: boolean }

export interface SheetEdits {
  /** Por lámina: clave "texto original#aparición" → texto nuevo ("" lo oculta) */
  text?: Record<string, Record<string, string>>;
  notes?: Record<string, SheetNote[]>;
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
  return out.text || out.notes ? out : undefined;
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

/** Quita todos los cambios de una lámina. */
export function clearSheet(e: SheetEdits | undefined, sheet: string): SheetEdits | undefined {
  const text = { ...(e?.text ?? {}) }, notes = { ...(e?.notes ?? {}) };
  delete text[sheet]; delete notes[sheet];
  return cleanSheetEdits({ text, notes });
}

export const sheetEditCount = (e: SheetEdits | undefined, sheet: string) => Object.keys(e?.text?.[sheet] ?? {}).length + (e?.notes?.[sheet]?.length ?? 0);
