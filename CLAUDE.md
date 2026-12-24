# CLAUDE.md — TokiAPI

> 本文件是仓库知识入口（2026-08-28 重建；2026-10-14 随「Deploy to Cloudflare 一键发布适配」重写环境/部署两章）：合并了原 `docs/` 下 6 份文档的要点。
> 原文档已移管至本地 Trellis spec（`.trellis/spec/governance/`，**不入 git、不随仓库分发**——本文各处 `.trellis/*` 路径均为本地内部 spec，开源仓库里不存在）；全量细节在那里，本文档是已提交的权威摘要与索引。
> 开发任务流程另见 `.trellis/workflow.md`（同为本地文件，不随仓库分发）。

## 项目概览

OpenAI 兼容的 **AI API 网关**：单入口代理多家模型供应商（OpenAI 兼容 + Anthropic 原生格式转换），提供团队 key 管理、预付费余额计费、限流、响应缓存、用量分析、Web 管理台。**100% Cloudflare**（Workers / D1 / KV / Queues），无外部服务。SDK 只换 base URL 即可接入。支持 **Deploy to Cloudflare 一键部署**（资源自动供给 + 回写）。

- 管理 API：`/api/*`（Better Auth 会话鉴权，角色 admin/member）；代理 API：`/v1/*`、`/anthropic/*`（网关 key 鉴权）。
技术栈（分层）：

| 层 | 技术 |
| --- | --- |
| Runtime | Cloudflare Workers（单 Worker，`nodejs_compat`；Wrangler v4+）、Hono |
| Data | D1（SQLite，Drizzle ORM）、KV（缓存 + 限流计数）、Queues（用量聚合） |
| Auth | Better Auth（邮箱密码 + GitHub OAuth，D1 adapter） |
| Validation | Zod（`zod` v4 + `@hono/zod-validator`） |
| Frontend | React 19、React Router v7、Vite、Tailwind CSS v4、shadcn-style UI、React Query |
| Quality | TypeScript strict、ESLint（flat config）、Vitest + Miniflare、drizzle-kit migrations |
- 线上实例：生产 `https://tokiapi.app`（公开 API `https://api.tokiapi.app`）由维护者 fork（`wrangler.prod.jsonc`，gitignored）部署；历史旧域保留绑定为**跳转别名**（域分流自动 301/308，2026-11-03 域名迁移；具体域名见本地 governance spec）。**staging 环境已退役**（退役 runbook 见本地 `governance/stg-retirement.md`）。

## 部署配置（jsonc 双形态）

> 2026-10-14 起**旧渲染管线（toml 模板 + 段感知渲染脚本）整体拆除**，`wrangler.toml` 是历史名词。配置 = 两份 jsonc：

| 形态 | 文件 | 内容 | 谁在用 |
| --- | --- | --- | --- |
| 提交入库 | `wrangler.jsonc` | 占位资源 id（一键部署自动供给并回写真实 id）+ `[vars]` 28 键安全缺省 + **无 routes / 无 env / 无 placement** | 本地 dev / test / CI、一键部署（Workers Builds）、手动部署的缺省 |
| 维护者 fork | `wrangler.prod.jsonc`（gitignored） | 真实域名 routes（管理台域 + API 域，`custom_domain`）+ 真实 D1/KV id + 个性化 vars + placement | 仅 `npm run deploy` 自动选中 |

- 选择逻辑在 `scripts/deploy.mjs`：fork 存在 → 用 fork；否则用 jsonc。**防呆语义**：维护者肌肉记忆 `npm run deploy` 误用占位 id 覆盖真实生产 worker 绑定，在结构上不可能。
- `--dry-run` 旗标：`npm run deploy -- --dry-run` 只 build + 打印选中配置与将执行的远程命令（AC6 验证路径）。
- **三条写配置陷阱**（详见 `wrangler.jsonc` 头注）：① 占位 id 是按钮期望的形态，本地 miniflare 不校验真实存在；② **`wrangler deploy --dry-run` 不校验 `[[queues.producers]]` 指向的队列是否存在**——dry-run 绿只证明配置结构合法，资源就绪以账号侧实查为准（`wrangler queues list` / `wrangler kv namespace list`）；③ **queue() 按队列名精确比对分流**——`BILLING_QUEUE_NAME` `[vars]` 必须与 producers 里 BILLING_QUEUE 的 `queue` 字面一致，漂移 = 计费批静默落进用量分支（不扣费且账上无痕），改队列名两处一起改（`tests/config-fork.test.ts` 钉此不变式）。
- **Tokimeki 配置面**：`TOKIMEKI_JWT_ISSUER` / `TOKIMEKI_JWT_AUDIENCE` / `TOKIMEKI_JWT_TTL_SECONDS` / `TOKIMEKI_RELAY_URL` / `TOKIMEKI_ANON_HOST_TTL_SECONDS` 是非敏感 `[vars]`（缺省安全：issuer/relay 空，匿名 TTL 86400）；ES256 私钥仍走 `wrangler secret put`，键名已进 `tests/config-fork.test.ts` 的 secret 扫描（不得出现在任何 jsonc，含注释）。**隐式开关**：没有 `TOKIMEKI_ENABLED`；`TOKIMEKI_JWT_PRIVATE_JWK` 缺失/非法 = 功能关闭（`/api/config.tokimekiEnabled=false`；`/token`、`/invites*`、`/anon-host`、`/attach/cli` 503，`/api/tokimeki/jwks.json` 404）。`TOKIMEKI_RELAY_URL` 独立控制命令/链接生成与 WS 代理（空 = `relay_not_configured`）。
- **Tokimeki v1.2 模块**（`src/routes/tokimeki/`）：任务 1 的 `/token`、`/tokens` 与公开 JWKS `/api/tokimeki/jwks.json`；任务 2 的 `GET /namespace`、`POST/GET /invites`、`DELETE /invites/:id`、`POST /invites/:id/token`、公开 `POST /attach`（一次性 cookie）、`POST /attach/cli`（CLI Session JWT）、`GET /ws`（WS 代理，剥离 TURN）；任务 3 的公开 `POST /anon-host`（4 位 namespace + 双词 slug + 24h Host JWT + invite）。invite 只存 code 哈希；`passcodeRequired` 只表示 D 的 passcode，不是 6–8 位 session token。Hub 支持 env 与 `TOKIMEKI_CONFIG` 两种启动命令。`/attach`、`/attach/cli` 用 credential 桶，`/anon-host` 用独立 `TOKIMEKI_ANON_LIMIT` 桶（10/60s）。
- **`.npmrc` 把 `@limccn` 固定到 npmjs**：`@limccn/tokimeki-protocol` 是公开包，CI / Workers Builds 没有 GitHub Packages token；不要删除该文件或把 lockfile 的 `resolved` 改回 `npm.pkg.github.com`（会 401）。
- 迁移形态：`drizzle/` 迁移用 **binding 名**引用（`wrangler d1 migrations apply DB --remote`）；`npm run deploy` 在 deploy 前自动执行。**D1 迁移只增不改**（保证 `wrangler rollback` 兼容旧版本）；回滚用 `wrangler rollback`，勿改已应用迁移。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | Vite dev server（Worker + SPA，Miniflare 绑定；读 `wrangler.jsonc` + `.dev.vars`） |
| `npm run build` | 构建 React SPA 到 `dist/`（vite 插件按 jsonc 的 assets 配置产 `dist/client`） |
| `npm test` | Vitest 全量（Miniflare：D1/KV/Queues）；**全量须加 `--maxWorkers=2`**（并发 isolate OOM） |
| `npm run typecheck` / `npm run lint` | 3 个 tsconfig 类型检查 / ESLint |
| `npm run db:generate` / `db:migrate` / `db:seed` | Drizzle 迁移生成 / 本地应用（`--local --config wrangler.jsonc`）/ 本地种子价格表 |
| `npm run render:modelcaps` | 重算 modelcap 档位（改 `MODELCAP_*` 常数或档位后手动跑） |
| `npm run deploy` | `scripts/deploy.mjs`：build → 远程迁移 → `wrangler deploy`（自动选 jsonc/prod fork） |
| `npm run deploy -- --dry-run` | 预览：只 build，打印选中配置与远程命令，不触碰远端 |

## Git 运用规范（最高约束）

> 全量：`.trellis/spec/governance/git-workflow.md`；分支职责/保护/历史事件：`governance/branching.md`。

### 分支模型

| 分支 | 职责 |
| --- | --- |
| `develop` | 唯一 trunk，始终可部署；只接受特性 merge 提交与治理 docs，**禁止直接提交特性代码** |
| `feat/<name>` | 特性开发，合并进 develop 后即删（短生命周期） |
| `staging` / `production` | 发布指针分支，平常不开发，发布时推进 |
| `main` | 仅大版本（语义断代）；**一键部署按钮与 Workers Builds 从 main 构建发布** |

### 特性开发流程（强制 5 步）

```bash
git checkout develop && git pull origin develop    # ① 基于最新 trunk
git checkout -b feat/<kebab-case>                  # ② 开发（提交可多个）

git rebase develop && git reset --soft develop \
  && git commit -m "feat(scope): 一句话摘要 — 要点1、要点2"   # ③ squash 为单提交

git checkout develop && git merge --no-ff feat/<name> \
  -m "Merge feat/<name> into develop: <与 squash 摘要一致>"   # ④ --no-ff 合并

git branch -d feat/<name>                          # ⑤ 删除
```

每个特性在 develop 上 = **1 个 squash 提交 + 1 个 merge 节点**；merge 信息与 squash 摘要一致（`git log --first-parent develop` 可读）。

### 提交前缀

`feat` / `fix` / `test` / `docs` / `chore` / `release`；中文描述，` — ` 分隔要点，scope 可选（`fix(deploy)`）。大版本在 main 打 tag（`v2.0.0`）。

### 红线

1. 禁止直接向 develop 提交特性代码（治理 docs 除外）。
2. 禁止重写已共享历史（develop/staging/production 均已推送 origin）。
3. 历史重写前必须先建备份 tag `backup/<name>-<yyyymmdd>`，完成后更新 branching.md 历史事件记录。
4. stash 随用随清。
5. 删分支前核验已合并（`git diff develop <branch>` 为空或仅剩有意差异）。
6. 多会话协作：重写/删除/reset 前先 `git rev-parse` 校验分支状态，可能影响其他会话的操作先声明。

> push / PR / 发布由仓库所有者（limccn）执行；自动化与助手不得擅自 push。
> 分支保护规则见 `governance/branching.md`。

## 环境与配置（三类）

> 全量键清单：本地 `.trellis/spec/governance/config-inventory.md`；各键权威注释在 `wrangler.jsonc` 与 `.dev.vars.example`（提交入库的模板）。

1. **真实 secrets**（`BETTER_AUTH_SECRET` / `GATEWAY_SECRET_KEY` / `GITHUB_CLIENT_SECRET` / `RESEND_API_KEY` / `SMS_ACCESS_KEY_ID` / `SMS_ACCESS_KEY_SECRET`）→ **绝不进任何 jsonc / 文档 / 代码**。生产走 `wrangler secret put`（每环境独立；`GATEWAY_SECRET_KEY` 与 `BETTER_AUTH_SECRET` 分别随机生成、不得相同）；本地 dev 走 `.dev.vars`（gitignored，复制自 `.dev.vars.example`）；一键部署在 setup 页输入。
2. **个性化 vars**（PII 与环境差异值 `BETTER_AUTH_URL` / `GITHUB_CLIENT_ID` / `ADMIN_EMAILS`，加策略开关 `CACHE_ENABLED` / `EMAIL_VERIFICATION_ENABLED` / `EMAIL_ACCOUNT_ADMIN_PROMOTION_ENABLED` / `SMS_AUTH_ENABLED`、发件地址 `EMAIL_FROM`（空 = 内置 `notify@tokiapi.app`；自部署须填自己 Resend 已验证域名下的地址）、三档赠金金额 `SIGNUP_BONUS_AMOUNT`（手机验证）/ `EMAIL_VERIFY_BONUS_AMOUNT`（邮箱绑定）/ `GITHUB_BIND_BONUS_AMOUNT`（注册后绑定 GitHub，11-08 新增，缺省 5、0/非法 = 不赠）与短信面 `SMS_ALLOWED_PHONES` / `SMS_SIGN_NAME` / `SMS_TEMPLATE_CODE` / `SMS_TEMPLATE_CODE_RESET` / `SMS_TEMPLATE_PARAM` 等）→ `wrangler.jsonc` `[vars]` 承载**安全缺省**（开关缺省一律关闭；`ADMIN_EMAILS` 空 = 无人自动提权（登录不受限）；**两处收件人白名单空 = 全放行**，短信非空但全非法 = 全拒 fail-closed，见关键坑）；部署后按收尾清单用 Dashboard vars 或维护者 fork 覆盖；本地覆盖走 `.dev.vars`（**只影响本地 dev**）。
3. **基础设施资源 ID**（D1 database_id、KV id、Queue 名、worker 名、自定义域名）→ jsonc 字面量。提交形态是**占位 id**（按钮自动供给后回写真实值）；维护者把真实 id 与域名 routes 放进 `wrangler.prod.jsonc`。资源命名式 **`<worker 名>-<purpose>`**。域名是安全敏感值：提交形态**刻意零域名**（`tests/config-fork.test.ts` 断言不含维护者域名）。

**关键坑（仍然成立）**：

- `BETTER_AUTH_URL` 同时是双域名分流的「平台域」真源（`new URL(BETTER_AUTH_URL).hostname`，见 `src/lib/domains.ts`）。缺省 localhost 是已知错误值特征：管理面（`/api/*` 与 SPA）会被 301 到 `https://localhost/...`，`/v1` 照常——**部分可用**，部署后必须改成实际 origin。
- GitHub OAuth 回调必须精确等于 `https://<origin>/api/auth/callback/github`（origin 与 `BETTER_AUTH_URL` 一致）；`ADMIN_EMAILS`（11-06 起）是**自动提权名单**：名单内邮箱的账号注册/登录即 admin（只升不降），**空 = 无人自动提权**；GitHub 登录本身不受名单限制（2026-11-06 起开放注册）。
- **两处收件人白名单语义相同：空 = 全放行**（`SMS_ALLOWED_PHONES` 与 `EMAIL_ALLOWED_RECIPIENTS`），不要写成「邮件空 = 全拒」。短信名单写成全部非法值 = **全拒**（fail-closed，刻意不退化成全放行）；邮件名单无此「全非法」态（非空即可比对）。号码只认规范形 `+86` + `11` 位（`^\+861[3-9]\d{9}$`），落库/比对/白名单共用 `src/lib/phone.ts` 的同一判据。
- `[[ratelimits]]` 的 `namespace_id` 是**账号级**命名空间：同账号同值跨 Worker 共享计数。一键部署用户各自部署到各自账号，1001/1002/1003 无碰撞（stg fork 用 2001/2002/2003）；**同账号部署多个实例时须自行错开段位**。
- 本地 curl 验证线上可能需 `--ssl-no-revoke`（Windows schannel CRL）与自定义域名（workers.dev 域名在部分网络被 DNS 污染）。
- cron 每日 02:00 UTC 清理 `request_logs`（保留 `REQUEST_LOG_RETENTION_DAYS`，缺省 30），并清理过期 Tokimeki invite/attach ticket（保留 7 天，先 tickets 后 invites）。
- vite 插件构建会在 `dist/` 产出生成的 `wrangler.json`（丢注释、丢 routes 细节）——部署一律走 `npm run deploy`（内部显式 `--config <选中>`）或显式 `--config`，勿依赖构建产物里的配置。

## 部署要点

> 全量从零手册：README「快速开始 + 部署后收尾清单」+ 本地 `governance/deployment.md`。

- **一键部署（按钮）**：克隆仓库 → 按 `wrangler.jsonc` 自动供给 D1/KV/Queues（Free 计划即可——Queues 在 Free/Paid 均可用，Free 含 10,000 ops/天额度；2026-10-15 实证修订，此前「需 Paid」为过时断言）→ 回写资源 id → Workers Builds 从 `main` 构建发布。**迁移不自动执行**——收尾清单第 1 步手动 `npx wrangler d1 migrations apply DB --remote`。
- **维护者生产部署**：本地生成 `wrangler.prod.jsonc`（真实 routes/id/vars；生成流程与字段表在本地 governance spec，**先加 .gitignore 再落盘**）→ `npm run deploy` 自动选中 → 探针验收。secrets 不进 fork，仍走 `wrangler secret put`。
- **🔴 fork `[vars]` 部署前须人工核对**：实施期 fork 从本地 `.dev.vars` 生成，其中 `GITHUB_CLIENT_ID="placeholder-github-client-id"` / `ADMIN_EMAILS`（本地测试邮箱）/ `EMAIL_VERIFICATION_ENABLED="true"` 是 **dev 遗留值**（真实生产值历来自部署 shell export，从未落 `.dev.vars`）。每次用 fork 部署前核对这六键（加 `BETTER_AUTH_URL` / `EMAIL_ALLOWED_RECIPIENTS` / `EMAIL_FROM`）为真实生产值；`wrangler deploy` banner 会打印解析值（`env.X ("...")` 行），据此最终确认。
- **首个 admin**：把邮箱加进 `ADMIN_EMAILS` 后 GitHub 登录即**自动提权**（注册/登录两处钩子，只升不降；2026-11-06 起）。未命中名单时仍可手工 D1 `UPDATE users SET role='admin' WHERE email=...`（**禁止 SQL INSERT 造用户**——Better Auth 哈希/绑定会被绕过）。无用户状态不能发邀请码，故 GitHub OAuth 是 bootstrap 唯一入口（README 收尾清单）。
- **手机号硬门禁（2026-11-06；11-08 加后门）**：`SMS_AUTH_ENABLED=true` 时，未验证手机的账号调管理面 `/api/*` 一律 `403 PHONE_BINDING_REQUIRED`（`src/middleware/auth.ts` 的 `requireVerifiedPhone`，挂在 `requireSession` 之后）；**`ADMIN_EMAILS` 名单内且会话邮箱已验证（`emailVerified=true`）的账号例外**（环境变量预设管理员的运维后门，只取会话邮箱、与登录自动提权同一份名单；空名单 = 无例外，日志 `phone_gate_bypassed` 不落邮箱）。**邮箱已验证是安全边界**：`changeEmail` 在 `updateEmailWithoutVerification: true` 下会把未验证的新地址立即写库，只比字符串等于把后门开放给全体用户；GitHub 登录的邮箱由 provider 的 verified 标志写入，不受影响。allowlist 仅 `GET /api/me/profile` 与 `POST /api/me/password`。`/api/auth/*`、`/api/health`、`/api/config`、`/api/invites/*` 在前挂载天然豁免，`/v1`、`/anthropic` 不受影响。SPA 侧由 `/bind-phone` 页承接绑定（判据 `app/lib/phone-gate.ts` 的 `needsPhoneBinding`，读 profile 的 `phoneGateBypassed`）；关开关即整体回滚。
- **删队列前先删消费者**：`wrangler deploy` 不删旧 consumer（实测孤儿消费者会常驻）；删旧队列先 `consumer remove`，归零用 `purge`。**队列表不可改名**，改名 = 新建 + 改绑定 + 删旧，切换后旧队列在途消息永不被消费。
- 资源命名式 `<worker 名>-<purpose>`；KV 是本栈唯一可原地改名的资源（`wrangler kv namespace rename`，按 id 寻址数据不动；**别用 key 计数前后对比验证数据还在**——活流量下计数是读数时刻的函数）。全表见本地 `config-inventory.md`。
- 本地验证 `wrangler deploy --dry-run` 只证明配置结构合法（含队列存在性在内的资源就绪要账号侧实查，见上文陷阱②）；另注意 dry-run 会把本地 `.dev.vars`（**真实 secrets**）复制进 `dist/<worker 名>/.dev.vars`——`dist/*` 已 gitignore 故不入库，但该目录不要整包外发。

## 验收状态

> 全量证据与复跑命令：本地 `.trellis/spec/governance/verification.md`。

- 功能验收 AC1–AC9 全部 PASSED（本地 2026-08-25 `npm test` + lint + typecheck + dry-run 全绿；E2E `scripts/mock-upstream.mjs` + `verify-m3.mjs` / `verify-m4.mjs` 走 auth → keys → providers → /v1/* → 计费/限流/缓存）。AC6/AC9 已线上验证（2026-08-25，真实 GitHub OAuth 登录、双 admin 经 D1 提升）；认证面限流 AC11 已线上验证（2026-09-28，25 连发 22×401→3×429）。均为当时线上（含已退役的 staging）证据。
- **2026-11-06 短信认证接入（`feat/sms-alicloud-auth`，Trellis `11-06-sms-alicloud-auth`）**：阿里云「短信认证」(`dypnsapi`) 通道 + 验证码登录/手机号注册/找回密码/绑定手机号 + `POST /api/me/password`；集成测试 `tests/sms-auth.test.ts`。**真实联调（阶段 12）为上线前置**：需部署方阿里云 AK + 签名/模板。
- **2026-11-06 第二轮认证架构改版（同任务 §11 / R13–R19）**：手机号默认 `+86`（第三轮撤回国家码选择器，输入框只收 11 位本地号）；登录页**只有一个**「Email or phone number」标识框（密码/验证码共用；**11-08 起改为 Email | Phone 分段控件，见下条**）；**存量未验手机账号服务端硬门禁**（403 `PHONE_BINDING_REQUIRED`，SPA 走 `/bind-phone`）；注册三屏（邀请码+手机 OTP → 用户名密码 → 可选绑邮箱）；资料页可绑手机/邮箱/GitHub；**GitHub 开放注册**（首登须绑手机，全员 member）；`GITHUB_ALLOWED_EMAILS` 改名 `ADMIN_EMAILS`（自动提权名单，只升不降）；手机号注册占位邮箱格式 `u<5hex>.+86<11 位>@phone.invalid`（`isPlaceholderEmail` 后缀判据）。新增测试：`admin-emails` / `phone-binding-gate` / `change-email`。
- **2026-11-08 第二轮（R8–R10，Trellis `11-08-reward-semantics-overhaul`，无迁移）**：① 手机门禁对 `ADMIN_EMAILS` 名单内**且邮箱已验证**的账号例外（日志 `phone_gate_bypassed` + profile 下发 `phoneGateBypassed`；SPA 的 `needsPhoneBinding` 是唯一判据）；② 登录页改 **Email | Phone 分段控件**（Phone 段用 `+86` 选择框形态 + 11 位本地号，段内可切密码/短信验证码，`SMS_AUTH_ENABLED` 确定关闭时不渲染 Phone 段）；③ 用户管理新增 **Phone 列**（未验证显示 `unverified`）与 **`DELETE /api/users/:id/github` / `DELETE /api/users/:id/email`** 解绑（最后登录方式 → 409；解绑邮箱把地址重置为占位邮箱、**不回收赠金**、不清会话）；列表契约加 `phoneNumber` / `phoneNumberVerified` / `githubLinked`。新增测试 `admin-users-unbind`。
- **2026-10-14 一键部署适配后**：删除 `tests/render-config.unit.test.ts`（渲染管线拆除）与 `tests/seed-users.test.ts`（种子用户机制拆除），新增 `tests/config-fork.test.ts`（配置 fork 护栏）；全量测试/lint/typecheck/dry-run 复跑结果以该适配的交付报告与 CI 为准。
- **单测清单（10-08 现状，10-14 适配后按上条增删）**：`tests/` 按域归组（省略 `.test.ts`）：代理管线与协议 26 个（anthropic-inbound、config-enhance、disguise、endpoint-face-gate、error-adapt、error-format、forward-headers.unit、http-options.unit、max-tokens-clamp、model-id.unit、model-mask.unit、protocol-detect、protocol-detect-integration、proxy-pipeline、reasoning-effort-mapping、responses-api、responses-reasoning-visibility、sdk-integration、stream-include-usage、stream-settle、stream-thinking-interop、thinking-passthrough、verbatim-engine、verbatim-fidelity、verbatim-passthrough、verbatim-response-side）；计费/余额/用量 9（billing、billing-queue、bonus.unit、model-price-display.unit、settings、signup-bonus、transactions、usage、usage-series.unit）；限流/缓存 4（auth-rate-limit、cache、rate-counter、rate-limit）；供应商与模型配置 15（modelcap-fastpath、modelcap-grid.unit、modelcaps.unit、models-api、multi-upstream、provider-declare-endpoint、provider-endpoints.unit、provider-form.unit、provider-key-mask.unit、provider-ping、provider-presets-route、provider-presets.unit、provider-router、provider-test-probe、provider-test-state.unit）；认证/账户/邀请 21（**admin-emails**、admin-promotion-policy.unit、admin-users-delete、admin-users-promotion-switch、api-keys、aliyun-acs3.unit、**change-email**、change-password、email、email-verification-send、invite-check.unit、invite-link.unit、invite-register、invite-validate、**me-password**、onboarding、phone.unit、**phone-binding-gate**、profile、**sms-auth**、sms-errors.unit）；管理台 UI 3（format、menu-position.unit、popover-position.unit）；基础设施/配置 5→4（domain-split、migration-rebuild、queue-dispatch、**config-fork**；render-config.unit 与 seed-users 已随拆除删除，modelcap-grid.unit 计入模型配置组）。
- 已知偏差：`PATCH /api/admin/settings` 未实现（只读设计）；短信面两条实测偏差（11-06）：OTP 尝试上限是「前 3 次各 400 `INVALID_OTP`、第 4 次 403 `TOO_MANY_ATTEMPTS`、第 5 次 400 `OTP_NOT_FOUND`」（PRD 措辞差一）；停用账号走验证码登录由 `session.create.before` 返回 false ⇒ 库回 **500 `FAILED_TO_CREATE_SESSION`**（不建会话，但不是 401/403；与邮箱登录同源）；`recharge` 账目类型无端点写入（管理端充值记为 `adjust`）；`*.lmlh.net` 旧域已于 2026-12-24 退役（`scripts/verify-codex-lite.mjs` 已移除 `E2E_STG=1` 分支，`cf-ai-gateway-staging` 保留为 stg 环境并改绑 `stg.tokiapi.app` / `stg-api.tokiapi.app`，配置为 gitignored `wrangler.stg.jsonc`）；线上环境需用户自带凭据（GitHub OAuth App client secret 经 `wrangler secret put`、上游供应商真实密钥部署后在管理台配置）。

## API 参考

**管理 API**（`/api/*`，会话鉴权）：

| 端点 | 访问权限 | 说明 |
| --- | --- | --- |
| `/api/auth/*` | public | Better Auth（邮箱密码、GitHub OAuth、短信验证码 phone-number 插件——后者由 `SMS_AUTH_ENABLED` 门控，关闭时整段 404） |
| `/api/invites/validate` | public | 注册前预检邀请码（`valid: true/false`，只读不消耗，带限流） |
| `/api/me/usage` | member | 本人用量聚合 + 明细（分页） |
| `/api/me/transactions` | member | 本人余额账本（分页，类型/时间过滤） |
| `GET /api/me/profile` | member | 账号资料（`name`/`email`/`hasPassword`/`phoneNumber`/`phoneNumberVerified`/`githubLinked` 等）；手机门禁 allowlist 内，绑定页据此渲染 |
| `POST /api/me/password` | member | **设置**密码（仅首次；已有密码 → 400 `PASSWORD_ALREADY_SET`）；手机号注册账号靠它获得密码 |
| `/api/keys` | member/admin | 本人网关密钥 CRUD（admin 可见全部） |
| `/api/users` | admin | 用户列表/角色/状态、邀请、余额调整 |
| `DELETE /api/users/:id/github` | admin | 解绑 GitHub 登录（未绑定 / 最后登录方式 → `409`） |
| `DELETE /api/users/:id/email` | admin | 解绑邮箱登录：删 credential 行 + 地址重置为占位邮箱（须先绑手机；无邮箱 / 无手机 → `409`）；赠金标记不动 |
| `/api/providers` | admin | 上游供应商 CRUD（密钥 AES-GCM 加密，响应中打码） |
| `/api/models` | member/admin | 模型价格表（member 只读；admin CRUD + 每行免费/隐藏标志） |
| `/api/admin/usage` | admin | 全局用量，按用户/密钥/模型/时间过滤 |
| `/api/admin/transactions` | admin | 全局账本，可选 `userId` 过滤 |
| `/api/admin/settings` | admin | 运行时默认值（只读） |
| `/api/health` | public | 存活探针 |

`/api/users` 的角色变更受部署侧账户安全开关 `EMAIL_ACCOUNT_ADMIN_PROMOTION_ENABLED` 约束：开关关闭（缺省）时，把邮箱注册账号提升为 `admin` 会被 `403` 拒绝，管理台对相应行禁用该操作。降级、状态变更、既有 admin 与 `ADMIN_EMAILS` 自动提权不受影响。

**手机号门禁**：`SMS_AUTH_ENABLED=true` 时，除 `/api/auth/*`、`/api/health`、`/api/config`、`/api/invites/*` 与 allowlist（`GET /api/me/profile`、`POST /api/me/password`）外，未验证手机账号的 `/api/*` 请求一律 `403`，错误体带 `code: "PHONE_BINDING_REQUIRED"`。

短信认证（`SMS_AUTH_ENABLED` 门控，缺省关 = 下列端点**结构性 404**）：`/api/auth/phone-number/send-otp`、`/api/auth/phone-number/verify`（登录/注册，注册需带邀请码）、`/api/auth/sign-in/phone-number`（号码+密码）、`/api/auth/phone-number/request-password-reset`、`/api/auth/phone-number/reset-password`。号码只认规范形 `+86` + 11 位；登录页把用户输入的「邮箱或手机号」按 `@` 与 `normalizePhone` 分流到两个端点。

**代理 API**（`/v1/*`、`/anthropic/*`，网关 key 鉴权，三个协议入口）：

| 端点 | 协议 | 说明 |
| --- | --- | --- |
| `POST /v1/chat/completions` | OpenAI Chat Completions | 聊天补全（流式 + 非流式） |
| `POST /v1/completions` | OpenAI | 文本补全 |
| `POST /v1/embeddings` | OpenAI | 向量嵌入 |
| `GET /v1/models` | OpenAI | 已配置模型列表 |
| `POST /v1/messages` | 双协议自动探测 | Anthropic Messages **或** OpenAI Chat Completions——逐请求探测（硬信号，否则 `claude-*` → Anthropic / 其余 → OpenAI） |
| `POST /v1/responses` | OpenAI Responses | Responses API（流式 SSE 无 `[DONE]` 终止符，遵循官方协议） |
| `POST /anthropic/v1/messages` | Anthropic Messages | Anthropic Messages API——官方 Anthropic SDK 的 baseURL 目标 |
| `POST /anthropic/messages` | Anthropic Messages | 上者的别名（无路径后缀的 SDK baseURL） |

错误格式跟随入口协议：`/v1/*` 各面用 OpenAI 风格 `{ "error": { "message": "..." } }`（含 Zod 校验失败），`/anthropic/*` 用 Anthropic 风格 `{ "type": "error", "error": { "type": ..., "message": ... } }`。`/v1/messages` 的错误跟随**探测结果**协议：探测为 Anthropic 的请求回 Anthropic 错误形态，探测为 OpenAI 的回 OpenAI 形态；混合两种协议的请求以 `400` 拒绝。

### SDK baseURL 约定

官方 SDK 指向网关时用网关 API key（`Authorization: Bearer sk-…` 或 Anthropic SDK 的 `x-api-key`）：

```ts
// Anthropic TS SDK
const anthropic = new Anthropic({ apiKey: "sk-…", baseURL: "https://<gateway>/anthropic" });
await anthropic.messages.create({ model, max_tokens: 1024, messages: [{ role: "user", content: "hi" }] });

// OpenAI TS SDK (Responses API)
const openai = new OpenAI({ apiKey: "sk-…", baseURL: "https://<gateway>/v1" });
await openai.responses.create({ model, input: "hi" });
```

Anthropic SDK 请求原生携带 `x-api-key` + `anthropic-version` 头；两者在所有代理入口均被接受（缺 `Authorization: Bearer` 时 `x-api-key` 兜底）。

## 安全

> 全量：本地 `.trellis/spec/governance/security-audit.md`（基线 2026-09-23：0 HIGH/2 MED/4 LOW；P2–P6 暂缓）。

- 2026-08-26 gitleaks 全历史 **0 命中**；历史 PII 已全量 squash 清除，远程零 PII；仓库已于 2026-10-08 转公开（checklist 见 security-audit.md §0–§7；**永不推 `backup/*` tags**）。
- 零-secrets 轻量 CI（`.github/workflows/ci.yml`：build / test / lint / typecheck，`permissions: contents: read`，不引用任何 secrets；**CI 无 `.dev.vars`**——测试环境由 vitest.config.ts 全量 pin + `TEST_MIGRATIONS` 提供，`wrangler.jsonc` 常驻仓库提供绑定）。

## 项目结构

```
src/                 Worker backend (Hono)
  routes/            API modules (usage, billing, settings, keys, providers, models, users, v1)
  middleware/        requestContext, requireSession/adminOnly, gateway auth, domain-split
  lib/               billing, rate limiting, cache, cleanup, security, adapters helpers
  providers/         openai / anthropic adapters + SSE conversion
  db/                Drizzle schema + D1 access
app/                 React SPA (React Router v7, React Query, Tailwind)
tests/               Vitest + Miniflare suite
scripts/             mock upstream + E2E verification + deploy runner (deploy.mjs)
wrangler.jsonc       常驻部署配置（按钮形态：占位 id + 安全缺省 vars，无 routes）
CLAUDE.md            knowledge entry (deploy config / git workflow / env config / deploy / AC summary; extended specs live in a local, gitignored store — not shipped)
drizzle/             SQL migrations
```

## Spec 索引与工作流

> 以下 `.trellis/*` 路径均为**本地内部 spec / 工作流文件**（gitignored，不随开源仓库分发）；链接仅供参考，仓库读者不可达。

- Spec 主索引：`.trellis/spec/README.md`（backend / frontend / shared / guides / big-question / **governance**）。
- Governance 类目（本仓库治理/运维全量）：`.trellis/spec/governance/index.md`（含 **stg-retirement.md**：staging 环境退役 runbook）。
- 开发任务工作流（任务创建需用户同意）：`.trellis/workflow.md`。
- 原 `docs/` 目录已于 2026-08-28 删除（内容移管至此 + 本文件）。
