import { feetInches, imperial } from "./units";
/** Trama con la que se dibuja la sección del muro en planta. */
export type Hatch = "brick" | "block" | "concrete" | "drywall" | "solid";

/** Tipo de muro del catálogo, como los tipos de familia de Revit. */
export interface WallType {
  id: string;
  name: string;
  /** Espesor del tipo; el genérico admite cualquiera */
  thick: number;
  hatch: Hatch;
  /** Material principal (va al IFC) */
  material: string;
  /** Solo para EE.UU. (wood frame y CMU); sin marca, solo para México */
  us?: boolean;
  /** Nombre y material en las láminas en inglés */
  en: string;
  enMat: string;
}

export const GENERIC = "generico";

export const WALL_TYPES: WallType[] = [
  { id: "fachada-ladrillo", name: "Fachada de ladrillo 25", thick: 0.25, hatch: "brick", material: "Ladrillo cerámico", en: "Brick wall 10\"", enMat: "Clay brick" },
  { id: "fachada-bloque", name: "Bloque de hormigón 20", thick: 0.2, hatch: "block", material: "Bloque de hormigón", en: "Concrete block wall 8\"", enMat: "Concrete block" },
  { id: "muro-hormigon", name: "Muro de hormigón 30", thick: 0.3, hatch: "concrete", material: "Hormigón armado", en: "Concrete wall 12\"", enMat: "Reinforced concrete" },
  { id: "tabique-ladrillo", name: "Tabique de ladrillo 12", thick: 0.12, hatch: "brick", material: "Ladrillo cerámico", en: "Brick partition 5\"", enMat: "Clay brick" },
  { id: "tabique-yeso", name: "Tabique de placa de yeso 10", thick: 0.1, hatch: "drywall", material: "Placa de yeso laminado", en: "Gypsum board partition 4\"", enMat: "Gypsum board" },
  // EE.UU.: montantes de madera con placa de yeso a ambos lados (y tablero exterior en el de 2x6)
  { id: "us-2x6", name: "Bastidor de madera 2x6 (exterior, EE.UU.)", thick: 0.1651, hatch: "drywall", material: "Madera (wood frame 2x6)", us: true, en: "2x6 wood stud wall (exterior)", enMat: "Wood frame 2x6" },
  { id: "us-2x4", name: "Bastidor de madera 2x4 (interior, EE.UU.)", thick: 0.1143, hatch: "drywall", material: "Madera (wood frame 2x4)", us: true, en: "2x4 wood stud wall (interior)", enMat: "Wood frame 2x4" },
  { id: "us-cmu8", name: "Block CMU 8\" (EE.UU.)", thick: 0.2032, hatch: "block", material: "Block de concreto (CMU)", us: true, en: "8\" CMU wall", enMat: "Concrete masonry unit (CMU)" },
  { id: "block-15", name: "Muro de block 15", thick: 0.15, hatch: "block", material: "Block de concreto", en: "Concrete block wall 6\"", enMat: "Concrete block" },
  { id: GENERIC, name: "Muro genérico", thick: 0.15, hatch: "solid", material: "Genérico", en: "Generic wall", enMat: "Generic" },
];

/** Tipos de muro del país del proyecto: los de México en metros, los de EE.UU. en pies; el genérico en los dos. */
export const wallTypesFor = (us: boolean) => WALL_TYPES.filter((t) => t.id === GENERIC || !!t.us === us);

export function wallType(id: string): WallType {
  return WALL_TYPES.find((t) => t.id === id) ?? WALL_TYPES[WALL_TYPES.length - 1];
}

/** Tipo para un muro guardado sin tipo: el del catálogo con su espesor, o el genérico. */
export function typeForThick(thick: number): string {
  // los genéricos de 15 de proyectos antiguos siguen siendo genéricos, no block
  if (Math.abs(thick - wallType(GENERIC).thick) < 1e-6) return GENERIC;
  return WALL_TYPES.find((t) => t.id !== GENERIC && Math.abs(t.thick - thick) < 1e-6)?.id ?? GENERIC;
}

/** Nombre que se muestra: el genérico lleva su espesor. */
/** Material del tipo en el idioma de las láminas. */
export const wallMaterial = (t: WallType) => (imperial() ? t.enMat : t.material);

/** Nombre del tipo de muro en las láminas (en inglés en EE.UU.). */
export function wallTypeSheetLabel(w: { type: string; thick: number }) {
  const t = wallType(w.type);
  if (!imperial()) return wallTypeLabel(w);
  return t.id === GENERIC ? `${t.en} ${feetInches(w.thick)}` : t.en;
}

export function wallTypeLabel(w: { type: string; thick: number }) {
  const t = wallType(w.type);
  return t.id === GENERIC ? `${t.name} ${imperial() ? feetInches(w.thick) : Math.round(w.thick * 100)}` : t.name;
}
