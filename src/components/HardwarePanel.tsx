import type { Hardware } from "../lib/engine";
import { fmtGB } from "../lib/engine";
import { Ic, Led, Meter, SliderRow } from "./ui";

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

function SpecRow({
  icon,
  label,
  value,
  sub,
}: {
  icon: string;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-[10px] border border-line bg-raise/50 px-3 py-2.5 transition-colors duration-200 hover:border-line2">
      <span className="text-amber/85">
        <Ic name={icon} size={19} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-display text-[0.62rem] font-semibold tracking-[0.18em] uppercase text-faint">
            {label}
          </span>
          <span className="font-mono text-[0.72rem] text-fog truncate">{value}</span>
        </div>
        <div className="text-[0.64rem] text-dim truncate">{sub}</div>
      </div>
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
  return (
    <section className="panel">
      <div className="panel-head">
        <span className="sec-index">01</span>
        <h2 className="sec-title">Machine</h2>
        <span className="ml-auto flex items-center gap-2">
          {scanning ? (
            <span className="flex items-center gap-1.5 text-[0.66rem] font-mono text-amber">
              <Led tone="amber" pulse /> probing…
            </span>
          ) : (
            <button className="btn btn-ghost py-1 px-2.5 text-[0.66rem]" onClick={onRescan}>
              <Ic name="refresh" size={12} /> Rescan
            </button>
          )}
        </span>
      </div>

      <div className="p-4 space-y-4">
        {/* preset picker */}
        <div>
          <div className="flex items-baseline justify-between mb-1.5">
            <span className="font-display text-[0.72rem] font-semibold tracking-wider uppercase text-dim">
              Profile
            </span>
            <span className="font-mono text-[0.66rem] text-faint">{hw.name}</span>
          </div>
          <select
            className="sel w-full"
            value={hw.id}
            disabled={scanning}
            onChange={(e) => onPreset(e.target.value)}
          >
            <option value="netbook">Netbook · 4 threads / 6 GB</option>
            <option value="office">Office laptop · 8 threads / 16 GB</option>
            <option value="creator">Creator mini-PC · 16 threads / 32 GB</option>
            <option value="gaming">Gaming rig · RTX 3060 12 GB</option>
            <option value="workstation">Workstation · RTX 4080 16 GB</option>
            {hw.id === "custom" && <option value="custom">Custom profile</option>}
          </select>
        </div>

        {/* scan overlay */}
        {scanning && (
          <div className="rounded-[10px] border border-amber/30 bg-deep/80 px-3 py-2.5 font-mono text-[0.64rem] leading-relaxed text-teal/90 min-h-[7.2rem] overflow-hidden fadeup">
            {scanLog.map((l, i) => (
              <div key={i} className="fadeup truncate">
                <span className="text-faint">▸</span> {l}
              </div>
            ))}
            <span className="cursor-blink" />
          </div>
        )}

        {/* specs */}
        <div className={`space-y-2 transition-opacity duration-300 ${scanning ? "opacity-30 pointer-events-none" : ""}`}>
          <SpecRow
            icon="cpu"
            label="CPU"
            value={`${hw.threads}T · ${hw.ghz.toFixed(1)} GHz`}
            sub={hw.cpuName}
          />
          <SpecRow
            icon="ram"
            label="Memory"
            value={`${hw.ram} GB`}
            sub={hw.memClass === "ddr5" ? "DDR5 dual-channel" : hw.memClass === "dual" ? "DDR4 dual-channel" : "DDR4 single-channel"}
          />
          <SpecRow
            icon="gpu"
            label="GPU"
            value={hw.vram > 0 ? `${hw.vram} GB VRAM` : "none"}
            sub={hw.gpuName}
          />
          <SpecRow
            icon="disk"
            label="Storage"
            value={hw.storage.toUpperCase()}
            sub={
              hw.storage === "nvme"
                ? "NVMe · weights stream fast"
                : hw.storage === "ssd"
                  ? "SATA SSD · plenty"
                  : hw.storage === "emmc"
                    ? "eMMC · mmap strongly advised"
                    : "HDD · cold loads will hurt"
            }
          />
        </div>

        {/* fine-tune */}
        <div className={`space-y-3 rounded-[10px] border border-line bg-deep/40 p-3 transition-opacity duration-300 ${scanning ? "opacity-30 pointer-events-none" : ""}`}>
          <div className="font-display text-[0.64rem] font-semibold tracking-[0.18em] uppercase text-faint">
            Fine-tune silicon
          </div>
          <SliderRow
            label="Threads"
            display={`${hw.threads}`}
            value={hw.threads}
            min={2}
            max={32}
            onChange={(v) => onField({ threads: v, id: "custom", name: "Custom profile" })}
          />
          <SliderRow
            label="Boost clock"
            display={`${hw.ghz.toFixed(1)} GHz`}
            value={hw.ghz}
            min={1}
            max={6}
            step={0.1}
            onChange={(v) => onField({ ghz: Math.round(v * 10) / 10, id: "custom", name: "Custom profile" })}
          />
          <div className="grid grid-cols-3 gap-2">
            <div>
              <div className="font-display text-[0.62rem] font-semibold tracking-wider uppercase text-dim mb-1">RAM</div>
              <select
                className="sel w-full"
                value={hw.ram}
                onChange={(e) => onField({ ram: Number(e.target.value), id: "custom", name: "Custom profile" })}
              >
                {[4, 6, 8, 12, 16, 24, 32, 48, 64].map((r) => (
                  <option key={r} value={r}>{r} GB</option>
                ))}
              </select>
            </div>
            <div>
              <div className="font-display text-[0.62rem] font-semibold tracking-wider uppercase text-dim mb-1">VRAM</div>
              <select
                className="sel w-full"
                value={hw.vram}
                onChange={(e) => onField({ vram: Number(e.target.value), id: "custom", name: "Custom profile" })}
              >
                {[0, 4, 6, 8, 12, 16, 24].map((r) => (
                  <option key={r} value={r}>{r === 0 ? "none" : `${r} GB`}</option>
                ))}
              </select>
            </div>
            <div>
              <div className="font-display text-[0.62rem] font-semibold tracking-wider uppercase text-dim mb-1">Disk</div>
              <select
                className="sel w-full"
                value={hw.storage}
                onChange={(e) =>
                  onField({ storage: e.target.value as Hardware["storage"], id: "custom", name: "Custom profile" })
                }
              >
                <option value="emmc">eMMC</option>
                <option value="hdd">HDD</option>
                <option value="ssd">SSD</option>
                <option value="nvme">NVMe</option>
              </select>
            </div>
          </div>
        </div>

        {/* engine budget */}
        <div className="rounded-[10px] border border-line bg-raise/50 p-3">
          <div className="flex items-baseline justify-between mb-1.5">
            <span className="font-display text-[0.64rem] font-semibold tracking-[0.18em] uppercase text-faint">
              Engine RAM budget
            </span>
            <span className={`font-mono text-[0.7rem] ${fits ? "text-teal" : "text-coral"}`}>
              {fmtGB(ramUsed)} / {fmtGB(budget)}
            </span>
          </div>
          <Meter
            value={ramUsed}
            max={hw.ram}
            tone={fits ? "teal" : "coral"}
            marker={budget / hw.ram}
          />
          <p className="text-[0.62rem] text-faint mt-1.5 leading-snug">
            80% of RAM is reserved for the model. The notch marks the budget line — stay left of it.
          </p>
          {streamedGB > 0.01 && (
            <p className="text-[0.62rem] text-amber2/90 mt-1 font-mono fadeup">
              + {fmtGB(streamedGB)} paged from disk on demand — never resident
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
