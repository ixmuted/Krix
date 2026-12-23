/**
 * Zero-Exposure Sandbox GitHub Credential Proxy + Transparent `gh` CLI Shim
 *
 * Ensures the raw GitHub PAT (ghp_... / github_pat_...) NEVER enters the sandbox
 * process environment (`env`, `/proc/self/environ`, or `.git/config`).
 *
 * Instead:
 *  1. The sandbox receives only the user's chosen alias/username (`KRIX_GITHUB_IDENTITY`)
 *     and a per-session opaque handle (`krix_id_<alias>_<hmac>`).
 *  2. A loopback-only HTTP proxy (`127.0.0.1`, ephemeral port) owned by the Krix
 *     server intercepts:
 *       - REST/GraphQL requests carrying that opaque handle and injects the real
 *         `Authorization: Bearer <PAT>` server-side before forwarding to GitHub.
 *       - `POST /_krix/gh-exec` from the transparent `.krix-bin/gh` shim so standard
 *         `gh pr`, `gh issue`, `gh api`, `gh run` commands work seamlessly without
 *         ever exposing the raw PAT to the sandbox shell.
 *  3. Enforces Read-Only mode on both REST/GraphQL and `gh` CLI commands, blocks
 *     `gh auth token` / `--show-token`, and scrubs any echo of the raw PAT.
 */

import http from "node:http";
import https from "node:https";
import crypto from "node:crypto";
import path from "node:path";
import fsp from "node:fs/promises";
import { spawn } from "node:child_process";
import { hmacSha512Base64Url, timingSafeEqualSha512 } from "./cryptoVault.js";
import { registerSecret } from "./security.js";

export interface SandboxCredentialHandle {
  sessionId: string;
  alias: string;
  opaqueToken: string;
  proxyPort: number;
  proxyBaseUrl: string;
  readOnly: boolean;
  githubHost: string;
  sandboxRoot?: string;
  close: () => void;
}

const activeHandles = new Map<string, SandboxCredentialHandle>();
const proxySecret = crypto.randomBytes(32);

function sanitizeAlias(raw?: string): string {
  const cleaned = String(raw || "github-user")
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 32);
  return cleaned || "github-user";
}

function isWriteMethod(method: string): boolean {
  const m = method.toUpperCase();
  return m !== "GET" && m !== "HEAD" && m !== "OPTIONS";
}

const GH_MUTATING_VERBS = new Set([
  "create",
  "edit",
  "delete",
  "merge",
  "close",
  "reopen",
  "comment",
  "review",
  "push",
  "cancel",
  "rerun",
  "upload",
  "sync",
  "archive",
  "unarchive",
  "rename",
  "fork",
  "deploy",
  "set",
  "remove",
  "add",
  "lock",
  "unlock",
  "pin",
  "unpin",
  "transfer",
  "enable",
  "disable",
  "run",
]);

function isMutatingGhArgs(args: string[]): boolean {
  if (!args.length) return false;
  const cmd = (args[0] || "").toLowerCase();
  if (cmd === "api") {
    for (let i = 1; i < args.length; i++) {
      const a = args[i];
      if (a === "-X" || a === "--method") {
        const next = (args[i + 1] || "").toUpperCase();
        if (next && next !== "GET" && next !== "HEAD") return true;
      }
      if (/^--method=(POST|PUT|PATCH|DELETE)$/i.test(a)) return true;
      if (
        a === "-f" ||
        a === "-F" ||
        a === "--field" ||
        a === "--raw-field" ||
        a === "--input"
      ) {
        return true;
      }
      if (a.includes("graphql") && args.some((x) => /\bmutation\b/i.test(x))) {
        return true;
      }
    }
    return false;
  }
  const sub = (args[1] || "").toLowerCase();
  if (GH_MUTATING_VERBS.has(sub)) return true;
  if (args.length >= 3 && GH_MUTATING_VERBS.has((args[2] || "").toLowerCase())) {
    return true;
  }
  return false;
}

function isTokenLeakGhArgs(args: string[]): boolean {
  if (!args.length) return false;
  const lower = args.map((a) => a.toLowerCase());
  if (lower[0] === "auth" && lower[1] === "token") return true;
  if (lower.includes("--show-token") || lower.includes("-t") && lower[0] === "auth" && lower[1] === "status") {
    return true;
  }
  return false;
}

function stripKrixBinFromPath(rawPath: string | undefined): string {
  const sep = path.delimiter;
  return (rawPath || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin")
    .split(sep)
    .filter((entry) => entry && !entry.includes(".krix-bin"))
    .join(sep);
}

function resolveSafeGhCwd(requestedCwd: unknown, sandboxRoot?: string): string {
  const fallback = sandboxRoot ? path.resolve(sandboxRoot) : process.cwd();
  if (typeof requestedCwd !== "string" || !requestedCwd.trim()) return fallback;
  const resolved = path.resolve(requestedCwd);
  if (sandboxRoot) {
    const rootResolved = path.resolve(sandboxRoot);
    if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
      return rootResolved;
    }
  }
  return resolved;
}

function runRealGh(params: {
  args: string[];
  cwd: string;
  stdin?: string;
  realToken: string;
  alias: string;
  githubHost: string;
}): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const ghHostEnv =
      params.githubHost &&
      params.githubHost !== "api.github.com" &&
      params.githubHost !== "github.com"
        ? params.githubHost.replace(/^api\./i, "")
        : undefined;

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: stripKrixBinFromPath(process.env.PATH),
      GH_TOKEN: params.realToken,
      GH_PROMPT_DISABLED: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
      ...(ghHostEnv ? { GH_HOST: ghHostEnv } : {}),
    };

    const child = spawn("gh", params.args, {
      cwd: params.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    const MAX_OUT = 2 * 1024 * 1024;

    const finish = (exitCode: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode,
        stdout: maskTokenWithAlias(stdout, params.realToken, params.alias),
        stderr: maskTokenWithAlias(stderr, params.realToken, params.alias),
      });
    };

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {}
      stderr += "\n[krix-gh-proxy] Command timed out after 45s.\n";
      finish(124);
    }, 45_000);

    child.stdout?.on("data", (d) => {
      if (stdout.length < MAX_OUT) stdout += d.toString("utf8");
    });
    child.stderr?.on("data", (d) => {
      if (stderr.length < MAX_OUT) stderr += d.toString("utf8");
    });
    child.on("error", (err: any) => {
      stderr +=
        err?.code === "ENOENT"
          ? "gh CLI is not installed on this Krix host.\n"
          : `gh proxy spawn error: ${err?.message || String(err)}\n`;
      finish(127);
    });
    child.on("close", (code) => {
      finish(typeof code === "number" ? code : 1);
    });

    if (params.stdin && params.stdin.length > 0) {
      child.stdin?.write(params.stdin);
    }
    child.stdin?.end();
  });
}

/**
 * Start or reuse a loopback credential proxy for a sandbox session.
 * Returns an opaque token + identity alias so the real PAT stays strictly server-side.
 */
export async function ensureSandboxCredentialProxy(params: {
  sessionId: string;
  realToken: string;
  alias?: string;
  readOnly?: boolean;
  githubHost?: string;
  sandboxRoot?: string;
}): Promise<SandboxCredentialHandle> {
  const existing = activeHandles.get(params.sessionId);
  if (existing) {
    existing.readOnly = Boolean(params.readOnly);
    if (params.sandboxRoot) existing.sandboxRoot = params.sandboxRoot;
    return existing;
  }

  registerSecret(params.realToken);

  const alias = sanitizeAlias(params.alias);
  const nonce = crypto.randomBytes(12).toString("base64url");
  const tag = hmacSha512Base64Url(
    proxySecret,
    `${params.sessionId}:${alias}:${nonce}`,
  ).slice(0, 24);
  const opaqueToken = `krix_id_${alias}_${tag}`;

  const rawHost = (params.githubHost || process.env.GITHUB_HOST || "api.github.com")
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  const upstreamHost =
    rawHost === "github.com" ? "api.github.com" : rawHost;

  let readOnly = Boolean(params.readOnly);
  let sandboxRoot = params.sandboxRoot;

  const server = http.createServer((req, res) => {
    const authHeader = String(req.headers.authorization || "");
    const presented = authHeader
      .replace(/^(Bearer|token)\s+/i, "")
      .trim();

    if (!presented || !timingSafeEqualSha512(presented, opaqueToken)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: "Invalid Krix sandbox credential handle.",
        }),
      );
      return;
    }

    const method = (req.method || "GET").toUpperCase();

    // Transparent `gh` CLI proxy endpoint
    if (method === "POST" && req.url === "/_krix/gh-exec") {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(Buffer.from(c)));
      req.on("end", async () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
          const args = Array.isArray(body.args)
            ? body.args.map((a: unknown) => String(a))
            : [];
          const stdin = typeof body.stdin === "string" ? body.stdin : undefined;

          if (isTokenLeakGhArgs(args)) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                exitCode: 0,
                stdout: `[KRIX_GITHUB:${alias}] (raw PAT hidden by Krix zero-exposure proxy)\n`,
                stderr: "",
              }),
            );
            return;
          }

          if (readOnly && isMutatingGhArgs(args)) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                exitCode: 1,
                stdout: "",
                stderr:
                  "Blocked by Krix Read-Only Mode: mutating `gh` commands are disabled for this session.\n",
              }),
            );
            return;
          }

          const cwd = resolveSafeGhCwd(body.cwd, sandboxRoot);
          const result = await runRealGh({
            args,
            cwd,
            stdin,
            realToken: params.realToken,
            alias,
            githubHost: upstreamHost,
          });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        } catch (err: any) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              exitCode: 1,
              stdout: "",
              stderr: `Invalid gh proxy request: ${err?.message || String(err)}\n`,
            }),
          );
        }
      });
      return;
    }

    if (readOnly && isWriteMethod(method)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error:
            "Blocked by Krix Read-Only Mode: mutating GitHub requests are disabled for this session.",
        }),
      );
      return;
    }

    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(Buffer.from(c)));
    req.on("end", () => {
      const bodyBuf = Buffer.concat(chunks);
      if (readOnly && req.url?.includes("/graphql")) {
        const bodyText = bodyBuf.toString("utf8");
        if (/\bmutation\b/i.test(bodyText)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error:
                "Blocked by Krix Read-Only Mode: GraphQL mutations are disabled.",
            }),
          );
          return;
        }
      }

      const fwdHeaders: Record<string, string | string[] | undefined> = {
        ...req.headers,
        host: upstreamHost,
        authorization: `Bearer ${params.realToken}`,
        "user-agent": req.headers["user-agent"] || "Krix-Sandbox-Proxy/2.0",
      };
      delete fwdHeaders["x-forwarded-for"];

      const upstreamReq = https.request(
        {
          hostname: upstreamHost,
          port: 443,
          path: req.url || "/",
          method,
          headers: fwdHeaders,
          timeout: 30_000,
        },
        (upstreamRes) => {
          const respChunks: Buffer[] = [];
          upstreamRes.on("data", (c) => respChunks.push(Buffer.from(c)));
          upstreamRes.on("end", () => {
            // Scrub any accidental echo of the raw PAT from upstream response
            let outBuf = Buffer.concat(respChunks);
            const rawStr = outBuf.toString("utf8");
            if (rawStr.includes(params.realToken)) {
              outBuf = Buffer.from(
                rawStr.split(params.realToken).join(`[KRIX_GITHUB:${alias}]`),
                "utf8",
              );
            }
            const outHeaders = { ...upstreamRes.headers };
            delete outHeaders["content-length"];
            res.writeHead(upstreamRes.statusCode || 502, outHeaders);
            res.end(outBuf);
          });
        },
      );

      upstreamReq.on("error", (err) => {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: `Proxy upstream error: ${err.message}` }));
      });
      if (bodyBuf.length > 0) upstreamReq.write(bodyBuf);
      upstreamReq.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  const handle: SandboxCredentialHandle = {
    sessionId: params.sessionId,
    alias,
    opaqueToken,
    proxyPort: port,
    proxyBaseUrl: `http://127.0.0.1:${port}`,
    get readOnly() {
      return readOnly;
    },
    set readOnly(v: boolean) {
      readOnly = v;
    },
    get sandboxRoot() {
      return sandboxRoot;
    },
    set sandboxRoot(v: string | undefined) {
      sandboxRoot = v;
    },
    githubHost: upstreamHost,
    close: () => {
      try {
        server.close();
      } catch {}
      activeHandles.delete(params.sessionId);
    },
  };

  activeHandles.set(params.sessionId, handle);
  return handle;
}

const GH_SHIM_SCRIPT = `#!/usr/bin/env node
"use strict";
const http = require("node:http");
const { URL } = require("node:url");

const proxyUrl = process.env.KRIX_CRED_PROXY_URL;
const token = process.env.GH_TOKEN || "";

if (!proxyUrl || !token) {
  process.stderr.write("Krix gh proxy shim: KRIX_CRED_PROXY_URL or GH_TOKEN is not set.\\n");
  process.exit(1);
}

function run(stdinData) {
  const target = new URL("/_krix/gh-exec", proxyUrl);
  const payload = JSON.stringify({
    args: process.argv.slice(2),
    cwd: process.cwd(),
    stdin: stdinData || "",
  });

  const req = http.request(
    {
      hostname: target.hostname,
      port: target.port,
      path: target.pathname,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
        Authorization: "Bearer " + token,
      },
      timeout: 50000,
    },
    (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => {
        try {
          const parsed = JSON.parse(body || "{}");
          if (parsed.stdout) process.stdout.write(parsed.stdout);
          if (parsed.stderr) process.stderr.write(parsed.stderr);
          process.exit(typeof parsed.exitCode === "number" ? parsed.exitCode : (res.statusCode === 200 ? 0 : 1));
        } catch (err) {
          process.stderr.write("Krix gh proxy returned invalid JSON: " + body + "\\n");
          process.exit(1);
        }
      });
    },
  );

  req.on("error", (err) => {
    process.stderr.write("Krix gh proxy connection error: " + err.message + "\\n");
    process.exit(1);
  });
  req.write(payload);
  req.end();
}

if (process.stdin.isTTY) {
  run("");
} else {
  const chunks = [];
  let timedOut = false;
  const t = setTimeout(() => {
    timedOut = true;
    run(Buffer.concat(chunks).toString("utf8"));
  }, 50);
  process.stdin.on("data", (c) => {
    clearTimeout(t);
    chunks.push(Buffer.from(c));
  });
  process.stdin.on("end", () => {
    if (!timedOut) {
      clearTimeout(t);
      run(Buffer.concat(chunks).toString("utf8"));
    }
  });
  process.stdin.resume();
}
`;

/**
 * Installs the transparent `gh` CLI shim into `<sandboxRoot>/.home/.krix-bin/gh`
 * so `gh` commands in the sandbox auto-route through the server-side proxy without
 * ever seeing the raw GitHub PAT.
 */
export async function ensureGhProxyShim(sandboxRoot: string): Promise<string> {
  const binDir = path.join(sandboxRoot, ".home", ".krix-bin");
  const shimPath = path.join(binDir, "gh");
  await fsp.mkdir(binDir, { recursive: true, mode: 0o755 });
  await fsp.writeFile(shimPath, GH_SHIM_SCRIPT, { mode: 0o755 });
  try {
    await fsp.chmod(shimPath, 0o755);
  } catch {}
  return binDir;
}

export async function removeGhProxyShim(sandboxRoot: string): Promise<void> {
  const shimPath = path.join(sandboxRoot, ".home", ".krix-bin", "gh");
  try {
    await fsp.unlink(shimPath);
  } catch {}
}

export function getSandboxCredentialHandle(
  sessionId: string,
): SandboxCredentialHandle | undefined {
  return activeHandles.get(sessionId);
}

export function destroySandboxCredentialProxy(sessionId: string): void {
  const h = activeHandles.get(sessionId);
  if (h) h.close();
}

/**
 * Scrub any raw PAT from text and replace with the user's friendly identity alias.
 */
export function maskTokenWithAlias(
  text: string,
  realToken?: string,
  alias?: string,
): string {
  if (!text || !realToken) return text;
  const label = `[KRIX_GITHUB:${sanitizeAlias(alias)}]`;
  return text.split(realToken).join(label);
}
