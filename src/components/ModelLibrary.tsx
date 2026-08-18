import { useMemo } from "react";
import type { Hardware, ModelSpec } from "../lib/engine";
import { MODELS, fmtGB, modelPreview } from "../lib/engine";
import { Ic, Led } from "./ui";

interface Props {
  hw: Hardware;
  selectedId: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
}

export default function ModelLibrary({ hw, selectedId, onSelect, disabled }: Props) {
  const previews = useMemo(() => {
    const map = new Map<string, ReturnType<typeof modelPreview>>();
    MODELS.forEach((m) => map.set(m.id, modelPreview(hw, m)));
    return map;
  }, [hw]);

  const maxTps = Math.max(...[...previews.values()].map((p) => p.tps), 1);

  return (
    <section className="panel h-full flex flex-col">
      <div className="panel-head">
        <span className="sec-index">02</span>
        <h2 className="sec-title">Biblioteca de Modelos</h2>
        <span className="ml-auto chip">GGUF · {MODELS.length} modelos</span>
      </div>

      <div className="p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 overflow-y-auto">
        {MODELS.map((m: ModelSpec) => {
          const pv = previews.get(m.id)!;
          const selected = m.id === selectedId;
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(m.id)}
              className={`group relative text-left rounded-[12px] border p-3.5 transition-all duration-200 overflow-hidden ${
                selected
                  ? "border-amber/70 bg-amber/[0.06] shadow-[0_0_0_1px_rgba(255,178,36,0.25),0_10px_28px_rgba(0,0,0,0.35)]"
                  : "border-line bg-raise/40 hover:border-line2 hover:bg-raise/80 hover:-translate-y-0.5"
              } ${disabled ? "opacity-50 pointer-events-none" : ""}`}
            >
              {selected && (
                <span className="absolute top-0 left-0 h-[2px] w-full bg-gradient-to-r from-amber via-amber2 to-transparent" />
              )}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-display font-semibold text-[0.92rem] text-fog leading-tight group-hover:text-amber2 transition-colors">
                    {m.name}
                  </div>
                  <div className="font-mono text-[0.62rem] text-faint mt-0.5">
                    {m.params.toFixed(1)}B parámetros · {m.family}
                  </div>
                </div>
                <span className="chip">{m.tag}</span>
              </div>

              <p className="text-[0.68rem] text-dim leading-snug mt-2 min-h-[2.1rem]">{m.desc}</p>

              <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                <span className={`chip ${pv.fits ? "border-teal/40 text-teal" : "border-coral/40 text-coral"}`}>
                  {pv.quant} · {fmtGB(pv.sizeGB)}
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[0.64rem] text-dim">
                  <Led tone={pv.fits ? "teal" : "coral"} />
                  {pv.fits ? `${pv.tps.toFixed(1)} tok/s` : "no cabe"}
                </span>
              </div>

              {/* relative speed bar */}
              <div className="mt-2.5 h-1 rounded-full bg-[#1a2532] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${pv.fits ? "bg-teal/80" : "bg-coral/50"}`}
                  style={{ width: `${Math.max((pv.tps / maxTps) * 100, pv.fits ? 4 : 100)}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      <div className="px-4 py-2.5 border-t border-line flex items-center gap-2 text-[0.64rem] text-faint">
        <Ic name="zap" size={12} className="text-amber/80" />
        Las tarjetas se re-puntúan contra la máquina detectada — los tamaños asumen la cuantización recomendada.
      </div>
    </section>
  );
}
