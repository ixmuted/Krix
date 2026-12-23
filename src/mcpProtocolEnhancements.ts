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

export function registerKrixUiResources(
  server: McpServer,
  sessionId: string,
  getContextSummary?: () => {
    repo?: string;
    branch?: string;
    envCount?: number;
    sandboxActive?: boolean;
  },
): void {
  const safeEsc = (v: string) =>
    v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  server.resource(
    "krix-ui-status-card",
    "ui://krix/status-card",
    {
      description: "Compact interactive HTML status card for MCP App-capable clients showing active repo, branch, and sandbox state.",
      mimeType: "text/html+mcp",
    },
    async () => {
      const info = getContextSummary ? getContextSummary() : {};
      const repo = safeEsc(info.repo || "No active repository");
      const branch = safeEsc(info.branch || "—");
      const envCount = Number(info.envCount || 0);
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:12px;font:13px/1.45 system-ui,-apple-system,sans-serif;background:#111;color:#f4f4f5}
.card{border:1px solid #27272a;border-radius:10px;padding:12px 14px;background:#18181b}
.title{font-weight:600;font-size:14px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center}
.pill{font-size:11px;padding:2px 8px;border-radius:999px;background:#27272a;color:#a1a1aa}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.k{font-size:11px;color:#a1a1aa}.v{font-family:ui-monospace,monospace;font-size:12px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
</style></head><body><div class="card"><div class="title"><span>Krix Workspace</span><span class="pill">${info.sandboxActive ? "Sandbox active" : "Ready"}</span></div><div class="grid"><div><div class="k">Repository</div><div class="v">${repo}</div></div><div><div class="k">Branch</div><div class="v">${branch}</div></div><div><div class="k">Env vars</div><div class="v">${envCount} configured</div></div></div></div></body></html>`;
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
}
