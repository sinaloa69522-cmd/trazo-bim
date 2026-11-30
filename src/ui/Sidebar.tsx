import { FINISH_LISTS, PART_LABEL, roomFinish, type FinishPart } from "../core/interiorFinishes";
import { DEFAULT_TERRAIN, earthwork, retainingWalls, terrainModel } from "../core/terrain";
import { Fragment, useState } from "react";
import { dimGeom, dir, fits, polygonArea, PARAPET, roofGeom, slabArea } from "../core/geometry";
import { IDEAL_TREAD, POST_R, shortTread, sizedByTread, STAIR_TYPES, stairLabel, stairLenFor, stairSteps } from "../core/stairs";
import { FURNITURE, FURNITURE_CATS, furnitureDef } from "../core/furniture";
import { CIRCUITS, mepDef, mepOf, runLength, SYSTEMS, systemDef, type Discipline } from "../core/mep";
import { SymbolIcon, SystemIcon } from "./MepIcons";
import { GENERIC, wallType, wallTypeLabel, wallTypesFor } from "../core/wallTypes";
import { LAYERS, type Dormer, type DormerWindow, type Model, type RoofKind, type RunSystem, type StairKind } from "../core/model";
import { DRAIN_LABEL, ROOF_LABEL, type Editor } from "../editor/Editor";
import { fmtArea, fmtDim, fmtElev, fmtField, fmtLen, fmtSmall, imperial, lenUnit, parseLen } from "../core/units";
import { FASCIAS, fasciaOf, finish, finishesFor, pitchText, ROOFINGS, SIDINGS, SOFFITS, soffitOf, trimsFor, type Finish } from "../core/finishes";
import { finishSwatch } from "../editor/finishTextures";
import { DECK_TYPES, deckGeom, deckTakeoff, deckType, RAILS, SIDE_NAME } from "../core/decks";
import { FOUNDATIONS, foundationType, type FoundationKind } from "../core/foundation";
import { DOOR_STYLES, elevationLines, openingStyle, WINDOW_STYLES, type OpeningStyle } from "../core/openingStyles";
import { LEVEL_TAGS, levelText, MARK_KINDS } from "../core/marks";
import { HATCH_PATTERNS, hatchArea, hatchPattern, hatchSegments, IMPORTED, patternLines } from "../core/hatch";


/** Campo numérico. Las longitudes (etiqueta "(m)" o len) se muestran y se teclean en las unidades del proyecto. */
function NumberField({ id, label, value, onCommit, min = 0.01, step = 0.01, digits = 2, len }:
  { id: string; label: string; value: number; onCommit: (v: number) => void; min?: number; step?: number; digits?: number; len?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const isLen = len ?? / \(m\)$/.test(label), ft = isLen && imperial();
  const text = isLen ? `${label.replace(/ \(m\)$/, "")}${ft || / \(m\)$/.test(label) ? ` (${lenUnit()})` : ""}` : label;
  return (
    <>
      <label htmlFor={id}>{text}</label>
      <input id={id} type={ft ? "text" : "number"} inputMode={ft ? "text" : "decimal"} step={step} min={min}
        value={draft ?? (isLen ? fmtField(value, digits) : value.toFixed(digits))}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        onBlur={(e) => { const v = isLen ? parseLen(e.target.value) : parseFloat(e.target.value); setDraft(null); if (v >= min && Math.abs(v - value) > 1e-9) onCommit(v); }} />
    </>
  );
}

function WallTypeField({ id, value, label = "Tipo de muro", onChange }: { id: string; value: string; label?: string; onChange: (t: string) => void }) {
  return (
    <>
      <label htmlFor={id} className="full">{label}</label>
      <select id={id} className="full" value={value} onChange={(e) => e.target.value && onChange(e.target.value)}>
        {!value && <option value="">Elige un tipo…</option>}
        {/* solo los tipos del país del proyecto, más el que ya tenga el muro */}
        {[...wallTypesFor(imperial()), ...(value && !wallTypesFor(imperial()).some((t) => t.id === value) ? [wallType(value)] : [])].map((t) => <option key={t.id} value={t.id}>{t.id === GENERIC ? t.name : `${t.name} (${fmtLen(t.thick)})`}</option>)}
      </select>
    </>
  );
}

/** Muestrario de acabados: una pastilla con la textura por material; la primera deja el de por defecto. */
function FinishPicker({ label, list, value, none, multi, onChange }: { label: string; list: Finish[]; value: string | undefined; none: string; multi?: boolean; onChange: (id: string | undefined) => void }) {
  const cur = finish(value), noneOn = !cur && !multi;
  // solo los acabados del país del proyecto, más el que ya tenga el elemento
  list = [...finishesFor(list, imperial()), ...(cur && !finishesFor(list, imperial()).includes(cur) ? [cur] : [])];
  return (
    <div className="full finpick">
      <label>{label}: <b>{cur ? cur.name : none}</b></label>
      <div className="fingrid" role="radiogroup" aria-label={label}>
        <button type="button" role="radio" aria-checked={noneOn} className={noneOn ? "on" : ""} title={multi ? "Quitar" : none} onClick={() => onChange(undefined)}>
          <span className="finnone">—</span>
        </button>
        {list.map((f) => (
          <button key={f.id} type="button" role="radio" aria-checked={cur?.id === f.id} className={cur?.id === f.id ? "on" : ""} title={f.name} onClick={() => onChange(f.id)}>
            <img src={finishSwatch(f)} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Icono de un tipo de puerta o ventana: su alzado con montantes y el triángulo de apertura. */
function OpeningIcon({ st }: { st: OpeningStyle }) {
  const k = 30 / Math.max(st.w, st.h + (st.kind === "door" ? 0 : 0.3)), w = st.w * k, h = st.h * k, x = (34 - w) / 2, y = 32 - h - (st.kind === "door" ? 1 : 4);
  return (
    <svg viewBox="0 0 34 34" width={34} height={34} aria-hidden="true">
      <rect x={x} y={y} width={w} height={h} fill={st.kind === "window" || st.id === "french" || st.id === "slider" ? "#cfe3ef" : "#e9dccb"} stroke="currentColor" strokeWidth={1} />
      {elevationLines({ kind: st.kind, style: st.id }).map((l, i) => <polyline key={i} fill="none" stroke="currentColor" strokeWidth={0.7} strokeDasharray={l.dash ? "2 1.4" : undefined}
        points={l.pts.map(([u, v]) => `${x + u * w},${y + (1 - v) * h}`).join(" ")} />)}
      {st.kind === "door" && <path d="M1 33h32" stroke="currentColor" strokeWidth={1} />}
    </svg>
  );
}

/** Corte esquemático de cada tipo de cimentación: terreno, concreto en gris y madera en ocre. */
function FoundationIcon({ id }: { id: FoundationKind }) {
  const C = "#b9b6ae", W = "#d6ad74", I = "currentColor";
  const parts: Record<FoundationKind, JSX.Element> = {
    slab: <><rect x={4} y={14} width={36} height={4} fill={C} /><rect x={4} y={18} width={8} height={6} fill={C} /></>,
    monolithic: <><path d="M4 14h36v4H12v9H4z" fill={C} /></>,
    stemwall: <><rect x={4} y={12} width={36} height={4} fill={C} /><rect x={5} y={16} width={5} height={10} fill={C} /><rect x={3} y={26} width={9} height={3} fill={C} /></>,
    crawl: <><rect x={4} y={9} width={36} height={3} fill={W} /><rect x={5} y={12} width={5} height={14} fill={C} /><rect x={3} y={26} width={9} height={3} fill={C} /><rect x={22} y={14} width={4} height={12} fill={C} /></>,
    basement: <><rect x={4} y={6} width={36} height={3} fill={W} /><rect x={5} y={9} width={4} height={21} fill={C} /><rect x={9} y={28} width={31} height={2} fill={C} /><rect x={3} y={30} width={9} height={2} fill={C} /></>,
    pier: <><rect x={4} y={9} width={36} height={3} fill={W} /><rect x={4} y={12} width={36} height={2} fill="#8f6436" />{[7, 20, 33].map((x) => <g key={x}><rect x={x} y={14} width={4} height={11} fill={C} /><rect x={x - 2} y={25} width={8} height={3} fill={C} /></g>)}</>,
  };
  return (
    <svg viewBox="0 0 44 34" width={44} height={34} aria-hidden="true">
      {parts[id]}
      <path d="M0 18h44" stroke={I} strokeWidth={0.8} strokeDasharray="3 2" />
    </svg>
  );
}

/** Muestrario de tipos de puerta o ventana. */
function OpeningStylePicker({ label, list, value, onChange }: { label: string; list: OpeningStyle[]; value?: string; onChange: (id: string) => void }) {
  const cur = list.find((x) => x.id === value);
  return (
    <div className="full finpick">
      <label>{label}{cur && <>: <b>{cur.name}</b></>}</label>
      <div className="fingrid" role="radiogroup" aria-label={label}>
        {list.map((st) => (
          <button key={st.id} type="button" role="radio" aria-checked={cur?.id === st.id} className={cur?.id === st.id ? "on" : ""} title={st.name} onClick={() => onChange(st.id)}>
            <OpeningIcon st={st} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Ventana de una buhardilla: sí o no, ancho, alto y tipo. */
function DormerWindowFields({ id, label, value, fresh, onChange }: { id: string; label: string; value: DormerWindow | null; fresh?: DormerWindow; onChange: (w: DormerWindow | null) => void }) {
  return (
    <>
      <label className="check full"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.currentTarget.checked ? (fresh ?? { w: 0.8, h: 0.8, style: "fixed" }) : null)} /> {label}</label>
      {value && <>
        <NumberField id={`${id}-w`} label="Ancho ventana" len value={value.w} min={0.2} onCommit={(v) => onChange({ ...value, w: v })} />
        <NumberField id={`${id}-h`} label="Alto ventana" len value={value.h} min={0.2} onCommit={(v) => onChange({ ...value, h: v })} />
        <label htmlFor={`${id}-s`}>Tipo</label>
        <select id={`${id}-s`} value={value.style} onChange={(e) => onChange({ ...value, style: e.target.value })}>
          {WINDOW_STYLES.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
        </select>
      </>}
    </>
  );
}

function RoofKindField({ id, value, onChange }: { id: string; value: RoofKind; onChange: (k: RoofKind) => void }) {
  return (
    <>
      <label htmlFor={id}>Tipo de cubierta</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as RoofKind)}>
        {(Object.keys(ROOF_LABEL) as RoofKind[]).map((k) => <option key={k} value={k}>{ROOF_LABEL[k]}</option>)}
      </select>
    </>
  );
}

/** Hacia dónde va la cubierta: dirección de la cumbrera (dos o cuatro aguas) o lado al que cae el agua (un agua). */
function RoofOrientField({ id, kind, dir, drain, onDir, onDrain }: { id: string; kind: RoofKind; dir: "auto" | "x" | "y"; drain: 0 | 1 | 2 | 3; onDir: (d: "auto" | "x" | "y") => void; onDrain: (d: 0 | 1 | 2 | 3) => void }) {
  if (kind === "flat") return null;
  if (kind === "shed") return (
    <>
      <label htmlFor={id}>El agua cae hacia</label>
      <select id={id} value={drain} onChange={(e) => onDrain(Number(e.target.value) as 0 | 1 | 2 | 3)}>
        {DRAIN_LABEL.map((l, i) => <option key={l} value={i}>{l}</option>)}
      </select>
    </>
  );
  return (
    <>
      <label htmlFor={id}>Cumbrera</label>
      <select id={id} value={dir} onChange={(e) => onDir(e.target.value as "auto" | "x" | "y")}>
        <option value="auto">En lo largo (automática)</option>
        <option value="x">Horizontal (caídas arriba y abajo)</option>
        <option value="y">Vertical (caídas a izquierda y derecha)</option>
      </select>
    </>
  );
}

/** Muestra de una trama: un cuadro de 0,8 m dibujado con sus líneas. */
function HatchSwatch({ pattern, scale = 1, angle = 0 }: { pattern: string; scale?: number; angle?: number }) {
  const S = 0.8, sq = [[{ x: 0, y: 0 }, { x: S, y: 0 }, { x: S, y: S }, { x: 0, y: S }]];
  const solid = hatchPattern(pattern)?.solid, segs = solid ? [] : hatchSegments(sq, patternLines({ pattern, scale, angle })).segs;
  return (
    <svg className="swatch" viewBox={`0 0 ${S} ${S}`} width={30} height={30} aria-hidden="true">
      {solid ? <rect width={S} height={S} fill="currentColor" opacity={0.5} />
        : <path d={segs.map(([a, b]) => `M${a.x.toFixed(3)} ${a.y.toFixed(3)}L${(b.x + (a.x === b.x && a.y === b.y ? 0.01 : 0)).toFixed(3)} ${b.y.toFixed(3)}`).join("")}
          stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" />}
      <rect width={S} height={S} fill="none" stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0.4} />
    </svg>
  );
}

function PatternField({ id, value, imported, onChange }: { id: string; value: string; imported?: string; onChange: (p: string) => void }) {
  return (
    <>
      <label htmlFor={id}>Trama</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {imported !== undefined && <option value={IMPORTED}>Original{imported ? ` (${imported})` : ""}</option>}
        {HATCH_PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
    </>
  );
}

function Properties({ ed, onFocusCommand }: { ed: Editor; onFocusCommand: () => void }) {
  const sel = ed.sel, o = ed.selObj(), d = ed.defaults;
  const ro: [string, string][] = [];
  let title = "Valores por defecto", body: JSX.Element | null = null;
  const n = ed.sels.length;
  const key = sel ? `${sel.type}-${sel.id}` : n > 1 ? "multi" : "def";
  const TYPE_LABEL = { wall: "Muros", opening: "Puertas y ventanas", line: "Líneas", dim: "Cotas", room: "Habitaciones", slab: "Losas", roof: "Cubiertas", stair: "Escaleras", deck: "Decks y porches", column: "Columnas", furniture: "Mobiliario", section: "Secciones", text: "Textos", mark: "Símbolos", fixture: "Instalaciones", run: "Tuberías", underlay: "Calcos", hatch: "Sombreados" } as const;

  if (sel && o && sel.type === "wall") {
    const w = o as Model["walls"][number], up = ed.levelAbove();
    title = wallTypeLabel(w);
    ro.push(["Longitud", `${fmtLen(dir(w).L)}`], ["Área de muro", `${fmtArea(dir(w).L * w.height)}`], ["Material", wallType(w.type).material]);
    body = <>
      <WallTypeField id={`${key}-ty`} value={w.type} onChange={(t) => ed.setWallType([w.id], t)} />
      {w.type === GENERIC
        ? <NumberField id={`${key}-t`} label="Espesor (m)" value={w.thick} onCommit={(v) => ed.edit(() => { w.thick = v; })} />
        : <><label>Espesor</label><span className="ro" title="Lo fija el tipo; elige Muro genérico para cambiarlo">{fmtLen(w.thick)}</span></>}
      {w.attach && up
        ? <><label>Altura</label><span className="ro" title={`Llega a la losa de ${up.name}`}>{fmtLen(w.height)}</span></>
        : <NumberField id={`${key}-h`} label="Altura (m)" value={w.height} onCommit={(v) => ed.edit(() => { w.height = v; })} />}
      <label className="check full">
        <input type="checkbox" checked={w.attach} onChange={(e) => ed.edit(() => { w.attach = e.target.checked; })} />
        Hasta la losa del nivel de arriba
      </label>
      <FinishPicker label="Revestimiento exterior" list={SIDINGS} value={w.finish} none="Según el tipo de muro" onChange={(f) => ed.setFinish([w.id], f)} />
    </>;
  } else if (sel && o && sel.type === "opening") {
    const op = o as Model["openings"][number], w = ed.wallById(op.wallId)!;
    const st = openingStyle(op);
    title = st.name;
    body = <>
      <OpeningStylePicker label={op.kind === "door" ? "Tipo de puerta" : "Tipo de ventana"} list={op.kind === "door" ? DOOR_STYLES : WINDOW_STYLES} value={st.id}
        onChange={(id) => ed.setOpeningStyle([op.id], id)} />
      <NumberField id={`${key}-w`} label="Ancho (m)" value={op.width} onCommit={(v) => {
        if (fits(ed.model, w, op.t, v, op.id)) ed.edit(() => { op.width = v; }); else ed.log("Ese ancho no cabe en el muro.");
      }} />
      <NumberField id={`${key}-h`} label="Altura (m)" value={op.height} onCommit={(v) => ed.edit(() => { op.height = Math.min(v, w.height - 0.05); })} />
      {op.kind === "window"
        ? <NumberField id={`${key}-s`} label="Antepecho (m)" value={op.sill} onCommit={(v) => ed.edit(() => { op.sill = Math.max(0, Math.min(v, w.height - op.height - 0.05)); })} />
        : st.id !== "slider" && st.id !== "pocket" && st.id !== "garage" && <button className="btn full" onClick={() => ed.edit(() => { op.flip = !op.flip; })}>{st.id === "barn" ? "Pasar la hoja a la otra cara" : "Invertir apertura"}</button>}
    </>;
  } else if (sel && o && sel.type === "room") {
    const r = o as Model["rooms"][number], c = ed.rooms?.rooms.get(r.id);
    title = "Habitación";
    ro.push(["Superficie útil", c?.ok ? `${fmtArea(c.area)}` : "sin cerrar"]);
    body = <>
      <label htmlFor={`${key}-n`}>Nombre</label>
      <input id={`${key}-n`} type="text" defaultValue={r.name}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== r.name) ed.edit(() => { r.name = v; }); }} />
      {(["floor", "wall", "ceiling"] as FinishPart[]).map((part) => (
        <Fragment key={part}>
          <label htmlFor={`${key}-${part}`}>{PART_LABEL[part]}</label>
          <select id={`${key}-${part}`} value={r.finishes?.[part] ?? ""} onChange={(e) => ed.edit(() => { const v = e.target.value; r.finishes = { ...r.finishes, [part]: v || undefined }; })}>
            <option value="">Según el espacio ({roomFinish({ ...r, finishes: undefined }, part).code} {roomFinish({ ...r, finishes: undefined }, part).name})</option>
            {FINISH_LISTS[part].map((f) => <option key={f.id} value={f.id}>{f.code} {f.name}</option>)}
          </select>
        </Fragment>
      ))}
    </>;
  } else if (sel && o && sel.type === "slab") {
    const sl = o as Model["slabs"][number];
    title = "Losa";
    ro.push(["Superficie", `${fmtArea(slabArea(sl))}`], ["Vértices", String(sl.pts.length)]);
    if (sl.holes.length) ro.push(["Huecos", `${sl.holes.length} (${fmtArea(sl.holes.reduce((s, h) => s + polygonArea(h), 0))})`]);
    body = <>
      <NumberField id={`${key}-t`} label="Espesor (m)" value={sl.thick} onCommit={(v) => ed.edit(() => { sl.thick = v; })} />
      {sl.holes.length > 0 && <button className="btn full" onClick={() => ed.clearHoles(sl.id)}>Quitar huecos</button>}
    </>;
  } else if (sel && o && sel.type === "roof") {
    const r = o as Model["roofs"][number], g = roofGeom(r);
    title = `Cubierta ${ROOF_LABEL[r.kind].toLowerCase()}`;
    ro.push(["Superficie en planta", `${fmtArea(polygonArea(g.outline))}`], ...(r.holes?.length ? [["Huecos", String(r.holes.length)] as [string, string]] : []), ["Altura cumbrera", `${fmtLen(g.top)}`], ...(r.kind !== "flat" ? [["Pendiente", imperial() ? `${pitchText(r.pitch).text} (${r.pitch}°)` : `${pitchText(r.pitch).rise} % (${r.pitch}°)`] as [string, string]] : []));
    body = <>
      <RoofKindField id={`${key}-k`} value={r.kind} onChange={(k) => ed.edit(() => { r.kind = k; if (k === "shed") delete r.dormers; })} />
      <RoofOrientField id={`${key}-or`} kind={r.kind} dir={r.dir ?? "auto"} drain={r.drain ?? 2}
        onDir={(d) => ed.edit(() => { if (d === "auto") delete r.dir; else r.dir = d; })} onDrain={(d) => ed.edit(() => { r.drain = d; })} />
      {r.kind !== "flat" && <NumberField id={`${key}-p`} label="Pendiente (°)" value={r.pitch} min={1} step={1} digits={0} onCommit={(v) => ed.edit(() => { r.pitch = Math.min(75, v); })} />}
      {r.kind !== "flat" && imperial() && <>
        <label htmlFor={`${key}-p12`}>Pendiente (X:12)</label>
        <select id={`${key}-p12`} value={pitchText(r.pitch).rise} onChange={(e) => ed.edit(() => { r.pitch = Math.round(Math.atan(Number(e.target.value) / 12) * 18000 / Math.PI) / 100; })}
          title="Elevación por cada 12 de avance, como se rotula en las fachadas">
          {[...new Set([...[2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map(String), pitchText(r.pitch).rise])].map((v) => <option key={v} value={v}>{v}:12</option>)}
        </select>
      </>}
      {r.kind !== "flat" && <>
        <label htmlFor={`${key}-fa`}>Fascia</label>
        <select id={`${key}-fa`} value={fasciaOf(r).id} onChange={(e) => ed.edit(() => { r.fascia = e.target.value; })} title="Tabla del canto del alero; se rotula en las fachadas">
          {trimsFor(FASCIAS, imperial(), fasciaOf(r).id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <label htmlFor={`${key}-so`}>Plafón del alero</label>
        <select id={`${key}-so`} value={soffitOf(r).id} onChange={(e) => ed.edit(() => { r.soffit = e.target.value; })} title="Soffit: la cara de abajo del alero; se rotula en las fachadas">
          {trimsFor(SOFFITS, imperial(), soffitOf(r).id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </>}
      {r.kind === "flat" && <NumberField id={`${key}-pp`} label="Pretil (m, 0 sin pretil)" value={r.parapet ?? PARAPET.h} min={0} onCommit={(v) => ed.edit(() => { r.parapet = v; })} />}
      <NumberField id={`${key}-o`} label="Vuelo (m)" value={r.overhang} min={0} onCommit={(v) => ed.edit(() => { r.overhang = v; })} />
      <NumberField id={`${key}-b`} label="Arranque (m)" value={r.base} min={0} onCommit={(v) => ed.edit(() => { r.base = v; })} />
      <FinishPicker label="Material de cubierta" list={ROOFINGS} value={r.finish} none={r.kind === "flat" ? "Sin definir" : imperial() ? "Teja asfáltica (por defecto)" : "Teja cerámica (por defecto)"}
        onChange={(f) => ed.setFinish([r.id], f, "roof")} />
      {r.kind !== "flat" && (r.dormers ?? []).map((dm, i) => <Fragment key={dm.id}>
        <p className="full sub">Buhardilla {i + 1}</p>
        <label htmlFor={`${key}-dk${dm.id}`}>Techo</label>
        <select id={`${key}-dk${dm.id}`} value={dm.kind} onChange={(e) => ed.setDormer(r.id, dm.id, { kind: e.target.value as Dormer["kind"] })}>
          <option value="gable">A dos aguas</option>
          <option value="shed">De un agua</option>
        </select>
        <NumberField id={`${key}-dw${dm.id}`} label="Ancho" len value={dm.w} min={0.6} onCommit={(v) => ed.setDormer(r.id, dm.id, { w: v })} />
        <NumberField id={`${key}-dh${dm.id}`} label="Altura del frente" len value={dm.h} min={0.5} onCommit={(v) => ed.setDormer(r.id, dm.id, { h: v })} />
        <NumberField id={`${key}-ds${dm.id}`} label="Retranqueo" len value={dm.set} min={0} onCommit={(v) => ed.setDormer(r.id, dm.id, { set: v })} />
        <NumberField id={`${key}-du${dm.id}`} label="Desde el centro" len value={dm.u} min={-100} onCommit={(v) => ed.setDormer(r.id, dm.id, { u: v })} />
        <DormerWindowFields id={`${key}-wf${dm.id}`} label="Ventana al frente" value={dm.win === undefined ? { w: dm.w - 0.4, h: dm.h, style: "fixed" } : dm.win}
          onChange={(win) => ed.setDormer(r.id, dm.id, { win })} />
        <DormerWindowFields id={`${key}-ws${dm.id}`} label="Ventanas en los costados" value={dm.sideWin ?? null} fresh={{ w: 0.5, h: 0.6, style: "fixed" }}
          onChange={(sideWin) => ed.setDormer(r.id, dm.id, { sideWin })} />
        <button className="btn full" onClick={() => ed.removeDormer(r.id, dm.id)}>Quitar buhardilla {i + 1}</button>
      </Fragment>)}
      {r.kind !== "flat" && <button className="btn full" onClick={() => ed.setTool("dormer")} title="Haz clic en un faldón para poner una buhardilla (BU)">Agregar buhardilla</button>}
      {(r.holes?.length ?? 0) > 0 && <button className="btn full" onClick={() => ed.clearHoles(r.id, true)}>Quitar huecos</button>}
      {ed.levelAbove() && <button className="btn full" onClick={() => ed.moveRoofUp(r.id)} title="La cubierta pasa a coronar el nivel de encima">Subir al nivel de arriba</button>}
    </>;
  } else if (sel && o && sel.type === "stair") {
    const st = o as Model["stairs"][number], k = stairSteps(st);
    title = `Escalera ${stairLabel(st.kind)}`;
    ro.push(["Peldaños", String(k.n)], ["Huella", fmtSmall(k.tread)], ["Contrahuella", fmtSmall(k.riser)],
      [st.kind === "caracol" ? "Línea de huella" : "Longitud", `${fmtLen(k.L)}`]);
    if (shortTread(st, k.tread)) ro.push(["Aviso", "huella corta"]);
    body = <>
      <label htmlFor={`${key}-k`}>Tipo</label>
      <select id={`${key}-k`} value={st.kind ?? "recta"} onChange={(e) => ed.edit(() => {
        const to = e.target.value as StairKind, was = st.kind ?? "recta";
        // al pasar a caracol o desde él, el punto final vuelve a tener sentido: radio o llegada
        if ((to === "caracol") !== (was === "caracol")) {
          const L = Math.hypot(st.x2 - st.x1, st.y2 - st.y1) || 1, len = to === "caracol" ? POST_R + st.width : Math.max(st.width * 3, 3);
          st.x2 = st.x1 + ((st.x2 - st.x1) / L) * len; st.y2 = st.y1 + ((st.y2 - st.y1) / L) * len;
        }
        st.kind = to;
        if (sizedByTread(to)) {
          const L = Math.hypot(st.x2 - st.x1, st.y2 - st.y1) || 1, len = stairLenFor(st, IDEAL_TREAD());
          st.x2 = st.x1 + ((st.x2 - st.x1) / L) * len; st.y2 = st.y1 + ((st.y2 - st.y1) / L) * len;
        }
      })}>
        {STAIR_TYPES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      {st.kind && st.kind !== "recta" && st.kind !== "descanso" && <TurnField value={st.turn ?? 1} onChange={(v) => ed.edit(() => { st.turn = v; })} />}
      {sizedByTread(st.kind) && <NumberField id={`${key}-tr`} label="Huella (m)" value={k.tread} min={0.2} onCommit={(v) => ed.edit(() => {
        const L = Math.hypot(st.x2 - st.x1, st.y2 - st.y1) || 1, len = stairLenFor(st, v);
        st.x2 = st.x1 + ((st.x2 - st.x1) / L) * len; st.y2 = st.y1 + ((st.y2 - st.y1) / L) * len;
      })} />}
      <NumberField id={`${key}-w`} label="Ancho (m)" value={st.width} onCommit={(v) => ed.edit(() => { st.width = v; })} />
      <NumberField id={`${key}-h`} label="Desnivel (m)" value={st.height} onCommit={(v) => ed.edit(() => { st.height = v; })} />
      <button className="btn full" onClick={() => ed.openAboveStair(st.id)} title="Hueco con la huella de la escalera en la losa del nivel de arriba">Abrir hueco en la losa de arriba</button>
    </>;
  } else if (sel && o && sel.type === "column") {
    const c = o as Model["columns"][number];
    title = "Columna de concreto armado";
    ro.push(["Sección", `${fmtDim(c.w)} × ${fmtDim(c.d)}`], ["Zapata", "aislada, en la planta de cimentación"]);
    body = <>
      <NumberField id={`${key}-w`} label="Lado x (m)" value={c.w} min={0.15} onCommit={(v) => ed.edit(() => { c.w = v; })} />
      <NumberField id={`${key}-d`} label="Lado y (m)" value={c.d} min={0.15} onCommit={(v) => ed.edit(() => { c.d = v; })} />
    </>;
  } else if (sel && o && sel.type === "deck") {
    const dk = o as Model["decks"][number], t = deckType(dk.kind), g = deckGeom(dk, ed.model.walls), q = deckTakeoff(dk, ed.model.walls);
    title = t.name;
    ro.push(["Medidas", `${fmtDim(g.x1 - g.x0)} × ${fmtDim(g.y1 - g.y0)}`], ["Área", fmtArea(q.area)], ["Superficie", t.surface],
      ["Ledger", g.house === null ? "no (exento)" : SIDE_NAME[g.house]]);
    if (q.guard > 0) ro.push(["Barandal", fmtLen(q.guard)]);
    if (g.steps) ro.push(["Contrahuellas", `${g.steps.n} × ${fmtSmall(g.steps.riser)}`], ["Huella", fmtSmall(g.steps.tread)]);
    if (g.guardRequired && dk.rail === "none") ro.push(["Aviso", "falta barandal (R312)"]);
    if (g.steps && g.handrailRequired) ro.push(["Pasamanos", dk.rail === "none" ? "falta (R311.7.8)" : "sí, a 36\""]);
    body = <>
      <label htmlFor={`${key}-k`}>Tipo</label>
      <select id={`${key}-k`} value={dk.kind} onChange={(e) => ed.setDeckKind(dk.id, e.target.value as typeof dk.kind)}>
        {DECK_TYPES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <NumberField id={`${key}-h`} label="Altura sobre el terreno (m)" value={dk.height} min={0} onCommit={(v) => ed.edit(() => { dk.height = v; dk.matchFloor = false; })} />
      {g.house !== null && <label className="check full">
        <input type="checkbox" checked={dk.matchFloor !== false} onChange={(e) => ed.edit(() => { dk.matchFloor = e.target.checked; })} />
        Al nivel del piso de la casa (1" abajo)
      </label>}
      <label htmlFor={`${key}-r`}>Barandal</label>
      <select id={`${key}-r`} value={dk.rail} onChange={(e) => ed.edit(() => { dk.rail = e.target.value as typeof dk.rail; })}>
        {RAILS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <label>Escalones</label>
      <div className="seg full">
        {([0, 1, 2, 3] as const).map((s) => <button key={s} className={dk.stairSide === s ? "on" : ""} disabled={g.house === s}
          onClick={() => ed.edit(() => { dk.stairSide = s; })}>{SIDE_NAME[s]}</button>)}
        <button className={dk.stairSide == null ? "on" : ""} onClick={() => ed.edit(() => { dk.stairSide = null; })}>Sin</button>
      </div>
      {dk.stairSide != null && <>
        <NumberField id={`${key}-sw`} label="Ancho de escalera (m)" value={dk.stairW ?? 0.9144} min={0.6} onCommit={(v) => ed.edit(() => { dk.stairW = v; })} />
        <NumberField id={`${key}-sp`} label="Posición en el lado (%)" value={Math.round((dk.stairT ?? 0.5) * 100)} min={0} step={5} digits={0} len={false}
          onCommit={(v) => ed.edit(() => { dk.stairT = Math.min(1, Math.max(0, v / 100)); })} />
      </>}
    </>;
  } else if (sel && o && sel.type === "furniture") {
    const f = o as Model["furniture"][number], d = furnitureDef(f.kind);
    title = d.label;
    ro.push(["Medidas", `${fmtDim(d.w)} × ${fmtDim(d.d)}`]);
    body = <>
      <label htmlFor={`${key}-k`}>Pieza</label>
      <select id={`${key}-k`} value={f.kind} onChange={(e) => ed.edit(() => { f.kind = e.target.value; })}>
        {FURNITURE_CATS.map((c) => <optgroup key={c} label={c}>{FURNITURE.filter((x) => x.cat === c).map((x) => <option key={x.kind} value={x.kind}>{x.label}</option>)}</optgroup>)}
      </select>
      <NumberField id={`${key}-r`} label="Giro (°)" value={f.rot} min={0} step={15} digits={0} onCommit={(v) => ed.edit(() => { f.rot = v % 360; })} />
      <button className="btn full" onClick={() => ed.edit(() => { f.rot = (f.rot + 90) % 360; })}>Girar 90°</button>
    </>;
  } else if (sel && o && sel.type === "section") {
    const se = o as Model["sections"][number];
    title = `Sección ${se.name}-${se.name}'`;
    ro.push(["Longitud del corte", `${fmtLen(Math.hypot(se.x2 - se.x1, se.y2 - se.y1))}`], ["Se ve", "a la izquierda de la línea"]);
    body = <>
      <label htmlFor={`${key}-n`}>Letra</label>
      <input id={`${key}-n`} type="text" defaultValue={se.name} maxLength={4}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        onBlur={(e) => {
          const v = e.target.value.trim().toUpperCase();
          if (!v || v === se.name) return;
          if (ed.project.levels.some((l) => l.sections.some((x) => x !== se && x.name === v))) { ed.log(`Ya hay una sección ${v}.`); e.target.value = se.name; return; }
          ed.edit(() => { se.name = v; });
        }} />
      <button className="btn full" onClick={() => ed.flipSection(se.id)}>Invertir sentido de la vista</button>
      <p className="hint">La sección se ve en Lámina › Contenido › Secciones.</p>
    </>;
  } else if (sel && o && sel.type === "text") {
    const t = o as Model["texts"][number];
    title = "Texto";
    body = <>
      <label htmlFor={`${key}-x`} className="full">Contenido</label>
      <input id={`${key}-x`} className="full" type="text" defaultValue={t.text}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.text) ed.edit(() => { t.text = v; }); }} />
      <NumberField id={`${key}-s`} label="Altura letra (m)" value={t.size} min={0.02} onCommit={(v) => ed.edit(() => { t.size = v; })} />
      <NumberField id={`${key}-r`} label="Giro (°)" value={t.rot} min={-360} step={15} digits={0} onCommit={(v) => ed.edit(() => { t.rot = v % 360; })} />
    </>;
  } else if (sel && o && sel.type === "mark") {
    const mk = o as Model["marks"][number];
    title = MARK_KINDS.find((k) => k.id === mk.kind)!.name;
    const textField = (label: string, value: string, set: (v: string) => void, list?: string) => <>
      <label htmlFor={`${key}-${label}`} className="full">{label}</label>
      <input id={`${key}-${label}`} className="full" type="text" defaultValue={value} list={list}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        onBlur={(e) => { const v = e.target.value.trim(); if (v !== value) ed.edit(() => set(v)); }} />
    </>;
    if (mk.kind === "nivel") {
      ro.push(["Rótulo", levelText(mk, ed.model.elev)], ["Cota del nivel", fmtElev(ed.model.elev)]);
      body = <>
        {textField("Prefijo", mk.label, (v) => { mk.label = v; }, "level-tags")}
        <NumberField id={`${key}-dz`} label="Desnivel (m)" value={mk.dz ?? 0} min={-99} onCommit={(v) => ed.edit(() => { mk.dz = v; })} />
        <p className="hint">Desnivel sobre la cota del nivel: -0.15 en un patio, -0.02 en un baño.</p>
        <datalist id="level-tags">{LEVEL_TAGS.map(([t]) => <option key={t} value={t} />)}</datalist>
      </>;
    } else if (mk.kind === "detalle") {
      ro.push(["Radio de la zona", fmtLen(mk.r ?? 0)]);
      body = <>
        {textField("Número", mk.label, (v) => { mk.label = v || mk.label; })}
        {textField("Lámina", mk.sheet ?? "", (v) => { mk.sheet = v; ed.defaults.detailSheet = v; })}
        <NumberField id={`${key}-r`} label="Radio (m)" value={mk.r ?? 0.5} min={0.1} onCommit={(v) => ed.edit(() => { mk.r = v; })} />
        <p className="hint">El globo lleva el número del detalle arriba y la lámina donde está dibujado abajo.</p>
      </>;
    } else if (mk.kind === "nube") {
      ro.push(["Tamaño", `${fmtLen(Math.abs(mk.x - (mk.ax ?? mk.x)))} × ${fmtLen(Math.abs(mk.y - (mk.ay ?? mk.y)))}`]);
      const rv = (ed.project.info.revisions ?? []).find((r) => r.no === mk.label);
      if (rv) ro.push(["Fecha", rv.date], ["Cambio", rv.desc]);
      body = <>
        {textField("Revisión", mk.label, (v) => { mk.label = v || mk.label; })}
        <p className="hint">{rv ? "La revisión está en la tabla del cajetín." : "Esta revisión no está en la tabla: agrégala en Láminas › Revisiones."}</p>
      </>;
    } else body = textField("Texto", mk.label, (v) => { mk.label = v || mk.label; });
  } else if (sel && o && sel.type === "fixture") {
    const f = o as Model["fixtures"][number], d = mepDef(f.kind);
    title = d.label;
    ro.push(["Disciplina", d.disc === "elec" ? "Electricidad" : "Plomería"]);
    body = <>
      <label htmlFor={`${key}-k`}>Tipo</label>
      <select id={`${key}-k`} value={f.kind} onChange={(e) => ed.edit(() => { f.kind = e.target.value; f.h = mepDef(f.kind).h; f.circuit = mepDef(f.kind).circuit; })}>
        {mepOf(d.disc).map((x) => <option key={x.kind} value={x.kind}>{x.label}</option>)}
      </select>
      {d.disc === "elec" && f.kind !== "cuadro" && <>
        <label htmlFor={`${key}-c`}>Circuito</label>
        <select id={`${key}-c`} value={f.circuit} onChange={(e) => ed.edit(() => { f.circuit = e.target.value; })}>
          {Object.entries(CIRCUITS).map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
        </select>
      </>}
      <NumberField id={`${key}-h`} label="Altura de montaje (m)" value={f.h} min={0} onCommit={(v) => ed.edit(() => { f.h = v; })} />
      <NumberField id={`${key}-r`} label="Giro (°)" value={f.rot} min={0} step={15} digits={0} onCommit={(v) => ed.edit(() => { f.rot = v % 360; })} />
    </>;
  } else if (sel && o && sel.type === "run") {
    const r = o as Model["runs"][number];
    title = systemDef(r.system).label;
    ro.push(["Longitud", `${fmtLen(runLength(r))}`], ["Tramos", String(r.pts.length - 1)]);
    body = <>
      <label htmlFor={`${key}-s`}>Red</label>
      <select id={`${key}-s`} value={r.system} onChange={(e) => ed.edit(() => { r.system = e.target.value as RunSystem; })}>
        {SYSTEMS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
      </select>
    </>;
  } else if (sel && o && sel.type === "line") {
    const l = o as Model["lines"][number];
    title = "Línea";
    ro.push(["Longitud", `${fmtLen(Math.hypot(l.x2 - l.x1, l.y2 - l.y1))}`]);
  } else if (sel && o && sel.type === "underlay") {
    const u = o as Model["underlays"][number];
    title = "Calco";
    ro.push(["Imagen", u.name], ["Tamaño", `${fmtLen(u.w)} × ${fmtLen(u.h)}`]);
    body = <>
      <label htmlFor={`${key}-op`}>Opacidad</label>
      <input id={`${key}-op`} type="range" min={0.1} max={1} step={0.05} value={u.opacity}
        onChange={(e) => { u.opacity = +e.target.value; ed.touch(); }} />
      <NumberField id={`${key}-w`} label="Ancho (m)" value={u.w} onCommit={(v) => ed.edit(() => { u.h *= v / u.w; u.w = v; })} />
    </>;
  } else if (sel && o && sel.type === "hatch") {
    const h = o as Model["hatches"][number], lib = hatchPattern(h.pattern);
    title = "Sombreado";
    ro.push(["Superficie", `${fmtArea(hatchArea(h.loops))}`]);
    if (h.loops.length > 1) ro.push(["Islas", String(h.loops.length - 1)]);
    if (h.name) ro.push(["Trama de origen", h.name]);
    body = <>
      <PatternField id={`${key}-p`} value={h.pattern} imported={h.lines?.length ? h.name ?? "" : undefined} onChange={(v) => ed.edit(() => { h.pattern = v; })} />
      {lib && !lib.solid && <>
        <NumberField id={`${key}-s`} label="Escala" value={h.scale} min={0.05} step={0.1} onCommit={(v) => ed.edit(() => { h.scale = v; })} />
        <NumberField id={`${key}-a`} label="Giro (°)" value={h.angle} min={-360} step={15} digits={0} onCommit={(v) => ed.edit(() => { h.angle = v % 360; })} />
      </>}
    </>;
  } else if (sel && o && sel.type === "dim") {
    title = "Cota alineada";
    ro.push(["Valor", `${fmtLen(dimGeom(o as Model["dims"][number]).L)}`]);
  } else if (n > 1) {
    title = `${n} elementos seleccionados`;
    for (const [t, label] of Object.entries(TYPE_LABEL)) {
      const c = ed.sels.filter((x) => x.type === t).length;
      if (c) ro.push([label, String(c)]);
    }
    const walls = ed.sels.filter((x) => x.type === "wall").map((x) => x.id);
    const roofs = ed.sels.filter((x) => x.type === "roof").map((x) => x.id);
    const opsOf = (k: "door" | "window") => ed.sels.filter((x) => x.type === "opening" && ed.model.openings.find((o) => o.id === x.id)?.kind === k).map((x) => x.id);
    const doors = opsOf("door"), wins = opsOf("window");
    if (walls.length || roofs.length || doors.length || wins.length) body = <>
      {doors.length > 0 && <OpeningStylePicker label={`Tipo de ${doors.length > 1 ? `las ${doors.length} puertas` : "la puerta"}`} list={DOOR_STYLES} onChange={(id) => ed.setOpeningStyle(doors, id)} />}
      {wins.length > 0 && <OpeningStylePicker label={`Tipo de ${wins.length > 1 ? `las ${wins.length} ventanas` : "la ventana"}`} list={WINDOW_STYLES} onChange={(id) => ed.setOpeningStyle(wins, id)} />}
      {walls.length > 0 && <>
        <WallTypeField id="multi-ty" label={`Tipo de los ${walls.length} muros`} value="" onChange={(t) => ed.setWallType(walls, t)} />
        <FinishPicker label={`Revestimiento de ${walls.length > 1 ? `los ${walls.length} muros` : "1 muro"}`} list={SIDINGS} value={undefined} none="—" multi onChange={(f) => ed.setFinish(walls, f)} />
      </>}
      {roofs.length > 0 && <FinishPicker label={`Material de ${roofs.length > 1 ? `las ${roofs.length} cubiertas` : "la cubierta"}`} list={ROOFINGS} value={undefined} none="—" multi onChange={(f) => ed.setFinish(roofs, f, "roof")} />}
    </>;
  } else {
    body = <>
      <WallTypeField id="def-ty" value={d.wallType} onChange={(t) => { d.wallType = t; if (t !== GENERIC) d.thick = wallType(t).thick; ed.emit(); }} />
      {d.wallType === GENERIC && <NumberField id="def-t" label="Espesor muro" len value={d.thick} onCommit={(v) => { d.thick = v; ed.emit(); }} />}
      <NumberField id="def-h" label="Altura muro" len value={d.height} onCommit={(v) => { d.height = v; ed.emit(); }} />
      {ed.tool !== "window" && <OpeningStylePicker label="Puerta nueva" list={DOOR_STYLES} value={d.doorStyle} onChange={(id) => ed.setDefaultStyle("door", id)} />}
      <NumberField id="def-dw" label="Ancho puerta" len value={d.doorW} onCommit={(v) => { d.doorW = v; ed.emit(); }} />
      {ed.tool !== "door" && <OpeningStylePicker label="Ventana nueva" list={WINDOW_STYLES} value={d.winStyle} onChange={(id) => ed.setDefaultStyle("window", id)} />}
      <NumberField id="def-ww" label="Ancho ventana" len value={d.winW} onCommit={(v) => { d.winW = v; ed.emit(); }} />
      <NumberField id="def-s" label="Antepecho" len value={d.sill} onCommit={(v) => { d.sill = v; ed.emit(); }} />
      <NumberField id="def-sl" label="Espesor losa" len value={d.slabThick} onCommit={(v) => { d.slabThick = v; ed.emit(); }} />
      <RoofKindField id="def-rk" value={d.roofKind} onChange={(k) => { d.roofKind = k; ed.emit(); }} />
      <RoofOrientField id="def-ro" kind={d.roofKind} dir={d.roofDir} drain={d.roofDrain} onDir={(v) => { d.roofDir = v; ed.emit(); }} onDrain={(v) => { d.roofDrain = v; ed.emit(); }} />
      <NumberField id="def-rp" label="Pendiente (°)" value={d.pitch} min={1} step={1} digits={0} onCommit={(v) => { d.pitch = Math.min(75, v); ed.emit(); }} />
      <NumberField id="def-tx" label="Altura texto" len value={d.textSize} min={0.02} onCommit={(v) => { d.textSize = v; ed.emit(); }} />
      <label htmlFor="def-dk">Buhardilla nueva</label>
      <select id="def-dk" value={d.dormerKind} onChange={(e) => { d.dormerKind = e.target.value as Dormer["kind"]; ed.emit(); }}>
        <option value="gable">A dos aguas</option>
        <option value="shed">De un agua</option>
      </select>
      <NumberField id="def-dw2" label="Ancho buhardilla" len value={d.dormerW} min={0.6} onCommit={(v) => { d.dormerW = v; ed.emit(); }} />
      <NumberField id="def-sw" label="Ancho escalera" len value={d.stairW} onCommit={(v) => { d.stairW = v; ed.emit(); }} />
    </>;
  }

  return (
    <div key={key}>
      <p className="kind">{title}</p>
      <div className="props">
        {ro.map(([k, v]) => <Fragment key={k}><label>{k}</label><span className="ro">{v}</span></Fragment>)}
        {body}
        {n > 0 && ed.sels.some((x) => x.type !== "opening") && (
          <div className="full" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {([["move", "Mover"], ["copy", "Copiar"], ["rotate", "Girar"], ["mirror", "Simetría"], ["scale", "Escala"], ["array", "Matriz"]] as const).map(([t, label]) => (
              <button key={t} className="btn" style={{ flex: "1 0 30%" }} onClick={() => { ed.setTool(t); onFocusCommand(); }}>{label}</button>
            ))}
          </div>
        )}
        {n > 0 && ed.project.levels.length > 1 && <LevelTransfer ed={ed} />}
        {ed.sels.some((x) => x.type === "line") && (
          <button className="btn full" onClick={() => ed.linesToWalls()}>Convertir líneas en muros</button>
        )}
        {ed.sels.some((x) => x.type === "underlay" || x.type === "line") && (
          <button className="btn full" onClick={() => { ed.setTool("calibrate"); onFocusCommand(); }}
            title="Marca dos puntos de una medida conocida y escribe cuánto mide (comando CAL)">Calibrar escala</button>
        )}
        {n > 0 && <button className="btn full" onClick={() => ed.deleteSel()}>{n > 1 ? `Borrar ${n} elementos` : "Borrar elemento"}</button>}
      </div>
    </div>
  );
}

/** Pasa la selección a otro nivel, copiándola o moviéndola, en el mismo sitio en planta. */
function LevelTransfer({ ed }: { ed: Editor }) {
  const others = ed.project.levels.map((l, i) => ({ l, i })).filter(({ l }) => l !== ed.model);
  const [to, setTo] = useState(others[others.length - 1]?.i ?? 0);
  const target = others.some((o) => o.i === to) ? to : others[0].i;
  return (
    <div className="full lvxfer">
      <label htmlFor="lv-to">Pasar a</label>
      <select id="lv-to" value={target} onChange={(e) => setTo(Number(e.target.value))}>
        {others.map(({ l, i }) => <option key={i} value={i}>{l.name} ({fmtElev(l.elev)})</option>)}
      </select>
      <button className="btn" onClick={() => ed.transferSel(target, false)} title="Deja una copia en el otro nivel, en el mismo sitio en planta">Copiar</button>
      <button className="btn" onClick={() => ed.transferSel(target, true)} title="Lo quita de este nivel y lo pone en el otro, en el mismo sitio en planta">Mover</button>
    </div>
  );
}

function Levels({ ed }: { ed: Editor }) {
  const levels = ed.project.levels, cur = ed.model;
  return (
    <section>
      <h2>Niveles</h2>
      <div className="levels" role="radiogroup" aria-label="Nivel activo">
        {[...levels].map((l, i) => ({ l, i })).reverse().map(({ l, i }) => (
          <button key={i} role="radio" aria-checked={i === ed.active} className="level" onClick={() => ed.setActiveLevel(i)}>
            <span>{l.name}</span><span className="n">{fmtElev(l.elev)}</span>
          </button>
        ))}
      </div>
      <div className="props" key={`lv-${ed.active}-${levels.length}`}>
        <label htmlFor="lv-name">Nombre</label>
        <input id="lv-name" key={`${ed.active}-${cur.name}`} type="text" defaultValue={cur.name}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== cur.name) ed.renameLevel(v); }} />
        <NumberField id="lv-elev" label="Cota (m)" value={cur.elev} onCommit={(v) => ed.setLevelElevation(v)} />
        {imperial() ? <div className="full finpick">
          <label>Cimentación: <b>{foundationType(ed.project).name}</b></label>
          <div className="fingrid fdn" role="radiogroup" aria-label="Cimentación">
            {FOUNDATIONS.map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={foundationType(ed.project).id === f.id} className={foundationType(ed.project).id === f.id ? "on" : ""} title={f.name} onClick={() => ed.setFoundation(f.id)}>
                <FoundationIcon id={f.id} />
              </button>
            ))}
          </div>
        </div> : <p className="full hint">Cimentación: zapatas corridas de concreto armado con cadena de desplante (lámina de cimentación EST).</p>}
        <TerrainFields ed={ed} />
        <div className="full" style={{ display: "flex", gap: 6 }}>
          <button className="btn" style={{ flex: 1 }} onClick={() => ed.addLevel(false)} title="Nivel vacío encima, con el de abajo en gris como referencia">Nuevo nivel</button>
          <button className="btn" style={{ flex: 1 }} onClick={() => ed.addLevel(true)} title="Copia todo el nivel activo (muros, huecos, losas, escaleras, muebles, instalaciones y anotaciones) encima; la cubierta sube a la copia">Duplicar todo</button>
        </div>
        <button className="btn full" onClick={() => ed.addLevel("struct")} title="Copia encima solo muros, puertas, ventanas, columnas, losas, escaleras, espacios y cotas: lo que se repite de una planta a otra">Duplicar solo muros y huecos</button>
        {levels.length > 1 && <button className="btn full" onClick={() => ed.deleteLevel()}>Borrar nivel</button>}
      </div>
    </section>
  );
}

function TurnField({ value, onChange }: { value: 1 | -1; onChange: (v: 1 | -1) => void }) {
  return <>
    <label>Gira hacia</label>
    <div className="seg" role="radiogroup" aria-label="Hacia dónde gira">
      {([[-1, "Izquierda"], [1, "Derecha"]] as const).map(([v, l]) => <button key={v} className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  </>;
}

function StairTools({ ed }: { ed: Editor }) {
  const d = ed.defaults, t = STAIR_TYPES.find((x) => x.id === d.stairKind)!;
  return (
    <section>
      <h2>Escaleras</h2>
      <div className="catalog" role="radiogroup" aria-label="Tipo de escalera">
        {STAIR_TYPES.map((x) => (
          <button key={x.id} role="radio" aria-checked={d.stairKind === x.id} className="cat"
            onClick={() => { d.stairKind = x.id; ed.emit(); }}>
            <svg className="stairchip" viewBox="0 0 24 24" aria-hidden="true"><path d={STAIR_ICON[x.id]} /></svg>{x.name}
          </button>
        ))}
      </div>
      <div className="props">
        {d.stairKind !== "recta" && d.stairKind !== "descanso" && <TurnField value={d.stairTurn} onChange={(v) => { d.stairTurn = v; ed.emit(); }} />}
        {d.stairKind !== "caracol" && <NumberField id="st-w" label="Ancho" len value={d.stairW} min={0.6} onCommit={(v) => { d.stairW = v; ed.emit(); }} />}
      </div>
      <p className="hint">{t.hint}</p>
    </section>
  );
}

/** Con la herramienta de símbolos: nivel en planta, llamada de detalle o nota con flecha. */
function MarkTools({ ed }: { ed: Editor }) {
  const d = ed.defaults, k = MARK_KINDS.find((x) => x.id === d.markKind)!;
  return (
    <section>
      <h2>Símbolos</h2>
      <div className="catalog" role="radiogroup" aria-label="Símbolo">
        {MARK_KINDS.map((x) => (
          <button key={x.id} role="radio" aria-checked={d.markKind === x.id} className="cat" onClick={() => ed.pickMark(x.id)}>
            <svg className="stairchip" viewBox="0 0 24 24" aria-hidden="true"><path d={MARK_ICON[x.id]} /></svg>{x.name}
          </button>
        ))}
      </div>
      {d.markKind === "nivel" && <div className="props">
        <label htmlFor="mk-tag" className="full">Prefijo</label>
        <select id="mk-tag" className="full" value={LEVEL_TAGS.some(([t]) => t === d.markLabel) ? d.markLabel : ""} onChange={(e) => { d.markLabel = e.target.value; ed.emit(); }}>
          {LEVEL_TAGS.map(([t, n]) => <option key={t} value={t}>{t} · {n}</option>)}
        </select>
      </div>}
      {d.markKind === "detalle" && <div className="props">
        <label htmlFor="mk-sheet" className="full">Lámina del detalle</label>
        <input id="mk-sheet" className="full" type="text" placeholder="p. ej. ARQ-05" defaultValue={d.detailSheet}
          onBlur={(e) => { d.detailSheet = e.target.value.trim(); ed.emit(); }} />
      </div>}
      <p className="hint">{k.hint}</p>
      <p className="hint">Comandos: NV nivel, LD llamada de detalle, NT nota, NB nube de revisión. En cortes y fachadas los niveles salen solos.</p>
    </section>
  );
}

const MARK_ICON = {
  nivel: "M2 8h20v8H2zM5 12h14",
  detalle: "M14 13a7 7 0 1 1 0.01 0M7 13h14M2 3l6 4",
  nota: "M3 20l9-9h9M3 20l1-4M3 20l4-1",
  nube: "M4 8a2 2 0 0 1 4-1a2 2 0 0 1 4 0a2 2 0 0 1 4 0a2 2 0 0 1 3 3a2 2 0 0 1 0 4a2 2 0 0 1-3 3a2 2 0 0 1-4 0a2 2 0 0 1-4 0a2 2 0 0 1-4-1a2 2 0 0 1 0-4a2 2 0 0 1 0-4z",
} as const;

/** Iconos de planta de cada tipo de escalera. */
const STAIR_ICON: Record<StairKind, string> = {
  recta: "M8 2h8v20H8zM8 6h8M8 10h8M8 14h8M8 18h8",
  descanso: "M8 1h8v22H8zM8 4h8M8 7h8M8 10h8M8 14h8M8 17h8M8 20h8",
  L: "M3 15h12v6H3zM15 3h6v18h-6zM6 15v6M9 15v6M12 15v6M15 6h6M15 9h6M15 12h6",
  U: "M3 3h8v18H3zM13 3h8v18h-8zM3 15h8M3 11h8M3 7h8M13 15h8M13 11h8M13 7h8",
  caracol: "M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20M12 12L12 2M12 12l7 -7M12 12h10M12 12l7 7M12 12v10M12 12l-7 7",
};

function DeckTools({ ed }: { ed: Editor }) {
  return (
    <section>
      <h2>Decks y porches</h2>
      <div className="catalog" role="radiogroup" aria-label="Tipo de deck o porche">
        {DECK_TYPES.map((t) => (
          <button key={t.id} role="radio" aria-checked={ed.defaults.deckKind === t.id} className="cat" title={t.en}
            onClick={() => { ed.defaults.deckKind = t.id; ed.emit(); }}>
            <span className="deckchip" style={{ background: t.color }} />{t.name}<small>{t.en}</small>
          </button>
        ))}
      </div>
      <p className="hint">Clic en dos esquinas opuestas. Si un lado toca la casa lleva ledger y los escalones salen del lado contrario.</p>
    </section>
  );
}

function Catalog({ ed }: { ed: Editor }) {
  // grupo abierto: el de la pieza elegida, hasta que se cambie de pestaña
  const [cat, setCat] = useState(() => furnitureDef(ed.defaults.furnKind).cat);
  return (
    <section>
      <h2>Mobiliario y entorno</h2>
      <div className="cattabs" role="tablist" aria-label="Grupo del catálogo">
        {FURNITURE_CATS.map((c) => <button key={c} role="tab" aria-selected={c === cat} className={c === cat ? "on" : ""} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="catalog" role="radiogroup" aria-label="Pieza a colocar">
        {FURNITURE.filter((f) => f.cat === cat).map((f) => (
          <button key={f.kind} role="radio" aria-checked={ed.defaults.furnKind === f.kind} className="cat furn-cat" onClick={() => ed.pickFurniture(f.kind)}>
            <FurnitureIcon kind={f.kind} /><span>{f.label}<small>{fmtDim(f.w)} × {fmtDim(f.d)}</small></span>
          </button>
        ))}
      </div>
      <p className="hint">Clic en la planta para colocar. <b>R</b> y Enter gira 90° (ahora {ed.defaults.furnRot}°).</p>
    </section>
  );
}

/** Miniatura en planta de una pieza del catálogo. */
function FurnitureIcon({ kind, size = 34 }: { kind: string; size?: number }) {
  const d = furnitureDef(kind), m = Math.max(d.w, d.d) / 2 * 1.08;
  return (
    <svg width={size} height={size} viewBox={`${-m} ${-m} ${2 * m} ${2 * m}`} aria-hidden="true" className="sym">
      {d.draw().map((k, i) => {
        const pts = k.pts.map((q) => `${q.x},${q.y}`).join(" ");
        const st = { stroke: "currentColor", strokeWidth: m / 22, fill: "none", strokeDasharray: k.dash ? `${m / 8} ${m / 14}` : undefined };
        return k.closed ? <polygon key={i} points={pts} {...st} /> : <polyline key={i} points={pts} {...st} />;
      })}
    </svg>
  );
}

/** Nombre en EE.UU. de lo que cambia de un país a otro. */
export const MEP_EN: Record<string, string> = {
  luz: "Ceiling light", aplique: "Wall sconce", interruptor: "Single-pole switch", conmutador: "3-way switch",
  enchufe: "Duplex receptacle 15/20 A", "enchufe-fuerza": "240 V receptacle (range / dryer)", cuadro: "Main panel 200 A",
  acometida: "Service entrance & meter", "toma-af": "Cold water outlet", "toma-ac": "Hot water outlet", desague: "Fixture drain",
  sumidero: "Floor drain", bajante: "Stack & vent (VTR)", llave: "Shut-off valve", contador: "Water meter",
  registro: "Cleanout", tinaco: "Roof water tank", termo: "Water heater 50 gal",
};

function MepCatalog({ ed }: { ed: Editor }) {
  const disc: Discipline = mepDef(ed.defaults.mepKind).disc;
  return (
    <section>
      <h2>{disc === "elec" ? "Electricidad" : "Plomería"}</h2>
      <div className="catalog" role="radiogroup" aria-label="Elemento a colocar">
        {mepOf(disc).filter((f) => !(imperial() && f.kind === "tinaco")).map((f) => (
          <button key={f.kind} role="radio" aria-checked={ed.defaults.mepKind === f.kind} className="cat sym-cat" onClick={() => ed.pickFixture(f.kind)}>
            <SymbolIcon kind={f.kind} /><span>{(imperial() && MEP_EN[f.kind]) || f.label}<small>{f.circuit ? `${f.circuit} · ` : ""}h {fmtLen(f.h)}</small></span>
          </button>
        ))}
      </div>
      <div className="props" style={{ marginTop: 8 }}>
        {disc === "elec"
          ? <button className="btn full" onClick={() => ed.placeRoomLights()}>Punto de luz en cada habitación</button>
          : <button className="btn full" onClick={() => ed.placeSanitaryPoints()}>Tomas y desagües en los aparatos sanitarios</button>}
        <button className="btn full" onClick={() => ed.routeDiscipline(disc)}
          title={disc === "elec" ? "Un recorrido por circuito desde el cuadro general" : "Agua fría desde la llave de paso, caliente desde el termo y desagües a la bajante"}>
          {disc === "elec" ? "Trazar circuitos desde el cuadro" : "Trazar tuberías automáticamente"}
        </button>
      </div>
      <p className="hint">Los enchufes, interruptores y apliques se pegan al muro más cercano. Fuera de un muro, <b>R</b> y Enter gira 90°.</p>
    </section>
  );
}

function RunCatalog({ ed }: { ed: Editor }) {
  return (
    <section>
      <h2>Tubería</h2>
      <div className="catalog" role="radiogroup" aria-label="Red">
        {SYSTEMS.map((x) => (
          <button key={x.id} role="radio" aria-checked={ed.defaults.runSys === x.id} className="cat sym-cat" onClick={() => ed.pickSystem(x.id)}>
            <SystemIcon sys={x.id} /><span>{x.label}</span>
          </button>
        ))}
      </div>
      <p className="hint">Clic en cada vértice; se engancha a los puntos de las instalaciones. Enter o Esc termina el recorrido.</p>
    </section>
  );
}

/** Con la herramienta Sombreado: trama, escala y cómo se elige la zona. */
function HatchTools({ ed }: { ed: Editor }) {
  const d = ed.defaults;
  return (
    <section>
      <h2>Sombreado</h2>
      <div className="catalog" role="radiogroup" aria-label="Trama">
        {HATCH_PATTERNS.map((p) => (
          <button key={p.id} role="radio" aria-checked={d.hatchPattern === p.id} className="cat sym-cat" onClick={() => { d.hatchPattern = p.id; ed.emit(); }}>
            <HatchSwatch pattern={p.id} /><span>{p.label}<small>{p.acad}</small></span>
          </button>
        ))}
      </div>
      <div className="props" style={{ marginTop: 8 }}>
        <NumberField id="hat-s" label="Escala" value={d.hatchScale} min={0.05} step={0.1} onCommit={(v) => { d.hatchScale = v; ed.emit(); }} />
        <NumberField id="hat-a" label="Giro (°)" value={d.hatchAngle} min={-360} step={15} digits={0} onCommit={(v) => { d.hatchAngle = v % 360; ed.emit(); }} />
        <label className="check full">
          <input type="checkbox" checked={d.hatchMode === "room"} onChange={(e) => { d.hatchMode = e.target.checked ? "room" : "poly"; ed.emit(); }} />
          Clic dentro de una habitación la sombrea entera
        </label>
      </div>
      <p className="hint">{d.hatchMode === "room" ? "Clic dentro de una habitación cerrada, o fuera de ellas para dibujar un contorno." : "Dibuja el contorno vértice a vértice."} Enter o clic en el primer vértice cierra el contorno.</p>
    </section>
  );
}

/** Con la herramienta Cota: acotado automático de las fachadas (comando AC). */
function DimTools({ ed }: { ed: Editor }) {
  const auto = ed.model.dims.filter((d) => d.auto).length;
  return (
    <section>
      <h2>Cotas</h2>
      <p className="hint">Clic en dos puntos y un tercero para separar la cota del dibujo.</p>
      <label className="check"><input type="checkbox" checked={ed.liveDims} onChange={(e) => ed.setLiveDims(e.target.checked)} /> Cotas de fachada automáticas al dibujar</label>
      <label className="check"><input type="checkbox" checked={ed.innerDims} disabled={!ed.liveDims} onChange={(e) => ed.setInnerDims(e.target.checked)} /> Cotas interiores de cada habitación</label>
      <button className="btn primary wide" onClick={() => ed.autoDimension()} title="Comando AC">
        {auto ? "Rehacer cotas de fachada" : "Acotar fachadas"}
      </button>
      {auto > 0 && <button className="btn wide" onClick={() => ed.clearAutoDims()}>Quitar cotas automáticas ({auto})</button>}
      <p className="hint">Pone tres cadenas por fachada (huecos, muros que acometen y total, a cara exterior) y el ancho y el largo libres de cada habitación. Los cortes y las fachadas de las láminas se acotan solos.</p>
    </section>
  );
}

export function Sidebar({ ed, onFocusCommand, onClose }: { ed: Editor; onFocusCommand: () => void; onClose?: () => void }) {
  const counts = ed.layerCounts(), s = ed.stats();
  return (
    <aside className="side" aria-label="Capas y propiedades">
      {onClose && <button className="btn sideclose" onClick={onClose}>Cerrar</button>}
      {ed.tool === "deck" && <DeckTools ed={ed} />}
      {ed.tool === "stair" && <StairTools ed={ed} />}
      {ed.tool === "mark" && <MarkTools ed={ed} />}
      {ed.tool === "column" && <section>
        <h2>Columnas</h2>
        <NumberField id="col-w" label="Sección (m)" value={ed.defaults.colW} min={0.15} onCommit={(v) => { ed.defaults.colW = v; ed.emit(); }} />
        <p className="hint">Clic en el centro de cada columna. Cada una lleva su zapata aislada y sus trabes en las láminas estructurales.</p>
      </section>}
      {ed.tool === "furniture" && <Catalog ed={ed} />}
      {ed.tool === "fixture" && <MepCatalog ed={ed} />}
      {ed.tool === "run" && <RunCatalog ed={ed} />}
      {ed.tool === "dim" && <DimTools ed={ed} />}
      {ed.tool === "hatch" && <HatchTools ed={ed} />}
      <Levels ed={ed} />
      <section>
        <h2>Capas</h2>
        {LAYERS.map((L) => (
          <label key={L.id} className="layer">
            <input type="checkbox" checked={ed.vis[L.id]} onChange={(e) => ed.setLayer(L.id, e.target.checked)} />
            <span className="sw" style={{ background: `var(${L.tok})` }} />
            <span>{L.label}</span>
            <span className="n">{counts[L.id]}</span>
          </label>
        ))}
      </section>
      <section>
        <h2>Propiedades</h2>
        <Properties ed={ed} onFocusCommand={onFocusCommand} />
      </section>
      <section>
        <h2>Resumen</h2>
        <dl className="stats">
          <dt>Muros</dt><dd>{fmtLen(s.wallLength)}</dd>
          <dt>Superficie de muro neta</dt><dd>{fmtArea(s.wallArea)}</dd>
          <dt>Puertas / ventanas</dt><dd>{s.doors} / {s.windows}</dd>
          <dt>Superficie útil</dt><dd>{fmtArea(s.usefulArea)}</dd>
        </dl>
      </section>
      <p className="hint">
        Escribe comandos como en AutoCAD: <b>M</b> muro, <b>P</b> puerta, <b>V</b> ventana, <b>L</b> línea, <b>C</b> cota, <b>AC</b> acotar fachadas,{" "}
        <b>H</b> habitación, <b>LO</b> losa, <b>SB</b> sombreado, <b>CU</b> cubierta, <b>ES</b> escalera, <b>MB</b> mobiliario, <b>EL</b> electricidad, <b>PL</b> plomería, <b>TU</b> tubería, <b>MO</b> mover, <b>CO</b> copiar, <b>SI</b> simetría, <b>TR</b> recortar, <b>AL</b> alargar, <b>DE</b> desfase, <b>CAL</b> calibrar un calco. Mientras dibujas, teclea una longitud (p. ej. <b>4.5</b>) y Enter.
        Selecciona un muro y arrastra sus cuadros azules para estirarlo. Arrastra sobre el vacío para seleccionar con ventana (Mayús o Ctrl suma a la selección). Rueda para zoom; arrastra con el botón derecho, la rueda o Espacio para desplazar. F8 orto, F3 referencias.
      </p>
    </aside>
  );
}

const DOWNHILL = [["N", 0], ["NE", 45], ["E", 90], ["SE", 135], ["S", 180], ["SO", 225], ["O", 270], ["NO", 315]] as const;

/** Terreno con pendiente: porcentaje, hacia dónde baja, margen de la plataforma y curvas de nivel. */
function TerrainFields({ ed }: { ed: Editor }) {
  const t = { ...DEFAULT_TERRAIN, ...ed.project.terrain }, tm = terrainModel(ed.project);
  const ws = tm ? retainingWalls(tm) : [], e = tm ? earthwork(tm) : null;
  return <>
    <NumberField id="ter-slope" min={0} step={1} digits={1} label="Pendiente terreno (%)" value={t.slope} onCommit={(v) => ed.setTerrain({ slope: Math.max(0, Math.min(60, v)) })} />
    {t.slope > 0 && <>
      <label htmlFor="ter-dir">Baja hacia</label>
      <select id="ter-dir" value={t.dir} onChange={(e) => ed.setTerrain({ dir: +e.target.value })}>
        {DOWNHILL.map(([n, a]) => <option key={a} value={a}>{n}</option>)}
      </select>
      <NumberField id="ter-pad" min={0} label="Plataforma (m)" value={t.pad} onCommit={(v) => ed.setTerrain({ pad: Math.max(0, Math.min(20, v)) })} />
      <NumberField id="ter-step" label="Curvas cada (m)" value={t.step} onCommit={(v) => ed.setTerrain({ step: Math.max(0.1, Math.min(5, v)) })} />
      {tm && <p className="hint full">{ws.length ? `Muros de contención: ${ws.map((w) => `${w.side} ${fmtLen(w.max)}`).join(", ")}.` : "Sin muros de contención."} Corte {e!.cut.toFixed(1)} m³ · relleno {e!.fill.toFixed(1)} m³.</p>}
    </>}
  </>;
}
