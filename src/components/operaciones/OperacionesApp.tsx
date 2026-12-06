"use client";

import React, { useEffect, useState } from "react";
import {
  ShoppingCartIcon,
  ArchiveBoxArrowDownIcon,
  BanknotesIcon,
  ClipboardDocumentCheckIcon,
  TagIcon,
  CloudIcon,
  ArrowPathIcon,
  GlobeAltIcon,
} from "@heroicons/react/24/outline";
import { POSProvider } from "@/contexts/POSContext";
import { ScanProvider } from "@/components/scanner/ScanProvider";
import { AttendantProvider } from "@/hooks/useAttendant";
import AttendantChip from "@/components/operaciones/AttendantChip";
import { useSync } from "@/contexts/SyncContext";
import { useBranch } from "@/contexts/BranchContext";
import { useOpenShift } from "@/hooks/useOpenShift";
import SaleMode from "@/components/operaciones/SaleMode";
import ReceptionMode from "@/components/operaciones/ReceptionMode";
import CajaSection from "@/components/operaciones/CajaSection";
import { useActualizacionApp } from "@/hooks/useActualizacionApp";
import ConteoMode from "@/components/operaciones/ConteoMode";
import ProductosMode from "@/components/operaciones/ProductosMode";
import BranchSwitcher from "@/components/operaciones/BranchSwitcher";
import AyudaGuia from "@/components/operaciones/AyudaGuia";
import PedidosWebMode, { autoImprimirActivado } from "@/components/operaciones/pedidos/PedidosWebMode";
import { useImprimirTicket } from "@/components/operaciones/pedidos/useImprimirTicket";
import { usePedidosWeb } from "@/hooks/usePedidosWeb";
import { ETIQUETA_ENVIO, lineasTicketPedido } from "@/lib/pedidos-web";

type OperationsMode = "VENTA" | "RECEPCION" | "CONTEO" | "CAJA" | "PRODUCTOS" | "WEB";

const TABS: { id: OperationsMode; label: string; icon: typeof ShoppingCartIcon }[] = [
  { id: "VENTA", label: "Venta", icon: ShoppingCartIcon },
  { id: "RECEPCION", label: "Recepción", icon: ArchiveBoxArrowDownIcon },
  { id: "CONTEO", label: "Inventario", icon: ClipboardDocumentCheckIcon },
  // Caja agrupa turno, cierre, historial y fiados: seis pestañas de primer
  // nivel a 8px no se leían en un teléfono, y el historial no tenía dónde ir.
  { id: "CAJA", label: "Caja", icon: BanknotesIcon },
  { id: "PRODUCTOS", label: "Productos", icon: TagIcon },
];

/** Punto naranja con el número de operaciones sin sincronizar. */
function SyncBadge() {
  const { pending, syncing, isOnline, syncNow, needsLogin } = useSync();

  if (needsLogin) {
    return (
      <a
        href="/login"
        className="flex items-center gap-1.5 px-3 h-7 rounded-full text-[10px] font-black uppercase tracking-widest border bg-red-500/15 border-red-500/40 text-red-300"
      >
        {pending > 0 ? `${pending} sin enviar · ` : ""}Vuelve a entrar
      </a>
    );
  }

  if (pending === 0 && isOnline) return null;

  return (
    <button
      type="button"
      onClick={() => void syncNow()}
      title={
        pending > 0
          ? `${pending} operación(es) sin sincronizar. Toca para reintentar.`
          : "Sin conexión"
      }
      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border transition-colors ${
        pending > 0
          ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
          : "bg-white/5 border-white/10 text-white/40"
      }`}
    >
      {syncing ? (
        <ArrowPathIcon className="w-3 h-3 animate-spin" />
      ) : (
        <span
          className={`w-2 h-2 rounded-full ${pending > 0 ? "bg-amber-400" : "bg-white/30"}`}
        />
      )}
      {pending > 0 ? `${pending} pendiente${pending === 1 ? "" : "s"}` : "Sin conexión"}
      {!isOnline && <CloudIcon className="w-3 h-3" />}
    </button>
  );
}

export default function OperacionesApp() {
  // La pestaña se recuerda en la pestaña del navegador: si la app se recarga
  // para actualizarse, vuelve a donde estaba (por ejemplo, al inventario).
  const [mode, setModeState] = useState<OperationsMode>("VENTA");
  useEffect(() => {
    try {
      const guardado = sessionStorage.getItem("olivo-pos.pestana") as OperationsMode | null;
      if (guardado && TABS.some((t) => t.id === guardado)) setModeState(guardado);
    } catch {
      /* noop */
    }
  }, []);
  const setMode = (m: OperationsMode) => {
    setModeState(m);
    try {
      sessionStorage.setItem("olivo-pos.pestana", m);
    } catch {
      /* noop */
    }
  };
  const { hayNueva, actualizar } = useActualizacionApp();

  // Pedidos de la tienda web: se revisan en cualquier pestaña, porque un flash
  // trae al repartidor de Uber en minutos. No es una sexta pestaña (no cabe en
  // el teléfono): es el botón "Web" de arriba y el aviso que aparece al llegar.
  const ticket = useImprimirTicket();
  const pedidosWeb = usePedidosWeb((p) => {
    if (autoImprimirActivado()) void ticket.imprimir(lineasTicketPedido(p), true);
  });
  const porPreparar = pedidosWeb.pedidos?.length ?? 0;
  const llegado = pedidosWeb.sinVer[0];
  const { currentBranch } = useBranch();
  const {
    open: cajaAbierta,
    shiftId,
    loading: cargandoCaja,
    refresh: refrescarCaja,
  } = useOpenShift(currentBranch?.id);

  // Sin caja abierta no se vende: si la venta no queda dentro de un turno, el
  // arqueo del día nunca cuadra. El servidor rechaza igual, esto evita que el
  // vendedor llegue hasta el final del carrito para recibir el error.
  const ventaBloqueada = mode === "VENTA" && cajaAbierta === false && !cargandoCaja;

  return (
    // La venta en curso y el lector láser viven arriba de las pestañas: ir a
    // Productos a corregir un precio no borra el carrito, y el láser tiene un
    // solo dueño que decide a qué pantalla va cada lectura.
    <ScanProvider>
    <AttendantProvider>
    <POSProvider>
    {/* Altura exacta de la ventana (dvh, no vh: en el navegador del celular la
        barra de direcciones se esconde y vh miente). Así el único que scrollea
        es el contenido, y la barra de pestañas no se puede ir de pantalla. */}
    <div className="app-safe flex flex-col h-dvh bg-[#0a0a0a] text-white">
      <div className="sticky top-0 z-30 bg-[#0a0a0a] border-b border-white/5">
        <div className="flex justify-end gap-2 px-3 pt-2 h-7 items-center">
          <div className="mr-auto">
            <AttendantChip />
          </div>
          <button
            type="button"
            onClick={() => setMode("WEB")}
            aria-label={`Pedidos web: ${porPreparar} por preparar`}
            className={`flex items-center gap-1 px-2.5 h-7 rounded-full text-[10px] font-black uppercase tracking-widest border ${
              pedidosWeb.sinVer.length > 0
                ? "bg-amber-400 text-black border-amber-400 animate-pulse"
                : mode === "WEB"
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                  : "bg-white/5 text-white/50 border-white/10"
            }`}
          >
            <GlobeAltIcon className="w-3.5 h-3.5" />
            Web{porPreparar > 0 ? ` ${porPreparar}` : ""}
          </button>
          <BranchSwitcher />
          <SyncBadge />
          <AyudaGuia pestana={mode} />
        </div>
        <div className="flex max-w-4xl mx-auto px-1 sm:px-2">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              aria-current={mode === id ? "page" : undefined}
              className={`flex-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2.5 sm:py-3.5 text-[8px] sm:text-[10px] font-black uppercase tracking-widest transition-all border-b-2 ${
                mode === id
                  ? "border-emerald-500 text-emerald-400"
                  : "border-transparent text-white/30 hover:text-white/60"
              }`}
            >
              <Icon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {llegado && mode !== "WEB" && (
        <button
          type="button"
          onClick={() => setMode("WEB")}
          className="w-full min-h-12 px-4 bg-amber-400 text-black text-sm font-black flex items-center justify-center gap-2"
        >
          <GlobeAltIcon className="w-5 h-5" />
          Pedido web nuevo #{llegado.numero} · {ETIQUETA_ENVIO[llegado.envio]}
          {pedidosWeb.sinVer.length > 1 ? ` (+${pedidosWeb.sinVer.length - 1})` : ""} · tocar para ver
        </button>
      )}
      {hayNueva && (
        <button
          type="button"
          onClick={actualizar}
          className="w-full min-h-11 px-4 bg-emerald-500 text-black text-xs font-black uppercase tracking-widest"
        >
          Hay una versión nueva · tocar para actualizar
        </button>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto">
        {mode === "VENTA" && ventaBloqueada && (
          <div className="max-w-md mx-auto px-6 py-16 text-center">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center mb-5">
              <BanknotesIcon className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-black text-white">La caja está cerrada</h2>
            <p className="mt-2 text-white/50 leading-relaxed">
              Para registrar ventas primero tienes que abrir la caja del día. Así cada venta queda
              dentro de un turno y el arqueo cuadra al cierre.
            </p>
            <button
              type="button"
              onClick={() => setMode("CAJA")}
              className="mt-6 inline-flex items-center justify-center rounded-xl bg-emerald-600 px-6 h-12 font-bold text-white transition-colors hover:bg-emerald-500"
            >
              Ir a abrir la caja
            </button>
            <button
              type="button"
              onClick={refrescarCaja}
              className="mt-3 block w-full text-xs font-bold uppercase tracking-widest text-white/30 hover:text-white/60"
            >
              Ya la abrí, reintentar
            </button>
          </div>
        )}

        {mode === "VENTA" && !ventaBloqueada && <SaleMode shiftId={shiftId} />}
        {mode === "RECEPCION" && <ReceptionMode />}
        {mode === "CONTEO" && <ConteoMode />}
        {mode === "CAJA" && (
          <CajaSection
            onShiftChange={(evento) => {
              void refrescarCaja();
              // Abrir la caja (o "Anular y corregir") deja lista la venta.
              if (evento === "abierta" || evento === "corregir") setMode("VENTA");
            }}
          />
        )}
        {mode === "PRODUCTOS" && <ProductosMode />}
        {mode === "WEB" && (
          <PedidosWebMode
            estado={pedidosWeb}
            imprimir={(lineas) => void ticket.imprimir(lineas)}
            imprimiendo={ticket.imprimiendo}
            conBluetooth={ticket.conBluetooth}
          />
        )}
      </div>
      {ticket.selector}
    </div>
    </POSProvider>
    </AttendantProvider>
    </ScanProvider>
  );
}
