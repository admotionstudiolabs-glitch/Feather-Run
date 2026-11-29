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
  isa?: "x86_64" | "arm64"; // AVX2 vs NEON dot-product kernels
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
  task: TaskMode; // current workload profile
  lora: string; // adapter id or "none"
}

export type Zone = "fit" | "sweet" | "coast" | "crawl" | "over";
export type Wear = "none" | "light" | "moderate" | "heavy";

/* Task profiles: which layers deserve to live in RAM for each kind of work.
   Attention-heavy tasks keep early attention layers hot and let late
   "general knowledge" layers stream from disk — the model barely consults them. */
export type TaskMode = "chat" | "coding" | "writing" | "math";
export interface TaskProfile {
  id: TaskMode;
  label: string;
  icon: string;
  hot: "auto" | "attention" | "middle" | "balanced";
  hotLabel: string;
  ctxHint: number;
  streamPenalty: number; // quality cost of streamed layers under this profile
  qualityBonus: number;
  desc: string;
}

export interface LoraAdapter {
  id: string;
  label: string;
  task: TaskMode;
  sizeMB: number;
  boost: number; // quality points
  desc: string;
}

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
  loraGB: number;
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

export const TASKS: TaskProfile[] = [
  {
    id: "chat",
    label: "Chat",
    icon: "chat",
    hot: "auto",
    hotLabel: "capas frecuentes (auto)",
    ctxHint: 2048,
    streamPenalty: 1,
    qualityBonus: 0,
    desc: "Respuesta rápida y contexto corto — velocidad pura.",
  },
  {
    id: "coding",
    label: "Coding",
    icon: "code",
    hot: "attention",
    hotLabel: "atención temprana + MLP medio",
    ctxHint: 8192,
    streamPenalty: 0.4,
    qualityBonus: 0.5,
    desc: "Contexto amplio; la sintaxis vive en RAM, la cultura general espera en disco.",
  },
  {
    id: "writing",
    label: "Escritura",
    icon: "pen",
    hot: "middle",
    hotLabel: "capas medias de estilo",
    ctxHint: 4096,
    streamPenalty: 0.8,
    qualityBonus: 0.4,
    desc: "Estilo y coherencia residentes; contexto medio para prosa larga.",
  },
  {
    id: "math",
    label: "Matemáticas",
    icon: "sigma",
    hot: "balanced",
    hotLabel: "perfil balanceado",
    ctxHint: 2048,
    streamPenalty: 0.9,
    qualityBonus: 0,
    desc: "Razonamiento paso a paso — prioriza cómputo sobre contexto.",
  },
];

export const LORAS: LoraAdapter[] = [
  { id: "coding", label: "LoRA Coding", task: "coding", sizeMB: 148, boost: 2.2, desc: "sintaxis y estructura lógica" },
  { id: "writing", label: "LoRA Escritura", task: "writing", sizeMB: 176, boost: 1.8, desc: "prosa, tono y creatividad" },
  { id: "math", label: "LoRA Matemáticas", task: "math", sizeMB: 132, boost: 2.6, desc: "cálculo y deducción formal" },
  { id: "chat", label: "LoRA Chat", task: "chat", sizeMB: 96, boost: 1.2, desc: "conversación general" },
];

export function taskById(id: TaskMode): TaskProfile {
  return TASKS.find((t) => t.id === id) ?? TASKS[0];
}

/* Reales, públicos y curados en Hugging Face (todos sirven GGUF listos para llama.cpp) */
export const MODEL_REPOS: Record<string, string> = {
  qwen05: "Qwen/Qwen2.5-0.5B-Instruct-GGUF",
  tinyllama: "TheBloke/TinyLlama-1.1B-Chat-v1.0-GGUF",
  llama1b: "bartowski/Llama-3.2-1B-Instruct-GGUF",
  gemma2b: "bartowski/gemma-2-2b-it-GGUF",
  qwen3b: "Qwen/Qwen2.5-3B-Instruct-GGUF",
  llama3b: "bartowski/Llama-3.2-3B-Instruct-GGUF",
  phi35: "bartowski/Phi-3.5-mini-instruct-GGUF",
  mistral7b: "TheBloke/Mistral-7B-Instruct-v0.2-GGUF",
  llama8b: "bartowski/Meta-Llama-3.1-8B-Instruct-GGUF",
};

export const hfRepoUrl = (modelId: string) => `https://huggingface.co/${MODEL_REPOS[modelId] ?? ""}`;
export const hfTreeUrl = (modelId: string) =>
  `https://huggingface.co/api/models/${MODEL_REPOS[modelId] ?? ""}/tree/main`;
export const hfFileUrl = (modelId: string, path: string) =>
  `https://huggingface.co/${MODEL_REPOS[modelId] ?? ""}/resolve/main/${path}`;

export const MODELS: ModelSpec[] = [
  {
    id: "qwen05",
    name: "Qwen2.5 0.5B",
    family: "Qwen",
    params: 0.5,
    kvMBper1k: 24,
    tag: "peso pluma",
    resilience: 0.6,
    desc: "Corre en una patata. Sorprendentemente conversador para sus 300 MB.",
  },
  {
    id: "tinyllama",
    name: "TinyLlama 1.1B",
    family: "Llama",
    params: 1.1,
    kvMBper1k: 45,
    tag: "chat inicial",
    resilience: 0.2,
    desc: "El clásico primer modelo local. Ligero y agradecido.",
  },
  {
    id: "llama1b",
    name: "Llama 3.2 1B",
    family: "Llama",
    params: 1.24,
    kvMBper1k: 66,
    tag: "chat",
    resilience: 1.2,
    desc: "El modelo oficial más pequeño de Meta — afilado para su tamaño.",
  },
  {
    id: "gemma2b",
    name: "Gemma 2 2B",
    family: "Gemma",
    params: 2.6,
    kvMBper1k: 106,
    tag: "instruct",
    resilience: 0.8,
    desc: "El instruction-tuner compacto de Google con buenas barandillas de seguridad.",
  },
  {
    id: "qwen3b",
    name: "Qwen2.5 3B",
    family: "Qwen",
    params: 3.1,
    kvMBper1k: 100,
    tag: "todoterreno",
    resilience: 1.0,
    desc: "Generalista con pegada; multilingüe y bueno en código.",
  },
  {
    id: "llama3b",
    name: "Llama 3.2 3B",
    family: "Llama",
    params: 3.2,
    kvMBper1k: 115,
    tag: "chat",
    resilience: 1.4,
    desc: "El punto dulce entre calidad y huella para máquinas de 16 GB.",
  },
  {
    id: "phi35",
    name: "Phi-3.5 Mini",
    family: "Phi",
    params: 3.8,
    kvMBper1k: 128,
    tag: "razonamiento",
    resilience: 1.2,
    desc: "El razonador entrenado con libros de texto de Microsoft. Piensa por encima de su peso.",
  },
  {
    id: "mistral7b",
    name: "Mistral 7B",
    family: "Mistral",
    params: 7.2,
    kvMBper1k: 131,
    tag: "general",
    resilience: 0.6,
    desc: "El caballo de batalla. Necesita RAM de verdad — o una GPU donde apoyarse.",
  },
  {
    id: "llama8b",
    name: "Llama 3.1 8B",
    family: "Llama",
    params: 8.0,
    kvMBper1k: 131,
    tag: "buque insignia",
    resilience: 1.0,
    desc: "El modelo más grande que vale la pena intentar en hardware de consumo.",
  },
];

export const PRESETS: Hardware[] = [
  {
    id: "netbook",
    name: "Clase netbook",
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
    name: "Portátil de oficina",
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
    name: "Mini-PC creator",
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
    name: "PC gamer",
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
  "sondeando CPUID … x86_64, AVX2 ✓, F16C ✓",
  "contando hilos lógicos …",
  "leyendo tabla de memoria SMBIOS …",
  "comprobando apertura de VRAM …",
  "midiendo ancho de banda de memoria (triad) …",
  "probando profundidad de cola del almacenamiento …",
  "estimando FLOPs sostenidos …",
  "huella de hardware completa",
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
    task: "chat",
    lora: "none",
  };
}

/* Task switch: retune context/spec, hot-swap the matching LoRA, and if the new
   context blows the budget, slide the streaming dial to the Goldilocks spot. */
export function applyTaskProfile(
  s: Settings,
  hw: Hardware,
  model: ModelSpec,
  task: TaskMode,
  quantSel: string
): Settings {
  const t = taskById(task);
  const next: Settings = {
    ...s,
    task,
    lora: task, // hot-swap to the matching expert adapter
    hotset: true, // predictive paging only works if hot layers get pinned
    ctx: clamp(t.ctxHint, 512, hw.ram <= 8 ? 4096 : 16384),
    spec: (task === "chat" || task === "writing") && model.params <= 4 && hw.threads >= 4,
  };
  const p = project(hw, model, quantSel, next);
  if (!p.fits && p.sweet !== null) next.stream = p.sweet;
  return next;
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

  const t = taskById(s.task ?? "chat");
  const lora = s.lora && s.lora !== "none" ? LORAS.find((l) => l.id === s.lora) ?? null : null;
  const loraGB = lora ? lora.sizeMB / 1024 : 0;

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

  const ramUsed = residentGB + kvGB + overheadGB + loraGB;
  const fits = ramUsed <= budget;

  // smallest stream % that fits the budget — the Goldilocks spot
  const headroom = budget - kvGB - overheadGB - loraGB;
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
  // a hot profile aligned with the task pins exactly the layers this workload consults
  const alignedHot = t.hot !== "auto";
  const hotFactor = s.hotset ? (alignedHot ? 0.42 : 0.55) : 1;
  const perTokReadGB = streamedGB * cacheMiss * hotFactor; // bytes re-read per token
  const waFactor = s.prefetch ? 1 : 1.55; // random 4K thrash vs sequential read-ahead
  const diskTps =
    streamedGB > 0.01 ? disk.seq / waFactor / Math.max(perTokReadGB, 1e-4) : Infinity;

  // ---- throughput ----
  const flopsPerTok = 2 * model.params; // GFLOP per token
  const threadRatio = clamp(s.threads / hw.threads, 0.2, 1.15);
  const threadFactor = 0.4 + 0.6 * Math.sqrt(Math.min(threadRatio, 1));

  const isaFactor = hw.isa === "arm64" ? 0.94 : 1; // NEON dotprod trails AVX2 slightly
  const cpuCompute =
    (hw.threads * hw.ghz * 3.1 * 0.3 * threadFactor * isaFactor *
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
      ? "El streaming está apagado — la NAND descansa."
      : wear === "light"
        ? "La caché de páginas absorbe las re-lecturas; las escrituras NAND rozan el cero."
        : wear === "moderate"
          ? "La residencia de capas calientes reduciría las re-lecturas a la mitad y esto bajaría a ligero."
          : "La presión de memoria está batiendo la caché de páginas — acerca el dial al punto Ricitos.";

  // ---- quality ----
  const quality = clamp(
    activeQuant.quality +
      model.resilience +
      (lora ? lora.boost : 0) +
      t.qualityBonus -
      (s.prune ? 1.2 : 0) -
      (s.spec ? 0.4 : 0) -
      (s.ctx < 1024 ? 1.4 : 0) -
      streamFrac * 2.5 * t.streamPenalty,
    55,
    99.9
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
    warnings.push("La VRAM no alcanza para ninguna capa — el motor desactivó el offload.");
  if (s.threads > hw.threads * 1.25)
    warnings.push("Hilos sobresuscritos por encima de la capacidad física — espera contención.");
  if (recommended === null && sweet === null)
    warnings.push(`${model.name} no cabe en esta máquina ni en Q2_K totalmente streameado. Elige un modelo menor.`);
  if (zone === "crawl" && sweet !== null)
    warnings.push(
      `El dial pasó el punto Ricitos (${sweet}%) — estás pagando velocidad de disco por RAM que no necesitas liberar.`
    );
  if (diskBound)
    warnings.push(
      `La decodificación está limitada por el disco — el ${disk.name} es ahora el techo. ${
        s.hotset && s.prefetch
          ? "La lectura anticipada + capas calientes lo están suavizando."
          : "Activa la residencia de capas calientes y las ráfagas de lectura anticipada."
      }`
    );
  if (wear === "heavy")
    warnings.push(
      "Las escrituras NAND estimadas son altas — la caché de páginas está batiéndose. Mantente dentro del presupuesto de RAM y las escrituras rozan el cero."
    );
  if (lora && model.params > 4)
    warnings.push(
      "El adaptador funciona, pero el combo ideal es base ≤ 3B 100% residente + LoRA: todo en RAM, sin streaming."
    );

  const decisions: string[] = [];
  decisions.push(
    `Cuantización fijada en ${activeQuant.label} → los pesos ocupan ${fmtGB(modelGB)}${
      quantSel === "auto" ? " (autoelegida para esta RAM)" : ""
    }`
  );
  decisions.push(
    `Perfil de tarea «${t.label}» — ${t.hotLabel} residentes; lo que apenas se consulta se queda en disco`
  );
  if (lora)
    decisions.push(
      `Adaptador ${lora.label} inyectado → +${lora.boost} pts de calidad por ${lora.sizeMB} MB de RAM (swap en caliente, sin reiniciar)`
    );
  if (s.mmap) decisions.push("Pesos mapeados con mmap — solo las páginas calientes tocan la RAM");
  if (streamFrac > 0)
    decisions.push(
      `Streaming de pesos al ${Math.round(streamFrac * 100)}% — ${fmtGB(streamedGB)} nunca carga en RAM, se pagina del ${disk.name} cuando cada token lo necesita`
    );
  else if (sweet !== null && sweet > 0)
    decisions.push(`Solo cabe con streaming ≥ ${sweet}% — el dial puede rescatar esta config`);
  if (s.hotset && streamFrac > 0)
    decisions.push(
      alignedHot
        ? `Residencia de capas calientes alineada al perfil «${t.label}» → re-lecturas −58%`
        : "Residencia de capas calientes — las frecuentes se fijan tras el primer pase, re-lecturas −45%"
    );
  if (s.prefetch && streamFrac > 0)
    decisions.push(`Ráfagas de lectura anticipada — barridos secuenciales del ${disk.name} en vez de thrash 4K aleatorio`);
  if (streamFrac > 0 && fits)
    decisions.push("Dentro del presupuesto → la caché de páginas nunca desaloja → escrituras NAND ≈ 0");
  if (s.kvQuant) decisions.push(`Caché KV guardada en Q8_0 → ahorra ${fmtGB(kvGB)}`);
  if (s.flash) decisions.push("Kernels de flash-attention recortan el prefill de contexto ~38%");
  if (s.spec && model.params <= 4) decisions.push("Decodificación especulativa con borrador → +18% tokens/s");
  if (s.affinity) decisions.push("Afinidad de hilos ancla los workers a núcleos físicos");
  if (s.prune) decisions.push("La poda deslizante recorta un 25% de la presión de KV");
  if (effOffload > 0)
    decisions.push(
      `${Math.round(effOffload * 100)}% de las capas aparcadas en ${hw.gpuName} (${fmtGB(offloadedGB)})`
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
    loraGB,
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
