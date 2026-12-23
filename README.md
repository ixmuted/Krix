<div align="center">

<img src="assets/logo.png" alt="Krix logo" width="132" height="132" style="border-radius: 24px;" />

# Krix

**Multi-user Model Context Protocol (MCP) gateway unifying GitHub, Render, an isolated code sandbox, and an embedded code graph behind a single authenticated endpoint.**

[![Node](https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.x-3178C6?style=flat-square)](https://www.typescriptlang.org/)
[![MCP SDK](https://img.shields.io/badge/MCP%20SDK-1.32-111111?style=flat-square)](https://modelcontextprotocol.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square)](LICENSE)

</div>

---

## Overview

Krix is a self-hosted MCP server built for real software engineering workflows with AI assistants such as Claude, Gemini, ChatGPT, and Cursor. Through one Streamable HTTP endpoint (`/mcp`), an assistant can browse and edit GitHub repositories, execute code and local Git workflows inside an isolated Linux sandbox, inspect and deploy Render services, share files, and analyze codebase structure with an embedded graph engine.

Krix is multi-user by design: each user signs in with Google and gets isolated API keys, encrypted credentials, global and per-key sandbox environment variables, per-tool permissions, and their own unprivileged sandbox workspace.

## Contents

- [Capabilities](#capabilities)
- [Architecture](#architecture)
- [Quick Start](#quick-start)
- [Connecting an MCP Client](#connecting-an-mcp-client)
- [Tool Suite & Availability](#tool-suite--availability)
- [Sandbox & Environment Variables](#sandbox--environment-variables)
- [Files, Uploads & Sandbox Store](#files-uploads--sandbox-store)
- [Security & Multi-User Isolation](#security--multi-user-isolation)
- [Web Dashboard](#web-dashboard)
- [Configuration](#configuration)
- [Project Layout](#project-layout)
- [Development & Deployment](#development--deployment)
- [Agent Skill](#agent-skill)

---

## Capabilities

| Domain | Highlights |
|---|---|
| **GitHub (51 tools)** | Repository tree, AST outlines, regex grep, code search, surgical edits (`str_replace_editor`, `patch_contents`), atomic multi-file commits (`push_files`), branches, PRs, line-level reviews, issues, sub-issues, releases, secret scanning, and Copilot assignment. |
| **Sandbox (15 tools)** | Isolated execution across 11 language runtimes, persistent shell, background process management, package installs, safe file operations, local Git sync, and GridFS file sharing/downloads. |
| **Render (21 tools)** | Workspaces, web services, static sites, cron jobs, deploys, filtered logs, CPU/memory metrics, environment variables, and PostgreSQL queries. |
| **Code Graph (30 tools)** | Embedded TypeScript code-graph engine (no external database required): symbol search, callers/callees, class hierarchy, dead code, cyclomatic complexity, architectural simulations, `git log` evolution, Cypher subset queries, and `web_search`. |
| **MCP Resources & Prompts** | Live MCP resources and reusable slash-command workflow prompts alongside dynamic tool discovery. |
| **Multi-User Auth** | Bearer / `x-api-key` authentication, Google OAuth dashboard sign-in, and OAuth 2.1 with Dynamic Client Registration (RFC 7591) and PKCE S256. |
| **Environment Variables** | Encrypted Global (`/settings/env`) and Per-Key (`API Key Settings → Environment`) variables injected live into sandbox processes as `$VAR_NAME`. |
| **Runtime Resilience** | Memory-aware execution governor tuned for 512 MB containers (400 MB ceiling, OOM child-sacrifice scoring, low-RAM child toolchains, smart command rerouting, Brotli/Gzip compression, and lean MongoDB pools). |

---

## Architecture

```text
  MCP Client (Claude, Gemini, ChatGPT, Cursor, ...)
                      │
        HTTPS · Bearer API Key or OAuth 2.1
                      ▼
 ┌──────────────────────────────────────────────────────────┐
 │                      Krix Server                         │
 │             Express 5 · TypeScript · Node 20+            │
 │                                                          │
 │  Auth & Policy         Runtime & Security   Web UI       │
 │  • Keys & OAuth 2.1    • 400 MB Governor    • /settings  │
 │  • resolveToolState    • Smart CSP & CSRF   • /api       │
 │  • AES-256-GCM Vault   • Probe & SSRF Guard • /upload    │
 │                                                          │
 │  ┌──────────┐ ┌──────────┐ ┌───────────┐ ┌────────────┐ │
 │  │  GitHub  │ │  Render  │ │  Sandbox  │ │ Code Graph │ │
 │  │ 51 tools │ │ 21 tools │ │  + Store  │ │  30 tools  │ │
 │  └────┬─────┘ └────┬─────┘ └─────┬─────┘ └─────┬──────┘ │
 └───────┼────────────┼─────────────┼─────────────┼────────┘
         ▼            ▼             ▼             ▼
    GitHub API   Render API    Per-User UID   Embedded Graph
    (Octokit)     (REST)       Child Procs    (.json / .cgc)
                                    │
                     MongoDB (state, stats, GridFS)
```

Every `/mcp` request is authenticated first, bound to the key's isolated session context, and evaluated against a single source of truth (`resolveToolState` in `src/toolDefaults.ts`) that governs `tools/list`, `tools/call`, OAuth scopes, and the web dashboard.

---

## Quick Start

**Prerequisites:** Node.js 20+, MongoDB (required in production), and a Google OAuth client for dashboard sign-in. Docker is recommended for full OS-level sandbox isolation.

```bash
git clone https://github.com/ixmuted/Krix.git
cd Krix
npm install

cp .env.example .env
# Generate distinct 32+ byte secrets for production:
#   openssl rand -hex 32

npm run dev            # Development watch mode (tsx)
# or
npm run build && npm start
```

Krix listens on `PORT` (default `3000`). Verify health at `GET /healthz`, then open the dashboard and sign in with `OWNER_EMAIL` to create API keys and configure credentials.

---

## Connecting an MCP Client

Krix implements MCP **Streamable HTTP** at `POST/GET /mcp`:

```text
URL:     https://<your-host>/mcp
Header:  Authorization: Bearer <your-api-key>   (or)   x-api-key: <your-api-key>
```

Two authentication modes are supported:

1. **API Keys** — Create and manage scoped keys in the dashboard (`/api`). Each key can override provider credentials, tool toggles, and sandbox environment variables. `MCP_API_KEY` acts as the owner's primary key.
2. **OAuth 2.1** — Supports metadata discovery, Dynamic Client Registration (RFC 7591), PKCE S256, RS256-signed tokens, and revocable consent grants scoped to `mcp:tools`, `mcp:sandbox`, and `mcp:admin`.

| Endpoint | Purpose |
|---|---|
| `/mcp` | MCP Streamable HTTP transport |
| `/.well-known/oauth-protected-resource` | OAuth protected resource metadata |
| `/.well-known/oauth-authorization-server` | OAuth authorization server metadata |
| `/.well-known/jwks.json` | Public JWKS for RS256 token verification |
| `/oauth/register`, `/oauth/authorize`, `/oauth/token`, `/oauth/revoke` | OAuth 2.1 lifecycle endpoints |
| `/server.json`, `/.well-known/mcp.json`, `/.well-known/mcp/server-card.json` | MCP server discovery manifests |
| `/gemini-extension.json` | Gemini CLI extension manifest |

Query-string keys (`?api_key=`) are disabled by default unless `ALLOW_QUERY_API_KEY=true`.

---

## Tool Suite & Availability

Krix ships with **117 tools** across four groups. Full parameter schemas and examples are documented in [`skills/references/`](skills/references).

| Group | Count | Core Examples | Reference |
|---|---|---|---|
| **GitHub (Core)** | 17 | `set_active_context`, `git_tree`, `view_file_outline`, `grep`, `get_file_contents`, `str_replace_editor`, `patch_contents`, `push_files`, `create_pull_request` | [`github.md`](skills/references/github.md) |
| **GitHub (Extended)** | 34 | Issues, sub-issues, PR reads/updates/merges, line-level reviews, commits, tags, releases, teams, secret scanning, Copilot assignment | [`github.md`](skills/references/github.md) |
| **Render** | 21 | `list_services`, `create_web_service`, `trigger_deploy`, `list_logs`, `get_metrics`, `update_env_vars`, `query_render_postgres` | [`render.md`](skills/references/render.md) |
| **Sandbox** | 15 | `sandbox_status`, `sandbox_run`, `sandbox_exec`, `sandbox_install`, `sandbox_ps`, `sandbox_file`, `sandbox_store`, `git_clone`, `git_commit_push` | [`sandbox.md`](skills/references/sandbox.md) |
| **Code Graph** | 30 | `add_code_to_graph`, `find_code`, `analyze_code_relationships`, `find_dead_code`, `calculate_cyclomatic_complexity`, `generate_report`, `web_search` | [`code-graph.md`](skills/references/code-graph.md) |

### Tool Resolution Order

Tool visibility is resolved deterministically in `resolveToolState`:

1. **Server & credential guards** — Category disabled by host (e.g., `ENABLE_SANDBOX=false`) or required provider token missing.
2. **Per-key override** — Explicit toggle on that specific API key.
3. **Workspace override** — Global toggle in Settings (respecting Global Tool Lock).
4. **Defaults** — Sandbox, file tools, and 17 core GitHub tools are on by default; extended GitHub, Render, and Code Graph tools are opt-in.

---

## Sandbox & Environment Variables

### Isolated Execution

All user-driven code executes in unprivileged child processes outside the server process:

- **11 runtimes:** Node.js, TypeScript (`tsx`, `bun`), Python 3, Go, Java, C, C++, Rust, Ruby, PHP, and Bash.
- **Per-user Linux UID isolation:** Each sandbox drops privileges to its own non-root UID/GID (`SANDBOX_UID=10001+`) with private `HOME`/`TMPDIR` and `/app` locked via `chmod -R go-rwx`.
- **Zero-exposure `gh` credential proxy:** GitHub CLI operations can run through an internal proxy so raw GitHub PATs never enter child environments.
- **Memory & OOM resilience:** A built-in 400 MB runtime governor monitors process RSS and Linux cgroup memory, sets Linux OOM-killer child-sacrifice scores (`-200` parent / `+800` child), tunes child toolchains (`NODE_OPTIONS`, `MALLOC_ARENA_MAX=2`, `UV_THREADPOOL_SIZE=2`, single-threaded native builds), and applies smart low-RAM command flags (`npm`, `pip`, `git`, `make`, `grep`).

### Global & Per-Key Environment Variables

Users can store named environment variables in the dashboard for immediate use inside sandbox commands and scripts (`$MY_VAR`, `process.env.MY_VAR`, `os.environ["MY_VAR"]`):

- **Global variables** (`/settings/env`): Injected by default into every sandbox across all of your keys.
- **Per-key variables** (`/api/settings?key=<id>&section=env`): Scoped strictly to that specific API key, overriding any global variable with the same name.
- **Encryption & safety:** Stored encrypted at rest using AES-256-GCM + HKDF-SHA-512 (`KEY_ENCRYPTION_SECRET`), validated as POSIX names, blocked from overwriting reserved system variables, and injected live without requiring an MCP reconnect.

---

## Files, Uploads & Sandbox Store

- **Web Uploads (`/upload`):** Concurrent 2 MiB chunked uploads with non-blocking GridFS persistence drop files directly into `upload/` inside the sandbox (and auto-symlink `upload/` into cloned repositories).
- **Sandbox Store (`sandbox_store`):** Share sandbox artifacts via private, expiring MongoDB GridFS links (default 72h, or permanent with `never: true`), download external HTTP(S) assets into the sandbox, inspect images inline via native MCP image blocks, mint short-lived **HMAC-SHA512 + RSA-PSS-SHA512 pre-signed upload URLs** (`action: "create_upload_url"`) for zero-token `curl` uploads straight into `upload/`, and manage files from `/store`.

---

## Security & Multi-User Isolation

- **Fail-closed production boot (`src/securityControls.ts`):** Refuses to start in production unless `PUBLIC_BASE_URL` is HTTPS, MongoDB is configured, and `MCP_API_KEY`, `SESSION_SECRET`, `AUDIT_HASH_SECRET`, and `KEY_ENCRYPTION_SECRET` are independent, non-placeholder secrets of ≥ 32 bytes.
- **Encryption at rest (`src/cryptoVault.ts`):** API credentials and sandbox environment variables are encrypted using AES-256-GCM with HKDF-SHA-512 key derivation and AAD binding; secrets are compared with `crypto.timingSafeEqual` and scrubbed from tool outputs.
- **Web & transport hardening:** Site-wide `Content-Security-Policy` (with stricter route-level overrides on `/f/*` and `/oauth/authorize`), `HSTS`, `COOP`, `X-Frame-Options: DENY`, `Cache-Control: no-store` on private routes, `Sec-Fetch-Site` + same-origin CSRF protection across management routes, automated exploit-probe blocking, prototype-pollution filtering, strict OAuth `returnTo` validation, and IMDS cloud-metadata SSRF blocking.
- **Quotas & lifecycle:** The `OWNER_EMAIL` receives full quotas and priority; additional users (when `MULTI_USER !== "false"`) receive isolated 50 MB workspaces with tighter process/memory limits. Account deletion uses a 30-day grace period with automatic purge.
- **Audit trail:** Security mutations are logged to `security_audit` with HMAC-SHA-256 pseudonymized IPs and zero secret/body persistence.

---

## Web Dashboard

| Area | Route | Purpose |
|---|---|---|
| **Settings Hub** | `/settings` | Account, Resource quota, Credentials, Environment variables (`/settings/env`), Workspace defaults, Permissions & safety, AI & MCP, Git & GitHub, Tool permissions, Interface, and Appearance & alerts |
| **API Keys & Key Settings** | `/api`, `/api/settings?key=<id>` | Create/revoke keys and configure per-key Overview, Identity, Credentials, Environment variables, Tool permissions, and Controls |
| **Tool Catalog** | `/tools` | Browse and test available tools |
| **Uploads & File Store** | `/upload`, `/store` | Chunked file uploads into the sandbox and GridFS file management |
| **Analytics & Health** | `/stats`, `/healthz` | Usage telemetry and live memory/heap health diagnostics |

Email notifications (new-IP sign-in, OAuth consent, account lifecycle) support **Gmail API over HTTPS** (`GMAIL_*`, recommended on hosts that block SMTP) or **SMTP** (`SMTP_*`).

---

## Configuration

Copy [`.env.example`](.env.example) to `.env`. Tool categories are toggled in Settings rather than environment flags; only `ENABLE_SANDBOX` and `ENABLE_FILE_SHARING` are host-level switches.

| Group | Key Variables |
|---|---|
| **Server** | `PORT`, `NODE_ENV`, `PUBLIC_BASE_URL`, `TRUST_PROXY`, `ALLOWED_ORIGINS`, `KRIX_DATA_DIR` |
| **Required Secrets (Prod)** | `MCP_API_KEY`, `SESSION_SECRET`, `AUDIT_HASH_SECRET`, `KEY_ENCRYPTION_SECRET` |
| **Sign-In & OAuth** | `OWNER_EMAIL`, `ALLOWED_EMAILS`, `MULTI_USER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `RSA_PRIVATE_KEY`, `RSA_PUBLIC_KEY` |
| **Database & Providers** | `MONGODB_URI`, `MONGODB_DB`, `GITHUB_PERSONAL_ACCESS_TOKEN`, `RENDER_API_KEY` |
| **Sandbox & Runtime** | `ENABLE_SANDBOX`, `SANDBOX_REQUIRE_ISOLATION`, `SANDBOX_UID`, `SANDBOX_PER_USER_UID`, `KRIX_RAM_LIMIT_MB`, `REPO_IDLE_MINUTES` |
| **Files & Hardening** | `ENABLE_FILE_SHARING`, `FILE_TTL_HOURS`, `ENABLE_WEB_UPLOAD`, `COMMAND_RESTRICTION_LEVEL`, `NETWORK_RESTRICTION_LEVEL`, `RATE_LIMIT_PER_MIN` |

---

## Project Layout

```text
src/
  index.ts                   Express 5 server, MCP sessions, auth & HTTP routes
  runtimeOptimizer.ts        400 MB RAM governor, OOM defense, smart rerouting, compression
  securityControls.ts        Production boot validation, smart CSP, CSRF, probe & pollution guards
  cryptoVault.ts             AES-256-GCM + HKDF-SHA-512 encryption & timing-safe helpers
  toolDefaults.ts            Single source of truth for tool availability (resolveToolState)
  githubTools.ts             51 GitHub REST/search/edit tools (Octokit)
  renderTools.ts             21 Render infrastructure & Postgres tools
  sandboxTools.ts            Sandbox execution, local git, env injection & file tools
  sandboxProc.ts             Unprivileged child spawning, ulimit & OOM-score tuning
  sandboxCredentialProxy.ts  Zero-exposure GitHub CLI credential proxy
  codeGraphTools.ts          Embedded TypeScript code-graph engine (30 tools)
  mcpProtocolEnhancements.ts MCP resources, slash-command prompts & tool discovery
  fileShare.ts               MongoDB GridFS Sandbox Store & asset downloads
  uploadSessions.ts          Concurrent chunked web upload sessions
  userSettings.ts            Multi-user settings, encrypted credentials & env vars
  googleAuth.ts              Google OAuth sessions, API keys & account lifecycle
  mcpOAuth.ts                OAuth 2.1 server, DCR & PKCE
  website/                   Server-rendered UI, design tokens, SVG icons & client scripts
skills/                      Agent skill (SKILL.md + 4 tool reference guides)
test/                        node:test suites (tsx)
Dockerfile                   Multi-runtime container tuned for low-RAM production hosts
```

---

## Development & Deployment

```bash
npm run dev       # Watch mode
npm run typecheck # TypeScript check
npm run build     # Compile to dist/
npm test          # Run test suites with isolated temporary KRIX_DATA_DIR
```

### Docker & Render

The `Dockerfile` ships all supported language runtimes, configures the unprivileged `sandbox` user (`uid/gid 10001`), runs under `tini`, and pre-tunes Node's heap and thread pool (`NODE_OPTIONS="--max-old-space-size=240 --max-semi-space-size=8 --expose-gc"`, `UV_THREADPOOL_SIZE=2`, `MALLOC_ARENA_MAX=2`, `KRIX_RAM_LIMIT_MB=400`).

```bash
docker build -t krix .
docker run -d --name krix -p 3000:3000 --env-file .env krix
```

On **Render**, deploy using the `Dockerfile`, configure secrets from `.env.example`, set `PUBLIC_BASE_URL`, `TRUST_PROXY=1`, `ENABLE_SANDBOX=true`, and use the Gmail API transport for email notifications.

---

## Agent Skill

[`skills/SKILL.md`](skills/SKILL.md) provides a structured skill for AI agents covering tool-group routing, availability discipline, edit-verify-ship workflows, sandbox environment variables, and safety guardrails, backed by four reference guides in [`skills/references/`](skills/references).

## License

MIT — see [LICENSE](LICENSE).
