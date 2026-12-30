// 可选出站敏感凭据脱敏中间件（Wave 5 Batch C，Magpie 特色；按 API Key opt-in，默认关闭零开销）。
// 拦截高置信度密钥/私钥（OpenAI sk- / Anthropic sk-ant- / GitHub ghp_/github_pat_ / AWS AKIA / PEM 私钥）
// 并替换为确定性占位符 [REDACTED_SECRET_N]，防止用户无意把生产凭据发给第三方大模型上游。

const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
];

function redactString(input: string, counter: { n: number }): string {
  let out = input;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, () => {
      counter.n += 1;
      return `[REDACTED_SECRET_${counter.n}]`;
    });
  }
  return out;
}

function redactValue(value: unknown, counter: { n: number }): unknown {
  if (typeof value === "string") {
    return redactString(value, counter);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, counter));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(v, counter);
    }
    return out;
  }
  return value;
}

/** 递归脱敏请求体中的高置信度密钥；返回新对象与脱敏次数（不修改原对象）。 */
export function redactSecretsInBody<T extends Record<string, unknown>>(
  body: T,
): { body: T; redactedCount: number } {
  const counter = { n: 0 };
  const redacted = redactValue(body, counter) as T;
  return { body: redacted, redactedCount: counter.n };
}
