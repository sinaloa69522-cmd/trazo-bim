import { describe, expect, it } from "vitest";
import { normalizeProject, sampleProject } from "../model";
import { cleanSheetEdits, clearSheet, sheetEditCount, withNote, withText } from "../sheetEdits";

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
});
