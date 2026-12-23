/**
 * Untrusted-Content Sanitization & GitHub Lockdown Mode
 *
 * Defends LLM agents against indirect prompt injection hidden in public GitHub
 * issues, PR descriptions, comments, and filenames:
 *  1. Strips invisible Unicode characters (zero-width joiners, bidi overrides,
 *     Unicode Tag characters U+E0000-U+E007F, soft hyphens, C0 control chars).
 *  2. Enforces Lockdown Mode on public repositories by filtering out content
 *     authored by users without push/collaborator access.
 */

import type { Octokit } from "@octokit/rest";

// Invisible / bidi / Unicode tag characters commonly abused for hidden prompt injection
const INVISIBLE_UNICODE_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u034F\u061C\u180E]|\uDB40[\uDC00-\uDC7F]/g;

// Control characters except tab (\t), LF (\n), CR (\r)
const DISALLOWED_CTRL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

const TRUSTED_ASSOCIATIONS = new Set([
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
]);

/** Strip invisible Unicode and control-character injection vectors from untrusted text. */
export function sanitizeUntrustedText(input: string): string {
  if (!input) return input;
  return input
    .replace(INVISIBLE_UNICODE_RE, "")
    .replace(DISALLOWED_CTRL_RE, "");
}

/** Recursively sanitize string fields inside untrusted GitHub API response payloads. */
export function sanitizeUntrustedPayload<T>(value: T, depth = 0): T {
  if (depth > 10 || value === null || value === undefined) return value;
  if (typeof value === "string") {
    return sanitizeUntrustedText(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      sanitizeUntrustedPayload(item, depth + 1),
    ) as unknown as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeUntrustedPayload(v, depth + 1);
    }
    return out as T;
  }
  return value;
}

interface LockdownCacheEntry {
  isPrivate: boolean;
  pushAccessByUser: Map<string, boolean>;
  fetchedAt: number;
}

const lockdownRepoCache = new Map<string, LockdownCacheEntry>();
const LOCKDOWN_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Check whether an item (issue, PR, comment) should be visible in Lockdown Mode.
 * - Private repos are always allowed.
 * - On public repos, only OWNER / MEMBER / COLLABORATOR or users with verified push access pass.
 */
export async function isItemAllowedInLockdown(
  octokit: Octokit,
  owner: string,
  repo: string,
  item: { author_association?: string | null; user?: { login?: string | null } | null },
): Promise<boolean> {
  const assoc = String(item?.author_association || "").toUpperCase();
  if (TRUSTED_ASSOCIATIONS.has(assoc)) return true;

  const key = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
  const now = Date.now();
  let entry = lockdownRepoCache.get(key);
  if (!entry || now - entry.fetchedAt > LOCKDOWN_CACHE_TTL_MS) {
    try {
      const repoRes = await octokit.repos.get({ owner, repo });
      entry = {
        isPrivate: Boolean(repoRes.data.private),
        pushAccessByUser: new Map(),
        fetchedAt: now,
      };
      lockdownRepoCache.set(key, entry);
    } catch {
      return false;
    }
  }

  if (entry.isPrivate) return true;

  const login = item?.user?.login?.trim();
  if (!login) return false;
  const cached = entry.pushAccessByUser.get(login.toLowerCase());
  if (cached !== undefined) return cached;

  try {
    const perm = await octokit.repos.getCollaboratorPermissionLevel({
      owner,
      repo,
      username: login,
    });
    const level = String(perm.data.permission || "").toLowerCase();
    const trusted = level === "admin" || level === "write" || level === "maintain";
    entry.pushAccessByUser.set(login.toLowerCase(), trusted);
    return trusted;
  } catch {
    entry.pushAccessByUser.set(login.toLowerCase(), false);
    return false;
  }
}

/** Filter an array of GitHub items (issues, PRs, comments) under Lockdown Mode. */
export async function filterItemsForLockdown<
  T extends { author_association?: string | null; user?: { login?: string | null } | null },
>(
  octokit: Octokit,
  owner: string,
  repo: string,
  items: T[],
  lockdownEnabled: boolean,
): Promise<{ items: T[]; hiddenCount: number }> {
  if (!lockdownEnabled || !items.length) {
    return { items, hiddenCount: 0 };
  }
  const kept: T[] = [];
  let hiddenCount = 0;
  for (const item of items) {
    if (await isItemAllowedInLockdown(octokit, owner, repo, item)) {
      kept.push(item);
    } else {
      hiddenCount++;
    }
  }
  return { items: kept, hiddenCount };
}
