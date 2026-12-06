"use client";

import React, { useCallback, useRef, useState } from "react";
import { PrinterIcon } from "@heroicons/react/24/outline";
import { useToast } from "@/contexts/ToastContext";
import {
  elegirImpresora,
  guardarImpresora,
  hayImpresoraBT,
  imprimirLineas,
  impresoraGuardada,
  listarVinculadas,
  mensajeErrorBT,
  type DispositivoBT,
} from "@/lib/print/impresoraBT";
import Hoja from "../caja/Hoja";

const codigoDe = (e: unknown) => (e as { code?: string } | null)?.code;

/**
 * Imprime líneas de 32 columnas en la térmica Bluetooth (MPT-II), igual que el
 * cierre: la impresora se elige una vez y queda guardada en el teléfono.
 *
 * Fuera del APK no hay Bluetooth: se avisa en vez de fallar callado.
 */
export function useImprimirTicket() {
  const { showToast } = useToast();
  const [eligiendo, setEligiendo] = useState<{ lineas: string[]; vinculadas: DispositivoBT[] } | null>(null);
  const [imprimiendo, setImprimiendo] = useState(false);
  const ocupado = useRef(false);

  const imprimirEn = useCallback(
    async (lineas: string[], impresora: DispositivoBT) => {
      setImprimiendo(true);
      try {
        await imprimirLineas(impresora.direccion, lineas);
        guardarImpresora(impresora);
        showToast(`Ticket impreso en ${impresora.nombre ?? "la impresora"} ✓`, "success");
      } catch (e) {
        if (codigoDe(e) === "no-vinculada") guardarImpresora(null);
        showToast(mensajeErrorBT(codigoDe(e)), "error");
      } finally {
        setImprimiendo(false);
      }
    },
    [showToast]
  );

  /** `silencioso`: al imprimir solo un pedido que llega, no abre el selector. */
  const imprimir = useCallback(
    async (lineas: string[], silencioso = false) => {
      if (!hayImpresoraBT()) {
        if (!silencioso) showToast("Para imprimir en la térmica abre esto desde la app Olivo POS del teléfono.", "warning");
        return;
      }
      if (ocupado.current) return;
      ocupado.current = true;
      try {
        let vinculadas: DispositivoBT[];
        try {
          vinculadas = await listarVinculadas();
        } catch (e) {
          showToast(mensajeErrorBT(codigoDe(e)), "error");
          return;
        }
        const impresora = elegirImpresora(vinculadas, impresoraGuardada());
        if (impresora) await imprimirEn(lineas, impresora);
        else if (!silencioso) setEligiendo({ lineas, vinculadas });
        else showToast("Llegó un pedido web: elige la impresora para imprimirlo.", "warning");
      } finally {
        ocupado.current = false;
      }
    },
    [imprimirEn, showToast]
  );

  const selector = eligiendo && (
    <Hoja titulo="¿En qué impresora?" onClose={() => setEligiendo(null)}>
      {eligiendo.vinculadas.length === 0 ? (
        <p className="text-sm text-white/60 leading-relaxed">
          No hay nada vinculado por Bluetooth. Enciende la MPT-II y vincúlala en Ajustes → Bluetooth del teléfono;
          después vuelve a imprimir.
        </p>
      ) : (
        <div className="space-y-2">
          {eligiendo.vinculadas.map((d) => (
            <button
              key={d.direccion}
              type="button"
              onClick={() => {
                const { lineas } = eligiendo;
                setEligiendo(null);
                void imprimirEn(lineas, d);
              }}
              className="w-full min-h-14 px-4 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3 text-left active:bg-white/10"
            >
              <PrinterIcon className="w-5 h-5 shrink-0 text-white/50" />
              <span className="flex-1 min-w-0">
                <span className="block text-base font-black text-white truncate">{d.nombre ?? "Sin nombre"}</span>
                <span className="block text-xs text-white/35 tabular-nums">{d.direccion}</span>
              </span>
            </button>
          ))}
          <p className="text-xs text-white/40 leading-relaxed">Queda guardada: la próxima vez imprime directo.</p>
        </div>
      )}
    </Hoja>
  );

  return { imprimir, imprimiendo, selector, conBluetooth: hayImpresoraBT() };
}
