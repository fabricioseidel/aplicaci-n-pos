import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeDb, clienteFake, type FakeDb } from "@/test/fakeSupabase";

const estado: { db: FakeDb } = { db: crearFakeDb() };

vi.mock("@/lib/api-auth", () => ({
  requireApiAdminOrSeller: async () => ({
    ok: true,
    role: "SELLER",
    userId: "u1",
    session: { user: { email: "caja@olivo.cl", name: "Caja" } },
  }),
}));
vi.mock("@/lib/supabase-server", () => ({
  get supabaseServer() {
    return clienteFake(estado.db);
  },
}));

const PRINCIPAL = "c62cc414-f0f2-45dc-b090-54b8b26311f4";
const SUCURSAL = "f638e5a2-b91b-4d78-8dee-2f2efb229ee8";

beforeEach(() => {
  estado.db = crearFakeDb({
    products: [
      { barcode: "coca", name: "Coca lata", sale_price: 1000, offer_price: null, stock: 10, is_active: true },
      { barcode: "huevos", name: "Huevos x30", sale_price: 6500, offer_price: null, stock: 5, is_active: true },
    ],
    branches: [
      { id: PRINCIPAL, name: "Principal", is_default: true, is_active: true },
      { id: SUCURSAL, name: "Sucursal", is_default: false, is_active: true },
    ],
    branch_stock: [
      { branch_id: PRINCIPAL, product_barcode: "coca", stock: 10 },
      { branch_id: SUCURSAL, product_barcode: "coca", stock: 4 },
    ],
    branch_prices: [{ branch_id: SUCURSAL, product_barcode: "huevos", sale_price: 7000 }],
    product_suppliers: [],
    audit_logs: [],
    cash_shifts: [{ id: "turno-sucursal", status: "OPEN", branch_id: SUCURSAL, started_at: "2026-12-01" }],
    sellers: [],
    sales: [],
  });
  estado.db.rpcs.apply_sale = () => ({ data: 1, error: null });
});

const ctx = (barcode: string) => ({ params: Promise.resolve({ barcode }) });
const put = (barcode: string, body: unknown) =>
  new Request(`http://x/api/products/${barcode}/precio`, { method: "PUT", body: JSON.stringify(body) });
const producto = (barcode: string) => estado.db.tablas.products.find((p) => p.barcode === barcode)!;
const propio = (branch: string, barcode: string) =>
  estado.db.tablas.branch_prices.find((p) => p.branch_id === branch && p.product_barcode === barcode)?.sale_price;

describe("PUT /api/products/:barcode/precio", () => {
  it("en la Sucursal guarda su precio propio y la principal no cambia", async () => {
    const { PUT } = await import("./[barcode]/precio/route");
    const res = await PUT(put("coca", { precio: 1200, branchId: SUCURSAL, atiende: "Mariana" }), ctx("coca"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.producto).toMatchObject({ price: 1200, precioDeSede: true });
    expect(body.sede).toBe("Sucursal");
    expect(producto("coca").sale_price).toBe(1000);
    expect(propio(SUCURSAL, "coca")).toBe(1200);
    const log = estado.db.tablas.audit_logs[0] as { actor: string; details: { cambiosDePrecio: unknown[] } };
    expect(log.actor).toMatch(/^Mariana/);
    expect(log.details.cambiosDePrecio).toEqual([
      { barcode: "coca", nombre: "Coca lata", campo: "sale_price", antes: 1000, despues: 1200, sede: "Sucursal" },
    ]);
  });

  it("en la principal cambia la ficha y no borra el precio propio de la Sucursal", async () => {
    const { PUT } = await import("./[barcode]/precio/route");
    const res = await PUT(put("huevos", { precio: 6800, branchId: PRINCIPAL }), ctx("huevos"));
    expect(res.status).toBe(200);
    expect(producto("huevos").sale_price).toBe(6800);
    expect(propio(SUCURSAL, "huevos")).toBe(7000);
  });

  it("'todas las sedes' cambia la ficha y quita los precios propios", async () => {
    const { PUT } = await import("./[barcode]/precio/route");
    const res = await PUT(put("huevos", { precio: 6900, branchId: SUCURSAL, todasLasSedes: true }), ctx("huevos"));
    expect(res.status).toBe(200);
    expect(producto("huevos").sale_price).toBe(6900);
    expect(propio(SUCURSAL, "huevos")).toBeUndefined();
  });

  it("rechaza un precio inválido", async () => {
    const { PUT } = await import("./[barcode]/precio/route");
    const res = await PUT(put("coca", { precio: 0, branchId: SUCURSAL }), ctx("coca"));
    expect(res.status).toBe(400);
  });

  it("DELETE: la Sucursal vuelve a cobrar el precio de la principal", async () => {
    const { DELETE } = await import("./[barcode]/precio/route");
    const res = await DELETE(
      new Request(`http://x/api/products/huevos/precio?branchId=${SUCURSAL}`, { method: "DELETE" }),
      ctx("huevos")
    );
    expect(res.status).toBe(200);
    expect((await res.json()).producto.price).toBe(6500);
    expect(propio(SUCURSAL, "huevos")).toBeUndefined();
  });
});

describe("catálogo y ficha con el precio de la sede", () => {
  it("GET /api/products?branchId= trae el precio propio de la sede", async () => {
    const { GET } = await import("./route");
    const res = await GET(new Request(`http://x/api/products?branchId=${SUCURSAL}`));
    const { items } = (await res.json()) as { items: Array<{ id: string; price: number; precioDeSede?: boolean }> };
    expect(items.find((p) => p.id === "huevos")).toMatchObject({ price: 7000, precioDeSede: true });
    expect(items.find((p) => p.id === "coca")?.price).toBe(1000);
  });

  it("en la principal el catálogo trae el precio de la ficha", async () => {
    const { GET } = await import("./route");
    const res = await GET(new Request(`http://x/api/products?branchId=${PRINCIPAL}`));
    const { items } = (await res.json()) as { items: Array<{ id: string; price: number }> };
    expect(items.find((p) => p.id === "huevos")?.price).toBe(6500);
  });

  it("GET ficha en la Sucursal: precio de la sede y lista de precios por sede", async () => {
    const { GET } = await import("./[barcode]/route");
    const res = await GET(new Request(`http://x/api/products/huevos?branchId=${SUCURSAL}`), ctx("huevos"));
    const body = await res.json();
    expect(body.fila.sale_price).toBe(7000);
    expect(body.sede).toMatchObject({ id: SUCURSAL, esPrincipal: false });
    expect(body.precios).toEqual([
      { id: PRINCIPAL, nombre: "Principal", esPrincipal: true, precio: 6500, propio: false },
      { id: SUCURSAL, nombre: "Sucursal", esPrincipal: false, precio: 7000, propio: true },
    ]);
  });

  it("PATCH en la Sucursal: el precio va a la sede y la oferta es de todas", async () => {
    const { PATCH } = await import("./[barcode]/route");
    const res = await PATCH(
      new Request("http://x/api/products/huevos", {
        method: "PATCH",
        body: JSON.stringify({
          changes: { sale_price: 7200, offer_price: 6000 },
          expected: { sale_price: 7000, offer_price: null },
          branchId: SUCURSAL,
        }),
      }),
      ctx("huevos")
    );
    expect(res.status).toBe(200);
    expect((await res.json()).fila.sale_price).toBe(7200);
    expect(producto("huevos")).toMatchObject({ sale_price: 6500, offer_price: 6000 });
    expect(propio(SUCURSAL, "huevos")).toBe(7200);
  });

  it("PATCH en la Sucursal con un precio que otro ya cambió: 409", async () => {
    const { PATCH } = await import("./[barcode]/route");
    const res = await PATCH(
      new Request("http://x/api/products/huevos", {
        method: "PATCH",
        body: JSON.stringify({ changes: { sale_price: 7200 }, expected: { sale_price: 6500 }, branchId: SUCURSAL }),
      }),
      ctx("huevos")
    );
    expect(res.status).toBe(409);
    expect(propio(SUCURSAL, "huevos")).toBe(7000);
  });
});

describe("POST /api/sales con precio de la sede", () => {
  const vender = async (total: number, unit: number) => {
    const { POST } = await import("../sales/route");
    return POST(
      new Request("http://x/api/sales", {
        method: "POST",
        body: JSON.stringify({
          clientSaleId: `c-${total}`,
          total,
          branchId: SUCURSAL,
          items: [{ barcode: "huevos", name: "Huevos x30", qty: 1, unit_price: unit, subtotal: unit }],
        }),
      })
    );
  };

  it("la Sucursal cobra su precio propio", async () => {
    const res = await vender(7000, 7000);
    expect(res.status).toBeLessThan(300);
  });

  it("cobrar el precio de la principal en la Sucursal avisa el precio correcto", async () => {
    const res = await vender(6500, 6500);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("PRICE_CHANGED");
    expect(body.items[0]).toMatchObject({ barcode: "huevos", price: 7000 });
  });
});
