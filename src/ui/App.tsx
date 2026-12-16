import { saveFile } from "./saveFile";
import { projectFileName } from "../core/projectFile";
import { TemplateDialog } from "./TemplateDialog";
import { ReviewPanel } from "./ReviewPanel";
import { Presentation } from "./Presentation";
import { DocDialog } from "./DocDialog";
import { memoria } from "../core/memoria";
import { VersionsDialog } from "./VersionsDialog";
import { setUiEnglish } from "./i18n";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Editor, type Tool } from "../editor/Editor";
import { mepDef, type Discipline } from "../core/mep";
import { CommandLine } from "./CommandLine";
import { ExportDialog, type ExportFormat } from "./ExportDialog";
import { ImportPdfDialog } from "./ImportPdfDialog";
import { importKind, readDwg, readImage } from "../editor/fileImport";
import { PlanView } from "./PlanView";
import { BudgetView } from "./BudgetView";
import { SheetView } from "./SheetView";
import { Sidebar } from "./Sidebar";
import { View3D, type View3DHandle } from "./View3D";
import { framing, framingTakeoff, MEMBER_COLOR, type MemberKind } from "../core/framing";
import { FT, imperial } from "../core/units";
import { useInstall, useLaunchFiles } from "./pwa";

type ViewMode = "plan" | "split" | "3d" | "sheet" | "budget";

const TOOLS: { tool: Tool; label: string; key: string; icon: JSX.Element; disc?: Discipline }[] = [
  { tool: "select", label: "Seleccionar", key: "S", icon: <path d="M3 2l9 5-4 1.2L6.5 13z" /> },
  { tool: "wall", label: "Muro", key: "M", icon: <rect x="1.5" y="6" width="13" height="4" /> },
  { tool: "arcwall", label: "Muro curvo (inicio, fin y un punto del arco)", key: "MC", icon: <path d="M1.5 13a6.5 6.5 0 0 1 13 0M4.5 13a3.5 3.5 0 0 1 7 0" /> },
  { tool: "door", label: "Puerta", key: "P", icon: <path d="M2 13h12M4 13V4M4 4a9 9 0 0 1 9 9" /> },
  { tool: "window", label: "Ventana", key: "V", icon: <><rect x="1.5" y="5.5" width="13" height="5" /><path d="M1.5 8h13" /></> },
  { tool: "line", label: "Línea", key: "L", icon: <path d="M2 14L14 2" /> },
  { tool: "dim", label: "Cota", key: "C", icon: <path d="M2 4v6M14 4v6M2 8h12M4 9.5l-2-1.5 2-1.5M12 6.5l2 1.5-2 1.5" /> },
  { tool: "measure", label: "Medir (distancia y área)", key: "MD", icon: <><path d="M1.5 10.5l9-9 4 4-9 9z" /><path d="M4 8l1.5 1.5M6 6l1 1M8 4l1.5 1.5" /></> },
  { tool: "room", label: "Habitación", key: "H", icon: <><rect x="2" y="2" width="12" height="12" /><path d="M5 7h6M5 10h4" /></> },
  { tool: "slab", label: "Losa", key: "LO", icon: <path d="M2 6l6-3 6 3-6 3zM2 6v3l6 3 6-3V6" /> },
  { tool: "hatch", label: "Sombreado", key: "SB", icon: <><rect x="2" y="2" width="12" height="12" /><path d="M2 8l6-6M2 14L14 2M8 14l6-6" /></> },
  { tool: "hole", label: "Hueco en losa", key: "HL", icon: <><path d="M2 5l6-3 6 3-6 3z" /><path d="M6 4.5l4 1.5M10 4.5l-4 1.5" /><path d="M2 5v3l6 3 6-3V5" /></> },
  { tool: "roof", label: "Cubierta", key: "CU", icon: <path d="M1.5 9L8 3.5 14.5 9M3.5 7.5V13h9V7.5" /> },
  { tool: "dormer", label: "Buhardilla (dormer)", key: "BU", icon: <path d="M1 12L8 5l7 7M5.5 9.5V6.5L7.5 4.5l2 2v3M6.5 9.5V7.5h2v2" /> },
  { tool: "stair", label: "Escalera", key: "ES", icon: <path d="M2 14h3v-3h3V8h3V5h3V2" /> },
  { tool: "column", label: "Columna", key: "CL", icon: <path d="M5 2h6v12H5zM5 2l6 12M11 2L5 14" /> },
  { tool: "deck", label: "Deck/Porche", key: "DK", icon: <path d="M2 9h12M2 9v5M14 9v5M2 12h12M4 9V4h8v5M3 4h10" /> },
  { tool: "furniture", label: "Mobiliario", key: "MB", icon: <path d="M4 2v12M4 8h8v6M12 8V5M2 14h2" /> },
  { tool: "section", label: "Sección", key: "SE", icon: <path d="M2 8h12M2 8v-4M14 8V4M2 4l-1 2M2 4l1 2M14 4l-1 2M14 4l1 2" strokeDasharray="0" /> },
  { tool: "text", label: "Texto", key: "TX", icon: <path d="M3 3h10M8 3v10M6 13h4" /> },
  { tool: "mark", label: "Nivel/Llamada", key: "NV", icon: <><rect x="1.5" y="2" width="9" height="4.5" /><circle cx="10.5" cy="11" r="3.5" /><path d="M7 11h7M2 14.5l3-3" /></> },
  { tool: "fixture", disc: "elec", label: "Electricidad", key: "EL", icon: <path d="M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z" /> },
  { tool: "fixture", disc: "plum", label: "Plomería", key: "PL", icon: <path d="M8 2C6 5 4.5 7 4.5 9.5a3.5 3.5 0 0 0 7 0C11.5 7 10 5 8 2z" /> },
  { tool: "run", label: "Tubería", key: "TU", icon: <path d="M2 4h6v8h6M2 4v0M14 12v0" /> },
  { tool: "trim", label: "Recortar", key: "TR", icon: <><path d="M2 8h12M8 2v12" /><path d="M10.5 5.5l3-3" strokeDasharray="1.5 1.5" /></> },
  { tool: "break", label: "Partir", key: "PA", icon: <><path d="M2 8h4.5M9.5 8H14" /><path d="M6.5 5.5v5M9.5 5.5v5" /></> },
  { tool: "extend", label: "Alargar", key: "AL", icon: <><path d="M13 2v12M2 8h7" /><path d="M9 8h4" strokeDasharray="1.5 1.5" /><path d="M7.5 6.5L9.5 8l-2 1.5" /></> },
  { tool: "offset", label: "Desfase", key: "DE", icon: <path d="M2 5h12M2 11h12" /> },
  { tool: "move", label: "Mover", key: "MO", icon: <path d="M8 1.5v13M1.5 8h13M8 1.5l-2 2M8 1.5l2 2M8 14.5l-2-2M8 14.5l2-2M1.5 8l2-2M1.5 8l2 2M14.5 8l-2-2M14.5 8l-2 2" /> },
  { tool: "copy", label: "Copiar", key: "CO", icon: <><rect x="2" y="2" width="8" height="8" /><rect x="6" y="6" width="8" height="8" /></> },
  { tool: "rotate", label: "Girar", key: "RO", icon: <><path d="M13 8a5 5 0 1 1-1.5-3.6" /><path d="M12 1.5v3h-3" /></> },
  { tool: "mirror", label: "Simetría", key: "SI", icon: <><path d="M8 1.5v13" strokeDasharray="2 1.5" /><path d="M6 4L2 12h4zM10 4l4 8h-4z" /></> },
  { tool: "scale", label: "Escala", key: "ESC", icon: <><rect x="2" y="8" width="6" height="6" /><path d="M2 8V2h12v12H8M9 7l4-4M10 3h3v3" /></> },
  { tool: "array", label: "Matriz", key: "MA", icon: <><rect x="2" y="2" width="4" height="4" /><rect x="10" y="2" width="4" height="4" /><rect x="2" y="10" width="4" height="4" /><rect x="10" y="10" width="4" height="4" /></> },
];

const CATALOG_TOOLS: Tool[] = ["furniture", "fixture", "run", "hatch", "mark"];
/** Herramientas de modificar, en su propio grupo de la barra. */
const EDIT_TOOLS: Tool[] = ["move", "copy", "rotate", "mirror", "scale", "array", "trim", "break", "extend", "offset"];

/** Descarga un texto como archivo. */
function download(name: string, text: string, type = "application/json") {
  void saveFile(name, text, type);
}

function storage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function useEditorVersion(ed: Editor) {
  return useSyncExternalStore(ed.subscribe, ed.getVersion);
}

const FRAME_LABEL: Record<MemberKind, string> = {
  footing: "Zapatas", foundation: "Muros de cimentación", pier: "Pilares", girder: "Vigas y columnas", slab: "Losa de sótano", sill: "Sill plates (P.T.)",
  rim: "Rim joists", floorJoist: "Floor joists", blocking: "Blocking", subfloor: "Subpiso",
  plate: "Plates (soleras)", stud: "Studs", header: "Headers", ceilingJoist: "Ceiling joists",
  rafter: "Rafters", collar: "Collar ties", ridge: "Ridge y hips", fascia: "Fascia", stringer: "Stringers (zancas)", tread: "Peldaños y descansos",
};

/** Leyenda de colores de la vista de estructura, con piezas y metros lineales por escuadría. */
function FramingLegend({ ed }: { ed: Editor }) {
  const v = ed.version;
  const rows = useMemo(() => framingTakeoff(framing(ed.project)), [ed, v]).sort((a, b) => Object.keys(FRAME_LABEL).indexOf(a.kind) - Object.keys(FRAME_LABEL).indexOf(b.kind) || a.size.localeCompare(b.size));
  return (
    <div className="framelegend">
      <b>Estructura de madera (predimensionado IRC)</b>
      <small>Clic en una fila para ocultar o mostrar ese tipo de pieza</small>
      <table><tbody>{rows.map((r) => {
        const off = ed.hiddenMembers.has(r.kind);
        return (
          <tr key={`${r.kind}${r.size}`} className={off ? "off" : ""} onClick={() => ed.toggleMember(r.kind)} title={off ? "Mostrar" : "Ocultar"}>
            <td><i style={{ background: MEMBER_COLOR[r.kind] }} /> {FRAME_LABEL[r.kind]}</td><td>{r.size}</td>
            <td className="r">{r.count} pzas</td><td className="r">{imperial() ? `${Math.round(r.length / FT)} ft` : `${r.length.toFixed(1)} m`}</td></tr>
        );
      })}</tbody></table>
    </div>
  );
}

export function App() {
  const ed = useMemo(() => { const e = new Editor(storage()); e.loadAids(); return e; }, []);
  useEditorVersion(ed);
  const [view, setView] = useState<ViewMode>(() => {
    try { return (localStorage.getItem("trazo-view") as ViewMode) || (innerWidth < 760 ? "plan" : "split"); } catch { return "split"; }
  });
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const cmdRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const exportImage = async () => {
    const b = view3d.current?.snapshot(3200);
    if (!b) { ed.log("No se pudo generar la imagen del 3D."); return; }
    const base = projectFileName(ed.project.info.name).replace(/\.trazo$/i, "");
    const r = await saveFile(`${base}-3D.png`, b, "image/png");
    if (r === "saved") ed.log(`Imagen del 3D guardada como ${base}-3D.png.`);
  };
  const save = () => { const f = ed.saveFile(); download(f.name, f.text); };
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  /** Abre un .trazo o importa un DXF, DWG, PDF o imagen, según la extensión. */
  const openAny = async (f: File) => {
    const kind = importKind(f.name);
    try {
      if (kind === "pdf") { setPdfFile(f); return; }
      if (kind === "dwg") {
        ed.log(`${f.name}: leyendo el DWG (la primera vez se descarga el lector, unos 9 MB)…`);
        ed.importSegments(await readDwg(await f.arrayBuffer()), f.name);
      } else if (kind === "image") {
        const img = await readImage(f);
        // sin escala conocida: 20 m de ancho, para calibrar después
        ed.addUnderlay(img.url, f.name, { w: img.w, h: img.h }, 20);
      } else if (kind === "dxf") ed.importDxf(await f.text(), f.name);
      else if (kind === "trazo") ed.openFile(await f.text(), f.name);
      else { ed.log(`${f.name}: formato no admitido. Se pueden abrir .trazo e importar DWG, DXF, PDF e imágenes.`); return; }
    } catch (e) {
      ed.log(`${f.name}: ${(e as Error).message}`);
      return;
    }
    view3d.current?.fit();
  };
  const view3d = useRef<View3DHandle>(null);
  const [sun3d, setSun3d] = useState(false);
  const [review, setReview] = useState(false);
  const [doc, setDoc] = useState<"memoria" | null>(null);
  /** Presentación abierta, con la foto del 3D tomada al abrirla (null: sin foto) */
  const [pres, setPres] = useState<{ shot: string | null } | null>(null);
  const openPresentation = async () => {
    const grab = () => { const b = view3d.current?.snapshot(2400); return b ? URL.createObjectURL(b) : null; };
    let shot = grab();
    // con el 3D oculto (planta, lámina, presupuesto) se muestra un momento para tomar la foto
    if (!shot) {
      const prev = view;
      setView("split");
      await new Promise((r) => setTimeout(r, 700));
      view3d.current?.fit();
      await new Promise((r) => setTimeout(r, 300));
      shot = grab();
      setView(prev);
    }
    setPres({ shot });
  };
  const [templates, setTemplates] = useState(false);
  const [versions, setVersions] = useState(false);
  const [real3d, setReal3d] = useState(() => { try { return localStorage.getItem("trazo-3d-real") !== "0"; } catch { return true; } });
  const toggleReal3d = () => setReal3d((v) => {
    try { localStorage.setItem("trazo-3d-real", v ? "0" : "1"); } catch { /* sin almacenamiento */ }
    return !v;
  });
  const app = useInstall();
  useLaunchFiles((f) => void openAny(f));
  const spaceDown = useRef(false);
  // en pantallas táctiles enfocar la línea de comandos abre el teclado y tapa la planta
  const focusCmd = () => { if (!matchMedia("(pointer: coarse)").matches) cmdRef.current?.focus(); };
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState(false);

  useEffect(() => { try { localStorage.setItem("trazo-view", view); } catch { /* sin almacenamiento */ } }, [view]);
  // proyecto de EE.UU.: toda la interfaz en inglés
  const usUi = ed.project.units === "imperial";
  useEffect(() => { setUiEnglish(usUi); }, [usUi]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, inField = ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") { e.preventDefault(); openRef.current?.click(); return; }
      if (e.key === "F8") { e.preventDefault(); ed.toggleOrtho(); }
      else if (e.key === "F3") { e.preventDefault(); ed.toggleOsnap(); }
      else if (e.key === "F7") { e.preventDefault(); ed.toggleGrid(); }
      else if (e.key === "F9") { e.preventDefault(); ed.toggleGridSnap(); }
      else if (e.key === "F10") { e.preventDefault(); ed.togglePolar(); }
      else if (e.key === "F11") { e.preventDefault(); ed.toggleOtrack(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inField) { e.preventDefault(); ed.undo(); }
      else if (inField) return;
      else if (e.key === "Escape") ed.escape();
      else if ((e.key === "Delete" || e.key === "Backspace") && ed.sels.length) { e.preventDefault(); ed.deleteSel(); }
      else if (e.key === " ") { spaceDown.current = true; e.preventDefault(); }
      else if (e.key === "Enter") ed.runCommand("");
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) cmdRef.current?.focus();
    };
    const up = (e: KeyboardEvent) => { if (e.key === " ") spaceDown.current = false; };
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    return () => { document.removeEventListener("keydown", down); document.removeEventListener("keyup", up); };
  }, [ed]);

  const toolButton = (t: (typeof TOOLS)[number]) => (
    <button key={t.key} className="tb" title={`${t.label} (${t.key})`}
      aria-pressed={(ed.tool === t.tool || ed.pendingModify === t.tool) && (!t.disc || mepDef(ed.defaults.mepKind).disc === t.disc)}
      onClick={() => {
        if (t.disc) ed.pickDiscipline(t.disc);
        // segundo clic en la herramienta pendiente: confirma la selección
        else if (ed.pendingModify === t.tool) ed.runCommand("");
        else ed.setTool(t.tool);
        // en el celular el catálogo de estas herramientas está en el panel
        if (innerWidth < 760 && CATALOG_TOOLS.includes(t.tool)) setPanel(true);
        focusCmd();
      }}>
      <svg viewBox="0 0 16 16">{t.icon}</svg><span className="lbl">{t.label}</span><kbd>{t.key}</kbd>
    </button>
  );

  return (
    <div className="app" data-dragging={dragging || undefined}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) void openAny(f); }}>
      <header className="top" data-menu={menu || undefined}>
        <div className="brand">Smartarchitect <small>v0.2</small></div>
        <div className="group" role="toolbar" aria-label="Herramientas" id="tools">
          {TOOLS.filter((t) => !EDIT_TOOLS.includes(t.tool)).map(toolButton)}
        </div>
        <div className="group" role="toolbar" aria-label="Modificar" id="modtools">
          {TOOLS.filter((t) => EDIT_TOOLS.includes(t.tool)).map(toolButton)}
          <button className="tb" title="Borrar la selección (Supr o B)" onClick={() => { ed.deleteSel(); focusCmd(); }}>
            <svg viewBox="0 0 16 16"><path d="M2.5 4h11M6 4V2h4v2M4 4l1 10h6l1-10M7 7v5M9 7v5" /></svg><span className="lbl">Borrar</span><kbd>B</kbd>
          </button>
        </div>
        <div className="group" role="group" aria-label="Vista">
          {([["plan", "Planta"], ["split", "Dividida"], ["3d", "3D"], ["sheet", "Lámina"], ["budget", "Presupuesto"]] as const).map(([v, label]) => (
            <button key={v} className="tb" aria-pressed={view === v} onClick={() => setView(v)}>{label}</button>
          ))}
        </div>
        <button className="btn" aria-pressed={review} onClick={() => { if (review) ed.setReview(null); else if (view !== "plan" && view !== "split") setView("plan"); setReview(!review); }}
          title="Revisa áreas y lados mínimos, iluminación, ventilación, alturas, puertas y escaleras contra el reglamento">Reglamento</button>
        <div className="spacer" />
        {app.show && <button className="btn primary" onClick={() => void app.install().then((m) => m && ed.log(m))} title="Instalar Smartarchitect como aplicación: abre en su propia ventana y funciona sin internet">Instalar app</button>}
        <button className="btn" onClick={() => ed.undo()} title="Deshacer (Ctrl+Z)">Deshacer</button>
        <button className="btn menubtn" aria-expanded={menu} onClick={() => setMenu(!menu)}>Archivo</button>
        <div className="more" onClick={(e) => { if ((e.target as HTMLElement).closest("button")) setMenu(false); }}>
        <button className="btn" onClick={() => { ed.loadSample(); ed.fitRequest?.(); view3d.current?.fit(); }}>Ejemplo</button>
        <button className="btn" onClick={() => ed.clear()}>Nuevo</button>
        <button className="btn" onClick={() => setTemplates(true)} title="Casas de 2 y 3 recámaras listas para editar">Plantillas</button>
        <button className="btn" onClick={() => setVersions(true)} title="Guardar versiones con nombre y volver a una anterior">Versiones</button>
        <button className="btn" onClick={() => void openPresentation()} title="PDF corto para el cliente: imagen 3D, plantas amuebladas a color, áreas y presupuesto resumido">Presentación</button>
        <button className="btn" onClick={() => setDoc("memoria")} title="Memoria descriptiva del proyecto para el permiso, en Word o PDF">Memoria</button>
        <button className="btn" onClick={() => openRef.current?.click()} title="Abrir un proyecto .trazo (Ctrl+O). También puedes arrastrarlo a la ventana.">Abrir</button>
        <button className="btn" onClick={save} title={`Guardar el proyecto en un archivo .trazo (Ctrl+S)${ed.dirty ? ": hay cambios sin guardar en archivo" : ""}`}>
          Guardar{ed.dirty && <span className="dot" aria-label="cambios sin guardar" />}
        </button>
        {/* sin filtro "accept": en móviles y algunos escritorios .dwg y .trazo no se reconocen y salían en gris */}
        <input ref={openRef} type="file" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void openAny(f);
        }} />
        <button className="btn" onClick={() => fileRef.current?.click()} title="DWG y DXF de AutoCAD como líneas; PDF como líneas o calco; imágenes como calco">Importar</button>
        <input ref={fileRef} type="file" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void openAny(f);
        }} />
        <div className="group" role="group" aria-label="País del proyecto" title="Cada país con su sistema constructivo, reglamento, láminas, presupuesto y unidades. El dibujo no cambia.">
          <span className="glbl">País</span>
          <button className="tb" aria-pressed={ed.project.units !== "imperial"} onClick={() => ed.setUnits("metric")} title="Block y concreto, Reglamento de Construcciones, juego ejecutivo, pesos y metros">México</button>
          <button className="tb" aria-pressed={ed.project.units === "imperial"} onClick={() => ed.setUnits("imperial")} title="Wood frame, IRC, juego de permiso en inglés, dólares, pies y pulgadas">EE.UU.</button>
        </div>
        <div className="group exp" role="group" aria-label="Exportar">
          <span className="glbl">Exportar</span>
          <button className="tb" onClick={() => setExporting("dxf")} title="Planta del nivel activo para AutoCAD">DXF</button>
          <button className="tb" onClick={() => setExporting("ifc")} title="Modelo BIM completo para Revit, ArchiCAD y visores IFC">IFC</button>
        </div>
        </div>
      </header>

      <div className="main" data-panel={panel || undefined}>
        <Sidebar ed={ed} onFocusCommand={focusCmd} onClose={() => setPanel(false)} />
        <button className="btn panelbtn" aria-expanded={panel} onClick={() => setPanel(!panel)}>{panel ? "Cerrar panel" : "Capas y propiedades"}</button>
        <section className="work" data-view={view}>
          <div className="pane paneplan">
            <PlanView ed={ed} spaceDown={spaceDown} />
            {review && <ReviewPanel ed={ed} onClose={() => setReview(false)} />}
            <span className="tag">PLANTA · {ed.model.name}{ed.project.units === "imperial" ? "" : " · 1:100"}</span>
          </div>
          {view === "sheet" && <SheetView ed={ed} />}
          {view === "budget" && <BudgetView ed={ed} />}
          <div className="pane pane3d">
            <View3D ref={view3d} ed={ed} realistic={real3d} sun={sun3d} onCloseSun={() => setSun3d(false)} />
            <span className="tag">3D · {ed.framing ? "Estructura de framing" : real3d ? "Vista realista" : "Vista axonométrica"}</span>
            <div className="paneover">
              <button className={`btn${ed.framing ? " on" : ""}`} aria-pressed={ed.framing} title="Ver toda la estructura de madera: zapatas, soleras, montantes, dinteles, viguetas y cabios" onClick={() => ed.toggleFraming()}>Estructura</button>
              <button className={`btn${real3d ? " on" : ""}`} aria-pressed={real3d} title="Cielo, sol, sombras suaves, reflejos en vidrios, pasto y árboles. Apágalo para ver el modelo con colores planos y aristas" onClick={toggleReal3d}>Realista</button>
              <button className="btn" onClick={() => view3d.current?.fit()}>Encuadrar</button>
              <button className={`btn${sun3d ? " on" : ""}`} aria-pressed={sun3d} title="Estudio de sol y sombras: latitud, fecha y hora" onClick={() => setSun3d(!sun3d)}>Sol</button>
              <button className="btn" title="Caminar dentro de la casa a la altura de los ojos, por el nivel activo" onClick={() => view3d.current?.walk()}>Recorrido</button>
              <button className="btn" title="Render fotorrealista por trazado de rayos: luz del cielo y del sol, rebotes de luz, sombras suaves y reflejos reales. Se afina solo mientras no muevas la cámara" onClick={() => view3d.current?.render()}>Render</button>
              <button className="btn" title="Guarda una imagen PNG en alta resolución (3200 px de ancho) de lo que se ve en el 3D" onClick={exportImage}>Imagen</button>
            </div>
            {ed.framing && <FramingLegend ed={ed} />}
          </div>
        </section>
      </div>

      <CommandLine ed={ed} inputRef={cmdRef} onExport={setExporting} />
      {dragging && <div className="dropzone">Suelta un proyecto .trazo para abrirlo, o un DWG, DXF, PDF o imagen para importarlo</div>}
      {pdfFile && <ImportPdfDialog ed={ed} file={pdfFile} onClose={() => { setPdfFile(null); view3d.current?.fit(); }} />}
      {pres && <Presentation ed={ed} shot={pres.shot} onClose={() => { if (pres.shot) URL.revokeObjectURL(pres.shot); setPres(null); }} />}
      {doc === "memoria" && <DocDialog make={() => memoria(ed.project)} file={`${projectFileName(ed.project.info.name).replace(/\.trazo$/i, "")}-${ed.project.units === "imperial" ? "narrative" : "memoria"}`} onClose={() => setDoc(null)}
        hint="Armada con los datos del proyecto: áreas, sistema constructivo, acabados, puertas y ventanas, instalaciones y revisión de reglamento. Descárgala en Word para completarla o imprímela." />}
      {versions && <VersionsDialog ed={ed} onClose={() => setVersions(false)} />}
      {templates && <TemplateDialog ed={ed} onClose={() => setTemplates(false)} onLoaded={() => { ed.fitRequest?.(); view3d.current?.fit(); }} />}
      {exporting && <ExportDialog ed={ed} format={exporting} onClose={() => setExporting(null)} />}
    </div>
  );
}
