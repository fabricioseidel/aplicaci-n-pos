"use client";

import React, { useState } from "react";
import { ClockIcon, ArrowPathIcon } from "@heroicons/react/24/outline";
import type { CambioDePrecioHoy } from "@/lib/products/edicion";
import { LineaCambio } from "./CambiosHoy";

/**
 * Historial de precios de un producto, dentro de su ficha: cada cambio de
 * precio normal u oferta del último año, con fecha, sede y quién lo hizo.
 * Se carga recién al abrirlo para no demorar la ficha.
 */
export default function HistorialPrecios({ barcode }: { barcode: string }) {
  const [abierto, setAbierto] = useState(false);
  const [cambios, setCambios] = useState<CambioDePrecioHoy[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = () => {
    setError(null);
    setCambios(null);
    fetch(`/api/products/cambios?barcode=${encodeURIComponent(barcode)}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error || "No se pudo cargar");
        setCambios(d.cambios ?? []);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Sin conexión"));
  };

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => {
          setAbierto(true);
          cargar();
        }}
        className="flex items-center gap-2 h-11 text-xs font-black uppercase tracking-widest text-white/50"
      >
        <ClockIcon className="w-5 h-5" /> Ver historial de precios
      </button>
    );
  }

  return (
    <section aria-label="Historial de precios" className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
      <p className="text-xs font-black uppercase tracking-widest text-white/50">Historial de precios</p>
      {error && (
        <p className="text-sm text-amber-300 font-bold">
          {error}{" "}
          <button type="button" onClick={cargar} className="underline">
            Reintentar
          </button>
        </p>
      )}
      {!error && cambios === null && <ArrowPathIcon className="w-6 h-6 text-white/40 animate-spin" />}
      {cambios?.length === 0 && <p className="text-sm text-white/40">Sin cambios registrados en el último año.</p>}
      <ul className="space-y-2">
        {cambios?.slice(0, 30).map((c, i) => (
          <LineaCambio key={`${c.cuando}-${i}`} c={c} conNombre={false} conDia />
        ))}
      </ul>
    </section>
  );
}
