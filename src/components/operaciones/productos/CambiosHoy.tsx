"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeftIcon, ArrowPathIcon } from "@heroicons/react/24/outline";
import type { CambioDePrecioHoy } from "@/lib/products/edicion";

const clp = (n: number | null) => (n === null ? "—" : `$${Math.round(n).toLocaleString("es-CL")}`);
const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", timeZone: "America/Santiago" });
const dia = (iso: string) =>
  new Date(iso).toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit", timeZone: "America/Santiago" });

const PERIODOS = [
  { dias: 1, label: "Hoy" },
  { dias: 7, label: "7 días" },
  { dias: 30, label: "30 días" },
] as const;

/** Una línea del historial: qué cambió, de cuánto a cuánto, dónde y quién. */
export function LineaCambio({ c, conNombre = true, conDia = false }: { c: CambioDePrecioHoy; conNombre?: boolean; conDia?: boolean }) {
  const quitada = c.campo === "offer_price" && c.despues === null;
  return (
    <li className="rounded-2xl bg-white/5 border border-white/10 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-bold truncate">
          {conNombre ? c.nombre ?? c.barcode : c.campo === "offer_price" ? "Oferta" : "Precio normal"}
        </p>
        <p className="shrink-0 tabular-nums">
          {clp(c.antes)} →{" "}
          <strong className={quitada ? "text-white/60" : "text-emerald-300"}>{quitada ? "sin oferta" : clp(c.despues)}</strong>
        </p>
      </div>
      <p className="text-xs text-white/45 mt-0.5">
        {conDia ? `${dia(c.cuando)} ` : ""}
        {hora(c.cuando)}
        {conNombre ? ` · ${c.campo === "offer_price" ? "Oferta" : "Precio"}` : ""}
        {c.sede ? ` en ${c.sede}` : ""} · {c.quien}
      </p>
    </li>
  );
}

/**
 * "Precios cambiados": qué precio cambió, de cuánto a cuánto y quién, hoy o
 * en los últimos días. Para que el dueño revise lo que se tocó desde el
 * mostrador (y desde la web).
 */
export default function CambiosHoy({ onVolver }: { onVolver: () => void }) {
  const [dias, setDias] = useState<number>(1);
  const [cambios, setCambios] = useState<CambioDePrecioHoy[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(() => {
    setError(null);
    setCambios(null);
    fetch(`/api/products/cambios?dias=${dias}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error || "No se pudo cargar");
        setCambios(d.cambios ?? []);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Sin conexión"));
  }, [dias]);
  useEffect(cargar, [cargar]);

  return (
    <div className="max-w-xl mx-auto w-full p-4 space-y-4">
      <div className="flex items-center gap-3">
        <button onClick={onVolver} className="flex items-center gap-1.5 h-11 px-3 -ml-3 text-xs font-black uppercase tracking-widest text-white/60">
          <ArrowLeftIcon className="w-5 h-5" /> Volver
        </button>
        <h1 className="flex-1 text-right text-sm font-black uppercase tracking-widest text-emerald-400">
          Precios cambiados
        </h1>
      </div>

      <div role="radiogroup" aria-label="Período" className="grid grid-cols-3 gap-2">
        {PERIODOS.map((p) => (
          <button
            key={p.dias}
            type="button"
            role="radio"
            aria-checked={dias === p.dias}
            onClick={() => setDias(p.dias)}
            className={`h-11 rounded-xl text-xs font-black uppercase tracking-widest border ${
              dias === p.dias ? "bg-emerald-500 text-black border-emerald-500" : "bg-white/5 text-white/60 border-white/10"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="text-center space-y-3 py-6">
          <p className="text-amber-300 font-bold">{error}</p>
          <button onClick={cargar} className="h-12 px-5 rounded-xl bg-emerald-500 text-black text-xs font-black uppercase tracking-widest">
            Reintentar
          </button>
        </div>
      )}
      {!error && cambios === null && <ArrowPathIcon className="w-8 h-8 mx-auto text-white/40 animate-spin" />}
      {cambios?.length === 0 && (
        <p className="py-10 text-center text-white/40 font-bold">
          {dias === 1 ? "Hoy no se cambió ningún precio." : "No hubo cambios de precio en este período."}
        </p>
      )}

      <ul className="space-y-2">
        {cambios?.map((c, i) => (
          <LineaCambio key={`${c.barcode}-${c.cuando}-${i}`} c={c} conDia={dias > 1} />
        ))}
      </ul>
    </div>
  );
}
