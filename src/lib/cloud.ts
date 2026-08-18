/* ============================================================
   FeatherRun — capa de nube efímera y persistencia.

   Toda la UI consume la interfaz `CloudRepo`. Hoy la implementa
   `LocalCloudRepo` (localStorage); para producción basta con
   escribir un adapter que cumpla la misma interfaz contra
   Supabase / Postgres / Neon — la UI no se toca.
   ============================================================ */

import { loadLS, loadLSArr, saveLS } from "./engine";

/* ---------------- esquema de datos (listo para SQL) ---------------- */

export interface UserRow {
  id: string;
  email: string;
  balance_cents: number;
  created_at: number;
}

export interface NodeSpec {
  id: string;
  name: string;
  cpu: string;
  ramGB: number;
  gpu: string;
  vramGB: number;
  pricePerHour: number; // USD
  baselineTps: number; // tok/s de referencia para un modelo de ~1B
}

export interface SessionRow {
  id: string;
  userId: string;
  nodeId: string;
  modelId: string;
  quant: string;
  startedAt: number;
  endedAt: number | null;
  seconds: number;
  costCents: number;
  status: "running" | "stopped" | "purged";
}

export interface InvoiceRow {
  id: string;
  ts: number;
  cents: number; // negativo = cargo, positivo = recarga
  kind: "usage" | "topup";
  note: string;
}

export interface DbConfig {
  provider: "local" | "supabase" | "postgres" | "neon";
  connString: string;
  savedAt: number;
}

export interface CloudRepo {
  listSessions(): SessionRow[];
  upsertSession(s: SessionRow): void;
  purgeSession(id: string): void; // al parar: se borra, no queda rastro local
  listInvoices(): InvoiceRow[];
  addInvoice(i: InvoiceRow): void;
  getBalanceCents(): number;
  setBalanceCents(n: number): void;
  getDbConfig(): DbConfig;
  setDbConfig(c: DbConfig): void;
}

/* ---------------- implementación local (intercambiable) ---------------- */

const K = {
  sessions: "featherrun.cloud.sessions",
  invoices: "featherrun.cloud.invoices",
  balance: "featherrun.cloud.balance",
  db: "featherrun.cloud.dbconfig",
};

export class LocalCloudRepo implements CloudRepo {
  listSessions(): SessionRow[] {
    return loadLSArr<SessionRow>(K.sessions);
  }
  upsertSession(s: SessionRow): void {
    const list = this.listSessions().filter((x) => x.id !== s.id);
    saveLS(K.sessions, [...list, s].slice(-30));
  }
  purgeSession(id: string): void {
    saveLS(
      K.sessions,
      this.listSessions().filter((x) => x.id !== id)
    );
  }
  listInvoices(): InvoiceRow[] {
    return loadLSArr<InvoiceRow>(K.invoices);
  }
  addInvoice(i: InvoiceRow): void {
    saveLS(K.invoices, [...this.listInvoices(), i].slice(-40));
  }
  getBalanceCents(): number {
    return loadLS<number>(K.balance, 500);
  }
  setBalanceCents(n: number): void {
    saveLS(K.balance, n);
  }
  getDbConfig(): DbConfig {
    return loadLS<DbConfig>(K.db, { provider: "local", connString: "", savedAt: 0 });
  }
  setDbConfig(c: DbConfig): void {
    saveLS(K.db, c);
  }
}

export const repo: CloudRepo = new LocalCloudRepo();

/* ---------------- catálogo de nodos ---------------- */

export const CLOUD_NODES: NodeSpec[] = [
  {
    id: "eco-cpu",
    name: "Económico CPU",
    cpu: "4 vCPU",
    ramGB: 8,
    gpu: "—",
    vramGB: 0,
    pricePerHour: 0.12,
    baselineTps: 14,
  },
  {
    id: "rtx-ada",
    name: "GPU RTX 4000 Ada",
    cpu: "8 vCPU",
    ramGB: 32,
    gpu: "RTX 4000 Ada",
    vramGB: 20,
    pricePerHour: 0.44,
    baselineTps: 68,
  },
  {
    id: "a10g",
    name: "GPU A10G",
    cpu: "8 vCPU",
    ramGB: 32,
    gpu: "NVIDIA A10G",
    vramGB: 24,
    pricePerHour: 0.78,
    baselineTps: 92,
  },
];

export function nodeById(id: string): NodeSpec {
  return CLOUD_NODES.find((n) => n.id === id) ?? CLOUD_NODES[0];
}

/* tok/s estimado del nodo para un modelo de `params` B */
export function nodeTps(node: NodeSpec, params: number): number {
  return Math.max(4, Math.round(node.baselineTps / Math.sqrt(params)));
}

/* ---------------- facturación ---------------- */

export const fmtUSD = (cents: number) =>
  `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;

export const costCentsFor = (node: NodeSpec, seconds: number) =>
  Math.round((node.pricePerHour / 3600) * seconds * 100);

export const fmtClock = (totalSec: number) => {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

/* ---------------- ciclo de vida del nodo ---------------- */

export const BOOT_STEPS = [
  "creando contenedor efímero…",
  "asignando acelerador…",
  "pesos desde la caché del nodo…",
  "llama-server escuchando :8080",
];

export const TEARDOWN_STEPS = [
  "drenando sesión…",
  "destruyendo contenedor…",
  "purgando pesos y KV del nodo…",
];

/* ---------------- esquema SQL de referencia ---------------- */

export const SCHEMA_SQL = `-- FeatherRun · esquema listo para Postgres / Supabase
create table users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  balance_cents int not null default 0,
  created_at timestamptz default now()
);
create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id),
  node_id text not null,
  model_id text not null,
  quant text not null,
  started_at timestamptz default now(),
  ended_at timestamptz,
  seconds int default 0,
  cost_cents int default 0,
  status text check (status in ('running','stopped','purged'))
);
create table invoices (
  id uuid primary key default gen_random_uuid(),
  ts timestamptz default now(),
  cents int not null,
  kind text check (kind in ('usage','topup')),
  note text
);
create index on sessions (user_id, started_at desc);`;

/* Adapters de referencia: cada uno implementa CloudRepo contra su SDK */
export const ADAPTERS = [
  { id: "supabase", label: "Supabase", hint: "supabase.createClient(URL, KEY) → repositorio con RLS por usuario" },
  { id: "postgres", label: "Postgres", hint: "pg Pool + el SCHEMA_SQL de arriba, transacciones para saldo" },
  { id: "neon", label: "Neon", hint: "serverless Postgres, ideal para lambdas de provisionado" },
] as const;
