import { describe, it, expect } from "vitest";
import { toEn } from "./i18n";
describe("ui i18n", () => {
  it("translates tool prompts", () => {
    expect(toEn("Copiar: selecciona los elementos y pulsa Enter (o el botón otra vez).")).toBe("Copy: select the objects and press Enter (or the button again).");
    expect(toEn("CUBIERTA  Primera esquina del perímetro (a dos aguas, 26.57°, cumbrera en lo largo) [G gira]:")).toBe("ROOF First corner of the perimeter (gable, 26.57°, ridge along the long side) [G rotates]:");
    expect(toEn("Presupuesto")).toBe("Budget");
  });
});
