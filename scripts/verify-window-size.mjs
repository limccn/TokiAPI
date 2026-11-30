// Window size presets on /tokimeki and /meki.
// Local-only: playwright is not a devDependency.
// Prerequisite: `npm run dev` on http://localhost:5173.
// The script inserts a throwaway signed-in user (verified phone) so both
// surfaces can render without the phone-binding gate, then deletes it.
// Usage: node scripts/verify-window-size.mjs
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const PW_CANDIDATES = [
  process.env.PLAYWRIGHT_MODULE,
  "playwright",
  "C:/Users/limc/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright",
].filter(Boolean);

let chromium;
for (const spec of PW_CANDIDATES) {
  try {
    ({ chromium } = require(spec));
    break;
  } catch {
    /* try the next candidate */
  }
}
if (!chromium) {
  console.error("playwright not found");
  process.exit(2);
}

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WRANGLER_JS = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const TEST_EMAIL = "window-size-e2e@local.test";
const TEST_PHONE = "+8613900000199";

function devVar(name) {
  const raw = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
  const line = raw
    .split("\n")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim().replace(/^"|"$/g, "") : "";
}

function d1(sql) {
  const out = execFileSync(
    process.execPath,
    [
      WRANGLER_JS,
      "d1",
      "execute",
      "cf-ai-gateway-db",
      "--local",
      "--config",
      "wrangler.jsonc",
      "--command",
      sql,
      "--json",
    ],
    { encoding: "utf8", cwd: ROOT },
  );
  return JSON.parse(out)[0]?.results ?? [];
}

async function sessionCookie() {
  const now = Math.floor(Date.now() / 1000);
  d1(
    `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email='${TEST_EMAIL}'); DELETE FROM users WHERE email='${TEST_EMAIL}';`,
  );
  d1(
    `INSERT INTO users (email, name, role, status, balance, email_verified, phone_number, phone_number_verified, welcome_seen_at, created_at, updated_at) VALUES ('${TEST_EMAIL}', 'Window Size E2E', 'member', 'active', 0, 1, '${TEST_PHONE}', 1, ${now}, ${now}, ${now});`,
  );
  const userId = d1(`SELECT id FROM users WHERE email='${TEST_EMAIL}';`)[0]?.id;
  if (userId === undefined) throw new Error("failed to insert the throwaway user");
  const token = `sess_${randomBytes(16).toString("hex")}`;
  d1(
    `INSERT INTO sessions (token, user_id, expires_at, created_at, updated_at) VALUES ('${token}', ${userId}, ${now + 3600}, ${now}, ${now});`,
  );
  const signature = Buffer.from(
    await crypto.subtle.sign(
      "HMAC",
      await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(devVar("BETTER_AUTH_SECRET")),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      ),
      new TextEncoder().encode(token),
    ),
  ).toString("base64");
  return `${token}.${signature}`;
}

async function cleanupUser() {
  d1(
    `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email='${TEST_EMAIL}'); DELETE FROM users WHERE email='${TEST_EMAIL}';`,
  );
}
const ALL = ["Auto", "60×48", "80×24", "120×40", "120×18"];
const PHONE = ["Auto", "60×48"];
const WIDE_SHORT = ["Auto", "60×48", "80×24", "120×18"];
const NARROW_TALL = ["Auto", "60×48", "80×24"];

const passed = [];
const failed = [];

function check(name, ok, detail = "") {
  if (ok) {
    passed.push(name);
    console.log(`PASS  ${name}`);
  } else {
    failed.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function labels(page) {
  const group = page.getByRole("group", { name: "Window size" });
  await group.waitFor({ state: "visible", timeout: 15000 });
  return group.getByRole("button").allTextContents();
}

async function expectLabels(page, name, expected) {
  const joined = expected.join("|");
  try {
    await page.waitForFunction(
      (want) => {
        const group = [...document.querySelectorAll('[role="group"]')].find(
          (element) => element.getAttribute("aria-label") === "Window size" && element.offsetParent !== null,
        );
        if (group === undefined) return false;
        const actual = [...group.querySelectorAll("button")]
          .map((button) => button.textContent?.trim() ?? "")
          .join("|");
        return actual === want;
      },
      joined,
      { timeout: 5000 },
    );
  } catch {
    /* report the labels that were actually on screen */
  }
  const actual = (await labels(page)).map((text) => text.trim());
  check(name, actual.join("|") === joined, `got [${actual.join(", ")}]`);
  return actual;
}

async function openHubSizes(page) {
  await page.goto(`${BASE}/tokimeki/host`, { waitUntil: "networkidle" });
  const advanced = page.locator("summary", { hasText: "Advanced options" });
  await advanced.waitFor({ state: "visible", timeout: 20000 });
  await advanced.click();
  await page.getByRole("group", { name: "Window size" }).waitFor({ state: "visible" });
}

async function openMekiSizes(page) {
  await page.goto(`${BASE}/meki`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  if (page.url().includes("/bind-phone") || page.url().includes("/login")) {
    throw new Error(`meki redirected to ${page.url()}`);
  }
  await page.getByRole("button", { name: "New session" }).click();
  await page.getByRole("dialog").getByRole("group", { name: "Window size" }).waitFor({
    state: "visible",
    timeout: 15000,
  });
}

let browser;
try {
const browserHandle = await chromium.launch({ headless: true });
browser = browserHandle;
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const cookieValue = await sessionCookie();
await context.addCookies([
  { name: "better-auth.session_token", value: cookieValue, url: BASE },
]);
const page = await context.newPage();
page.on("pageerror", (error) => console.log(`pageerror: ${error.message}`));

const sessionRes = await page.request.get(`${BASE}/api/auth/get-session`);
const sessionJson = await sessionRes.json();
check(
  "throwaway session is signed in",
  sessionRes.ok() && sessionJson?.user?.email === TEST_EMAIL,
  `status=${sessionRes.status()}`,
);

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHubSizes(page);
  await expectLabels(page, "hub desktop shows five sizes", ALL);

  await page.getByRole("group", { name: "Window size" }).getByRole("button", { name: "120×40" }).click();
  const pressedWide = await page
    .getByRole("group", { name: "Window size" })
    .getByRole("button", { name: "120×40" })
    .getAttribute("aria-pressed");
  check("hub selects 120×40", pressedWide === "true", `aria-pressed=${pressedWide}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectLabels(page, "hub phone hides landscape sizes", PHONE);
  const pressedAuto = await page
    .getByRole("group", { name: "Window size" })
    .getByRole("button", { name: "Auto" })
    .getAttribute("aria-pressed");
  check("hub phone resets a hidden size to Auto", pressedAuto === "true", `aria-pressed=${pressedAuto}`);

  await page.getByRole("group", { name: "Window size" }).getByRole("button", { name: "60×48" }).click();
  const pressedPortrait = await page
    .getByRole("group", { name: "Window size" })
    .getByRole("button", { name: "60×48" })
    .getAttribute("aria-pressed");
  check("hub phone can select 60×48", pressedPortrait === "true", `aria-pressed=${pressedPortrait}`);

  await page.setViewportSize({ width: 1000, height: 420 });
  await expectLabels(page, "hub wide-short hides 120×40 only", WIDE_SHORT);

  await page.setViewportSize({ width: 640, height: 900 });
  await expectLabels(page, "hub narrow-tall hides 120-column sizes", NARROW_TALL);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expectLabels(page, "hub desktop restores every size", ALL);
} catch (error) {
  check("hub flow", false, error instanceof Error ? error.message : String(error));
}

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMekiSizes(page);
  await expectLabels(page, "meki desktop shows five sizes", ALL);

  await page.getByRole("dialog").getByRole("button", { name: "120×18" }).click();
  const pressed = await page
    .getByRole("dialog")
    .getByRole("button", { name: "120×18" })
    .getAttribute("aria-pressed");
  check("meki selects 120×18", pressed === "true", `aria-pressed=${pressed}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectLabels(page, "meki phone hides landscape sizes", PHONE);
  const pressedAuto = await page
    .getByRole("dialog")
    .getByRole("button", { name: "Auto" })
    .getAttribute("aria-pressed");
  check("meki phone resets a hidden size to Auto", pressedAuto === "true", `aria-pressed=${pressedAuto}`);

  await page.setViewportSize({ width: 1000, height: 420 });
  await expectLabels(page, "meki wide-short hides 120×40 only", WIDE_SHORT);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expectLabels(page, "meki desktop restores every size", ALL);
} catch (error) {
  check("meki flow", false, error instanceof Error ? error.message : String(error));
}

console.log(`\n${passed.length} passed, ${failed.length} failed`);
} finally {
  await browser?.close();
  await cleanupUser();
}
console.log("cleaned up throwaway user");
if (failed.length > 0) {
  for (const item of failed) console.log(`  - ${item}`);
  process.exit(1);
}
