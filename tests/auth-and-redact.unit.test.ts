// Wave 3 Phase 2 + Wave 5 Batch C 单元测试：出站敏感凭据脱敏 + 统一凭据解析（多 Key 池与 Copilot OAuth 换票）。
import { afterEach, describe, expect, it, vi } from "vitest";
import { redactSecretsInBody } from "../src/lib/redact";
import { encryptSecret } from "../src/lib/security";
import { markKeyCooldown, resolveUpstreamCredential } from "../src/providers/auth";

const SECRET_KEY = "test-gateway-secret-key-0123456789abcdef";

function createMemoryKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      store.delete(key);
    }),
  } as unknown as KVNamespace;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("redactSecretsInBody (Magpie-style opt-in secret redaction)", () => {
  it("scrubs OpenAI, Anthropic, GitHub, AWS, and PEM private keys recursively", () => {
    const input = {
      model: "gpt-4o",
      messages: [
        {
          role: "user",
          content:
            "Use sk-proj-abcdefghijklmnopqrstuvwxyz1234 and ghp_1234567890abcdefghij1234567890 and AKIAIOSFODNN7EXAMPLE",
        },
        {
          role: "user",
          content: "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----",
        },
      ],
    };

    const { body, redactedCount } = redactSecretsInBody(input);
    expect(redactedCount).toBe(4);
    const msgs = body.messages;
    expect(msgs[0]?.content).not.toContain("sk-proj-");
    expect(msgs[0]?.content).not.toContain("ghp_");
    expect(msgs[0]?.content).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(msgs[0]?.content).toContain("[REDACTED_SECRET_");
    expect(msgs[1]?.content).toBe("[REDACTED_SECRET_4]");
    // 原对象不被修改
    expect(input.messages[0]?.content).toContain("sk-proj-");
  });

  it("leaves normal text untouched with redactedCount = 0", () => {
    const { body, redactedCount } = redactSecretsInBody({
      model: "gpt-4o",
      messages: [{ role: "user", content: "Hello world, explain TypeScript generics." }],
    });
    expect(redactedCount).toBe(0);
    expect(body.messages[0]?.content).toBe("Hello world, explain TypeScript generics.");
  });
});

describe("resolveUpstreamCredential (multi-key pool & GitHub Copilot OAuth)", () => {
  it("picks healthy key from multi-key pool and skips cooled-down keys", async () => {
    const kv = createMemoryKv();
    const apiKeyEnc = await encryptSecret("sk-fallback", SECRET_KEY);
    const apiKeysPoolEnc = await encryptSecret(
      JSON.stringify(["sk-pool-0", "sk-pool-1"]),
      SECRET_KEY,
    );

    const first = await resolveUpstreamCredential({
      providerId: 7,
      authMode: "api_key",
      apiKeyEnc,
      apiKeysPoolEnc,
      secretKey: SECRET_KEY,
      kv,
      affinitySeed: "session-1",
    });
    expect(first.keyIndex).not.toBeNull();
    const cooledIdx = first.keyIndex ?? 0;

    await markKeyCooldown(kv, 7, cooledIdx, 60);

    const second = await resolveUpstreamCredential({
      providerId: 7,
      authMode: "api_key",
      apiKeyEnc,
      apiKeysPoolEnc,
      secretKey: SECRET_KEY,
      kv,
      affinitySeed: "session-1",
    });
    expect(second.keyIndex).not.toBe(cooledIdx);
    expect(second.apiKey).not.toBe(first.apiKey);
  });

  it("exchanges GitHub token for short-lived Copilot token and caches it in KV", async () => {
    const kv = createMemoryKv();
    const apiKeyEnc = await encryptSecret("gho_github_oauth_token_test", SECRET_KEY);

    const fetchMock = vi.fn(async () =>
      Response.json({
        token: "tid=copilot_short_lived_token_123",
        expires_at: Math.floor(Date.now() / 1000) + 1800,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const first = await resolveUpstreamCredential({
      providerId: 42,
      authMode: "copilot_oauth",
      apiKeyEnc,
      secretKey: SECRET_KEY,
      kv,
      affinitySeed: 1,
    });
    expect(first.apiKey).toBe("tid=copilot_short_lived_token_123");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 第二次命中 KV 缓存，不再调用 GitHub 换票接口
    const second = await resolveUpstreamCredential({
      providerId: 42,
      authMode: "copilot_oauth",
      apiKeyEnc,
      secretKey: SECRET_KEY,
      kv,
      affinitySeed: 1,
    });
    expect(second.apiKey).toBe("tid=copilot_short_lived_token_123");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
