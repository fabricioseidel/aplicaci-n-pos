"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowPathIcon, TagIcon, XMarkIcon } from "@heroicons/react/24/outline";
import MoneyInput from "@/components/ui/MoneyInput";
import { cambiarPrecio } from "@/services/products";
import { useToast } from "@/contexts/ToastContext";
import { useBranchOpcional } from "@/contexts/BranchContext";
import type { ProductUI } from "@/types";

/** Un precio por encima de esto pide confirmar: casi siempre es un código pegado. */
export const PRECIO_ALTO_CONFIRMAR = 100000;

interface PriceSheetProps {
  product: ProductUI;
  onCancel: () => void;
  /** Precio guardado: el producto ya se puede vender. `sede`: dónde quedó. */
  onSaved: (product: ProductUI, info: { sede: string | null; todas: boolean }) => void;
  /**
   * "sin-precio" (por defecto): el producto no tiene precio y no entra al
   * carrito hasta tenerlo. "corregir": tiene precio pero está mal; se cambia
   * en la ficha desde el carrito, sin ir a Productos.
   */
  modo?: "sin-precio" | "corregir";
}

/**
 * "Este producto no tiene precio": se pide ahí mismo, se guarda y recién
 * entonces entra al carrito. Antes un producto a $0 se regalaba junto con el
 * resto de la venta, o la venta fallaba con un error de SQL.
 *
 * El precio queda SÓLO en la sede donde se está vendiendo (la principal
 * cambia la ficha y la web; otra sede guarda su precio propio), salvo que se
 * elija "Todas las sedes".
 */
export default function PriceSheet({ product, onCancel, onSaved, modo = "sin-precio" }: PriceSheetProps) {
  const { showToast } = useToast();
  const corregir = modo === "corregir";
  const [price, setPrice] = useState<number | null>(corregir && product.price > 0 ? product.price : null);
  const [saving, setSaving] = useState(false);
  const [todas, setTodas] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const sedes = useBranchOpcional();
  const sede = sedes?.currentBranch ?? null;
  const variasSedes = (sedes?.branches.length ?? 0) > 1;
  const otras = (sedes?.branches ?? []).filter((b) => b.id !== sede?.id).map((b) => b.name);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const save = async () => {
    if (!price || price <= 0 || saving) return;
    if (corregir && price === product.price && !todas) {
      onCancel();
      return;
    }
    if (
      price > PRECIO_ALTO_CONFIRMAR &&
      !window.confirm(`¿Seguro que ${product.name} cuesta $${price.toLocaleString("es-CL")}?`)
    ) {
      return;
    }
    setSaving(true);
    try {
      const r = await cambiarPrecio({
        barcode: product.id,
        precio: price,
        branchId: sede?.id ?? null,
        todasLasSedes: todas,
      });
      const precioDeSede = Boolean(r.producto?.precioDeSede);
      // Corregir sólo toca el precio normal: una oferta vigente sigue igual.
      onSaved(
        corregir ? { ...product, price, precioDeSede } : { ...product, price, precioDeSede, offerPrice: undefined },
        { sede: r.sede, todas: r.todas }
      );
    } catch (e) {
      showToast(e instanceof Error ? e.message : "No se pudo guardar el precio", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#111] border border-amber-500/30 rounded-2xl p-5 text-white">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2 text-amber-400 min-w-0">
            <TagIcon className="h-6 w-6 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-black truncate">{product.name}</h2>
              <p className="text-xs text-amber-200/80 font-bold">
                {corregir
                  ? `Precio actual $${product.price.toLocaleString("es-CL")}${variasSedes && sede ? ` en ${sede.name}` : ""}`
                  : `Este producto no tiene precio${variasSedes && sede ? ` en ${sede.name}` : ""}`}
              </p>
            </div>
          </div>
          <button type="button" onClick={onCancel} aria-label="Cerrar" className="p-2 -m-2 text-white/40">
            <XMarkIcon className="h-6 w-6" />
          </button>
        </div>

        <label className="block text-xs font-black uppercase tracking-widest text-white/50 mb-1">
          {corregir ? "Precio correcto" : "Precio"} {product.byWeight ? "por kilo" : "de venta"}
        </label>
        <MoneyInput
          ref={inputRef}
          value={price}
          onChange={setPrice}
          onEnter={save}
          aria-label="Precio"
          className="w-full bg-black border-2 border-white/10 rounded-2xl px-4 h-16 text-3xl font-black text-white text-center outline-none focus:border-amber-500"
        />
        {variasSedes && sede ? (
          <>
            <div
              role="radiogroup"
              aria-label="Dónde rige el precio"
              className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1"
            >
              {[
                { valor: false, label: `Solo ${sede.name}` },
                { valor: true, label: "Todas las sedes" },
              ].map((o) => (
                <button
                  key={String(o.valor)}
                  type="button"
                  role="radio"
                  aria-checked={todas === o.valor}
                  onClick={() => setTodas(o.valor)}
                  className={`h-10 rounded-lg text-xs font-black truncate px-2 ${
                    todas === o.valor ? "bg-amber-500 text-black" : "text-white/60"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-white/40">
              {todas
                ? "Todas las sedes cobran este precio desde ahora."
                : `Cambia solo en ${sede.name}${otras.length ? `: ${otras.join(" y ")} mantiene su precio` : ""}.${
                    corregir ? " Se actualiza esta venta y las próximas." : ""
                  }`}
            </p>
          </>
        ) : (
          <p className="mt-2 text-[11px] text-white/40">
            {corregir
              ? "Se guarda en la ficha y se actualiza esta venta y las próximas."
              : "Queda guardado en la ficha para las próximas ventas."}
          </p>
        )}
        {corregir && product.offerPrice !== undefined && (
          <p className="mt-1 text-[11px] text-amber-300/80">
            Tiene una oferta vigente (${product.offerPrice.toLocaleString("es-CL")}): mientras dure, se cobra la oferta.
          </p>
        )}

        <div className="flex gap-2 pt-4">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 h-14 rounded-xl bg-white/5 text-white/70 text-xs font-black uppercase tracking-widest"
          >
            {corregir ? "Cancelar" : "No sé el precio"}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!price || saving}
            className="flex-[1.4] h-14 rounded-xl bg-amber-500 text-black text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 disabled:opacity-30"
          >
            {saving && <ArrowPathIcon className="h-4 w-4 animate-spin" />}
            {corregir ? "Guardar precio" : "Guardar y agregar"}
          </button>
        </div>
      </div>
    </div>
  );
}
