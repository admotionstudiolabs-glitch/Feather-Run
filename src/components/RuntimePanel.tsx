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
  task: string;
}

/* ---------------- canned brain ---------------- */

function makeReply(prompt: string, model: ModelSpec, tps: number, quant: string, ramUsed: number, task: string): string {
  const p = prompt.toLowerCase();
  if (task === "coding" || /(code|código|python|funci|script|sql|regex)/.test(p)) {
    return `Aquí tienes algo que puedes pegar directo en tu editor:\n\`\`\`def moving_average(xs, window=3):\n    out = []\n    for i in range(len(xs)):\n        chunk = xs[max(0, i - window + 1): i + 1]\n        out.append(sum(chunk) / len(chunk))\n    return out\n\`\`\`No hubo ningún viaje por la red — cada token se acuñó en tu propio silicio, ${model.name} @ ${quant}. Con el perfil Coding, la atención temprana vive en RAM y las capas de cultura general esperan en el disco.`;
  }
  if (/(quantiz|cuantiz|gguf|q4|q2|precisi)/.test(p)) {
    return `La cuantización cambia un poco de precisión aritmética por mucha memoria. Un modelo de 3B en F16 pide ~6 GB; en Q4_K_M pide ~1,9 GB, porque cada peso se guarda en 4 bits con factores de escala por bloque que preservan los valores atípicos. La perplejidad suele degradarse menos de un 2% hasta Q4 — por eso el motor te fija la cuantización más gorda que cabe en tu presupuesto, no la más pequeña.`;
  }
  if (/(slow|fast|speed|token|perform|lag|lento|velocidad)/.test(p)) {
    return `Tres palancas mueven más la velocidad de tokens en hardware modesto: (1) una cuantización menor — Q4_K_M es el punto dulce, (2) la longitud de contexto — la caché KV crece lineal con ella, y (3) hilos ajustados a núcleos físicos, no lógicos. En este perfil el motor proyecta ${tps.toFixed(1)} tok/s para ${model.name}: unas 4× el ritmo de lectura en voz alta.`;
  }
  if (/(write|email|poem|haiku|story|escribe|poema|cuento)/.test(p)) {
    return `Un haiku para máquinas pequeñas:\n\nseis gigas de RAM —\nel modelo se pliega\ny aun así sueña.\n\nEscrito en local; cero paquetes salieron de tu tarjeta de red.`;
  }
  if (/(hello|hi |hey|morning|hola|buenas)/.test(p) || p.trim() === "hi") {
    return `¡Hola! Soy ${model.name} corriendo entero en esta máquina — pesos ${quant}, ${tps.toFixed(1)} tokens por segundo proyectados y una huella de memoria que tu bandeja del sistema apenas notará. Pregúntame lo que quieras; nada de lo que escribas sale de esta caja.`;
  }
  if (/(math|calcul|sum|equation|\d+\s*[\+\-\*\/]\s*\d+)/.test(p)) {
    const m = p.match(/(-?\d+(?:\.\d+)?)\s*([\+\-\*\/])\s*(-?\d+(?:\.\d+)?)/);
    if (m) {
      const a = parseFloat(m[1]);
      const b = parseFloat(m[3]);
      const r = m[2] === "+" ? a + b : m[2] === "-" ? a - b : m[2] === "*" ? a * b : a / b;
      return `Haciendo cuentas: ${a} ${m[2]} ${b} = ${Number(r.toFixed(6))}. Lo resolví token a token en tu CPU — sin nube, sin cola, sin telemetría.`;
    }
    return `Puedo con aritmética: dame algo como "128 * 46" y te enseño el resultado más cuántos de mis propios tokens costó.`;
  }
  if (/(ram|memory|fit|vram|gpu|memoria|cabe)/.test(p)) {
    return `Regla general: pesos ≈ parámetros × bytes por peso, más la caché KV que escala con el contexto. El motor reserva el 80% de tu RAM como presupuesto y elige la cuantización más gorda que deja margen — ahora mismo ${model.name} ocupa ${fmtGB(ramUsed)}. Si pasas del notch del mapa de memoria, el sistema empieza a paginar y la velocidad cae en picado: por eso la consola se niega a encender.`;
  }
  return `Buena pregunta. Correr en local me deja pensar en voz alta sin que nadie mire: la versión corta es que "${prompt.trim().slice(0, 60)}${prompt.length > 60 ? "…" : ""}" merece una respuesta cuidadosa, y no tengo más que tiempo y tus ciclos de CPU de sobra. Pregunta de nuevo y entro en detalle — código, mates y escritura están permitidos.`;
}

const tokenize = (s: string) => s.match(/\S+\s*/g) ?? [s];

/* ---------------- component ---------------- */

export default function RuntimePanel({ status, progress, phase, loadLog, proj, model, hw, log, onBenchmark, task }: Props) {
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

    const reply = tokenize(makeReply(text, model, projRef.current.tps, projRef.current.activeQuant.label, projRef.current.ramUsed, task));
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
          {status === "running" ? `${model.name} residente` : status === "loading" ? "cargando" : "en reposo"}
        </span>
      </div>

      <div className="flex-1 grid grid-rows-[auto_1fr_auto] min-h-0">
        {/* ---------- metrics strip ---------- */}
        <div className="relative grid grid-cols-2 md:grid-cols-5 gap-px bg-line/60 border-b border-line">
          <div className="scanline" />
          <div className="bg-panel px-3.5 py-2.5">
            <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">caudal</div>
            <div className={`font-display font-bold text-[1.25rem] tabular-nums ${status === "running" ? "text-teal" : "text-dim"}`}>
              {status === "running" ? liveTps.toFixed(1) : proj.tps.toFixed(1)}
              <span className="text-[0.62rem] text-faint font-mono ml-1">t/s</span>
            </div>
          </div>
          <div className="bg-panel px-3.5 py-2.5">
            <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">RAM residente</div>
            <div className={`font-display font-bold text-[1.25rem] tabular-nums ${status === "running" ? "text-amber2" : "text-dim"}`}>
              {status === "running" && memSamples.length ? memSamples[memSamples.length - 1].toFixed(2) : proj.ramUsed.toFixed(2)}
              <span className="text-[0.62rem] text-faint font-mono ml-1">GB</span>
            </div>
          </div>
          <div className="bg-panel px-3.5 py-2.5">
            <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">temp. núcleo</div>
            <div className={`font-display font-bold text-[1.25rem] tabular-nums ${thermal > 60 ? "text-coral" : status === "running" ? "text-sky" : "text-dim"}`}>
              {thermal.toFixed(0)}
              <span className="text-[0.62rem] text-faint font-mono ml-1">°C</span>
            </div>
          </div>
          <div
            className="bg-panel px-3.5 py-2.5"
            title="Reads only — the warm page cache absorbs re-reads, so NAND writes stay near zero"
          >
            <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">lectura disco</div>
            <div className={`font-display font-bold text-[1.25rem] tabular-nums ${diskMBs > 60 ? "text-amber2" : status === "running" ? "text-fog" : "text-dim"}`}>
              {diskMBs >= 10 ? diskMBs.toFixed(0) : diskMBs.toFixed(1)}
              <span className="text-[0.62rem] text-faint font-mono ml-1">MB/s</span>
            </div>
          </div>
          <div className="bg-panel px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint">último bench</div>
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
              <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint mb-1">tok/s · en vivo</div>
              <Spark data={samples} color="#3ad6a5" maxHint={proj.tps * 1.1} />
            </div>
            <div>
              <div className="font-mono text-[0.58rem] tracking-wider uppercase text-faint mb-1">memoria · GB</div>
              <Spark data={memSamples} color="#ffb224" maxHint={hw.ram} />
            </div>
            <div className="mt-auto text-[0.6rem] text-faint leading-relaxed">
              Muestras cada 0,6 s mientras el motor está residente.
            </div>
          </div>

          {/* chat / state area */}
          <div className="flex flex-col min-h-0">
            {status === "stopped" && (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
                <span className="text-amber/70"><Ic name="feather" size={40} strokeWidth={1.3} /></span>
                <div className="font-display font-semibold text-[1.05rem] text-fog">Ningún modelo residente</div>
                <p className="text-[0.74rem] text-dim max-w-[340px] leading-relaxed">
                  Elige un modelo, deja que el motor adaptativo lo presupueste y pulsa{" "}
                  <span className="text-amber2 font-semibold">Encender</span>. El runtime despierta aquí —
                  caudal en vivo, traza de memoria y una línea de chat directa a los pesos.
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
                        sesión abierta · {model.name} @ {proj.activeQuant.label} · ctx{" "}
                        {proj.ctx >= 1024 ? `${proj.ctx / 1024}k` : proj.ctx} · caja de {hw.ram} GB
                      </p>
                      <p className="text-[0.72rem] text-dim mt-2">Di algo — prueba «escribe código» o «escribe un haiku».</p>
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
                            {m.text === "" && streaming && !m.meta ? <span className="text-faint text-[0.68rem]">haciendo prefill del contexto…</span> : renderAiText(m.text)}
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
                    placeholder={`Pregunta a ${model.name} — se queda en esta máquina`}
                    className="flex-1 min-w-0 bg-deep border border-line2 rounded-[9px] px-3.5 py-2.5 text-[0.8rem] text-fog placeholder:text-faint outline-none focus:border-amber transition-colors"
                  />
                  {streaming ? (
                    <button type="button" className="btn btn-coral px-3.5" onClick={stopStream}>
                      <Ic name="stop" size={13} /> Parar
                    </button>
                  ) : (
                    <button type="button" className="btn btn-amber px-3.5" onClick={send} disabled={!input.trim()}>
                      <Ic name="send" size={14} /> Enviar
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost px-3"
                    title="Borrar conversación"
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
            <span className="font-mono text-[0.58rem] tracking-[0.2em] uppercase text-faint">consola del motor</span>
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
