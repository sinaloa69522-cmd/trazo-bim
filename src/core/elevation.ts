import { imperial } from "./units";
import { furnitureSolids, furnitureToPlan } from "./furniture";
import { dir, endExt, loc, parapet, roofAlongX, roofGeom, type Pt } from "./geometry";
import { dormerGeom } from "./dormers";
import { foundation, foundationType, gradeLevel, rimBottom } from "./foundation";
import { isExterior } from "./permit";
import { stairGeom } from "./stairs";
import { topAt, wallTop } from "./roofClip";
import { wallMaterial, wallType, type Hatch } from "./wallTypes";
import { eaveBoxName, fasciaOf, finishName, gableWall, gutterName, outward, roofFinish, roofTag, soffitOf, trimName, wallFinish, wallTrims, type Finish } from "./finishes";
import type { OpeningKind, Project, Roof, Section } from "./model";

/** Fachada vista desde ese punto cardinal (la planta tiene el norte arriba). */
export type Facade = "S" | "E" | "N" | "O";
export const FACADES: { id: Facade; label: string }[] = [
  { id: "S", label: "Alzado sur" }, { id: "E", label: "Alzado este" },
  { id: "N", label: "Alzado norte" }, { id: "O", label: "Alzado oeste" },
];

export type FaceKind = "wall" | "glass" | "door" | "roof" | "slab" | "stair" | "furn" | "cut" | "trim";
/**
 * Polígono proyectado: u horizontal (de izquierda a derecha según se mira), z altura absoluta.
 * Las caras con cut están sobre el plano de corte de una sección y se dibujan encima de todo.
 */
export interface EFace {
  pts: { u: number; z: number }[]; depth: number; kind: FaceKind; cut?: boolean;
  /** Acabado de la cara vista (muros y faldones), para la trama y la etiqueta de material de las fachadas */
  mat?: { hatch: Hatch | "tile"; name: string; finish?: Finish; /** Rótulo más completo que el nombre (cubiertas: tipo y pendiente) */ tag?: string };
  /** Puerta o ventana que llena la cara, para dibujar su despiece y cómo abre */
  op?: { kind: OpeningKind; style?: string };
}

export interface Elevation {
  faces: EFace[];
  /** Extensión del dibujo */
  u0: number; u1: number; z0: number; z1: number;
  /** Cotas de los niveles para las líneas de referencia */
  levels: { name: string; elev: number }[];
  /** Coronación: lecho alto de las azoteas y cumbreras, con su propio símbolo de nivel */
  tops: { tag: "N.L.A." | "Cumbrera" | "Pretil"; elev: number }[];
  /** Cota del terreno (0, salvo con piso de madera: crawl space, pilares o sótano, donde asoma la cimentación) */
  grade: number;
  /** Notas de los remates del alero (fascia, plafón, canalón) con el punto al que apunta su directriz */
  notes?: { u: number; z: number; text: string }[];
  /** Tramos inclinados vistos de las cubiertas (limatesas, aleros de hastial) para el símbolo de pendiente */
  pitches?: { u: number; z: number; tan: number; pitch: number }[];
}

type P3 = { x: number; y: number; z: number };

/**
 * Encuadre de la vista: o origen, r dirección hacia la derecha del observador y v dirección en la que mira
 * (ambas unitarias y en planta). Con cut, solo se ve lo que queda por delante del plano vertical que pasa por o.
 */
interface Frame { o: Pt; r: Pt; v: Pt; cut: boolean }

const FRAMES: Record<Facade, Frame> = {
  S: { o: { x: 0, y: 0 }, r: { x: 1, y: 0 }, v: { x: 0, y: -1 }, cut: false },
  N: { o: { x: 0, y: 0 }, r: { x: -1, y: 0 }, v: { x: 0, y: 1 }, cut: false },
  E: { o: { x: 0, y: 0 }, r: { x: 0, y: -1 }, v: { x: -1, y: 0 }, cut: false },
  O: { o: { x: 0, y: 0 }, r: { x: 0, y: 1 }, v: { x: 1, y: 0 }, cut: false },
};

/** Puertas que se ven de vidrio en los alzados. */
const GLAZED_DOORS = new Set(["french", "slider"]);

/** Alzado de una fachada por el algoritmo del pintor. */
export function elevation(p: Project, side: Facade): Elevation {
  return project(p, FRAMES[side]);
}

/** Sección por la línea de corte: lo cortado se rellena y se ve lo que queda a la izquierda de la línea. */
export function section(p: Project, s: Section): Elevation {
  const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) || 1, r = { x: (s.x2 - s.x1) / L, y: (s.y2 - s.y1) / L };
  return project(p, { o: { x: s.x1, y: s.y1 }, r, v: { x: r.y, y: -r.x }, cut: true });
}

/** Todas las secciones del proyecto, en orden de nombre. */
export function allSections(p: Project): Section[] {
  return p.levels.flatMap((l) => l.sections).sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
}

/**
 * Proyecta las caras de muros, carpinterías, losas y cubiertas (y en las secciones también escaleras
 * y mobiliario) sobre el plano de la vista y las ordena de la más lejana a la más cercana.
 */
function project(p: Project, fr: Frame): Elevation {
  // u: eje horizontal visto por el observador; d: profundidad (mayor = más cerca del observador)
  const view = (q: Pt) => { const x = q.x - fr.o.x, y = q.y - fr.o.y; return { u: x * fr.r.x + y * fr.r.y, d: -(x * fr.v.x + y * fr.v.y) }; };
  /** Distancia por delante del plano de corte. */
  const ahead = (q: Pt) => (q.x - fr.o.x) * fr.v.x + (q.y - fr.o.y) * fr.v.y;
  const faces: EFace[] = [];
  const tops: Elevation["tops"] = [];
  const notes: NonNullable<Elevation["notes"]> = [], pitches: NonNullable<Elevation["pitches"]> = [];
  /** nudge acerca la cara al observador para que gane a la que tiene justo detrás. */
  const face = (ps: P3[], kind: FaceKind, nudge = 0, mat?: EFace["mat"], op?: EFace["op"]) => {
    if (fr.cut) ps = clip(ps, ahead);
    if (ps.length < 3) return;
    const pr = ps.map(view), pts = pr.map((q, i) => ({ u: q.u, z: ps[i].z }));
    // las caras vistas de canto no aportan nada
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].u + pts[i].u) * (pts[j].z - pts[i].z);
    if (Math.abs(a) < 1e-6) return;
    faces.push({ pts, depth: pr.reduce((s, q) => s + q.d, 0) / pr.length + nudge, kind, ...(mat ? { mat } : {}), ...(op ? { op } : {}) });
  };
  const rect = (ua: number, ub: number, z0: number, z1: number, kind: FaceKind = "cut") => {
    if (ub - ua > 1e-6 && z1 - z0 > 1e-6) faces.push({ pts: [{ u: ua, z: z0 }, { u: ub, z: z0 }, { u: ub, z: z1 }, { u: ua, z: z1 }], depth: 0, kind, cut: true });
  };
  /** Tramos (en u) en los que la línea de corte atraviesa el contorno en planta (y sus huecos, por paridad). */
  const cutSpans = (base: Pt[], holes: Pt[][] = []): [number, number][] => {
    if (!fr.cut) return [];
    const us: number[] = [];
    for (const ring of [base, ...holes]) ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], fa = ahead(a), fb = ahead(b);
      if ((fa < 0) !== (fb < 0)) { const t = fa / (fa - fb); us.push(view({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }).u); }
    });
    us.sort((x, y) => x - y);
    const out: [number, number][] = [];
    for (let i = 0; i + 1 < us.length; i += 2) out.push([us[i], us[i + 1]]);
    return out;
  };
  /** Prisma de base poligonal (en planta) entre dos alturas: caras laterales y, si se corta, su sección. */
  const prism = (base: Pt[], z0: number, z1: number, kind: FaceKind, poche = true, holes: Pt[][] = [], mat?: EFace["mat"], nudge = 0) => {
    for (const ring of [base, ...holes]) ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      face([{ ...a, z: z0 }, { ...b, z: z0 }, { ...b, z: z1 }, { ...a, z: z1 }], kind, nudge, mat);
    });
    if (poche) for (const [ua, ub] of cutSpans(base, holes)) rect(ua, ub, z0, z1);
  };

  /**
   * Remates de una cubierta inclinada, como en el 3D: fascia en todos los bordes del contorno (aleros y hastiales),
   * plafón cerrado bajo los aleros, canalón con codo y bajada pegada al muro, y en las de dos aguas la caja del
   * remate del alero (eave box) en las cuatro esquinas, bajo el arranque del hastial.
   */
  const roofTrims = (r: Roof, g: ReturnType<typeof roofGeom>, e: number) => {
    const [o0, , o2] = g.outline, eps = 1e-3, o = r.overhang;
    const tan = Math.tan((Math.max(0, Math.min(75, r.pitch)) * Math.PI) / 180), tl = r.thick / Math.cos(Math.atan(tan));
    const on = (q: Pt) => [Math.abs(q.y - o0.y) < eps, Math.abs(q.x - o2.x) < eps, Math.abs(q.y - o2.y) < eps, Math.abs(q.x - o0.x) < eps];
    const sideOf = (a: Pt, b: Pt) => { const A = on(a), B = on(b); return A.findIndex((v, i) => v && B[i]); };
    const N = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
    const fh = tl + 0.1, out = 0.02, ground = Math.min(grade, p.levels[0]?.elev ?? 0), spouts = new Set<string>();
    const zE = e + r.base - o * tan;
    for (const f of g.faces) f.forEach((a0, i) => {
      const b0 = f[(i + 1) % f.length], sa = sideOf(a0, b0);
      if (sa < 0) return;
      const a = { ...a0, z: e + a0.z }, b = { ...b0, z: e + b0.z }, n = N[sa];
      const off = (q: P3, dz: number, k = out) => ({ x: q.x + n.x * k, y: q.y + n.y * k, z: q.z + dz });
      // fascia: del canto superior del faldón a 10 cm bajo el inferior
      face([off(a, 0.01), off(b, 0.01), off(b, -fh), off(a, -fh)], "trim", 0);
      if (Math.abs(a.z - b.z) > 0.02 || a0.z > Math.min(...f.map((q) => q.z)) + 0.02) return;
      // alero horizontal: plafón cerrado del canto de la fascia al muro
      if (o > 0.05) prism([off(a, 0, 0), off(b, 0, 0), off(b, 0, -o), off(a, 0, -o)], a.z - fh, a.z - fh + 0.02, "trim");
      // canalón por fuera de la fascia
      const gz = a.z - 0.08;
      prism([off(a, 0, out), off(b, 0, out), off(b, 0, out + 0.13), off(a, 0, out + 0.13)], gz - 0.055, gz + 0.055, "trim", true, [], undefined, 2e-3);
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      // bajadas en los aleros paralelos a la cumbrera, cerca de la esquina y pegadas al muro
      if (L < 1 || (sa % 2 === 0) !== roofAlongX(r)) return;
      for (const [P, Q] of [[a, b], [b, a]]) {
        const t = { x: (Q.x - P.x) / L, y: (Q.y - P.y) / L }, d = o + 0.3;
        const top = { x: P.x + t.x * d + n.x * (out + 0.07), y: P.y + t.y * d + n.y * (out + 0.07) };
        const back = o + out + 0.07 - 0.2, wl = { x: top.x - n.x * back, y: top.y - n.y * back };
        const key = `${Math.round(wl.x * 4)},${Math.round(wl.y * 4)}`;
        if (spouts.has(key)) continue;
        spouts.add(key);
        const k = 0.037, sq = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: wl.x + t.x * k * i + n.x * k * j, y: wl.y + t.y * k * i + n.y * k * j }));
        prism(sq, ground, gz - 0.3, "trim", true, [], undefined, 3e-3);
        // codo del canalón al muro, visto de lado en el hastial
        const tp = (q: Pt, z: number) => ({ ...q, z });
        face([tp(top, gz - 0.02), tp(wl, gz - 0.26), tp(wl, gz - 0.34), tp(top, gz - 0.1)], "trim", 3e-3);
      }
    });
    if (r.kind !== "gable" || o < 0.05) return;
    // eave box: la fascia del alero da la vuelta bajo el hastial, del canto al muro y 30 cm más a lo largo de él
    const along = roofAlongX(r), R = 0.3, [x0, y0] = [o0.x, o0.y], [x1, y1] = [o2.x, o2.y];
    const U = along ? [x0, x1] : [y0, y1], V = along ? [y0, y1] : [x0, x1];
    const P2 = (u: number, v: number): Pt => (along ? { x: u, y: v } : { x: v, y: u });
    const box = { hatch: "solid" as const, name: eaveBoxName() };
    for (const [ui, su] of [[U[0], 1], [U[1], -1]]) for (const [vi, sv] of [[V[0], 1], [V[1], -1]]) {
      const ua = ui, ub = ui + su * o, va = vi, vb = vi + sv * (o + R);
      prism([P2(ua, va), P2(ub, va), P2(ub, vb), P2(ua, vb)], zE + tl - fh, zE + tl + 0.01, "trim", true, [], box, 1e-3);
    }
  };

  // con piso de madera la cimentación asoma sobre el terreno: muro de block (o concreto), pilares, solera y viga de borde
  const ft = foundationType(p), grade = ft.framedFloor ? gradeLevel(p) : 0;
  if (ft.framedFloor) for (const m of foundation(p)) {
    if (!["foundation", "pier", "sill", "rim", "girder"].includes(m.kind)) continue;
    const vertical = Math.abs(m.b.z - m.a.z) > 1e-6, mat: EFace["mat"] = m.kind === "foundation" || m.kind === "pier"
      ? (/CONC/.test(m.size) ? { hatch: "concrete", name: imperial() ? "Concrete foundation wall" : "Muro de concreto" } : { hatch: "block", name: imperial() ? "CMU foundation wall" : "Block de concreto (CMU)" })
      : undefined;
    let base: Pt[], z0: number, z1: number;
    if (vertical) {
      const al = m.along ?? { x: 1, y: 0 }, n = { x: -al.y, y: al.x }, c = m.a, hw = m.w / 2, hh = m.h / 2;
      base = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: c.x + al.x * hw * i + n.x * hh * j, y: c.y + al.y * hw * i + n.y * hh * j }));
      z0 = Math.min(m.a.z, m.b.z); z1 = Math.max(m.a.z, m.b.z);
    } else {
      const L = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) || 1, n = { x: -(m.b.y - m.a.y) / L * m.w / 2, y: (m.b.x - m.a.x) / L * m.w / 2 };
      base = [{ x: m.a.x + n.x, y: m.a.y + n.y }, { x: m.b.x + n.x, y: m.b.y + n.y }, { x: m.b.x - n.x, y: m.b.y - n.y }, { x: m.a.x - n.x, y: m.a.y - n.y }];
      z0 = m.a.z - m.h / 2; z1 = m.a.z + m.h / 2;
    }
    if (z1 <= grade - 0.3 && !fr.cut) continue;
    prism(base, z0, z1, m.kind === "girder" ? "slab" : "wall", true, [], mat);
  }

  for (const lv of p.levels) {
    const e = lv.elev;
    for (const sl of lv.slabs) if (sl.pts.length >= 3) prism(sl.pts, e - sl.thick, e, "slab", true, sl.holes);
    /** Muros cortados de este nivel, para dar espesor a los hastiales que se apoyan en ellos. */
    const wallCuts: { ua: number; ub: number; top: number }[] = [];
    for (const w of lv.walls) {
      // el muro entero, sin trocear por los huecos, para que no aparezcan juntas falsas en la fachada
      const h = w.thick / 2, H = w.height, { L, ux, uy } = dir(w), e0 = endExt(lv, w, 0), e1 = endExt(lv, w, 1), a = -e0, b = L + e1;
      const wt = wallType(w.type), mat = { hatch: wt.hatch, name: wallMaterial(wt) };
      // el revestimiento va por la cara exterior; la interior, sin trama (es el acabado de dentro)
      const fin = wallFinish(w), out = fin ? outward(lv.walls, w) : 0, ext = fin && { hatch: "solid" as const, name: finishName(fin), finish: fin };
      // coronación recortada por la cubierta que tiene encima (null si el muro queda entero debajo)
      const tp = wallTop(lv, w, a, b), hAt = (s: number) => topAt(tp, s, H);
      const side = (n: number, kind: FaceKind, s0: number, s1: number, z0: number, z1: number, nudge = 0, op?: EFace["op"]) => {
        const p0 = loc(w, s0, n), p1 = loc(w, s1, n), clipTop = kind === "wall" && tp;
        const mid = clipTop ? tp.filter((q) => q.s > s0 + 1e-6 && q.s < s1 - 1e-6).reverse().map((q) => ({ ...loc(w, q.s, n), z: e + q.h })) : [];
        face([{ ...p0, z: z0 }, { ...p1, z: z0 }, { ...p1, z: clipTop ? e + hAt(s1) : z1 }, ...mid, { ...p0, z: clipTop ? e + hAt(s0) : z1 }], kind, nudge, kind === "wall" ? (ext ? (Math.sign(n) === out ? ext : undefined) : mat) : undefined, op);
      };
      // en la planta baja sobre piso de madera, los muros exteriores bajan hasta el muro de cimentación
      const rb = lv === p.levels[0] ? rimBottom(p) : null, z0w = rb !== null && isExterior(w, 0, lv.walls) ? rb : e;
      side(-h, "wall", a, b, z0w, e + H); side(h, "wall", a, b, z0w, e + H);
      // los testeros solo se ven si el extremo está libre; si acomete a otro muro quedan dentro de él
      const end = (s: number) => { const p0 = loc(w, s, -h), p1 = loc(w, s, h); face([{ ...p0, z: z0w }, { ...p1, z: z0w }, { ...p1, z: e + hAt(s) }, { ...p0, z: e + hAt(s) }], "wall", 0, ext || mat); };
      if (!e0) end(0);
      if (!e1) end(L);
      const ops = lv.openings.filter((x) => x.wallId === w.id);
      for (const o of ops) {
        const s0 = o.t * L - o.width / 2, s1 = o.t * L + o.width / 2, top = Math.min(H, o.sill + o.height);
        // la carpintería se pinta sobre las dos caras del muro, un poco por delante de cada una
        const op = { kind: o.kind, style: o.style }, fk = o.kind === "door" && !GLAZED_DOORS.has(o.style ?? "") ? "door" : "glass";
        side(-h, fk, s0, s1, e + o.sill, e + top, 1e-3, op);
        side(h, fk, s0, s1, e + o.sill, e + top, 1e-3, op);
      }
      // molduras del revestimiento, un poco por fuera de su cara: esquineros, marcos de los vanos (canal J en el vinil)
      // y tabla de friso bajo el alero
      const tr = fin && out ? wallTrims(fin) : null;
      if (tr) {
        const n = out * (h + 0.018);
        const strip = (s0: number, s1: number, z0: number, z1: number, name?: string) => {
          if (s1 - s0 < 1e-3 || z1 - z0 < 1e-3) return;
          const p0 = loc(w, s0, n), p1 = loc(w, s1, n);
          face([{ ...p0, z: z0 }, { ...p1, z: z0 }, { ...p1, z: z1 }, { ...p0, z: z1 }], "trim", 0, name ? { hatch: "solid", name } : undefined);
        };
        if (tr.frieze && !tp) strip(a, b, e + H - 0.14, e + H, tr.frieze);
        // esquinero en cada extremo, salvo donde el muro sigue en línea recta con otro revestido
        const straight = (px: number, py: number) => lv.walls.some((o) => {
          if (o === w || !wallFinish(o)) return false;
          if (Math.hypot(o.x1 - px, o.y1 - py) > 0.05 && Math.hypot(o.x2 - px, o.y2 - py) > 0.05) return false;
          const ol = Math.hypot(o.x2 - o.x1, o.y2 - o.y1) || 1;
          return Math.abs(((o.x2 - o.x1) * uy - (o.y2 - o.y1) * ux) / ol) < 0.05;
        });
        if (tr.corner && tr.cornerW) {
          if (!straight(w.x1, w.y1)) strip(a, a + tr.cornerW, z0w, e + Math.min(hAt(a), hAt(a + tr.cornerW)), tr.corner);
          if (!straight(w.x2, w.y2)) strip(b - tr.cornerW, b, z0w, e + Math.min(hAt(b), hAt(b - tr.cornerW)), tr.corner);
        }
        const cw = tr.casingW;
        if (tr.casing && cw) for (const o of ops) {
          const s0 = o.t * L - o.width / 2, s1 = o.t * L + o.width / 2, zs = e + o.sill, zt = e + Math.min(H, o.sill + o.height), win = o.kind === "window";
          strip(s0 - cw, s0, win ? zs - cw : zs, zt + cw, tr.casing);
          strip(s1, s1 + cw, win ? zs - cw : zs, zt + cw, tr.casing);
          strip(s0, s1, zt, Math.min(zt + cw, e + H), tr.casing);
          if (win) strip(s0, s1, zs - cw, zs, tr.casing);
        }
      }
      // sección del muro: si el corte pasa por un hueco, queda el antepecho y el dintel
      for (const [ua, ub] of cutSpans([loc(w, a, -h), loc(w, b, -h), loc(w, b, h), loc(w, a, h)])) {
        wallCuts.push({ ua, ub, top: e + H });
        const um = (ua + ub) / 2, m = { x: fr.o.x + fr.r.x * um, y: fr.o.y + fr.r.y * um };
        const s = (m.x - w.x1) * ux + (m.y - w.y1) * uy;
        const o = ops.find((x) => Math.abs(s - x.t * L) < x.width / 2);
        if (!o) { rect(ua, ub, e, e + hAt(s)); continue; }
        const top = Math.min(H, o.sill + o.height);
        rect(ua, ub, e, e + o.sill); rect(ua, ub, e + top, e + hAt(s));
        if (o.kind === "window") rect(ua, ub, e + o.sill, e + top, "glass");
      }
    }
    for (const r of lv.roofs) {
      const g = roofGeom(r);
      const rf = roofFinish(r), tile = rf && { hatch: "tile" as const, name: finishName(rf), finish: rf, tag: roofTag(r, rf) };
      if (!fr.cut && r.kind !== "flat") {
        // remates del alero: apuntan a la esquina izquierda del alero, la fascia en su canto y el plafón debajo
        const tan = Math.tan((Math.max(0, Math.min(75, r.pitch)) * Math.PI) / 180), lift = r.thick / Math.cos(Math.atan(tan));
        const us = g.outline.map((q) => view(q).u), uL = Math.min(...us), zE = e + r.base - r.overhang * tan;
        notes.push({ u: uL, z: zE + lift / 2, text: trimName(fasciaOf(r)) });
        if (r.overhang > 0.05) notes.push({ u: uL + Math.min(0.4, r.overhang * 0.6), z: zE - 0.02, text: trimName(soffitOf(r)) });
        notes.push({ u: uL + 0.02, z: zE - 0.06, text: gutterName() });
        // el tramo inclinado visto más a la derecha que baja hacia la derecha (alero del hastial o limatesa);
        // a la izquierda van las notas del alero
        let best: { u: number; z: number } | null = null;
        for (const f of g.faces) f.forEach((a, i) => {
          const b = f[(i + 1) % f.length], A = { u: view(a).u, z: e + a.z }, B = { u: view(b).u, z: e + b.z };
          const [P, Q] = A.u < B.u ? [A, B] : [B, A], du = Q.u - P.u;
          if (du < 0.4 || Math.abs((P.z - Q.z) / du - tan) > 0.03 * Math.max(1, tan)) return;
          const m = { u: (P.u + Q.u) / 2, z: (P.z + Q.z) / 2 };
          if (!best || m.u > best.u) best = m;
        });
        if (best) pitches.push({ ...(best as { u: number; z: number }), tan, pitch: r.pitch });
      }
      if (r.kind !== "flat") roofTrims(r, g, e);
      for (const f of g.faces) face(f.map((q) => ({ ...q, z: e + q.z })), "roof", 0, tile);
      for (const f of g.gables) {
        // el hastial lleva el acabado del muro sobre el que se levanta
        const w = gableWall(lv.walls, f), fin = wallFinish(w);
        face(f.map((q) => ({ ...q, z: e + q.z })), "wall", 0, fin ? { hatch: "solid", name: finishName(fin), finish: fin } : w ? { hatch: wallType(w.type).hatch, name: wallMaterial(wallType(w.type)) } : undefined);
      }
      // buhardillas: techo con el material de la cubierta, frente y costados de muro y la ventana
      for (const dm of r.dormers ?? []) {
        const dg = dormerGeom(r, dm);
        if (!dg) continue;
        const up = (f: P3[]) => f.map((q) => ({ ...q, z: e + q.z }));
        for (const f of dg.roof) face(up(f), "roof", 0, tile);
        for (const f of dg.walls) face(up(f), "wall", 0);
        dg.glass.forEach((f, i) => face(up(f), "glass", 1e-3, undefined, { kind: "window", style: dg.styles[i] }));
      }
      // canto del alero
      const zt = e + g.faces[0][0].z;
      tops.push(r.kind === "flat" ? { tag: "N.L.A.", elev: zt } : { tag: "Cumbrera", elev: e + Math.max(...g.faces.flatMap((f) => f.map((q) => q.z))) });
      prism(g.outline, zt - r.thick, zt, "roof", false, r.kind === "flat" ? r.holes ?? [] : []);
      // pretil de la azotea: anillo de muro sobre el borde de la losa, cortado en los cortes
      const pp = parapet(r);
      if (pp) { prism(pp.outer, e + pp.z, e + pp.z + pp.h, "wall", true, [pp.inner]); tops.push({ tag: "Pretil", elev: e + pp.z + pp.h }); }
      if (!fr.cut) continue;
      // faldones cortados: la línea de corte sobre la cara superior, con el espesor medido en vertical
      const lift = r.kind === "flat" ? r.thick : r.thick / Math.cos((Math.max(0, Math.min(75, r.pitch)) * Math.PI) / 180);
      // azotea con huecos: la losa cortada solo donde hay losa
      if (r.kind === "flat" && r.holes?.length) { for (const [ua, ub] of cutSpans(g.outline, r.holes)) rect(ua, ub, zt - lift, zt); }
      else for (const f of g.faces) {
        const seg = cutPolygon(f.map((q) => ({ ...q, z: e + q.z })), ahead, view);
        if (seg) { const [A, B] = seg; faces.push({ pts: [A, B, { u: B.u, z: B.z - lift }, { u: A.u, z: A.z - lift }], depth: 0, kind: "cut", cut: true }); }
      }
      for (const f of g.gables) {
        const seg = cutPolygon(f.map((q) => ({ ...q, z: e + q.z })), ahead, view);
        if (!seg) continue;
        const u = (seg[0].u + seg[1].u) / 2, z0 = Math.min(seg[0].z, seg[1].z), z1 = Math.max(seg[0].z, seg[1].z);
        // el hastial tiene el espesor del muro sobre el que se levanta
        const w = wallCuts.find((c) => u > c.ua - 0.02 && u < c.ub + 0.02 && Math.abs(c.top - z0) < 0.05);
        rect(w ? w.ua : u - 0.1, w ? w.ub : u + 0.1, z0, z1);
      }
    }
    if (!fr.cut) continue;
    for (const st of lv.stairs) {
      // peldaños macizos, como en el 3D
      for (const pc of stairGeom(st).pieces) prism(pc.pts, e + pc.z0, e + pc.z, "stair");
    }
    for (const f of lv.furniture) for (const s of furnitureSolids(f.kind)) {
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => furnitureToPlan(f, { x: s.x + (i * s.w) / 2, y: s.y + (j * s.d) / 2 }));
      prism(c, e + s.z0, e + s.z0 + s.h, "furn", false);
    }
  }
  faces.sort((a, b) => (a.cut ? 1 : 0) - (b.cut ? 1 : 0) || a.depth - b.depth);
  let u0 = Infinity, u1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const f of faces) for (const q of f.pts) { u0 = Math.min(u0, q.u); u1 = Math.max(u1, q.u); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
  if (!faces.length) { u0 = 0; u1 = 1; z0 = 0; z1 = 1; }
  // una marca por altura (al centímetro)
  const seen = new Set<string>();
  // en un corte, la cumbrera que queda detrás del observador no se ve
  const top = tops.filter((t) => { const k = `${t.tag}${t.elev.toFixed(2)}`; if (seen.has(k) || t.elev > z1 + 0.01) return false; seen.add(k); return true; });
  // una nota por texto, en el alero más a la izquierda; un símbolo de pendiente por pendiente
  const nb = new Map<string, (typeof notes)[number]>(), pb = new Map<number, (typeof pitches)[number]>();
  for (const n of notes) if (!nb.has(n.text) || n.u < nb.get(n.text)!.u) nb.set(n.text, n);
  for (const q of pitches) { const k = Math.round(q.pitch * 10); if (!pb.has(k) || q.u > pb.get(k)!.u) pb.set(k, q); }
  return { faces, u0, u1, z0: Math.min(z0, grade), z1, levels: p.levels.map((l) => ({ name: l.name, elev: l.elev })), tops: top, grade, notes: [...nb.values()], pitches: [...pb.values()] };
}

/** Recorta un polígono 3D por el semiespacio f >= 0 (Sutherland–Hodgman). */
function clip(ps: P3[], f: (q: Pt) => number): P3[] {
  const out: P3[] = [];
  ps.forEach((a, i) => {
    const b = ps[(i + 1) % ps.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
  });
  return out;
}

/** Segmento en el que el plano de corte (f = 0) atraviesa un polígono plano convexo, ya proyectado. */
function cutPolygon(ps: P3[], f: (q: Pt) => number, view: (q: Pt) => { u: number }): [{ u: number; z: number }, { u: number; z: number }] | null {
  const hits: { u: number; z: number }[] = [];
  ps.forEach((a, i) => {
    const b = ps[(i + 1) % ps.length], fa = f(a), fb = f(b);
    if ((fa < 0) !== (fb < 0)) {
      const t = fa / (fa - fb), q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      hits.push({ u: view(q).u, z: a.z + (b.z - a.z) * t });
    }
  });
  if (hits.length < 2) return null;
  hits.sort((x, y) => x.u - y.u || x.z - y.z);
  return [hits[0], hits[hits.length - 1]];
}

/** ¿Está q dentro del polígono (u, z)? */
export function insideFace(q: { u: number; z: number }, pts: { u: number; z: number }[]) {
  let r = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.z > q.z) !== (b.z > q.z) && q.u < ((b.u - a.u) * (q.z - a.z)) / (b.z - a.z) + a.u) r = !r;
  }
  return r;
}

const ext = (f: EFace) => {
  let u0 = Infinity, u1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const q of f.pts) { u0 = Math.min(u0, q.u); u1 = Math.max(u1, q.u); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
  return { u0, u1, z0, z1 };
};
const uniq = (vs: number[]) => [...new Set(vs.map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b).filter((v, i, a) => i === 0 || v - a[i - 1] > 0.02);

/**
 * Cadenas de cotas de un alzado o una sección, de dentro hacia fuera:
 * horizontales bajo el terreno (huecos vistos o muros cortados, y el total)
 * y verticales a la izquierda (antepechos y dinteles, niveles y la altura total).
 */
export function elevationDims(el: Elevation): { h: number[][]; v: number[][] } {
  const cut = el.faces.some((f) => f.cut);
  // carpinterías que se ven: no las tapa ninguna cara pintada después
  const visible = el.faces.filter((f, i) => (f.kind === "glass" || f.kind === "door") && !f.cut && (() => {
    const e = ext(f), q = { u: (e.u0 + e.u1) / 2, z: (e.z0 + e.z1) / 2 };
    return !el.faces.slice(i + 1).some((g) => !g.cut && g.kind !== "glass" && g.kind !== "door" && insideFace(q, g.pts));
  })()).map(ext);
  const walls = el.faces.filter((f) => f.kind === "wall" || (f.cut && f.kind === "cut")).map(ext);
  if (!walls.length) return { h: [], v: [] };
  const lo = Math.min(...el.levels.map((l) => l.elev), 0);
  // muros de la planta más baja: los cortados (estrechos y altos) o las caras vistas que arrancan del suelo
  const base = walls.filter((w) => w.z0 < lo + 0.05 && w.z1 > lo + 1);
  const u0 = Math.min(...base.map((w) => w.u0)), u1 = Math.max(...base.map((w) => w.u1));
  const inner = cut
    ? el.faces.filter((f) => f.cut && f.kind === "cut").map(ext)
      // trozos de muro cortados en la planta baja (también antepechos y dinteles si el corte pasa por un hueco)
      .filter((w) => w.u1 - w.u0 < 0.8 && w.z0 < lo + 2.4 && w.z1 > lo + 0.3).flatMap((w) => [w.u0, w.u1])
    : visible.flatMap((o) => [o.u0, o.u1]);
  const clamp = (u: number) => Math.max(u0, Math.min(u1, u));
  const h: number[][] = [];
  if (isFinite(u0) && u1 - u0 > 0.1) {
    const chain = uniq([u0, ...inner.map(clamp), u1]);
    if (chain.length > 2) h.push(chain);
    h.push([u0, u1].map((u) => Math.round(u * 1000) / 1000));
  }
  // en vertical: los antepechos y dinteles vistos entre niveles, los niveles y el total
  // coronación de los muros de cada planta (el arranque del alero o de la azotea)
  const tops = el.levels.map((l) => Math.max(-Infinity, ...walls.filter((w) => Math.abs(w.z0 - l.elev) < 0.05 && w.z1 - w.z0 > 1).map((w) => w.z1))).filter((z) => isFinite(z));
  const lv = uniq([...el.levels.map((l) => l.elev).filter((z) => z < el.z1 - 0.05), ...tops.filter((z) => z < el.z1 - 0.05), 0, el.z1]).filter((z) => z >= lo - 1e-6);
  const v: number[][] = [];
  const ops = uniq([...lv, ...visible.flatMap((o) => [o.z0, o.z1])]);
  if (ops.length > lv.length) v.push(ops);
  if (lv.length > 2) v.push(lv);
  if (lv.length > 1) v.push([lv[0], lv[lv.length - 1]]);
  return { h, v };
}
