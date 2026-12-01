import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase-server";
import { requireApiAdminOrSeller } from "@/lib/api-auth";
import { errorResponse } from "@/lib/api-response";
import { mapSupaToUI } from "@/services/products";
import { validarCambios, type Cambios } from "@/lib/products/edicion";
import {
  actorDe,
  codigosConCostoDeProveedor,
  conColumnasDeProducto,
  filaParaRol,
  registrarCambiosDePrecio,
  stockEnSucursal,
  sucursalOPorDefecto,
  type CambioDePrecio,
} from "@/server/productos.service";
import {
  conPrecioDeSede,
  fijarPrecioDeSede,
  preciosDeSede,
  preciosPorSede,
  quitarPrecioDeSede,
  sedeDe,
  sedesActivas,
} from "@/server/precios-sede.service";
import type { SupaProduct } from "@/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ barcode: string }> };

const mismoNumero = (a: unknown, b: unknown) =>
  a === null || a === undefined || b === null || b === undefined
    ? (a ?? null) === (b ?? null)
    : Math.abs(Number(a) - Number(b)) < 0.005;

async function leerFila(barcode: string) {
  const { data, error } = await conColumnasDeProducto((cols) =>
    supabaseServer.from("products").select(cols).eq("barcode", barcode).maybeSingle()
  );
  if (error) throw error;
  return (data as unknown as SupaProduct & Record<string, unknown>) ?? null;
}

/**
 * GET /api/products/:barcode?branchId= — la ficha fresca, incluidos los
 * desactivados. La ficha se abre siempre con esto y no con el catálogo
 * cacheado: el catálogo redondea el precio y puede tener horas.
 *
 * `fila` va sin redondear: es la base del `expected` del PATCH.
 */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await requireApiAdminOrSeller();
  if (!auth.ok) return auth.response;

  try {
    const { barcode } = await ctx.params;
    const fila = await leerFila(decodeURIComponent(barcode));
    if (!fila) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });

    const branchParam = new URL(req.url).searchParams.get("branchId");
    const branchId = await sucursalOPorDefecto(branchParam);
    const sede = sedeDe(await sedesActivas().catch(() => []), branchParam);
    const [conProveedor, stockSucursal, precios] = await Promise.all([
      codigosConCostoDeProveedor([fila.barcode]),
      branchId ? stockEnSucursal(fila.barcode, branchId) : Promise.resolve(Number(fila.stock ?? 0)),
      preciosPorSede(fila.barcode, fila.sale_price === null ? null : Number(fila.sale_price)).catch(() => []),
    ]);

    // El precio de la ficha es el de la sede donde se abre: es el que se edita.
    const propio = sede && !sede.esPrincipal ? precios.find((p) => p.id === sede.id && p.propio) : undefined;
    const enSede = propio ? { ...fila, sale_price: propio.precio } : fila;
    const visible = filaParaRol(enSede, auth.role);
    return NextResponse.json({
      fila: visible,
      producto: mapSupaToUI(visible as SupaProduct),
      costoDelProveedor: conProveedor.has(fila.barcode),
      stockSucursal,
      branchId,
      sede,
      precios,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

/**
 * PATCH /api/products/:barcode — guarda SÓLO los campos que cambiaron.
 * Body: { changes, expected?, atiende?, branchId?, todasLasSedes? }
 *
 * - `changes`: lista blanca de `validarCambios`. `stock` se rechaza con 400:
 *   el stock se mueve con "Ajustar stock" (`/stock`), nunca desde la ficha.
 * - `expected`: el valor original de cada campo cambiado. Si otra persona
 *   cambió ese mismo campo mientras se editaba, no se pisa: 409 con la fila
 *   actual. No se usa `updated_at` porque cada venta lo toca (trigger del
 *   stock) y daría conflictos falsos todo el día.
 * - El costo (`purchase_price`) sólo lo cambia un ADMIN, y sólo en productos
 *   sin proveedor con costo (en esos lo fija el proveedor; ver
 *   `products_purchase_price_derivado`).
 * - Cada cambio de precio u oferta queda en `audit_logs` con quién atendía.
 * - El precio normal es el de la sede (`branchId`): fuera de la principal se
 *   guarda como precio propio de esa sede y la principal no cambia. Con
 *   `todasLasSedes` se cambia el de la principal y se borran los propios.
 *   La oferta es una sola para todas las sedes.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await requireApiAdminOrSeller();
  if (!auth.ok) return auth.response;

  try {
    const { barcode: raw } = await ctx.params;
    const barcode = decodeURIComponent(raw);
    const body = (await req.json().catch(() => null)) as {
      changes?: unknown;
      expected?: Record<string, unknown>;
      atiende?: unknown;
      branchId?: unknown;
      todasLasSedes?: unknown;
    } | null;

    const valid = validarCambios(body?.changes);
    if (!valid.ok) return NextResponse.json({ error: valid.error }, { status: 400 });
    const changes: Cambios = valid.changes;

    if ("purchase_price" in changes) {
      if (auth.role !== "ADMIN") {
        return NextResponse.json({ error: "Sólo un administrador cambia el costo" }, { status: 403 });
      }
      const conProveedor = await codigosConCostoDeProveedor([barcode]);
      if (conProveedor.has(barcode)) {
        return NextResponse.json(
          { error: "El costo de este producto lo fija su proveedor: se cambia en OlivoWeb → Precios" },
          { status: 409 }
        );
      }
    }

    const antes = await leerFila(barcode);
    if (!antes) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });

    const expected: Record<string, unknown> =
      body?.expected && typeof body.expected === "object" ? { ...body.expected } : {};

    // ── Precio de la sede ──────────────────────────────────────────────────
    const sedes = await sedesActivas();
    const sede = sedeDe(sedes, body?.branchId);
    const enOtraSede = Boolean(sede && !sede.esPrincipal);
    const todas = body?.todasLasSedes === true || sedes.length <= 1;
    const propiosAntes = enOtraSede ? await preciosDeSede(sede!.id, [barcode]) : null;
    const vigenteAntes = conPrecioDeSede(antes, propiosAntes).sale_price;
    let precioDeSede: number | null = null;
    if ("sale_price" in changes && enOtraSede) {
      // Lo que vio quien editaba es el precio de la sede, no el de la principal.
      if ("sale_price" in expected && !mismoNumero(expected.sale_price, vigenteAntes)) {
        const visible = filaParaRol(conPrecioDeSede(antes, propiosAntes), auth.role);
        return NextResponse.json(
          {
            error: "Alguien cambió el precio mientras editabas",
            conflicto: true,
            fila: visible,
            producto: mapSupaToUI(visible as SupaProduct),
          },
          { status: 409 }
        );
      }
      delete expected.sale_price;
      if (!todas) {
        precioDeSede = changes.sale_price as number;
        delete changes.sale_price;
      }
    }

    const soloPrecioDeSede = Object.keys(changes).length === 0;
    const { data, error } = soloPrecioDeSede
      ? { data: [antes as unknown], error: null }
      : await conColumnasDeProducto((cols) => {
      let q = supabaseServer.from("products").update(changes).eq("barcode", barcode);
      for (const k of Object.keys(changes)) {
        if (!(k in expected)) continue;
        const v = expected[k];
        q = v === null || v === undefined ? q.is(k, null) : q.eq(k, v as string | number | boolean);
      }
      return q.select(cols);
        });
    if (error) throw error;

    if (!data || data.length === 0) {
      const actual = await leerFila(barcode);
      if (!actual) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });
      const visible = filaParaRol(conPrecioDeSede(actual, propiosAntes), auth.role);
      const nombres: Record<string, string> = {
        sale_price: "el precio",
        offer_price: "la oferta",
        offer_ends_at: "la fecha de la oferta",
        purchase_price: "el costo",
        name: "el nombre",
      };
      const quien = Object.keys(changes)
        .filter((k) => k in expected)
        .find((k) => String(expected[k] ?? "") !== String((actual as Record<string, unknown>)[k] ?? ""));
      return NextResponse.json(
        {
          error: `Alguien cambió ${quien ? nombres[quien] ?? quien : "este producto"} mientras editabas`,
          conflicto: true,
          fila: visible,
          producto: mapSupaToUI(visible as SupaProduct),
        },
        { status: 409 }
      );
    }

    const despues = data[0] as unknown as SupaProduct & Record<string, unknown>;
    const actor = actorDe(auth.session, body?.atiende);

    if (precioDeSede !== null) await fijarPrecioDeSede(sede!.id, barcode, precioDeSede, actor);
    // El trigger dejó a las otras sedes con el precio de antes: "todas" lo deshace.
    if ("sale_price" in changes && todas && sedes.length > 1) await quitarPrecioDeSede(barcode);

    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const variasSedes = sedes.length > 1;
    const cambiosDePrecio: CambioDePrecio[] = (["sale_price", "offer_price"] as const)
      .filter((k) => k in changes)
      .map((k) => ({
        barcode,
        nombre: despues.name,
        campo: k,
        antes: k === "sale_price" && enOtraSede ? n(vigenteAntes) : n(antes[k]),
        despues: n(despues[k]),
        ...(variasSedes ? { sede: k === "offer_price" || todas ? "todas las sedes" : sede?.nombre } : {}),
      }));
    if (precioDeSede !== null) {
      cambiosDePrecio.push({
        barcode,
        nombre: despues.name,
        campo: "sale_price",
        antes: n(vigenteAntes),
        despues: precioDeSede,
        sede: sede?.nombre,
      });
    }
    await registrarCambiosDePrecio(
      actor,
      cambiosDePrecio.filter((c) => c.antes !== c.despues)
    );

    // El trigger reemplaza el costo si apareció un proveedor entretanto: se
    // avisa en vez de mostrar como guardado un número que no quedó.
    const avisos: string[] = [];
    if (
      "purchase_price" in changes &&
      Math.abs(Number(despues.purchase_price ?? 0) - Number(changes.purchase_price ?? 0)) > 0.005
    ) {
      avisos.push("El costo quedó con el del proveedor");
    }

    const propios = enOtraSede ? await preciosDeSede(sede!.id, [barcode]) : null;
    const visible = filaParaRol(conPrecioDeSede(despues, propios), auth.role);
    return NextResponse.json({
      ok: true,
      fila: visible,
      producto: mapSupaToUI(visible as SupaProduct),
      ...(avisos.length ? { aviso: avisos.join(". ") } : {}),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
