/**
 * Batch `upload_files` Tool & One-Time Pre-Signed Upload URLs
 *
 * Bridges external AI working directories (Gemini, Claude, ChatGPT, Antigravity)
 * directly into Krix's isolated per-user `upload/` directory:
 *  1. `upload_files`: Atomic multi-file batch upload into `upload/` in a single MCP
 *     call (supports both UTF-8 text and binary-safe base64 `content_b64`).
 *  2. `create_upload_url` + `POST /api/upload/presigned/:token`: Mints a short-lived,
 *     HMAC-SHA512 + RSA-PSS-SHA512 signed upload URL so agents with outbound internet
 *     can `curl` files straight into `upload/` with zero LLM token overhead.
 */

import type { Express, Request, Response } from "express";
import type { McpServer } from "@modelcontextprotocol/server";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs/promises";
import { z } from "zod";
import {
  formatError,
  formatOptimizedResponse,
  getToolAnnotations,
  makeRegistrar,
  sandboxRootPath,
  sanitizePath,
} from "./security.js";
import {
  hmacSha512Base64Url,
  rsaSignSha512,
  rsaVerifySha512,
  timingSafeEqualSha512,
} from "./cryptoVault.js";
import { UPLOAD_DIR } from "./uploadSessions.js";

interface PresignedGrant {
  id: string;
  sessionId: string;
  sandboxRoot: string;
  expiresAt: number;
  maxFiles: number;
  usedFiles: number;
  maxBytesPerFile: number;
  hmac: string;
  rsaSig: string;
}

const presignedGrants = new Map<string, PresignedGrant>();
const grantSecret = crypto.randomBytes(32);

function purgeExpiredGrants(): void {
  const now = Date.now();
  for (const [k, g] of presignedGrants.entries()) {
    if (g.expiresAt <= now || g.usedFiles >= g.maxFiles) {
      presignedGrants.delete(k);
    }
  }
}

function safeUploadFilename(rawPath: string): string {
  const normalized = sanitizePath(rawPath)
    .replace(/^upload\/+/i, "")
    .replace(/^\/+/, "");
  if (!normalized || normalized === "." || normalized.includes("..")) {
    throw new Error(`Invalid upload path: ${rawPath}`);
  }
  return normalized;
}

/** Register `upload_files` and `create_upload_url` MCP tools. */
export function registerPresignedUploadTools(
  server: McpServer,
  sessionId: string,
  registry: Record<string, any>,
  getPublicBase: () => string,
  defaults?: { ttlMinutes?: number; maxFiles?: number },
): void {
  const defaultTtlMin = Math.min(60, Math.max(2, Number(defaults?.ttlMinutes) || 10));
  const defaultMaxFiles = Math.min(20, Math.max(1, Number(defaults?.maxFiles) || 5));
  const reg = makeRegistrar(server, registry, sessionId);

  reg(
    "upload_files",
    {
      description:
        "Batch-upload one or more files from the AI host's working directory directly into Krix's `upload/` directory in a single call. Supports UTF-8 `content` and binary-safe base64 `content_b64`.",
      inputSchema: {
        files: z
          .array(
            z.object({
              path: z
                .string()
                .describe("Destination filename or relative path inside upload/ (e.g. 'data.csv' or 'assets/logo.png')."),
              content: z.string().optional().describe("UTF-8 text file content."),
              content_b64: z
                .string()
                .optional()
                .describe("Base64-encoded binary file content (for images, PDFs, ZIPs, etc.)."),
            }),
          )
          .min(1)
          .max(50),
      },
      annotations: getToolAnnotations("upload_files"),
    },
    async (args: any) => {
      try {
        const root = sandboxRootPath(sessionId);
        const uploadRoot = path.resolve(root, UPLOAD_DIR);
        await fs.mkdir(uploadRoot, { recursive: true });

        const results: Array<{ path: string; sandboxPath: string; bytes: number }> = [];
        for (const f of args.files) {
          const rel = safeUploadFilename(f.path);
          const abs = path.resolve(uploadRoot, rel);
          if (!abs.startsWith(uploadRoot + path.sep) && abs !== uploadRoot) {
            throw new Error(`Path escapes upload/: ${f.path}`);
          }
          await fs.mkdir(path.dirname(abs), { recursive: true });
          let buf: Buffer;
          if (typeof f.content_b64 === "string") {
            buf = Buffer.from(f.content_b64.replace(/\s+/g, ""), "base64");
          } else if (typeof f.content === "string") {
            buf = Buffer.from(f.content, "utf8");
          } else {
            throw new Error(`File "${f.path}" requires either content or content_b64.`);
          }
          await fs.writeFile(abs, buf);
          results.push({
            path: rel,
            sandboxPath: `${UPLOAD_DIR}/${rel}`,
            bytes: buf.length,
          });
        }

        return formatOptimizedResponse({
          ok: true,
          uploadedCount: results.length,
          totalBytes: results.reduce((acc, r) => acc + r.bytes, 0),
          files: results,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  reg(
    "create_upload_url",
    {
      description:
        "Mint a short-lived, HMAC-SHA512 + RSA-2048 signed pre-signed POST upload URL. Agents with outbound internet (Antigravity, Claude Code, local scripts) can `curl --data-binary @file` straight into Krix's `upload/` directory with zero LLM token overhead.",
      inputSchema: {
        ttlMinutes: z.number().min(1).max(60).optional(),
        maxFiles: z.number().min(1).max(20).optional(),
      },
      annotations: getToolAnnotations("create_upload_url"),
    },
    async (args: any) => {
      try {
        purgeExpiredGrants();
        const id = crypto.randomBytes(18).toString("base64url");
        const ttlMin = Math.min(60, Math.max(1, Number(args.ttlMinutes) || defaultTtlMin));
        const maxFiles = Math.min(20, Math.max(1, Number(args.maxFiles) || defaultMaxFiles));
        const expiresAt = Date.now() + ttlMin * 60 * 1000;
        const root = sandboxRootPath(sessionId);

        const payload = `${id}:${sessionId}:${expiresAt}:${maxFiles}`;
        const hmac = hmacSha512Base64Url(grantSecret, payload);
        const rsaSig = rsaSignSha512(payload);

        presignedGrants.set(id, {
          id,
          sessionId,
          sandboxRoot: root,
          expiresAt,
          maxFiles,
          usedFiles: 0,
          maxBytesPerFile: 50 * 1024 * 1024,
          hmac,
          rsaSig,
        });

        const base = getPublicBase().replace(/\/+$/, "");
        const uploadUrl = `${base}/api/upload/presigned/${encodeURIComponent(id)}?sig=${encodeURIComponent(hmac)}`;

        return formatOptimizedResponse({
          ok: true,
          uploadUrl,
          expiresAt: new Date(expiresAt).toISOString(),
          maxFiles,
          signatureAlgorithm: "HMAC-SHA512 + RSA-PSS-SHA512",
          curlExample: `curl -X POST -H "X-Filename: myfile.zip" --data-binary @./myfile.zip "${uploadUrl}"`,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );
}

/** Express route handling `POST /api/upload/presigned/:token` into the session's `upload/` directory. */
export function registerPresignedUploadRoutes(app: Express): void {
  app.post("/api/upload/presigned/:token", async (req: Request, res: Response) => {
    purgeExpiredGrants();
    const token = String(req.params.token || "").trim();
    const sig = String(req.query.sig || req.headers["x-krix-sig"] || "").trim();
    const grant = presignedGrants.get(token);

    if (!grant || grant.expiresAt <= Date.now()) {
      res.status(404).json({ error: "Pre-signed upload URL is invalid or expired." });
      return;
    }

    const payload = `${grant.id}:${grant.sessionId}:${grant.expiresAt}:${grant.maxFiles}`;
    if (
      !sig ||
      !timingSafeEqualSha512(sig, grant.hmac) ||
      !rsaVerifySha512(payload, grant.rsaSig)
    ) {
      res.status(403).json({ error: "Cryptographic signature verification failed." });
      return;
    }

    if (grant.usedFiles >= grant.maxFiles) {
      presignedGrants.delete(token);
      res.status(410).json({ error: "Pre-signed upload URL max file limit reached." });
      return;
    }

    const rawName = String(
      req.headers["x-filename"] || req.query.filename || `upload_${Date.now()}.bin`,
    );

    try {
      const rel = safeUploadFilename(rawName);
      const uploadRoot = path.resolve(grant.sandboxRoot, UPLOAD_DIR);
      const abs = path.resolve(uploadRoot, rel);
      if (!abs.startsWith(uploadRoot + path.sep) && abs !== uploadRoot) {
        res.status(400).json({ error: "Invalid filename path." });
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req) {
        const b = Buffer.from(chunk);
        total += b.length;
        if (total > grant.maxBytesPerFile) {
          res.status(413).json({ error: "File exceeds maximum allowed size." });
          return;
        }
        chunks.push(b);
      }

      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, Buffer.concat(chunks));
      grant.usedFiles++;
      if (grant.usedFiles >= grant.maxFiles) {
        presignedGrants.delete(token);
      }

      res.json({
        ok: true,
        sandboxPath: `${UPLOAD_DIR}/${rel}`,
        bytes: total,
        remainingUploads: Math.max(0, grant.maxFiles - grant.usedFiles),
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "Upload failed." });
    }
  });
}
