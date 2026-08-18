import { useEffect, useRef, useState, type ReactNode } from "react";

/* ---------------- inline icons ---------------- */

const paths: Record<string, ReactNode> = {
  feather: (
    <>
      <path d="M20.2 4.2c-7.4 1-12.4 5.3-13.9 12L4.5 21.5l1.8-1.3C13.4 21.6 19.4 16 20.2 4.2z" />
      <path d="M6.3 19.7C9.7 12.4 13.6 8.6 18.3 6.2" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="10" y="10" width="4" height="4" />
      <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
    </>
  ),
  ram: (
    <>
      <rect x="2.5" y="7" width="19" height="9" rx="1.5" />
      <path d="M6.5 16v2.5M11 16v2.5M15.5 16v2.5M20 16v2.5M6 10.5v2M9.5 10.5v2M13 10.5v2M16.5 10.5v2" />
    </>
  ),
  gpu: (
    <>
      <rect x="2.5" y="6" width="19" height="11" rx="2" />
      <circle cx="9" cy="11.5" r="2.6" />
      <path d="M15 9h4M15 12h4M5 20v-3M19 20v-3" />
    </>
  ),
  disk: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="12" cy="12" r="3.4" />
      <circle cx="12" cy="12" r="0.6" />
      <path d="M17.6 16.4l1.4 1.1" />
    </>
  ),
  play: <path d="M7 4.5l13 7.5-13 7.5z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1.5" />,
  zap: <path d="M13 2L4.5 13.5H11L9.5 22 19 10h-6.5z" />,
  gauge: (
    <>
      <path d="M4 14a8 8 0 1 1 16 0" />
      <path d="M12 14l3.5-4.5" />
      <path d="M2.5 18.5h19" />
    </>
  ),
  save: (
    <>
      <path d="M5 3h11l3 3v15H5z" />
      <path d="M8 3v5h7V3M8 13h8v8H8z" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13.5h9l1-13.5" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  load: (
    <>
      <path d="M12 3v11M7.5 9.5L12 14l4.5-4.5" />
      <path d="M4 17v3h16v-3" />
    </>
  ),
  terminal: (
    <>
      <rect x="2.5" y="4" width="19" height="16" rx="2" />
      <path d="M6.5 9l4 3-4 3M12.5 15.5h5" />
    </>
  ),
  check: <path d="M4.5 12.5l5 5L19.5 7" />,
  warn: (
    <>
      <path d="M12 3.5L22 20H2z" />
      <path d="M12 10v4.5M12 17.2v.3" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6L6 18" />,
  flag: (
    <>
      <path d="M5 21V4" />
      <path d="M5 4c4-2.2 7 2 11.5 0v9c-4.5 2-7.5-2.2-11.5 0" />
    </>
  ),
  send: <path d="M3.5 11.5L20.5 4l-4 16.5-4.5-6.5zM12 14l8.5-10" />,
  broom: (
    <>
      <path d="M14 3l7 7M11 6l7 7" />
      <path d="M3 21c1-5 4-8 8-11l3 3c-3 4-6 7-11 8z" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.3-5.6" />
      <path d="M20 3v5h-5" />
    </>
  ),
  thermo: (
    <>
      <path d="M10 4a2 2 0 1 1 4 0v9.3a4.5 4.5 0 1 1-4 0z" />
      <path d="M12 9v7" />
    </>
  ),
  layers: (
    <>
      <path d="M12 3l9 5-9 5-9-5z" />
      <path d="M3 13l9 5 9-5M3 17.5l9 5 9-5" opacity="0.55" />
    </>
  ),
  download: (
    <>
      <path d="M12 3.5V15m0 0l-4.5-4.5M12 15l4.5-4.5" />
      <path d="M4.5 19.5h15" />
    </>
  ),
  cloud: (
    <path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.6a4.2 4.2 0 0 1-.9 8.4H7z" />
  ),
  db: (
    <>
      <ellipse cx="12" cy="5.5" rx="7" ry="2.8" />
      <path d="M5 5.5v13c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-13" />
      <path d="M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8" />
    </>
  ),
  wallet: (
    <>
      <path d="M20.5 12.5h-4a2 2 0 0 0 0 4h4" />
      <path d="M20.5 8v9.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z" />
    </>
  ),
  server: (
    <>
      <rect x="4" y="4.5" width="16" height="6" rx="1.5" />
      <rect x="4" y="13.5" width="16" height="6" rx="1.5" />
      <path d="M7.5 7.5h.01M7.5 16.5h.01" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M5.5 14.5h-.75A1.75 1.75 0 0 1 3 12.75V4.75A1.75 1.75 0 0 1 4.75 3h7.95c.97 0 1.75.78 1.75 1.75V5.5" />
    </>
  ),
  external: (
    <>
      <path d="M14 4.5h5.5V10M19.5 4.5L11 13" />
      <path d="M18 13.5v4A2.5 2.5 0 0 1 15.5 20h-9A2.5 2.5 0 0 1 4 17.5v-9A2.5 2.5 0 0 1 6.5 6h4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  coin: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15 9.2c-.6-1-1.7-1.6-3-1.6-1.8 0-3 1-3 2.3 0 2.9 6 1.6 6 4.4 0 1.3-1.2 2.3-3 2.3-1.3 0-2.4-.6-3-1.6M12 5.8v1.8M12 16.4v1.8" />
    </>
  ),
};

export function Ic({
  name,
  size = 16,
  className = "",
  strokeWidth = 1.7,
}: {
  name: keyof typeof paths | string;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {paths[name]}
    </svg>
  );
}

/* ---------------- LED ---------------- */

export function Led({
  tone = "dim",
  pulse = false,
}: {
  tone?: "teal" | "amber" | "coral" | "dim";
  pulse?: boolean;
}) {
  return <span className={`led led-${tone}${pulse ? " led-pulse" : ""}`} />;
}

/* ---------------- meter bar ---------------- */

export function Meter({
  value,
  max,
  tone = "amber",
  marker,
  className = "",
}: {
  value: number;
  max: number;
  tone?: "amber" | "teal" | "coral" | "sky";
  marker?: number; // position of budget marker 0..1
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(max, 0.001)) * 100));
  const toneBg: Record<string, string> = {
    amber: "linear-gradient(90deg,#8a5c00,#ffb224)",
    teal: "linear-gradient(90deg,#0c5c43,#3ad6a5)",
    coral: "linear-gradient(90deg,#7e2626,#ff6b6b)",
    sky: "linear-gradient(90deg,#1f4d7e,#5fb2ff)",
  };
  return (
    <div className={`relative h-2 rounded-full bg-[#1a2532] border border-line overflow-hidden ${className}`}>
      <div
        className="h-full rounded-full transition-all duration-700 ease-out"
        style={{ width: `${pct}%`, background: toneBg[tone] }}
      />
      {marker !== undefined && (
        <div
          className="absolute top-[-2px] bottom-[-2px] w-[2px] bg-fog/70"
          style={{ left: `${Math.min(marker * 100, 100)}%` }}
        />
      )}
    </div>
  );
}

/* ---------------- sparkline ---------------- */

export function Spark({
  data,
  color = "#3ad6a5",
  height = 44,
  maxHint,
}: {
  data: number[];
  color?: string;
  height?: number;
  maxHint?: number;
}) {
  const w = 220;
  const max = Math.max(maxHint ?? 0, ...data, 1);
  const pts = data.map((v, i) => {
    const x = data.length > 1 ? (i / (data.length - 1)) * w : 0;
    const y = height - 4 - (v / max) * (height - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = pts.join(" ");
  const area = data.length > 1 ? `M0,${height} L${line.replace(/ /g, " L")} L${w},${height} Z` : "";
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="w-full block" style={{ height }}>
      {area && <path d={area} fill={color} opacity={0.09} />}
      {data.length > 1 && (
        <polyline points={line} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
      )}
      {data.length > 0 && (
        <circle
          cx={data.length > 1 ? w : 0}
          cy={height - 4 - (data[data.length - 1] / max) * (height - 10)}
          r={2.6}
          fill={color}
        />
      )}
    </svg>
  );
}

/* ---------------- toggle row ---------------- */

export function ToggleRow({
  label,
  desc,
  on,
  onChange,
  tag,
}: {
  label: string;
  desc: string;
  on: boolean;
  onChange: (v: boolean) => void;
  tag?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className={`w-full text-left flex items-center gap-3 rounded-[10px] border px-3 py-2.5 transition-all duration-200 group ${
        on
          ? "border-amber/40 bg-amber/[0.05] hover:bg-amber/[0.08]"
          : "border-line bg-raise/40 hover:border-line2"
      }`}
    >
      <span className={`tgl ${on ? "on" : ""}`} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span
            className={`font-display text-[0.78rem] font-semibold tracking-wide ${
              on ? "text-fog" : "text-dim"
            }`}
          >
            {label}
          </span>
          {tag && (
            <span className="chip text-[0.56rem] px-1.5 py-0.5 text-teal border-teal/40">{tag}</span>
          )}
        </span>
        <span className="block text-[0.66rem] text-faint leading-snug mt-0.5">{desc}</span>
      </span>
    </button>
  );
}

/* ---------------- slider row ---------------- */

export function SliderRow({
  label,
  display,
  value,
  min,
  max,
  step = 1,
  onChange,
  disabled = false,
  hint,
}: {
  label: string;
  display: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <div className={disabled ? "opacity-60" : ""}>
      <div className="flex items-baseline justify-between mb-1">
        <span className="font-display text-[0.72rem] font-semibold tracking-wider uppercase text-dim">
          {label}
        </span>
        <span className="font-mono text-[0.78rem] text-amber2">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ "--fill": `${fill}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <div className="text-[0.62rem] text-faint -mt-0.5">{hint}</div>}
    </div>
  );
}

/* ---------------- animated number ---------------- */

export function useAnimatedNumber(target: number, duration = 550): number {
  const [shown, setShown] = useState(target);
  const fromRef = useRef(target);
  useEffect(() => {
    const from = fromRef.current;
    if (from === target) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(from + (target - from) * eased);
      if (k < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      fromRef.current = target;
    };
  }, [target, duration]);
  return shown;
}

/* ---------------- scroll reveal ---------------- */

export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            obs.unobserve(e.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return ref;
}

export function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className={`reveal ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/* ---------------- toasts ---------------- */

export interface Toast {
  id: number;
  msg: string;
  tone: "ok" | "warn" | "err";
}

export function Toasts({ items, onDismiss }: { items: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-[320px]">
      {items.map((t) => (
        <div
          key={t.id}
          className={`toast-in panel rounded-[10px] flex items-center gap-2.5 px-3.5 py-2.5 text-[0.76rem] cursor-pointer border-l-2 ${
            t.tone === "ok"
              ? "border-l-teal"
              : t.tone === "warn"
                ? "border-l-amber"
                : "border-l-coral"
          }`}
          onClick={() => onDismiss(t.id)}
        >
          <Ic
            name={t.tone === "ok" ? "check" : "warn"}
            size={15}
            className={t.tone === "ok" ? "text-teal" : t.tone === "warn" ? "text-amber" : "text-coral"}
          />
          <span className="text-fog/90 leading-snug">{t.msg}</span>
        </div>
      ))}
    </div>
  );
}
