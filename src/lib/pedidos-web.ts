import { clp } from "@/lib/cierre/denominations";
import { TICKET_COLS } from "@/lib/print/cierreLines";

/**
 * Pedidos de la tienda web (olivomarket.cl) vistos desde la caja.
 *
 * La web los cobra con Mercado Pago (o con un cupón premio) y los deja en la
 * tabla `orders`. Acá sólo se leen, se avisan y se imprimen en la térmica:
 * cambiar el estado, reintentar el repartidor de Uber o anular se sigue
 * haciendo en el panel de la web, que es donde salen los correos al cliente.
 */

export type MetodoEnvio = "flash" | "agendado" | "pickup" | "otro";

export interface ItemPedidoWeb {
  nombre: string;
  cantidad: number;
  precio: number;
}

export interface PedidoWeb {
  id: string;
  /** Lo que se dice en voz alta y sale grande en el ticket. */
  numero: string;
  creado: string;
  estado: string;
  envio: MetodoEnvio;
  cliente: { nombre: string; telefono: string | null; email: string | null };
  direccion: string | null;
  /** "lunes 8/12 · 10:00-13:00" en los agendados. */
  franja: string | null;
  items: ItemPedidoWeb[];
  subtotal: number;
  costoEnvio: number;
  descuento: number;
  total: number;
  pagadoCon: string;
  cupon: string | null;
  uber: { estado: string | null; seguimiento: string | null } | null;
}

/** Estados que ya no hay que preparar ni mirar. */
export const ESTADOS_CERRADOS = ["delivered", "cancelled", "canceled", "Cancelado", "Entregado"];

/** Dónde se gestiona el pedido (estado, correos, Uber). */
export const urlPanelPedido = (id: string) => `https://www.olivomarket.cl/admin/pedidos/${id}`;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function metodo(v: unknown): MetodoEnvio {
  const m = String(v ?? "").toLowerCase();
  if (m === "flash") return "flash";
  if (m === "agendado") return "agendado";
  if (m === "pickup" || m === "retiro") return "pickup";
  return "otro";
}

export const ETIQUETA_ENVIO: Record<MetodoEnvio, string> = {
  flash: "FLASH (Uber)",
  agendado: "DESPACHO AGENDADO",
  pickup: "RETIRO EN LOCAL",
  otro: "DESPACHO",
};

/** Fila de `orders` (con `order_items`) → lo que muestra y imprime la caja. */
export function desdeFila(f: Record<string, unknown>): PedidoWeb {
  const dir = (f.shipping_address && typeof f.shipping_address === "object"
    ? f.shipping_address
    : {}) as Record<string, unknown>;
  const envio = metodo(f.shipping_method);
  const partesDir = [txt(dir.address), txt(dir.apartment) && `Depto ${txt(dir.apartment)}`, txt(dir.tower) && `Torre ${txt(dir.tower)}`, txt(dir.city)]
    .filter(Boolean)
    .join(", ");
  const fecha = txt(dir.deliveryDate);
  const bloque = txt(dir.deliveryTimeSlot);
  const items = Array.isArray(f.order_items) ? (f.order_items as Record<string, unknown>[]) : [];
  const id = String(f.id);
  const metodoPago = String(f.payment_method ?? "");
  return {
    id,
    numero: id.replace(/-/g, "").slice(0, 6).toUpperCase(),
    creado: String(f.created_at ?? ""),
    estado: String(f.status ?? "pending"),
    envio,
    cliente: {
      nombre: txt(dir.fullName) ?? "Cliente web",
      telefono: txt(dir.phone),
      email: txt(dir.email),
    },
    direccion: envio === "pickup" ? null : partesDir || null,
    franja: envio === "agendado" && (fecha || bloque) ? [fecha, bloque].filter(Boolean).join(" · ") : null,
    items: items.map((i) => ({
      nombre: String(i.name ?? "Producto"),
      cantidad: num(i.quantity) || 1,
      precio: num(i.price),
    })),
    subtotal: num(f.subtotal),
    costoEnvio: num(f.shipping_cost),
    descuento: num(f.discount_amount),
    total: num(f.total),
    pagadoCon: metodoPago === "cupon" ? "Cupón (sin cobro)" : "Mercado Pago",
    cupon: txt(f.coupon_code),
    uber:
      envio === "flash"
        ? { estado: txt(f.express_status), seguimiento: txt(f.express_tracking_url) }
        : null,
  };
}

/** Ids que llegaron desde la última revisión (para sonar e imprimir sólo esos). */
export function nuevos(vistos: Set<string> | null, pedidos: PedidoWeb[]): PedidoWeb[] {
  if (!vistos) return [];
  return pedidos.filter((p) => !vistos.has(p.id));
}

// ── Ticket de 58 mm ────────────────────────────────────────────────────────

const rule = (c = "-") => c.repeat(TICKET_COLS);
const center = (t: string) => {
  const s = t.slice(0, TICKET_COLS);
  return " ".repeat(Math.max(0, Math.floor((TICKET_COLS - s.length) / 2))) + s;
};
const row = (izq: string, der: string) => {
  const espacio = TICKET_COLS - der.length - 1;
  const l = izq.length > espacio ? izq.slice(0, espacio) : izq;
  return l + " ".repeat(TICKET_COLS - l.length - der.length) + der;
};
function wrap(texto: string, cols = TICKET_COLS): string[] {
  const out: string[] = [];
  let linea = "";
  for (const palabra of texto.split(/\s+/).filter(Boolean)) {
    if (palabra.length > cols) {
      if (linea) out.push(linea);
      for (let i = 0; i < palabra.length; i += cols) out.push(palabra.slice(i, i + cols));
      linea = "";
    } else if ((linea ? linea + " " : "").length + palabra.length > cols) {
      out.push(linea);
      linea = palabra;
    } else {
      linea = linea ? `${linea} ${palabra}` : palabra;
    }
  }
  if (linea) out.push(linea);
  return out;
}
const hora = (iso: string) =>
  new Date(iso).toLocaleString("es-CL", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Santiago",
  });

/** El ticket para preparar el pedido: qué sacar, para quién y cómo sale. */
export function lineasTicketPedido(p: PedidoWeb): string[] {
  const l: string[] = [];
  l.push(center("OLIVO MARKET"), center("PEDIDO WEB"), rule("="));
  l.push(center(`#${p.numero}`), center(ETIQUETA_ENVIO[p.envio]), rule("="));
  l.push(`Fecha: ${hora(p.creado)}`);
  l.push(...wrap(`Cliente: ${p.cliente.nombre}`));
  if (p.cliente.telefono) l.push(`Fono: ${p.cliente.telefono}`);
  if (p.direccion) l.push(...wrap(`Dir: ${p.direccion}`));
  if (p.franja) l.push(...wrap(`Entrega: ${p.franja}`));
  if (p.envio === "flash") l.push(...wrap("El repartidor de Uber ya viene en camino: preparar ahora."));
  if (p.envio === "pickup") l.push(...wrap("Retira el cliente en el local."));
  l.push(rule());
  for (const it of p.items) {
    const cant = `${it.cantidad} x `;
    const lineas = wrap(it.nombre, TICKET_COLS - cant.length);
    l.push(cant + (lineas[0] ?? ""));
    for (const resto of lineas.slice(1)) l.push(" ".repeat(cant.length) + resto);
    l.push(row("", clp(it.precio * it.cantidad)));
  }
  l.push(rule());
  l.push(row("Subtotal", clp(p.subtotal)));
  if (p.costoEnvio > 0) l.push(row("Envío", clp(p.costoEnvio)));
  if (p.descuento > 0) l.push(row(p.cupon ? `Desc. ${p.cupon}` : "Descuento", `-${clp(p.descuento)}`));
  l.push(row("TOTAL", clp(p.total)));
  l.push(`Pagado: ${p.pagadoCon}`);
  l.push(rule("="));
  l.push(`[ ] Preparado    [ ] Entregado`);
  return l;
}
