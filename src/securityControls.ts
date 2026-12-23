import type { Request, Response, NextFunction } from "express";
import type { Db } from "mongodb";
import crypto from "node:crypto";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const BROWSER_MANAGEMENT_PREFIXES = [
  "/api/",
  "/settings/",
  "/settings/api/",
  "/store/",
  "/upload/",
  "/auth/",
  "/account/",
  "/oauth/revoke",
  "/oauth/authorizations",
];

function expectedOrigin(req: Request): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim();
  if (
    configured &&
    !configured.includes("example.com") &&
    process.env.NODE_ENV !== "test"
  ) {
    try {
      return new URL(configured).origin;
    } catch {}
  }
  return `${req.protocol}://${req.get("host") || "localhost"}`;
}

/** Same-origin guard for cookie-authenticated browser management endpoints. */
export function browserOriginGuard(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!MUTATING_METHODS.has(req.method)) return next();
  if (
    !BROWSER_MANAGEMENT_PREFIXES.some((prefix) => req.path.startsWith(prefix))
  )
    return next();

  // API clients using bearer/API-key authentication are not browser-cookie flows.
  const hasCookie = Boolean(req.headers.cookie);
  if (!hasCookie) return next();

  // Defense-in-depth: modern browsers send Sec-Fetch-Site on every request.
  const fetchSite = (req.get("sec-fetch-site") || "").trim().toLowerCase();
  if (fetchSite === "cross-site") {
    res.status(403).json({ error: "Cross-site request blocked." });
    return;
  }

  const originHeader = req.get("origin");
  const refererHeader = req.get("referer");
  let suppliedOrigin = "";
  try {
    if (originHeader) suppliedOrigin = new URL(originHeader).origin;
    else if (refererHeader) suppliedOrigin = new URL(refererHeader).origin;
  } catch {
    res.status(403).json({ error: "Invalid request origin." });
    return;
  }

  const expOrigin = expectedOrigin(req);
  const localOrigin = `${req.protocol}://${req.get("host") || "localhost"}`;

  // Browsers send Origin on state-changing fetches; Referer is a fallback for older clients.
  if (
    !suppliedOrigin ||
    (suppliedOrigin !== expOrigin && suppliedOrigin !== localOrigin)
  ) {
    res.status(403).json({ error: "Cross-origin request blocked." });
    return;
  }
  next();
}

/** Append-only-by-convention event sink. Use a MongoDB role that cannot update/delete this collection. */
export function createSecurityAuditMiddleware(getDb: () => Db | null) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (
      !MUTATING_METHODS.has(req.method) ||
      !BROWSER_MANAGEMENT_PREFIXES.some((p) => req.path.startsWith(p))
    ) {
      next();
      return;
    }
    const startedAt = Date.now();
    res.once("finish", () => {
      const db = getDb();
      if (!db) return;
      const actor =
        (req as any).owner?.email ||
        (req as any).clientAuth?.email ||
        "unknown";
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      // Never persist request bodies, cookies, authorization headers, or secret values.
      void db
        .collection("security_audit")
        .insertOne({
          timestamp: new Date(),
          actor: String(actor).toLowerCase().slice(0, 254),
          method: req.method,
          route: req.route?.path
            ? String(req.route.path)
            : req.path.slice(0, 180),
          status: res.statusCode,
          durationMs: Math.max(0, Date.now() - startedAt),
          ipHash: requireHash(ip),
          userAgent: String(req.get("user-agent") || "").slice(0, 240),
        })
        .catch((error) => {
          // Do not leak request data or database details into logs.
          console.error(
            "[security-audit] event persistence failed:",
            error?.name || "database error",
          );
        });
    });
    next();
  };
}

function requireHash(value: string): string {
  // IP addresses are pseudonymized; use a dedicated secret to prevent easy reversal.
  const pepper = process.env.AUDIT_HASH_SECRET;
  if (!pepper || pepper.length < 32) return "unavailable";
  return crypto.createHmac("sha256", pepper).update(value).digest("hex");
}

export function validateProductionSecurityConfig(): void {
  if (process.env.NODE_ENV !== "production") return;
  const errors: string[] = [];
  try {
    const publicUrl = new URL(process.env.PUBLIC_BASE_URL || "");
    if (
      publicUrl.protocol !== "https:" ||
      publicUrl.username ||
      publicUrl.password
    ) {
      errors.push(
        "PUBLIC_BASE_URL must be the canonical HTTPS origin without credentials.",
      );
    }
  } catch {
    errors.push("PUBLIC_BASE_URL must be a valid canonical HTTPS URL.");
  }
  const looksLikePlaceholder = (value: string | undefined) =>
    !value || /your_|replace_|change_me|example|placeholder/i.test(value);
  if (
    looksLikePlaceholder(process.env.MCP_API_KEY) ||
    Buffer.byteLength(process.env.MCP_API_KEY || "") < 32
  ) {
    errors.push(
      "MCP_API_KEY must be at least 32 bytes and must not be a placeholder.",
    );
  }
  if (
    looksLikePlaceholder(process.env.SESSION_SECRET) ||
    Buffer.byteLength(process.env.SESSION_SECRET || "") < 32
  ) {
    errors.push(
      "SESSION_SECRET must contain at least 32 bytes of high-entropy random data and must not be a placeholder.",
    );
  }
  if (
    looksLikePlaceholder(process.env.AUDIT_HASH_SECRET) ||
    Buffer.byteLength(process.env.AUDIT_HASH_SECRET || "") < 32
  ) {
    errors.push(
      "AUDIT_HASH_SECRET must contain at least 32 bytes of independent random data and must not be a placeholder.",
    );
  }
  if (
    looksLikePlaceholder(process.env.KEY_ENCRYPTION_SECRET) ||
    Buffer.byteLength(process.env.KEY_ENCRYPTION_SECRET || "") < 32
  ) {
    errors.push(
      "KEY_ENCRYPTION_SECRET must contain at least 32 bytes of independent random data for encrypted API keys and provider credentials.",
    );
  }
  if (
    process.env.SESSION_SECRET &&
    process.env.SESSION_SECRET === process.env.MCP_API_KEY
  ) {
    errors.push("SESSION_SECRET must be independent from MCP_API_KEY.");
  }
  if (
    process.env.KEY_ENCRYPTION_SECRET &&
    (process.env.KEY_ENCRYPTION_SECRET === process.env.SESSION_SECRET ||
      process.env.KEY_ENCRYPTION_SECRET === process.env.MCP_API_KEY ||
      process.env.KEY_ENCRYPTION_SECRET === process.env.AUDIT_HASH_SECRET)
  ) {
    errors.push(
      "KEY_ENCRYPTION_SECRET must be independent from all other application secrets.",
    );
  }
  if (
    process.env.SESSION_SECRET &&
    process.env.SESSION_SECRET === process.env.AUDIT_HASH_SECRET
  ) {
    errors.push("AUDIT_HASH_SECRET must be independent from SESSION_SECRET.");
  }
  if (!(
    process.env.MONGODB_URI ||
    process.env.MONGO_URL ||
    process.env.DATABASE_URL
  )) {
    errors.push(
      "MongoDB is required in production for durable multi-user state.",
    );
  }
  if (errors.length)
    throw new Error(
      `Unsafe production configuration:\n- ${errors.join("\n- ")}`,
    );
}


// ── Site-Wide Smart CSP & Private Cache Hardening ────────────────────────────

const PRIVATE_CACHE_PREFIXES = [
  "/api/",
  "/settings",
  "/auth/",
  "/account",
  "/oauth/",
  "/stats/api",
];

/**
 * Sets a site-wide Content-Security-Policy and modern isolation headers on HTML/API
 * responses without breaking Krix's inline UI event handlers or Google OAuth/reCAPTCHA.
 * Route-specific stricter CSPs (such as /f/* file downloads and /oauth/authorize)
 * override this header automatically when they call res.setHeader("Content-Security-Policy", ...).
 */
export function createSiteCspMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");

    if (PRIVATE_CACHE_PREFIXES.some((p) => req.path.startsWith(p))) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
      res.setHeader("Pragma", "no-cache");
    }

    if (!res.getHeader("Content-Security-Policy")) {
      const directives = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://www.google.com https://www.gstatic.com https://www.recaptcha.net",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https://www.google.com https://www.gstatic.com https://www.recaptcha.net",
        "frame-src 'self' https://www.google.com https://www.recaptcha.net",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self' https://accounts.google.com",
        "frame-ancestors 'none'",
      ];
      if (req.secure) directives.push("upgrade-insecure-requests");
      res.setHeader("Content-Security-Policy", directives.join("; "));
    }

    next();
  };
}

// ── Automated Scanner & Exploit Probe Shield ─────────────────────────────────

const EXPLOIT_PROBE_PATTERNS: RegExp[] = [
  /^\/\.env(?:\.|$)/i,
  /^\/\.git(?:\/|$)/i,
  /^\/\.hg(?:\/|$)/i,
  /^\/\.svn(?:\/|$)/i,
  /^\/(?:wp-admin|wp-login\.php|wp-content|wp-includes|xmlrpc\.php)(?:\/|$)/i,
  /^\/(?:phpmyadmin|pma|adminer|mysql|myadmin)(?:\/|$)/i,
  /^\/(?:cgi-bin|actuator|jmx-console|solr|vendor\/phpunit)(?:\/|$)/i,
  /(?:%2e%2e%2f|%2e%2e\/|\.\.%2f|%2e%2e%5c|\.\.%5c)/i,
  / |%00/i,
];

interface ProbeStrike {
  count: number;
  blockedUntil: number;
  lastSeen: number;
}

const probeStrikes = new Map<string, ProbeStrike>();
const MAX_PROBE_ENTRIES = 500;
const PROBE_BLOCK_MS = 10 * 60_000;

/**
 * Drops obvious vulnerability-scanner probes (e.g. /.env, /.git, /wp-login.php,
 * encoded path traversals) before they touch auth, DB, or template routes, and
 * auto-throttles repeat scanner IPs for 10 minutes with bounded RAM usage.
 */
export function exploitProbeGuard(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const existing = probeStrikes.get(ip);

  if (existing && existing.blockedUntil > now) {
    res.setHeader("Retry-After", String(Math.ceil((existing.blockedUntil - now) / 1000)));
    res.status(429).type("text/plain").send("Too many invalid requests.");
    return;
  }

  const rawUrl = req.originalUrl || req.url || req.path || "";
  const isProbe = EXPLOIT_PROBE_PATTERNS.some((rx) => rx.test(rawUrl));
  if (!isProbe) {
    next();
    return;
  }

  // Bound map size to prevent memory growth under distributed scans
  if (probeStrikes.size >= MAX_PROBE_ENTRIES && !existing) {
    const oldestKey = probeStrikes.keys().next().value;
    if (oldestKey) probeStrikes.delete(oldestKey);
  }

  const count = (existing?.count || 0) + 1;
  probeStrikes.set(ip, {
    count,
    lastSeen: now,
    blockedUntil: count >= 5 ? now + PROBE_BLOCK_MS : 0,
  });

  res.status(404).type("text/plain").send("Not found.");
}

// ── Prototype-Pollution Request Body Guard ───────────────────────────────────

const DANGEROUS_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function hasPrototypePollution(value: unknown, depth = 0): boolean {
  if (depth > 12 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasPrototypePollution(item, depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) return true;
    if (hasPrototypePollution((value as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Rejects JSON payloads containing __proto__, prototype, or constructor keys
 * on mutating endpoints to block prototype-pollution attacks cleanly.
 */
export function prototypePollutionGuard(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.query && typeof req.query === "object" && hasPrototypePollution(req.query)) {
    res.status(400).json({ error: "Invalid query parameters." });
    return;
  }
  if (
    MUTATING_METHODS.has(req.method) &&
    req.body &&
    typeof req.body === "object" &&
    hasPrototypePollution(req.body)
  ) {
    res.status(400).json({ error: "Invalid request payload." });
    return;
  }
  next();
}
