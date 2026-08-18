import type { ReactNode } from "react";
import type { Hardware, MemClass, StorageKind } from "../lib/engine";
import { PRESETS, fmtGB } from "../lib/engine";
import { Ic, Led, Meter } from "./ui";

interface Props {
  hw: Hardware;
  scanning: boolean;
  scanLog: string[];
  ramUsed: number;
  budget: number;
  fits: boolean;
  streamedGB: number;
  onField: (patch: Partial<Hardware>) => void;
  onPreset: (id: string) => void;
  onRescan: () => void;
}

const MEM_OPTIONS: { v: MemClass; label: string }[] = [
  { v: "ddr5", label: "DDR5 · doble canal" },
  { v: "dual", label: "DDR4 · doble canal" },
  { v: "single", label: "DDR4 · canal único" },
];

const DISK_OPTIONS: { v: StorageKind; label: string }[] = [
  { v: "nvme", label: "NVMe (Gen3/4)" },
  { v: "ssd", label: "SATA SSD" },
  { v: "emmc", label: "eMMC" },
  { v: "hdd", label: "HDD mecánico" },
];

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="font-mono text-[0.56rem] tracking-[0.18em] uppercase text-faint block mb-1">{label}</span>
      {children}
    </label>
  );
}

function GroupTitle({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      <Ic name={icon} size={13} className="text-amber/80" />
      <span className="font-display text-[0.62rem] font-semibold tracking-[0.2em] uppercase text-dim">{children}</span>
      <span className="flex-1 h-px bg-line" />
    </div>
  );
}

export default function HardwarePanel({
  hw,
  scanning,
  scanLog,
  ramUsed,
  budget,
  fits,
  streamedGB,
  onField,
  onPreset,
  onRescan,
}: Props) {
  // cualquier edición manual convierte el perfil en "Personalizado"
  const edit = (patch: Partial<Hardware>) => onField({ id: "custom", ...patch });
  const pct = Math.min((ramUsed / hw.ram) * 100, 118);

  return (
    <section className="panel h-full flex flex-col overflow-hidden">
      <div className="panel-head">
        <span className="sec-index">01</span>
        <h2 className="sec-title">Máquina</h2>
        <span className="ml-auto flex items-center gap-2">
          {scanning ? (
            <span className="flex items-center gap-1.5 text-[0.66rem] font-mono text-amber">
              <Led tone="amber" pulse /> sondeando…
            </span>
          ) : (
            <button className="btn btn-ghost py-1 px-2.5 text-[0.66rem]" onClick={onRescan} title="Detectar el hardware de verdad">
              <Ic name="refresh" size={12} /> Rescan
            </button>
          )}
        </span>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto">
        {/* plantilla rápida */}
        <div>
          <div className="flex items-baseline justify-between mb-1.5">
            <span className="font-display text-[0.72rem] font-semibold tracking-wider uppercase text-dim">
              Plantilla rápida
            </span>
            <span className="font-mono text-[0.66rem] text-faint">{hw.name}</span>
          </div>
          <select
            className="sel w-full"
            value={hw.id}
            disabled={scanning}
            onChange={(e) => onPreset(e.target.value)}
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.name} · {p.threads} hilos / {p.ram} GB</option>
            ))}
            {hw.id === "custom" && <option value="custom">Perfil personalizado</option>}
          </select>
          <p className="text-[0.6rem] text-faint mt-1.5 leading-snug">
            Las plantillas solo rellenan la ficha — <span className="text-dim">cada campo de abajo es editable</span> y
            cualquier cambio crea tu propio perfil.
          </p>
        </div>

        {/* registro de escaneo */}
        {scanning && (
          <div className="rounded-[10px] border border-amber/25 bg-deep/60 p-3 font-mono text-[0.62rem] text-amber/90 space-y-0.5 min-h-[5.2rem] fadeup">
            {scanLog.map((l, i) => (
              <div key={i}><span className="text-faint">▸</span> {l}</div>
            ))}
            <div className="inline-block w-2 h-3 bg-amber/70 align-middle cursor-blink" />
          </div>
        )}

        {/* editor completo */}
        <div className={`space-y-3 transition-opacity duration-300 ${scanning ? "opacity-30 pointer-events-none" : ""}`}>
          <Field label="Nombre de la máquina">
            <input
              className="inp"
              value={hw.name}
              maxLength={32}
              placeholder="p. ej. El portátil de la abuela"
              onChange={(e) => edit({ name: e.target.value || "Sin nombre" })}
            />
          </Field>

          <GroupTitle icon="cpu">CPU</GroupTitle>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Modelo" className="col-span-2">
              <input
                className="inp"
                value={hw.cpuName}
                maxLength={36}
                placeholder="p. ej. Ryzen 5 5500U"
                onChange={(e) => edit({ cpuName: e.target.value })}
              />
            </Field>
            <Field label="Arquitectura (ISA)">
              <select
                className="sel w-full"
                value={hw.isa ?? "x86_64"}
                onChange={(e) => edit({ isa: e.target.value as Hardware["isa"] })}
              >
                <option value="x86_64">x86-64 · AVX2</option>
                <option value="arm64">ARM64 · NEON</option>
              </select>
            </Field>
            <Field label={`Reloj turbo · ${hw.ghz.toFixed(1)} GHz`}>
              <input
                type="range"
                min={1}
                max={5.2}
                step={0.1}
                value={hw.ghz}
                onChange={(e) => edit({ ghz: Math.round(Number(e.target.value) * 10) / 10 })}
              />
            </Field>
            <Field label={`Hilos lógicos · ${hw.threads}`} className="col-span-2">
              <input
                type="range"
                min={1}
                max={64}
                step={1}
                value={hw.threads}
                onChange={(e) => edit({ threads: Number(e.target.value) })}
              />
            </Field>
          </div>

          <GroupTitle icon="ram">Memoria</GroupTitle>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="RAM instalada (GB)">
              <input
                type="number"
                className="inp"
                min={1}
                max={512}
                value={hw.ram}
                onChange={(e) => edit({ ram: Math.max(1, Math.min(512, Number(e.target.value) || 1)) })}
              />
            </Field>
            <Field label="Canales / tipo">
              <select
                className="sel w-full"
                value={hw.memClass}
                onChange={(e) => edit({ memClass: e.target.value as MemClass })}
              >
                {MEM_OPTIONS.map((o) => (
                  <option key={o.v} value={o.v}>{o.label}</option>
                ))}
              </select>
            </Field>
          </div>

          <GroupTitle icon="gpu">GPU</GroupTitle>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Modelo dedicado">
              <input
                className="inp"
                value={hw.gpuName}
                maxLength={32}
                placeholder="vacío = iGPU / ninguna"
                onChange={(e) => edit({ gpuName: e.target.value })}
              />
            </Field>
            <Field label="VRAM (GB) · 0 = sin GPU">
              <input
                type="number"
                className="inp"
                min={0}
                max={48}
                value={hw.vram}
                onChange={(e) => edit({ vram: Math.max(0, Math.min(48, Number(e.target.value) || 0)) })}
              />
            </Field>
          </div>

          <GroupTitle icon="disk">Almacenamiento</GroupTitle>
          <Field label="Clase de disco">
            <select
              className="sel w-full"
              value={hw.storage}
              onChange={(e) => edit({ storage: e.target.value as StorageKind })}
            >
              {DISK_OPTIONS.map((o) => (
                <option key={o.v} value={o.v}>{o.label}</option>
              ))}
            </select>
          </Field>
          <p className="text-[0.6rem] text-faint leading-snug -mt-1">
            El disco decide cuánto duele el streaming de pesos: NVMe conserva ~50% de la velocidad,
            un HDD mecánico solo ~7%.
          </p>
        </div>

        {/* presupuesto del motor */}
        <div className="rounded-[10px] border border-line bg-deep/40 p-3">
          <div className="flex items-center justify-between mb-1.5">
            <span className="font-display text-[0.64rem] font-semibold tracking-[0.18em] uppercase text-faint">
              Presupuesto de RAM del motor
            </span>
            <span className={`font-mono text-[0.72rem] tabular-nums ${fits ? "text-teal" : "text-coral"}`}>
              {fmtGB(ramUsed)} / {fmtGB(budget)}
            </span>
          </div>
          <Meter value={pct} max={100} marker={80} tone={fits ? "teal" : "coral"} />
          <p className="text-[0.62rem] text-faint mt-1.5 leading-snug">
            El 80% de la RAM queda reservada para el modelo. El notch marca la línea de presupuesto — no la cruces.
          </p>
          {streamedGB > 0.01 && (
            <p className="text-[0.62rem] text-amber2/90 mt-1 font-mono fadeup">
              + {fmtGB(streamedGB)} paginados del disco bajo demanda — nunca residentes
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
