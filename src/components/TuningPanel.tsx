import { useState } from "react";
import type { Hardware, ModelSpec, Projection, Settings, TaskMode, Zone } from "../lib/engine";
import { LORAS, QUANTS, TASKS, fmtGB, taskById } from "../lib/engine";
import { Ic, SliderRow, ToggleRow, useAnimatedNumber } from "./ui";

const ZONE_META: Record<Zone, { label: string; cls: string }> = {
  fit: { label: "velocidad plena", cls: "text-teal border-teal/40" },
  sweet: { label: "punto ricitos", cls: "text-teal border-teal/40" },
  coast: { label: "crucero", cls: "text-amber2 border-amber/40" },
  crawl: { label: "a rastras", cls: "text-coral border-coral/40" },
  over: { label: "no cabe", cls: "text-coral border-coral/40" },
};

const DISK_LABEL: Record<Hardware["storage"], string> = {
  nvme: "NVMe",
  ssd: "SSD",
  emmc: "eMMC",
  hdd: "HDD",
};

export interface Preset {
  id: string;
  name: string;
  modelId: string;
  quant: string;
  settings: Settings;
}

interface Props {
  hw: Hardware;
  model: ModelSpec;
  quantSel: string;
  onQuant: (q: string) => void;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  proj: Projection;
  status: "stopped" | "loading" | "running";
  onLaunch: () => void;
  onUnload: () => void;
  presets: Preset[];
  onSavePreset: (name: string) => void;
  onApplyPreset: (p: Preset) => void;
  onDeletePreset: (id: string) => void;
  onShrink: () => void;
  onTask: (t: TaskMode) => void;
}

const ctxLabel = (v: number) => (v >= 1024 ? `${v / 1024}k` : `${v}`);

export default function TuningPanel({
  hw,
  model,
  quantSel,
  onQuant,
  settings,
  onSettings,
  proj,
  status,
  onLaunch,
  onUnload,
  presets,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
  onShrink,
  onTask,
}: Props) {
  const [presetName, setPresetName] = useState("");
  const task = taskById(settings.task ?? "chat");
  const tps = useAnimatedNumber(proj.tps);
  const qual = useAnimatedNumber(proj.quality);

  const residentPct = (proj.residentGB / hw.ram) * 100;
  const streamPct = (proj.streamedGB / hw.ram) * 100;
  const kvPct = (proj.kvGB / hw.ram) * 100;
  const loraPct = (proj.loraGB / hw.ram) * 100;
  const ohPct = (proj.overheadGB / hw.ram) * 100;
  const zone = ZONE_META[proj.zone];
  const wearMeta: Record<string, { label: string; cls: string }> = {
    none: { label: "nand en reposo", cls: "text-teal border-teal/40" },
    light: { label: "nand segura", cls: "text-teal border-teal/40" },
    moderate: { label: "desgaste moderado", cls: "text-amber2 border-amber/40" },
    heavy: { label: "desgaste alto", cls: "text-coral border-coral/40" },
  };
  const wm = wearMeta[proj.wear];

  return (
    <section className="panel h-full flex flex-col">
      <div className="panel-head">
        <span className="sec-index">03</span>
        <h2 className="sec-title">Consola de Ajuste</h2>
        <span className="ml-auto chip text-teal border-teal/40">motor adaptativo</span>
      </div>

      <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-5 flex-1 overflow-y-auto">
        {/* ------- left column: controls ------- */}
        <div className="space-y-5">
          {/* quant selector */}
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <span className="font-display text-[0.72rem] font-semibold tracking-wider uppercase text-dim">
                Cuantización
              </span>
              <span className="font-mono text-[0.64rem] text-faint">pesos @ {proj.activeQuant.label}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onQuant("auto")}
                className={`chip py-1.5 px-2.5 text-[0.66rem] transition-all cursor-pointer ${
                  quantSel === "auto"
                    ? "border-amber text-amber bg-amber/10 shadow-[0_0_12px_rgba(255,178,36,0.25)]"
                    : "hover:border-line2 hover:text-fog"
                }`}
              >
                AUTO
              </button>
              {QUANTS.map((q) => {
                const size = model.params * q.bpp;
                const active = quantSel === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => onQuant(q.id)}
                    title={`≈${fmtGB(size)} on disk`}
                    className={`chip py-1.5 px-2.5 text-[0.66rem] transition-all cursor-pointer ${
                      active
                        ? "border-amber text-amber bg-amber/10 shadow-[0_0_12px_rgba(255,178,36,0.25)]"
                        : "hover:border-line2 hover:text-fog"
                    }`}
                  >
                    {q.label}
                    <span className="opacity-60 ml-1">{fmtGB(size)}</span>
                  </button>
                );
              })}
            </div>
            {proj.recommended && quantSel !== "auto" && (
              <p className="text-[0.64rem] text-faint mt-1.5">
                El motor sugiere <span className="text-amber2">{proj.activeQuant.id === proj.recommended ? proj.activeQuant.label : QUANTS.find((q) => q.id === proj.recommended)?.label}</span> para este presupuesto de memoria.
              </p>
            )}
          </div>

          {/* task mode */}
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <span className="font-display text-[0.72rem] font-semibold tracking-wider uppercase text-dim">
                Modo de tarea
              </span>
              <span className="font-mono text-[0.64rem] text-faint">en RAM: {task.hotLabel}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TASKS.map((t) => {
                const active = (settings.task ?? "chat") === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onTask(t.id)}
                    title={t.desc}
                    className={`chip py-1.5 px-2.5 text-[0.66rem] transition-all cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? "border-teal text-teal bg-teal/10 shadow-[0_0_12px_rgba(61,220,191,0.25)]"
                        : "hover:border-line2 hover:text-fog"
                    }`}
                  >
                    <Ic name={t.icon} size={12} /> {t.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[0.64rem] text-faint mt-1.5 leading-snug">
              {task.desc} Cambiar de modo reajusta el contexto, recoloca el notch turquesa e intercambia
              el adaptador LoRA en caliente — sin reiniciar el modelo.
            </p>
          </div>

          {/* sliders */}
          <div className="space-y-3.5 rounded-[10px] border border-line bg-deep/40 p-3.5">
            <SliderRow
              label="Ventana de contexto"
              display={ctxLabel(settings.ctx)}
              value={settings.ctx}
              min={256}
              max={16384}
              step={256}
              onChange={(v) => onSettings({ ctx: v })}
              hint="Más memoria cuesta caché KV. 2k–4k es la zona de ahorro."
            />
            <SliderRow
              label="Hilos de trabajo"
              display={`${settings.threads}`}
              value={settings.threads}
              min={1}
              max={32}
              onChange={(v) => onSettings({ threads: v })}
              hint={`La máquina tiene ${hw.threads} hilos lógicos.`}
            />
            <SliderRow
              label="Tamaño de lote"
              display={`${settings.batch}`}
              value={settings.batch}
              min={4}
              max={128}
              step={4}
              onChange={(v) => onSettings({ batch: v })}
            />
            {hw.vram > 0 ? (
              <SliderRow
                label="Offload a GPU"
                display={`${settings.offload}%`}
                value={settings.offload}
                min={0}
                max={100}
                step={5}
                onChange={(v) => onSettings({ offload: v })}
                hint={`${hw.gpuName} · ${hw.vram} GB VRAM — el motor lo limita a lo que de verdad cabe.`}
              />
            ) : (
              <div className="flex items-center gap-2 text-[0.64rem] text-faint">
                <Ic name="gpu" size={13} className="text-faint" />
                Sin GPU dedicada — ruta pura de CPU; mmap la mantiene honesta.
              </div>
            )}
          </div>

          {/* toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <ToggleRow
              label="Pesos con mmap"
              desc="Pesos streameados del disco; la RAM solo retiene páginas calientes"
              on={settings.mmap}
              onChange={(v) => onSettings({ mmap: v })}
              tag="ahorra RAM"
            />
            <ToggleRow
              label="Ráfagas read-ahead"
              desc="Precarga capas en barridos secuenciales — sin thrash 4K aleatorio"
              on={settings.prefetch}
              onChange={(v) => onSettings({ prefetch: v })}
              tag="amigo del SSD"
            />
            <ToggleRow
              label="Capas calientes"
              desc="Fija en RAM las capas que la tarea consulta, tras su primer pase"
              on={settings.hotset}
              onChange={(v) => onSettings({ hotset: v })}
              tag="−58% lecturas"
            />
            <ToggleRow
              label="Flash attention"
              desc="Kernels fusionados, prefill más rápido, menos tráfico de KV"
              on={settings.flash}
              onChange={(v) => onSettings({ flash: v })}
              tag="+8% t/s"
            />
            <ToggleRow
              label="KV cuantizada"
              desc="Guarda la caché KV en Q8_0 en vez de F16"
              on={settings.kvQuant}
              onChange={(v) => onSettings({ kvQuant: v })}
              tag="½ KV"
            />
            <ToggleRow
              label="Poda de contexto"
              desc="Ventana deslizante que descarta tokens lejanos bajo presión"
              on={settings.prune}
              onChange={(v) => onSettings({ prune: v })}
              tag="-25% KV"
            />
            <ToggleRow
              label="Decod. especulativa"
              desc="Un modelo borrador diminuto verifica tokens por adelantado"
              on={settings.spec}
              onChange={(v) => onSettings({ spec: v })}
              tag={model.params <= 4 ? "+18% t/s" : "solo modelos pequeños"}
            />
            <ToggleRow
              label="Afinidad de núcleos"
              desc="Ancla los workers a núcleos físicos, evita el thrash de SMT"
              on={settings.affinity}
              onChange={(v) => onSettings({ affinity: v })}
              tag="+5% t/s"
            />
          </div>

          {/* expert adapters (LoRA) */}
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <span className="font-display text-[0.72rem] font-semibold tracking-wider uppercase text-dim">
                Adaptadores de experto (LoRA)
              </span>
              <span className="font-mono text-[0.64rem] text-faint">
                {settings.lora === "none" ? "base pura" : "swap en caliente · milisegundos"}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onSettings({ lora: "none" })}
                className={`chip py-1.5 px-2.5 text-[0.66rem] transition-all cursor-pointer ${
                  settings.lora === "none"
                    ? "border-sky text-sky bg-sky/10 shadow-[0_0_12px_rgba(91,158,255,0.25)]"
                    : "hover:border-line2 hover:text-fog"
                }`}
              >
                Sin adaptador
              </button>
              {LORAS.map((l) => {
                const active = settings.lora === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => onSettings({ lora: l.id })}
                    title={l.desc}
                    className={`chip py-1.5 px-2.5 text-[0.66rem] transition-all cursor-pointer ${
                      active
                        ? "border-sky text-sky bg-sky/10 shadow-[0_0_12px_rgba(91,158,255,0.25)]"
                        : "hover:border-line2 hover:text-fog"
                    }`}
                  >
                    {l.label}
                    <span className="opacity-60 ml-1">{l.sizeMB} MB · +{l.boost}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[0.64rem] text-faint mt-1.5 leading-snug">
              El combo ideal: una base ≤ 3B que vive 100% en RAM + un adaptador de ~150 MB. La memoria
              nunca pasa de ~2 GB, la velocidad no se toca y la base se comporta como un modelo mayor,
              experto en tu tarea. El motor los inyecta y retira sin reiniciar nada.
            </p>
          </div>

          {/* ------- the Goldilocks dial ------- */}
          <div className="rounded-[10px] border border-amber/25 bg-amber/[0.04] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-[0.72rem] font-semibold tracking-wider uppercase text-amber2 flex items-center gap-1.5">
                <Ic name="gauge" size={13} /> Streaming de pesos
              </span>
              <span className={`chip ${zone.cls} transition-colors`}>{zone.label}</span>
            </div>
            <p className="text-[0.64rem] text-dim leading-snug">
              Carga solo las capas que cada token necesita de verdad; el resto se pagina desde tu{" "}
              <span className="text-fog">{DISK_LABEL[hw.storage]}</span> bajo demanda. Deslizar a la derecha
              funciona en hardware más débil pero cuesta velocidad — más optimizado es más lento. El notch
              turquesa es el punto Ricitos: la máxima velocidad que aún cabe. Las lecturas siguen siendo
              secuenciales y las escrituras NAND rozan el cero — el SSD no paga la fiesta.
            </p>
            <div className="relative pt-1.5 pb-0.5">
              {proj.sweet !== null && proj.sweet > 0 && (
                <div
                  className="absolute top-0 bottom-3 w-[2px] bg-teal z-10 pointer-events-none"
                  style={{ left: `${proj.sweet}%` }}
                  title={`Punto Ricitos: ${proj.sweet}%`}
                >
                  <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-teal shadow-[0_0_9px_rgba(61,220,191,0.95)]" />
                </div>
              )}
              <input
                type="range"
                min={0}
                max={95}
                step={5}
                value={settings.stream}
                onChange={(e) => onSettings({ stream: Number(e.target.value) })}
                className="slider w-full"
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[0.56rem] text-faint uppercase tracking-[0.14em]">
              <span>residencia total</span>
              <span className="normal-case tracking-normal text-[0.62rem] text-fog tabular-nums">
                {settings.stream === 0
                  ? "todos los pesos en RAM"
                  : `${settings.stream}% streameado · ${fmtGB(proj.streamedGB)} en disco`}
              </span>
              <span>máx. stream</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap min-h-[1.6rem]">
              {proj.sweet === null ? (
                <span className="text-[0.64rem] text-coral">
                  Demasiado grande incluso streameado al máximo — solo el corte caliente supera este presupuesto.
                </span>
              ) : proj.sweet > 0 && settings.stream !== proj.sweet ? (
                <button
                  type="button"
                  className="btn btn-ghost py-1 px-2.5 text-[0.62rem]"
                  onClick={() => onSettings({ stream: proj.sweet ?? 0 })}
                >
                  <Ic name="feather" size={11} className="text-teal" />
                  {settings.stream < proj.sweet
                    ? `streamea el ${proj.sweet}% para que quepa`
                    : `volver al punto (${proj.sweet}%)`}
                </button>
              ) : proj.sweet === 0 && settings.stream > 15 ? (
                <button
                  type="button"
                  className="btn btn-ghost py-1 px-2.5 text-[0.62rem]"
                  onClick={() => onSettings({ stream: 0 })}
                >
                  <Ic name="zap" size={11} className="text-amber" /> cabe nativo — a velocidad plena
                </button>
              ) : settings.stream === proj.sweet && proj.sweet > 0 ? (
                <span className="text-[0.64rem] text-teal flex items-center gap-1.5">
                  <Ic name="feather" size={11} /> equilibrio — lo más lento que puede ser, lo más rápido que debe
                </span>
              ) : null}
            </div>
          </div>

          {/* NAND wear readout */}
          {settings.stream > 0 && (
            <div className="rounded-[10px] border border-line bg-deep/40 p-3 fadeup">
              <div className="flex items-center gap-2 mb-1.5">
                <Ic name="disk" size={13} className="text-sky" />
                <span className="font-display text-[0.62rem] font-semibold tracking-[0.18em] uppercase text-faint">
                  Desgaste de disco
                </span>
                <span className={`ml-auto chip py-0.5 px-1.5 text-[0.56rem] ${wm.cls}`}>{wm.label}</span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[0.62rem] text-dim tabular-nums">
                <span>
                  lecturas{" "}
                  {proj.diskReadsGBph >= 1000
                    ? `${(proj.diskReadsGBph / 1024).toFixed(1)} TB/h`
                    : `${proj.diskReadsGBph >= 10 ? proj.diskReadsGBph.toFixed(0) : proj.diskReadsGBph.toFixed(1)} GB/h`}
                </span>
                <span className="text-sky">
                  escrituras {proj.diskWritesGBph < 0.1 ? "<0.1" : proj.diskWritesGBph.toFixed(1)} GB/h
                </span>
                <span className="text-faint">≈ {((proj.diskWritesGBph * 730) / 1024).toFixed(2)} TB/año @ 2 h·día</span>
              </div>
              <p className="text-[0.62rem] text-faint mt-1.5 leading-snug">
                {proj.wearNote} La resistencia NAND se consume con <span className="text-dim">escrituras</span>,
                no con lecturas — el motor mantiene la caché caliente y lee en secuencial para que el
                streaming sea de solo lectura.
              </p>
            </div>
          )}
        </div>

        {/* ------- right column: readouts ------- */}
        <div className="space-y-4">
          {/* headline numbers */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-[12px] border border-line bg-deep/60 p-3 text-center">
              <div className="font-display font-bold text-[1.7rem] leading-none text-amber2 num-glow-amber tabular-nums">
                {tps.toFixed(1)}
              </div>
              <div className="font-mono text-[0.6rem] text-faint mt-1.5 tracking-wider uppercase">tok / s</div>
            </div>
            <div className="rounded-[12px] border border-line bg-deep/60 p-3 text-center">
              <div className="font-display font-bold text-[1.7rem] leading-none text-teal num-glow-teal tabular-nums">
                {qual.toFixed(1)}
                <span className="text-[0.9rem]">%</span>
              </div>
              <div className="font-mono text-[0.6rem] text-faint mt-1.5 tracking-wider uppercase">calidad conservada</div>
            </div>
            <div className="rounded-[12px] border border-line bg-deep/60 p-3 text-center">
              <div className="font-display font-bold text-[1.7rem] leading-none text-sky tabular-nums">
                {(proj.ttft / 1000).toFixed(2)}
                <span className="text-[0.9rem]">s</span>
              </div>
              <div className="font-mono text-[0.6rem] text-faint mt-1.5 tracking-wider uppercase">primer token</div>
            </div>
          </div>

          {/* memory composition */}
          <div className="rounded-[10px] border border-line bg-raise/50 p-3">
            <div className="flex items-baseline justify-between mb-2">
                <span className="font-display text-[0.64rem] font-semibold tracking-[0.18em] uppercase text-faint">
                  Mapa de memoria
                </span>
                <span className={`font-mono text-[0.7rem] ${proj.fits ? "text-teal" : "text-coral"}`}>
                  {proj.fits ? "dentro del presupuesto" : `${fmtGB(proj.ramUsed - proj.budget)} sobre el presupuesto`}
                </span>            </div>
            <div className="relative h-3.5 rounded-md bg-[#1a2532] border border-line overflow-hidden flex">
              <div className="h-full bg-gradient-to-r from-[#8a5c00] to-amber transition-all duration-700" style={{ width: `${residentPct}%` }} title="resident weights (in RAM)" />
              {streamPct > 0 && (
                <div
                  className="h-full transition-all duration-700"
                  style={{
                    width: `${streamPct}%`,
                    backgroundImage:
                      "repeating-linear-gradient(-45deg, rgba(242,184,57,0.30) 0 4px, rgba(242,184,57,0.05) 4px 8px)",
                  }}
                  title={`streamed from disk on demand — ${fmtGB(proj.streamedGB)} never resident`}
                />
              )}
              <div className="h-full bg-gradient-to-r from-[#1f4d7e] to-sky transition-all duration-700" style={{ width: `${kvPct}%` }} title="caché KV" />
              {loraPct > 0 && (
                <div
                  className="h-full bg-gradient-to-r from-[#2c4a63] to-[#7d93a8] transition-all duration-700"
                  style={{ width: `${loraPct}%` }}
                  title="adaptador LoRA"
                />
              )}
              <div className="h-full bg-[#3d5065] transition-all duration-700" style={{ width: `${ohPct}%` }} title="overhead del runtime" />
              <div
                className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-fog/80"
                style={{ left: `${Math.min((proj.budget / hw.ram) * 100, 100)}%` }}
                title="budget line"
              />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[0.62rem] font-mono text-dim">
              <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-[3px] bg-amber inline-block" /> residentes {fmtGB(proj.residentGB)}</span>
              {proj.streamedGB > 0.01 && (
                <span className="flex items-center gap-1.5 text-amber2">
                  <i className="w-2 h-2 rounded-[3px] inline-block" style={{ backgroundImage: "repeating-linear-gradient(-45deg, rgba(242,184,57,0.55) 0 3px, rgba(242,184,57,0.12) 3px 6px)" }} /> paginado del disco {fmtGB(proj.streamedGB)}
                </span>
              )}
              {proj.offloadedGB > 0.01 && (
                <span className="flex items-center gap-1.5 text-teal"><i className="w-2 h-2 rounded-[3px] bg-teal inline-block" /> on GPU {fmtGB(proj.offloadedGB)}</span>
              )}
              <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-[3px] bg-sky inline-block" /> KV {fmtGB(proj.kvGB)}</span>
              {proj.loraGB > 0.001 && (
                <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-[3px] bg-[#7d93a8] inline-block" /> LoRA {fmtGB(proj.loraGB)}</span>
              )}
              <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-[3px] bg-[#3d5065] inline-block" /> runtime {fmtGB(proj.overheadGB)}</span>
            </div>
          </div>

          {/* warnings */}
          {proj.warnings.length > 0 && (
            <div className="space-y-1.5">
              {proj.warnings.map((w, i) => (
                <div key={i} className="fadeup flex items-start gap-2 rounded-[8px] border border-coral/35 bg-coral/[0.07] px-3 py-2 text-[0.68rem] text-[#ffb3b3] leading-snug">
                  <Ic name="warn" size={13} className="text-coral mt-0.5 flex-none" />
                  <span>{w}</span>
                </div>
              ))}
              {!proj.fits && proj.recommended && (
                <button type="button" className="btn btn-ghost py-1.5 text-[0.68rem] w-full justify-center" onClick={onShrink}>
                  <Ic name="zap" size={13} className="text-amber" /> Encoger para caber — bajar a {QUANTS.find((q) => q.id === proj.recommended)?.label}
                </button>
              )}
            </div>
          )}

          {/* engine decisions */}
          <div className="rounded-[10px] border border-teal/25 bg-teal/[0.04] p-3">
            <div className="flex items-center gap-2 mb-2">
              <Ic name="layers" size={14} className="text-teal" />
              <span className="font-display text-[0.64rem] font-semibold tracking-[0.18em] uppercase text-teal">
                Lo que decidió el motor
              </span>
            </div>
            <ul className="space-y-1.5">
              {proj.decisions.map((d, i) => (
                <li key={i} className="flex items-start gap-2 text-[0.68rem] text-dim leading-snug fadeup">
                  <span className="text-teal/80 font-mono mt-[1px]">›</span> {d}
                </li>
              ))}
            </ul>
          </div>

          {/* presets */}
          <div className="rounded-[10px] border border-line bg-deep/40 p-3">
            <div className="font-display text-[0.64rem] font-semibold tracking-[0.18em] uppercase text-faint mb-2">
              Ajustes guardados
            </div>
            <div className="flex gap-2 mb-2">
              <input
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && presetName.trim()) {
                    onSavePreset(presetName.trim());
                    setPresetName("");
                  }
                }}
                placeholder="p. ej. modo-noche"
                className="flex-1 min-w-0 bg-raise border border-line2 rounded-[8px] px-2.5 py-1.5 text-[0.72rem] font-mono text-fog placeholder:text-faint outline-none focus:border-amber transition-colors"
              />
              <button
                type="button"
                className="btn btn-ghost py-1.5 px-3 text-[0.66rem]"
                disabled={!presetName.trim()}
                onClick={() => {
                  onSavePreset(presetName.trim());
                  setPresetName("");
                }}
              >
                <Ic name="save" size={12} /> Guardar
              </button>
            </div>
            {presets.length === 0 ? (
              <p className="text-[0.64rem] text-faint">Nada guardado aún — ajusta una configuración y guárdala para después.</p>
            ) : (
              <ul className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
                {presets.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-[8px] border border-line bg-raise/50 px-2.5 py-1.5 group hover:border-line2 transition-colors">
                    <button type="button" onClick={() => onApplyPreset(p)} className="flex-1 min-w-0 text-left cursor-pointer">
                      <span className="font-mono text-[0.7rem] text-fog group-hover:text-amber2 transition-colors">{p.name}</span>
                      <span className="block font-mono text-[0.58rem] text-faint truncate">
                        {p.settings.ctx >= 1024 ? `${p.settings.ctx / 1024}k` : p.settings.ctx} ctx · {p.settings.threads}T · {p.quant === "auto" ? "auto" : p.quant}
                      </span>
                    </button>
                    <button type="button" onClick={() => onDeletePreset(p.id)} className="text-faint hover:text-coral transition-colors p-1 cursor-pointer" title="Delete preset">
                      <Ic name="trash" size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* launch */}
          <div className="flex gap-2 pt-1">
            {status !== "running" ? (
              <button
                type="button"
                className="btn btn-amber flex-1 justify-center py-3 text-[0.9rem]"
                onClick={onLaunch}
                disabled={!proj.fits || status === "loading" || (proj.recommended === null && proj.sweet === null)}
              >
                <Ic name="play" size={15} strokeWidth={2} />
                {status === "loading" ? "Cargando pesos…" : `Encender ${model.name}`}
              </button>
            ) : (
              <button type="button" className="btn btn-coral flex-1 justify-center py-3 text-[0.9rem]" onClick={onUnload}>
                <Ic name="stop" size={14} strokeWidth={2} /> Descargar modelo
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
