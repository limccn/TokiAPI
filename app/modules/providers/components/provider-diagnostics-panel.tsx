// Provider 独立诊断与专项模型测试面板（Wave 3.5 + 12-30 升级）。
// - 所有测试模型选择器改用「常用模型按钮」一键切换 + 手动输入框（移除失效的 datalist 与 mapped models 混显）；
// - 下方专项测试区严格按分类显示专属常用模型（决策模型 / Embeddings 模型 / 图像与视频生成模型），绝不混入其他分类模型。
import { useMemo, useState } from "react";
import {
  CircleCheck,
  CircleX,
  Coins,
  Loader2,
  Play,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorState } from "@/components/ui/states";
import { useDeclareEndpoint } from "../hooks/use-declare-endpoint";
import { useProviderTestRun, type CreditsState } from "../hooks/use-provider-test-run";
import { useTestProvider } from "../hooks/use-test-provider";
import {
  DECLARE_AFTER_NOTICE,
  DECLARE_IMPLICIT_NOTICE,
  PING_ROW_LABEL,
  pingStatusLabel,
  SKIP_NOTICE,
} from "../provider-test-state";
import type {
  ProviderPingResult,
  ProviderProbeResult,
  ProviderResponse,
  TestProviderOutput,
} from "../types";
import { inferVendorKey } from "./vendor-icon";

export interface ProviderDiagnosticsPanelProps {
  provider: ProviderResponse;
  active: boolean;
}

type SpecializedSegment = "decision" | "embeddings" | "media";
type MediaSubMode = "image" | "video";

/** 按厂商返回该分类专属的常用测试模型列表（严格按分类隔离，绝不跨类混显，同步 OpenRouter 最新版本）。 */
function commonChatModelsForVendor(vendorKey: string): readonly string[] {
  switch (vendorKey) {
    case "google":
      return ["gemini-4-neon", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"];
    case "anthropic":
      return ["claude-sonnet-5.6", "claude-opus-5.6", "claude-haiku-5.5"];
    case "openrouter":
      return [
        "openai/gpt-6.3-astra",
        "anthropic/claude-sonnet-5.6",
        "google/gemini-4-neon",
        "deepseek/deepseek-v4.1-flash-1214",
        "x-ai/grok-4.7",
      ];
    case "deepseek":
      return ["deepseek-chat", "deepseek-reasoner", "deepseek-v4.1-flash-1214"];
    case "zcode":
      return ["glm-5.4", "glm-5.3-flash", "glm-5.3-prime"];
    case "kimi":
      return ["kimi-k3.2-flash", "kimi-k3.1-pro", "kimi-k3"];
    case "minimax":
      return ["minimax-m4", "minimax-m3.1-flash", "minimax-m3"];
    case "xai":
      return ["grok-4.7", "grok-4.6", "grok-4.5"];
    default:
      return ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.2-astra-pro"];
  }
}

function commonSpecializedModelsForVendor(
  vendorKey: string,
  category: "decision" | "embeddings" | "image" | "video",
): readonly string[] {
  if (category === "decision") {
    if (vendorKey === "openrouter") {
      return ["typesafe/jev-router", "typesafe/jev-1.13"];
    }
    return ["jev-latest", "jev-1.14.0", "typesafe/jev-router"];
  }
  if (category === "embeddings") {
    if (vendorKey === "google") {
      return ["gemini-embedding-2", "gemini-embedding-001"];
    }
    if (vendorKey === "openrouter") {
      return [
        "google/gemini-embedding-2",
        "openai/text-embedding-3-small",
        "cohere/embed-5-fast",
      ];
    }
    return ["text-embedding-3-small", "text-embedding-3-large"];
  }
  if (category === "image") {
    if (vendorKey === "google") {
      return ["gemini-nano-banana-3", "gemini-3.1-flash-image", "gemini-3-pro-image"];
    }
    if (vendorKey === "openrouter") {
      return [
        "google/gemini-nano-banana-3",
        "openai/gpt-5.4-image-2",
        "google/gemini-3.1-flash-image",
      ];
    }
    return ["gpt-5.4-image-2", "gpt-image-1"];
  }
  // video
  if (vendorKey === "openrouter") {
    return ["google/gemini-omni-1.2-flash", "google/gemini-omni-1.1-flash"];
  }
  if (vendorKey === "google") {
    return ["gemini-omni-1.2-flash", "veo-3.0-generate-001"];
  }
  return ["sora-2", "gemini-omni-1.2-flash"];
}

export function ProviderDiagnosticsPanel({ provider, active }: ProviderDiagnosticsPanelProps) {
  const vendorKey = useMemo(
    () =>
      inferVendorKey({
        preset: provider.preset,
        baseUrl: provider.baseUrl,
        type: provider.type,
      }),
    [provider.preset, provider.baseUrl, provider.type],
  );

  const commonChatModels = useMemo(() => commonChatModelsForVendor(vendorKey), [vendorKey]);
  const defaultChatModel = commonChatModels[0] ?? "";
  const [chatModel, setChatModel] = useState(defaultChatModel);

  const { phase, credits, restart } = useProviderTestRun(active, provider.id, {
    category: "chat",
    initialModel: defaultChatModel,
  });
  const declare = useDeclareEndpoint();

  const declaredFaces = provider.protocols ?? {};
  const isDeclared = (face: ProviderProbeResult["face"]): boolean =>
    declaredFaces[face] !== undefined;

  const isBusy = phase.kind === "pinging" || phase.kind === "probing";

  return (
    <div className="space-y-6">
      {/* ========== 上半区：连通性 + 可用 Credit 余额 + Chat Text 模型测试 ========== */}
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Connection &amp; Chat Text Diagnostics</CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => restart(chatModel)}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Run chat test
            </Button>
          </div>

          {/* Chat Text 常用模型按钮切换 + 自由输入框 */}
          <div className="space-y-2.5 rounded-md border border-border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Common chat models:</span>
              {commonChatModels.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setChatModel(m)}
                  className={`rounded-sm border px-2 py-0.5 font-mono text-xs transition-colors ${
                    chatModel === m
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:border-primary/60"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-56 flex-1 space-y-1">
                <Label htmlFor="chat-probe-model" className="text-xs">
                  Model ID
                </Label>
                <Input
                  id="chat-probe-model"
                  className="h-8 font-mono text-xs"
                  placeholder="e.g. gpt-6.3-astra / claude-sonnet-5.6 / gemini-4-neon"
                  value={chatModel}
                  onChange={(e) => setChatModel(e.target.value)}
                />
              </div>
              <Button
                type="button"
                size="sm"
                className="h-8"
                disabled={isBusy || chatModel.trim().length === 0}
                onClick={() => restart(chatModel)}
              >
                <Play className="size-3.5" aria-hidden="true" />
                Test with model
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {phase.kind === "pinging" ? (
            <BusyBanner text="Step 1/2: Checking origin reachability… (up to 10s)" />
          ) : phase.kind === "probing" ? (
            <div className="space-y-3">
              <PingCard ping={phase.ping} />
              <CreditsBanner credits={credits} />
              <BusyBanner text="Step 2/2: Probing chat text protocol endpoints…" />
            </div>
          ) : phase.kind === "failed" ? (
            <div className="space-y-3">
              {phase.ping ? <PingCard ping={phase.ping} /> : null}
              {phase.ping ? <CreditsBanner credits={credits} /> : null}
              <ErrorState
                title={phase.ping ? "Probe request failed" : "Reachability request failed"}
                message={phase.message}
                onRetry={() => restart(chatModel)}
              />
            </div>
          ) : phase.kind === "skipped" ? (
            <div className="space-y-3">
              <PingCard ping={phase.ping} />
              <p className="rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
                {SKIP_NOTICE}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <PingCard ping={phase.ping} />
              <CreditsBanner credits={credits} />

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                <span>
                  <strong className="text-foreground">
                    {phase.probes.filter((p) => p.ok).length} of {phase.probes.length}
                  </strong>{" "}
                  chat text endpoints responded · model{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                    {phase.model}
                  </code>{" "}
                  · timeout {Math.round(phase.timeoutMs / 1000)}s
                </span>
              </div>

              {provider.protocols === undefined ? (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                  {DECLARE_IMPLICIT_NOTICE}
                </p>
              ) : null}

              {phase.probes.length === 0 ? (
                <p className="rounded-md border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
                  This provider has no chat/text protocol faces declared. Use the Specialized Model
                  Tests section below to test Decision / Embeddings / Image &amp; Video models.
                </p>
              ) : (
                <div className="space-y-3">
                  {phase.probes.map((probe) => (
                    <ProbeCard
                      key={probe.face}
                      probe={probe}
                      declared={isDeclared(probe.face)}
                      declarePending={declare.isPending && declare.variables?.face === probe.face}
                      onDeclare={() => declare.mutate({ id: provider.id, face: probe.face })}
                    />
                  ))}
                </div>
              )}

              {declare.isError ? (
                <p className="break-words text-xs text-destructive">
                  {declare.error instanceof Error ? declare.error.message : "Declare request failed"}
                </p>
              ) : null}
              {declare.isSuccess ? (
                <p className="text-xs text-muted-foreground">{DECLARE_AFTER_NOTICE}</p>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ========== 下半区：独立专项模型测试区（手动触发 + 分类专属常用模型按钮） ========== */}
      <SpecializedModelTestSection provider={provider} vendorKey={vendorKey} />
    </div>
  );
}

function SpecializedModelTestSection({
  provider,
  vendorKey,
}: {
  provider: ProviderResponse;
  vendorKey: string;
}) {
  // Segment 顺序严格按：决策模型 → Embeddings 模型 → 图像生成模型（含视频生成切换）
  const [segment, setSegment] = useState<SpecializedSegment>("decision");
  const [mediaSubMode, setMediaSubMode] = useState<MediaSubMode>("image");
  const effectiveCategory = segment === "media" ? mediaSubMode : segment;

  const categoryModels = useMemo(
    () => commonSpecializedModelsForVendor(vendorKey, effectiveCategory),
    [vendorKey, effectiveCategory],
  );
  const [modelInput, setModelInput] = useState(
    () => commonSpecializedModelsForVendor(vendorKey, "decision")[0] ?? "",
  );
  const [lastResult, setLastResult] = useState<TestProviderOutput | null>(null);
  const testMutation = useTestProvider();

  const switchCategory = (nextSegment: SpecializedSegment, nextMedia?: MediaSubMode) => {
    const resolvedMedia = nextMedia ?? mediaSubMode;
    const nextCat = nextSegment === "media" ? resolvedMedia : nextSegment;
    setSegment(nextSegment);
    if (nextMedia) {
      setMediaSubMode(nextMedia);
    }
    setLastResult(null);
    const nextDefaults = commonSpecializedModelsForVendor(vendorKey, nextCat);
    setModelInput(nextDefaults[0] ?? "");
  };

  const handleRun = async () => {
    const trimmed = modelInput.trim();
    if (!trimmed) {
      return;
    }
    setLastResult(null);
    try {
      const out = await testMutation.mutateAsync({
        id: provider.id,
        category: effectiveCategory,
        model: trimmed,
      });
      setLastResult(out);
    } catch {
      // 错误展示在下方
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Specialized Model Tests</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Segment 控制器：严格按 决策模型 → Embeddings 模型 → 图像生成模型 排列 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-md border border-border bg-muted/30 p-1">
            <Button
              type="button"
              size="sm"
              variant={segment === "decision" ? "default" : "ghost"}
              className="h-7 px-3 text-xs"
              onClick={() => switchCategory("decision")}
            >
              Decision Models
            </Button>
            <Button
              type="button"
              size="sm"
              variant={segment === "embeddings" ? "default" : "ghost"}
              className="h-7 px-3 text-xs"
              onClick={() => switchCategory("embeddings")}
            >
              Embeddings
            </Button>
            <Button
              type="button"
              size="sm"
              variant={segment === "media" ? "default" : "ghost"}
              className="h-7 px-3 text-xs"
              onClick={() => switchCategory("media")}
            >
              Image &amp; Video
            </Button>
          </div>

          {segment === "media" ? (
            <div className="inline-flex items-center gap-1 rounded-md border border-border bg-background p-1">
              <Button
                type="button"
                size="sm"
                variant={mediaSubMode === "image" ? "default" : "ghost"}
                className="h-6 px-2.5 text-xs"
                onClick={() => switchCategory("media", "image")}
              >
                Image Generation
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mediaSubMode === "video" ? "default" : "ghost"}
                className="h-6 px-2.5 text-xs"
                onClick={() => switchCategory("media", "video")}
              >
                Video Generation
              </Button>
            </div>
          ) : null}
        </div>

        {/* 当前分类专属常用模型按钮（绝不显示其他分类模型） */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Presets:</span>
          {categoryModels.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModelInput(m)}
              className={`rounded-sm border px-2 py-0.5 font-mono text-xs transition-colors ${
                modelInput === m
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-muted/40 text-foreground hover:border-primary/60"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        {/* 手动输入 + 触发按钮 */}
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-64 flex-1 space-y-1.5">
            <Label htmlFor="specialized-probe-model" className="text-xs">
              Model ID
            </Label>
            <Input
              id="specialized-probe-model"
              className="h-9 font-mono text-xs"
              placeholder={categoryModels[0] ?? "Enter model ID"}
              value={modelInput}
              onChange={(e) => setModelInput(e.target.value)}
            />
          </div>
          <Button
            type="button"
            disabled={testMutation.isPending || modelInput.trim().length === 0}
            onClick={() => void handleRun()}
          >
            {testMutation.isPending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="size-4" aria-hidden="true" />
            )}
            {testMutation.isPending ? "Testing…" : "Run test"}
          </Button>
        </div>

        {testMutation.isError ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {testMutation.error instanceof Error ? testMutation.error.message : "Test failed"}
          </p>
        ) : null}

        {lastResult ? (
          <div className="space-y-2 pt-1">
            {lastResult.probes.map((probe) => (
              <div
                key={`${probe.label}-${probe.url}`}
                className="rounded-lg border border-border bg-background p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {probe.ok ? (
                      <CircleCheck
                        className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <CircleX
                        className="size-4 shrink-0 text-destructive"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-sm font-medium">{probe.label}</span>
                    <Badge variant={probe.ok ? "success" : "destructive"}>
                      {probe.status !== null ? `HTTP ${probe.status}` : "Network error"}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-xs">
                      {lastResult.model}
                    </Badge>
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">
                    TTFB {probe.ttfbMs}ms · Total {probe.totalMs}ms
                  </span>
                </div>
                <p className="mt-2 break-all rounded bg-muted/40 px-2 py-1 font-mono text-xs text-muted-foreground">
                  {probe.url}
                </p>
                {probe.error ? (
                  <p className="mt-2 break-words text-xs text-destructive">{probe.error}</p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function CreditsBanner({ credits }: { credits: CreditsState }) {
  if (credits.kind === "idle") {
    return null;
  }
  if (credits.kind === "loading") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        <span>Querying upstream credit balance…</span>
      </div>
    );
  }
  const { data } = credits;
  if (!data.supported) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
        <Coins className="size-3.5 shrink-0" aria-hidden="true" />
        <span>Credit balance: {data.reason}</span>
      </div>
    );
  }
  if (!data.ok) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
        <div className="flex items-center gap-2">
          <Coins className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {data.vendor} balance check failed: {data.error ?? "Unknown error"}
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
      <div className="flex items-center gap-2">
        <Coins
          className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        />
        <span className="font-medium text-foreground">{data.vendor} Available Credits:</span>
        <span className="font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-300">
          {data.balance !== null && data.balance !== undefined
            ? `${data.currency ?? ""} ${data.balance}`
            : "N/A"}
        </span>
      </div>
      {data.details ? <span className="font-mono text-muted-foreground">{data.details}</span> : null}
    </div>
  );
}

function BusyBanner({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

function PingCard({ ping }: { ping: ProviderPingResult }) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {ping.reachable ? (
            <Wifi className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          ) : (
            <WifiOff className="size-4 text-destructive" aria-hidden="true" />
          )}
          <span className="text-sm font-medium">{PING_ROW_LABEL}</span>
          <Badge variant={ping.reachable ? "success" : "destructive"}>
            {pingStatusLabel(ping)}
          </Badge>
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          TTFB {ping.ttfbMs}ms · Total {ping.totalMs}ms
        </span>
      </div>
      {ping.url ? (
        <p className="mt-1.5 break-all font-mono text-xs text-muted-foreground">{ping.url}</p>
      ) : null}
      {ping.error ? (
        <p className="mt-1.5 break-words text-xs text-destructive">{ping.error}</p>
      ) : null}
    </div>
  );
}

function ProbeCard({
  probe,
  declared,
  declarePending,
  onDeclare,
}: {
  probe: ProviderProbeResult;
  declared: boolean;
  declarePending: boolean;
  onDeclare: () => void;
}) {
  return (
    <div className="rounded-lg border border-border bg-background p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {probe.ok ? (
            <CircleCheck
              className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
          ) : (
            <CircleX className="size-4 shrink-0 text-destructive" aria-hidden="true" />
          )}
          <span className="text-sm font-medium">{probe.label}</span>
          <Badge variant={probe.ok ? "success" : "destructive"}>
            {probe.status !== null ? `HTTP ${probe.status}` : "Network error"}
          </Badge>
          {declared ? <Badge variant="outline">declared</Badge> : null}
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-muted-foreground">
            TTFB {probe.ttfbMs}ms · Total {probe.totalMs}ms
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={declarePending}
            onClick={onDeclare}
          >
            {declarePending ? "Saving…" : declared ? "Re-declare" : "Declare endpoint"}
          </Button>
        </div>
      </div>
      <p className="mt-2 break-all rounded bg-muted/40 px-2 py-1 font-mono text-xs text-muted-foreground">
        {probe.url}
      </p>
      {probe.error ? (
        <p className="mt-2 break-words text-xs text-destructive">{probe.error}</p>
      ) : null}
    </div>
  );
}
