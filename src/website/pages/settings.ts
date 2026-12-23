// Workspace & Account Settings Hub + Dedicated Sub-Pages
// Sectioned Claude-style hub navigation rendered natively in Krix's design system.

import { renderPageShell, escapeHtml } from "../components.js";
import { renderSvg } from "../icons.js";
import {
  blockedToolReasonLabel,
  globalSkippedLabel,
  isDefaultGithubTool,
} from "../../toolDefaults.js";
import { getCryptoVaultStatus } from "../../cryptoVault.js";

export type SettingsSection =
  | "hub"
  | "account"
  | "credentials"
  | "security"
  | "workspace"
  | "agent"
  | "git"
  | "experience"
  | "tools"
  | "quota"
  | "appearance";

export function renderSettingsPage(params: {
  base: string;
  section?: SettingsSection;
  isOwner?: boolean;
  isServerOwner?: boolean;
  owner?: any;
  userAccount?: any;
  keys: any[];
  selectedKeyId?: string;
  keySettings: any;
  userQuota: any;
  toolsCatalog: any[];
  credentialAvailability: any;
  codeGraphCount?: number;
  sandboxAllowed?: boolean;
  toolStates?: Record<string, { enabled: boolean; reason?: string; remembered?: boolean }>;
  globalLocked?: boolean;
}): string {
  const section: SettingsSection = params.section || "hub";
  const isOwner = !!(params.isOwner || params.isServerOwner);
  const globalLocked = params.globalLocked === true;
  const sandboxAllowed = params.sandboxAllowed !== false;
  const quotaLimitDisplay = isOwner ? "300 MB" : "50 MB";
  const roleBadge = isOwner ? "Server Owner" : "Standard";
  const pidsLimit = isOwner ? "2048 PIDs" : "204 PIDs";
  const bufferLimit = isOwner ? "4 MB max output" : "400 KB max output";

  const keySettings = params.keySettings || {};
  const userAccount = params.userAccount || {};
  const currentKeyId =
    params.selectedKeyId ||
    (params.keys && params.keys[0]?.id) ||
    "primary-key";

  const displayName = String(
    userAccount.displayName || params.owner?.name || params.owner?.email?.split("@")[0] || "Krix User",
  );
  const userEmail = String(params.owner?.email || "Not signed in");
  const userPicture = String(params.owner?.picture || "");
  const initials = displayName.slice(0, 2).toUpperCase();

  const githubSecret = String(keySettings.customGitHubToken || "");
  const renderSecret = String(keySettings.customRenderToken || "");
  const maskedGitHub = githubSecret
    ? `${githubSecret.slice(0, 4)}••••••••${githubSecret.slice(-4)}`
    : "";
  const maskedRender = renderSecret
    ? `${renderSecret.slice(0, 4)}••••••••${renderSecret.slice(-4)}`
    : "";

  const linkedGhUser = String(userAccount.linkedGithubUsername || "");
  const linkedGhAlias = String(
    keySettings.githubAlias || userAccount.linkedGithubAlias || linkedGhUser || "",
  );
  const linkedGhScopes: string[] = Array.isArray(userAccount.linkedGithubScopes)
    ? userAccount.linkedGithubScopes
    : [];
  const githubHost = String(keySettings.githubHost || "");

  const lockdownMode = Boolean(keySettings.lockdownMode);
  const readOnlyMode = Boolean(keySettings.readOnlyMode);
  const sanitizeUntrusted = keySettings.sanitizeUntrusted !== false;
  const sandboxTokenIsolation = keySettings.sandboxTokenIsolation !== false;
  const patScopeFiltering = keySettings.patScopeFiltering !== false;

  const ghCliProxyShim = keySettings.ghCliProxyShim !== false;
  const defaultExecTimeoutSec = Math.min(120, Math.max(10, Number(keySettings.defaultExecTimeoutSec) || 30));
  const defaultPersistentShell = keySettings.defaultPersistentShell !== false;
  const gitAuthorName = String(keySettings.gitAuthorName || "");
  const gitAuthorEmail = String(keySettings.gitAuthorEmail || "");
  const defaultGitBranch = String(keySettings.defaultGitBranch || "");
  const presignedUrlTtlMin = Math.min(60, Math.max(2, Number(keySettings.presignedUrlTtlMin) || 10));
  const presignedUrlMaxFiles = Math.min(20, Math.max(1, Number(keySettings.presignedUrlMaxFiles) || 5));
  const autoExcludeUploadFromGit = keySettings.autoExcludeUploadFromGit !== false;

  const prefs = keySettings.preferences || {};
  const mcpResponseFormat = String(prefs.mcpResponseFormat || "compact");
  const enableMcpResources = prefs.enableMcpResources !== false;
  const enableMcpPrompts = prefs.enableMcpPrompts !== false;
  const enableToolDiscovery = prefs.enableToolDiscovery !== false;
  const maxToolOutputKb = Math.min(256, Math.max(16, Number(prefs.maxToolOutputKb) || 100));
  const includeToolMeta = Boolean(prefs.includeToolMeta);
  const inlineImagePreviews = prefs.inlineImagePreviews !== false;

  const defaultPrDraft = Boolean(prefs.defaultPrDraft);
  const commitStyle = String(prefs.commitStyle || "conventional");
  const githubPerPage = Math.min(100, Math.max(10, Number(prefs.githubPerPage) || 30));
  const preferSquashMerge = prefs.preferSquashMerge !== false;
  const autoDeleteBranchHint = Boolean(prefs.autoDeleteBranchHint);
  const showDotfiles = prefs.showDotfiles !== false;
  const gitCloneDepth = Number.isFinite(Number(prefs.gitCloneDepth)) ? Number(prefs.gitCloneDepth) : 1;

  const defaultStoreView = String(prefs.defaultStoreView || "table");
  const uiPageSize = Math.min(100, Math.max(5, Number(prefs.uiPageSize) || 24));
  const compactDensity = Boolean(prefs.compactDensity);
  const reducedMotion = Boolean(prefs.reducedMotion);
  const toastDurationMs = Math.min(10000, Math.max(1500, Number(prefs.toastDurationMs) || 3400));
  const keyboardShortcuts = prefs.keyboardShortcuts !== false;
  const autoCopyShareLinks = prefs.autoCopyShareLinks !== false;
  const relativeTimestamps = prefs.relativeTimestamps !== false;

  const vault = getCryptoVaultStatus();

  const enabledTools = new Set<string>(
    Array.isArray(keySettings.enabledTools) ? keySettings.enabledTools : [],
  );
  const disabledTools = new Set<string>(
    Array.isArray(keySettings.disabledTools) ? keySettings.disabledTools : [],
  );
  const enabledCategories = new Set<string>(
    Array.isArray(keySettings.enabledCategories)
      ? keySettings.enabledCategories
      : [],
  );
  const serverToolStates =
    params.toolStates && typeof params.toolStates === "object"
      ? params.toolStates
      : undefined;

  const isToolEnabled = (tool: any): boolean => {
    const name = String(tool.name || "");
    if (serverToolStates && serverToolStates[name])
      return Boolean(serverToolStates[name].enabled);
    const category = String(tool.category || "");
    if (
      ["Sandbox", "Execution"].includes(category) &&
      (!sandboxAllowed || params.credentialAvailability?.sandboxEnabled === false)
    ) {
      return false;
    }
    if (disabledTools.has(name)) return false;
    if (enabledTools.has(name)) return true;
    if (name === "web_search") return false;
    if (category === "GitHub" && params.credentialAvailability?.github)
      return isDefaultGithubTool(name);
    if (category === "Sandbox" && params.credentialAvailability?.github)
      return true;
    const categoryKeys: Record<string, string[]> = {
      GitHub: [],
      Sandbox: ["sandbox"],
      Files: ["files"],
      Execution: ["sandbox"],
      Filesystem: ["files"],
      "Code Graph": ["codegraph"],
      Search: ["search"],
    };
    return (
      category !== "Code Graph" &&
      category !== "Search" &&
      (categoryKeys[category] || []).some((item) => enabledCategories.has(item))
    );
  };

  const totalTools = (params.toolsCatalog || []).length;
  const countCat = (pred: (t: any) => boolean) =>
    (params.toolsCatalog || []).filter(pred).length;

  const secretField = (
    inputId: string,
    icon: string,
    label: string,
    masked: string,
    secret: string,
    short: string,
  ) => `
    <div class="field">
      <label for="${inputId}" class="cluster" style="gap:8px;">${renderSvg(icon, 16)}<span>${label}</span></label>
      <div class="settings-secret-control">
        <input type="text" id="${inputId}" class="input mono" value="${escapeHtml(masked)}" data-secret="${escapeHtml(secret)}" data-masked="${escapeHtml(masked)}" data-editing="false" data-revealed="false" readonly tabindex="-1" placeholder="Not configured">
        <button type="button" class="btn ghost icon" onclick="toggleSettingsSecret('${inputId}','reveal',this)" title="Show or hide ${short} token" aria-label="Show or hide ${short} token">${renderSvg("eye", 15)}</button>
        <button type="button" class="btn ghost icon" onclick="toggleSettingsSecret('${inputId}','edit')" title="Edit ${short} token" aria-label="Edit ${short} token">${renderSvg("edit", 15)}</button>
      </div>
    </div>`;

  const navTile = (href: string, icon: string, title: string, desc: string, badge?: string, keywords?: string) => `
    <a href="${href}" class="settings-nav-tile" data-keywords="${escapeHtml(keywords || "")}">
      <span class="settings-nav-icon">${renderSvg(icon, 18)}</span>
      <span class="settings-nav-body">
        <span class="settings-nav-title">${escapeHtml(title)}${badge ? ` <span class="badge" style="margin-left:6px;">${escapeHtml(badge)}</span>` : ""}</span>
        <span class="settings-nav-desc">${escapeHtml(desc)}</span>
      </span>
      <span class="settings-nav-chevron">${renderSvg("chevron-right", 16)}</span>
    </a>`;

  const subPageHeader = (title: string, subtitle: string) => `
    <div class="settings-subhead">
      <a href="/settings" class="btn ghost icon settings-back-btn" aria-label="Back to Settings" title="Back to Settings">${renderSvg("chevron-left", 18)}</a>
      <div>
        <h1 class="page-title" style="margin:0;">${escapeHtml(title)}</h1>
        <p class="page-sub" style="margin:2px 0 0;">${escapeHtml(subtitle)}</p>
      </div>
    </div>`;

  // ---------------------------------------------------------------------------
  // Section Bodies
  // ---------------------------------------------------------------------------

  const hubHtml = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Settings</h1>
        <p class="page-sub">Manage your account, credentials, security guardrails, AI/MCP, Git, workspace, and interface preferences.</p>
      </div>
    </div>

    <div class="search block search-input-wrap" style="margin-bottom:14px;">
      ${renderSvg("search", 16)}
      <input type="text" id="settingsHubSearch" placeholder="Search settings (e.g. gh proxy, AES, timeout, draft PR, compact, theme)..." oninput="filterSettingsHub(this.value)" autocomplete="off" spellcheck="false" aria-label="Search settings">
    </div>

    <a href="/settings/account" class="panel settings-profile-card">
      <div class="settings-avatar">
        ${userPicture ? `<img src="${escapeHtml(userPicture)}" alt="${escapeHtml(displayName)}" referrerpolicy="no-referrer">` : `<span>${escapeHtml(initials)}</span>`}
      </div>
      <div class="grow" style="min-width:0;">
        <div class="settings-profile-name">${escapeHtml(displayName)}</div>
        <div class="settings-profile-meta">${escapeHtml(userEmail)} · ${escapeHtml(roleBadge)}</div>
      </div>
      <span class="settings-nav-chevron">${renderSvg("chevron-right", 16)}</span>
    </a>

    <div class="settings-tile-group">
      ${navTile(
        "/settings/account",
        "user",
        "Account",
        linkedGhUser
          ? `Display name, linked GitHub (@${linkedGhUser}), sign out, and deletion`
          : "Display name, link GitHub account, sign out, and account deletion",
        linkedGhUser ? `@${linkedGhUser}` : undefined,
      )}
      ${navTile(
        "/settings/quota",
        "cpu",
        "Resource allocation & quota",
        `${quotaLimitDisplay} storage · ${bufferLimit} · ${pidsLimit}`,
        quotaLimitDisplay,
      )}
    </div>

    <div class="settings-tile-group">
      ${navTile(
        "/settings/credentials",
        "key",
        "Credentials & integrations",
        "GitHub PAT with sandbox alias, Render API key, and GitHub Enterprise host",
        githubSecret ? "Configured" : undefined,
      )}
      ${navTile(
        "/settings/security",
        "shield-check",
        "Security & guardrails",
        "AES-256-GCM · RSA-2048 · SHA-512 vault, token proxy isolation, lockdown & read-only mode",
        sandboxTokenIsolation ? "Protected" : undefined,
      )}
      ${navTile(
        "/settings/workspace",
        "terminal",
        "Workspace & defaults",
        `gh CLI proxy shim (${ghCliProxyShim ? "On" : "Off"}), ${defaultExecTimeoutSec}s shell timeout, Git author & upload link defaults`,
        `${defaultExecTimeoutSec}s`,
      )}
      ${navTile(
        "/settings/agent",
        "sparkles",
        "AI & MCP preferences",
        "Response format, MCP resources & prompts, dynamic discovery, truncation & image previews",
        mcpResponseFormat,
        "mcp response compact detailed minimal resources prompts discover tools truncation output metadata image previews",
      )}
      ${navTile(
        "/settings/git",
        "github",
        "Git & GitHub preferences",
        "Draft PR default, commit style, squash merge, clone depth, dotfiles & list page size",
        commitStyle,
        "git github pull request draft commit style conventional squash merge delete branch dotfiles clone depth page size",
      )}
      ${navTile(
        "/settings/experience",
        "layers",
        "Interface & productivity",
        "Default Files view, page density, compact mode, reduced motion, toast duration & shortcuts",
        compactDensity ? "Compact" : "Standard",
        "interface productivity store view table grid page size compact density reduced motion toast duration keyboard shortcuts auto copy timestamps",
      )}
    </div>

    <div class="settings-tile-group">
      ${navTile(
        "/settings/tools",
        "sliders",
        "Tool Permissions",
        `Configure default and opt-in MCP tools (${totalTools} total)`,
        String(totalTools),
      )}
      ${navTile(
        "/settings/appearance",
        "sun",
        "Appearance & notifications",
        "Theme mode (System, Light, Dark) and browser security alerts",
      )}
    </div>
  `;

  const accountHtml = `
    ${subPageHeader("Account", "Manage your display name, linked GitHub identity, and session.")}

    <div class="panel">
      <h2 class="panel-title">Profile</h2>
      <p class="panel-sub" style="margin-bottom:14px;">Update how your name appears across Krix.</p>
      <div class="stack">
        <div class="field">
          <label for="accountDisplayName">Display name</label>
          <input type="text" id="accountDisplayName" class="input" value="${escapeHtml(displayName)}" maxlength="64" placeholder="Your display name">
        </div>
        <div class="field">
          <label>Email address</label>
          <input type="text" class="input mono" value="${escapeHtml(userEmail)}" readonly disabled>
        </div>
      </div>
      <div class="modal-actions" style="justify-content:flex-start; margin-top:14px;">
        <button type="button" class="btn primary" onclick="saveAccountProfile()">Save profile</button>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Link GitHub Account</h2>
          <p class="panel-sub">Link via Personal Access Token for full GitHub API access (Actions, Gists, Notifications, Projects, and private repos — without GitHub App installation restrictions).</p>
        </div>
        ${linkedGhUser ? `<span class="badge success">@${escapeHtml(linkedGhUser)}</span>` : `<span class="badge">Not linked</span>`}
      </div>
      <div class="stack" style="margin-top:14px;">
        <div class="field">
          <label for="linkGithubAlias">Sandbox identity alias / username</label>
          <input type="text" id="linkGithubAlias" class="input mono" value="${escapeHtml(linkedGhAlias)}" maxlength="40" placeholder="e.g. ixmuted">
          <div class="list-meta" style="margin-top:4px;">Shown inside the sandbox as <code>KRIX_GITHUB_IDENTITY</code> so your raw PAT is never exposed in shell environment variables.</div>
        </div>
        <div class="field">
          <label for="linkGithubPat">GitHub Personal Access Token</label>
          <input type="password" id="linkGithubPat" class="input mono" placeholder="${githubSecret ? "Configured (enter new token to rotate)" : "ghp_... or github_pat_..."}">
        </div>
        ${
          linkedGhScopes.length > 0
            ? `<div class="list-meta">Detected classic PAT scopes: <span class="mono">${escapeHtml(linkedGhScopes.join(", "))}</span></div>`
            : ""
        }
      </div>
      <div class="modal-actions" style="justify-content:flex-start; margin-top:14px;">
        <button type="button" class="btn primary" onclick="linkGithubAccount()">${linkedGhUser ? "Update linked GitHub" : "Link GitHub"}</button>
        ${linkedGhUser ? `<button type="button" class="btn danger" onclick="unlinkGithubAccount()">Unlink GitHub</button>` : ""}
      </div>
    </div>

    <div class="panel danger">
      <h2 class="panel-title" style="color:var(--error); margin-bottom:14px;">Danger zone</h2>
      <div class="rows">
        <div class="row">
          <div><div class="row-title">Sign out</div><div class="row-desc">End your Google session on this device.</div></div>
          <button type="button" class="btn danger danger-zone-btn" onclick="window.openSignOutModal ? window.openSignOutModal() : (window.location.href='/auth/logout')">${renderSvg("log-out", 15)}<span>Sign out</span></button>
        </div>
        <div class="row">
          <div><div class="row-title danger">Delete account</div><div class="row-desc">Permanently delete your account, API keys and all uploaded files.</div></div>
          <button type="button" class="btn danger danger-zone-btn" onclick="openDeleteAccountModal()">${renderSvg("trash", 15)}<span>Delete account</span></button>
        </div>
      </div>
    </div>
  `;

  const credentialsHtml = `
    ${subPageHeader("Credentials & Integrations", "Encrypted at rest with AES-256-GCM (HKDF-SHA-512) and RSA-2048-OAEP.")}

    <div class="panel">
      <h2 class="panel-title">Provider credentials &amp; tokens</h2>
      <p class="panel-sub" style="margin-bottom:16px;">Used by Krix to reach GitHub and Render on your behalf.</p>
      <div class="stack">
        ${secretField("settingsGithubInput", "github", "GitHub personal access token", maskedGitHub, githubSecret, "GitHub")}
        ${secretField("settingsRenderInput", "render", "Render API key", maskedRender, renderSecret, "Render")}
      </div>
      <div class="modal-actions">
        <button type="button" id="settingsCancelCredentialsBtn" class="btn secondary" onclick="cancelSettingsCredentials()" style="display:none;">Cancel</button>
        <button type="button" id="settingsSaveCredentialsBtn" class="btn primary" onclick="saveSettingsCredentials()" style="display:none;">Save changes</button>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title">Sandbox Identity &amp; GitHub Enterprise</h2>
      <p class="panel-sub" style="margin-bottom:14px;">Control how GitHub credentials appear in the sandbox and optionally target a self-hosted GitHub Enterprise Server.</p>
      <div class="stack">
        <div class="field">
          <label for="secGithubAlias">Sandbox GitHub Alias / ID</label>
          <input type="text" id="secGithubAlias" class="input mono" value="${escapeHtml(linkedGhAlias)}" placeholder="e.g. ixmuted">
        </div>
        <div class="field">
          <label for="secGithubHost">GitHub Host (optional, default github.com)</label>
          <input type="text" id="secGithubHost" class="input mono" value="${escapeHtml(githubHost)}" placeholder="github.com or github.company.com">
        </div>
      </div>
      <div class="modal-actions" style="justify-content:flex-start; margin-top:14px;">
        <button type="button" class="btn primary" onclick="saveSecurityIdentitySettings()">Save identity settings</button>
      </div>
    </div>
  `;

  const securityHtml = `
    ${subPageHeader("Security & Guardrails", "Defense-in-depth encryption, token isolation, and prompt-injection protection.")}

    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Cryptographic Vault</h2>
          <p class="panel-sub">Active server-side encryption and signing primitives.</p>
        </div>
        <span class="badge success">Active</span>
      </div>
      <div class="rows" style="margin-top:12px;">
        <div class="row"><div><div class="row-title">Symmetric Encryption</div><div class="row-desc mono">${escapeHtml(vault.symmetricCipher)}</div></div></div>
        <div class="row"><div><div class="row-title">Asymmetric Envelope &amp; Signing</div><div class="row-desc mono">${escapeHtml(vault.asymmetricCipher)}</div></div></div>
        <div class="row"><div><div class="row-title">Digests &amp; Pre-Signed Tokens</div><div class="row-desc mono">${escapeHtml(vault.hashAlgorithm)}</div></div></div>
        <div class="row"><div><div class="row-title">RSA-2048 Key Fingerprint (SHA-512)</div><div class="row-desc mono">${escapeHtml(vault.rsaKeyFingerprint)}</div></div></div>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Runtime Security Guardrails</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Zero-Exposure Sandbox Token Proxy</div>
            <div class="row-desc">Replaces your raw GitHub PAT in the sandbox with an opaque handle tied to your alias (<code>KRIX_GITHUB_IDENTITY</code>) and injects auth strictly server-side.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${sandboxTokenIsolation ? "checked" : ""} onchange="updateSecurityToggle('sandboxTokenIsolation', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Lockdown Mode (Public Repos)</div>
            <div class="row-desc">Hides issues, pull requests, and comments authored by external users without push access to stop indirect prompt injection.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${lockdownMode ? "checked" : ""} onchange="updateSecurityToggle('lockdownMode', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Untrusted Content Sanitization</div>
            <div class="row-desc">Strips invisible Unicode, bidi overrides, and Unicode Tag injection characters from GitHub issues, PRs, and comments.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${sanitizeUntrusted ? "checked" : ""} onchange="updateSecurityToggle('sanitizeUntrusted', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Default Read-Only Mode</div>
            <div class="row-desc">Blocks mutating MCP tools and rejects non-GET GitHub requests inside the sandbox credential proxy.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${readOnlyMode ? "checked" : ""} onchange="updateSecurityToggle('readOnlyMode', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Classic PAT Scope Filtering</div>
            <div class="row-desc">Inspects <code>X-OAuth-Scopes</code> on classic <code>ghp_</code> tokens to hide tools the token cannot call.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${patScopeFiltering ? "checked" : ""} onchange="updateSecurityToggle('patScopeFiltering', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Friendly zone</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Lock global tool changes <span id="globalLockBadge" class="badge" style="margin-left:6px;">${globalLocked ? "Locked" : "Unlocked"}</span></div>
            <div class="row-desc">Stops global tool enables and disables from affecting your existing API keys and OAuth apps.</div>
          </div>
          <button type="button" id="globalLockBtn" class="btn friendly-zone-btn" data-locked="${globalLocked ? "true" : "false"}" onclick="toggleGlobalLock()">${renderSvg(globalLocked ? "unlock" : "lock", 15)}<span>${globalLocked ? "Unlock changes" : "Lock changes"}</span></button>
        </div>
      </div>
    </div>
  `;

  const workspaceHtml = `
    ${subPageHeader("Workspace & Defaults", "Safe, everyday configuration for sandbox execution, Git identity, and upload links.")}

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Sandbox &amp; CLI Behavior</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Transparent <code>gh</code> CLI Proxy Shim</div>
            <div class="row-desc">Auto-routes normal <code>gh pr</code>, <code>gh issue</code>, and <code>gh api</code> commands through Krix's local proxy so agents can use <code>gh</code> seamlessly while your real PAT stays hidden.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${ghCliProxyShim ? "checked" : ""} onchange="updateWorkspaceToggle('ghCliProxyShim', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Persistent Shell by Default</div>
            <div class="row-desc">Keep working directory, exported variables, and virtualenvs alive between <code>sandbox_exec</code> calls unless overridden.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${defaultPersistentShell ? "checked" : ""} onchange="updateWorkspaceToggle('defaultPersistentShell', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Auto-Exclude <code>upload/</code> from Git Commits</div>
            <div class="row-desc">Automatically adds <code>/upload</code> to <code>.git/info/exclude</code> so uploaded files are never accidentally committed.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${autoExcludeUploadFromGit ? "checked" : ""} onchange="updateWorkspaceToggle('autoExcludeUploadFromGit', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Default Shell Command Timeout</div>
            <div class="row-desc">Used when an AI agent runs <code>sandbox_exec</code> without specifying a custom timeout (capped at 120s).</div>
          </div>
          <select id="wsExecTimeout" class="input mono" style="width:auto; min-width:110px;" onchange="updateWorkspaceNumber('defaultExecTimeoutSec', Number(this.value))">
            <option value="15" ${defaultExecTimeoutSec === 15 ? "selected" : ""}>15 sec</option>
            <option value="30" ${defaultExecTimeoutSec === 30 ? "selected" : ""}>30 sec (default)</option>
            <option value="60" ${defaultExecTimeoutSec === 60 ? "selected" : ""}>60 sec</option>
            <option value="90" ${defaultExecTimeoutSec === 90 ? "selected" : ""}>90 sec</option>
            <option value="120" ${defaultExecTimeoutSec === 120 ? "selected" : ""}>120 sec</option>
          </select>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title">Git Commit Identity &amp; Branch</h2>
      <p class="panel-sub" style="margin-bottom:14px;">Applied automatically inside the sandbox (<code>GIT_AUTHOR_NAME</code>, <code>GIT_AUTHOR_EMAIL</code>, <code>KRIX_DEFAULT_BRANCH</code>).</p>
      <div class="stack">
        <div class="field">
          <label for="wsGitAuthorName">Default Git author name</label>
          <input type="text" id="wsGitAuthorName" class="input" maxlength="64" value="${escapeHtml(gitAuthorName)}" placeholder="e.g. ${escapeHtml(displayName)}">
        </div>
        <div class="field">
          <label for="wsGitAuthorEmail">Default Git author email</label>
          <input type="email" id="wsGitAuthorEmail" class="input mono" maxlength="120" value="${escapeHtml(gitAuthorEmail)}" placeholder="e.g. you@users.noreply.github.com">
        </div>
        <div class="field">
          <label for="wsDefaultGitBranch">Default branch name</label>
          <input type="text" id="wsDefaultGitBranch" class="input mono" maxlength="64" value="${escapeHtml(defaultGitBranch)}" placeholder="e.g. main or live">
        </div>
      </div>
      <div class="modal-actions" style="justify-content:flex-start; margin-top:14px;">
        <button type="button" class="btn primary" onclick="saveWorkspaceGitDefaults()">Save Git defaults</button>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Pre-Signed Upload Link Defaults</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Default Link Expiry (TTL)</div>
            <div class="row-desc">How long one-time <code>create_upload_url</code> links remain valid when no custom TTL is passed.</div>
          </div>
          <select id="wsPresignedTtl" class="input mono" style="width:auto; min-width:110px;" onchange="updateWorkspaceNumber('presignedUrlTtlMin', Number(this.value))">
            <option value="5" ${presignedUrlTtlMin === 5 ? "selected" : ""}>5 min</option>
            <option value="10" ${presignedUrlTtlMin === 10 ? "selected" : ""}>10 min (default)</option>
            <option value="15" ${presignedUrlTtlMin === 15 ? "selected" : ""}>15 min</option>
            <option value="30" ${presignedUrlTtlMin === 30 ? "selected" : ""}>30 min</option>
            <option value="60" ${presignedUrlTtlMin === 60 ? "selected" : ""}>60 min</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Default Max Files per Link</div>
            <div class="row-desc">Maximum number of files accepted by a single pre-signed upload URL (1–20).</div>
          </div>
          <select id="wsPresignedMaxFiles" class="input mono" style="width:auto; min-width:110px;" onchange="updateWorkspaceNumber('presignedUrlMaxFiles', Number(this.value))">
            <option value="1" ${presignedUrlMaxFiles === 1 ? "selected" : ""}>1 file</option>
            <option value="5" ${presignedUrlMaxFiles === 5 ? "selected" : ""}>5 files (default)</option>
            <option value="10" ${presignedUrlMaxFiles === 10 ? "selected" : ""}>10 files</option>
            <option value="20" ${presignedUrlMaxFiles === 20 ? "selected" : ""}>20 files</option>
          </select>
        </div>
      </div>
    </div>
  `;

  const agentHtml = `
    ${subPageHeader("AI & MCP Preferences", "Friendly defaults for how Krix formats replies, exposes resources, and trims large outputs.")}

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Protocol &amp; Discovery</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Expose MCP Resources (<code>sandbox://</code> &amp; <code>repo://</code>)</div>
            <div class="row-desc">Allow supporting AI hosts to attach workspace and repository files directly as context resources.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${enableMcpResources ? "checked" : ""} onchange="updatePrefToggle('enableMcpResources', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Expose MCP Workflow Prompts</div>
            <div class="row-desc">Surface built-in slash-command templates like <code>issue_to_fix_workflow</code> and <code>pr_security_review</code>.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${enableMcpPrompts ? "checked" : ""} onchange="updatePrefToggle('enableMcpPrompts', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Dynamic Tool Discovery (<code>discover_tools</code>)</div>
            <div class="row-desc">Allow AI agents to search your enabled tool catalog on demand.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${enableToolDiscovery ? "checked" : ""} onchange="updatePrefToggle('enableToolDiscovery', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Output &amp; Media</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Default MCP Response Format</div>
            <div class="row-desc">Choose how concise or verbose tool JSON responses should be.</div>
          </div>
          <select class="input mono" style="width:auto; min-width:130px;" onchange="updatePrefValue('mcpResponseFormat', this.value)">
            <option value="compact" ${mcpResponseFormat === "compact" ? "selected" : ""}>Compact (default)</option>
            <option value="detailed" ${mcpResponseFormat === "detailed" ? "selected" : ""}>Detailed</option>
            <option value="minimal" ${mcpResponseFormat === "minimal" ? "selected" : ""}>Minimal</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Default Tool Output Truncation Limit</div>
            <div class="row-desc">Cap huge command logs before sending them back to the LLM to save context tokens.</div>
          </div>
          <select class="input mono" style="width:auto; min-width:130px;" onchange="updatePrefValue('maxToolOutputKb', Number(this.value))">
            <option value="32" ${maxToolOutputKb === 32 ? "selected" : ""}>32 KB</option>
            <option value="64" ${maxToolOutputKb === 64 ? "selected" : ""}>64 KB</option>
            <option value="100" ${maxToolOutputKb === 100 ? "selected" : ""}>100 KB (default)</option>
            <option value="256" ${maxToolOutputKb === 256 ? "selected" : ""}>256 KB</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Inline Image Previews for Sandbox Images</div>
            <div class="row-desc">Return native MCP image blocks when viewing PNG, JPEG, WebP, or GIF files from the sandbox.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${inlineImagePreviews ? "checked" : ""} onchange="updatePrefToggle('inlineImagePreviews', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Include Execution Timing Metadata</div>
            <div class="row-desc">Attach lightweight duration and request timing hints to tool responses for debugging.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${includeToolMeta ? "checked" : ""} onchange="updatePrefToggle('includeToolMeta', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>
  `;

  const gitHtml = `
    ${subPageHeader("Git & GitHub Preferences", "Everyday workflow defaults for pull requests, commits, and repository browsing.")}

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Pull Requests &amp; Commits</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Create Pull Requests as Draft by Default</div>
            <div class="row-desc">Open new PRs in draft state when the agent doesn't explicitly specify draft vs. ready.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${defaultPrDraft ? "checked" : ""} onchange="updatePrefToggle('defaultPrDraft', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Default Commit Message Style</div>
            <div class="row-desc">Style preference passed to workflow prompts and sandbox commit helpers.</div>
          </div>
          <select class="input mono" style="width:auto; min-width:155px;" onchange="updatePrefValue('commitStyle', this.value)">
            <option value="conventional" ${commitStyle === "conventional" ? "selected" : ""}>Conventional (feat/fix)</option>
            <option value="concise" ${commitStyle === "concise" ? "selected" : ""}>Concise one-liner</option>
            <option value="detailed" ${commitStyle === "detailed" ? "selected" : ""}>Detailed multi-line</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Prefer Squash Merge in PR Workflows</div>
            <div class="row-desc">Guides PR merge helpers to default to squash-and-merge for a cleaner git history.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${preferSquashMerge ? "checked" : ""} onchange="updatePrefToggle('preferSquashMerge', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Auto-Delete Head Branch Hint After Merge</div>
            <div class="row-desc">Suggests cleaning up feature branches automatically once merged.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${autoDeleteBranchHint ? "checked" : ""} onchange="updatePrefToggle('autoDeleteBranchHint', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Repository Browsing &amp; Cloning</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Default Issue &amp; PR List Page Size</div>
            <div class="row-desc">Number of items returned per page by GitHub listing tools when <code>per_page</code> is omitted.</div>
          </div>
          <select class="input mono" style="width:auto; min-width:120px;" onchange="updatePrefValue('githubPerPage', Number(this.value))">
            <option value="15" ${githubPerPage === 15 ? "selected" : ""}>15 items</option>
            <option value="30" ${githubPerPage === 30 ? "selected" : ""}>30 (default)</option>
            <option value="50" ${githubPerPage === 50 ? "selected" : ""}>50 items</option>
            <option value="100" ${githubPerPage === 100 ? "selected" : ""}>100 items</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Default Clone Depth</div>
            <div class="row-desc">Shallow clones are much faster for large repos; pick Full history if you run <code>git blame</code> often.</div>
          </div>
          <select class="input mono" style="width:auto; min-width:150px;" onchange="updatePrefValue('gitCloneDepth', Number(this.value))">
            <option value="1" ${gitCloneDepth === 1 ? "selected" : ""}>Shallow (1 commit)</option>
            <option value="20" ${gitCloneDepth === 20 ? "selected" : ""}>Last 20 commits</option>
            <option value="50" ${gitCloneDepth === 50 ? "selected" : ""}>Last 50 commits</option>
            <option value="0" ${gitCloneDepth === 0 ? "selected" : ""}>Full history</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Show Hidden Dotfiles in Listings</div>
            <div class="row-desc">Include files like <code>.github</code>, <code>.gitignore</code>, and <code>.env.example</code> in repo directory listings.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${showDotfiles ? "checked" : ""} onchange="updatePrefToggle('showDotfiles', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>
  `;

  const experienceHtml = `
    ${subPageHeader("Interface & Productivity", "Personalize layout density, animations, shortcuts, and toast behavior across Krix.")}

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Layout &amp; Navigation</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Default Files View</div>
            <div class="row-desc">Choose whether <code>/store</code> opens in Table or Grid layout by default.</div>
          </div>
          <select class="input mono" style="width:auto; min-width:125px;" onchange="updatePrefValue('defaultStoreView', this.value, 'krix-store-view')">
            <option value="table" ${defaultStoreView === "table" ? "selected" : ""}>Table (default)</option>
            <option value="grid" ${defaultStoreView === "grid" ? "selected" : ""}>Grid</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Items Per Page</div>
            <div class="row-desc">Default page size for lists on Files, Uploads, and Tool Permissions.</div>
          </div>
          <select class="input mono" style="width:auto; min-width:125px;" onchange="updatePrefValue('uiPageSize', Number(this.value), 'krix-page-size')">
            <option value="10" ${uiPageSize === 10 ? "selected" : ""}>10 items</option>
            <option value="24" ${uiPageSize === 24 ? "selected" : ""}>24 (default)</option>
            <option value="48" ${uiPageSize === 48 ? "selected" : ""}>48 items</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Compact Layout Density</div>
            <div class="row-desc">Tightens vertical spacing across cards and settings rows. Takes effect immediately.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${compactDensity ? "checked" : ""} onchange="updateLiveUiToggle('compactDensity', 'krix-compact', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Reduced Motion</div>
            <div class="row-desc">Minimizes UI transitions and animations across Krix. Takes effect immediately.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${reducedMotion ? "checked" : ""} onchange="updateLiveUiToggle('reducedMotion', 'krix-reduced-motion', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Productivity &amp; Feedback</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Toast Notification Duration</div>
            <div class="row-desc">How long confirmation and status banners stay visible before fading out.</div>
          </div>
          <select class="input mono" style="width:auto; min-width:140px;" onchange="updatePrefValue('toastDurationMs', Number(this.value), 'krix-toast-ms')">
            <option value="2000" ${toastDurationMs === 2000 ? "selected" : ""}>2 sec (Fast)</option>
            <option value="3400" ${toastDurationMs === 3400 ? "selected" : ""}>3.4 sec (Default)</option>
            <option value="5000" ${toastDurationMs === 5000 ? "selected" : ""}>5 sec (Long)</option>
            <option value="8000" ${toastDurationMs === 8000 ? "selected" : ""}>8 sec (Extra long)</option>
          </select>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Quick Search Shortcut (<code>/</code>)</div>
            <div class="row-desc">Press <code>/</code> anywhere outside inputs to open the global search palette (<code>Ctrl+K</code> always works).</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${keyboardShortcuts ? "checked" : ""} onchange="updatePrefToggle('keyboardShortcuts', this.checked, 'krix-shortcuts')"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Auto-Copy New Share Links</div>
            <div class="row-desc">Automatically copy generated file share links to your clipboard right after creation.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${autoCopyShareLinks ? "checked" : ""} onchange="updatePrefToggle('autoCopyShareLinks', this.checked, 'krix-autocopy')"><span class="krix-slider"></span></label>
        </div>
        <div class="row">
          <div>
            <div class="row-title">Show Relative Timestamps</div>
            <div class="row-desc">Display human-friendly times like "5m ago" instead of full dates.</div>
          </div>
          <label class="switch krix-switch"><input type="checkbox" ${relativeTimestamps ? "checked" : ""} onchange="updatePrefToggle('relativeTimestamps', this.checked, 'krix-rel-time')"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>
  `;

  const toolsHtml = `
    ${subPageHeader("Tool Permissions", "Default tool access inherited by API keys and OAuth clients. Extended GitHub tools stay off by default.")}

    <div class="panel">
      <div class="stack" style="gap:12px;">
        <div class="search block search-input-wrap">
          ${renderSvg("search", 16)}
          <input type="text" id="toolSearchInput" placeholder="Search tools" oninput="filterToolRows()" autocomplete="off" spellcheck="false" aria-label="Search tools">
        </div>
        <div class="category-filter-grid">
          <button type="button" class="category-filter-pill active" data-cat="All" onclick="filterSettingsCat('All', this)">All (${totalTools})</button>
          <button type="button" class="category-filter-pill" data-cat="Sandbox" onclick="filterSettingsCat('Sandbox', this)">Sandbox (${countCat((t: any) => ["Sandbox", "Files", "Search"].includes(t.category))})</button>
          <button type="button" class="category-filter-pill" data-cat="Render" onclick="filterSettingsCat('Render', this)">Render (${countCat((t: any) => t.category === "Render")})</button>
          <button type="button" class="category-filter-pill" data-cat="GitHub" onclick="filterSettingsCat('GitHub', this)">GitHub (${countCat((t: any) => t.category === "GitHub")})</button>
          <button type="button" class="category-filter-pill" data-cat="Code Graph" onclick="filterSettingsCat('Code Graph', this)">Code Graph (${countCat((t: any) => t.category === "Code Graph")})</button>
        </div>
      </div>
      <div id="settingsToolsGrid" class="settings-tools-grid">
        ${(params.toolsCatalog || [])
          .map((t: any) => {
            const cat = t.category || "General";
            const toolState = serverToolStates?.[String(t.name || "")];
            const blockedLabel = blockedToolReasonLabel(toolState?.reason);
            const skippedLabel = globalSkippedLabel(toolState?.reason);
            const credentialBlocked = /^needs-/.test(String(toolState?.reason || ""));
            const isEnabled =
              credentialBlocked && toolState
                ? Boolean(toolState.remembered)
                : isToolEnabled(t);
            const returnsHint =
              credentialBlocked && toolState?.remembered
                ? " · back on once added"
                : "";
            return `
          <div class="settings-tool-row tool-toggle-row${credentialBlocked ? " tool-blocked" : ""}" data-cat="${escapeHtml(cat)}" data-tool-name="${escapeHtml(t.name).toLowerCase()}" data-name="${escapeHtml(t.name)}">
            <div class="grow">
              <div class="list-name mono" style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(t.name)}</div>
              <div class="list-meta">${escapeHtml(cat)}${blockedLabel ? ` · ${escapeHtml(blockedLabel)}${escapeHtml(returnsHint)}` : ""}${skippedLabel ? ` · ${escapeHtml(skippedLabel)}` : ""}</div>
            </div>
            <label class="switch krix-switch" title="${blockedLabel ? escapeHtml(blockedLabel) : "Toggle tool permission"}">
              <input type="checkbox" aria-label="${escapeHtml(t.name)}" onchange="toggleToolPermission('${escapeHtml(t.name)}', this.checked, this)" ${isEnabled ? "checked" : ""}${credentialBlocked ? " disabled" : ""}>
              <span class="krix-slider"></span>
            </label>
          </div>`;
          })
          .join("")}
      </div>
      <div class="pager permission-pagination">
        <span id="settingsToolsPageInfo">Page 1 of 1</span>
        <div class="cluster">
          <button type="button" id="settingsToolsPrev" class="pager-btn pager-prev" onclick="changeSettingsToolsPage(-1)" aria-label="Previous page">${renderSvg("chevron-left", 16)}<span>Previous</span></button>
          <button type="button" id="settingsToolsNext" class="pager-btn pager-next" onclick="changeSettingsToolsPage(1)" aria-label="Next page"><span>Next</span>${renderSvg("chevron-right", 16)}</button>
        </div>
      </div>
    </div>

    <div class="panel danger">
      <div class="rows">
        <div class="row">
          <div><div class="row-title">Reset Tool Permissions</div><div class="row-desc">Reset all tool access overrides back to default permissions.</div></div>
          <button type="button" class="btn danger danger-zone-btn" onclick="resetToolDefaults()">${renderSvg("refresh", 15)}<span>Reset tools</span></button>
        </div>
      </div>
    </div>
  `;

  const quotaHtml = `
    ${subPageHeader("Resource Allocation & Quota", isOwner ? "Owner tier: full storage capacity and sandbox compute." : "Standard tier: isolated workspace sandbox quota.")}

    <div class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Workspace limits</h2>
          <p class="panel-sub">Active limits applied to your sandbox and cloud file store.</p>
        </div>
        <span class="badge">${quotaLimitDisplay}</span>
      </div>
      <div class="stats quota-stats">
        <div class="stat"><div class="stat-label">Storage Capacity</div><div class="stat-value">${quotaLimitDisplay}</div></div>
        <div class="stat"><div class="stat-label">Account Role</div><div class="stat-value sm">${roleBadge}</div></div>
        <div class="stat"><div class="stat-label">Buffer Limit</div><div class="stat-value sm mono">${bufferLimit}</div></div>
        <div class="stat"><div class="stat-label">Process Limit</div><div class="stat-value sm mono">${pidsLimit}</div></div>
      </div>
    </div>
  `;

  const appearanceHtml = `
    ${subPageHeader("Appearance & Notifications", "Customize Krix theme and browser security alerts.")}

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Appearance</h2>
      <div class="rows">
        <div class="row">
          <div><div class="row-title">Theme</div><div class="row-desc">Match your system or pick a fixed color scheme.</div></div>
          <div class="theme-mode-control">
            <button type="button" class="theme-mode-button" data-theme-mode="system" onclick="window.setThemeMode('system')" aria-label="System theme" title="System">${renderSvg("monitor", 16)}</button>
            <button type="button" class="theme-mode-button" data-theme-mode="light" onclick="window.setThemeMode('light')" aria-label="Light theme" title="Light">${renderSvg("sun", 16)}</button>
            <button type="button" class="theme-mode-button" data-theme-mode="dark" onclick="window.setThemeMode('dark')" aria-label="Dark theme" title="Dark">${renderSvg("moon", 16)}</button>
          </div>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel-title" style="margin-bottom:14px;">Browser notifications</h2>
      <div class="rows">
        <div class="row">
          <div>
            <div class="row-title">Security &amp; account alerts <span id="browserNotifBadge" class="badge" style="margin-left:6px;">Off</span></div>
            <div class="row-desc">Get native browser alerts for account changes, new login IPs, API key and OAuth updates, credential changes, and public shares.</div>
          </div>
          <button type="button" id="browserNotifToggleBtn" class="btn" onclick="window.krixNotifications && window.krixNotifications.toggle()">Enable notifications</button>
        </div>
      </div>
    </div>
  `;

  const bodyBySection: Record<SettingsSection, string> = {
    hub: hubHtml,
    account: accountHtml,
    credentials: credentialsHtml,
    security: securityHtml,
    workspace: workspaceHtml,
    agent: agentHtml,
    git: gitHtml,
    experience: experienceHtml,
    tools: toolsHtml,
    quota: quotaHtml,
    appearance: appearanceHtml,
  };

  const content = `
    <style>
      .settings-profile-card {
        display: flex;
        align-items: center;
        gap: 14px;
        text-decoration: none;
        color: inherit;
        transition: border-color .15s ease, background .15s ease;
      }
      .settings-profile-card:hover { border-color: var(--border-strong, var(--border)); }
      .settings-avatar {
        width: 46px;
        height: 46px;
        border-radius: 50%;
        overflow: hidden;
        background: var(--bg-subtle, rgba(127,127,127,.14));
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 600;
        flex-shrink: 0;
      }
      .settings-avatar img { width: 100%; height: 100%; object-fit: cover; }
      .settings-profile-name { font-size: 16px; font-weight: 600; line-height: 1.3; }
      .settings-profile-meta { font-size: 13px; color: var(--text-muted); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .settings-tile-group {
        background: var(--surface, var(--bg-elevated));
        border: 1px solid var(--border);
        border-radius: var(--radius-lg, 14px);
        overflow: hidden;
        margin-bottom: 16px;
      }
      .settings-nav-tile {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 15px 18px;
        text-decoration: none;
        color: inherit;
        border-bottom: 1px solid var(--border-subtle, var(--border));
        transition: background .12s ease;
      }
      .settings-nav-tile:last-child { border-bottom: none; }
      .settings-nav-tile:hover { background: var(--bg-hover, rgba(127,127,127,.06)); }
      .settings-nav-icon {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        background: var(--bg-subtle, rgba(127,127,127,.1));
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--text);
      }
      .settings-nav-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .settings-nav-title { font-size: 14px; font-weight: 600; display: flex; align-items: center; flex-wrap: wrap; }
      .settings-nav-desc { font-size: 12.5px; color: var(--text-muted); }
      .settings-nav-chevron { color: var(--text-muted); flex-shrink: 0; display: inline-flex; }
      .settings-subhead { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
      .settings-back-btn { width: 36px; height: 36px; border-radius: 50%; flex-shrink: 0; }
    </style>

    ${bodyBySection[section]}

    <div id="resetToolsModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="resetToolsTitle" onclick="if(event.target===this) closeResetToolsModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="resetToolsTitle">Reset tool permissions?</h3>
        <p class="modal-text">Reset all tool access overrides to their default permissions? Any custom on/off choices will be cleared.</p>
        <div class="modal-actions">
          <button type="button" class="btn" onclick="closeResetToolsModal()">Cancel</button>
          <button type="button" id="confirmResetToolsBtn" class="btn danger" onclick="submitResetToolDefaults()">Reset tools</button>
        </div>
      </div>
    </div>

    <div id="deleteAccountModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="deleteAccountTitle" onclick="if(event.target===this) closeDeleteAccountModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="deleteAccountTitle">Delete account and data?</h3>
        <p class="modal-text">This is permanent. All your API keys, OAuth authorizations and stored files will be erased.</p>
        <div class="modal-body">
          <div class="field">
            <label for="deleteAccountConfirmInput">Type <strong>DELETE</strong> to confirm</label>
            <input type="text" id="deleteAccountConfirmInput" class="input mono" placeholder="DELETE" autocomplete="off">
          </div>
        </div>
        <div class="modal-actions" style="margin-top:0;">
          <button type="button" class="btn" onclick="closeDeleteAccountModal()">Cancel</button>
          <button type="button" id="confirmDeleteAccountBtn" class="btn danger" onclick="submitDeleteAccount()">Delete permanently</button>
        </div>
      </div>
    </div>

    <script>
      const activeKeyId = ${JSON.stringify(currentKeyId)};
      let currentSettingsCategory = 'All';
      let currentSettingsToolsPage = 1;
      function getSettingsToolsPageSize() {
        return window.innerWidth <= 768 ? 10 : 24;
      }

      const LOCK_SVG = '${renderSvg("lock", 15)}';
      const UNLOCK_SVG = '${renderSvg("unlock", 15)}';

      async function saveAccountProfile() {
        const input = document.getElementById('accountDisplayName');
        const displayName = input ? input.value.trim() : '';
        try {
          const res = await fetch('/settings/api/account/profile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save profile');
          if (window.showToast) window.showToast('Profile updated', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      async function linkGithubAccount() {
        const pat = (document.getElementById('linkGithubPat')?.value || '').trim();
        const alias = (document.getElementById('linkGithubAlias')?.value || '').trim();
        try {
          const res = await fetch('/settings/api/account/github-link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: activeKeyId, token: pat || undefined, alias })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to link GitHub');
          if (window.showToast) window.showToast('GitHub linked as @' + (data.username || alias || 'linked'), 'success');
          setTimeout(() => window.location.reload(), 350);
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      async function unlinkGithubAccount() {
        try {
          const res = await fetch('/settings/api/account/github-link', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: activeKeyId })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to unlink GitHub');
          if (window.showToast) window.showToast('GitHub unlinked', 'success');
          setTimeout(() => window.location.reload(), 350);
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      async function updateSecurityToggle(field, value) {
        try {
          const payload = { keyId: activeKeyId };
          payload[field] = Boolean(value);
          const res = await fetch('/settings/api/security-policy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to update security policy');
          if (window.showToast) window.showToast('Security setting updated', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      async function saveSecurityIdentitySettings() {
        const githubAlias = (document.getElementById('secGithubAlias')?.value || '').trim();
        const githubHost = (document.getElementById('secGithubHost')?.value || '').trim();
        try {
          const res = await fetch('/settings/api/security-policy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: activeKeyId, githubAlias, githubHost })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save identity settings');
          if (window.showToast) window.showToast('Sandbox identity & host saved', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function filterSettingsHub(query) {
        const terms = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
        document.querySelectorAll('.settings-tile-group').forEach(group => {
          let anyVisible = false;
          group.querySelectorAll('.settings-nav-tile').forEach(tile => {
            const hay = (tile.textContent + ' ' + (tile.getAttribute('data-keywords') || '')).toLowerCase();
            const show = terms.every(t => hay.indexOf(t) !== -1);
            tile.style.display = show ? '' : 'none';
            if (show) anyVisible = true;
          });
          group.style.display = anyVisible ? '' : 'none';
        });
      }

      async function postUserPreference(patch, toastMsg) {
        try {
          const res = await fetch('/settings/api/preferences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.assign({ keyId: activeKeyId }, patch))
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save preference');
          if (window.showToast) window.showToast(toastMsg || 'Preference saved', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function updatePrefToggle(field, value, storageKey) {
        if (storageKey) {
          try { localStorage.setItem(storageKey, value ? 'true' : 'false'); } catch (e) {}
        }
        const patch = {};
        patch[field] = Boolean(value);
        postUserPreference(patch, 'Preference updated');
      }

      function updatePrefValue(field, value, storageKey) {
        if (storageKey) {
          try { localStorage.setItem(storageKey, String(value)); } catch (e) {}
        }
        const patch = {};
        patch[field] = value;
        postUserPreference(patch, 'Preference updated');
      }

      function updateLiveUiToggle(field, className, checked) {
        document.documentElement.classList.toggle(className, Boolean(checked));
        try { localStorage.setItem(className, checked ? 'true' : 'false'); } catch (e) {}
        const patch = {};
        patch[field] = Boolean(checked);
        postUserPreference(patch, 'Interface updated');
      }

      async function postWorkspaceConfig(patch, toastMsg) {
        try {
          const res = await fetch('/settings/api/workspace-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.assign({ keyId: activeKeyId }, patch))
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to update workspace settings');
          if (window.showToast) window.showToast(toastMsg || 'Workspace setting saved', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function updateWorkspaceToggle(field, value) {
        const patch = {};
        patch[field] = Boolean(value);
        postWorkspaceConfig(patch, 'Workspace preference updated');
      }

      function updateWorkspaceNumber(field, value) {
        const patch = {};
        patch[field] = Number(value);
        postWorkspaceConfig(patch, 'Workspace default updated');
      }

      function saveWorkspaceGitDefaults() {
        const gitAuthorName = (document.getElementById('wsGitAuthorName')?.value || '').trim();
        const gitAuthorEmail = (document.getElementById('wsGitAuthorEmail')?.value || '').trim();
        const defaultGitBranch = (document.getElementById('wsDefaultGitBranch')?.value || '').trim();
        postWorkspaceConfig({ gitAuthorName, gitAuthorEmail, defaultGitBranch }, 'Git defaults saved');
      }

      async function toggleGlobalLock() {
        const btn = document.getElementById('globalLockBtn');
        if (!btn) return;
        const nextLocked = btn.dataset.locked !== 'true';
        try {
          const res = await fetch('/settings/api/global-lock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ locked: nextLocked })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to update lock');
          btn.dataset.locked = nextLocked ? 'true' : 'false';
          btn.innerHTML = (nextLocked ? UNLOCK_SVG : LOCK_SVG) + '<span>' + (nextLocked ? 'Unlock changes' : 'Lock changes') + '</span>';
          const badge = document.getElementById('globalLockBadge');
          if (badge) badge.textContent = nextLocked ? 'Locked' : 'Unlocked';
          if (window.showToast) window.showToast(nextLocked ? 'Global tool changes locked' : 'Global tool changes unlocked', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function toggleSettingsSecret(id, mode, btn) {
        const el = document.getElementById(id);
        if (!el) return;
        if (mode === 'reveal') {
          const revealed = el.dataset.revealed === 'true';
          el.dataset.revealed = revealed ? 'false' : 'true';
          if (el.dataset.editing !== 'true') {
            el.value = revealed ? (el.dataset.masked || '') : (el.dataset.secret || '');
          }
          if (btn) btn.setAttribute('aria-pressed', String(!revealed));
        } else if (mode === 'edit') {
          el.dataset.editing = 'true';
          el.readOnly = false;
          el.removeAttribute('tabindex');
          el.value = el.dataset.secret || '';
          el.focus();
          const saveBtn = document.getElementById('settingsSaveCredentialsBtn');
          const cancelBtn = document.getElementById('settingsCancelCredentialsBtn');
          if (saveBtn) saveBtn.style.display = '';
          if (cancelBtn) cancelBtn.style.display = '';
        }
      }

      function cancelSettingsCredentials() {
        ['settingsGithubInput', 'settingsRenderInput'].forEach(id => {
          const el = document.getElementById(id);
          if (!el) return;
          el.dataset.editing = 'false';
          el.dataset.revealed = 'false';
          el.readOnly = true;
          el.tabIndex = -1;
          el.value = el.dataset.masked || '';
        });
        const saveBtn = document.getElementById('settingsSaveCredentialsBtn');
        const cancelBtn = document.getElementById('settingsCancelCredentialsBtn');
        if (saveBtn) saveBtn.style.display = 'none';
        if (cancelBtn) cancelBtn.style.display = 'none';
      }

      async function saveSettingsCredentials() {
        const ghEl = document.getElementById('settingsGithubInput');
        const rnEl = document.getElementById('settingsRenderInput');
        const body = { keyId: activeKeyId };
        if (ghEl && ghEl.dataset.editing === 'true') body.githubToken = ghEl.value.trim();
        if (rnEl && rnEl.dataset.editing === 'true') body.renderToken = rnEl.value.trim();
        try {
          const res = await fetch('/settings/api/credentials', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save credentials');
          if (window.showToast) window.showToast('Credentials encrypted and saved', 'success');
          setTimeout(() => window.location.reload(), 300);
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function applyToolFilters() {
        const q = (document.getElementById('toolSearchInput')?.value || '').trim().toLowerCase();
        const rows = Array.from(document.querySelectorAll('#settingsToolsGrid .settings-tool-row'));
        const matched = rows.filter(r => {
          const cat = r.dataset.cat || '';
          const name = r.dataset.toolName || '';
          const catOk = currentSettingsCategory === 'All' ||
            (currentSettingsCategory === 'Sandbox' ? ['Sandbox', 'Files', 'Search'].includes(cat) : cat === currentSettingsCategory);
          const qOk = !q || name.includes(q) || cat.toLowerCase().includes(q);
          return catOk && qOk;
        });
        const pageSize = getSettingsToolsPageSize();
        const totalPages = Math.max(1, Math.ceil(matched.length / pageSize));
        if (currentSettingsToolsPage > totalPages) currentSettingsToolsPage = totalPages;
        const start = (currentSettingsToolsPage - 1) * pageSize;
        const visible = new Set(matched.slice(start, start + pageSize));
        rows.forEach(r => { r.style.display = visible.has(r) ? '' : 'none'; });
        const info = document.getElementById('settingsToolsPageInfo');
        if (info) info.textContent = 'Page ' + currentSettingsToolsPage + ' of ' + totalPages;
        const prev = document.getElementById('settingsToolsPrev');
        const next = document.getElementById('settingsToolsNext');
        if (prev) prev.disabled = currentSettingsToolsPage <= 1;
        if (next) next.disabled = currentSettingsToolsPage >= totalPages;
      }

      function filterToolRows() { currentSettingsToolsPage = 1; applyToolFilters(); }
      function filterSettingsCat(cat, btn) {
        currentSettingsCategory = cat;
        currentSettingsToolsPage = 1;
        document.querySelectorAll('.category-filter-pill').forEach(b => b.classList.remove('active'));
        if (btn) btn.classList.add('active');
        applyToolFilters();
      }
      function changeSettingsToolsPage(delta) { currentSettingsToolsPage = Math.max(1, currentSettingsToolsPage + delta); applyToolFilters(); }

      async function toggleToolPermission(toolName, enabled, checkbox) {
        try {
          const res = await fetch('/settings/api/tool-toggle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: activeKeyId, toolName, enabled })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to update tool permission');
          if (window.showToast) window.showToast(toolName + (enabled ? ' enabled' : ' disabled'), 'success');
        } catch (err) {
          if (checkbox) checkbox.checked = !enabled;
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function resetToolDefaults() { const m = document.getElementById('resetToolsModal'); if (m) m.hidden = false; }
      function closeResetToolsModal() { const m = document.getElementById('resetToolsModal'); if (m) m.hidden = true; }
      async function submitResetToolDefaults() {
        try {
          const res = await fetch('/settings/api/tools/reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: activeKeyId })
          });
          if (!res.ok) throw new Error('Failed to reset tools');
          window.location.reload();
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function openDeleteAccountModal() {
        const m = document.getElementById('deleteAccountModal');
        const input = document.getElementById('deleteAccountConfirmInput');
        if (input) input.value = '';
        if (m) { m.hidden = false; m.style.display = 'flex'; input && input.focus(); }
      }
      function closeDeleteAccountModal() {
        const m = document.getElementById('deleteAccountModal');
        if (m) { m.hidden = true; m.style.display = 'none'; }
      }
      async function submitDeleteAccount() {
        const input = document.getElementById('deleteAccountConfirmInput');
        if (!input || input.value.trim() !== 'DELETE') {
          if (window.showToast) window.showToast('Please type DELETE to confirm', 'error');
          return;
        }
        const btn = document.getElementById('confirmDeleteAccountBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
        try {
          const res = await fetch('/api/account/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.error) throw new Error(data.error || 'Failed to request account deletion');
          if (window.showToast) window.showToast(data.message || 'Account deletion scheduled', 'success');
          window.location.href = '/';
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Delete permanently'; }
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      if (document.getElementById('settingsToolsGrid')) {
        applyToolFilters();
      }
    </script>
  `;

  return renderPageShell({
    title: section === "hub" ? "Settings · Krix" : `Settings · ${section.charAt(0).toUpperCase() + section.slice(1)} · Krix`,
    activeTab: "settings",
    owner: params.owner,
    content,
  });
}
