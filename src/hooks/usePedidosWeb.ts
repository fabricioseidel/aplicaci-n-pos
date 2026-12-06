"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { nuevos, type PedidoWeb } from "@/lib/pedidos-web";

/** Cada cuánto se pregunta: un flash tiene al repartidor en camino. */
const CADA_MS = 30_000;

// ── Campanilla ─────────────────────────────────────────────────────────────
// Web Audio y no un .mp3: no depende de un archivo que se pierda en un
// despliegue. El navegador (y el WebView del APK) no deja sonar nada antes del
// primer toque, así que el contexto se crea en el primer toque de la pantalla;
// en la caja eso pasa a los segundos de abrir la app.

let ctx: AudioContext | null = null;

function desbloquearAudio() {
  if (ctx || typeof window === "undefined") return;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
}

export function sonarCampanilla() {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.([300, 150, 300, 150, 300]);
  if (!ctx) return;
  void ctx.resume?.();
  const notas = [880, 1174.66, 1567.98];
  const t0 = ctx.currentTime;
  for (let r = 0; r < 3; r++) {
    notas.forEach((f, i) => {
      const t = t0 + r * 1.05 + i * 0.16;
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = "sine";
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.4, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }
}

export interface EstadoPedidosWeb {
  pedidos: PedidoWeb[] | null;
  error: string | null;
  /** Llegados mientras la app estaba abierta y que nadie miró todavía. */
  sinVer: PedidoWeb[];
  marcarVistos: () => void;
  recargar: () => void;
}

/**
 * Revisa los pedidos web pagados cada 30 s y avisa los que llegan.
 *
 * La primera carga no suena: los que ya estaban son la línea base (aparecen
 * en la lista igual). Desde ahí, cada pedido nuevo suena, vibra y llama a
 * `alLlegar`, que la pantalla usa para imprimir solo si así se configuró.
 */
export function usePedidosWeb(alLlegar?: (p: PedidoWeb) => void): EstadoPedidosWeb {
  const [pedidos, setPedidos] = useState<PedidoWeb[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sinVer, setSinVer] = useState<PedidoWeb[]>([]);
  const vistos = useRef<Set<string> | null>(null);
  const alLlegarRef = useRef(alLlegar);
  alLlegarRef.current = alLlegar;

  useEffect(() => {
    const unaVez = () => desbloquearAudio();
    window.addEventListener("pointerdown", unaVez, { once: true });
    return () => window.removeEventListener("pointerdown", unaVez);
  }, []);

  const revisar = useCallback(async () => {
    try {
      const r = await fetch("/api/pedidos-web", { cache: "no-store" });
      if (r.status === 401 || r.status === 403) return; // sin sesión: la app ya pide entrar
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "No se pudieron cargar los pedidos web");
      const lista: PedidoWeb[] = d.pedidos ?? [];
      const llegados = nuevos(vistos.current, lista);
      vistos.current = new Set([...(vistos.current ?? []), ...lista.map((p) => p.id)]);
      setPedidos(lista);
      setError(null);
      if (llegados.length > 0) {
        setSinVer((prev) => [...llegados, ...prev.filter((p) => !llegados.some((n) => n.id === p.id))]);
        sonarCampanilla();
        for (const p of llegados) alLlegarRef.current?.(p);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sin conexión");
    }
  }, []);

  useEffect(() => {
    void revisar();
    const t = setInterval(() => void revisar(), CADA_MS);
    const alVolver = () => {
      if (document.visibilityState === "visible") void revisar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [revisar]);

  return {
    pedidos,
    error,
    sinVer,
    marcarVistos: () => setSinVer([]),
    recargar: () => void revisar(),
  };
}
