import { afterEach, describe, expect, it } from "vitest";
import { elevation } from "../elevation";
import { fasciaOf, pitchText, roofTag, soffitOf, finish } from "../finishes";
import { sampleProject } from "../model";
import { setUnitSystem } from "../units";
const setImperial = (v: boolean) => setUnitSystem(v ? "imperial" : "metric");

describe("notas de materiales en fachadas", () => {
  afterEach(() => setImperial(false));
  it("rotula la pendiente como se usa en cada país", () => {
    setImperial(true);
    expect(pitchText((Math.atan(6 / 12) * 180) / Math.PI).text).toBe("6:12");
    setImperial(false);
    expect(pitchText(45).text).toBe("pendiente 100 %");
  });
  it("la cubierta lleva material, tipo y pendiente; el alero su fascia, plafón y canalón", () => {
    const p = sampleProject(), r = p.levels[0].roofs[0];
    r.kind = "hip"; r.pitch = (Math.atan(6 / 12) * 180) / Math.PI;
    setImperial(true);
    expect(roofTag(r, finish("asphalt-arch")!)).toBe("Architectural asphalt shingles — hip roof, 6:12");
    expect(fasciaOf(r).id).toBe("fc-1x8");
    r.soffit = "alum-vented";
    expect(soffitOf(r).en).toBe("Vented aluminum soffit");
    const el = elevation(p, "S");
    expect(el.notes?.map((n) => n.text)).toEqual(expect.arrayContaining(["Fiber cement fascia 1×8, painted", "Vented aluminum soffit"]));
    expect(el.faces.some((f) => f.mat?.tag?.includes("hip roof, 6:12"))).toBe(true);
    // en la de cuatro aguas se ve la limatesa: lleva el símbolo de pendiente
    expect(el.pitches?.[0]?.tan).toBeCloseTo(0.5, 3);
    setImperial(false);
    expect(fasciaOf({ ...r, fascia: undefined }).name).toBe("Canto de losa aplanado con gotero");
  });
});
