"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowPathIcon,
  ArrowTopRightOnSquareIcon,
  BoltIcon,
  BuildingStorefrontIcon,
  PhoneIcon,
  PrinterIcon,
  TruckIcon,
} from "@heroicons/react/24/outline";
import {
  ETIQUETA_ENVIO,
  lineasTicketPedido,
  urlPanelPedido,
  type PedidoWeb,
} from "@/lib/pedidos-web";
import type { EstadoPedidosWeb } from "@/hooks/usePedidosWeb";

export const CLAVE_AUTO_IMPRIMIR = "pos.pedidosWeb.autoImprimir";

export function autoImprimirActivado(): boolean {
  try {
    return localStorage.getItem(CLAVE_AUTO_IMPRIMIR) === "1";
  } catch {
    return false;
  }
}

const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const hora = (iso: string) =>
  new Date(iso).toLocaleString("es-CL", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Santiago",
  });

const ESTADO: Record<string, string> = {
  pending: "Por preparar",
  processing: "Por preparar",
  Procesando: "Por preparar",
  ready: "Listo",
  shipped: "En camino",
  Enviado: "En camino",
};

const ICONO = { flash: BoltIcon, agendado: TruckIcon, pickup: BuildingStorefrontIcon, otro: TruckIcon };

function Tarjeta({
  p,
  imprimir,
  imprimiendo,
}: {
  p: PedidoWeb;
  imprimir: (lineas: string[]) => void;
  imprimiendo: boolean;
}) {
  const Icono = ICONO[p.envio];
  return (
    <li className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-2xl font-black tracking-wider">#{p.numero}</p>
          <p className="text-xs text-white/45">
            {hora(p.creado)} · {ESTADO[p.estado] ?? p.estado}
          </p>
        </div>
        <span
          className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black uppercase tracking-widest ${
            p.envio === "flash" ? "bg-amber-400 text-black" : "bg-white/10 text-white/70"
          }`}
        >
          <Icono className="w-4 h-4" /> {ETIQUETA_ENVIO[p.envio]}
        </span>
      </div>

      {p.envio === "flash" && (
        <p className="rounded-xl bg-amber-400/10 border border-amber-400/30 px-3 py-2 text-sm font-bold text-amber-200">
          El repartidor de Uber ya viene: prepáralo ahora.
          {p.uber?.estado ? ` Estado: ${p.uber.estado}.` : ""}
        </p>
      )}

      <div className="text-sm">
        <p className="font-bold">{p.cliente.nombre}</p>
        {p.cliente.telefono && (
          <a href={`tel:${p.cliente.telefono}`} className="inline-flex items-center gap-1 text-emerald-300">
            <PhoneIcon className="w-4 h-4" /> {p.cliente.telefono}
          </a>
        )}
        {p.direccion && <p className="text-white/60">{p.direccion}</p>}
        {p.franja && <p className="text-white/60">Entrega: {p.franja}</p>}
      </div>

      <ul className="text-sm divide-y divide-white/5">
        {p.items.map((it, i) => (
          <li key={i} className="flex justify-between gap-3 py-1">
            <span>
              <strong>{it.cantidad} ×</strong> {it.nombre}
            </span>
            <span className="tabular-nums text-white/60">{clp(it.precio * it.cantidad)}</span>
          </li>
        ))}
      </ul>

      <div className="flex justify-between text-sm font-black">
        <span>Total ({p.pagadoCon})</span>
        <span className="tabular-nums">{clp(p.total)}</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => imprimir(lineasTicketPedido(p))}
          disabled={imprimiendo}
          className="h-12 rounded-xl bg-emerald-500 text-black text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {imprimiendo ? <ArrowPathIcon className="w-5 h-5 animate-spin" /> : <PrinterIcon className="w-5 h-5" />}
          Imprimir ticket
        </button>
        <a
          href={urlPanelPedido(p.id)}
          target="_blank"
          rel="noopener noreferrer"
          className="h-12 rounded-xl bg-white/10 text-white/80 text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2"
        >
          <ArrowTopRightOnSquareIcon className="w-5 h-5" />
          Gestionar
        </a>
      </div>
    </li>
  );
}

/**
 * Pestaña "Web": los pedidos de olivomarket.cl pagados que hay que preparar.
 * Se imprimen en la MPT-II; el estado (listo, enviado, entregado) se cambia en
 * "Gestionar", el panel de la web, que es el que le avisa al cliente.
 */
export default function PedidosWebMode({
  estado,
  imprimir,
  imprimiendo,
  conBluetooth,
}: {
  estado: EstadoPedidosWeb;
  imprimir: (lineas: string[]) => void;
  imprimiendo: boolean;
  conBluetooth: boolean;
}) {
  const { pedidos, error, marcarVistos, recargar } = estado;
  const [auto, setAuto] = useState(false);

  useEffect(() => {
    setAuto(autoImprimirActivado());
    marcarVistos();
    // marcarVistos cambia de identidad en cada render del padre; basta al entrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lo que llega mientras se mira esta pantalla ya está visto.
  const pendientesDeVer = estado.sinVer.length;
  useEffect(() => {
    if (pendientesDeVer > 0) marcarVistos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendientesDeVer]);

  const alternarAuto = () => {
    const nuevo = !auto;
    setAuto(nuevo);
    try {
      localStorage.setItem(CLAVE_AUTO_IMPRIMIR, nuevo ? "1" : "0");
    } catch {
      /* sin almacenamiento queda sólo por esta sesión */
    }
  };

  return (
    <div className="max-w-xl mx-auto w-full p-4 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-sm font-black uppercase tracking-widest text-emerald-400">Pedidos web</h1>
        <button
          type="button"
          onClick={recargar}
          className="h-10 px-3 rounded-xl bg-white/5 text-white/60 text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5"
        >
          <ArrowPathIcon className="w-4 h-4" /> Actualizar
        </button>
      </div>

      <label className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
        <span className="text-sm">
          <span className="block font-bold">Imprimir solo al llegar</span>
          <span className="block text-xs text-white/45">
            {conBluetooth
              ? "Cada pedido nuevo sale en la MPT-II sin tocar nada."
              : "Sólo funciona en la app Olivo POS del teléfono con la impresora."}
          </span>
        </span>
        <input type="checkbox" checked={auto} onChange={alternarAuto} className="w-6 h-6 accent-emerald-500" />
      </label>

      <p className="text-xs text-white/40 leading-relaxed">
        Suena y vibra cuando entra un pedido pagado, en cualquier pestaña. Revisa cada 30 segundos mientras la app está abierta.
      </p>

      {error && <p className="text-amber-300 font-bold text-sm">{error}</p>}
      {!error && pedidos === null && <ArrowPathIcon className="w-8 h-8 mx-auto text-white/40 animate-spin" />}
      {pedidos?.length === 0 && (
        <p className="py-10 text-center text-white/40 font-bold">No hay pedidos web por preparar.</p>
      )}

      <ul className="space-y-3">
        {pedidos?.map((p) => (
          <Tarjeta key={p.id} p={p} imprimir={imprimir} imprimiendo={imprimiendo} />
        ))}
      </ul>
    </div>
  );
}
