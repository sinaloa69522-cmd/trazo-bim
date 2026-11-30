// Muros bajo una cubierta: un muro más alto que la cara inferior del faldón o de la azotea que tiene encima
// atravesaría el techo (en el 3D, los alzados y las secciones). Se recorta su coronación a esa cara inferior,
// como "enlazar la parte superior a la cubierta" en un programa BIM.

import { dir, loc, roofGeom, type Pt } from "./geometry";
import type { Model, Roof, Wall } from "./model";

type P3 = { x: number; y: number; z: number };

function inPoly(q: Pt, ps: Pt[], tol = 1e-6) {
  let r = false;
  for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) {
    const a = ps[i], b = ps[j];
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  if (r) return true;
  // sobre el borde (un muro justo bajo la cumbrera o una limatesa)
  for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) {
    const a = ps[i], b = ps[j], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
    if (Math.hypot(a.x + dx * t - q.x, a.y + dy * t - q.y) < tol) return true;
  }
  return false;
}

/** Altura del plano de una cara (3 primeros vértices no alineados) en (x, y). */
function zOn(f: P3[], q: Pt): number | null {
  const a = f[0];
  for (let i = 1; i + 1 < f.length; i++) {
    const b = f[i], c = f[i + 1];
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.abs(nz) < 1e-9) continue;
    return a.z - (nx * (q.x - a.x) + ny * (q.y - a.y)) / nz;
  }
  return null;
}

/** Cara inferior de las cubiertas del nivel en el punto (sobre el piso del nivel), o Infinity si no hay ninguna encima. */
export function roofUnderside(roofs: Roof[], q: Pt, geoms = roofs.map(roofGeom)): number {
  let best = Infinity;
  for (const [k, r] of roofs.entries()) {
    const g = geoms[k];
    // solo lo que queda sobre el contorno de muros de la cubierta: el vuelo del alero o del hastial no corona
    // a un muro que está fuera (el muro medianero con la parte de dos plantas, por ejemplo)
    const t = 0.02;
    if (q.x < Math.min(r.x1, r.x2) - t || q.x > Math.max(r.x1, r.x2) + t || q.y < Math.min(r.y1, r.y2) - t || q.y > Math.max(r.y1, r.y2) + t) continue;
    if (r.kind === "flat") {
      if (r.holes?.some((h) => inPoly(q, h))) continue;
      best = Math.min(best, g.faces[0][0].z - r.thick);
      continue;
    }
    const lift = r.thick / Math.cos((Math.max(0, Math.min(75, r.pitch)) * Math.PI) / 180);
    let top = Infinity;
    for (const f of g.faces) if (inPoly(q, f, 0.01)) { const z = zOn(f, q); if (z !== null) top = Math.min(top, z); }
    if (isFinite(top)) best = Math.min(best, top - lift);
  }
  return best;
}

/**
 * Coronación de un muro recortada por las cubiertas de su nivel: puntos (s a lo largo del eje, altura sobre el piso)
 * de s0 a s1, o null si el muro queda entero bajo ellas (o no tiene ninguna encima).
 */
export function wallTop(m: Model, w: Wall, s0: number, s1: number): { s: number; h: number }[] | null {
  if (!m.roofs.length || w.curve) return null;
  const { L } = dir(w), H = w.height;
  const n = Math.max(2, Math.ceil((s1 - s0) / 0.1));
  const pts: { s: number; h: number }[] = [], geoms = m.roofs.map(roofGeom);
  let cut = false;
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0) * i) / n, u = roofUnderside(m.roofs, loc(w, Math.max(0, Math.min(L, s)), 0), geoms);
    if (u < H - 0.02) cut = true;
    pts.push({ s, h: Math.max(0.05, Math.min(H, u)) });
  }
  if (!cut) return null;
  // fuera los puntos intermedios alineados
  return pts.filter((p, i) => {
    if (i === 0 || i === pts.length - 1) return true;
    const a = pts[i - 1], b = pts[i + 1];
    return Math.abs(a.h + ((b.h - a.h) * (p.s - a.s)) / (b.s - a.s) - p.h) > 1e-4;
  });
}

/** Altura del muro recortado en s. */
export function topAt(top: { s: number; h: number }[] | null, s: number, H: number): number {
  if (!top) return H;
  if (s <= top[0].s) return top[0].h;
  for (let i = 1; i < top.length; i++) if (s <= top[i].s) {
    const a = top[i - 1], b = top[i];
    return a.h + ((b.h - a.h) * (s - a.s)) / (b.s - a.s || 1);
  }
  return top[top.length - 1].h;
}
