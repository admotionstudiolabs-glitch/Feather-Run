import { useEffect, useRef, useState } from "react";
import type { ModelSpec, Projection } from "../lib/engine";
import {
  ADAPTERS,
  BOOT_STEPS,
  CLOUD_NODES,
  SCHEMA_SQL,
  TEARDOWN_STEPS,
  costCentsFor,
  fmtClock,
  fmtUSD,
  nodeById,
  nodeTps,
  repo,
  type DbConfig,
  type InvoiceRow,
  type SessionRow,
} from "../lib/cloud";
import { Ic, Led } from "./ui";

type Phase = "idle" | "booting" | "running" | "teardown";

interface Props {
  model: ModelSpec;
  proj: Projection;
}

export default function CloudPanel({ model, proj }: Props) {
  const [nodeId, setNodeId] = useState("rtx-ada");
  const [phase, setPhase] = useState<Phase>("idle");
  const [stepIdx, setStepIdx] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [balance, setBalance] = useState<number>(() => repo.getBalanceCents());
  const [invoices, setInvoices] = useState<InvoiceRow[]>(() => repo.listInvoices().slice(-6).reverse());
  const [lastInvoice, setLastInvoice] = useState<InvoiceRow | null>(null);
  const [dbOpen, setDbOpen] = useState(false);
  const [dbConfig, setDbConfig] = useState<DbConfig>(() => repo.getDbConfig());
  const [connInput, setConnInput] = useState("");
  const [connSaved, setConnSaved] = useState(false);

  const sessionRef = useRef<SessionRow | null>(null);
  const phaseRef = useRef<Phase>("idle");
  phaseRef.current = phase;

  const node = nodeById(nodeId);
  const tps = nodeTps(node, model.params);
  const liveCost = costCentsFor(node, seconds);
  const lowBalance = balance < node.pricePerHour * 100;

  /* ---------------- aprovisionamiento ---------------- */
  const provision = () => {
    if (phase !== "idle" || balance <= 0) return;
    setPhase("booting");
    setStepIdx(0);
    setSeconds(0);
    setLastInvoice(null);
    let i = 0;
    const iv = window.setInterval(() => {
      i += 1;
      setStepIdx(i);
      if (i >= BOOT_STEPS.length) {
        window.clearInterval(iv);
        const s: SessionRow = {
          id: `s-${Date.now().toString(36)}`,
          userId: "local-user",
          nodeId,
          modelId: model.id,
          quant: proj.activeQuant.label,
          startedAt: Date.now(),
          endedAt: null,
          seconds: 0,
          costCents: 0,
          status: "running",
        };
        sessionRef.current = s;
        repo.upsertSession(s);
        setPhase("running");
      }
    }, 620);
  };

  /* ---------------- sesión viva ---------------- */
  useEffect(() => {
    if (phase !== "running") return;
    const iv = window.setInterval(() => {
      setSeconds((s) => {
        const next = s + 1;
        if (next % 10 === 0 && sessionRef.current) {
          repo.upsertSession({
            ...sessionRef.current,
            seconds: next,
            costCents: costCentsFor(node, next),
          });
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(iv);
  }, [phase, node]);

  /* ---------------- parada + purga ---------------- */
  const teardown = () => {
    if (phase !== "running") return;
    setPhase("teardown");
    setStepIdx(0);
    let i = 0;
    const iv = window.setInterval(() => {
      i += 1;
      setStepIdx(i);
      if (i >= TEARDOWN_STEPS.length) {
        window.clearInterval(iv);
        const total = costCentsFor(node, secondsRef());
        const inv: InvoiceRow = {
          id: `inv-${Date.now().toString(36)}`,
          ts: Date.now(),
          cents: -Math.max(total, 1),
          kind: "usage",
          note: `${node.name} · ${fmtClock(secondsRef())} · ${model.name} @ ${proj.activeQuant.label}`,
        };
        repo.addInvoice(inv);
        const newBalance = repo.getBalanceCents() - Math.max(total, 1);
        repo.setBalanceCents(newBalance);
        setBalance(newBalance);
        if (sessionRef.current) repo.purgeSession(sessionRef.current.id); // se borra: 0 rastro
        sessionRef.current = null;
        setLastInvoice(inv);
        setInvoices(repo.listInvoices().slice(-6).reverse());
        setPhase("idle");
        setSeconds(0);
      }
    }, 480);
  };

  const secRef = useRef(0);
  secRef.current = seconds;
  const secondsRef = () => secRef.current;

  /* ---------------- monedero ---------------- */
  const topUp = () => {
    repo.setBalanceCents(balance + 500);
    repo.addInvoice({
      id: `inv-${Date.now().toString(36)}`,
      ts: Date.now(),
      cents: 500,
      kind: "topup",
      note: "recarga de monedero",
    });
    setBalance((b) => b + 500);
    setInvoices(repo.listInvoices().slice(-6).reverse());
  };

  /* ---------------- conexión de BD ---------------- */
  const saveDb = () => {
    const provider = dbConfig.provider === "local" ? "supabase" : dbConfig.provider;
    const next: DbConfig = { provider, connString: connInput.trim(), savedAt: Date.now() };
    repo.setDbConfig(next);
    setDbConfig(next);
    setConnSaved(true);
    window.setTimeout(() => setConnSaved(false), 1800);
  };

  const dbLabel = dbConfig.provider === "local" ? "repo local (localStorage)" : `${dbConfig.provider} · adapter pendiente`;

  return (
    <section className="panel h-full flex flex-col overflow-hidden">
      <div className="panel-head">
        <span className="sec-index">06</span>
        <h2 className="sec-title">Nube efímera</h2>
        <button
          type="button"
          className={`ml-auto chip cursor-pointer transition-colors flex items-center gap-1.5 ${
            dbConfig.provider === "local" ? "" : "text-teal border-teal/40"
          }`}
          onClick={() => setDbOpen((o) => !o)}
          title="Esquema de base de datos y conexión"
        >
          <Ic name="db" size={12} /> {dbLabel}
        </button>
      </div>

      <div className="p-4 space-y-3 min-h-0 flex-1 overflow-y-auto">
        {/* monedero */}
        <div className="flex flex-wrap items-center gap-2.5 rounded-[10px] border border-line bg-deep/40 px-3.5 py-2.5">
          <Ic name="wallet" size={16} className="text-amber" />
          <div className="leading-none">
            <div className="font-mono text-[0.56rem] tracking-[0.2em] uppercase text-faint">monedero</div>
            <div className={`font-display font-bold text-[1.15rem] tabular-nums ${lowBalance ? "text-coral" : "text-fog"}`}>
              {fmtUSD(balance)}
            </div>
          </div>
          <button type="button" className="btn btn-ghost py-1.5 px-2.5 text-[0.64rem] ml-auto" onClick={topUp}>
            <Ic name="coin" size={13} /> recargar $5
          </button>
          <span className="font-mono text-[0.62rem] text-faint">
            {node.name}: {fmtUSD(Math.round(node.pricePerHour * 100))}/h
          </span>
        </div>

        {/* catálogo de nodos */}
        <div className="space-y-1.5">
          {CLOUD_NODES.map((n) => {
            const active = n.id === nodeId;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => setNodeId(n.id)}
                disabled={phase === "running" || phase === "booting" || phase === "teardown"}
                className={`w-full flex items-center gap-3 rounded-[10px] border px-3.5 py-2.5 text-left transition-all cursor-pointer disabled:cursor-default ${
                  active
                    ? "border-teal/60 bg-teal/[0.06] shadow-[0_0_16px_rgba(61,220,191,0.12)]"
                    : "border-line bg-panel hover:border-line2"
                }`}
              >
                <Ic name="server" size={16} className={active ? "text-teal" : "text-faint"} />
                <div className="min-w-0 flex-1">
                  <div className="font-display font-semibold text-[0.8rem] text-fog">{n.name}</div>
                  <div className="font-mono text-[0.6rem] text-faint">
                    {n.cpu} · {n.ramGB} GB{n.vramGB > 0 ? ` · ${n.gpu} ${n.vramGB} GB` : ""}
                  </div>
                </div>
                <div className="text-right flex-none">
                  <div className="font-display font-bold text-[0.85rem] text-amber2 tabular-nums">
                    {fmtUSD(Math.round(n.pricePerHour * 100))}
                    <span className="text-[0.56rem] text-faint font-mono">/h</span>
                  </div>
                  <div className="font-mono text-[0.6rem] text-teal tabular-nums">≈{nodeTps(n, model.params)} tok/s</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* zona de estado */}
        {phase === "idle" && (
          <div className="space-y-2">
            <button
              type="button"
              className="btn btn-teal w-full justify-center py-3 text-[0.85rem]"
              onClick={provision}
              disabled={balance <= 0}
            >
              <Ic name="cloud" size={15} /> Provisionar {node.name} · {model.name} @ {proj.activeQuant.label}
            </button>
            {balance <= 0 && (
              <p className="text-[0.66rem] text-coral text-center">Saldo agotado — recarga el monedero para lanzar nodos.</p>
            )}
            <p className="text-[0.62rem] text-faint leading-snug text-center">
              El cálculo ocurre <span className="text-dim">en el nodo, no en tu PC</span>. Al parar, el contenedor
              se destruye y los pesos se purgan: no queda ni un byte local. Se factura por segundo.
            </p>
            {lastInvoice && (
              <div className="rounded-[10px] border border-teal/40 bg-teal/[0.05] px-3.5 py-2.5 fadeup">
                <div className="flex items-center gap-2 text-[0.7rem] text-teal">
                  <Ic name="check" size={13} /> nodo destruido · datos purgados · factura emitida
                </div>
                <div className="font-mono text-[0.62rem] text-dim mt-1">
                  {lastInvoice.note} → <span className="text-fog">{fmtUSD(lastInvoice.cents)}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {phase === "booting" && (
          <div className="rounded-[10px] border border-line bg-deep/40 p-4 space-y-2">
            <div className="flex items-center gap-2">
              <Led tone="amber" pulse />
              <span className="font-display font-semibold text-[0.85rem] text-amber2">Aprovisionando nodo…</span>
            </div>
            {BOOT_STEPS.map((s, i) => (
              <div key={s} className={`flex items-center gap-2 font-mono text-[0.66rem] fadeup ${i < stepIdx ? "text-teal" : i === stepIdx ? "text-amber2" : "text-faint/50"}`}>
                <Ic name={i < stepIdx ? "check" : i === stepIdx ? "load" : "clock"} size={12} className={i === stepIdx ? "animate-spin" : ""} />
                {s}
              </div>
            ))}
          </div>
        )}

        {phase === "running" && (
          <div className="rounded-[10px] border border-teal/50 bg-teal/[0.05] p-4 space-y-2.5 fadeup">
            <div className="flex items-center gap-2">
              <Led tone="teal" pulse />
              <span className="font-display font-semibold text-[0.85rem] text-teal">Sesión remota activa</span>
              <span className="ml-auto chip py-0.5 px-2 text-[0.58rem]">wss://{sessionRef.current?.id ?? "nodo"}.featherrun.dev</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-[8px] bg-ink/60 border border-line py-2">
                <div className="font-mono text-[0.54rem] tracking-[0.18em] uppercase text-faint">tiempo</div>
                <div className="font-display font-bold text-[1.1rem] text-fog tabular-nums">{fmtClock(seconds)}</div>
              </div>
              <div className="rounded-[8px] bg-ink/60 border border-line py-2">
                <div className="font-mono text-[0.54rem] tracking-[0.18em] uppercase text-faint">coste</div>
                <div className="font-display font-bold text-[1.1rem] text-amber2 tabular-nums">{fmtUSD(liveCost)}</div>
              </div>
              <div className="rounded-[8px] bg-ink/60 border border-line py-2">
                <div className="font-mono text-[0.54rem] tracking-[0.18em] uppercase text-faint">tokens est.</div>
                <div className="font-display font-bold text-[1.1rem] text-teal tabular-nums">
                  {(tps * seconds) >= 1000 ? `${((tps * seconds) / 1000).toFixed(1)}k` : tps * seconds}
                </div>
              </div>
            </div>
            <p className="font-mono text-[0.62rem] text-dim">
              {model.name} @ {proj.activeQuant.label} · ≈{tps} tok/s en el nodo (tu PC: {proj.tps.toFixed(1)} tok/s)
            </p>
            <button type="button" className="btn btn-coral w-full justify-center py-2.5" onClick={teardown}>
              <Ic name="trash" size={13} /> Detener y purgar — factura {fmtUSD(liveCost)}
            </button>
          </div>
        )}

        {phase === "teardown" && (
          <div className="rounded-[10px] border border-coral/40 bg-coral/[0.04] p-4 space-y-2">
            <div className="flex items-center gap-2">
              <Led tone="coral" pulse />
              <span className="font-display font-semibold text-[0.85rem] text-coral">Purgando…</span>
            </div>
            {TEARDOWN_STEPS.map((s, i) => (
              <div key={s} className={`flex items-center gap-2 font-mono text-[0.66rem] fadeup ${i < stepIdx ? "text-teal" : i === stepIdx ? "text-coral" : "text-faint/50"}`}>
                <Ic name={i < stepIdx ? "check" : "load"} size={12} className={i === stepIdx ? "animate-spin" : ""} />
                {s}
              </div>
            ))}
          </div>
        )}

        {/* facturas */}
        <div>
          <div className="font-display text-[0.62rem] font-semibold tracking-[0.18em] uppercase text-faint mb-1.5">
            Facturación · {invoices.length} movimientos
          </div>
          {invoices.length === 0 ? (
            <p className="text-[0.64rem] text-faint">Sin movimientos aún — la primera factura aparece al detener un nodo.</p>
          ) : (
            <ul className="space-y-1">
              {invoices.map((inv) => (
                <li key={inv.id} className="flex items-center gap-2 font-mono text-[0.62rem] text-dim">
                  <span className="text-faint flex-none">{new Date(inv.ts).toLocaleTimeString([], { hour12: false })}</span>
                  <span className="truncate flex-1">{inv.note}</span>
                  <span className={`flex-none tabular-nums ${inv.cents < 0 ? "text-coral" : "text-teal"}`}>{fmtUSD(inv.cents)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* esquema + conexión BD */}
        {dbOpen && (
          <div className="rounded-[10px] border border-line bg-deep/40 p-3.5 space-y-2.5 fadeup">
            <div className="flex items-center gap-2">
              <Ic name="db" size={14} className="text-sky" />
              <span className="font-display text-[0.64rem] font-semibold tracking-[0.18em] uppercase text-faint">
                Estructura de base de datos — lista para conectar
              </span>
            </div>
            <pre className="rounded-[8px] bg-ink border border-line p-3 font-mono text-[0.58rem] leading-relaxed text-teal/85 overflow-x-auto max-h-44 overflow-y-auto">
              {SCHEMA_SQL}
            </pre>
            <div className="space-y-1">
              {ADAPTERS.map((a) => (
                <div key={a.id} className="flex items-baseline gap-2 text-[0.62rem]">
                  <span className="font-mono text-sky flex-none">{a.label}</span>
                  <span className="text-faint">{a.hint}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 items-center">
              <select
                className="sel w-auto text-[0.66rem]"
                value={dbConfig.provider === "local" ? "supabase" : dbConfig.provider}
                onChange={(e) => setDbConfig((c) => ({ ...c, provider: e.target.value as DbConfig["provider"] }))}
              >
                {ADAPTERS.map((a) => (
                  <option key={a.id} value={a.id}>{a.label}</option>
                ))}
              </select>
              <input
                value={connInput}
                onChange={(e) => setConnInput(e.target.value)}
                placeholder="URL del proyecto / connection string"
                className="flex-1 min-w-[160px] bg-deep border border-line2 rounded-[8px] px-2.5 py-1.5 text-[0.68rem] text-fog placeholder:text-faint outline-none focus:border-sky transition-colors"
              />
              <button type="button" className="btn btn-ghost py-1.5 px-3 text-[0.64rem]" onClick={saveDb}>
                <Ic name={connSaved ? "check" : "save"} size={12} /> {connSaved ? "guardada" : "guardar"}
              </button>
            </div>
            <p className="text-[0.6rem] text-faint leading-snug">
              La UI solo habla con la interfaz <span className="font-mono text-dim">CloudRepo</span> (src/lib/cloud.ts).
              Hoy la sirve el repositorio local; al guardar la conexión, un adapter de {dbConfig.provider === "local" ? "Supabase" : dbConfig.provider} con las
              tablas de arriba toma el relevo sin tocar ningún componente — y con RLS por usuario, cada persona ve solo sus sesiones y facturas.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
