/* FeatherRun adaptive engine — all projection math runs client-side. */

export type StorageKind = "hdd" | "ssd" | "nvme" | "emmc";
export type MemClass = "single" | "dual" | "ddr5";

export interface Hardware {
  id: string;
  name: string;
  cpuName: string;
  gpuName: string;
  threads: number;
  ghz: number;
  ram: number; // GB
  vram: number; // GB, 0 = iGPU / none
  memClass: MemClass;
  storage: StorageKind;
}

export interface Quant {
  id: string;
  label: string;
  bpp: number; // bytes per parameter (GGUF approx)
  quality: number; // baseline quality retention %
}

export interface ModelSpec {
  id: string;
  name: string;
  family: string;
  params: number; // billions
  kvMBper1k: number; // KV cache MB per 1k context tokens
  tag: string;
  resilience: number; // extra quality points, small models forgive more
  desc: string;
}

export interface Settings {
  ctx: number;
  threads: number;
  batch: number;
  offload: number; // % of layers to GPU
  stream: number; // % of RAM-side weights lazy-paged from disk (Goldilocks dial)
  mmap: boolean;
  flash: boolean;
  kvQuant: boolean;
  prune: boolean;
  spec: boolean;
  affinity: boolean;
  prefetch: boolean; // sequential read-ahead bursts instead of random 4K thrash
  hotset: boolean; // learn frequent layers, pin them resident after first pass
}

export type Zone = "fit" | "sweet" | "coast" | "crawl" | "over";
export type Wear = "none" | "light" | "moderate" | "heavy";

export interface Projection {
  activeQuant: Quant;
  recommended: string | null;
  modelGB: number;
  residentGB: number; // model bytes actually resident in RAM
  streamedGB: number; // model bytes paged in from disk on demand
  sweet: number | null; // Goldilocks stream % (null = impossible even streamed)
  zone: Zone;
  kvGB: number;
  overheadGB: number;
  offloadedGB: number;
  ramUsed: number;
  budget: number;
  fits: boolean;
  tps: number;
  ttft: number; // ms
  ctx: number;
  quality: number;
  diskReadsGBph: number; // GB/h pulled from disk while generating
  diskWritesGBph: number; // estimated NAND writes (the number that actually wears the drive)
  diskBound: boolean;
  wear: Wear;
  wearNote: string;
  warnings: string[];
  decisions: string[];
}

/* ------------------------------------------------------------------ */
/*  Data                                                               */
/* ------------------------------------------------------------------ */

export const QUANTS: Quant[] = [
  { id: "q2", label: "Q2_K", bpp: 0.34, quality: 82 },
  { id: "q3", label: "Q3_K_M", bpp: 0.45, quality: 91 },
  { id: "q4_0", label: "Q4_0", bpp: 0.55, quality: 95.2 },
  { id: "q4", label: "Q4_K_M", bpp: 0.58, quality: 96.6 },
  { id: "q5", label: "Q5_K_M", bpp: 0.7, quality: 98 },
  { id: "q6", label: "Q6_K", bpp: 0.83, quality: 99 },
  { id: "q8", label: "Q8_0", bpp: 1.07, quality: 99.6 },
];

export const MODELS: ModelSpec[] = [
  {
    id: "qwen05",
    name: "Qwen2.5 0.5B",
    family: "Qwen",
    params: 0.5,
    kvMBper1k: 24,
    tag: "featherweight",
    resilience: 0.6,
    desc: "Runs on a potato. Surprisingly chatty for 300 MB.",
  },
  {
    id: "tinyllama",
    name: "TinyLlama 1.1B",
    family: "Llama",
    params: 1.1,
    kvMBper1k: 45,
    tag: "chat starter",
    resilience: 0.2,
    desc: "The classic first local model. Light and forgiving.",
  },
  {
    id: "llama1b",
    name: "Llama 3.2 1B",
    family: "Llama",
    params: 1.24,
    kvMBper1k: 66,
    tag: "chat",
    resilience: 1.2,
    desc: "Meta's smallest official model — sharp for its size.",
  },
  {
    id: "gemma2b",
    name: "Gemma 2 2B",
    family: "Gemma",
    params: 2.6,
    kvMBper1k: 106,
    tag: "instruct",
    resilience: 0.8,
    desc: "Google's compact instruction-tuner with strong safety rails.",
  },
  {
    id: "qwen3b",
    name: "Qwen2.5 3B",
    family: "Qwen",
    params: 3.1,
    kvMBper1k: 100,
    tag: "all-rounder",
    resilience: 1.0,
    desc: "Punchy generalist; multilingual and good at code.",
  },
  {
    id: "llama3b",
    name: "Llama 3.2 3B",
    family: "Llama",
    params: 3.2,
    kvMBper1k: 115,
    tag: "chat",
    resilience: 1.4,
    desc: "Sweet spot of quality vs. footprint for 16 GB machines.",
  },
  {
    id: "phi35",
    name: "Phi-3.5 Mini",
    family: "Phi",
    params: 3.8,
    kvMBper1k: 128,
    tag: "reasoning",
    resilience: 1.2,
    desc: "Microsoft's textbook-trained reasoner. Thinks above its weight.",
  },
  {
    id: "mistral7b",
    name: "Mistral 7B",
    family: "Mistral",
    params: 7.2,
    kvMBper1k: 131,
    tag: "general",
    resilience: 0.6,
    desc: "The workhorse. Needs real RAM — or a GPU to lean on.",
  },
  {
    id: "llama8b",
    name: "Llama 3.1 8B",
    family: "Llama",
    params: 8.0,
    kvMBper1k: 131,
    tag: "flagship",
    resilience: 1.0,
    desc: "Biggest model worth attempting on consumer hardware.",
  },
];

export const PRESETS: Hardware[] = [
  {
    id: "netbook",
    name: "Netbook class",
    cpuName: "Celeron N5105",
    gpuName: "UHD Graphics (shared)",
    threads: 4,
    ghz: 2.9,
    ram: 6,
    vram: 0,
    memClass: "single",
    storage: "emmc",
  },
  {
    id: "office",
    name: "Office laptop",
    cpuName: "Core i5-8250U",
    gpuName: "UHD 620 (shared)",
    threads: 8,
    ghz: 3.4,
    ram: 16,
    vram: 0,
    memClass: "dual",
    storage: "ssd",
  },
  {
    id: "creator",
    name: "Creator mini-PC",
    cpuName: "Ryzen 7 5800H",
    gpuName: "Vega 8 (shared)",
    threads: 16,
    ghz: 4.4,
    ram: 32,
    vram: 0,
    memClass: "dual",
    storage: "nvme",
  },
  {
    id: "gaming",
    name: "Gaming rig",
    cpuName: "Ryzen 7 7800X3D",
    gpuName: "RTX 3060",
    threads: 16,
    ghz: 5.0,
    ram: 32,
    vram: 12,
    memClass: "ddr5",
    storage: "nvme",
  },
  {
    id: "workstation",
    name: "Workstation",
    cpuName: "Ryzen 9 7950X",
    gpuName: "RTX 4080",
    threads: 32,
    ghz: 5.7,
    ram: 64,
    vram: 16,
    memClass: "ddr5",
    storage: "nvme",
  },
];

export const SCAN_LINES = [
  "probing CPUID … x86_64, AVX2 ✓, F16C ✓",
  "counting logical threads …",
  "reading SMBIOS memory table …",
  "checking VRAM aperture …",
  "measuring memory bandwidth (triad) …",
  "testing storage queue depth …",
  "estimating sustained FLOPs …",
  "hardware fingerprint complete",
];

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function fmtGB(gb: number): string {
  if (gb >= 10) return `${gb.toFixed(1)} GB`;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${Math.round(gb * 1024)} MB`;
}

export function quantById(id: string): Quant {
  return QUANTS.find((q) => q.id === id) ?? QUANTS[3];
}

export function modelById(id: string): ModelSpec {
  return MODELS.find((m) => m.id === id) ?? MODELS[5];
}

function bandwidth(hw: Hardware, params: number): number {
  const base = hw.memClass === "ddr5" ? 62 : hw.memClass === "dual" ? 34 : 19;
  return base + (params <= 2 ? 7 : 0); // tiny models live closer to cache
}

/* Weight streaming: how well each disk class tolerates paging model layers.
   keep    = fraction of full-resident speed retained when 100% streamed
   prefetch = extra first-token latency (ms) when 100% streamed            */
const DISK: Record<
  StorageKind,
  { name: string; keep: number; prefetch: number; seq: number } // seq = sustained read GB/s
> = {
  nvme: { name: "NVMe", keep: 0.5, prefetch: 450, seq: 3.5 },
  ssd: { name: "SSD", keep: 0.24, prefetch: 1500, seq: 0.52 },
  emmc: { name: "eMMC", keep: 0.13, prefetch: 2400, seq: 0.25 },
  hdd: { name: "HDD", keep: 0.07, prefetch: 5200, seq: 0.13 },
};

export function autoSettings(hw: Hardware, model: ModelSpec): Settings {
  return {
    ctx: hw.ram <= 6 ? 1024 : hw.ram <= 16 ? 4096 : 8192,
    threads: clamp(Math.round(hw.threads * 0.75), 2, 16),
    batch: hw.ram >= 16 ? 32 : 16,
    offload: hw.vram > 0 ? 100 : 0,
    stream: 0,
    mmap: true,
    flash: true,
    kvQuant: hw.ram <= 16,
    prune: hw.ram <= 8,
    spec: model.params <= 4 && hw.threads >= 4,
    affinity: hw.threads >= 8,
    prefetch: true, // sequential bursts — friendlier to NAND than 4K thrash
    hotset: false, // switched on by autoTune when streaming engages
  };
}

export function recommendQuant(hw: Hardware, model: ModelSpec, ctx: number): string | null {
  const budget = hw.ram * 0.8 - 0.55;
  const kv = (model.kvMBper1k * (Math.min(ctx, 4096) / 1024)) / 1024;
  for (let i = QUANTS.length - 1; i >= 0; i--) {
    const size = model.params * QUANTS[i].bpp;
    if (size + kv <= budget) return QUANTS[i].id;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Projection                                                         */
/* ------------------------------------------------------------------ */

export function project(
  hw: Hardware,
  model: ModelSpec,
  quantSel: string,
  s: Settings
): Projection {
  const recommended = recommendQuant(hw, model, s.ctx);
  const activeQuant =
    quantSel === "auto" ? quantById(recommended ?? "q2") : quantById(quantSel);

  const modelGB = model.params * activeQuant.bpp;
  const kvGB =
    (model.kvMBper1k * (s.ctx / 1024) * (s.kvQuant ? 0.5 : 1) * (s.prune ? 0.75 : 1)) / 1024;
  const overheadGB = 0.55;
  const budget = hw.ram * 0.8;

  const gpuRoom = hw.vram > 0 ? hw.vram * 0.88 : 0;
  const maxOffload =
    hw.vram > 0 ? clamp((gpuRoom - kvGB - 0.35) / Math.max(modelGB, 0.01), 0, 1) : 0;
  const effOffload = s.offload > 0 ? Math.min(s.offload / 100, maxOffload) : 0;
  const offloadedGB = modelGB * effOffload;

  // ---- weight streaming (the Goldilocks dial) ----
  const disk = DISK[hw.storage];
  const streamFrac = clamp(s.stream, 0, 95) / 100;
  const ramModelFull = modelGB - offloadedGB; // the part that would live in RAM
  const hotSliceGB = Math.max(0.15, ramModelFull * 0.06); // embed + lm_head + a few layers stay hot
  const residentGB =
    streamFrac === 0 ? ramModelFull : Math.max(hotSliceGB, ramModelFull * (1 - streamFrac));
  const streamedGB = streamFrac === 0 ? 0 : ramModelFull - residentGB;

  const ramUsed = residentGB + kvGB + overheadGB;
  const fits = ramUsed <= budget;

  // smallest stream % that fits the budget — the Goldilocks spot
  const headroom = budget - kvGB - overheadGB;
  const sweet: number | null =
    ramModelFull <= headroom
      ? 0
      : hotSliceGB > headroom
        ? null
        : clamp(Math.ceil((1 - headroom / ramModelFull) * 100), 5, 95);

  let zone: Zone;
  if (!fits) zone = "over";
  else if (sweet !== null && sweet > 0) {
    const d = s.stream - sweet;
    zone = d <= 12 ? "sweet" : d <= 30 ? "coast" : "crawl";
  } else zone = s.stream <= 15 ? "fit" : s.stream <= 45 ? "coast" : "crawl";

  // ---- NAND wear model (read-heavy, write-averse) ----
  // The OS page cache absorbs re-reads; hotset pins frequent layers; prefetch keeps reads sequential.
  const pageCacheGB = hw.ram * 0.18 * (s.hotset ? 1.3 : 1);
  const cacheMiss =
    streamFrac === 0 ? 0 : clamp(1 - pageCacheGB / Math.max(streamedGB, 0.01), 0.06, 1);
  const perTokReadGB = streamedGB * cacheMiss * (s.hotset ? 0.55 : 1); // bytes re-read per token
  const waFactor = s.prefetch ? 1 : 1.55; // random 4K thrash vs sequential read-ahead
  const diskTps =
    streamedGB > 0.01 ? disk.seq / waFactor / Math.max(perTokReadGB, 1e-4) : Infinity;

  // ---- throughput ----
  const flopsPerTok = 2 * model.params; // GFLOP per token
  const threadRatio = clamp(s.threads / hw.threads, 0.2, 1.15);
  const threadFactor = 0.4 + 0.6 * Math.sqrt(Math.min(threadRatio, 1));

  const cpuCompute =
    (hw.threads * hw.ghz * 3.1 * 0.3 * threadFactor *
      (s.flash ? 1.08 : 1) *
      (s.spec && model.params <= 4 ? 1.18 : 1) *
      (s.affinity ? 1.05 : 1)) /
    flopsPerTok;
  const cpuBw =
    (bandwidth(hw, model.params) * (0.7 + 0.3 * Math.sqrt(threadRatio))) /
    activeQuant.bpp;
  const cpuTps = Math.min(cpuCompute, cpuBw) * (hw.storage === "emmc" && !s.mmap ? 0.82 : 1);

  let tps = cpuTps;
  if (effOffload > 0 && hw.vram > 0) {
    const gpuCompute = (hw.vram * 1.15 * 1000 * 0.42) / flopsPerTok;
    const gpuBw = (hw.vram * 30) / activeQuant.bpp;
    const gpuTps = Math.min(gpuCompute, gpuBw);
    tps = Math.max(gpuTps * Math.pow(effOffload, 0.85) + cpuTps * (1 - effOffload) * 0.4, cpuTps);
  }
  // streamed layers must be read from disk on every pass — the price of fitting
  const streamMult = 1 - streamFrac * (1 - disk.keep);
  tps *= streamMult;
  if (!fits) tps *= 0.35; // paging death-spiral
  // the disk itself is a hard ceiling once pages actually miss the cache
  const diskBound = streamedGB > 0.01 && diskTps < tps;
  if (streamedGB > 0.01) tps = Math.min(tps, diskTps);
  tps = clamp(tps, 0.4, 240);

  // ---- latency ----
  const ttft = Math.round(
    130 +
      s.ctx * 0.021 * (s.flash ? 0.62 : 1) +
      (hw.storage === "hdd" || hw.storage === "emmc" ? 380 : 0) +
      (effOffload > 0 ? -40 : 0) +
      streamFrac * disk.prefetch
  );

  // ---- NAND wear: reads don't burn TBW, writes do — so the engine avoids writes ----
  const diskReadsGBph = streamFrac === 0 ? 0 : perTokReadGB * tps * 3600; // while generating
  // inside budget: clean cached reads, only journal noise. over budget: cache evictions → swap writes
  const diskWritesGBph =
    streamFrac === 0 ? 0 : fits ? Math.min(0.12, diskReadsGBph * 0.0002) : diskReadsGBph * 0.3;
  let wear: Wear;
  if (streamFrac === 0) wear = "none";
  else if (diskWritesGBph < 0.4) wear = "light";
  else if (diskWritesGBph < 2.5) wear = "moderate";
  else wear = "heavy";
  const wearNote =
    wear === "none"
      ? "Streaming is off — the NAND is idle."
      : wear === "light"
        ? "Warm page cache absorbs re-reads; NAND writes stay near zero."
        : wear === "moderate"
          ? "Hot-layer residency would halve the re-reads and pull this down to light."
          : "Memory pressure is churning the page cache — pull the dial back toward the Goldilocks spot.";

  // ---- quality ----
  const quality = clamp(
    activeQuant.quality +
      model.resilience -
      (s.prune ? 1.2 : 0) -
      (s.spec ? 0.4 : 0) -
      (s.ctx < 1024 ? 1.4 : 0),
    55,
    99.7
  );

  // ---- warnings & decisions ----
  const warnings: string[] = [];
  if (!fits)
    warnings.push(
      sweet === null
        ? `Needs ${fmtGB(ramUsed)} vs a ${fmtGB(budget)} budget, and even full streaming can't rescue it here.`
        : `Needs ${fmtGB(ramUsed)} but the budget is ${fmtGB(budget)} — slide the streaming dial to ${sweet}%+ and the rest pages in from disk.`
    );
  if (s.offload > 0 && hw.vram > 0 && maxOffload <= 0)
    warnings.push("VRAM is too small for any layers — offload disabled by the engine.");
  if (s.threads > hw.threads * 1.25)
    warnings.push("Threads oversubscribed beyond physical capacity — expect contention.");
  if (recommended === null && sweet === null)
    warnings.push(`${model.name} cannot fit this machine even at Q2_K fully streamed. Choose a smaller model.`);
  if (zone === "crawl" && sweet !== null)
    warnings.push(
      `Dial is past the Goldilocks spot (${sweet}%) — you're paying disk speed for RAM you don't need to free.`
    );
  if (diskBound)
    warnings.push(
      `Decode is disk-bound — the ${disk.name} is the ceiling now. ${
        s.hotset && s.prefetch
          ? "Read-ahead + hot layers are softening it."
          : "Enable hot-layer residency and read-ahead bursts."
      }`
    );
  if (wear === "heavy")
    warnings.push(
      "Estimated NAND writes are high — the page cache is churning. Staying inside the RAM budget keeps writes near zero."
    );

  const decisions: string[] = [];
  decisions.push(
    `Quantization pinned to ${activeQuant.label} → weights occupy ${fmtGB(modelGB)}${
      quantSel === "auto" ? " (auto-selected for this RAM)" : ""
    }`
  );
  if (s.mmap) decisions.push("mmap weight streaming — only hot pages ever touch RAM");
  if (streamFrac > 0)
    decisions.push(
      `Weight streaming at ${Math.round(streamFrac * 100)}% — ${fmtGB(streamedGB)} never loads into RAM, it's paged from the ${disk.name} as each token needs it`
    );
  else if (sweet !== null && sweet > 0)
    decisions.push(`Fits only with streaming ≥ ${sweet}% — the dial can rescue this config`);
  if (s.hotset && streamFrac > 0)
    decisions.push("Hot-layer residency — frequent layers get pinned after the first pass, re-reads −45%");
  if (s.prefetch && streamFrac > 0)
    decisions.push(`Read-ahead bursts — sequential ${disk.name} sweeps instead of random 4K thrash`);
  if (streamFrac > 0 && fits)
    decisions.push("Inside budget → the page cache never evicts → NAND writes stay near zero");
  if (s.kvQuant) decisions.push(`KV cache stored as Q8_0 → saves ${fmtGB(kvGB)}` );
  if (s.flash) decisions.push("Flash-attention kernels cut context prefill by ~38%");
  if (s.spec && model.params <= 4) decisions.push("Speculative draft decoding → +18% tokens/s");
  if (s.affinity) decisions.push("Thread affinity locks workers to physical cores");
  if (s.prune) decisions.push("Sliding-window pruning trims 25% of KV pressure");
  if (effOffload > 0)
    decisions.push(
      `${Math.round(effOffload * 100)}% of layers parked on ${hw.gpuName} (${fmtGB(offloadedGB)})`
    );

  return {
    activeQuant,
    recommended,
    modelGB,
    residentGB,
    streamedGB,
    sweet,
    zone,
    kvGB,
    overheadGB,
    offloadedGB,
    ramUsed,
    budget,
    fits,
    tps,
    ttft,
    ctx: s.ctx,
    quality,
    diskReadsGBph,
    diskWritesGBph,
    diskBound,
    wear,
    wearNote,
    warnings,
    decisions,
  };
}

/* Adaptive auto-tune: base settings + streaming rescue when the model is over budget */
export function autoTune(hw: Hardware, model: ModelSpec): Settings {
  const s = autoSettings(hw, model);
  const p = project(hw, model, "auto", s);
  if (!p.fits && p.sweet !== null) {
    s.stream = p.sweet;
    s.hotset = true; // streaming engaged → pin frequent layers to spare the disk
  }
  return s;
}

/* Lightweight per-model preview for library cards */
export function modelPreview(hw: Hardware, model: ModelSpec) {
  const rec = recommendQuant(hw, model, hw.ram <= 6 ? 1024 : 4096);
  const s = autoSettings(hw, model);
  if (!rec) return { fits: false, sizeGB: model.params * 0.34, tps: 0, quant: "Q2_K+" };
  const p = project(hw, model, rec, s);
  return {
    fits: p.fits,
    sizeGB: p.modelGB,
    tps: p.tps,
    quant: quantById(rec).label,
  };
}

/* ------------------------------------------------------------------ */
/*  Persistence helpers                                                */
/* ------------------------------------------------------------------ */

export function loadLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as T) };
  } catch {
    return fallback;
  }
}

export function loadLSArr<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export function saveLS(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — non-fatal */
  }
}
