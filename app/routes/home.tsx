// / — Open-source developer portal for TokiAPI.
// Split hero with interactive protocol snippet switcher + hairline capabilities matrix + client links.
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Cloud,
  Copy,
  GitBranch,
  KeyRound,
  Layers,
  Shield,
  Terminal,
  Wallet,
} from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { GithubMark } from "@/components/ui/github-mark";
import { copyToClipboard } from "@/lib/clipboard";
import { GITHUB_URL } from "@/lib/site-links";
import { cn } from "@/lib/utils";
import { ProductShowcase } from "@/components/marketing/product-showcase";

type SnippetKey = "curl" | "openai" | "anthropic" | "claude-code";

const SNIPPETS: ReadonlyArray<{
  readonly id: SnippetKey;
  readonly label: string;
  readonly code: string;
}> = [
  {
    id: "curl",
    label: "curl",
    code: `curl https://api.example.com/v1/chat/completions \\
  -H "Authorization: Bearer sk-your-gateway-key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "claude-sonnet-4-5",
    "messages": [{ "role": "user", "content": "Hello" }]
  }'`,
  },
  {
    id: "openai",
    label: "OpenAI SDK",
    code: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://api.example.com/v1",
  apiKey: process.env.TOKIAPI_KEY,
});

const res = await client.chat.completions.create({
  model: "gpt-4o",
  messages: [{ role: "user", content: "Hello" }],
});`,
  },
  {
    id: "anthropic",
    label: "Anthropic SDK",
    code: `import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({
  baseURL: "https://api.example.com",
  apiKey: process.env.TOKIAPI_KEY,
});

const msg = await client.messages.create({
  model: "claude-sonnet-4-5",
  max_tokens: 1024,
  messages: [{ role: "user", content: "Hello" }],
});`,
  },
  {
    id: "claude-code",
    label: "Claude Code",
    code: `// ~/.claude/settings.json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://api.example.com",
    "ANTHROPIC_AUTH_TOKEN": "sk-your-gateway-key"
  }
}`,
  },
];

const CAPABILITIES = [
  {
    icon: Layers,
    title: "Multi-protocol routing",
    body: "Route OpenAI, Anthropic, Responses, and Gemini upstreams behind one endpoint.",
  },
  {
    icon: Cloud,
    title: "Cloudflare-native",
    body: "Runs on Workers, D1, KV, and Queues inside your own account with zero VPS.",
  },
  {
    icon: KeyRound,
    title: "Keys & rate limits",
    body: "Issue sk- keys with per-key QPS caps, edge caching, and instant revocation.",
  },
  {
    icon: Wallet,
    title: "Prepaid token ledger",
    body: "Per-model pricing table, automatic balance deduction, and usage telemetry.",
  },
  {
    icon: Shield,
    title: "Failover & circuit breaker",
    body: "Priority tiers, weighted routing, and automatic upstream health recovery.",
  },
  {
    icon: Terminal,
    title: "Tokimeki terminal share",
    body: "Built-in E2E encrypted PTY sharing from your CLI to any browser.",
  },
] as const;

const INTEGRATIONS = [
  { label: "Claude Code", href: "/docs#claude-code" },
  { label: "Codex CLI", href: "/docs#codex-cli" },
  { label: "Cursor", href: "/docs#cursor" },
  { label: "OpenCode", href: "/docs#opencode" },
  { label: "OpenAI SDK", href: "/docs#code-openai-sdk" },
  { label: "Anthropic SDK", href: "/docs#code-anthropic-sdk" },
] as const;

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<SnippetKey>("curl");
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const activeSnippet =
    SNIPPETS.find((s) => s.id === activeTab) ?? (SNIPPETS[0] as (typeof SNIPPETS)[number]);

  const handleCopy = async () => {
    const ok = await copyToClipboard(activeSnippet.code);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 md:px-6 md:py-16">
      {/* Split open-source hero */}
      <section className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
        <div className="space-y-5 lg:col-span-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1.5 font-mono">
              <GitBranch className="size-3 text-primary" aria-hidden="true" />
              MIT License
            </Badge>
            <Badge variant="muted" className="font-mono">
              Cloudflare Workers
            </Badge>
          </div>

          <h1 className="text-4xl font-semibold tracking-tight text-foreground">
            Self-hosted AI gateway on Cloudflare.
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
            One OpenAI-compatible and Anthropic-native endpoint for every model provider — with
            per-key rate limits, prepaid billing, and built-in terminal sharing.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ size: "default" })}
            >
              <GithubMark className="size-4" />
              GitHub
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </a>
            <Link to="/docs" className={buttonVariants({ variant: "outline", size: "default" })}>
              <BookOpen className="size-4" aria-hidden="true" />
              Docs
            </Link>
            <Link to="/tokimeki" className={buttonVariants({ variant: "ghost", size: "default" })}>
              <Terminal className="size-4" aria-hidden="true" />
              Tokimeki
            </Link>
          </div>
        </div>

        {/* Interactive protocol snippet card */}
        <div className="overflow-hidden rounded-lg border border-border bg-card lg:col-span-6">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-2 py-1.5">
            <div role="tablist" aria-label="Integration example" className="flex flex-wrap gap-0.5">
              {SNIPPETS.map((item) => {
                const selected = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveTab(item.id);
                      setCopied(false);
                    }}
                    className={cn(
                      "rounded-sm px-2.5 py-1 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "bg-primary/20 font-medium text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              aria-label={copied ? "Copied snippet" : "Copy snippet"}
              title={copied ? "Copied" : "Copy"}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {copied ? (
                <Check className="size-3.5 text-success" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
          <pre className="min-h-[248px] overflow-x-auto p-4 font-mono text-xs leading-relaxed text-foreground">
            <code>{activeSnippet.code}</code>
          </pre>
        </div>
      </section>

      {/* Interactive multi-screen product showcase */}
      <ProductShowcase />

      {/* Hairline-divided capabilities matrix */}
      <section aria-label="Capabilities" className="mt-12">
        <div className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 sm:divide-x lg:grid-cols-3">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div key={cap.title} className="space-y-1.5 p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{cap.title}</span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{cap.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Compatible clients strip */}
      <section
        aria-label="Supported clients"
        className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-muted-foreground">Works with</span>
          {INTEGRATIONS.map((item) => (
            <Link
              key={item.label}
              to={item.href}
              className="rounded-sm border border-border bg-background px-2 py-0.5 font-mono text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </div>
        <Link
          to="/docs"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
        >
          Integration guides
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}
