import { describe, it, expect } from "vitest";
import { TEMPLATES } from "../templates";
import { sampleProject } from "../model";
import { elevation } from "../elevation";
import { roofUnderside, wallTop } from "../roofClip";
import { dir, loc } from "../geometry";

describe("muros bajo la cubierta", () => {
  it("en las plantillas ningún muro atraviesa el techo, así que ninguno se recorta de más", () => {
    for (const t of TEMPLATES) {
      const lv = t.build().levels[0];
      for (const w of lv.walls) {
        const tp = wallTop(lv, w, 0, dir(w).L);
        // a lo sumo unos centímetros donde el faldón pasa justo sobre el eje
        if (tp) expect(Math.min(...tp.map((q) => q.h))).toBeGreaterThan(w.height - 0.1);
      }
    }
  });

  it("un muro más alto que la cubierta se recorta a la cara inferior del faldón", () => {
    const p = sampleProject(), lv = p.levels[0];
    expect(lv.roofs.length).toBeGreaterThan(0);
    for (const w of lv.walls) w.height = 6;
    for (const w of lv.walls) {
      const L = dir(w).L, tp = wallTop(lv, w, 0, L);
      expect(tp).not.toBeNull();
      for (const q of tp!) {
        const u = roofUnderside(lv.roofs, loc(w, Math.max(0, Math.min(L, q.s)), 0));
        expect(q.h).toBeLessThanOrEqual(Math.min(6, u) + 1e-6);
      }
    }
    // en los alzados, ningún muro llega más alto que la cumbrera
    const el = elevation(p, "S"), ridge = Math.max(...el.faces.filter((f) => f.kind === "roof").flatMap((f) => f.pts.map((q) => q.z)));
    const wallTopZ = Math.max(...el.faces.filter((f) => f.kind === "wall").flatMap((f) => f.pts.map((q) => q.z)));
    expect(wallTopZ).toBeLessThan(ridge);
  });

  it("un ala de una planta con muros a la altura del nivel de arriba: se recortan los de la cubierta baja, no el medianero bajo el vuelo", () => {
    const p = sampleProject(), lv = p.levels[0], r = lv.roofs[0];
    for (const w of lv.walls) w.height = r.base + 0.3;
    const x0 = Math.min(r.x1, r.x2), y0 = Math.min(r.y1, r.y2), y1 = Math.max(r.y1, r.y2);
    // muro fuera del contorno de la cubierta, bajo el vuelo del hastial
    const med = { ...lv.walls[0], id: 9999, x1: x0 - 0.1, y1: y0, x2: x0 - 0.1, y2: y1 };
    lv.walls.push(med);
    expect(wallTop(lv, med, 0, dir(med).L)).toBeNull();
    const clipped = lv.walls.filter((w) => w !== med && wallTop(lv, w, 0, dir(w).L));
    expect(clipped.length).toBeGreaterThan(0);
  });
});
