// Unit tests for multi-pane attachMutex serialization and spawn-shell capability parsing.
import { describe, expect, it, vi } from "vitest";
import { withAttachLock } from "../app/modules/tokimeki/viewer/attach-mutex";
import {
  resolveHostSpawnCapability,
  TokimekiViewerClient,
  type AttachMeta,
} from "../app/modules/tokimeki/viewer/client";
import {
  clearAllRememberedPasscodes,
  readRememberedPasscode,
  rememberPasscode,
} from "../app/modules/tokimeki/viewer/passcode-store";
import {
  buildWorkspaceImportUrl,
  extractImportCodeFromLocation,
  formatExpiryBadge,
} from "../app/modules/tokimeki/workbench/handoff";

describe("withAttachLock", () => {
  it("serializes concurrent multi-pane handshakes strictly in FIFO order", async () => {
    const events: string[] = [];
    const run = (name: string, delayMs: number) =>
      withAttachLock(async () => {
        events.push(`start:${name}`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        events.push(`end:${name}`);
        return name;
      });

    const results = await Promise.all([run("p1", 20), run("p2", 5), run("p3", 5)]);
    expect(results).toEqual(["p1", "p2", "p3"]);
    expect(events).toEqual([
      "start:p1",
      "end:p1",
      "start:p2",
      "end:p2",
      "start:p3",
      "end:p3",
    ]);
  });

  it("releases the lock cleanly even when a handshake rejects", async () => {
    await expect(
      withAttachLock(async () => {
        throw new Error("attach failed");
      }),
    ).rejects.toThrow("attach failed");

    const next = await withAttachLock(async () => "recovered");
    expect(next).toBe("recovered");
  });
});

describe("resolveHostSpawnCapability", () => {
  it("returns enabled with allowlisted shells when host advertises spawn", () => {
    const cap = resolveHostSpawnCapability([
      { role: "viewer", capabilities: {} },
      {
        role: "host",
        capabilities: {
          spawn: { enabled: true, shells: ["zsh", "bash"], maxChildren: 4 },
        },
      },
    ]);
    expect(cap).toEqual({ enabled: true, shells: ["zsh", "bash"], maxChildren: 4 });
  });

  it("returns disabled when host omits or disables spawn capability", () => {
    expect(resolveHostSpawnCapability([])).toEqual({ enabled: false });
    expect(
      resolveHostSpawnCapability([{ role: "host", capabilities: { spawn: { enabled: false } } }]),
    ).toEqual({ enabled: false });
  });
});

describe("workbench handoff & expiry formatting", () => {
  it("extracts invite code from #import=, #t-, and legacy ?import=", () => {
    const code = "k8m2x9p5q7w3r6t8";
    expect(buildWorkspaceImportUrl(code)).toBe(`/tokimeki#import=${code}`);
    expect(extractImportCodeFromLocation(`#import=${code}`, "")).toBe(code);
    expect(extractImportCodeFromLocation(`#t-${code}`, "")).toBe(code);
    expect(extractImportCodeFromLocation("", `?import=${code}`)).toBe(code);
    expect(extractImportCodeFromLocation("", "")).toBeNull();
  });

  it("formats invite expiry into compact badges with soon/expired flags", () => {
    const now = Date.UTC(2026, 11, 25, 12, 0, 0);
    expect(formatExpiryBadge(undefined, now)).toBeNull();
    expect(formatExpiryBadge(new Date(now - 1000).toISOString(), now)).toMatchObject({
      label: "Expired",
      expired: true,
    });
    expect(formatExpiryBadge(new Date(now + 45 * 60_000).toISOString(), now)).toMatchObject({
      label: "45m",
      soon: true,
      expired: false,
    });
    expect(formatExpiryBadge(new Date(now + 12 * 3_600_000).toISOString(), now)).toMatchObject({
      label: "12h",
      soon: false,
      expired: false,
    });
    expect(formatExpiryBadge(new Date(now + 3 * 86_400_000).toISOString(), now)).toMatchObject({
      label: "3d",
      soon: false,
      expired: false,
    });
  });
});

describe("passcode-store cleanup", () => {
  it("wipes all remembered tokimeki passcodes without touching unrelated keys", () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      get length() {
        return store.size;
      },
      key(index: number) {
        return [...store.keys()][index] ?? null;
      },
      getItem(key: string) {
        return store.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        store.set(key, value);
      },
      removeItem(key: string) {
        store.delete(key);
      },
      clear() {
        store.clear();
      },
    } as Storage;

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { sessionStorage: fakeStorage };
    try {
      fakeStorage.setItem("other:key", "keep-me");
      rememberPasscode("2356789abcdefghj", "654321");
      rememberPasscode("9876532abcdefghj", "123456");
      expect(readRememberedPasscode("2356789abcdefghj")).toEqual({
        value: "654321",
        needed: true,
      });

      clearAllRememberedPasscodes();
      expect(readRememberedPasscode("2356789abcdefghj")).toEqual({
        value: null,
        needed: false,
      });
      expect(readRememberedPasscode("9876532abcdefghj")).toEqual({
        value: null,
        needed: false,
      });
      expect(fakeStorage.getItem("other:key")).toBe("keep-me");
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});

describe("TokimekiViewerClient single-attach & spawn-shell alignment", () => {
  it("stops before opening WebSocket when attach reports passcodeRequired without passcode", async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    const prevWs = (globalThis as { WebSocket?: unknown }).WebSocket;
    let wsConstructed = 0;

    class FakeWs {
      constructor() {
        wsConstructed += 1;
      }
    }

    (globalThis as { window?: unknown }).window = {
      location: { protocol: "https:", host: "tokiapi.app" },
    };
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeWs;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          session: "alice.locked",
          mode: "viewer",
          passcodeRequired: true,
          expiresAt: "2026-12-26T00:00:00.000Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    try {
      const metas: AttachMeta[] = [];
      let passcodePrompted = false;
      const client = new TokimekiViewerClient({
        code: "2356789abcdefghj",
        session: "t-2356789a",
        mode: "viewer",
        passcode: null,
        onWrite: () => {},
        onSnapshot: () => {},
        onState: () => {},
        onHostOnline: () => {},
        onError: () => {},
        onAttachMeta: (meta) => metas.push(meta),
        onPasscodeRequired: () => {
          passcodePrompted = true;
        },
      });
      client.start();
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      expect(wsConstructed).toBe(0);
      expect(passcodePrompted).toBe(true);
      expect(metas).toEqual([
        {
          session: "alice.locked",
          mode: "viewer",
          passcodeRequired: true,
          expiresAt: "2026-12-26T00:00:00.000Z",
        },
      ]);
      client.stop();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      globalThis.fetch = prevFetch;
      (globalThis as { WebSocket?: unknown }).WebSocket = prevWs;
    }
  });

  it("extracts invite code from webUrl fallback and preserves passcodeRequired in spawnShell", async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = globalThis.fetch;
    const prevWs = (globalThis as { WebSocket?: unknown }).WebSocket;

    const listeners = new Map<string, Array<(event: unknown) => void>>();
    const sent: string[] = [];

    class FakeWs {
      static readonly OPEN = 1;
      readyState = 1;
      binaryType = "arraybuffer";
      addEventListener(type: string, fn: (event: unknown) => void) {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      }
      send(data: string) {
        sent.push(data);
      }
      close() {
        this.readyState = 3;
      }
    }

    (globalThis as { window?: unknown }).window = {
      location: { protocol: "https:", host: "tokiapi.app" },
    };
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeWs;
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          session: "alice.dev",
          mode: "viewer",
          passcodeRequired: false,
          expiresAt: "2026-12-26T00:00:00.000Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    try {
      const client = new TokimekiViewerClient({
        code: "2356789abcdefghj",
        session: "t-placeholder",
        mode: "viewer",
        passcode: null,
        onWrite: () => {},
        onSnapshot: () => {},
        onState: () => {},
        onHostOnline: () => {},
        onError: () => {},
        onAttachMeta: () => {},
      });
      client.start();
      await new Promise((resolve) => setTimeout(resolve, 20));
      for (const fn of listeners.get("open") ?? []) fn({});

      // Hello should carry the authoritative session from /attach, not the placeholder.
      const hello = JSON.parse(sent[0] ?? "{}") as Record<string, unknown>;
      expect(hello.session).toBe("alice.dev");

      const spawnPromise = client.spawnShell({ shell: "zsh", cwd: "inherit", label: "tests" });
      const req = JSON.parse(sent[sent.length - 1] ?? "{}") as Record<string, unknown>;
      expect(req.type).toBe("spawn-shell");
      expect(req.shell).toBe("zsh");

      for (const fn of listeners.get("message") ?? []) {
        fn({
          data: JSON.stringify({
            v: 1,
            type: "spawn-shell-result",
            requestId: req.requestId,
            to: req.clientId,
            ok: true,
            session: "alice.dev-sh-1",
            webUrl: "https://tokiapi.app/#t-9876532abcdefghj",
            mode: "viewer",
            passcodeRequired: true,
            expiresAt: "2026-12-26T01:00:00.000Z",
          }),
        });
      }

      const outcome = await spawnPromise;
      expect(outcome).toEqual({
        ok: true,
        code: "9876532abcdefghj",
        session: "alice.dev-sh-1",
        mode: "viewer",
        passcodeRequired: true,
        webUrl: "https://tokiapi.app/#t-9876532abcdefghj",
        expiresAt: "2026-12-26T01:00:00.000Z",
      });
      client.stop();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      globalThis.fetch = prevFetch;
      (globalThis as { WebSocket?: unknown }).WebSocket = prevWs;
    }
  });
});
