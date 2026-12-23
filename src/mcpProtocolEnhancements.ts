/**
 * MCP 2026-07-28 Protocol Enhancements for Krix
 *
 * Implements protocol-native capabilities beyond standard tools:
 *  - MCP Resources (`sandbox://`, `repo://`, `krix://`) via ResourceTemplate
 *  - MCP Prompts (reusable agent workflow templates)
 *  - Per-connection policy headers (`X-MCP-Readonly`, `X-MCP-Lockdown`, `X-MCP-Toolsets`, `X-MCP-Sanitize`)
 *  - Classic PAT `X-OAuth-Scopes` inspection & caching (keyed by SHA-512 digest)
 *  - Dynamic tool discovery (`discover_tools`)
 */

import type { Request } from "express";
import path from "node:path";
import fs from "node:fs/promises";
import { ResourceTemplate } from "@modelcontextprotocol/server";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Octokit } from "@octokit/rest";
import { z } from "zod";
import {
  formatError,
  formatOptimizedResponse,
  getSessionContext,
  getToolAnnotations,
  makeRegistrar,
  sandboxRootPath,
  sanitizePath,
} from "./security.js";
import { getCryptoVaultStatus, sha512Hex } from "./cryptoVault.js";
import { sanitizeUntrustedText } from "./sanitize.js";

export interface McpRequestPolicy {
  readOnly: boolean;
  lockdown: boolean;
  sanitizeUntrusted: boolean;
  requestedToolsets: string[] | null;
  protocolVersion: string;
}

/** Parse per-request MCP policy overrides from HTTP headers or query parameters. */
export function parseMcpRequestPolicy(
  req: Request,
  defaults?: {
    readOnly?: boolean;
    lockdown?: boolean;
    sanitizeUntrusted?: boolean;
  },
): McpRequestPolicy {
  const h = (name: string) => String(req.headers[name.toLowerCase()] || "").trim();
  const q = (name: string) =>
    typeof req.query?.[name] === "string" ? String(req.query[name]).trim() : "";

  const boolOverride = (headerName: string, queryName: string, fallback: boolean) => {
    const raw = (h(headerName) || q(queryName)).toLowerCase();
    if (raw === "true" || raw === "1" || raw === "yes") return true;
    if (raw === "false" || raw === "0" || raw === "no") return false;
    return fallback;
  };

  const toolsetsRaw = h("x-mcp-toolsets") || q("toolsets");
  const requestedToolsets = toolsetsRaw
    ? toolsetsRaw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : null;

  return {
    readOnly: boolOverride("x-mcp-readonly", "readonly", Boolean(defaults?.readOnly)),
    lockdown: boolOverride("x-mcp-lockdown", "lockdown", Boolean(defaults?.lockdown)),
    sanitizeUntrusted: boolOverride(
      "x-mcp-sanitize",
      "sanitize",
      defaults?.sanitizeUntrusted !== false,
    ),
    requestedToolsets,
    protocolVersion: h("mcp-protocol-version") || "2026-07-28",
  };
}

// -----------------------------------------------------------------------------
// Classic PAT OAuth Scope Detection (cached by SHA-512 hash)
// -----------------------------------------------------------------------------

interface PatScopeCacheEntry {
  scopes: string[] | null; // null = fine-grained or app token (no scope filtering)
  fetchedAt: number;
}

const patScopeCache = new Map<string, PatScopeCacheEntry>();
const PAT_SCOPE_TTL_MS = 10 * 60 * 1000;

export async function inspectClassicPatScopes(
  token?: string,
  githubHost?: string,
): Promise<string[] | null> {
  if (!token || !token.startsWith("ghp_")) return null;
  const cacheKey = sha512Hex(`${githubHost || "api.github.com"}:${token}`);
  const cached = patScopeCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < PAT_SCOPE_TTL_MS) {
    return cached.scopes;
  }

  const baseHost = (githubHost || process.env.GITHUB_HOST || "api.github.com")
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  const apiUrl =
    baseHost === "github.com" || baseHost === "api.github.com"
      ? "https://api.github.com/"
      : `https://${baseHost}/api/v3/`;

  try {
    const resp = await fetch(apiUrl, {
      method: "HEAD",
      headers: {
        Authorization: `Bearer ${token}`,
        "User-Agent": "Krix-MCP/2.0",
      },
      signal: AbortSignal.timeout(5000),
    });
    const raw = resp.headers.get("x-oauth-scopes");
    const scopes = raw
      ? raw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    patScopeCache.set(cacheKey, { scopes, fetchedAt: Date.now() });
    return scopes;
  } catch {
    return null;
  }
}

// -----------------------------------------------------------------------------
// MCP Resources (`sandbox://`, `repo://`, `krix://`)
// -----------------------------------------------------------------------------

export function registerKrixResources(
  server: McpServer,
  octokit: Octokit,
  sessionId: string,
  policy: McpRequestPolicy,
): void {
  // 1. Static session/account posture resource
  server.registerResource(
    "krix_profile",
    "krix://account/profile",
    {
      title: "Krix Session & Security Profile",
      description:
        "Active repository context, MCP protocol version, security guardrails, and cryptographic vault status.",
      mimeType: "application/json",
    },
    async (uri) => {
      const ctx = getSessionContext(sessionId);
      const payload = {
        protocolVersion: policy.protocolVersion,
        activeContext: {
          owner: ctx.owner || null,
          repo: ctx.repo || null,
          branch: ctx.branch || null,
        },
        securityPolicy: {
          readOnly: policy.readOnly,
          lockdownMode: policy.lockdown,
          untrustedSanitization: policy.sanitizeUntrusted,
        },
        cryptoVault: getCryptoVaultStatus(),
      };
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  // 2. Sandbox file resource template: sandbox://files/{+path}
  server.registerResource(
    "sandbox_file_resource",
    new ResourceTemplate("sandbox://files/{+filepath}", { list: undefined }),
    {
      title: "Krix Sandbox File",
      description:
        "Read a file directly from your isolated Krix sandbox workspace or upload/ directory.",
    },
    async (uri, variables) => {
      const rawPath = Array.isArray(variables.filepath)
        ? variables.filepath.join("/")
        : String(variables.filepath || "");
      const root = sandboxRootPath(sessionId);
      const safeRel = sanitizePath(rawPath);
      const abs = path.resolve(root, safeRel);
      if (!abs.startsWith(path.resolve(root))) {
        throw new Error("Path traversal blocked.");
      }
      const data = await fs.readFile(abs);
      const ext = path.extname(abs).toLowerCase();
      const isText = [
        ".txt", ".md", ".ts", ".tsx", ".js", ".jsx", ".json", ".py",
        ".yml", ".yaml", ".toml", ".css", ".html", ".sh", ".sql", ".csv",
      ].includes(ext);

      if (isText) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "text/plain",
              text: data.toString("utf8"),
            },
          ],
        };
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/octet-stream",
            blob: data.toString("base64"),
          },
        ],
      };
    },
  );

  // 3. GitHub repo file resource template: repo://{owner}/{repo}/contents/{+filepath}
  server.registerResource(
    "github_repo_file",
    new ResourceTemplate("repo://{owner}/{repo}/contents/{+filepath}", {
      list: undefined,
    }),
    {
      title: "GitHub Repository File",
      description: "Read a file directly from a GitHub repository via MCP resource URI.",
    },
    async (uri, variables) => {
      const owner = String(variables.owner || "");
      const repo = String(variables.repo || "");
      const filepath = Array.isArray(variables.filepath)
        ? variables.filepath.join("/")
        : String(variables.filepath || "");
      const res = await octokit.repos.getContent({ owner, repo, path: filepath });
      if (Array.isArray(res.data) || res.data.type !== "file") {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify(res.data, null, 2),
            },
          ],
        };
      }
      const content = Buffer.from(res.data.content || "", "base64").toString("utf8");
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: policy.sanitizeUntrusted ? sanitizeUntrustedText(content) : content,
          },
        ],
      };
    },
  );
}

// -----------------------------------------------------------------------------
// MCP Prompts (Reusable Slash-Command Workflows)
// -----------------------------------------------------------------------------

export function registerKrixPrompts(server: McpServer): void {
  server.registerPrompt(
    "issue_to_fix_workflow",
    {
      title: "Issue to Fix Workflow",
      description:
        "End-to-end guided workflow: inspect a GitHub issue, reproduce in Krix sandbox, implement a surgical fix, run tests, and open a PR.",
      argsSchema: {
        owner: z.string().describe("GitHub repository owner"),
        repo: z.string().describe("GitHub repository name"),
        issue_number: z.string().describe("GitHub issue number to fix"),
      },
    },
    ({ owner, repo, issue_number }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Resolve GitHub issue #${issue_number} in ${owner}/${repo} using Krix:\n` +
              `1. Call set_active_context(owner="${owner}", repo="${repo}").\n` +
              `2. Call issue_read to inspect issue #${issue_number} and its comments.\n` +
              `3. Clone into the sandbox with git_clone and reproduce the issue with sandbox_exec.\n` +
              `4. Implement the minimal fix using sandbox_file or str_replace_editor, and run the test suite.\n` +
              `5. Create a new branch, commit/push cleanly, and open a PR referencing Closes #${issue_number}.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "pr_security_review",
    {
      title: "PR Security & Quality Review",
      description:
        "Perform a thorough security, correctness, and performance audit on a GitHub pull request.",
      argsSchema: {
        owner: z.string().describe("Repository owner"),
        repo: z.string().describe("Repository name"),
        pull_number: z.string().describe("Pull request number"),
      },
    },
    ({ owner, repo, pull_number }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Audit PR #${pull_number} in ${owner}/${repo}:\n` +
              `1. Fetch PR metadata, diff, and review comments with pull_request_read.\n` +
              `2. Check for auth/authorization flaws, injection vectors, secret leaks, race conditions, and missing tests.\n` +
              `3. Provide prioritized, line-referenced feedback with concrete fixes.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "sandbox_debug_workflow",
    {
      title: "Sandbox Debug & Verify",
      description:
        "Clone a repository into Krix's isolated sandbox, reproduce a bug or failing CI job, and verify a fix.",
      argsSchema: {
        repo: z.string().describe("Repository in owner/repo format"),
        error_summary: z.string().describe("Short description of the failing test or error"),
      },
    },
    ({ repo, error_summary }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Debug "${error_summary}" in ${repo}:\n` +
              `1. Clone ${repo} into the Krix sandbox via git_clone.\n` +
              `2. Inspect failing logs or reproduce locally using sandbox_exec.\n` +
              `3. Patch the root cause, re-run tests + typecheck, and summarize the diff before pushing.`,
          },
        },
      ],
    }),
  );
}

// -----------------------------------------------------------------------------
// Dynamic Tool Discovery (`discover_tools`)
// -----------------------------------------------------------------------------

export function registerToolDiscovery(
  server: McpServer,
  sessionId: string,
  registry: Record<string, any>,
  catalogProvider: () => Array<{ name: string; category: string; description: string }>,
): void {
  const reg = makeRegistrar(server, registry, sessionId);

  reg(
    "discover_tools",
    {
      description:
        "Search all Krix tools (including opt-in GitHub, Actions, Security, Render, and Code Graph tools) by keyword or category, and see which ones are currently enabled vs. disabled.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("Keyword to match against tool name or description."),
        category: z
          .string()
          .optional()
          .describe("Optional category filter (GitHub, Sandbox, Render, Code Graph)."),
        includeDisabled: z
          .boolean()
          .optional()
          .default(true)
          .describe("Include opt-in tools that are currently disabled."),
      },
      annotations: getToolAnnotations("discover_tools"),
    },
    async (args: any) => {
      try {
        const q = String(args.query || "").trim().toLowerCase();
        const cat = String(args.category || "").trim().toLowerCase();
        const includeDisabled = args.includeDisabled !== false;

        const catalog = catalogProvider();
        const matches = catalog
          .filter((item) => {
            if (cat && item.category.toLowerCase() !== cat) return false;
            if (
              q &&
              !item.name.toLowerCase().includes(q) &&
              !item.description.toLowerCase().includes(q)
            ) {
              return false;
            }
            const handle = registry[item.name];
            const enabled = Boolean(handle && handle.enabled !== false);
            if (!includeDisabled && !enabled) return false;
            return true;
          })
          .map((item) => {
            const handle = registry[item.name];
            return {
              name: item.name,
              category: item.category,
              enabled: Boolean(handle && handle.enabled !== false),
              description: item.description,
            };
          });

        return formatOptimizedResponse({
          totalMatched: matches.length,
          note: "Disabled tools can be toggled on in Krix Settings -> Tool Permissions or via the X-MCP-Toolsets header.",
          tools: matches.slice(0, 60),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );
}

// ---------------------------------------------------------------------------
// 5. Lightweight MCP App UI Resources (ui://) & Elicitation Helpers
// ---------------------------------------------------------------------------

export function buildElicitationSchema(
  title: string,
  fields: Array<{
    name: string;
    label: string;
    type?: "string" | "boolean" | "number";
    required?: boolean;
    description?: string;
  }>,
): {
  title: string;
  type: "object";
  properties: Record<string, { type: string; title: string; description?: string }>;
  required: string[];
} {
  const properties: Record<string, { type: string; title: string; description?: string }> = {};
  const required: string[] = [];
  for (const f of fields) {
    properties[f.name] = {
      type: f.type || "string",
      title: f.label,
      ...(f.description ? { description: f.description } : {}),
    };
    if (f.required) required.push(f.name);
  }
  return { title, type: "object", properties, required };
}

/**
 * Ready-to-use MCP Elicitation JSON schemas for high-value interactive flows
 * (Environment Variables, Presigned Uploads, and Repository/Branch switching).
 */
export const KRIX_ELICITATION_SCHEMAS = {
  envVarUpsert: buildElicitationSchema("Add or Update Sandbox Environment Variable", [
    {
      name: "name",
      label: "Variable Name",
      type: "string",
      required: true,
      description: "Uppercase shell identifier (e.g. OPENAI_API_KEY, DATABASE_URL).",
    },
    {
      name: "value",
      label: "Value",
      type: "string",
      required: true,
      description: "Stored encrypted with AES-256-GCM and injected into the sandbox.",
    },
    {
      name: "secret",
      label: "Mask in UI & logs",
      type: "boolean",
      required: false,
      description: "When enabled, value is hidden behind dots in Krix Settings.",
    },
    {
      name: "note",
      label: "Note (optional)",
      type: "string",
      required: false,
      description: "Short label for what this variable is used for.",
    },
  ]),
  uploadLinkConfig: buildElicitationSchema("Create Presigned Upload Link", [
    {
      name: "ttlMinutes",
      label: "Link Expiry (minutes)",
      type: "number",
      required: false,
      description: "How long the upload link stays valid (5–1440 minutes).",
    },
    {
      name: "maxFiles",
      label: "Max Files Allowed",
      type: "number",
      required: false,
      description: "Maximum number of files accepted through this link (1–50).",
    },
    {
      name: "label",
      label: "Optional Label",
      type: "string",
      required: false,
      description: "Friendly name shown on the upload page.",
    },
  ]),
  repoBranchSelect: buildElicitationSchema("Set Active Repository & Branch", [
    {
      name: "owner",
      label: "Repository Owner",
      type: "string",
      required: true,
      description: "GitHub username or organization name.",
    },
    {
      name: "repo",
      label: "Repository Name",
      type: "string",
      required: true,
      description: "Repository slug without owner prefix.",
    },
    {
      name: "branch",
      label: "Branch",
      type: "string",
      required: false,
      description: "Target branch (defaults to repository default branch).",
    },
  ]),
} as const;

export interface KrixUiEnvEntry {
  name: string;
  scope: "global" | "key";
  secret?: boolean;
  note?: string;
}

export interface KrixUiContextSummary {
  baseUrl?: string;
  repo?: string;
  branch?: string;
  envCount?: number;
  envEntries?: KrixUiEnvEntry[];
  sandboxActive?: boolean;
  readOnly?: boolean;
  lockdown?: boolean;
  uploadTtlMin?: number;
  uploadMaxFiles?: number;
  dailyUsed?: number;
  dailyLimit?: number;
  storageMb?: number;
  maxFileMb?: number;
  rateLimitPerMin?: number;
  role?: string;
}

const KRIX_UI_BASE_CSS = `
*{box-sizing:border-box}
body{margin:0;padding:12px;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#0a0a0a;color:#ededed}
.card{border:1px solid #26262a;border-radius:12px;padding:14px 16px;background:#121214}
.head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px}
.title{font-weight:600;font-size:14px;color:#fafafa;letter-spacing:-0.01em}
.sub{font-size:12px;color:#8a8a93;margin-top:2px}
.pill{font-size:11px;font-weight:500;padding:2px 8px;border-radius:999px;background:#1e1e22;border:1px solid #2e2e34;color:#a1a1aa;white-space:nowrap}
.pill.ok{background:rgba(34,197,94,.12);border-color:rgba(34,197,94,.3);color:#4ade80}
.pill.warn{background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.3);color:#fbbf24}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.stat{background:#18181b;border:1px solid #26262a;border-radius:8px;padding:9px 11px}
.k{font-size:11px;color:#8a8a93}
.v{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#f4f4f5;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rows{border:1px solid #26262a;border-radius:8px;overflow:hidden;background:#18181b}
.row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 11px;border-bottom:1px solid #232328}
.row:last-child{border-bottom:none}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#f4f4f5}
.muted{font-size:11px;color:#8a8a93}
.bar{height:7px;border-radius:999px;background:#232328;overflow:hidden;margin:10px 0 6px}
.bar-fill{height:100%;border-radius:999px;background:#f4f4f5}
.bar-fill.warn{background:#f59e0b}
.bar-fill.crit{background:#ef4444}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.btn{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:7px;font-size:12px;font-weight:500;text-decoration:none;background:#ededed;color:#0a0a0a;border:1px solid #ededed}
.btn.sec{background:#18181b;color:#e4e4e7;border-color:#2e2e34}
.empty{padding:14px 12px;text-align:center;font-size:12px;color:#8a8a93;background:#18181b;border:1px dashed #2e2e34;border-radius:8px}
`;

export function registerKrixUiResources(
  server: McpServer,
  sessionId: string,
  getContextSummary?: () => KrixUiContextSummary,
): void {
  const safeEsc = (v: string) =>
    v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const safeHref = (base: string | undefined, path: string): string => {
    const cleanBase = String(base || "").replace(/\/+$/, "");
    return safeEsc(cleanBase ? `${cleanBase}${path}` : path);
  };

  // 1. Workspace & Sandbox Status Card
  server.registerResource(
    "krix-ui-status-card",
    "ui://krix/status-card",
    {
      description: "Compact MCP App card showing active Git host/repo, default branch, sandbox state, security mode, and configured env var count.",
      mimeType: "text/html+mcp",
    },
    async () => {
      const info = getContextSummary ? getContextSummary() : {};
      const repo = safeEsc(info.repo || "github.com");
      const branch = safeEsc(info.branch || "main");
      const envCount = Number(info.envCount || 0);
      const modeBadge = info.lockdown
        ? `<span class="pill warn">Lockdown</span>`
        : info.readOnly
          ? `<span class="pill warn">Read-only</span>`
          : `<span class="pill ok">${info.sandboxActive ? "Sandbox active" : "Ready"}</span>`;

      const html = `<!doctype html><html><head><meta charset="utf-8"><style>${KRIX_UI_BASE_CSS}</style></head><body><div class="card"><div class="head"><div><div class="title">Krix Workspace</div><div class="sub">Session ${safeEsc(sessionId.slice(0, 8))}</div></div>${modeBadge}</div><div class="grid"><div class="stat"><div class="k">Git Host</div><div class="v">${repo}</div></div><div class="stat"><div class="k">Default Branch</div><div class="v">${branch}</div></div><div class="stat"><div class="k">Env Vars</div><div class="v">${envCount} active</div></div></div><div class="actions"><a class="btn" href="${safeHref(info.baseUrl, "/dashboard")}" target="_blank" rel="noopener">Open Dashboard</a><a class="btn sec" href="${safeHref(info.baseUrl, "/settings")}" target="_blank" rel="noopener">Settings</a></div></div></body></html>`;
      return {
        contents: [
          {
            uri: "ui://krix/status-card",
            mimeType: "text/html+mcp",
            text: html,
          },
        ],
      };
    },
  );

  // 2. Environment Variables Manager Card (masked names & scopes only — never exposes values)
  server.registerResource(
    "krix-ui-env-manager",
    "ui://krix/env-manager",
    {
      description: "MCP App card listing active global and per-key sandbox environment variable names (values masked) with quick access to Krix Environment Settings.",
      mimeType: "text/html+mcp",
    },
    async () => {
      const info = getContextSummary ? getContextSummary() : {};
      const entries = Array.isArray(info.envEntries) ? info.envEntries : [];
      const rowsHtml = entries.length
        ? `<div class="rows">${entries
            .slice(0, 20)
            .map((e) => {
              const scopePill =
                e.scope === "key"
                  ? `<span class="pill warn">Key</span>`
                  : `<span class="pill">Global</span>`;
              const mask = e.secret !== false ? "••••••••" : "plain";
              return `<div class="row"><div><div class="mono">${safeEsc(e.name)}</div>${e.note ? `<div class="muted">${safeEsc(e.note)}</div>` : ""}</div><div style="display:flex;align-items:center;gap:6px"><span class="muted mono">${mask}</span>${scopePill}</div></div>`;
            })
            .join("")}</div>`
        : `<div class="empty">No sandbox environment variables configured yet. Add global or per-key variables in Krix Settings.</div>`;

      const html = `<!doctype html><html><head><meta charset="utf-8"><style>${KRIX_UI_BASE_CSS}</style></head><body><div class="card"><div class="head"><div><div class="title">Environment Variables</div><div class="sub">AES-256-GCM encrypted &amp; injected into sandbox shells</div></div><span class="pill">${entries.length} active</span></div>${rowsHtml}<div class="actions"><a class="btn" href="${safeHref(info.baseUrl, "/settings/env")}" target="_blank" rel="noopener">Manage Variables</a></div></div></body></html>`;
      return {
        contents: [
          {
            uri: "ui://krix/env-manager",
            mimeType: "text/html+mcp",
            text: html,
          },
        ],
      };
    },
  );

  // 3. Presigned Upload & File Share Widget
  server.registerResource(
    "krix-ui-upload-widget",
    "ui://krix/upload-widget",
    {
      description: "MCP App card showing current chunked upload link defaults (TTL, max files, max file size) with one-click access to /upload and /store.",
      mimeType: "text/html+mcp",
    },
    async () => {
      const info = getContextSummary ? getContextSummary() : {};
      const ttlMin = Number(info.uploadTtlMin || 30);
      const maxFiles = Number(info.uploadMaxFiles || 10);
      const maxFileMb = Number(info.maxFileMb || 25);

      const html = `<!doctype html><html><head><meta charset="utf-8"><style>${KRIX_UI_BASE_CSS}</style></head><body><div class="card"><div class="head"><div><div class="title">Upload &amp; File Store</div><div class="sub">Chunked uploads with automatic sandbox sync</div></div><span class="pill ok">Ready</span></div><div class="grid"><div class="stat"><div class="k">Link Expiry</div><div class="v">${ttlMin} min</div></div><div class="stat"><div class="k">Max Files</div><div class="v">${maxFiles} / link</div></div><div class="stat"><div class="k">Max File Size</div><div class="v">${maxFileMb} MB</div></div></div><div class="actions"><a class="btn" href="${safeHref(info.baseUrl, "/upload")}" target="_blank" rel="noopener">Open Uploader</a><a class="btn sec" href="${safeHref(info.baseUrl, "/store")}" target="_blank" rel="noopener">Browse Store</a></div></div></body></html>`;
      return {
        contents: [
          {
            uri: "ui://krix/upload-widget",
            mimeType: "text/html+mcp",
            text: html,
          },
        ],
      };
    },
  );

  // 4. Daily Usage & Resource Quota Card
  server.registerResource(
    "krix-ui-quota-card",
    "ui://krix/quota-card",
    {
      description: "MCP App card displaying live daily request usage vs. daily limit, rate limit, and workspace storage quota.",
      mimeType: "text/html+mcp",
    },
    async () => {
      const info = getContextSummary ? getContextSummary() : {};
      const dailyUsed = Math.max(0, Number(info.dailyUsed || 0));
      const dailyLimit = Math.max(1, Number(info.dailyLimit || 500));
      const pct = Math.min(100, Math.round((dailyUsed / dailyLimit) * 100));
      const fillClass = pct >= 90 ? "crit" : pct >= 70 ? "warn" : "";
      const roleLabel = safeEsc(info.role === "owner" ? "Owner" : "Standard");
      const storageMb = Number(info.storageMb || 100);
      const ratePerMin = Number(info.rateLimitPerMin || 60);

      const html = `<!doctype html><html><head><meta charset="utf-8"><style>${KRIX_UI_BASE_CSS}</style></head><body><div class="card"><div class="head"><div><div class="title">Daily Usage &amp; Quota</div><div class="sub">${dailyUsed.toLocaleString("en-US")} / ${dailyLimit.toLocaleString("en-US")} requests today (${pct}%)</div></div><span class="pill">${roleLabel}</span></div><div class="bar"><div class="bar-fill ${fillClass}" style="width:${pct}%"></div></div><div class="grid-2" style="margin-top:10px"><div class="stat"><div class="k">Rate Limit</div><div class="v">${ratePerMin} req / min</div></div><div class="stat"><div class="k">Storage Cap</div><div class="v">${storageMb} MB</div></div></div><div class="actions"><a class="btn sec" href="${safeHref(info.baseUrl, "/settings/quota")}" target="_blank" rel="noopener">View Resource Quota</a><a class="btn sec" href="${safeHref(info.baseUrl, "/usage")}" target="_blank" rel="noopener">Usage Analytics</a></div></div></body></html>`;
      return {
        contents: [
          {
            uri: "ui://krix/quota-card",
            mimeType: "text/html+mcp",
            text: html,
          },
        ],
      };
    },
  );
}
