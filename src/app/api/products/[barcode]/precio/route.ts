import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase-server";
import { requireApiAdminOrSeller } from "@/lib/api-auth";
import { errorResponse } from "@/lib/api-response";
import { mapSupaToUI } from "@/services/products";
import { actorDe, conColumnasDeProducto, filaParaRol, registrarCambiosDePrecio } from "@/server/productos.service";
import {
  conPrecioDeSede,
  fijarPrecioDeSede,
  preciosDeSede,
  quitarPrecioDeSede,
  sedeDe,
  sedesActivas,
} from "@/server/precios-sede.service";
import type { SupaProduct } from "@/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ barcode: string }> };
type Fila = SupaProduct & Record<string, unknown>;

async function leerFila(barcode: string): Promise<Fila | null> {
  const { data, error } = await conColumnasDeProducto((cols) =>
    supabaseServer.from("products").select(cols).eq("barcode", barcode).maybeSingle()
  );
  if (error) throw error;
  return (data as unknown as Fila) ?? null;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * PUT /api/products/:barcode/precio — cambia el precio normal en UNA sede.
 * Body: { precio, branchId, todasLasSedes?, atiende? }
 *
 * - En la principal cambia `products.sale_price` (también la web). Las otras
 *   sedes que tienen el producto se quedan con su precio de antes (trigger).
 * - En otra sede guarda su precio propio (`branch_prices`); la principal no cambia.
 * - `todasLasSedes`: cambia el de la principal y borra los precios propios:
 *   todas cobran lo mismo.
 */
export async function PUT(req: Request, ctx: Ctx) {
  const auth = await requireApiAdminOrSeller();
  if (!auth.ok) return auth.response;

  try {
    const barcode = decodeURIComponent((await ctx.params).barcode);
    const body = (await req.json().catch(() => null)) as {
      precio?: unknown;
      branchId?: unknown;
      todasLasSedes?: unknown;
      atiende?: unknown;
    } | null;

    const precio = Number(body?.precio);
    if (!Number.isInteger(precio) || precio < 1 || precio > 10_000_000) {
      return NextResponse.json({ error: "El precio tiene que ser un monto en pesos mayor que 0" }, { status: 400 });
    }

    const fila = await leerFila(barcode);
    if (!fila) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });

    const sedes = await sedesActivas();
    const sede = sedeDe(sedes, body?.branchId);
    const todas = body?.todasLasSedes === true || sedes.length <= 1;
    const actor = actorDe(auth.session, body?.atiende);

    const propiosAntes = sede && !sede.esPrincipal ? await preciosDeSede(sede.id, [barcode]) : null;
    const antes = num(conPrecioDeSede(fila, propiosAntes).sale_price);

    let actualizada: Fila = fila;
    if (!sede || sede.esPrincipal || todas) {
      const { data, error } = await conColumnasDeProducto((cols) =>
        supabaseServer.from("products").update({ sale_price: precio }).eq("barcode", barcode).select(cols)
      );
      if (error) throw error;
      actualizada = ((data ?? [])[0] as unknown as Fila) ?? { ...fila, sale_price: precio };
      // El trigger dejó a las otras sedes con el precio de antes: "todas" lo deshace.
      if (todas) await quitarPrecioDeSede(barcode);
    } else {
      await fijarPrecioDeSede(sede.id, barcode, precio, actor);
    }

    if (antes !== precio) {
      await registrarCambiosDePrecio(actor, [
        {
          barcode,
          nombre: fila.name,
          campo: "sale_price",
          antes,
          despues: precio,
          sede: todas && sedes.length > 1 ? "todas las sedes" : sede?.nombre,
        },
      ]);
    }

    const propios = sede && !sede.esPrincipal ? await preciosDeSede(sede.id, [barcode]) : null;
    const visible = filaParaRol(conPrecioDeSede(actualizada, propios), auth.role);
    return NextResponse.json({
      ok: true,
      producto: { ...mapSupaToUI(visible as SupaProduct), ...(propios?.has(barcode) ? { precioDeSede: true } : {}) },
      sede: sede?.nombre ?? null,
      todas,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

/**
 * DELETE /api/products/:barcode/precio?branchId= — la sede deja de tener
 * precio propio y vuelve a cobrar el de la principal.
 */
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await requireApiAdminOrSeller();
  if (!auth.ok) return auth.response;

  try {
    const barcode = decodeURIComponent((await ctx.params).barcode);
    const params = new URL(req.url).searchParams;
    const fila = await leerFila(barcode);
    if (!fila) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });

    const sede = sedeDe(await sedesActivas(), params.get("branchId"));
    if (!sede || sede.esPrincipal) {
      return NextResponse.json({ error: "La sede principal no tiene precio propio" }, { status: 400 });
    }

    const propios = await preciosDeSede(sede.id, [barcode]);
    const antes = propios.get(barcode);
    if (antes !== undefined) {
      await quitarPrecioDeSede(barcode, sede.id);
      const despues = num(fila.sale_price);
      if (antes !== despues) {
        await registrarCambiosDePrecio(actorDe(auth.session, params.get("atiende")), [
          { barcode, nombre: fila.name, campo: "sale_price", antes, despues, sede: sede.nombre },
        ]);
      }
    }

    const visible = filaParaRol(fila, auth.role);
    return NextResponse.json({ ok: true, producto: mapSupaToUI(visible as SupaProduct), sede: sede.nombre });
  } catch (e) {
    return errorResponse(e);
  }
}
