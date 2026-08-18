import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PRESETS,
  SCAN_LINES,
  autoSettings,
  autoTune,
  fmtGB,
  loadLS,
  loadLSArr,
  modelById,
  project,
  saveLS,
  type Hardware,
  type Settings,
} from "./lib/engine";
import HardwarePanel from "./components/HardwarePanel";
import ModelLibrary from "./components/ModelLibrary";
import TuningPanel, { type Preset } from "./components/TuningPanel";
import RuntimePanel, { type LogEntry } from "./components/RuntimePanel";
import { Ic, Led, Reveal, Toasts, useReveal, type Toast } from "./components/ui";

interface Session {
  id: string;
  ts: number;
  model: string;
  quant: string;
  tps: number;
  ramGB: number;
  kind: "launch" | "bench";
}

interface Config {
  hw: Hardware;
  modelId: string;
  quant: string;
  settings: Settings;
}

const now = () => new Date().toLocaleTimeString([], { hour12: false });

const DEFAULT_CONFIG: Config = {
  hw: PRESETS[1],
  modelId: "llama3b",
  quant: "auto",
  settings: autoTune(PRESETS[1], modelById("llama3b")),
};

export default function App() {
  const [config, setConfig] = useState<Config>(() => {
    const c = loadLS<Config>("featherrun.config", DEFAULT_CONFIG);
    return { ...c, settings: { ...DEFAULT_CONFIG.settings, ...c.settings } };
  });
  const { hw, modelId, quant, settings } = config;

  const [scanning, setScanning] = useState(false);
  const [scanLog, setScanLog] = useState<string[]>([]);
  const [runtime, setRuntime] = useState<{ status: "stopped" | "loading" | "running"; progress: number; phase: string; loadLog: string[] }>({
    status: "stopped",
    progress: 0,
    phase: "",
    loadLog: [],
  });
  const [log, setLog] = useState<LogEntry[]>([
    { t: now(), msg: "featherrun v0.9.2 — adaptive engine warm, zero network sockets", tone: "ok" },
    { t: now(), msg: `hardware profile "${hw.name}" active · budget ${fmtGB(hw.ram * 0.8)}`, tone: "info" },
  ]);
  const [sessions, setSessions] = useState<Session[]>(() => loadLSArr<Session>("featherrun.sessions"));
  const [presets, setPresets] = useState<Preset[]>(() => loadLSArr<Preset>("featherrun.presets"));
  const [toasts, setToasts] = useState<Toast[]>([]);

  const model = useMemo(() => modelById(modelId), [modelId]);
  const proj = useMemo(() => project(hw, model, quant, settings), [hw, model, quant, settings]);

  const bootRef = useRef(false);
  const launchRef = useRef<number | undefined>(undefined);
  const scanRef = useRef<number | undefined>(undefined);

  /* ---------------- persistence ---------------- */
  useEffect(() => saveLS("featherrun.config", config), [config]);
  useEffect(() => saveLS("featherrun.sessions", sessions), [sessions]);
  useEffect(() => saveLS("featherrun.presets", presets), [presets]);

  /* ---------------- helpers ---------------- */
  const pushLog = useCallback((msg: string, tone: LogEntry["tone"] = "info") => {
    setLog((l) => [...l.slice(-60), { t: now(), msg, tone }]);
  }, []);

  const toast = useCallback((msg: string, tone: Toast["tone"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, msg, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  /* ---------------- adaptive re-tune on machine change ---------------- */
  useEffect(() => {
    if (!bootRef.current) {
      bootRef.current = true;
      return;
    }
    const next = autoTune(hw, model);
    setConfig((c) => ({ ...c, settings: next }));
    pushLog(
      `adaptive engine re-tuned for ${hw.name} — ctx ${next.ctx >= 1024 ? `${next.ctx / 1024}k` : next.ctx}, ${next.threads} threads${
        next.stream > 0 ? `, weight streaming ${next.stream}% (Goldilocks spot)` : ""
      }`,
      "ok"
    );
  }, [hw, model, pushLog]);

  /* ---------------- hardware actions ---------------- */
  const patchHw = (patch: Partial<Hardware>) =>
    setConfig((c) => ({ ...c, hw: { ...c.hw, ...patch } }));

  const applyPresetHw = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setConfig((c) => ({ ...c, hw: { ...p } }));
    pushLog(`profile switched → ${p.name}`, "info");
  };

  const rescan = () => {
    if (scanning) return;
    setScanning(true);
    setScanLog([]);
    pushLog("hardware rescan requested", "info");
    let i = 0;
    scanRef.current = window.setInterval(() => {
      i += 1;
      setScanLog((s) => [...s, SCAN_LINES[i - 1]]);
      if (i >= SCAN_LINES.length) {
        window.clearInterval(scanRef.current);
        const pool = PRESETS.filter((p) => p.id !== hw.id);
        const pick = pool[Math.floor(Math.random() * pool.length)];
        window.setTimeout(() => {
          setScanning(false);
          setConfig((c) => ({ ...c, hw: { ...pick } }));
          pushLog(`scan complete → detected ${pick.name} (${pick.threads}T, ${pick.ram} GB RAM${pick.vram ? `, ${pick.vram} GB VRAM` : ", no dGPU"})`, "ok");
          toast(`Detected: ${pick.name}`);
        }, 450);
      }
    }, 230);
  };

  /* ---------------- model & tuning actions ---------------- */
  const selectModel = (id: string) => {
    const m = modelById(id);
    const next = autoTune(hw, m);
    setConfig((c) => ({ ...c, modelId: id, settings: autoTune(c.hw, m) }));
    pushLog(
      `model selected → ${m.name} (${m.params.toFixed(1)}B)${next.stream > 0 ? ` · streaming ${next.stream}% to fit` : ""}`,
      "info"
    );
  };

  const launch = () => {
    if (runtime.status === "loading" || !proj.fits) return;
    const q = proj.activeQuant.label;
    const phases = [
      {
        at: 6,
        phase: "Mapping weights…",
        line:
          proj.streamedGB > 0.01
            ? `open() ${model.name.toLowerCase().replace(/\s+/g, "-")}-${q}.gguf → ${fmtGB(proj.residentGB)} resident, ${fmtGB(proj.streamedGB)} demand-paged from disk`
            : `open() ${model.name.toLowerCase().replace(/\s+/g, "-")}-${q}.gguf → ${fmtGB(proj.modelGB)} sparse-mapped`,
      },
      { at: 30, phase: "Dequantizing blocks…", line: `${q} block kernels warmed on ${settings.threads} threads` },
      { at: 58, phase: "Allocating KV cache…", line: `${settings.ctx} ctx → ${fmtGB(proj.kvGB)}${settings.kvQuant ? " (Q8_0 KV)" : ""}` },
      { at: 82, phase: "Warming samplers…", line: proj.offloadedGB > 0.01 ? `${fmtGB(proj.offloadedGB)} of layers transferred to ${hw.gpuName}` : "CPU-only path confirmed, mmap streaming armed" },
    ];
    setRuntime({ status: "loading", progress: 0, phase: "Contacting runtime…", loadLog: [] });
    pushLog(`ignite ${model.name} @ ${q} — budget ${fmtGB(proj.ramUsed)}/${fmtGB(proj.budget)}`, "info");
    let p = 0;
    launchRef.current = window.setInterval(() => {
      p = Math.min(100, p + 3.2 + Math.random() * 3.4);
      const hit = phases.filter((ph) => ph.at <= p);
      setRuntime((r) => ({
        ...r,
        progress: p,
        phase: hit.length ? hit[hit.length - 1].phase : r.phase,
        loadLog: hit.map((ph) => ph.line),
      }));
      if (p >= 100) {
        window.clearInterval(launchRef.current);
        window.setTimeout(() => {
          setRuntime({ status: "running", progress: 100, phase: "resident", loadLog: [] });
          pushLog(`${model.name} resident · projected ${proj.tps.toFixed(1)} tok/s · first token ~${proj.ttft} ms`, "ok");
          setSessions((s) => [
            ...s.slice(-19),
            { id: `${Date.now()}`, ts: Date.now(), model: model.name, quant: q, tps: proj.tps, ramGB: proj.ramUsed, kind: "launch" },
          ]);
          toast(`${model.name} is live — ${proj.tps.toFixed(1)} tok/s projected`);
        }, 350);
      }
    }, 95);
  };

  const unload = () => {
    if (runtime.status === "stopped") return;
    window.clearInterval(launchRef.current);
    setRuntime({ status: "stopped", progress: 0, phase: "", loadLog: [] });
    pushLog(`${model.name} unloaded — memory returned to the OS`, "warn");
  };

  const benchmarkDone = (tps: number) => {
    setSessions((s) => [
      ...s.slice(-19),
      { id: `${Date.now()}`, ts: Date.now(), model: model.name, quant: proj.activeQuant.label, tps, ramGB: proj.ramUsed, kind: "bench" },
    ]);
    pushLog(`quick bench finished → measured ${tps.toFixed(1)} tok/s`, "ok");
    toast(`Benchmark: ${tps.toFixed(1)} tok/s measured`);
  };

  /* ---------------- presets ---------------- */
  const savePreset = (name: string) => {
    setPresets((p) => [
      ...p.slice(-7),
      { id: `${Date.now()}`, name, modelId, quant, settings: { ...settings } },
    ]);
    toast(`Preset "${name}" saved`);
    pushLog(`tuning preset saved → ${name}`, "info");
  };

  const applyPreset = (p: Preset) => {
    const m = modelById(p.modelId);
    setConfig((c) => ({
      ...c,
      modelId: p.modelId,
      quant: p.quant,
      settings: { ...autoSettings(c.hw, m), ...p.settings },
    }));
    toast(`Preset "${p.name}" applied — ${m.name}`);
    pushLog(`preset loaded → ${p.name}`, "info");
  };

  const deletePreset = (id: string) => {
    setPresets((p) => p.filter((x) => x.id !== id));
    toast("Preset deleted", "warn");
  };

  const shrink = () => {
    if (!proj.recommended) return;
    setConfig((c) => ({ ...c, quant: "auto" }));
    toast("Shrunk to fit — engine chose the fattest quant inside budget");
    pushLog("auto-shrink engaged → quantization returned to AUTO", "warn");
  };

  /* ---------------- session strip ---------------- */
  const sessionStrip = <SessionStrip sessions={sessions} />;

  useEffect(() => () => {
    window.clearInterval(launchRef.current);
    window.clearInterval(scanRef.current);
  }, []);

  return (
    <div className="min-h-screen font-body text-fog">
      {/* ================= top bar ================= */}
      <header className="sticky top-0 z-40 border-b border-line bg-ink/85 backdrop-blur-md">
        <div className="max-w-[1400px] mx-auto px-4 lg:px-6 h-14 flex items-center gap-3">
          <span className="w-8 h-8 rounded-[9px] bg-gradient-to-br from-amber2 to-amber flex items-center justify-center text-ink shadow-[0_4px_16px_rgba(255,178,36,0.35)]">
            <Ic name="feather" size={18} strokeWidth={2} />
          </span>
          <div className="leading-none">
            <div className="font-display font-bold text-[1.02rem] tracking-[0.08em]">
              FEATHER<span className="text-amber">RUN</span>
            </div>
            <div className="font-mono text-[0.56rem] tracking-[0.22em] uppercase text-faint mt-0.5">
              on-device inference tuner
            </div>
          </div>

          <div className="ml-auto flex items-center gap-2.5">
            <span className="chip hidden sm:flex items-center gap-1.5">
              <Led tone={runtime.status === "running" ? "teal" : runtime.status === "loading" ? "amber" : "dim"} pulse={runtime.status !== "stopped"} />
              {runtime.status === "running" ? "engine resident" : runtime.status === "loading" ? "loading" : "engine idle"}
            </span>
            <span className="chip hidden md:block text-teal border-teal/35">100% local · 0 bytes leave</span>
            <span className="chip hidden lg:block">v0.9.2 · GGUF</span>
          </div>
        </div>
      </header>

      {/* ================= intro strip ================= */}
      <div className="max-w-[1400px] mx-auto px-4 lg:px-6 pt-6 pb-2">
        <Reveal>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-display font-bold text-[1.65rem] md:text-[2.1rem] leading-tight">
                Serious models. <span className="text-amber">Modest metal.</span>
              </h1>
              <p className="text-[0.82rem] text-dim max-w-[640px] leading-relaxed mt-1.5">
                FeatherRun fingerprints your machine, then bends the model to it — fattest quant that fits,
                KV cache on a diet, threads pinned to real cores, and a Goldilocks dial that streams just
                the weights each token needs. More optimized means slower — the trick is finding the spot.
              </p>
            </div>
            <div className="flex gap-2">
              <StatPill label="budget" value={fmtGB(hw.ram * 0.8)} tone="amber" />
              <StatPill label="projected" value={`${proj.tps.toFixed(1)} t/s`} tone="teal" />
              <StatPill label="quality" value={`${proj.quality.toFixed(1)}%`} tone="sky" />
            </div>
          </div>
        </Reveal>
      </div>

      {/* ================= workbench ================= */}
      <main className="max-w-[1400px] mx-auto px-4 lg:px-6 py-5 space-y-5">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <Reveal className="xl:col-span-4" delay={40}>
            <HardwarePanel
              hw={hw}
              scanning={scanning}
              scanLog={scanLog}
              ramUsed={proj.ramUsed}
              budget={proj.budget}
              fits={proj.fits}
              streamedGB={proj.streamedGB}
              onField={patchHw}
              onPreset={applyPresetHw}
              onRescan={rescan}
            />
          </Reveal>
          <Reveal className="xl:col-span-8" delay={100}>
            <ModelLibrary hw={hw} selectedId={modelId} onSelect={selectModel} disabled={scanning} />
          </Reveal>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <Reveal className="xl:col-span-7" delay={60}>
            <TuningPanel
              hw={hw}
              model={model}
              quantSel={quant}
              onQuant={(q) => setConfig((c) => ({ ...c, quant: q }))}
              settings={settings}
              onSettings={(patch) => setConfig((c) => ({ ...c, settings: { ...c.settings, ...patch } }))}
              proj={proj}
              status={runtime.status}
              onLaunch={launch}
              onUnload={unload}
              presets={presets}
              onSavePreset={savePreset}
              onApplyPreset={applyPreset}
              onDeletePreset={deletePreset}
              onShrink={shrink}
            />
          </Reveal>
          <Reveal className="xl:col-span-5" delay={120}>
            <div className="h-[660px]">
              <RuntimePanel
                status={runtime.status}
                progress={runtime.progress}
                phase={runtime.phase}
                loadLog={runtime.loadLog}
                proj={proj}
                model={model}
                hw={hw}
                log={log}
                onBenchmark={benchmarkDone}
              />
            </div>
          </Reveal>
        </div>

        {sessionStrip}

        <footer className="pt-2 pb-8 flex flex-wrap items-center justify-between gap-3 border-t border-line/60">
          <p className="font-mono text-[0.62rem] text-faint">
            weights never leave your disk · no accounts, no telemetry, no cloud fallback
          </p>
          <p className="font-mono text-[0.62rem] text-faint flex items-center gap-1.5">
            <Ic name="feather" size={11} className="text-amber/70" />
            featherrun — built for the least powerful computer in the room
          </p>
        </footer>
      </main>

      <Toasts items={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}

/* ---------------- small pieces ---------------- */

function StatPill({ label, value, tone }: { label: string; value: string; tone: "amber" | "teal" | "sky" }) {
  const cls = tone === "amber" ? "text-amber2 border-amber/35" : tone === "teal" ? "text-teal border-teal/35" : "text-sky border-sky/35";
  return (
    <div className={`rounded-[10px] border bg-panel/80 px-3.5 py-2 ${cls}`}>
      <div className="font-mono text-[0.56rem] tracking-[0.2em] uppercase text-faint">{label}</div>
      <div className="font-display font-bold text-[1.05rem] tabular-nums leading-tight">{value}</div>
    </div>
  );
}

function SessionStrip({ sessions }: { sessions: Session[] }) {
  const ref = useReveal<HTMLDivElement>();
  const max = Math.max(...sessions.map((s) => s.tps), 1);
  const best = sessions.length ? Math.max(...sessions.map((s) => s.tps)) : 0;
  return (
    <div ref={ref} className="reveal panel">
      <div className="panel-head">
        <span className="sec-index">05</span>
        <h2 className="sec-title">Session Log</h2>
        <span className="ml-auto chip">{sessions.length} runs · best {best ? best.toFixed(1) : "—"} t/s</span>
      </div>
      <div className="p-4">
        {sessions.length === 0 ? (
          <p className="text-[0.72rem] text-faint text-center py-4">
            No sessions yet. Ignite a model or run a bench — every run is logged here and survives reloads.
          </p>
        ) : (
          <div className="flex items-end gap-1.5 h-24 overflow-x-auto pb-1">
            {sessions.map((s) => (
              <div
                key={s.id}
                title={`${s.model} @ ${s.quant} — ${s.tps.toFixed(1)} tok/s · ${s.ramGB.toFixed(2)} GB · ${new Date(s.ts).toLocaleTimeString()}`}
                className="group flex flex-col items-center gap-1 flex-none w-9 cursor-default"
              >
                <div className="w-full flex items-end h-16 rounded-t-[4px] overflow-hidden bg-[#1a2532]">
                  <div
                    className={`w-full rounded-t-[4px] transition-all duration-500 group-hover:brightness-125 ${
                      s.kind === "launch"
                        ? "bg-gradient-to-t from-[#8a5c00] to-amber"
                        : "bg-gradient-to-t from-[#0c5c43] to-teal"
                    }`}
                    style={{ height: `${Math.max((s.tps / max) * 100, 8)}%` }}
                  />
                </div>
                <span className="font-mono text-[0.54rem] text-faint tabular-nums">{s.tps.toFixed(0)}</span>
              </div>
            ))}
          </div>
        )}
        {sessions.length > 0 && (
          <div className="flex gap-4 mt-2 text-[0.6rem] font-mono text-faint">
            <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-[3px] bg-amber inline-block" /> launch</span>
            <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-[3px] bg-teal inline-block" /> benchmark</span>
          </div>
        )}
      </div>
    </div>
  );
}
