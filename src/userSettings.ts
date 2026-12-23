import crypto from "node:crypto";
import { isDefaultGithubTool, isDefaultOnTool, resolveToolState } from "./toolDefaults.js";
import fs from "node:fs";
import path from "node:path";
import { type Db } from "mongodb";
import { getMongoDb, ensureMongoAuth } from "./googleAuth.js";
import {
  registerSecret,
  TOOL_CATEGORY,
  getToolCredentialRequirement,
} from "./security.js";
import { sendAccountFinallyDeletedEmail } from "./emailService.js";
import { dataPath } from "./dataDir.js";
import { encryptSecretAes256Gcm, decryptSecretEnvelope } from "./cryptoVault.js";

export type UserRole = "owner" | "user";

export interface UserAccount {
  email: string;
  role: UserRole;
  createdAt: number;
  updatedAt: number;
  lastLoginAt?: number;
  lastLoginIp?: string;
  knownIps?: string[];
  lastInactiveEmailAt?: number;
  scheduledDeletionAt?: number;
  deletionDeadline?: number;
  displayName?: string;
  linkedGithubUsername?: string;
  linkedGithubAlias?: string;
  linkedGithubScopes?: string[];
  linkedGithubAt?: number;
}

export interface UserQuotaConfig {
  role: UserRole;
  storageMb: number;
  maxFileMb: number;
  maxTotalMb: number;
  downloadMaxMb: number;
  maxOutputBytes: number;
  ulimitProc: number;
  ulimitFile: number;
  rateLimitPerMin: number;
  dailyRequestLimit: number;
}

export type ToolRiskLevel = "safe" | "low" | "moderate" | "high" | "critical";

export interface SandboxEnvVar {
  name: string;
  value: string;
  secret?: boolean;
  note?: string;
  updatedAt: number;
}

export interface KeySettings {
  keyId: string;
  email: string;
  role: UserRole;
  customGitHubToken?: string;
  customRenderToken?: string;
  githubAlias?: string;
  githubHost?: string;
  lockdownMode?: boolean;
  readOnlyMode?: boolean;
  sanitizeUntrusted?: boolean;
  sandboxTokenIsolation?: boolean;
  patScopeFiltering?: boolean;
  /** Safe basic workspace defaults configurable from /settings/workspace */
  ghCliProxyShim?: boolean;
  defaultExecTimeoutSec?: number;
  defaultPersistentShell?: boolean;
  gitAuthorName?: string;
  gitAuthorEmail?: string;
  defaultGitBranch?: string;
  presignedUrlTtlMin?: number;
  presignedUrlMaxFiles?: number;
  autoExcludeUploadFromGit?: boolean;
  /** Friendly, non-destructive AI/MCP, Git/GitHub, and UI preferences */
  preferences?: UserPreferences;
  /** Encrypted-at-rest environment variables injected into sandbox commands */
  envVars?: SandboxEnvVar[];
  sandboxId: string;
  enabledTools?: string[];
  disabledTools?: string[];
  enabledCategories?: string[];
  toolRiskLevels?: Record<string, ToolRiskLevel>;
  riskAcknowledgedTools?: string[];
  disabled?: boolean;
  /**
   * Workspace key only. When true, tools switched on globally (or unlocked by adding a GitHub /
   * Render credential) are NOT applied to keys that follow the workspace. Switching tools off
   * globally still applies everywhere.
   */
  lockGlobalEnables?: boolean;
  /** Per key: true = inherit global tool changes, false = ignore them, unset = follow the workspace. */
  acceptGlobalEnables?: boolean;
  /**
   * Tools that were already on through global inheritance or defaults when this key stopped
   * inheriting global changes. They stay on even if turned off globally; new global enables are ignored.
   */
  globalEnableBaseline?: string[];
  createdAt: number;
  updatedAt: number;
}

// In-memory registry for zero-latency MCP request execution
const keySettingsMap = new Map<string, KeySettings>();
const userAccountsMap = new Map<string, UserAccount>();

const SETTINGS_FILE = dataPath(".krix_user_settings.json");

export const OWNER_STORAGE_MB = Number(process.env.SANDBOX_MAX_TOTAL_MB) || 300;
export const USER_STORAGE_MB = 50; // 50MB distributed storage limit for non-owners

function settingsCipherKey(): Buffer {
  const secret = process.env.KEY_ENCRYPTION_SECRET || "";
  if (Buffer.byteLength(secret) < 32) {
    throw new Error(
      "KEY_ENCRYPTION_SECRET must contain at least 32 bytes to store credentials securely.",
    );
  }
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

function encryptStoredSecret(secret?: string): string | undefined {
  if (!secret) return undefined;
  return encryptSecretAes256Gcm(secret, "credentials");
}

function decryptStoredSecret(envelope?: string): string | undefined {
  if (!envelope) return undefined;
  return decryptSecretEnvelope(envelope, "credentials");
}

function encryptEnvVars(vars?: SandboxEnvVar[]): string | undefined {
  if (!Array.isArray(vars) || vars.length === 0) return undefined;
  return encryptStoredSecret(JSON.stringify(vars));
}

function decryptEnvVars(envelope?: string): SandboxEnvVar[] | undefined {
  if (!envelope) return undefined;
  try {
    const raw = decryptStoredSecret(envelope);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    return parsed
      .filter((x: any) => x && typeof x.name === "string" && typeof x.value === "string")
      .map((x: any) => ({
        name: String(x.name),
        value: String(x.value),
        secret: x.secret !== false,
        note: typeof x.note === "string" ? x.note : "",
        updatedAt: Number(x.updatedAt) || Date.now(),
      }));
  } catch {
    return undefined;
  }
}


/**
 * Distribute quotas: Owner receives standard/full limits;
 * all other users receive 50MB storage and 1/10th of compute/RAM/process limits.
 */
export function getUserQuota(role: UserRole): UserQuotaConfig {
  if (role === "owner") {
    return {
      role: "owner",
      storageMb: OWNER_STORAGE_MB,
      maxFileMb: 25,
      maxTotalMb: 100,
      downloadMaxMb: 50,
      maxOutputBytes: 4 * 1024 * 1024, // 4MB
      ulimitProc: 2048,
      ulimitFile: 1048576,
      rateLimitPerMin: 600,
      dailyRequestLimit: 100000,
    };
  }

  return {
    role: "user",
    storageMb: USER_STORAGE_MB,
    maxFileMb: 2.5, // 1/10th of 25MB
    maxTotalMb: 10, // 1/10th of 100MB
    downloadMaxMb: 5, // 1/10th of 50MB
    maxOutputBytes: 400 * 1024, // 1/10th of 4MB (400KB)
    ulimitProc: 204, // 1/10th of 2048
    ulimitFile: 104857, // 1/10th of 1048576
    rateLimitPerMin: 60, // 1/10th of 600
    dailyRequestLimit: 500,
  };
}

export function getOwnerEmail(): string {
  return (process.env.OWNER_EMAIL || process.env.GOOGLE_ALLOWED_EMAIL || "")
    .trim()
    .toLowerCase();
}

export function isOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  const owner = getOwnerEmail();
  return owner !== "" && email.trim().toLowerCase() === owner;
}

export function getUserRole(email?: string | null): UserRole {
  return isOwnerEmail(email) ? "owner" : "user";
}

/**
 * Mask secret tokens for safe presentation in the UI.
 * e.g., "ghp_1234567890abcdef" -> "ghp_••••••••cdef"
 */
export function maskSecret(secret?: string | null): string {
  if (!secret) return "";
  const s = secret.trim();
  if (s.length <= 8) return "••••••••";
  const prefix = s.slice(0, 4);
  const suffix = s.slice(-4);
  return `${prefix}••••••••${suffix}`;
}

/**
 * Generate a unique, isolated sandbox ID per user or key.
 * The owner receives their default master sandbox ("owner").
 */
export function generateSandboxId(keyId: string, isOwner: boolean): string {
  // The primary owner key keeps its stable legacy ID. Every other key,
  // including keys owned by the server owner, receives a separate sandbox.
  if (keyId === "primary-key") return "owner";
  const cleanKey = keyId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${isOwner ? "owner" : "sbx"}_${cleanKey}`;
}

export function getOrCreateUser(
  email: string,
  ip?: string,
): UserAccount & { isNewUser: boolean; isNewIp: boolean; daysAway: number } {
  const normEmail = email.trim().toLowerCase();
  let user = userAccountsMap.get(normEmail);
  const role = getUserRole(normEmail);
  const now = Date.now();
  let isNewUser = false;
  let isNewIp = false;
  let daysAway = 0;

  const cleanIp = ip
    ? String(ip)
        .replace(/^::ffff:/, "")
        .trim()
    : undefined;

  if (!user) {
    isNewUser = true;
    user = {
      email: normEmail,
      role,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
      lastLoginIp: cleanIp,
      knownIps: cleanIp ? [cleanIp] : [],
    };
    userAccountsMap.set(normEmail, user);
    saveSettingsToDisk();
    syncUserToMongo(user).catch(() => {});
  } else {
    // If account was scheduled for deletion and user signs back in before deadline, restore it
    if (user.deletionDeadline) {
      if (now < user.deletionDeadline) {
        delete user.scheduledDeletionAt;
        delete user.deletionDeadline;
        console.log(
          `[settings] Account ${normEmail} signed in during grace period — deletion cancelled and account restored.`,
        );
      } else {
        // Expired past deadline: reinitialize fresh account
        isNewUser = true;
        delete user.scheduledDeletionAt;
        delete user.deletionDeadline;
        user.createdAt = now;
      }
    }

    if (!isNewUser && user.lastLoginAt && now > user.lastLoginAt) {
      daysAway = Math.floor((now - user.lastLoginAt) / (24 * 60 * 60 * 1000));
    }
    user.role = role;
    user.lastLoginAt = now;
    user.updatedAt = now;

    if (cleanIp) {
      const known = Array.isArray(user.knownIps)
        ? [...user.knownIps]
        : user.lastLoginIp
          ? [user.lastLoginIp]
          : [];
      if (known.length > 0 && !known.includes(cleanIp)) {
        isNewIp = true;
      }
      if (!known.includes(cleanIp)) {
        known.push(cleanIp);
      }
      user.knownIps = known;
      user.lastLoginIp = cleanIp;
    }

    saveSettingsToDisk();
    syncUserToMongo(user).catch(() => {});
  }

  return Object.assign(user, { isNewUser, isNewIp, daysAway });
}

export function getInactiveUsersForReminder(
  minInactiveDays: number = 14,
  cooldownDays: number = 30,
): Array<{ email: string; daysInactive: number }> {
  const now = Date.now();
  const minMs = minInactiveDays * 24 * 60 * 60 * 1000;
  const cooldownMs = cooldownDays * 24 * 60 * 60 * 1000;
  const due: Array<{ email: string; daysInactive: number }> = [];
  for (const user of userAccountsMap.values()) {
    if (!user.email || !user.email.includes("@")) continue;
    if (user.deletionDeadline) continue;
    const lastActive = user.lastLoginAt || user.createdAt || 0;
    if (!lastActive || now - lastActive < minMs) continue;
    if (user.lastInactiveEmailAt && now - user.lastInactiveEmailAt < cooldownMs) {
      continue;
    }
    due.push({
      email: user.email,
      daysInactive: Math.floor((now - lastActive) / (24 * 60 * 60 * 1000)),
    });
  }
  return due;
}

export function markInactiveEmailSent(email: string): void {
  const user = userAccountsMap.get(email.trim().toLowerCase());
  if (!user) return;
  user.lastInactiveEmailAt = Date.now();
  saveSettingsToDisk();
  syncUserToMongo(user).catch(() => {});
}

export function getKeySettings(keyId: string): KeySettings {
  let settings = keySettingsMap.get(keyId);
  if (!settings) {
    const isOwnerKey = keyId === "primary-key";
    const isUserWorkspace = keyId.startsWith("workspace:");
    const ownerEmail = getOwnerEmail() || "owner@localhost";
    const sandboxId = generateSandboxId(keyId, isOwnerKey);
    const primary =
      !isOwnerKey && !isUserWorkspace
        ? keySettingsMap.get("primary-key")
        : undefined;

    settings = {
      keyId,
      email: isOwnerKey
        ? ownerEmail
        : isUserWorkspace
          ? keyId.slice("workspace:".length)
          : "anonymous",
      role: isOwnerKey ? "owner" : "user",
      sandboxId,
      enabledTools: [],
      disabledTools: [],
      // Inherit global tool access categories from primary key if present, otherwise default set
      enabledCategories: primary
        ? [...(primary.enabledCategories || ["core", "sandbox", "files"])]
        : ["core", "sandbox", "files"],
      createdAt: Date.now(),
      // 0 = never modified. loadSettingsFromMongo() keeps whichever copy is newer, so a default
      // created at boot (before Mongo finished loading) must not outrank the stored settings,
      // otherwise saved credentials vanish from the UI after every restart.
      updatedAt: 0,
    };
    keySettingsMap.set(keyId, settings);
  }
  return settings;
}

/**
 * True when the owner switched this API key / OAuth connection off.
 * Read-only lookup: unlike getKeySettings it never creates an entry for an unknown key.
 * The primary (master) key can never be disabled, so an owner cannot lock themselves out.
 */
export function isKeyDisabled(keyId: string): boolean {
  if (keyId === "primary-key") return false;
  return keySettingsMap.get(keyId)?.disabled === true;
}

export function updateKeyCredentials(
  keyId: string,
  email: string,
  customGitHubToken?: string,
  customRenderToken?: string,
): KeySettings {
  const settings = getKeySettings(keyId);
  const isOwner = isOwnerEmail(email);

  settings.email = email;
  settings.role = isOwner ? "owner" : "user";
  settings.updatedAt = Date.now();

  if (customGitHubToken !== undefined) {
    const token = customGitHubToken.trim();
    if (
      token &&
      Buffer.byteLength(process.env.KEY_ENCRYPTION_SECRET || "") < 32
    )
      throw new Error(
        "Configure KEY_ENCRYPTION_SECRET (32+ bytes) before saving credentials.",
      );
    if (token) {
      settings.customGitHubToken = token;
      registerSecret(token);
    } else {
      delete settings.customGitHubToken;
    }
  }

  if (customRenderToken !== undefined) {
    const token = customRenderToken.trim();
    if (
      token &&
      Buffer.byteLength(process.env.KEY_ENCRYPTION_SECRET || "") < 32
    )
      throw new Error(
        "Configure KEY_ENCRYPTION_SECRET (32+ bytes) before saving credentials.",
      );
    if (token) {
      settings.customRenderToken = token;
      registerSecret(token);
    } else {
      delete settings.customRenderToken;
    }
  }

  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return settings;
}

export function removeKeyCredential(
  keyId: string,
  provider: "github" | "render",
): KeySettings {
  const settings = getKeySettings(keyId);
  if (provider === "github") delete settings.customGitHubToken;
  else delete settings.customRenderToken;
  settings.updatedAt = Date.now();
  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return settings;
}

export function removeKeySettings(keyId: string): boolean {
  const deleted = keySettingsMap.delete(keyId);
  if (deleted) {
    saveSettingsToDisk();
  }
  return deleted;
}

/**
 * Explicitly enabling a tool acknowledges its risk; disabling clears the acknowledgement.
 * Acknowledgements set elsewhere (the tool-risk endpoint) are otherwise preserved.
 */
export function reconcileRiskAcknowledgements(
  current: string[] | undefined,
  newlyEnabled: string[],
  disabled: string[],
): string[] {
  const acknowledged = new Set(current || []);
  for (const name of newlyEnabled) acknowledged.add(name);
  for (const name of disabled) acknowledged.delete(name);
  return Array.from(acknowledged);
}

export function updateKeyTools(
  keyId: string,
  enabledTools: string[],
  disabledTools: string[],
): KeySettings {
  const settings = getKeySettings(keyId);
  const previouslyEnabled = new Set(settings.enabledTools || []);
  settings.enabledTools = Array.from(new Set(enabledTools));
  settings.disabledTools = Array.from(new Set(disabledTools));
  // Turning a tool on is the user's explicit consent, so high/critical-risk tools
  // newly enabled here must not stay silently hidden by the risk gate.
  settings.riskAcknowledgedTools = reconcileRiskAcknowledgements(
    settings.riskAcknowledgedTools,
    settings.enabledTools.filter((t) => !previouslyEnabled.has(t)),
    settings.disabledTools,
  );
  settings.updatedAt = Date.now();

  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return settings;
}

export function toggleKeyTool(
  keyId: string,
  toolName: string,
  enable: boolean,
): KeySettings {
  const settings = getKeySettings(keyId);
  const enabledSet = new Set(settings.enabledTools || []);
  const disabledSet = new Set(settings.disabledTools || []);

  if (enable) {
    enabledSet.add(toolName);
    disabledSet.delete(toolName);
  } else {
    disabledSet.add(toolName);
    enabledSet.delete(toolName);
  }

  settings.enabledTools = Array.from(enabledSet);
  settings.disabledTools = Array.from(disabledSet);
  settings.riskAcknowledgedTools = reconcileRiskAcknowledgements(
    settings.riskAcknowledgedTools,
    enable ? [toolName] : [],
    enable ? [] : [toolName],
  );
  settings.updatedAt = Date.now();

  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return settings;
}

export function getDefaultToolRiskLevel(
  toolName: string,
  category = "",
): ToolRiskLevel {
  const name = toolName.toLowerCase();
  if (
    /(delete|destroy|terminate|revoke|execute|shell|command|run_code|run_command|stop_service|restart_service)/.test(
      name,
    )
  )
    return "critical";
  if (
    /(deploy|create|update|edit|write|upload|rename|remove|publish|scale|start|restart|configure|permission|token|secret)/.test(
      name,
    )
  )
    return "high";
  if (
    /(read|list|search|fetch|get_|inspect|status|info|describe|view|query)/.test(
      name,
    )
  )
    return "low";
  if (/codegraph|search/.test(category.toLowerCase())) return "low";
  return "moderate";
}

export function getToolRiskLevel(
  keyId: string,
  toolName: string,
  category = "",
): ToolRiskLevel {
  const settings = getKeySettings(keyId);
  return (
    settings.toolRiskLevels?.[toolName] ||
    getDefaultToolRiskLevel(toolName, category)
  );
}

export function updateKeyToolRiskLevel(
  keyId: string,
  toolName: string,
  riskLevel: ToolRiskLevel,
  acknowledgeHighRisk = false,
): KeySettings {
  const allowed: ToolRiskLevel[] = [
    "safe",
    "low",
    "moderate",
    "high",
    "critical",
  ];
  if (!allowed.includes(riskLevel)) throw new Error("Invalid tool risk level.");
  const settings = getKeySettings(keyId);
  settings.toolRiskLevels = {
    ...(settings.toolRiskLevels || {}),
    [toolName]: riskLevel,
  };
  const acknowledged = new Set(settings.riskAcknowledgedTools || []);
  if ((riskLevel === "high" || riskLevel === "critical") && acknowledgeHighRisk)
    acknowledged.add(toolName);
  else acknowledged.delete(toolName);
  settings.riskAcknowledgedTools = Array.from(acknowledged);
  settings.updatedAt = Date.now();
  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return settings;
}

/**
 * Does this key pick up tools that get switched on globally? The key's own choice wins; with no
 * choice it follows the workspace lock. The workspace key itself is never "behind" anything.
 */
export function resolveAcceptGlobalEnables(
  settings: Pick<KeySettings, "acceptGlobalEnables">,
  workspace?: Pick<KeySettings, "lockGlobalEnables">,
): boolean {
  if (typeof settings.acceptGlobalEnables === "boolean")
    return settings.acceptGlobalEnables;
  return workspace ? workspace.lockGlobalEnables !== true : true;
}

export type GlobalEnableMode = "follow" | "accept" | "block";

/**
 * Sets how one key treats global enables. When the key goes from accepting to not accepting,
 * `baselineProvider` is asked (before anything changes) which tools are on through inheritance
 * right now, so the key keeps them and only ignores what is switched on later.
 */
export function setKeyGlobalEnableMode(
  keyId: string,
  mode: GlobalEnableMode,
  workspaceKeyId: string | undefined,
  baselineProvider: () => string[],
): KeySettings {
  const settings = getKeySettings(keyId);
  const workspace =
    workspaceKeyId && workspaceKeyId !== keyId
      ? keySettingsMap.get(workspaceKeyId)
      : undefined;
  const before = resolveAcceptGlobalEnables(settings, workspace);
  const next: Pick<KeySettings, "acceptGlobalEnables"> = {
    acceptGlobalEnables:
      mode === "follow" ? undefined : mode === "accept",
  };
  const after = resolveAcceptGlobalEnables(next, workspace);
  const baseline = before && !after ? baselineProvider() : undefined;

  if (mode === "follow") delete settings.acceptGlobalEnables;
  else settings.acceptGlobalEnables = mode === "accept";
  if (after) delete settings.globalEnableBaseline;
  else if (baseline) settings.globalEnableBaseline = baseline;
  settings.updatedAt = Date.now();
  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return settings;
}

/**
 * Turns the workspace-wide lock on or off. Keys that follow the workspace (no choice of their
 * own) change behaviour with it, so each one gets its baseline recorded (lock on) or cleared
 * (lock off). Returns the ids of the keys whose behaviour changed.
 */
export function setWorkspaceGlobalLock(
  workspaceKeyId: string,
  locked: boolean,
  followerKeyIds: string[],
  baselineProvider: (keyId: string) => string[],
): { workspace: KeySettings; changedKeyIds: string[] } {
  const workspace = getKeySettings(workspaceKeyId);
  const wasLocked = workspace.lockGlobalEnables === true;
  const changedKeyIds: string[] = [];
  if (wasLocked !== locked) {
    const baselines = new Map<string, string[]>();
    if (locked) {
      for (const id of followerKeyIds) {
        if (id === workspaceKeyId) continue;
        if (typeof getKeySettings(id).acceptGlobalEnables === "boolean") continue;
        baselines.set(id, baselineProvider(id));
      }
    }
    if (locked) workspace.lockGlobalEnables = true;
    else delete workspace.lockGlobalEnables;
    workspace.updatedAt = Date.now();
    for (const id of followerKeyIds) {
      if (id === workspaceKeyId) continue;
      const k = getKeySettings(id);
      if (typeof k.acceptGlobalEnables === "boolean") continue;
      if (locked) k.globalEnableBaseline = baselines.get(id) || [];
      else delete k.globalEnableBaseline;
      k.updatedAt = Date.now();
      changedKeyIds.push(id);
      syncKeySettingsToMongo(k).catch(() => {});
    }
    saveSettingsToDisk();
    syncKeySettingsToMongo(workspace).catch(() => {});
  }
  return { workspace, changedKeyIds };
}

/**
 * Policy for one tool on one key: hard blocks, then the key's own override, then the
 * workspace (primary-key) override, then the default (see resolveToolState).
 *
 * `credentials` / `categoryAllowed` let callers that know the key's real situation get the
 * final answer; when omitted, credentials are assumed present and the category allowed, so the
 * caller is expected to apply those two checks itself. `_sessionEnabledCategories` is kept
 * only for older callers: environment flags no longer decide what is on.
 */
export function isToolEnabledForKey(
  keyId: string,
  toolName: string,
  category: string,
  _sessionEnabledCategories?: Set<string>,
  credentials?: { github?: boolean; render?: boolean },
  categoryAllowed = true,
  workspaceKeyId?: string,
): boolean {
  const settings = getKeySettings(keyId);
  const effectiveEmail = String(settings.email || "").trim().toLowerCase();
  const isOwnerAccount =
    keyId === "primary-key" ||
    (Boolean(effectiveEmail) &&
      effectiveEmail !== "anonymous" &&
      isOwnerEmail(effectiveEmail));
  const fallbackGlobalId =
    workspaceKeyId !== undefined
      ? workspaceKeyId || undefined
      : isOwnerAccount
        ? "primary-key"
        : undefined;
  const primary =
    fallbackGlobalId && keyId !== fallbackGlobalId
      ? keySettingsMap.get(fallbackGlobalId)
      : undefined;

  const state = resolveToolState({
    toolName,
    category,
    requires: getToolCredentialRequirement(toolName, category),
    credentials: credentials ?? { github: true, render: true },
    categoryAllowed,
    keyEnabled: settings.enabledTools,
    keyDisabled: settings.disabledTools,
    globalEnabled: primary?.enabledTools,
    globalDisabled: primary?.disabledTools,
    acceptGlobalEnables: resolveAcceptGlobalEnables(settings, primary),
    globalBaseline: settings.globalEnableBaseline,
  });
  if (!state.enabled) return false;

  // The risk gate only applies when the user has explicitly marked this tool high/critical
  // (via the tool-risk endpoint) without acknowledging it. Name-based default risk labels
  // (delete/create/update/edit/write/execute/upload...) are advisory only: they must never
  // hide a tool that Settings shows as ON, whether it is on by category, by default
  // (GitHub default set) or by an explicit toggle. This keeps every tool consistent with the UI.
  const explicitRisk =
    settings.toolRiskLevels?.[toolName] || primary?.toolRiskLevels?.[toolName];
  if (
    (explicitRisk === "high" || explicitRisk === "critical") &&
    !settings.riskAcknowledgedTools?.includes(toolName) &&
    !primary?.riskAcknowledgedTools?.includes(toolName)
  ) {
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Persistence: Disk & MongoDB
// ---------------------------------------------------------------------------------------------

/**
 * Older versions of the key page saved EVERY tool as an explicit on/off override (and new keys
 * copied the workspace lists). Overrides always beat workspace settings, so such a key could
 * never follow a workspace change again. A list that covers nearly the whole catalog is that
 * kind of snapshot, not a deliberate choice: keep only the entries that differ from the default,
 * which leaves the key's current behaviour identical but lets it inherit from now on.
 */
function normalizeLegacyToolOverrides(settings: KeySettings): boolean {
  const universe = Object.keys(TOOL_CATEGORY);
  const enabled = settings.enabledTools || [];
  const disabled = settings.disabledTools || [];
  if (universe.length === 0) return false;
  if (enabled.length + disabled.length < Math.floor(universe.length * 0.9))
    return false;
  const keepEnabled: string[] = [];
  const keepDisabled: string[] = [];
  for (const name of enabled) {
    const category = TOOL_CATEGORY[name];
    if (!category || !isDefaultOnTool(name, category)) keepEnabled.push(name);
  }
  for (const name of disabled) {
    const category = TOOL_CATEGORY[name];
    if (!category || isDefaultOnTool(name, category)) keepDisabled.push(name);
  }
  settings.enabledTools = keepEnabled;
  settings.disabledTools = keepDisabled;
  settings.updatedAt = Date.now();
  return true;
}

/** Clears every tool override on a key so it follows the workspace settings again. */
export function resetKeyToolOverrides(keyId: string): KeySettings {
  const settings = getKeySettings(keyId);
  settings.enabledTools = [];
  settings.disabledTools = [];
  settings.riskAcknowledgedTools = [];
  settings.toolRiskLevels = {};
  settings.updatedAt = Date.now();
  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return settings;
}

export function saveSettingsToDisk(): void {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    const keySettings = Array.from(keySettingsMap.entries()).map(
      ([keyId, settings]) => {
        const persisted: Record<string, any> = { ...settings };
        delete persisted.customGitHubToken;
        delete persisted.customRenderToken;
        delete persisted.envVars;
        const githubEncrypted = encryptStoredSecret(settings.customGitHubToken);
        const renderEncrypted = encryptStoredSecret(settings.customRenderToken);
        const envVarsEncrypted = encryptEnvVars(settings.envVars);
        if (envVarsEncrypted) persisted.envVarsEncrypted = envVarsEncrypted;
        else delete persisted.envVarsEncrypted;
        if (githubEncrypted)
          persisted.customGitHubTokenEncrypted = githubEncrypted;
        else delete persisted.customGitHubTokenEncrypted;
        if (renderEncrypted)
          persisted.customRenderTokenEncrypted = renderEncrypted;
        else delete persisted.customRenderTokenEncrypted;
        return [keyId, persisted];
      },
    );
    const payload = {
      users: Array.from(userAccountsMap.entries()),
      keySettings,
    };
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(payload, null, 2), {
      encoding: "utf-8",
      mode: 0o600,
    });
  } catch (err: any) {
    console.error("[settings] saveSettingsToDisk error:", err?.message);
  }
}

function loadSettingsFromDisk(): void {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf-8"));
      if (Array.isArray(data.users)) {
        for (const [email, user] of data.users) {
          userAccountsMap.set(email, user);
        }
      }
      if (Array.isArray(data.keySettings)) {
        for (const [keyId, rawSettings] of data.keySettings) {
          const settings = { ...rawSettings };
          settings.customGitHubToken =
            settings.customGitHubToken ||
            decryptStoredSecret(settings.customGitHubTokenEncrypted);
          settings.customRenderToken =
            settings.customRenderToken ||
            decryptStoredSecret(settings.customRenderTokenEncrypted);
          settings.envVars =
            Array.isArray(settings.envVars)
              ? settings.envVars
              : decryptEnvVars(settings.envVarsEncrypted);
          delete settings.customGitHubTokenEncrypted;
          delete settings.customRenderTokenEncrypted;
          delete settings.envVarsEncrypted;
          normalizeLegacyToolOverrides(settings);
          keySettingsMap.set(keyId, settings);
          if (settings.customGitHubToken)
            registerSecret(settings.customGitHubToken);
          if (settings.customRenderToken)
            registerSecret(settings.customRenderToken);
        }
      }
    }
  } catch (err: any) {
    console.error("[settings] loadSettingsFromDisk error:", err?.message);
  }
}
loadSettingsFromDisk();
if (Buffer.byteLength(process.env.KEY_ENCRYPTION_SECRET || "") >= 32)
  saveSettingsToDisk();

export async function syncUserToMongo(user: UserAccount): Promise<void> {
  await ensureMongoAuth();
  const db = getMongoDb();
  if (!db) return;
  try {
    const col = db.collection("users");
    const updateDoc: Record<string, any> = {
      $set: { ...user, updatedAt: user.updatedAt || Date.now() },
    };
    const unsetFields: Record<string, string> = {};
    if (user.scheduledDeletionAt === undefined) {
      unsetFields.scheduledDeletionAt = "";
    }
    if (user.deletionDeadline === undefined) {
      unsetFields.deletionDeadline = "";
    }
    if (Object.keys(unsetFields).length > 0) {
      updateDoc.$unset = unsetFields;
    }
    await col.updateOne({ email: user.email }, updateDoc, { upsert: true });
  } catch (err: any) {
    console.error("[settings] syncUserToMongo error:", err?.message);
  }
}

export function deleteUserAccount(
  email: string,
  sendFinalEmail = false,
): boolean {
  const normEmail = email.trim().toLowerCase();
  const deleted = userAccountsMap.delete(normEmail);
  if (deleted) {
    saveSettingsToDisk();
    deleteUserFromMongo(normEmail).catch(() => {});
    if (sendFinalEmail) {
      sendAccountFinallyDeletedEmail({
        email: normEmail,
        name: normEmail.split("@")[0],
        purgedAt: Date.now(),
      }).catch((err) => {
        console.error(
          `[settings] Failed to send final deletion email to ${normEmail}:`,
          err?.message,
        );
      });
    }
  }
  return deleted;
}

export async function deleteUserFromMongo(email: string): Promise<void> {
  await ensureMongoAuth();
  const db = getMongoDb();
  if (!db) return;
  try {
    const col = db.collection("users");
    await col.deleteOne({ email });
  } catch (err: any) {
    console.error("[settings] deleteUserFromMongo error:", err?.message);
  }
}

/**
 * Schedules an account for asynchronous deletion with a 30-day grace period.
 * Does not delete immediately, allowing the user to sign back in and restore their account.
 */
export function scheduleAccountDeletion(
  email: string,
  graceDays = 30,
): { success: boolean; scheduledDeletionAt: number; deletionDeadline: number } {
  const normEmail = email.trim().toLowerCase();
  const user = userAccountsMap.get(normEmail);
  const now = Date.now();
  const deletionDeadline = now + graceDays * 24 * 60 * 60 * 1000;

  if (user) {
    user.scheduledDeletionAt = now;
    user.deletionDeadline = deletionDeadline;
    user.updatedAt = now;
    saveSettingsToDisk();
    syncUserToMongo(user).catch(() => {});
  }

  return { success: true, scheduledDeletionAt: now, deletionDeadline };
}

/**
 * Cancels a scheduled account deletion if within the 30-day grace period.
 */
export function cancelAccountDeletion(email: string): boolean {
  const normEmail = email.trim().toLowerCase();
  const user = userAccountsMap.get(normEmail);
  if (user && user.deletionDeadline) {
    delete user.scheduledDeletionAt;
    delete user.deletionDeadline;
    user.updatedAt = Date.now();
    saveSettingsToDisk();
    syncUserToMongo(user).catch(() => {});
    return true;
  }
  return false;
}

/**
 * Checks whether an account is currently in a scheduled deletion state.
 */
export function isAccountScheduledForDeletion(email: string): boolean {
  const normEmail = email.trim().toLowerCase();
  const user = userAccountsMap.get(normEmail);
  return Boolean(user?.deletionDeadline && user.deletionDeadline > Date.now());
}

/**
 * Asynchronously purges accounts whose 30-day deletion deadline has passed.
 */
export async function purgeExpiredAccounts(): Promise<string[]> {
  const now = Date.now();
  const expiredEmails: string[] = [];

  for (const [email, user] of userAccountsMap.entries()) {
    if (user.deletionDeadline && user.deletionDeadline <= now) {
      expiredEmails.push(email);
    }
  }

  for (const email of expiredEmails) {
    try {
      console.log(
        `[settings] Asynchronously purging expired account past 30-day grace period: ${email}`,
      );
      deleteUserAccount(email, true);
    } catch (err: any) {
      console.error(
        `[settings] Failed to purge expired account ${email}:`,
        err?.message,
      );
    }
  }

  return expiredEmails;
}

let accountPurgeSchedulerTimer: NodeJS.Timeout | null = null;

/**
 * Starts the asynchronous background scheduler to check for and purge expired accounts.
 */
export function startAccountPurgeScheduler(
  intervalMs = 60 * 60 * 1000,
): NodeJS.Timeout {
  if (accountPurgeSchedulerTimer) return accountPurgeSchedulerTimer;
  // Run once asynchronously, then periodically
  purgeExpiredAccounts().catch(() => {});
  accountPurgeSchedulerTimer = setInterval(() => {
    purgeExpiredAccounts().catch((err) => {
      console.error(
        "[settings] purgeExpiredAccounts background error:",
        err?.message,
      );
    });
  }, intervalMs);
  if (accountPurgeSchedulerTimer.unref) accountPurgeSchedulerTimer.unref();
  return accountPurgeSchedulerTimer;
}

export function stopAccountPurgeScheduler(): void {
  if (accountPurgeSchedulerTimer) {
    clearInterval(accountPurgeSchedulerTimer);
    accountPurgeSchedulerTimer = null;
  }
}

// Start background purge scheduler
startAccountPurgeScheduler();

export async function syncKeySettingsToMongo(
  settings: KeySettings,
): Promise<void> {
  await ensureMongoAuth();
  const db = getMongoDb();
  if (!db) return;
  try {
    const persisted: Record<string, any> = {
      ...settings,
      updatedAt: Date.now(),
    };
    delete persisted.customGitHubToken;
    delete persisted.customRenderToken;
    delete persisted.envVars;
    if (settings.lockGlobalEnables !== true) delete persisted.lockGlobalEnables;
    if (typeof settings.acceptGlobalEnables !== "boolean")
      delete persisted.acceptGlobalEnables;
    if (!Array.isArray(settings.globalEnableBaseline))
      delete persisted.globalEnableBaseline;
    if (!settings.githubAlias) delete persisted.githubAlias;
    if (!settings.githubHost) delete persisted.githubHost;
    if (!settings.gitAuthorName) delete persisted.gitAuthorName;
    if (!settings.gitAuthorEmail) delete persisted.gitAuthorEmail;
    if (!settings.defaultGitBranch) delete persisted.defaultGitBranch;
    const githubEncrypted = encryptStoredSecret(settings.customGitHubToken);
    const renderEncrypted = encryptStoredSecret(settings.customRenderToken);
    if (githubEncrypted) persisted.customGitHubTokenEncrypted = githubEncrypted;
    else delete persisted.customGitHubTokenEncrypted;
    if (renderEncrypted) persisted.customRenderTokenEncrypted = renderEncrypted;
    else delete persisted.customRenderTokenEncrypted;
    const envVarsEncrypted = encryptEnvVars(settings.envVars);
    if (envVarsEncrypted) persisted.envVarsEncrypted = envVarsEncrypted;
    else delete persisted.envVarsEncrypted;
    const col = db.collection("key_settings");
    await col.updateOne(
      { keyId: settings.keyId },
      {
        $set: persisted,
        $unset: {
          customGitHubToken: "",
          customRenderToken: "",
          envVars: "",
          ...(githubEncrypted ? {} : { customGitHubTokenEncrypted: "" }),
          ...(renderEncrypted ? {} : { customRenderTokenEncrypted: "" }),
          ...(envVarsEncrypted ? {} : { envVarsEncrypted: "" }),
          // Optional switches are deleted from the object when cleared; $set alone would leave
          // the old value in Mongo and it would come back after a restart.
          ...(settings.lockGlobalEnables === true ? {} : { lockGlobalEnables: "" }),
          ...(typeof settings.acceptGlobalEnables === "boolean"
            ? {}
            : { acceptGlobalEnables: "" }),
          ...(Array.isArray(settings.globalEnableBaseline)
            ? {}
            : { globalEnableBaseline: "" }),
          ...(settings.githubAlias ? {} : { githubAlias: "" }),
          ...(settings.githubHost ? {} : { githubHost: "" }),
          ...(settings.gitAuthorName ? {} : { gitAuthorName: "" }),
          ...(settings.gitAuthorEmail ? {} : { gitAuthorEmail: "" }),
          ...(settings.defaultGitBranch ? {} : { defaultGitBranch: "" }),
        },
      },
      { upsert: true },
    );
  } catch (err: any) {
    console.error("[settings] syncKeySettingsToMongo error:", err?.message);
    throw err;
  }
}

export async function loadSettingsFromMongo(): Promise<void> {
  await ensureMongoAuth();
  const db = getMongoDb();
  if (!db) return;
  try {
    const usersCol = db.collection("users");
    const userDocs = await usersCol.find({}).toArray();
    for (const d of userDocs) {
      if (d.email) {
        const normEmail = String(d.email).trim().toLowerCase();
        const existing = userAccountsMap.get(normEmail);
        const docUpdatedAt = Number(d.updatedAt) || 0;
        if (existing && (existing.updatedAt || 0) > docUpdatedAt) {
          continue;
        }
        userAccountsMap.set(normEmail, {
          email: normEmail,
          role: d.role || getUserRole(normEmail),
          createdAt: d.createdAt || Date.now(),
          updatedAt: docUpdatedAt || Date.now(),
          lastLoginAt: d.lastLoginAt,
          lastLoginIp: d.lastLoginIp,
          lastInactiveEmailAt: d.lastInactiveEmailAt,
          knownIps: Array.isArray(d.knownIps)
            ? d.knownIps
            : d.lastLoginIp
              ? [d.lastLoginIp]
              : [],
          scheduledDeletionAt: d.scheduledDeletionAt,
          deletionDeadline: d.deletionDeadline,
          ...(typeof d.displayName === "string" && d.displayName.trim() ? { displayName: d.displayName.trim() } : {}),
          ...(typeof d.linkedGithubUsername === "string" ? { linkedGithubUsername: d.linkedGithubUsername } : {}),
          ...(typeof d.linkedGithubAlias === "string" ? { linkedGithubAlias: d.linkedGithubAlias } : {}),
          ...(Array.isArray(d.linkedGithubScopes) ? { linkedGithubScopes: d.linkedGithubScopes.map(String) } : {}),
          ...(typeof d.linkedGithubAt === "number" ? { linkedGithubAt: d.linkedGithubAt } : {}),
        });
      }
    }

    const settingsCol = db.collection("key_settings");
    const settingsDocs = await settingsCol.find({}).toArray();
    for (const d of settingsDocs) {
      if (d.keyId) {
        const s: KeySettings = {
          keyId: d.keyId,
          email: d.email || "anonymous",
          role: d.role || "user",
          customGitHubToken:
            d.customGitHubToken ||
            decryptStoredSecret(d.customGitHubTokenEncrypted),
          customRenderToken:
            d.customRenderToken ||
            decryptStoredSecret(d.customRenderTokenEncrypted),
          envVars: Array.isArray(d.envVars)
            ? d.envVars
            : decryptEnvVars(d.envVarsEncrypted),
          sandboxId:
            d.sandboxId || generateSandboxId(d.keyId, d.role === "owner"),
          enabledTools: Array.isArray(d.enabledTools) ? d.enabledTools : [],
          disabledTools: Array.isArray(d.disabledTools) ? d.disabledTools : [],
          toolRiskLevels:
            d.toolRiskLevels && typeof d.toolRiskLevels === "object"
              ? d.toolRiskLevels
              : {},
          riskAcknowledgedTools: Array.isArray(d.riskAcknowledgedTools)
            ? d.riskAcknowledgedTools
            : [],
          enabledCategories: Array.isArray(d.enabledCategories)
            ? d.enabledCategories
            : ["core", "sandbox", "files"],
          // Without this the Active switch was forgotten whenever settings reloaded from Mongo.
          disabled: d.disabled === true,
          ...(d.lockGlobalEnables === true ? { lockGlobalEnables: true } : {}),
          ...(typeof d.acceptGlobalEnables === "boolean"
            ? { acceptGlobalEnables: d.acceptGlobalEnables }
            : {}),
          ...(Array.isArray(d.globalEnableBaseline)
            ? { globalEnableBaseline: d.globalEnableBaseline.map(String) }
            : {}),
          ...(typeof d.githubAlias === "string" && d.githubAlias.trim() ? { githubAlias: d.githubAlias.trim() } : {}),
          ...(typeof d.githubHost === "string" && d.githubHost.trim() ? { githubHost: d.githubHost.trim() } : {}),
          ...(typeof d.lockdownMode === "boolean" ? { lockdownMode: d.lockdownMode } : {}),
          ...(typeof d.readOnlyMode === "boolean" ? { readOnlyMode: d.readOnlyMode } : {}),
          ...(typeof d.sanitizeUntrusted === "boolean" ? { sanitizeUntrusted: d.sanitizeUntrusted } : {}),
          ...(typeof d.sandboxTokenIsolation === "boolean" ? { sandboxTokenIsolation: d.sandboxTokenIsolation } : {}),
          ...(typeof d.patScopeFiltering === "boolean" ? { patScopeFiltering: d.patScopeFiltering } : {}),
          ...(typeof d.ghCliProxyShim === "boolean" ? { ghCliProxyShim: d.ghCliProxyShim } : {}),
          ...(typeof d.defaultExecTimeoutSec === "number" ? { defaultExecTimeoutSec: d.defaultExecTimeoutSec } : {}),
          ...(typeof d.defaultPersistentShell === "boolean" ? { defaultPersistentShell: d.defaultPersistentShell } : {}),
          ...(typeof d.gitAuthorName === "string" && d.gitAuthorName.trim() ? { gitAuthorName: d.gitAuthorName.trim() } : {}),
          ...(typeof d.gitAuthorEmail === "string" && d.gitAuthorEmail.trim() ? { gitAuthorEmail: d.gitAuthorEmail.trim() } : {}),
          ...(typeof d.defaultGitBranch === "string" && d.defaultGitBranch.trim() ? { defaultGitBranch: d.defaultGitBranch.trim() } : {}),
          ...(typeof d.presignedUrlTtlMin === "number" ? { presignedUrlTtlMin: d.presignedUrlTtlMin } : {}),
          ...(typeof d.presignedUrlMaxFiles === "number" ? { presignedUrlMaxFiles: d.presignedUrlMaxFiles } : {}),
          ...(typeof d.autoExcludeUploadFromGit === "boolean" ? { autoExcludeUploadFromGit: d.autoExcludeUploadFromGit } : {}),
          ...(d.preferences && typeof d.preferences === "object" ? { preferences: d.preferences } : {}),
          createdAt: d.createdAt || Date.now(),
          updatedAt: d.updatedAt || Date.now(),
        };
        const existing = keySettingsMap.get(d.keyId);
        if (!existing || (d.updatedAt || 0) >= (existing.updatedAt || 0)) {
          // Mongo is where older snapshot-style override lists live in production, so they
          // must be cleaned on this path too, then written back once.
          const cleaned = normalizeLegacyToolOverrides(s);
          keySettingsMap.set(d.keyId, s);
          if (cleaned) syncKeySettingsToMongo(s).catch(() => {});
        }
        if (s.customGitHubToken) registerSecret(s.customGitHubToken);
        if (s.customRenderToken) registerSecret(s.customRenderToken);
        if (d.customGitHubToken || d.customRenderToken)
          await syncKeySettingsToMongo(s);
      }
    }
  } catch (err: any) {
    console.error("[settings] loadSettingsFromMongo error:", err?.message);
    // Rethrow so ensureSettingsFromMongo() forgets this attempt and retries on the next request.
    // Swallowing it would remember "loaded" for the life of the process even though nothing was.
    throw err;
  }
}

let initialMongoSettingsPromise: Promise<void> | null = null;

export function ensureSettingsFromMongo(): Promise<void> {
  if (!initialMongoSettingsPromise) {
    initialMongoSettingsPromise = loadSettingsFromMongo().catch((err) => {
      initialMongoSettingsPromise = null;
      throw err;
    });
  }
  return initialMongoSettingsPromise;
}

// Background sync on startup
ensureSettingsFromMongo().catch(() => {});


export function getUserAccount(email: string): UserAccount | undefined {
  return userAccountsMap.get(email.trim().toLowerCase());
}

export function updateUserProfile(
  email: string,
  updates: { displayName?: string },
): UserAccount {
  const user = getOrCreateUser(email);
  if (typeof updates.displayName === "string") {
    const trimmed = updates.displayName.trim().slice(0, 64);
    user.displayName = trimmed || undefined;
  }
  user.updatedAt = Date.now();
  saveSettingsToDisk();
  syncUserToMongo(user).catch(() => {});
  return user;
}

export function linkUserGithubAccount(
  email: string,
  info: { username: string; alias?: string; scopes?: string[] },
): UserAccount {
  const user = getOrCreateUser(email);
  user.linkedGithubUsername = info.username.trim();
  user.linkedGithubAlias = (info.alias || info.username).trim().slice(0, 40);
  user.linkedGithubScopes = Array.isArray(info.scopes) ? info.scopes : [];
  user.linkedGithubAt = Date.now();
  user.updatedAt = Date.now();
  saveSettingsToDisk();
  syncUserToMongo(user).catch(() => {});
  return user;
}

export function unlinkUserGithubAccount(email: string): UserAccount {
  const user = getOrCreateUser(email);
  user.linkedGithubUsername = undefined;
  user.linkedGithubAlias = undefined;
  user.linkedGithubScopes = undefined;
  user.linkedGithubAt = undefined;
  user.updatedAt = Date.now();
  saveSettingsToDisk();
  syncUserToMongo(user).catch(() => {});
  return user;
}

export function updateSecurityPolicy(
  keyId: string,
  policy: {
    lockdownMode?: boolean;
    readOnlyMode?: boolean;
    sanitizeUntrusted?: boolean;
    sandboxTokenIsolation?: boolean;
    patScopeFiltering?: boolean;
    githubAlias?: string;
    githubHost?: string;
  },
  ownerEmail?: string,
): KeySettings {
  const current = getKeySettings(keyId);
  if (ownerEmail && (!current.email || current.email === "anonymous")) {
    current.email = ownerEmail;
  }
  if (typeof policy.lockdownMode === "boolean")
    current.lockdownMode = policy.lockdownMode;
  if (typeof policy.readOnlyMode === "boolean")
    current.readOnlyMode = policy.readOnlyMode;
  if (typeof policy.sanitizeUntrusted === "boolean")
    current.sanitizeUntrusted = policy.sanitizeUntrusted;
  if (typeof policy.sandboxTokenIsolation === "boolean")
    current.sandboxTokenIsolation = policy.sandboxTokenIsolation;
  if (typeof policy.patScopeFiltering === "boolean")
    current.patScopeFiltering = policy.patScopeFiltering;
  if (typeof policy.githubAlias === "string")
    current.githubAlias = policy.githubAlias.trim().slice(0, 40) || undefined;
  if (typeof policy.githubHost === "string")
    current.githubHost = policy.githubHost.trim().slice(0, 128) || undefined;
  current.updatedAt = Date.now();
  saveSettingsToDisk();
  syncKeySettingsToMongo(current).catch(() => {});
  return current;
}

export interface WorkspaceConfigPatch {
  ghCliProxyShim?: boolean;
  defaultExecTimeoutSec?: number;
  defaultPersistentShell?: boolean;
  gitAuthorName?: string;
  gitAuthorEmail?: string;
  defaultGitBranch?: string;
  presignedUrlTtlMin?: number;
  presignedUrlMaxFiles?: number;
  autoExcludeUploadFromGit?: boolean;
}

export function updateWorkspaceConfig(
  keyId: string,
  patch: WorkspaceConfigPatch,
  ownerEmail?: string,
): KeySettings {
  const current = getKeySettings(keyId);
  if (ownerEmail && (!current.email || current.email === "anonymous")) {
    current.email = ownerEmail;
  }
  if (typeof patch.ghCliProxyShim === "boolean") {
    current.ghCliProxyShim = patch.ghCliProxyShim;
  }
  if (typeof patch.defaultExecTimeoutSec === "number" && Number.isFinite(patch.defaultExecTimeoutSec)) {
    current.defaultExecTimeoutSec = Math.min(120, Math.max(10, Math.round(patch.defaultExecTimeoutSec)));
  }
  if (typeof patch.defaultPersistentShell === "boolean") {
    current.defaultPersistentShell = patch.defaultPersistentShell;
  }
  if (typeof patch.gitAuthorName === "string") {
    current.gitAuthorName = patch.gitAuthorName.trim().slice(0, 64) || undefined;
  }
  if (typeof patch.gitAuthorEmail === "string") {
    const cleaned = patch.gitAuthorEmail.trim().slice(0, 120);
    current.gitAuthorEmail = cleaned && cleaned.includes("@") ? cleaned : (cleaned === "" ? undefined : current.gitAuthorEmail);
  }
  if (typeof patch.defaultGitBranch === "string") {
    const cleaned = patch.defaultGitBranch.trim().replace(/[^a-zA-Z0-9._\/-]/g, "").slice(0, 64);
    current.defaultGitBranch = cleaned || undefined;
  }
  if (typeof patch.presignedUrlTtlMin === "number" && Number.isFinite(patch.presignedUrlTtlMin)) {
    current.presignedUrlTtlMin = Math.min(60, Math.max(2, Math.round(patch.presignedUrlTtlMin)));
  }
  if (typeof patch.presignedUrlMaxFiles === "number" && Number.isFinite(patch.presignedUrlMaxFiles)) {
    current.presignedUrlMaxFiles = Math.min(20, Math.max(1, Math.round(patch.presignedUrlMaxFiles)));
  }
  if (typeof patch.autoExcludeUploadFromGit === "boolean") {
    current.autoExcludeUploadFromGit = patch.autoExcludeUploadFromGit;
  }
  current.updatedAt = Date.now();
  saveSettingsToDisk();
  syncKeySettingsToMongo(current).catch(() => {});
  return current;
}

export interface UserPreferences {
  // AI & MCP Preferences
  mcpResponseFormat?: "compact" | "detailed" | "minimal";
  enableMcpResources?: boolean;
  enableMcpPrompts?: boolean;
  enableToolDiscovery?: boolean;
  maxToolOutputKb?: number;
  includeToolMeta?: boolean;
  inlineImagePreviews?: boolean;
  // Git & GitHub Preferences
  defaultPrDraft?: boolean;
  commitStyle?: "conventional" | "concise" | "detailed";
  githubPerPage?: number;
  preferSquashMerge?: boolean;
  autoDeleteBranchHint?: boolean;
  showDotfiles?: boolean;
  gitCloneDepth?: number;
  // Interface & Productivity
  defaultStoreView?: "table" | "grid";
  uiPageSize?: number;
  compactDensity?: boolean;
  reducedMotion?: boolean;
  toastDurationMs?: number;
  keyboardShortcuts?: boolean;
  autoCopyShareLinks?: boolean;
  relativeTimestamps?: boolean;
  theme?: "system" | "light" | "dark";
}

export function updateUserPreferences(
  keyId: string,
  patch: Partial<UserPreferences>,
  ownerEmail?: string,
): KeySettings {
  const current = getKeySettings(keyId);
  if (ownerEmail && (!current.email || current.email === "anonymous")) {
    current.email = ownerEmail;
  }
  const prefs: UserPreferences = { ...(current.preferences || {}) };

  if (patch.mcpResponseFormat && ["compact", "detailed", "minimal"].includes(patch.mcpResponseFormat)) {
    prefs.mcpResponseFormat = patch.mcpResponseFormat;
  }
  if (typeof patch.enableMcpResources === "boolean") prefs.enableMcpResources = patch.enableMcpResources;
  if (typeof patch.enableMcpPrompts === "boolean") prefs.enableMcpPrompts = patch.enableMcpPrompts;
  if (typeof patch.enableToolDiscovery === "boolean") prefs.enableToolDiscovery = patch.enableToolDiscovery;
  if (typeof patch.maxToolOutputKb === "number" && Number.isFinite(patch.maxToolOutputKb)) {
    prefs.maxToolOutputKb = Math.min(256, Math.max(16, Math.round(patch.maxToolOutputKb)));
  }
  if (typeof patch.includeToolMeta === "boolean") prefs.includeToolMeta = patch.includeToolMeta;
  if (typeof patch.inlineImagePreviews === "boolean") prefs.inlineImagePreviews = patch.inlineImagePreviews;

  if (typeof patch.defaultPrDraft === "boolean") prefs.defaultPrDraft = patch.defaultPrDraft;
  if (patch.commitStyle && ["conventional", "concise", "detailed"].includes(patch.commitStyle)) {
    prefs.commitStyle = patch.commitStyle;
  }
  if (typeof patch.githubPerPage === "number" && Number.isFinite(patch.githubPerPage)) {
    prefs.githubPerPage = Math.min(100, Math.max(10, Math.round(patch.githubPerPage)));
  }
  if (typeof patch.preferSquashMerge === "boolean") prefs.preferSquashMerge = patch.preferSquashMerge;
  if (typeof patch.autoDeleteBranchHint === "boolean") prefs.autoDeleteBranchHint = patch.autoDeleteBranchHint;
  if (typeof patch.showDotfiles === "boolean") prefs.showDotfiles = patch.showDotfiles;
  if (typeof patch.gitCloneDepth === "number" && Number.isFinite(patch.gitCloneDepth)) {
    prefs.gitCloneDepth = Math.min(200, Math.max(0, Math.round(patch.gitCloneDepth)));
  }

  if (patch.defaultStoreView && ["table", "grid"].includes(patch.defaultStoreView)) {
    prefs.defaultStoreView = patch.defaultStoreView;
  }
  if (typeof patch.uiPageSize === "number" && Number.isFinite(patch.uiPageSize)) {
    prefs.uiPageSize = Math.min(100, Math.max(5, Math.round(patch.uiPageSize)));
  }
  if (typeof patch.compactDensity === "boolean") prefs.compactDensity = patch.compactDensity;
  if (typeof patch.reducedMotion === "boolean") prefs.reducedMotion = patch.reducedMotion;
  if (typeof patch.toastDurationMs === "number" && Number.isFinite(patch.toastDurationMs)) {
    prefs.toastDurationMs = Math.min(10000, Math.max(1500, Math.round(patch.toastDurationMs)));
  }
  if (typeof patch.keyboardShortcuts === "boolean") prefs.keyboardShortcuts = patch.keyboardShortcuts;
  if (typeof patch.autoCopyShareLinks === "boolean") prefs.autoCopyShareLinks = patch.autoCopyShareLinks;
  if (typeof patch.relativeTimestamps === "boolean") prefs.relativeTimestamps = patch.relativeTimestamps;
  if (patch.theme && ["system", "light", "dark"].includes(patch.theme)) {
    prefs.theme = patch.theme;
  }

  current.preferences = prefs;
  current.updatedAt = Date.now();
  saveSettingsToDisk();
  syncKeySettingsToMongo(current).catch(() => {});
  return current;
}


export function getEffectiveUserPreferences(
  keyId?: string,
  workspaceKeyId?: string,
): UserPreferences {
  const wsPrefs =
    workspaceKeyId && workspaceKeyId !== keyId
      ? keySettingsMap.get(workspaceKeyId)?.preferences || {}
      : {};
  const keyPrefs = keyId ? keySettingsMap.get(keyId)?.preferences || {} : {};
  return { ...wsPrefs, ...keyPrefs };
}

export function applyMcpOutputPreferences(
  result: any,
  prefs: UserPreferences = {},
  durationMs?: number,
): any {
  if (!result || typeof result !== "object") return result;
  const out: any = { ...result };
  const maxKb =
    typeof prefs.maxToolOutputKb === "number" && prefs.maxToolOutputKb >= 16
      ? prefs.maxToolOutputKb
      : 100;
  const maxBytes = maxKb * 1024;
  const format = prefs.mcpResponseFormat || "compact";
  const allowImages = prefs.inlineImagePreviews !== false;

  if (Array.isArray(out.content)) {
    out.content = out.content.map((item: any) => {
      if (!item || typeof item !== "object") return item;
      if (item.type === "image" && !allowImages) {
        return {
          type: "text",
          text: "[Inline image preview omitted — enable Inline image previews in Settings > AI & MCP]",
        };
      }
      if (item.type === "text" && typeof item.text === "string") {
        let text = item.text;
        if (format === "minimal") {
          text = text.replace(/\n{3,}/g, "\n\n").trim();
        }
        if (Buffer.byteLength(text, "utf8") > maxBytes) {
          const suffix = `\n... [Output truncated at ${maxKb} KB per Settings > AI & MCP]`;
          const targetBytes = Math.max(64, maxBytes - Buffer.byteLength(suffix, "utf8"));
          let sliced = Buffer.from(text, "utf8").subarray(0, targetBytes).toString("utf8");
          text = sliced + suffix;
        }
        return { ...item, text };
      }
      return item;
    });
  }

  if (prefs.includeToolMeta === true && typeof durationMs === "number") {
    out._meta = {
      ...(out._meta && typeof out._meta === "object" ? out._meta : {}),
      durationMs,
      responseFormat: format,
    };
    if (Array.isArray(out.content) && out.content.length > 0) {
      const last = out.content[out.content.length - 1];
      if (last && last.type === "text" && typeof last.text === "string") {
        out.content[out.content.length - 1] = {
          ...last,
          text: `${last.text}\n[krix: ${durationMs}ms]`,
        };
      }
    }
  }

  return out;
}

// ── Sandbox Environment Variables (Global & Per-Key, Encrypted at Rest) ─────

const RESERVED_ENV_VAR_NAMES = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "PWD",
  "OLDPWD",
  "TMPDIR",
  "TMP",
  "TEMP",
  "NODE_OPTIONS",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "UV_THREADPOOL_SIZE",
  "MALLOC_ARENA_MAX",
  "KEY_ENCRYPTION_SECRET",
  "SESSION_SECRET",
  "AUDIT_HASH_SECRET",
  "MONGODB_URI",
  "MONGO_URL",
  "DATABASE_URL",
  "MCP_API_KEY",
  "GOOGLE_CLIENT_SECRET",
  "SMTP_PASS",
  "GMAIL_REFRESH_TOKEN",
  "GMAIL_CLIENT_SECRET",
  "SANDBOX_UID",
  "SANDBOX_GID",
  "KRIX_CRED_PROXY_URL",
  "KRIX_RAM_LIMIT_MB",
]);

const MAX_ENV_VARS_PER_SCOPE = 50;
const MAX_ENV_VALUE_CHARS = 16_384;

export function sanitizeEnvVarName(raw: unknown): { name?: string; error?: string } {
  if (typeof raw !== "string") return { error: "Variable name is required." };
  const name = raw.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) {
    return {
      error: "Name must start with a letter or underscore and use only letters, digits, and underscores (max 64 chars).",
    };
  }
  if (RESERVED_ENV_VAR_NAMES.has(name.toUpperCase())) {
    return { error: `"${name}" is a reserved system variable and cannot be overridden.` };
  }
  return { name };
}

export function upsertKeyEnvVar(
  keyId: string,
  email: string,
  entry: { name: string; value: string; secret?: boolean; note?: string },
): { ok: boolean; error?: string; vars?: SandboxEnvVar[] } {
  const check = sanitizeEnvVarName(entry.name);
  if (!check.name) return { ok: false, error: check.error };

  const val = typeof entry.value === "string" ? entry.value : "";
  if (val.length > MAX_ENV_VALUE_CHARS) {
    return { ok: false, error: `Value is too large (max ${MAX_ENV_VALUE_CHARS} characters).` };
  }
  if (/\x00/.test(val)) {
    return { ok: false, error: "Value cannot contain null bytes." };
  }

  const settings = getKeySettings(keyId);
  const list: SandboxEnvVar[] = Array.isArray(settings.envVars) ? [...settings.envVars] : [];
  const idx = list.findIndex((v) => v.name === check.name);
  if (idx === -1 && list.length >= MAX_ENV_VARS_PER_SCOPE) {
    return { ok: false, error: `Limit reached (${MAX_ENV_VARS_PER_SCOPE} variables per scope).` };
  }

  const item: SandboxEnvVar = {
    name: check.name,
    value: val,
    secret: entry.secret !== false,
    note: typeof entry.note === "string" ? entry.note.trim().slice(0, 80) : "",
    updatedAt: Date.now(),
  };

  if (idx >= 0) list[idx] = item;
  else list.push(item);

  list.sort((a, b) => a.name.localeCompare(b.name));
  settings.envVars = list;
  settings.updatedAt = Date.now();
  keySettingsMap.set(keyId, settings);
  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return { ok: true, vars: list };
}

export function deleteKeyEnvVar(
  keyId: string,
  email: string,
  rawName: string,
): { ok: boolean; error?: string; vars?: SandboxEnvVar[] } {
  const name = String(rawName || "").trim();
  if (!name) return { ok: false, error: "Variable name is required." };
  const settings = getKeySettings(keyId);
  const list: SandboxEnvVar[] = Array.isArray(settings.envVars) ? settings.envVars : [];
  const next = list.filter((v) => v.name !== name);
  settings.envVars = next;
  settings.updatedAt = Date.now();
  keySettingsMap.set(keyId, settings);
  saveSettingsToDisk();
  syncKeySettingsToMongo(settings).catch(() => {});
  return { ok: true, vars: next };
}

/**
 * Resolves the effective sandbox environment variables for a given API key:
 * 1) Global workspace variables (available to every key by default)
 * 2) Per-key variables (scoped only to this key, overriding global vars of the same name)
 */
export function getResolvedSandboxEnvVars(
  keyId?: string,
  email?: string,
): Record<string, string> {
  const merged: Record<string, string> = {};
  const normEmail = String(email || "").trim().toLowerCase();
  const wsKeyId =
    normEmail && normEmail !== "anonymous"
      ? (isOwnerEmail(normEmail) ? "primary-key" : `workspace:${normEmail}`)
      : keyId === "primary-key"
        ? "primary-key"
        : "";

  if (wsKeyId) {
    const wsSettings = keySettingsMap.get(wsKeyId);
    if (Array.isArray(wsSettings?.envVars)) {
      for (const v of wsSettings.envVars) {
        if (v.name && !RESERVED_ENV_VAR_NAMES.has(v.name.toUpperCase())) {
          merged[v.name] = v.value;
        }
      }
    }
  }

  if (keyId && keyId !== wsKeyId) {
    const ks = keySettingsMap.get(keyId);
    if (Array.isArray(ks?.envVars)) {
      for (const v of ks.envVars) {
        if (v.name && !RESERVED_ENV_VAR_NAMES.has(v.name.toUpperCase())) {
          merged[v.name] = v.value;
        }
      }
    }
  }

  return merged;
}
