import { describe, it, expect } from "vitest";
import { diasPedidos, DIAS_MAXIMOS_CAMBIOS } from "./edicion";

describe("diasPedidos (historial de precios)", () => {
  it("sin valor usa el período por defecto", () => {
    expect(diasPedidos(null, 1)).toBe(1);
    expect(diasPedidos(null, 365)).toBe(365);
  });
  it("acepta 7 y 30 días", () => {
    expect(diasPedidos("7", 1)).toBe(7);
    expect(diasPedidos("30", 1)).toBe(30);
  });
  it("ignora basura y no pasa del máximo", () => {
    expect(diasPedidos("0", 1)).toBe(1);
    expect(diasPedidos("-3", 1)).toBe(1);
    expect(diasPedidos("abc", 1)).toBe(1);
    expect(diasPedidos("99999", 1)).toBe(DIAS_MAXIMOS_CAMBIOS);
  });
});
