import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase-server";
import { requireApiAdminOrSeller } from "@/lib/api-auth";
import { errorResponse } from "@/lib/api-response";
import { desdeFila, ESTADOS_CERRADOS } from "@/lib/pedidos-web";

export const dynamic = "force-dynamic";

/** Días hacia atrás: un pedido pagado y sin entregar de hace más ya es un caso aparte. */
const DIAS = 10;

/**
 * GET /api/pedidos-web — pedidos de olivomarket.cl pagados y sin cerrar.
 *
 * Sólo los pagados: uno "pendiente" es alguien que abrió Mercado Pago y quizás
 * nunca pagó, y prepararlo sería trabajo perdido. Los entregados y anulados
 * tampoco, porque ya no hay nada que hacer con ellos en el mostrador.
 */
export async function GET() {
  const auth = await requireApiAdminOrSeller();
  if (!auth.ok) return auth.response;

  try {
    const desde = new Date(Date.now() - DIAS * 86_400_000).toISOString();
    const { data, error } = await supabaseServer
      .from("orders")
      .select(
        "id, created_at, status, payment_status, payment_method, shipping_method, shipping_cost, subtotal, total, discount_amount, coupon_code, shipping_address, express_status, express_tracking_url, order_items(name, quantity, price)"
      )
      .eq("payment_status", "paid")
      .gte("created_at", desde)
      .order("created_at", { ascending: false })
      .limit(60);
    if (error) throw error;

    const pedidos = (data ?? [])
      .filter((f) => !ESTADOS_CERRADOS.includes(String(f.status ?? "")))
      .map((f) => desdeFila(f as Record<string, unknown>));
    return NextResponse.json({ pedidos }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
