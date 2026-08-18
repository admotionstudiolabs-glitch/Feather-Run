import { useEffect, useMemo, useRef, useState } from "react";
import type { Hardware, ModelSpec, Projection } from "../lib/engine";
import { clamp, fmtGB } from "../lib/engine";
import { Ic, Led, Spark, useAnimatedNumber } from "./ui";

export interface LogEntry {
  t: string;
  msg: string;
  tone: "info" | "ok" | "warn";
}

interface Msg {
  id: number;
  role: "user" | "ai";
  text: string;
  meta?: string;
}

interface Props {
  status: "stopped" | "loading" | "running";
  progress: number;
  phase: string;
  loadLog: string[];
  proj: Projection;
  model: ModelSpec;
  hw: Hardware;
  log: LogEntry[];
  onBenchmark: (tps: number) => void;
}

/* ---------------- canned brain ---------------- */

function makeReply(prompt: string, model: ModelSpec, tps: number, quant: string, ramUsed: number): string {
  const p = prompt.toLowerCase();
  if (/(code|python|function|script|sql|regex)/.test(p)) {
    return `Here is a compact answer you can paste straight into your editor:\n\`\`\`def moving_average(xs, window=3):\n    out = []\n    for i in range(len(xs)):\n        chunk = xs[max(0, i - window + 1): i + 1]\n        out.append(sum(chunk) / len(chunk))\n    return out\n\`\`\`No network round-trip happened just now — every token was minted on your own silicon, ${model.name} @ ${quant}.`;
  }
  if (/(quantiz|gguf|q4|q2|precision)/.test(p)) {
    return `Quantization trades a little arithmetic precision for a lot of memory. A 3B model in F16 wants ~6 GB; as Q4_K_M it wants ~1.9 GB, because each weight is stored in 4 bits with per-block scaling factors that preserve the outliers. Perplexity usually degrades less than 2% down to Q4 — which is why the engine pins you to the largest quant that fits your RAM budget instead of the smallest.`;
  }
  if (/(slow|fast|speed|token|perform|lag)/.test(p)) {
    return `Three levers move token speed the most on modest hardware: (1) a smaller quant — Q4_K_M is the sweet spot, (2) context length — KV cache grows linearly with it, and (3) thread count matched to physical cores, not logical ones. On this profile the engine projects ${tps.toFixed(1)} tok/s for ${model.name}, which reads comfortably aloud at roughly 4× human speaking pace.`;
  }
  if (/(write|email|poem|haiku|story)/.test(p)) {
    return `A haiku for small machines:\n\nsix gigabytes — \nthe model folds itself small,\nstill it dreams in full.\n\nDrafted locally, zero packets left your network card.`;
  }
  if (/(hello|hi |hey|morning)/.test(p) || p.trim() === "hi") {
    return `Hello! I am ${model.name} running fully on this machine — ${quant} weights, ${tps.toFixed(1)} projected tokens per second, and a memory footprint your system tray will barely notice. Ask me something; nothing you type ever leaves this box.`;
  }
  if (/(math|calcul|sum|equation|\d+\s*[\+\-\*\/]\s*\d+)/.test(p)) {
    const m = p.match(/(-?\d+(?:\.\d+)?)\s*([\+\-\*\/])\s*(-?\d+(?:\.\d+)?)/);
    if (m) {
      const a = parseFloat(m[1]);
      const b = parseFloat(m[3]);
      const r = m[2] === "+" ? a + b : m[2] === "-" ? a - b : m[2] === "*" ? a * b : a / b;
      return `Working that out: ${a} ${m[2]} ${b} = ${Number(r.toFixed(6))}. I did it the honest way, token by token, on your CPU — no cloud, no queue, no telemetry.`;
    }
    return `I can handle arithmetic: give me something like "128 * 46" and I will show the result plus how many of my own tokens it cost.`;
  }
  if (/(ram|memory|fit|vram|gpu)/.test(p)) {
    return `Rule of thumb: weights ≈ params × bytes-per-weight, plus KV cache that scales with context. The engine reserves 80% of your RAM as the budget, then picks the fattest quant that still leaves headroom — right now ${model.name} occupies ${fmtGB(ramUsed)} of it. If you ever go over the notch on the memory map, the OS starts paging and speed falls off a cliff, so the console refuses to ignite.`;
  }
  return `Good question. Running locally means I can think out loud without anyone watching: the short version is that "${prompt.trim().slice(0, 60)}${prompt.length > 60 ? "…" : ""}" deserves a careful answer, and I have nothing but time and your spare CPU cycles. Ask a follow-up and I will go deeper — code, math, writing and explanations are all fair game.`;
}

const tokenize = (s: string) => s.match(/\S+\s*/g) ?? [s];

/* ---------------- component ---------------- */

export default function RuntimePanel({ status, progress, phase, loadLog, proj, model, hw, log, onBenchmark }: Props) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [benchBusy, setBenchBusy] = useState(false);
  const [lastBench, setLastBench] = useState<number | null>(null);
  const [samples, setSamples] = useState<number[]>([]);
  const [memSamples, setMemSamples] = useState<number[]>([]);
  const [thermal, setThermal] = useState(41);
  const [diskMBs, setDiskMBs] = useState(0);

  const streamRef = useRef<{ iv?: number; to?: number }>({});
  const listRef = useRef<HTMLDivElement | null>(null);
  const idRef = useRef(1);
  const projRef = useRef(proj);
  projRef.current = proj;

  const liveTps = useAnimatedNumber(samples.length ? samples[samples.length - 1] : 0, 400);

  /* metrics ticker */
  useEffect(() => {
    if (status !== "running") {
      setSamples([]);
      setMemSamples([]);
      setThermal(41);
      setDiskMBs(0);
      return;
    }
    const iv = window.setInterval(() => {
      const p = projRef.current;
      setSamples((s) => [...s.slice(-44), p.tps * (0.88 + Math.random() * 0.22)]);
      setMemSamples((s) => [...s.slice(-44), p.ramUsed * (0.975 + Math.random() * 0.05)]);
      setThermal((t) => Math.min(67, t + (Math.random() * 1.6 - 0.5)));
      // warm page cache absorbs most re-reads → steady-state disk traffic is a fraction of the raw rate
      const steady = p.diskReadsGBph > 0 ? (p.diskReadsGBph / 3.6) * 0.22 : 0;
      setDiskMBs(clamp(steady * (0.55 + Math.random() * 0.9), 0, 999));
    }, 620);
    return () => window.clearInterval(iv);
  }, [status]);

  /* autoscroll chat */
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, streaming]);

  /* kill stream on unload */
  useEffect(() => {
    if (status !== "running") {
      if (streamRef.current.iv) window.clearInterval(streamRef.current.iv);
      if (streamRef.current.to) window.clearTimeout(streamRef.current.to);
      setStreaming(false);
    }
  }, [status]);

  useEffect(
    () => () => {
      if (streamRef.current.iv) window.clearInterval(streamRef.current.iv);
      if (streamRef.current.to) window.clearTimeout(streamRef.current.to);
    },
    []
  );

  const stopStream = () => {
    if (streamRef.current.iv) window.clearInterval(streamRef.current.iv);
    setStreaming(false);
  };

  const send = () => {
    const text = input.trim();
    if (!text || status !== "running" || streaming) return;
    setInput("");
    setMessages((m) => [...m, { id: idRef.current++, role: "user", text }]);
    setStreaming(true);

    const reply = tokenize(makeReply(text, model, projRef.current.tps, projRef.current.activeQuant.label, projRef.current.ramUsed));
    const aiId = idRef.current++;
    setMessages((m) => [...m, { id: aiId, role: "ai", text: "" }]);

    const prefill = projRef.current.ttft + Math.random() * 250;
    const rate = Math.min(Math.max(projRef.current.tps, 3), 55);
    let idx = 0;
    const t0 = performance.now();

    streamRef.current.to = window.setTimeout(() => {
      streamRef.current.iv = window.setInterval(() => {
        idx += 1;
        const done = idx >= reply.length;
        setMessages((m) =>
          m.map((msg) => (msg.id === aiId ? { ...msg, text: reply.slice(0, idx).join("") } : msg))
        );
        if (done) {
          window.clearInterval(streamRef.current.iv);
          const secs = (performance.now() - t0) / 1000;
          const avg = (reply.length / secs).toFixed(1);
          setMessages((m) =>
            m.map((msg) =>
              msg.id === aiId ? { ...msg, meta: `${reply.length} tok · ${secs.toFixed(1)}s · ${avg} tok/s` } : msg
            )
          );
          setStreaming(false);
        }
      }, 1000 / rate);
    }, prefill);
  };

  const runBenchmark = () => {
    if (status !== "running" || benchBusy || streaming) return;
    setBenchBusy(true);
    window.setTimeout(() => {
      const measured = projRef.current.tps * (0.9 + Math.random() * 0.14);
      setLastBench(measured);
      setBenchBusy(false);
      onBenchmark(measured);
    }, 1800);
  };

  const renderAiText = useMemo(() => {
    return (text: string) => {
      const parts = text.split("```");
      return parts.map((part, i) =>
        i % 2 === 1 ? (
          <pre key={i} className="my-2 rounded-[8px] border border-line bg-deep/90 px-3 py-2 font-mono text-[0.66rem] leading-relaxed text-teal/90 overflow-x-auto whitespace-pre">
            {part.replace(/^\n/, "")}
          </pre>
        ) : (
          <span key={i} className="whitespace-pre-wrap">{part}</span>
        )
      );
    };
  }, []);

  const logTail = log.slice(-9);

  return (
    <section className="panel h-full flex flex-col overflow-hidden">
      <div className="panel-head">
        <span className="sec-index">04</span>
        <h2 className="sec-title">Runtime</h2>
        <span className="ml-auto flex items-center gap-2 font-mono text-[0.66rem] text-dim">
          <Led tone={status === "running" ? "teal" : status === "loading" ? "amber" : "dim"} pulse={status !== "stopped"} />
          {status === "running" ? `${model.name} resident` : status === "loading" ? "loading" : "idle"}
        </span>
      </div>

      <div className="flex-1 grid grid-rows-[auto_1fr_auto] min-h-0">
        {/* ---------- metrics strip ---------- */}
        <div className="relative grid grid-cols-2 md:grid-cols-5 gap-px bg-line/60 border-b border-line">
          <div className="scanline" />
          <div className="bg-panel px-3.5 py-2.5">
            <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">throughput</div>
            <div className={`font-display font-bold text-[1.25rem] tabular-nums ${status === "running" ? "text-teal" : "text-dim"}`}>
              {status === "running" ? liveTps.toFixed(1) : proj.tps.toFixed(1)}
              <span className="text-[0.62rem] text-faint font-mono ml-1">t/s</span>
            </div>
          </div>
          <div className="bg-panel px-3.5 py-2.5">
            <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">resident mem</div>
            <div className={`font-display font-bold text-[1.25rem] tabular-nums ${status === "running" ? "text-amber2" : "text-dim"}`}>
              {status === "running" && memSamples.length ? memSamples[memSamples.length - 1].toFixed(2) : proj.ramUsed.toFixed(2)}
              <span className="text-[0.62rem] text-faint font-mono ml-1">GB</span>
            </div>
          </div>
          <div className="bg-panel px-3.5 py-2.5">
            <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">core temp</div>
            <div className={`font-display font-bold text-[1.25rem] tabular-nums ${thermal > 60 ? "text-coral" : status === "running" ? "text-sky" : "text-dim"}`}>
              {thermal.toFixed(0)}
              <span className="text-[0.62rem] text-faint font-mono ml-1">°C</span>
            </div>
          </div>
          <div
            className="bg-panel px-3.5 py-2.5"
            title="Reads only — the warm page cache absorbs re-reads, so NAND writes stay near zero"
          >
            <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">disk read</div>
            <div className={`font-display font-bold text-[1.25rem] tabular-nums ${diskMBs > 60 ? "text-amber2" : status === "running" ? "text-fog" : "text-dim"}`}>
              {diskMBs >= 10 ? diskMBs.toFixed(0) : diskMBs.toFixed(1)}
              <span className="text-[0.62rem] text-faint font-mono ml-1">MB/s</span>
            </div>
          </div>
          <div className="bg-panel px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">last bench</div>
              <div className={`font-display font-bold text-[1.25rem] tabular-nums ${lastBench ? "text-fog" : "text-dim"}`}>
                {lastBench ? lastBench.toFixed(1) : "—"}
                <span className="text-[0.62rem] text-faint font-mono ml-1">t/s</span>
              </div>
            </div>
            <button
              type="button"
              onClick={runBenchmark}
              disabled={status !== "running" || benchBusy}
              className="btn btn-ghost py-1.5 px-2.5 text-[0.62rem]"
            >
              <Ic name="flag" size={12} /> {benchBusy ? "…" : "Bench"}
            </button>
          </div>
        </div>

        {/* ---------- sparklines + chat ---------- */}
        <div className="grid grid-cols-1 md:grid-cols-[190px_1fr] min-h-0">
          <div className="hidden md:flex flex-col gap-3 border-r border-line bg-deep/40 p-3">
            <div>
              <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint mb-1">tok/s · live</div>
              <Spark data={samples} color="#3ad6a5" maxHint={proj.tps * 1.1} />
            </div>
            <div>
              <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint mb-1">memory · GB</div>
              <Spark data={memSamples} color="#ffb224" maxHint={hw.ram} />
            </div>
            <div className="mt-auto text-[0.6rem] text-faint leading-relaxed">
              Samples every 0.6s while the engine is resident.
            </div>
          </div>

          {/* chat / state area */}
          <div className="flex flex-col min-h-0">
            {status === "stopped" && (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
                <span className="text-amber/70"><Ic name="feather" size={40} strokeWidth={1.3} /></span>
                <div className="font-display font-semibold text-[1.05rem] text-fog">No model resident</div>
                <p className="text-[0.74rem] text-dim max-w-[340px] leading-relaxed">
                  Pick a model, let the adaptive engine budget it, then hit{" "}
                  <span className="text-amber2 font-semibold">Ignite</span>. The runtime wakes up here — live
                  throughput, memory trace, and a chat line straight into the weights.
                </p>
              </div>
            )}

            {status === "loading" && (
              <div className="flex-1 flex flex-col justify-center p-6 gap-4">
                <div className="flex items-center gap-2.5">
                  <Led tone="amber" pulse />
                  <span className="font-display font-semibold text-[0.9rem] text-amber2">{phase}</span>
                </div>
                <div className="h-2.5 rounded-full bg-[#1a2532] border border-line overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#8a5c00] via-amber to-amber2 progress-stripes transition-all duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="font-mono text-[0.64rem] leading-relaxed text-teal/85 space-y-0.5 min-h-[6rem]">
                  {loadLog.map((l, i) => (
                    <div key={i} className="fadeup"><span className="text-faint">▸</span> {l}</div>
                  ))}
                </div>
              </div>
            )}

            {status === "running" && (
              <>
                <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[180px]">
                  {messages.length === 0 && (
                    <div className="text-center py-8">
                      <p className="font-mono text-[0.68rem] text-faint">
                        session open · {model.name} @ {proj.activeQuant.label} · ctx{" "}
                        {proj.ctx >= 1024 ? `${proj.ctx / 1024}k` : proj.ctx} · {hw.ram} GB box
                      </p>
                      <p className="text-[0.72rem] text-dim mt-2">Say something — try "explain quantization" or "write a haiku".</p>
                    </div>
                  )}
                  {messages.map((m) =>
                    m.role === "user" ? (
                      <div key={m.id} className="flex justify-end fadeup">
                        <div className="max-w-[85%] rounded-[10px] rounded-br-[3px] bg-lift border border-line2 px-3.5 py-2 text-[0.78rem] text-fog leading-relaxed">
                          {m.text}
                        </div>
                      </div>
                    ) : (
                      <div key={m.id} className="flex justify-start fadeup">
                        <div className="max-w-[92%] rounded-[10px] rounded-bl-[3px] bg-raise/70 border border-line px-3.5 py-2 text-[0.76rem] text-fog/90 leading-relaxed">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-amber/80"><Ic name="feather" size={12} /></span>
                            <span className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">{model.name}</span>
                          </div>
                          <div className={streaming && !m.meta && m.text === "" ? "cursor-blink" : ""}>
                            {m.text === "" && streaming && !m.meta ? <span className="text-faint text-[0.68rem]">prefilling context…</span> : renderAiText(m.text)}
                          </div>
                          {m.meta && <div className="mt-1.5 pt-1.5 border-t border-line/60 font-mono text-[0.58rem] text-teal/80">{m.meta}</div>}
                        </div>
                      </div>
                    )
                  )}
                </div>
                <div className="border-t border-line p-3 flex gap-2">
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && send()}
                    placeholder={`Prompt ${model.name} — stays on this machine`}
                    className="flex-1 min-w-0 bg-deep border border-line2 rounded-[9px] px-3.5 py-2.5 text-[0.8rem] text-fog placeholder:text-faint outline-none focus:border-amber transition-colors"
                  />
                  {streaming ? (
                    <button type="button" className="btn btn-coral px-3.5" onClick={stopStream}>
                      <Ic name="stop" size={13} /> Stop
                    </button>
                  ) : (
                    <button type="button" className="btn btn-amber px-3.5" onClick={send} disabled={!input.trim()}>
                      <Ic name="send" size={14} /> Send
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost px-3"
                    title="Clear conversation"
                    onClick={() => setMessages([])}
                    disabled={messages.length === 0}
                  >
                    <Ic name="broom" size={14} />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* ---------- console ---------- */}
        <div className="border-t border-line bg-deep/70 px-4 py-2.5 max-h-[8.5rem] overflow-y-auto">
          <div className="flex items-center gap-2 mb-1.5">
            <Ic name="terminal" size={12} className="text-faint" />
            <span className="font-mono text-[0.58rem] tracking-[0.2em] uppercase text-faint">engine console</span>
          </div>
          {logTail.map((l, i) => (
            <div key={`${l.t}-${i}`} className="font-mono text-[0.62rem] leading-relaxed fadeup">
              <span className="text-faint">[{l.t}]</span>{" "}
              <span className={l.tone === "ok" ? "text-teal/90" : l.tone === "warn" ? "text-amber/90" : "text-dim"}>{l.msg}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
