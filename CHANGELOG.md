# Changelog

All notable changes to TokiAPI are documented here. Format: Keep a Changelog; dates are UTC+8 release days.

## Unreleased — 2026-12-24

### Security & Billing

- **`ADMIN_EMAILS` email verification boundary** (`a397a08`) — `promoteAdminIfListed` now requires `emailVerified === true` (aligned with the phone-binding gate bypass), closing privilege escalation via unverified `changeEmail`; `afterEmailVerification` now triggers immediate promotion upon verification.
- **Anthropic cached-token billing** (`a397a08`) — unified `normalizeAnthropicInputTokens` across `parseUsage`, `createStreamToOpenAITransform`, and `createAnthropicUsageDetector`, summing Anthropic's disjoint `input_tokens + cache_creation_input_tokens + cache_read_input_tokens` into `promptTokens` while billing only `cache_read_input_tokens` at the cached rate.
- **Idle-timeout guard** (`a397a08`) — `readJsonBodyWithIdleTimeout` now tracks `idleTimedOut` and throws `"Upstream body idle timeout"` instead of parsing truncated bytes on stalled non-streaming upstream responses.
- **`*.lmlh.net` retirement** (`a397a08`) — removed legacy `E2E_STG=1` / `lmlh.net` references from scripts and test fixtures; staging (`cf-ai-gateway-staging`) moved to `stg.tokiapi.app` / `stg-api.tokiapi.app`.

### Tokimeki console, hub & mobile attach (2026-12)

- **Anonymous invite passcode & window size** (`52b80c2`) — `POST /api/tokimeki/anon-host` accepts optional `passcodeRequired`; anonymous hub shares passcode & 5-tier window size presets (`60×48` portrait, `120×18` landscape, etc.) and injects `TOKIMEKI_PASSCODE` / `TOKIMEKI_WINDOW_SIZE` into commands and JSON config.
- **`/meki` pagination, filters & token config guide** (`d3ded82`) — 8/page client-side pagination on `/meki/sessions` and `/meki/tokens`, status filters (`active`/`revoked`/`expired`, default `active`), and copyable env + `~/.tokimeki/config.json` setup cards.
- **Mobile attach viewport & composer fixes** (`7b978ef`) — 16px viewer inputs to prevent mobile zoom, `interactive-widget=resizes-content` viewport handling, and cursor/scroll/height restoration across composer remounts.
- **Host JWT share API & config v1 / credential line** (`517fb17`) — added `POST /api/tokimeki/host/invite` plus `tokimeki-config.json` (v1 envelope) and `0.1.12+` credential-line copy/download surfaces.
- **ACP catalog sync** (`9dd3127`) — added Kimi, Qoder, CodeBuddy, ZCode, and omp to the Tokimeki ACP launcher catalog.
- **GitHub entry points** (`ced892d`) — added GitHub icon links in `/tokimeki`, desktop console sidebar, and `/meki` footer (`Powered by tokimeki`).

### Tokimeki /meki console + QR share (2026-11-27)

- **`/meki` merged console** — the old `/tokimeki/sessions` and `/tokimeki/tokens` pages are merged
  into `/meki` with `/meki/sessions` and `/meki/tokens`; legacy paths redirect. The overview shows a
  one-row, three-column namespace / sessions / tokens summary (namespace copy) and capped two-column
  card sections (`View all`).
- **QR sharing** — `/tokimeki` step 3 and the session share surfaces render a locally generated QR
  code above the share link, with a centered Toki mark and a long-press/right-click save hint;
  redundant “Hidden when Browser access is off.” copy is removed. `qrcode.react` is the only new
  dependency.
- **New session** — Full session (host token + host command + one-time share link) or Share link
  only (invite-only). The inline form keeps the namespace fixed, edits only the slug, places the
  passcode above window size, and uses TTL presets 1h/8h/24h/7d.
- **Compact session cards and Share dialog** — icon-only Share/Revoke, two-column cards, cleaned-up
  row text and compact 24h dates; the row Share dialog creates the link on open (default TTL) with
  no second step, and closes via its X only.
- **Hub direct entries** — `/tokimeki/host` and `/tokimeki/attach` skip the install step and lock the
  action; `/tokimeki` now renders one centered large card containing the header, step navigation,
  and active form.
- **Typography** — unified 24/18/14/12/11 role scale across the hub, `/meki` pages, and dialogs;
  labels/step pills at 12px, card primary identifiers at 14px (session/jti mono, token name sans),
  micro chips at 11px, section headings tracking-tight. Hub Dashboard/Sign in collapse to icon-only
  buttons below `sm`.

## v0.1.1 — 2026-11-23

### Tokimeki integration (three-task batch)

- **`/tokimeki` hub redesigned as a 3-step wizard** — install (with skip-next-time cookie),
  host/attach step, and command step. Signed-in users get collapsible advanced options:
  session rename/regenerate, 6-digit passcode, window-size presets, browser access,
  viewer/listener mode, and share-link TTL presets (1h/8h/24h/7d). Anonymous flow unchanged
  (server-side anon TTL).
- **Multi-line shell scripts** — generated host/attach commands now set each `TOKIMEKI_*`
  variable on its own line (`export` / `$env:` / `set`) with the `tokimeki …` command on the
  last line, fixing pwsh/powershell/cmd parsing failures and silent argument swallowing in
  cmd. Config-mode (`TOKIMEKI_CONFIG` v1 envelope) uses per-shell quote-safe assignment.
- **`tokimeki-config.json` download** — step 3 offers the v1 `TOKIMEKI_CONFIG` envelope as a
  file download; the CLI accepts it as JSON input (passcode / window size included when set).
- **Attach step split into two methods** — link redemption (single Link input) above a
  divider, manual Session + Token below; unified mono font and example placeholders across
  the three manual inputs.
- **Share message copy** — "Copy share message" in Session details copies an English
  join note with the invite link, session name, and token.
- **Collapsible state indicators** — every option collapsible shows a ▼/▲ triangle.
- **Console pages redesigned as card lists** — `/tokimeki/sessions` and `/tokimeki/tokens`
  replace tables with mobile-first cards; dialogs use the wizard's segment/switch/command-block
  controls. Shared Switch resized to 44×24 (WCAG 2.5.8 pointer target).
- **Web viewer** — fixed-window (`display.fixed`) scaling, tab-scoped passcode memory, mobile
  control pad (2×6 portrait / 1×12 landscape) with latched modifiers, soft-keyboard toggle with
  buffered composer, fit-screen toggle for portrait horizontal scrolling, English-only mobile
  terminal UI; TUI/reflow e2e cases added.

### Fixed

- Signing in from the hub now returns to `/tokimeki` (redirect state) instead of the dashboard.
- Cross-flow result leak: generating attach no longer shows the previous host result card.
- Command block restyled per `/keys` CopyBlock: icon-only copy floating top-right, single-line
  horizontal scroll (removes tall wrapped blocks).
- Attach passcode is validated per shell safety only (relay accepts arbitrary values), not the
  6-digit shape.

### Internal

- Staging deployment updated (`cf-ai-gateway-staging`); production deployed via the
  `wrangler.prod.jsonc` fork through `scripts/deploy.mjs`.
- Local Playwright audits (wizard + console, 3 viewports, anon/signed-in) and staging/production
  live e2e smoke (20/20) recorded per task in `.trellis/tasks/archive/2026-11/`.
