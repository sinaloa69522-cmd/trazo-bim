import { describe, expect, it } from "vitest";
import { toEnglish, toSpanish } from "../names";
import { Editor } from "../../editor/Editor";
import { setUnitSystem } from "../units";
import { wallSchedule } from "../schedules";

describe("láminas de EE.UU. en inglés", () => {
  it("traduce los nombres usuales de niveles y espacios, ida y vuelta", () => {
    expect(toEnglish("Recámara 2")).toBe("Bedroom 2");
    expect(toEnglish("Planta baja")).toBe("First Floor");
    expect(toEnglish("Planta 2")).toBe("Third Floor");
    expect(toEnglish("baño")).toBe("Bath");
    expect(toEnglish("Cuarto de Juegos")).toBe("Cuarto de Juegos");
    expect(toSpanish("Bedroom 2")).toBe("Recámara 2");
    expect(toSpanish("Second Floor")).toBe("Planta alta");
    expect(toSpanish("Living / Dining")).toBe("Estar-comedor");
  });
  it("al cambiar de país cambian nombres, proyecto y tipos de muro", () => {
    const ed = new Editor();
    ed.loadSample();
    ed.setUnits("imperial");
    expect(ed.project.levels[0].name).toBe("First Floor");
    expect(ed.project.levels[0].rooms.map((r) => r.name)).toEqual(["Bedroom", "Bath", "Living / Dining"]);
    expect(ed.project.info.name).toBe("Single-family residence");
    expect(wallSchedule(ed.project).map((w) => w.material)).toContain("Clay brick");
    ed.setUnits("metric");
    expect(ed.project.levels[0].rooms.map((r) => r.name)).toEqual(["Recámara", "Baño", "Estar-comedor"]);
    setUnitSystem("metric");
  });
});
