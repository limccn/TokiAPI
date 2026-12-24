// 轻量只读部署 Preflight 与发布后免登录烟测（Phase 2：12-24-tokimeki-ops-hardening）。
//
// 用法：
//   node scripts/deploy-preflight.mjs --env stg  --phase pre [--check-resources]
//   node scripts/deploy-preflight.mjs --env prod --phase pre [--check-resources]
//   node scripts/deploy-preflight.mjs --env stg  --phase post
//   node scripts/deploy-preflight.mjs --env prod --phase post
//
// 约束：全程严格只读，不修改本地文件或远端数据；不以 `wrangler deploy --dry-run` 作为资源就绪判据。
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function readArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : null;
}

const envName = readArg("--env");
const phase = readArg("--phase");
const checkResources = process.argv.includes("--check-resources");

if (!["stg", "prod"].includes(envName ?? "") || !["pre", "post"].includes(phase ?? "")) {
  console.error(
    "Usage: node scripts/deploy-preflight.mjs --env <stg|prod> --phase <pre|post> [--check-resources]",
  );
  process.exit(2);
}

const configFile = envName === "stg" ? "wrangler.stg.jsonc" : "wrangler.prod.jsonc";
const configPath = join(ROOT, configFile);

function stripJsonComments(raw) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < raw.length && raw[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

if (!existsSync(configPath)) {
  console.error(`[preflight] FAIL: ${configFile} not found at ${configPath}`);
  process.exit(1);
}

let cfg;
try {
  cfg = JSON.parse(stripJsonComments(readFileSync(configPath, "utf8")));
} catch (error) {
  console.error(`[preflight] FAIL: could not parse ${configFile}:`, error);
  process.exit(1);
}

let failures = 0;
function ok(msg) {
  console.log(`  [PASS] ${msg}`);
}
function fail(msg, hint) {
  failures += 1;
  console.error(`  [FAIL] ${msg}`);
  if (hint) {
    console.error(`         Next: ${hint}`);
  }
}

function runWrangler(args) {
  const res = spawnSync("npx", ["wrangler", ...args], {
    cwd: ROOT,
    shell: true,
    encoding: "utf8",
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

async function runPre() {
  console.log(`\n[preflight:pre] env=${envName} config=${configFile} worker=${cfg.name ?? "(missing)"}`);

  if (typeof cfg.name === "string" && cfg.name.length > 0) {
    ok(`worker name = ${cfg.name}`);
  } else {
    fail("missing worker name", `set "name" in ${configFile}`);
  }

  const routes = Array.isArray(cfg.routes) ? cfg.routes : [];
  const legacyRoutes = routes.filter((r) => typeof r?.pattern === "string" && r.pattern.includes("lmlh.net"));
  if (legacyRoutes.length === 0) {
    ok(`routes clean (${routes.length} custom domains, zero lmlh.net)`);
  } else {
    fail(
      `retired lmlh.net routes present: ${legacyRoutes.map((r) => r.pattern).join(", ")}`,
      `remove lmlh.net entries from ${configFile}`,
    );
  }

  const vars = cfg.vars ?? {};
  const betterAuthUrl = typeof vars.BETTER_AUTH_URL === "string" ? vars.BETTER_AUTH_URL : "";
  try {
    const parsed = new URL(betterAuthUrl);
    if (parsed.protocol === "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
      ok(`BETTER_AUTH_URL = ${betterAuthUrl}`);
    } else {
      fail(`invalid BETTER_AUTH_URL (${betterAuthUrl})`, "set a real https:// origin");
    }
  } catch {
    fail(`unparseable BETTER_AUTH_URL (${betterAuthUrl})`, "set a valid https:// origin");
  }

  const apiDomain = typeof vars.API_DOMAIN === "string" ? vars.API_DOMAIN : "";
  if (apiDomain.length > 0 && !apiDomain.includes("lmlh.net")) {
    ok(`API_DOMAIN = ${apiDomain}`);
  } else {
    fail(`invalid API_DOMAIN (${apiDomain})`, `set API_DOMAIN in ${configFile}`);
  }

  const ghClientId = typeof vars.GITHUB_CLIENT_ID === "string" ? vars.GITHUB_CLIENT_ID : "";
  if (ghClientId.length > 0 && !ghClientId.toLowerCase().includes("placeholder")) {
    ok(`GITHUB_CLIENT_ID set (${ghClientId.slice(0, 6)}...)`);
  } else {
    fail(`placeholder/empty GITHUB_CLIENT_ID (${ghClientId})`, "set real GitHub OAuth client ID");
  }

  const billingProducer = (cfg.queues?.producers ?? []).find((p) => p.binding === "BILLING_QUEUE");
  if (billingProducer && billingProducer.queue === vars.BILLING_QUEUE_NAME) {
    ok(`BILLING_QUEUE_NAME matches producer (${vars.BILLING_QUEUE_NAME})`);
  } else {
    fail(
      `BILLING_QUEUE_NAME (${vars.BILLING_QUEUE_NAME}) != producer (${billingProducer?.queue})`,
      "align BILLING_QUEUE_NAME with queues.producers[BILLING_QUEUE].queue",
    );
  }

  // Remote D1 migration parity check
  const mig = runWrangler(["d1", "migrations", "list", "DB", "--remote", "--config", configFile]);
  if (mig.status === 0) {
    const noPending = mig.stdout.includes("No migrations to apply");
    ok(noPending ? "remote D1 migrations: up to date" : "remote D1 migrations: pending migrations detected (will apply on deploy)");
  } else {
    fail(
      "failed to query remote D1 migrations",
      `run \`npx wrangler d1 migrations list DB --remote --config ${configFile}\` to inspect`,
    );
  }

  if (checkResources) {
    const dbId = cfg.d1_databases?.[0]?.database_id;
    const d1 = runWrangler(["d1", "list", "--json"]);
    if (d1.status === 0 && dbId && d1.stdout.includes(dbId)) {
      ok(`D1 database exists in account (${dbId})`);
    } else {
      fail(`D1 database ${dbId ?? "(missing)"} not found via wrangler d1 list`, "verify database_id in Cloudflare account");
    }

    const kvId = cfg.kv_namespaces?.[0]?.id;
    const kv = runWrangler(["kv", "namespace", "list"]);
    if (kv.status === 0 && kvId && kv.stdout.includes(kvId)) {
      ok(`KV namespace exists in account (${kvId})`);
    } else {
      fail(`KV namespace ${kvId ?? "(missing)"} not found via wrangler kv namespace list`, "verify KV id in Cloudflare account");
    }

    const queues = runWrangler(["queues", "list"]);
    const queueNames = (cfg.queues?.producers ?? []).map((p) => p.queue);
    const missingQueues = queueNames.filter((q) => !queues.stdout.includes(q));
    if (queues.status === 0 && missingQueues.length === 0) {
      ok(`Queues exist in account (${queueNames.join(", ")})`);
    } else {
      fail(`missing queues: ${missingQueues.join(", ")}`, "create queues via `wrangler queues create` before deploy");
    }
  }
}

async function runPost() {
  const vars = cfg.vars ?? {};
  const platformOrigin = String(vars.BETTER_AUTH_URL ?? "").replace(/\/$/, "");
  const apiOrigin = `https://${String(vars.API_DOMAIN ?? "")}`;
  console.log(`\n[preflight:post] env=${envName} platform=${platformOrigin} api=${apiOrigin}`);

  const probes = [
    {
      name: `GET ${platformOrigin}/ -> 200`,
      url: `${platformOrigin}/`,
      check: async (res) => res.status === 200,
    },
    {
      name: `GET ${platformOrigin}/api/health -> 200 tokiapi`,
      url: `${platformOrigin}/api/health`,
      check: async (res) => {
        if (res.status !== 200) return false;
        const j = await res.json();
        return j?.ok === true && j?.service === "tokiapi";
      },
    },
    {
      name: `GET ${apiOrigin}/api/health -> 200 tokiapi`,
      url: `${apiOrigin}/api/health`,
      check: async (res) => {
        if (res.status !== 200) return false;
        const j = await res.json();
        return j?.ok === true && j?.service === "tokiapi";
      },
    },
    {
      name: `GET ${platformOrigin}/api/config -> exact origins`,
      url: `${platformOrigin}/api/config`,
      check: async (res) => {
        if (res.status !== 200) return false;
        const j = await res.json();
        return j?.apiBaseUrl === apiOrigin && j?.platformBaseUrl === platformOrigin;
      },
    },
    {
      name: `GET ${platformOrigin}/v1/models -> 301/308 ${apiOrigin}/v1/models`,
      url: `${platformOrigin}/v1/models`,
      check: async (res) =>
        (res.status === 301 || res.status === 308) &&
        res.headers.get("location") === `${apiOrigin}/v1/models`,
    },
    {
      name: `GET ${apiOrigin}/ -> 301/308 ${platformOrigin}/`,
      url: `${apiOrigin}/`,
      check: async (res) =>
        (res.status === 301 || res.status === 308) &&
        res.headers.get("location") === `${platformOrigin}/`,
    },
  ];

  for (const probe of probes) {
    try {
      const res = await fetch(probe.url, { redirect: "manual" });
      if (await probe.check(res)) {
        ok(probe.name);
      } else {
        fail(
          `${probe.name} (got status=${res.status} location=${res.headers.get("location") ?? "none"})`,
          `inspect ${probe.url} with curl -i`,
        );
      }
    } catch (error) {
      fail(
        `${probe.name} (network error: ${error instanceof Error ? error.message : String(error)})`,
        "check DNS / TLS / Worker route status",
      );
    }
  }
}

if (phase === "pre") {
  await runPre();
} else {
  await runPost();
}

if (failures > 0) {
  console.error(`\n[preflight] FAILED (${failures} issue(s))`);
  process.exit(1);
}
console.log("\n[preflight] ALL CHECKS PASSED");
