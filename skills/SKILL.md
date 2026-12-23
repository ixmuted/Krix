---
name: krix
description: Krix MCP gateway for agentic software engineering. Use for GitHub repository workflows (browse, search, surgical edits, atomic commits, branches, PRs, issues, reviews), running and testing code in an isolated Linux sandbox, local Git operations, file sharing and uploads, managing Render services/deploys/logs/databases, and structural codebase analysis with the embedded code graph. Activate whenever the user asks to inspect, edit, fix, debug, test, build, review, analyze, or deploy code, or share generated files.
---

# Krix MCP Skill

Krix exposes four specialized tool domains through a single authenticated MCP gateway. Load **only** the reference guide matching the task at hand:

| Domain | Primary Use Cases | Reference Guide |
|---|---|---|
| **GitHub** | Repository tree, AST outlines, grep/search, surgical edits, atomic multi-file commits, branches, PRs, issues, reviews, releases | [`references/github.md`](references/github.md) |
| **Sandbox** | Running code (11 runtimes), persistent shell, package installs, safe file edits, local Git, uploads, and GridFS file sharing/downloads | [`references/sandbox.md`](references/sandbox.md) |
| **Render** | Workspaces, web services, static sites, cron jobs, deploys, logs, metrics, service env vars, and PostgreSQL queries | [`references/render.md`](references/render.md) |
| **Code Graph** | Indexing repos, callers/callees, class hierarchies, dead code, cyclomatic complexity, architecture simulations, and `web_search` | [`references/code-graph.md`](references/code-graph.md) |

---

## 1. Tool Availability Rules

The Krix server owner and API key settings control which tools are enabled for each session:

- **Trust your active tool list.** If a tool is not declared in your tool list, it is disabled. Never guess schemas or call unavailable tools.
- **Defaults:** Sandbox, file store, and 17 core GitHub tools are enabled by default. Extended GitHub tools (issues, PR reviews, releases, admin), Render tools, and Code Graph tools are **opt-in** in Krix Settings.
- **Credentials:** GitHub tools require a GitHub token; Render tools require a Render API key. Missing credentials keep those tools disabled.
- **Graceful fallback:** If a needed tool is disabled or returns an `"unavailable"` / `"needs a token"` error, do **not** retry. State clearly which tool is disabled and where to enable it (Krix Settings or API Key Settings), then continue with available tools (e.g., use `grep` + `get_file_contents` if Code Graph is off).

---

## 2. Standard Engineering Workflow

1. **Pin context first (GitHub):** Call `set_active_context` with `owner`, `repo`, and `branch` so subsequent calls stay concise.
2. **Inspect before modifying:** Map structure with `git_tree`, `view_file_outline`, and `grep`, then read targeted line ranges with `get_file_contents` (`startLine`/`endLine`).
3. **Edit surgically:** Prefer `str_replace_editor` or `patch_contents` over full-file rewrites. Use `push_files` for atomic multi-file commits so the branch never breaks mid-change.
4. **Verify in the sandbox:** Use `git_clone` to pull the repo locally, run targeted tests/checks via `sandbox_exec` or `sandbox_run`, and inspect `git_diff`.
5. **Ship cleanly:** Commit and push with `git_commit_push` (local sandbox) or `push_files` (remote GitHub API), then open a PR with `create_pull_request`.
6. **Deliver files:** Use `sandbox_store(action: "share")` to return a private download link (default 72h TTL, or `never: true` for permanent retention).

---

## 3. Environment & Sandbox Conventions

- **User environment variables:** Global variables (`/settings/env`) and per-key overrides (`API Key Settings → Environment`) are injected automatically into every sandbox command. Reference them directly by name (`$VAR_NAME`, `process.env.VAR_NAME`, `os.environ["VAR_NAME"]`) — changes take effect on the next command without reconnecting.
- **`sandbox_file` vs. `sandbox_store`:** Use `sandbox_file` for local sandbox filesystem operations (`read`, `write`, `append`, `edit`, `delete`). Use `sandbox_store` to move files between the sandbox, external URLs, MongoDB GridFS, and the user (`share`, `list`, `delete`, `download`, `view`, `create_upload_url`).
- **Zero-token external uploads (`create_upload_url`):** Call `sandbox_store(action: "create_upload_url")` to mint a short-lived HMAC-SHA512 + RSA-PSS-SHA512 signed POST URL so external agents or scripts can `curl --data-binary @file` straight into `upload/` without burning LLM tokens.
- **Remote vs. local Git:** Core GitHub tools (`str_replace_editor`, `push_files`, `create_branch`) operate directly on GitHub via REST API. Sandbox `git_*` tools (`git_clone`, `git_status`, `git_diff`, `git_commit_push`) operate on the local clone inside the sandbox.
- **User uploads:** Files uploaded through `/upload` appear in `upload/<filename>` (auto-symlinked into cloned repositories) and are listed in `sandbox_status.uploads`.
- **Memory-conscious execution:** Krix sandboxes run under a strict memory governor. Prefer targeted test runs and lightweight commands over unbounded parallel builds (`make -j`, full repo scans, or headless browsers).

---

## 4. Safety & Secret Hygiene

- **Confirm destructive actions first:** Always ask the user before calling `delete_repository`, `delete_service`, `delete_branch`, `delete_file`, `delete_env_var`, `merge_pull_request`, or mutating Cypher queries.
- **Never expose secrets:** Never echo, log, or print raw tokens, API keys, or secret environment variable values back to chat — always mask them.
- **Respect sandbox boundaries:** Do not probe host metadata endpoints, `/proc/1`, or server internals; keep all operations scoped to the active repository and sandbox workspace.
