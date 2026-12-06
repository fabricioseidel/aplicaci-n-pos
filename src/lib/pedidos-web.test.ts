import { describe, it, expect } from "vitest";
import { desdeFila, lineasTicketPedido, nuevos } from "./pedidos-web";
import { TICKET_COLS } from "./print/cierreLines";

const fila = {
  id: "398d9c3a-e7b5-4891-bc0c-dc5a6efeb168",
  created_at: "2026-12-07T14:03:40Z",
  status: "processing",
  payment_status: "paid",
  payment_method: "mercadopago",
  shipping_method: "flash",
  shipping_cost: 2990,
  subtotal: 12500,
  total: 15490,
  discount_amount: 0,
  coupon_code: null,
  express_status: "pickup",
  express_tracking_url: "https://direct-order.uber.com/cl/orders/x",
  shipping_address: {
    fullName: "María González",
    phone: "+56912345678",
    email: "maria@example.com",
    address: "Av. Irarrázaval 3000",
    apartment: "504",
    city: "Ñuñoa",
  },
  order_items: [
    { name: "Harina De Maíz PAN Blanca 1 kg con un nombre larguísimo para probar el corte", quantity: 3, price: 1800 },
    { name: "Coca-Cola 1,5 L", quantity: 2, price: 2550 },
  ],
};

describe("pedidos web en la caja", () => {
  it("arma el pedido desde la fila de la web", () => {
    const p = desdeFila(fila);
    expect(p.numero).toBe("398D9C");
    expect(p.envio).toBe("flash");
    expect(p.cliente.nombre).toBe("María González");
    expect(p.direccion).toBe("Av. Irarrázaval 3000, Depto 504, Ñuñoa");
    expect(p.items).toHaveLength(2);
    expect(p.uber?.estado).toBe("pickup");
  });

  it("en retiro no muestra dirección y el cupón que cubre todo se ve como tal", () => {
    const p = desdeFila({ ...fila, shipping_method: "pickup", payment_method: "cupon", total: 0 });
    expect(p.direccion).toBeNull();
    expect(p.pagadoCon).toBe("Cupón (sin cobro)");
    expect(p.uber).toBeNull();
  });

  it("el ticket entra en 32 columnas y dice qué preparar", () => {
    const lineas = lineasTicketPedido(desdeFila(fila));
    for (const l of lineas) expect(l.length).toBeLessThanOrEqual(TICKET_COLS);
    const texto = lineas.join("\n");
    expect(texto).toContain("#398D9C");
    expect(texto).toContain("FLASH (Uber)");
    expect(texto).toContain("3 x Harina");
    expect(texto).toContain("TOTAL");
  });

  it("la primera revisión no suena; después, sólo lo que no estaba", () => {
    const a = desdeFila(fila);
    const b = desdeFila({ ...fila, id: "aaaaaaaa-0000-0000-0000-000000000000" });
    expect(nuevos(null, [a])).toEqual([]);
    expect(nuevos(new Set([a.id]), [a, b]).map((p) => p.id)).toEqual([b.id]);
  });
});
