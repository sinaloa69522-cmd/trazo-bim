import { describe, expect, it } from "vitest";
import { normalizeProject, sampleProject } from "../model";
import { cleanSheetEdits, clearSheet, dashOf, linePath, sheetEditCount, withLine, withNote, withText } from "../sheetEdits";

describe("láminas editables", () => {
  it("reemplaza y restituye textos por lámina", () => {
    let e = withText(undefined, "plan:0", "Proyecto#0", "Casa Ruiz");
    e = withText(e, "plan:0", "E 1:100#0", "");
    expect(e?.text?.["plan:0"]).toEqual({ "Proyecto#0": "Casa Ruiz", "E 1:100#0": "" });
    e = withText(e, "plan:0", "Proyecto#0", null);
    expect(sheetEditCount(e, "plan:0")).toBe(1);
    expect(clearSheet(e, "plan:0")).toBeUndefined();
  });
  it("agrega, mueve y quita textos libres", () => {
    let e = withNote(undefined, "fach:0", "a", { x: 50, y: 60, text: "Ver detalle 3" });
    e = withNote(e, "fach:0", "a", { x: 80 });
    expect(e?.notes?.["fach:0"]?.[0]).toMatchObject({ x: 80, y: 60, text: "Ver detalle 3", size: 9 });
    expect(withNote(e, "fach:0", "a", null)).toBeUndefined();
  });
  it("se guarda con el proyecto y limpia lo que no sirve", () => {
    const p = sampleProject();
    p.info.sheetEdits = { text: { "plan:0": { "x#0": "y", bad: 3 as unknown as string } }, notes: { "plan:0": [{ id: "n", x: 1, y: 2, text: "hola", size: 999 }, { x: "no" } as never] } };
    const q = normalizeProject(JSON.parse(JSON.stringify(p)));
    expect(q.info.sheetEdits).toEqual({ text: { "plan:0": { "x#0": "y" } }, notes: { "plan:0": [{ id: "n", x: 1, y: 2, text: "hola", size: 9 }] } });
    expect(cleanSheetEdits({})).toBeUndefined();
  });
  it("dibuja líneas de todo tipo y las limpia al cargar", () => {
    let e = withLine(undefined, "fach:0", "a", { kind: "line", pts: [[10, 10], [50, 10]], style: "dashed", w: 0.35 });
    e = withLine(e, "fach:0", "b", { kind: "curve", pts: [[0, 0], [10, 5], [20, 0]], style: "dotted" });
    e = withLine(e, "fach:0", "c", { kind: "arc", pts: [[0, 0], [10, 10], [20, 0]] });
    expect(sheetEditCount(e, "fach:0")).toBe(3);
    expect(linePath(e!.lines!["fach:0"][1])).toMatch(/^M0 0C/);
    expect(dashOf("solid", 0.25)).toBeUndefined();
    expect(dashOf("dashed", 0.7)).toBe("6 3");
    // sin puntos suficientes o con tipo desconocido no se guarda
    expect(withLine(undefined, "x", "z", { kind: "arc", pts: [[0, 0], [1, 1]] })).toBeUndefined();
    expect(cleanSheetEdits({ lines: { x: [{ kind: "nube", pts: [[0, 0], [1, 1]] } as never] } })).toBeUndefined();
    e = withLine(e, "fach:0", "a", { style: "dashdot", color: "#c62828" });
    expect(e!.lines!["fach:0"][0]).toMatchObject({ style: "dashdot", color: "#c62828", w: 0.35 });
    expect(clearSheet(e, "fach:0")).toBeUndefined();
  });
  it("el arco pasa por su punto de en medio", () => {
    // semicírculo de radio 10 hacia abajo (y crece hacia abajo en la hoja) y hacia arriba
    expect(linePath({ kind: "arc", pts: [[0, 0], [10, 10], [20, 0]] })).toBe("M0 0A10 10 0 0 0 20 0");
    expect(linePath({ kind: "arc", pts: [[0, 0], [10, -10], [20, 0]] })).toBe("M0 0A10 10 0 0 1 20 0");
    // tres cuartos de círculo: arco mayor
    expect(linePath({ kind: "arc", pts: [[10, 0], [0, 10], [20, 10]] })).toMatch(/ 0 1 [01] 20 10$/);
  });
});
