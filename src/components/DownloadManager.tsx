import { useCallback, useEffect, useRef, useState } from "react";
import {
  MODELS,
  MODEL_REPOS,
  hfFileUrl,
  hfRepoUrl,
  hfTreeUrl,
  loadLSArr,
  saveLS,
} from "../lib/engine";
import { Ic, Led } from "./ui";

interface HfFile {
  path: string;
  size: number;
}

interface DlState {
  path: string;
  status: "downloading" | "done" | "error" | "browser";
  pct: number;
  bytes: number;
  speed: number; // B/s
  error?: string;
}

interface HistEntry {
  path: string;
  repo: string;
  size: number;
  ts: number;
}

const fmtBytes = (b: number) =>
  b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(0)} MB` : `${(b / 1e3).toFixed(0)} kB`;

const fmtSpeed = (bps: number) =>
  bps >= 1e6 ? `${(bps / 1e6).toFixed(1)} MB/s` : `${(bps / 1e3).toFixed(0)} kB/s`;

const parseQuant = (path: string) => {
  const m = path.match(/(q[2-8][_0-9a-z]*|f16|bf16|fp16)/i);
  return m ? m[1].toUpperCase() : "F16";
};

interface Props {
  selectedModelId: string;
  recommendedLabel: string | null; // punto Ricitos de la máquina actual
}

export default function DownloadManager({ selectedModelId, recommendedLabel }: Props) {
  const [modelId, setModelId] = useState(selectedModelId);
  const [files, setFiles] = useState<HfFile[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dl, setDl] = useState<DlState | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);
  const [history, setHistory] = useState<HistEntry[]>(() => loadLSArr<HistEntry>("featherrun.downloads"));

  const ctrlRef = useRef<AbortController | null>(null);
  const writableRef = useRef<{ abort: () => Promise<void> } | null>(null);

  const model = MODELS.find((m) => m.id === modelId) ?? MODELS[0];
  const repoId = MODEL_REPOS[modelId] ?? "";

  /* mantén el componente sincronizado con el modelo elegido en la biblioteca */
  useEffect(() => setModelId(selectedModelId), [selectedModelId]);

  useEffect(() => {
    if (!repoId) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setFiles(null);
    fetch(hfTreeUrl(modelId))
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((tree: Array<{ type: string; path: string; size?: number }>) => {
        if (!alive) return;
        const gguf = tree
          .filter((f) => f.type === "file" && f.path.toLowerCase().endsWith(".gguf"))
          .map((f) => ({ path: f.path, size: f.size ?? 0 }))
          .sort((a, b) => a.size - b.size);
        setFiles(gguf);
        setLoading(false);
      })
      .catch((e) => {
        if (!alive) return;
        setError(`No se pudo listar el repositorio (${e.message ?? "red"}). Puedes abrirlo directamente en Hugging Face.`);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [modelId, repoId]);

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setQuota({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
  }, []);

  const pushHistory = useCallback((path: string, size: number) => {
    setHistory((h) => {
      const next = [...h.filter((x) => x.path !== path), { path, repo: repoId, size, ts: Date.now() }].slice(-8);
      saveLS("featherrun.downloads", next);
      return next;
    });
  }, [repoId]);

  const cancel = () => {
    ctrlRef.current?.abort();
    writableRef.current?.abort().catch(() => undefined);
    setDl((d) => (d ? { ...d, status: "error", error: "cancelada por ti" } : d));
  };

  const startDownload = async (file: HfFile) => {
    if (dl?.status === "downloading") return;
    const url = hfFileUrl(modelId, file.path);
    const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<{ createWritable: () => Promise<{ write: (c: Uint8Array) => Promise<void>; close: () => Promise<void>; abort: () => Promise<void> }> }> };

    if (!w.showSaveFilePicker) {
      // Navegador sin File System Access → descarga directa del navegador
      const a = document.createElement("a");
      a.href = url;
      a.download = file.path.split("/").pop() ?? file.path;
      a.rel = "noopener";
      a.click();
      setDl({ path: file.path, status: "browser", pct: 100, bytes: file.size, speed: 0 });
      pushHistory(file.path, file.size);
      return;
    }

    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: file.path.split("/").pop() ?? file.path,
      });
      const writable = await handle.createWritable();
      writableRef.current = writable;
      const ctrl = new AbortController();
      ctrlRef.current = ctrl;
      setDl({ path: file.path, status: "downloading", pct: 0, bytes: 0, speed: 0 });

      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const t0 = performance.now();
      let got = 0;
      let lastUi = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await writable.write(value);
        got += value.byteLength;
        const nowT = performance.now();
        if (nowT - lastUi > 220) {
          lastUi = nowT;
          const speed = got / ((nowT - t0) / 1000);
          setDl({
            path: file.path,
            status: "downloading",
            pct: file.size ? Math.min(99.9, (got / file.size) * 100) : 0,
            bytes: got,
            speed,
          });
        }
      }
      await writable.close();
      setDl({ path: file.path, status: "done", pct: 100, bytes: got, speed: 0 });
      pushHistory(file.path, got || file.size);
    } catch (e) {
      const aborted = (e as Error).name === "AbortError";
      setDl({
        path: file.path,
        status: aborted ? "error" : "error",
        pct: 0,
        bytes: 0,
        speed: 0,
        error: aborted ? "cancelada por ti" : `falló (${(e as Error).message ?? "red"}) — usa el enlace directo`,
      });
    } finally {
      ctrlRef.current = null;
      writableRef.current = null;
    }
  };

  const copyCurl = async (file: HfFile) => {
    const url = hfFileUrl(modelId, file.path);
    try {
      await navigator.clipboard.writeText(`curl -L -o "${file.path.split("/").pop()}" "${url}"`);
    } catch {
      /* portapapeles bloqueado: seguimos con el feedback visual */
    }
    setCopied(file.path);
    window.setTimeout(() => setCopied((c) => (c === file.path ? null : c)), 1600);
  };

  const quotaPct = quota && quota.quota ? Math.min(100, (quota.usage / quota.quota) * 100) : 0;

  return (
    <section className="panel h-full flex flex-col overflow-hidden">
      <div className="panel-head">
        <span className="sec-index">05</span>
        <h2 className="sec-title">Descargas reales</h2>
        <span className="ml-auto chip text-sky border-sky/40 flex items-center gap-1.5">
          <Led tone="teal" /> API de Hugging Face
        </span>
      </div>

      <div className="p-4 space-y-3 min-h-0 flex-1 flex flex-col">
        {/* selector + repo + cuota */}
        <div className="flex flex-wrap items-center gap-2">
          <select className="sel flex-1 min-w-[180px]" value={modelId} onChange={(e) => setModelId(e.target.value)}>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {MODEL_REPOS[m.id]}
              </option>
            ))}
          </select>
          <a
            className="chip py-1.5 px-2.5 text-[0.64rem] hover:border-line2 hover:text-fog transition-colors"
            href={hfRepoUrl(modelId)}
            target="_blank"
            rel="noreferrer"
          >
            <Ic name="external" size={12} /> repositorio
          </a>
          <button type="button" className="btn btn-ghost py-1.5 px-2.5 text-[0.64rem]" onClick={() => setModelId(modelId)}>
            <Ic name="refresh" size={12} /> refrescar
          </button>
        </div>

        {quota && quota.quota > 0 && (
          <div className="flex items-center gap-2 text-[0.62rem] font-mono text-faint">
            <Ic name="disk" size={12} className="text-sky" />
            almacenamiento del navegador: {fmtBytes(quota.usage)} / {fmtBytes(quota.quota)}
            <span className="flex-1 h-1 rounded-full bg-line/60 overflow-hidden">
              <span className="block h-full bg-sky/70 rounded-full" style={{ width: `${quotaPct}%` }} />
            </span>
          </div>
        )}

        {/* lista de archivos */}
        <div className="flex-1 min-h-[180px] overflow-y-auto rounded-[10px] border border-line bg-deep/40">
          {loading && (
            <div className="p-5 space-y-2.5">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-8 rounded-[8px] bg-line/40 shimmer" style={{ animationDelay: `${i * 0.12}s` }} />
              ))}
              <p className="font-mono text-[0.62rem] text-faint pt-1">listando GGUF en {repoId}…</p>
            </div>
          )}

          {error && !loading && (
            <div className="p-5 text-center space-y-2.5">
              <p className="text-[0.72rem] text-coral">{error}</p>
              <a className="chip inline-flex" href={hfRepoUrl(modelId)} target="_blank" rel="noreferrer">
                <Ic name="external" size={12} /> abrir en Hugging Face
              </a>
            </div>
          )}

          {files && files.length === 0 && !loading && (
            <p className="p-5 text-[0.72rem] text-faint text-center">El repositorio no publica archivos .gguf en la raíz.</p>
          )}

          {files && files.length > 0 && (
            <ul>
              {files.map((f, i) => {
                const q = parseQuant(f.path);
                const active = dl?.path === f.path;
                const recommended = recommendedLabel && q === recommendedLabel.toUpperCase();
                return (
                  <li
                    key={f.path}
                    className={`flex items-center gap-2.5 px-3 py-2 ${i > 0 ? "border-t border-line/70" : ""} ${
                      active ? "bg-amber/[0.05]" : "hover:bg-line/25"
                    } transition-colors`}
                  >
                    <span
                      className={`chip py-0.5 px-1.5 text-[0.58rem] flex-none ${
                        recommended ? "text-amber border-amber/50 bg-amber/10" : "text-teal border-teal/30"
                      }`}
                      title={recommended ? "Punto Ricitos de tu máquina actual" : undefined}
                    >
                      {q}
                      {recommended ? " ★" : ""}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[0.68rem] text-fog truncate" title={f.path}>
                        {f.path.split("/").pop()}
                      </div>
                      {active && dl?.status === "downloading" ? (
                        <div className="flex items-center gap-2 mt-1">
                          <span className="flex-1 h-1.5 rounded-full bg-line/70 overflow-hidden">
                            <span
                              className="block h-full rounded-full bg-gradient-to-r from-[#8a5c00] via-amber to-amber2 progress-stripes transition-[width] duration-300"
                              style={{ width: `${dl.pct}%` }}
                            />
                          </span>
                          <span className="font-mono text-[0.58rem] text-amber2 tabular-nums flex-none">
                            {dl.pct.toFixed(0)}% · {fmtSpeed(dl.speed)} · {fmtBytes(dl.bytes)}
                          </span>
                        </div>
                      ) : (
                        <div className="font-mono text-[0.58rem] text-faint">
                          {fmtBytes(f.size)}
                          {active && dl?.status === "done" && <span className="text-teal ml-2">✓ guardado en tu disco</span>}
                          {active && dl?.status === "browser" && <span className="text-sky ml-2">→ en la bandeja de descargas del navegador</span>}
                          {active && dl?.status === "error" && <span className="text-coral ml-2">{dl.error}</span>}
                        </div>
                      )}
                    </div>
                    {active && dl?.status === "downloading" ? (
                      <button type="button" className="btn btn-coral py-1 px-2.5 text-[0.62rem] flex-none" onClick={cancel}>
                        <Ic name="x" size={11} /> cancelar
                      </button>
                    ) : (
                      <div className="flex items-center gap-1 flex-none">
                        <button
                          type="button"
                          className="btn btn-amber py-1 px-2.5 text-[0.62rem]"
                          onClick={() => startDownload(f)}
                          disabled={dl?.status === "downloading"}
                          title="Descarga directa a disco, sin pasar por la RAM"
                        >
                          <Ic name="download" size={12} /> descargar
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost py-1 px-2 text-[0.62rem]"
                          onClick={() => copyCurl(f)}
                          title="Copiar comando curl"
                        >
                          <Ic name={copied === f.path ? "check" : "copy"} size={12} />
                          {copied === f.path ? "copiado" : ""}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className="text-[0.62rem] text-faint leading-snug">
          La descarga escribe <span className="text-dim">chorro a chorro directo a disco</span> (File System
          Access) — ni un gigabyte pasa por la RAM. El archivo ★ es el punto Ricitos que el motor eligió
          para tu máquina. Si el navegador no soporta el guardado directo, se usa la descarga nativa.
        </p>

        {history.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[0.58rem] tracking-[0.18em] uppercase text-faint">historial</span>
            {history.map((h) => (
              <span key={h.path + h.ts} className="chip py-0.5 px-2 text-[0.58rem]" title={h.repo}>
                <Ic name="check" size={10} className="text-teal" /> {h.path.split("/").pop()} · {fmtBytes(h.size)}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
