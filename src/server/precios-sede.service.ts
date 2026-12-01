import { supabaseServer } from "@/lib/supabase-server";

/**
 * Precio por sede.
 *
 * `products.sale_price` es el precio de la sede principal (minimarket) y el
 * de la tienda web. Otra sede puede tener su propio precio normal en
 * `branch_prices`; si no tiene, cobra el de la principal. La oferta es una
 * sola para todas las sedes.
 *
 * Cambiar el precio en la principal no cambia el de las otras: un trigger
 * (`products_congela_precio_de_sedes`) deja a las sedes que tienen el
 * producto con el precio de antes. "Aplicar en todas las sedes" borra
 * después esas filas.
 */

export interface Sede {
  id: string;
  nombre: string;
  esPrincipal: boolean;
}

export interface PrecioEnSede extends Sede {
  /** Precio normal que se cobra en esa sede (null = sin precio). */
  precio: number | null;
  /** Tiene precio propio (si no, usa el de la principal). */
  propio: boolean;
}

/** La tabla todavía no existe (base sin la migración): se trabaja sin precios por sede. */
function tablaFalta(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  return /branch_prices/.test(err.message ?? "") && /does not exist|schema cache/i.test(err.message ?? "");
}

export async function sedesActivas(): Promise<Sede[]> {
  const { data, error } = await supabaseServer
    .from("branches")
    .select("id, name, is_default")
    .eq("is_active", true)
    .order("is_default", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Array<{ id: string; name: string | null; is_default: boolean | null }>).map((b) => ({
    id: String(b.id),
    nombre: b.name ?? "Sede",
    esPrincipal: Boolean(b.is_default),
  }));
}

/**
 * La sede pedida si está activa; si no, la principal. Con una sola sede
 * activa y sin marcar como principal, esa cuenta como principal.
 */
export function sedeDe(sedes: Sede[], branchId?: unknown): Sede | null {
  const pedida = typeof branchId === "string" ? sedes.find((s) => s.id === branchId) : undefined;
  const principal = sedes.find((s) => s.esPrincipal) ?? sedes[0] ?? null;
  const sede = pedida ?? principal;
  if (!sede) return null;
  return sede === principal ? { ...sede, esPrincipal: true } : sede;
}

/**
 * Precios propios de una sede (código → precio). Vacío para la principal o
 * si la tabla no existe todavía.
 */
export async function preciosDeSede(branchId: string | null | undefined, codigos?: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!branchId) return out;
  if (codigos && codigos.length === 0) return out;
  let q = supabaseServer.from("branch_prices").select("product_barcode, sale_price").eq("branch_id", branchId);
  if (codigos) q = q.in("product_barcode", codigos);
  const { data, error } = await q;
  if (error) {
    if (tablaFalta(error)) return out;
    throw error;
  }
  for (const f of (data ?? []) as Array<{ product_barcode: string; sale_price: number }>) {
    if (Number(f.sale_price) > 0) out.set(String(f.product_barcode), Number(f.sale_price));
  }
  return out;
}

/** La fila con el precio normal de la sede (si tiene propio). */
export function conPrecioDeSede<T extends { barcode?: unknown; sale_price?: unknown }>(
  fila: T,
  precios: Map<string, number> | null | undefined
): T {
  const propio = precios?.get(String(fila.barcode));
  return propio === undefined ? fila : { ...fila, sale_price: propio };
}

/** Precio normal del producto en cada sede activa. */
export async function preciosPorSede(barcode: string, precioPrincipal: number | null): Promise<PrecioEnSede[]> {
  const sedes = await sedesActivas();
  const { data, error } = await supabaseServer
    .from("branch_prices")
    .select("branch_id, sale_price")
    .eq("product_barcode", barcode);
  if (error && !tablaFalta(error)) throw error;
  const propios = new Map(
    ((error ? [] : data ?? []) as Array<{ branch_id: string; sale_price: number }>).map((f) => [
      String(f.branch_id),
      Number(f.sale_price),
    ])
  );
  const principal = sedeDe(sedes);
  return sedes.map((s) => {
    const esPrincipal = s.id === principal?.id;
    const propio = !esPrincipal && propios.has(s.id);
    const base = precioPrincipal && precioPrincipal > 0 ? precioPrincipal : null;
    return { ...s, esPrincipal, precio: propio ? propios.get(s.id)! : base, propio };
  });
}

/** Fija el precio propio de una sede (no la principal). */
export async function fijarPrecioDeSede(branchId: string, barcode: string, precio: number, actor: string) {
  const { error } = await supabaseServer.from("branch_prices").upsert(
    {
      branch_id: branchId,
      product_barcode: barcode,
      sale_price: precio,
      updated_at: new Date().toISOString(),
      updated_by: actor.slice(0, 200),
    },
    { onConflict: "branch_id,product_barcode" }
  );
  if (error) {
    if (tablaFalta(error)) throw new Error("Los precios por sede todavía no están activados en la base");
    throw error;
  }
}

/** Quita el precio propio de una sede (o de todas, sin `branchId`): vuelve a cobrar el de la principal. */
export async function quitarPrecioDeSede(barcode: string, branchId?: string) {
  let q = supabaseServer.from("branch_prices").delete().eq("product_barcode", barcode);
  if (branchId) q = q.eq("branch_id", branchId);
  const { error } = await q;
  if (error && !tablaFalta(error)) throw error;
}
