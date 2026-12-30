// Provider 表单的两组字段（批次 N，2026-09-21）。
//
// 为什么要抽成字段组件而不是把 JSX 复制三份：Add provider（不拆）与 Edit basics / Edit advanced
// 共用同一批字段。若各写一份，同一个字段的标签、placeholder、"留空=保持原值"提示、
// aria-invalid 接线就会三处漂移 —— 而漂移的形态恰恰是「Add 里改了提示、Edit 里还是旧文案」，
// 测试很难抓到。字段规则（校验）在 ../form.ts，字段呈现在这里，两者是同一份规则的两半。
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { FieldErrors, ProviderFormState } from "../form";
import { ApiKeyMask } from "./api-key-mask";
import { ModelMappingEditor } from "./model-mapping-editor";
import { HttpOptionsEditor } from "./http-options-editor";
import { ProtocolFacesEditor } from "./protocol-faces-editor";

// ============= 基础信息（Add / Edit basics 共用）=============

/**
 * API key 区块的三态。**用判别联合而不是两个布尔**：`keyReadOnly` + `keyEditing` 能表达
 * 「既只读又在编辑」这种不存在的状态，而三态里根本没有这种组合。
 */
export type ApiKeyMode =
  /** 新建：空密码框，必填。 */
  | { kind: "create" }
  /** 编辑·未点 Edit：**纯文本**展示掩码 + Edit 按钮。 */
  | { kind: "locked"; masked: string; onEdit: () => void }
  /** 编辑·已点 Edit：空密码框 + Discard 退回。 */
  | { kind: "editing"; onCancel: () => void };

export interface ProviderBasicsFieldsProps {
  value: ProviderFormState;
  onChange: (patch: Partial<ProviderFormState>) => void;
  errors: FieldErrors;
  apiKeyMode: ApiKeyMode;
  /** 编辑态：models 留空 = 保持原映射。新建态：必填。 */
  editing: boolean;
  /** 已保存的 Provider ID（用于直接从服务器拉取上游 /models）。 */
  providerId?: number;
  /** 可选：来自当前选中厂商预设的推荐模型列表。 */
  suggestedModels?: readonly string[];
}

export function ProviderBasicsFields({
  value,
  onChange,
  errors,
  apiKeyMode,
  editing,
  providerId,
  suggestedModels,
}: ProviderBasicsFieldsProps) {
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="provider-name">Name</Label>
          <Input
            id="provider-name"
            placeholder="openai-prod"
            value={value.name}
            onChange={(e) => onChange({ name: e.target.value })}
            aria-invalid={errors.name !== undefined}
          />
          {errors.name ? <p className="text-xs text-destructive">{errors.name}</p> : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="provider-type">Type</Label>
          <Select
            id="provider-type"
            value={value.type}
            onChange={(e) => onChange({ type: e.target.value as ProviderFormState["type"] })}
          >
            <option value="openai">openai</option>
            <option value="anthropic">anthropic</option>
            <option value="gemini">gemini</option>
            {/* 09-28 批次 5：custom = 「OpenAI/Anthropic 兼容的其余上游」，选中即要求
                显式协议面声明（下方 protocols 字段）；运行时行为由解析真源决定，
                type 本身只是方言/面表语义的入口。 */}
            <option value="custom">custom</option>
          </Select>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="provider-url">Base URL</Label>
        <Input
          id="provider-url"
          type="url"
          placeholder="https://api.openai.com/v1"
          value={value.baseUrl}
          onChange={(e) => onChange({ baseUrl: e.target.value })}
          aria-invalid={errors.baseUrl !== undefined}
        />
        {errors.baseUrl ? <p className="text-xs text-destructive">{errors.baseUrl}</p> : null}
      </div>

      <ApiKeyField value={value} onChange={onChange} errors={errors} mode={apiKeyMode} />

      <ModelMappingEditor
        value={value.modelsText}
        onChange={(modelsText) => onChange({ modelsText })}
        error={errors.models}
        editing={editing}
        providerId={providerId}
        previewConfig={
          providerId === undefined
            ? { type: value.type, baseUrl: value.baseUrl, apiKey: value.apiKey }
            : undefined
        }
        suggestedModels={suggestedModels}
      />

      {/* Protocol faces 移至 Model mapping 下方，改为可视化开关卡片 */}
      {value.type === "custom" ? (
        <ProtocolFacesEditor
          value={value.protocolsText}
          onChange={(protocolsText) => onChange({ protocolsText })}
          error={errors.protocols}
        />
      ) : (
        editing && value.protocolsText.trim() !== "" ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-2 text-xs">
            <span className="text-muted-foreground">
              {value.clearProtocols
                ? "Stored protocol-face declaration will be cleared on save (reverts to type defaults)."
                : "A stored protocol-face declaration remains in effect even while type is not custom."}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 shrink-0 px-2 text-xs"
              onClick={() => onChange({ clearProtocols: !value.clearProtocols })}
            >
              {value.clearProtocols ? "Keep stored" : "Reset to defaults"}
            </Button>
          </div>
        ) : null
      )}
    </>
  );
}

interface ApiKeyFieldProps {
  value: ProviderFormState;
  onChange: (patch: Partial<ProviderFormState>) => void;
  errors: FieldErrors;
  mode: ApiKeyMode;
}

/**
 * API key 字段。防 autofill 的关键在 `locked` 分支的**渲染形态**，不在属性上：
 * 密码管理器只对**表单控件**做 autofill，所以未进入编辑态时这里根本不渲染 `<input>`，
 * 而是一个 `<code>` 文本节点 —— 没有可填的目标，也就无从覆盖。
 *
 * 对比「渲染 `<input readonly>` 再指望浏览器别填」：那是靠属性请求浏览器配合，
 * 而 readonly 输入框在部分密码管理器里仍会被填充（填进去还不触发 onChange，用户看不见）。
 * 非控件渲染是**构造性**免疫，不依赖任何一方守规矩。
 */
function ApiKeyField({ value, onChange, errors, mode }: ApiKeyFieldProps) {
  if (mode.kind === "locked") {
    return (
      <div className="space-y-2">
        <Label htmlFor="provider-key-readonly">API key</Label>
        <div className="flex items-center gap-2">
          <code
            id="provider-key-readonly"
            className="flex h-9 min-w-0 flex-1 items-center rounded-md border border-input bg-muted/50 px-3 font-mono text-xs text-muted-foreground"
          >
            {/* 空串 = 未配置上游密钥 ⇒ 渲染明确标记（与表格 Key 列同一组件，R-A16） */}
            <span className="truncate">
              <ApiKeyMask masked={mode.masked} />
            </span>
          </code>
          <Button type="button" variant="outline" size="sm" onClick={mode.onEdit}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
        </div>
      </div>
    );
  }

  const editing = mode.kind === "editing";
  return (
    <div className="space-y-2">
      <Label htmlFor="provider-key">API key</Label>
      <div className="flex items-center gap-2">
        <Input
          id="provider-key"
          type="password"
          // 显式声明「这是新密码」：用户主动点 Edit 后才渲染出该控件，
          // 不加这句密码管理器会把它当登录框，用存好的凭据覆盖用户正在输入的值。
          autoComplete="new-password"
          autoFocus={editing}
          placeholder={editing ? "Leave empty to keep current key" : "sk-..."}
          value={value.apiKey}
          onChange={(e) => onChange({ apiKey: e.target.value })}
          aria-invalid={errors.apiKey !== undefined}
        />
        {editing ? (
          // 文案是 "Discard" 而不是 "Cancel"：弹窗底部已有一个 Cancel（关整个弹窗），
          // 两个同名按钮并排会让「我点的是哪个」变成猜谜。Discard 明确指「丢弃这次密钥修改」。
          <Button type="button" variant="outline" size="sm" onClick={mode.onCancel}>
            Discard
          </Button>
        ) : null}
      </div>
      {errors.apiKey ? <p className="text-xs text-destructive">{errors.apiKey}</p> : null}
    </div>
  );
}

// ============= 高级选项（Add 的 Collapsible 内 / Edit advanced 共用）=============

export interface ProviderAdvancedFieldsProps {
  value: ProviderFormState;
  onChange: (patch: Partial<ProviderFormState>) => void;
  errors: FieldErrors;
  /** Number of keys currently stored in the encrypted multi-key pool (edit mode). */
  apiKeysPoolCount?: number;
}

export function ProviderAdvancedFields({
  value,
  onChange,
  errors,
  apiKeysPoolCount,
}: ProviderAdvancedFieldsProps) {
  const httpOptionsError = errors.httpOptions ?? null;
  return (
    <div className="space-y-5">
      {/* 1. Phase 2 认证模式与多 Key 池 */}
      <div className="space-y-3 rounded-lg border border-border bg-muted/15 p-3.5">
        <p className="text-sm font-medium">Authentication &amp; Multi-Key Pool</p>

        <div className="space-y-1.5">
          <Label htmlFor="provider-auth-mode" className="text-xs">
            Auth mode
          </Label>
          <Select
            id="provider-auth-mode"
            value={value.authMode}
            onChange={(e) =>
              onChange({ authMode: e.target.value as ProviderFormState["authMode"] })
            }
          >
            <option value="api_key">Standard API Key (default)</option>
            <option value="subscription_key">Subscription Key (Coding Plan endpoint)</option>
            <option value="copilot_oauth">GitHub Copilot OAuth (auto short-lived token exchange)</option>
            <option value="oauth_passthrough">OAuth Token Passthrough (subscription)</option>
          </Select>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="provider-keys-pool" className="text-xs">
              Multi-Key Pool (optional, one key per line)
            </Label>
            {apiKeysPoolCount && apiKeysPoolCount > 0 ? (
              <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] text-primary">
                {apiKeysPoolCount} {apiKeysPoolCount === 1 ? "key" : "keys"} stored
              </span>
            ) : null}
          </div>
          <Textarea
            id="provider-keys-pool"
            rows={3}
            className="font-mono text-xs"
            placeholder={"sk-key-1\nsk-key-2\nsk-key-3"}
            value={value.apiKeysPoolText}
            onChange={(e) => onChange({ apiKeysPoolText: e.target.value })}
          />
        </div>
      </div>

      {/* 2. Traffic Routing & Failover */}
      <div className="space-y-3 rounded-lg border border-border bg-muted/15 p-3.5">
        <p className="text-sm font-medium">Traffic Routing &amp; Failover</p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="provider-priority" className="text-xs">
              Priority tier
            </Label>
            <Input
              id="provider-priority"
              type="number"
              min={-1000}
              max={1000}
              value={value.priority}
              onChange={(e) =>
                onChange({
                  priority: Number.isNaN(e.target.valueAsNumber) ? 0 : e.target.valueAsNumber,
                })
              }
              aria-invalid={errors.priority !== undefined}
            />
            <div className="flex flex-wrap gap-1">
              {[
                { label: "Primary 100", val: 100 },
                { label: "Normal 0", val: 0 },
                { label: "Fallback -10", val: -10 },
              ].map((p) => (
                <button
                  key={p.val}
                  type="button"
                  onClick={() => onChange({ priority: p.val })}
                  className={`rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                    value.priority === p.val
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {errors.priority ? <p className="text-xs text-destructive">{errors.priority}</p> : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="provider-weight" className="text-xs">
              Weight (1–1000)
            </Label>
            <Input
              id="provider-weight"
              type="number"
              min={1}
              max={1000}
              value={value.weight}
              onChange={(e) => onChange({ weight: e.target.valueAsNumber || 0 })}
              aria-invalid={errors.weight !== undefined}
            />
            {errors.weight ? <p className="text-xs text-destructive">{errors.weight}</p> : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="provider-route-group" className="text-xs">
              Route group
            </Label>
            <Input
              id="provider-route-group"
              placeholder="default"
              value={value.routeGroup}
              onChange={(e) => onChange({ routeGroup: e.target.value })}
              aria-invalid={errors.routeGroup !== undefined}
            />
            <div className="flex flex-wrap gap-1">
              {["default", "coding", "vip", "fallback"].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onChange({ routeGroup: g })}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    value.routeGroup === g
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
            {errors.routeGroup ? (
              <p className="text-xs text-destructive">{errors.routeGroup}</p>
            ) : null}
          </div>
        </div>
      </div>

      {/* 3. Outbound GeoIP & HTTP Options */}
      <HttpOptionsEditor
        value={value.httpOptionsText}
        onChange={(httpOptionsText) => onChange({ httpOptionsText })}
        error={httpOptionsError}
      />

      {/* 4. Model Behavior & Timeout */}
      <div className="space-y-4 rounded-lg border border-border bg-muted/15 p-3.5">
        <p className="text-sm font-medium">Model Behavior &amp; Timeout</p>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="provider-thinking-mode" className="text-xs">
              Thinking mode (Anthropic / Gemini)
            </Label>
            <Select
              id="provider-thinking-mode"
              value={value.thinkingMode ?? "auto"}
              onChange={(e) => {
                const v = e.target.value;
                onChange({
                  thinkingMode:
                    v === "auto" ? null : (v as Exclude<ProviderFormState["thinkingMode"], null>),
                });
              }}
            >
              <option value="auto">auto — adaptive line (default)</option>
              <option value="adaptive">adaptive — force adaptive thinking</option>
              <option value="budget">budget — legacy fixed-budget models</option>
              <option value="off">off — drop reasoning_effort</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="provider-upstream-timeout" className="text-xs">
              Upstream timeout (ms)
            </Label>
            <Input
              id="provider-upstream-timeout"
              type="number"
              min={1000}
              max={600000}
              step={1000}
              placeholder="60000 (default)"
              value={value.upstreamTimeoutMs}
              onChange={(e) => onChange({ upstreamTimeoutMs: e.target.value })}
              aria-invalid={errors.upstreamTimeoutMs !== undefined}
            />
            <div className="flex flex-wrap gap-1">
              {[
                { label: "30s", val: "30000" },
                { label: "60s", val: "60000" },
                { label: "120s", val: "120000" },
                { label: "300s", val: "300000" },
              ].map((t) => (
                <button
                  key={t.val}
                  type="button"
                  onClick={() => onChange({ upstreamTimeoutMs: t.val })}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    value.upstreamTimeoutMs === t.val
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {errors.upstreamTimeoutMs ? (
              <p className="text-xs text-destructive">{errors.upstreamTimeoutMs}</p>
            ) : null}
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            id="provider-reasoning-roundtrip"
            checked={value.reasoningRoundtrip}
            onChange={(e) => onChange({ reasoningRoundtrip: e.target.checked })}
          />
          <span>
            Reasoning round-trip (<code>reasoning_content</code>)
          </span>
        </label>
      </div>
    </div>
  );
}

/** 表单顶部的提交错误条（mutation 失败时显示）。 */
export function FormError({ message }: { message: string | undefined }) {
  if (!message) {
    return null;
  }
  return (
    <p
      role="alert"
      className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      {message}
    </p>
  );
}
