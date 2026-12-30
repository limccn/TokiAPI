// 可识别的供应商 Brand Icon 组件（零外链失败、深浅色自适应、含默认兜底图标）。
import { Cloud, Cpu, Globe, Server } from "lucide-react";
import { inferVendorKey } from "../vendor-key";

export { inferVendorKey };

export interface VendorIconProps {
  vendor?: string | null;
  preset?: string | null;
  baseUrl?: string | null;
  type?: string | null;
  size?: "sm" | "md";
}

interface BrandBadgeSpec {
  bg: string;
  fg: string;
  svg?: () => React.ReactNode;
}

const DEFAULT_BRAND_SPEC: BrandBadgeSpec = {
  bg: "bg-muted border-border",
  fg: "text-muted-foreground",
  svg: () => <Server className="size-3.5" aria-hidden="true" />,
};

const BRAND_SPECS: Record<string, BrandBadgeSpec> = {
  openai: {
    bg: "bg-emerald-500/15 border-emerald-500/30",
    fg: "text-emerald-600 dark:text-emerald-400",
    svg: () => (
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
      </svg>
    ),
  },
  anthropic: {
    bg: "bg-amber-500/15 border-amber-500/30",
    fg: "text-amber-700 dark:text-amber-400",
    svg: () => (
      <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor">
        <path d="M13.8 4h2.9l5.3 16h-2.9l-1.2-3.7H12l-1.2 3.7H7.9L13.8 4zm-.9 9.7h4.2L15 7.4l-2.1 6.3zM5.6 4h2.8L3.1 20H.3L5.6 4z" />
      </svg>
    ),
  },
  google: {
    bg: "bg-blue-500/15 border-blue-500/30",
    fg: "text-blue-600 dark:text-blue-400",
    svg: () => (
      <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor">
        <path d="M12 2c.6 5.2 4.8 9.4 10 10-5.2.6-9.4 4.8-10 10-.6-5.2-4.8-9.4-10-10 5.2-.6 9.4-4.8 10-10z" />
      </svg>
    ),
  },
  xai: {
    bg: "bg-zinc-500/15 border-zinc-500/30",
    fg: "text-foreground",
    svg: () => (
      <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor">
        <path d="M18.2 3h3.1l-6.8 7.8L22.5 21h-6.3l-4.9-6.4L5.8 21H2.7l7.3-8.3L1.9 3h6.4l4.4 5.8L18.2 3z" />
      </svg>
    ),
  },
  "github-copilot": {
    bg: "bg-indigo-500/15 border-indigo-500/30",
    fg: "text-indigo-600 dark:text-indigo-400",
    svg: () => (
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="8" width="18" height="9" rx="4" />
        <circle cx="9" cy="12.5" r="1.5" fill="currentColor" />
        <circle cx="15" cy="12.5" r="1.5" fill="currentColor" />
      </svg>
    ),
  },
  typesafe: {
    bg: "bg-cyan-500/15 border-cyan-500/30",
    fg: "text-cyan-600 dark:text-cyan-400",
    svg: () => (
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
        <polygon points="12 2 22 12 12 22 2 12 12 2" />
        <circle cx="12" cy="12" r="2.5" fill="currentColor" />
      </svg>
    ),
  },
  openrouter: {
    bg: "bg-purple-500/15 border-purple-500/30",
    fg: "text-purple-600 dark:text-purple-400",
    svg: () => (
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 12h6l4-6h6M10 12l4 6h6" />
        <polyline points="17 3 20 6 17 9" />
        <polyline points="17 15 20 18 17 21" />
      </svg>
    ),
  },
  "b.ai": {
    bg: "bg-sky-500/15 border-sky-500/30",
    fg: "text-sky-600 dark:text-sky-400",
    svg: () => <span className="font-mono text-[11px] font-bold leading-none">B</span>,
  },
  deepseek: {
    bg: "bg-blue-600/15 border-blue-600/30",
    fg: "text-blue-600 dark:text-blue-400",
    svg: () => <span className="font-mono text-[11px] font-bold leading-none">DS</span>,
  },
  zcode: {
    bg: "bg-teal-500/15 border-teal-500/30",
    fg: "text-teal-600 dark:text-teal-400",
    svg: () => <span className="font-mono text-[11px] font-bold leading-none">Z</span>,
  },
  kimi: {
    bg: "bg-violet-500/15 border-violet-500/30",
    fg: "text-violet-600 dark:text-violet-400",
    svg: () => <span className="font-mono text-[11px] font-bold leading-none">K</span>,
  },
  minimax: {
    bg: "bg-rose-500/15 border-rose-500/30",
    fg: "text-rose-600 dark:text-rose-400",
    svg: () => <span className="font-mono text-[11px] font-bold leading-none">M</span>,
  },
  "cf-ai-gateway": {
    bg: "bg-orange-500/15 border-orange-500/30",
    fg: "text-orange-600 dark:text-orange-400",
    svg: () => <Cloud className="size-3.5" aria-hidden="true" />,
  },
  other: {
    bg: "bg-muted border-border",
    fg: "text-muted-foreground",
    svg: () => <Server className="size-3.5" aria-hidden="true" />,
  },
};

export function VendorIcon({
  vendor,
  preset,
  baseUrl,
  type,
  size = "sm",
}: VendorIconProps) {
  const key = inferVendorKey({ vendor, preset, baseUrl, type });
  const spec = BRAND_SPECS[key] ?? DEFAULT_BRAND_SPEC;
  const dim = size === "md" ? "size-7 rounded-md" : "size-6 rounded";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border ${dim} ${spec.bg} ${spec.fg}`}
      aria-hidden="true"
    >
      {spec.svg ? spec.svg() : key === "other" ? <Globe className="size-3.5" /> : <Cpu className="size-3.5" />}
    </span>
  );
}
