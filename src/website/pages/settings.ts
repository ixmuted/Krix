// Workspace & Account Settings Hub + Dedicated Sub-Pages
// Styled natively with Krix design tokens (--bg-surface-*, --border-subtle, --fg-*).

import { renderPageShell, escapeHtml, renderCustomDropdown } from "../components.js";
import { renderSvg } from "../icons.js";
import {
  blockedToolReasonLabel,
  globalSkippedLabel,
  isDefaultGithubTool,
} from "../../toolDefaults.js";

export type SettingsSection =
  | "hub"
  | "account"
  | "credentials"
  | "env"
  | "security"
  | "workspace"
  | "agent"
  | "git"
  | "experience"
  | "tools"
  | "quota"
  | "appearance"
  | "shortcuts";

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
  dailyRequestsToday?: number;
}): string {
  const section: SettingsSection = params.section || "hub";
  const isOwner = !!(params.isOwner || params.isServerOwner);
  const globalLocked = params.globalLocked === true;
  const sandboxAllowed = params.sandboxAllowed !== false;
  const quotaLimitDisplay = isOwner ? "300 MB" : "50 MB";
  const roleBadge = isOwner ? "Owner" : "Standard";
  const pidsLimit = isOwner ? "2,048" : "204";
  const bufferLimit = isOwner ? "4 MB" : "400 KB";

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

  const enabledTools = new Set<string>(
    Array.isArray(keySettings.enabledTools) ? keySettings.enabledTools : [],
  );
  const disabledTools = new Set<string>(
    Array.isArray(keySettings.disabledTools) ? keySettings.disabledTools : [],
  );
  const enabledCategories = new Set<string>(
    Array.isArray(keySettings.enabledCategories) ? keySettings.enabledCategories : [],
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

  const globalEnvVars: Array<{ name: string; value: string; secret?: boolean; note?: string; updatedAt?: number }> =
    Array.isArray(keySettings.envVars) ? keySettings.envVars : [];
  const maskEnvVal = (val: string, secret = true) => {
    if (!secret) return val.length > 44 ? val.slice(0, 44) + "…" : val;
    if (!val) return "Empty";
    if (val.length <= 6) return "••••••••";
    return val.slice(0, 3) + "••••••••" + val.slice(-3);
  };

  const totalTools = (params.toolsCatalog || []).length;
  const enabledToolCount = (params.toolsCatalog || []).filter((t: any) => isToolEnabled(t)).length;
  const countCat = (pred: (t: any) => boolean) =>
    (params.toolsCatalog || []).filter(pred).length;

  const avatarEl = (size: number, ring = false) => `
    <div class="settings-avatar${ring ? " has-ring" : ""}" style="width:${size}px; height:${size}px; font-size:${Math.round(size * 0.36)}px;">
      ${userPicture ? `<img src="${escapeHtml(userPicture)}" alt="${escapeHtml(displayName)}" referrerpolicy="no-referrer">` : `<span>${escapeHtml(initials)}</span>`}
    </div>`;

  const secretField = (
    inputId: string,
    icon: string,
    label: string,
    masked: string,
    secret: string,
    short: string,
  ) => `
    <div class="field">
      <label for="${inputId}" class="settings-field-label">${renderSvg(icon, 15)}<span>${label}</span></label>
      <div class="settings-secret-control">
        <input type="text" id="${inputId}" class="input mono" value="${escapeHtml(masked)}" data-secret="${escapeHtml(secret)}" data-masked="${escapeHtml(masked)}" data-editing="false" data-revealed="false" readonly tabindex="-1" placeholder="Not configured">
        <button type="button" class="btn ghost icon" data-reveal-for="${inputId}" onclick="toggleSettingsSecret('${inputId}','reveal',this)" title="Show ${short} token" aria-label="Show ${short} token" aria-pressed="false">${renderSvg("eye", 15)}</button>
        <button type="button" class="btn ghost icon" onclick="toggleSettingsSecret('${inputId}','edit')" title="Edit ${short} token" aria-label="Edit ${short} token">${renderSvg("edit", 15)}</button>
      </div>
    </div>`;

  const navTile = (
    href: string,
    icon: string,
    title: string,
    descDesktop: string,
    descMobile: string,
    pill = "",
    dot = "",
  ) => `
    <a href="${href}" class="settings-nav-tile">
      <span class="settings-nav-icon tone-neutral">${renderSvg(icon, 18)}</span>
      <span class="settings-nav-body">
        <span class="settings-nav-title">${escapeHtml(title)}</span>
        <span class="settings-nav-desc"><span class="desc-desktop">${escapeHtml(descDesktop)}</span><span class="desc-mobile">${escapeHtml(descMobile)}</span></span>
      </span>
      ${pill ? `<span class="settings-tile-pill">${dot ? `<span class="settings-pill-dot ${dot}"></span>` : ""}<span>${escapeHtml(pill)}</span></span>` : ""}
      <span class="settings-nav-chevron">${renderSvg("chevron-right", 16)}</span>
    </a>`;

  const pageHead = (title: string, subtitle: string, statusId = "") => `
    <div class="settings-page-head">
      <div>
        <h1 class="page-title">${escapeHtml(title)}</h1>
        <p class="page-sub">${escapeHtml(subtitle)}</p>
      </div>
      ${statusId ? `<span id="${statusId}" class="settings-saved-chip" aria-live="polite">${renderSvg("check", 13)}<span>Saved</span></span>` : ""}
    </div>`;

  const actionBar = (
    barId: string,
    saveFn: string,
    cancelFn: string,
    saveLabel = "Save changes",
    saveBtnId = "",
  ) => `
    <div id="${barId}" class="settings-actions-bar" hidden aria-hidden="true">
      <span class="settings-dirty-indicator"><span class="settings-dirty-dot"></span>Unsaved changes</span>
      <div class="settings-actions-btns">
        <button type="button" class="btn secondary" onclick="${cancelFn}">Cancel</button>
        <button type="button"${saveBtnId ? ` id="${saveBtnId}"` : ""} class="btn primary" onclick="${saveFn}">${escapeHtml(saveLabel)}</button>
      </div>
    </div>`;

  // ---------------------------------------------------------------------------
  // Hub (no search bar, no exposed crypto, no outside quota numbers)
  // ---------------------------------------------------------------------------

  const hubHtml = `
    ${pageHead("Settings", "Manage your account, workspace defaults, and app preferences.")}

    <a href="/settings/account" class="settings-profile-card">
      ${avatarEl(50, true)}
      <div class="settings-profile-body">
        <div class="settings-profile-name">${escapeHtml(displayName)}</div>
        <div class="settings-profile-meta">${escapeHtml(userEmail)}</div>
      </div>
      <span class="badge settings-role-badge">${escapeHtml(roleBadge)}</span>
      <span class="settings-nav-chevron">${renderSvg("chevron-right", 16)}</span>
    </a>

    <div class="settings-group-label">Account</div>
    <div class="settings-tile-group">
      ${navTile("/settings/quota", "settings-quota", "Resource quota", "Daily request limits and workspace storage", "Usage & limits")}
      ${navTile("/settings/credentials", "settings-credentials", "Credentials", "Connected GitHub and Render tokens", "API tokens")}
    </div>

    <div class="settings-group-label">Workspace & Sandbox</div>
    <div class="settings-tile-group">
      ${navTile("/settings/env", "settings-env", "Environment variables", "Encrypted global variables injected into sandboxes", "Global env vars", globalEnvVars.length > 0 ? `${globalEnvVars.length} ${globalEnvVars.length === 1 ? "var" : "vars"}` : "", globalEnvVars.length > 0 ? "on" : "")}
      ${navTile("/settings/workspace", "settings-workspace", "Workspace defaults", "Default sandbox behavior and Git author", "Sandbox defaults")}
      ${navTile("/settings/security", "settings-guardrails", "Permissions & safety", "Default guardrails and tool lock controls", "Safety controls")}
      ${navTile("/settings/agent", "settings-gemini", "AI & MCP", "Protocol capabilities and response output", "MCP behavior")}
      ${navTile("/settings/git", "settings-git", "Git & GitHub", "Repository workflow and pull request defaults", "Git workflow")}
    </div>

    <div class="settings-group-label">App</div>
    <div class="settings-tile-group">
      ${navTile("/settings/tools", "settings-tools", "Tool permissions", "Control which tools are enabled by default", "Manage tools", `${enabledToolCount}/${totalTools}`)}
      ${navTile("/settings/experience", "settings-interface", "Interface", "Layout, pagination, and workspace behavior", "Display & layout")}
      ${navTile("/settings/appearance", "settings-appearance", "Appearance & alerts", "Color theme and browser notifications", "Theme & alerts")}
      ${navTile("/settings/shortcuts", "settings-shortcuts", "Keyboard shortcuts", "Quick navigation and search keybindings", "Keybindings")}
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Account
  // ---------------------------------------------------------------------------

  const accountHtml = `
    ${pageHead("Account", "Manage your profile details and session access.", "statusAccount")}

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Profile</h2>
      <div class="rows cs-profile-rows" id="accountProfileForm">
        <div class="row settings-row cs-profile-row">
          <div>
            <div class="row-title">Profile photo</div>
            <div class="row-desc">Synced from your sign-in provider.</div>
          </div>
          <div class="cs-profile-avatar-cell">
            <span class="badge settings-role-badge">${escapeHtml(roleBadge)}</span>
            ${avatarEl(40, true)}
          </div>
        </div>
        <div class="row settings-row cs-profile-row">
          <div>
            <label class="row-title" for="accountDisplayName">Full name</label>
            <div class="row-desc">Shown across your workspace and audit logs.</div>
          </div>
          <input type="text" id="accountDisplayName" class="input cs-inline-input" value="${escapeHtml(displayName)}" data-initial="${escapeHtml(displayName)}" maxlength="64" placeholder="Your name">
        </div>
        <div class="row settings-row cs-profile-row">
          <div>
            <label class="row-title" for="accountEmailReadonly">Email address</label>
            <div class="row-desc">Primary identity tied to this account.</div>
          </div>
          <input type="text" id="accountEmailReadonly" class="input mono cs-inline-input cs-readonly-input" value="${escapeHtml(userEmail)}" readonly disabled>
        </div>
      </div>
      ${actionBar("accountProfileActions", "saveAccountProfile()", "cancelAccountProfile()", "Save profile", "saveAccountProfileBtn")}
    </div>

    <div class="panel settings-panel danger">
      <h2 class="panel-title settings-danger-title">Account access</h2>
      <div class="rows">
        <div class="row settings-row action-row">
          <div><div class="row-title">Sign out</div><div class="row-desc">End this browser session on this device.</div></div>
          <button type="button" class="btn danger danger-zone-btn" onclick="window.openSignOutModal ? window.openSignOutModal() : (window.location.href='/auth/logout')">${renderSvg("log-out", 15)}<span>Sign out</span></button>
        </div>
        <div class="row settings-row action-row">
          <div><div class="row-title danger">Delete account</div><div class="row-desc">Scheduled for permanent removal after a 30-day grace period.</div></div>
          <button type="button" class="btn danger danger-zone-btn" onclick="openDeleteAccountModal()">${renderSvg("trash", 15)}<span>Delete account</span></button>
        </div>
      </div>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Credentials (no internal crypto jargon)
  // ---------------------------------------------------------------------------

  const credentialsHtml = `
    ${pageHead("Credentials", "Manage tokens used for GitHub and Render integrations.", "statusCredentials")}

    <div class="panel settings-panel">
      <h2 class="panel-title">API tokens</h2>
      <p class="settings-sub" style="margin-bottom:16px;">Personal access tokens are stored privately and masked by default.</p>
      <div class="stack settings-form-stack">
        ${secretField("settingsGithubInput", "github", "GitHub token", maskedGitHub, githubSecret, "GitHub")}
        ${secretField("settingsRenderInput", "render", "Render API key", maskedRender, renderSecret, "Render")}
      </div>
      ${actionBar("credentialsTokenActions", "saveSettingsCredentials()", "cancelSettingsCredentials()", "Save tokens", "settingsSaveCredentialsBtn")}
    </div>

    <div class="panel settings-panel">
      <h2 class="panel-title">GitHub host &amp; alias</h2>
      <p class="settings-sub" style="margin-bottom:14px;">Optional Enterprise Server domain and sandbox alias.</p>
      <div class="stack settings-form-stack" id="githubHostForm">
        <div class="field">
          <label for="secGithubAlias">Sandbox alias</label>
          <div class="settings-secret-control">
            <input type="text" id="secGithubAlias" class="input mono" value="${escapeHtml(String(keySettings.githubAlias || ""))}" data-initial="${escapeHtml(String(keySettings.githubAlias || ""))}" data-editing="false" readonly tabindex="-1" placeholder="e.g. ixmuted">
            <button type="button" class="btn ghost icon" onclick="togglePlainFieldEdit('secGithubAlias')" title="Edit sandbox alias" aria-label="Edit sandbox alias">${renderSvg("edit", 15)}</button>
          </div>
        </div>
        <div class="field">
          <label for="secGithubHost">GitHub host</label>
          <div class="settings-secret-control">
            <input type="text" id="secGithubHost" class="input mono" value="${escapeHtml(githubHost)}" data-initial="${escapeHtml(githubHost)}" data-editing="false" readonly tabindex="-1" placeholder="github.com">
            <button type="button" class="btn ghost icon" onclick="togglePlainFieldEdit('secGithubHost')" title="Edit GitHub host" aria-label="Edit GitHub host">${renderSvg("edit", 15)}</button>
          </div>
        </div>
      </div>
      ${actionBar("githubHostActions", "saveSecurityIdentitySettings()", "cancelGithubHostSettings()", "Save changes", "saveGithubHostBtn")}
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Permissions & safety (no internal crypto / vault details exposed)
  // ---------------------------------------------------------------------------

  const securityHtml = `
    ${pageHead("Permissions & safety", "Control what actions Krix can take by default.", "statusSecurity")}

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Default guardrails</h2>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">Hide raw GitHub tokens</div><div class="row-desc">Keep your token out of sandbox commands and environment output.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${sandboxTokenIsolation ? "checked" : ""} onchange="updateSecurityToggle('sandboxTokenIsolation', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Lockdown mode</div><div class="row-desc">Hide untrusted public repo issues and pull requests.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${lockdownMode ? "checked" : ""} onchange="updateSecurityToggle('lockdownMode', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Filter untrusted text</div><div class="row-desc">Clean invisible control characters from external content.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${sanitizeUntrusted ? "checked" : ""} onchange="updateSecurityToggle('sanitizeUntrusted', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Read-only mode</div><div class="row-desc">Block write actions on GitHub repositories by default.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${readOnlyMode ? "checked" : ""} onchange="updateSecurityToggle('readOnlyMode', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Token scope filtering</div><div class="row-desc">Only expose tools supported by your connected token.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${patScopeFiltering ? "checked" : ""} onchange="updateSecurityToggle('patScopeFiltering', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>

    <div class="panel settings-panel">
      <div class="rows">
        <div class="row settings-row action-row">
          <div>
            <div class="row-title">Lock global tool changes <span id="globalLockBadge" class="badge${globalLocked ? " success" : ""}" style="margin-left:6px;">${globalLocked ? "Locked" : "Unlocked"}</span></div>
            <div class="row-desc">Prevent global changes from affecting existing API keys.</div>
          </div>
          <button type="button" id="globalLockBtn" class="btn friendly-zone-btn" data-locked="${globalLocked ? "true" : "false"}" onclick="toggleGlobalLock()">${renderSvg(globalLocked ? "unlock" : "lock", 15)}<span>${globalLocked ? "Unlock changes" : "Lock changes"}</span></button>
        </div>
      </div>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Workspace defaults
  // ---------------------------------------------------------------------------

  const workspaceHtml = `
    ${pageHead("Workspace defaults", "Everyday sandbox, CLI, and upload settings.", "statusWorkspace")}

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Sandbox &amp; CLI</h2>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">gh CLI helper</div><div class="row-desc">Route gh commands seamlessly inside the sandbox.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${ghCliProxyShim ? "checked" : ""} onchange="updateWorkspaceToggle('ghCliProxyShim', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Persistent shell</div><div class="row-desc">Keep working directory and environment across commands.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${defaultPersistentShell ? "checked" : ""} onchange="updateWorkspaceToggle('defaultPersistentShell', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Exclude upload/ from Git</div><div class="row-desc">Skip uploaded sandbox files when committing.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${autoExcludeUploadFromGit ? "checked" : ""} onchange="updateWorkspaceToggle('autoExcludeUploadFromGit', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Default command timeout</div><div class="row-desc">Applies when no timeout is specified.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "wsExecTimeout", options: [{ value: "15", label: "15s" }, { value: "30", label: "30s" }, { value: "60", label: "60s" }, { value: "90", label: "90s" }, { value: "120", label: "120s" }], selectedValue: String(defaultExecTimeoutSec), onchange: "updateWorkspaceNumber('defaultExecTimeoutSec', Number(this.value))", ariaLabel: "Default command timeout" })}
          </div>
        </div>
      </div>
    </div>

    <div class="panel settings-panel">
      <h2 class="panel-title">Git commit identity</h2>
      <p class="settings-sub" style="margin-bottom:14px;">Default author metadata used for commits created in Krix.</p>
      <div class="stack settings-form-stack" id="workspaceGitForm">
        <div class="field">
          <label for="wsGitAuthorName">Author name</label>
          <input type="text" id="wsGitAuthorName" class="input" maxlength="64" value="${escapeHtml(gitAuthorName)}" data-initial="${escapeHtml(gitAuthorName)}" placeholder="${escapeHtml(displayName)}">
        </div>
        <div class="field">
          <label for="wsGitAuthorEmail">Author email</label>
          <input type="email" id="wsGitAuthorEmail" class="input mono" maxlength="120" value="${escapeHtml(gitAuthorEmail)}" data-initial="${escapeHtml(gitAuthorEmail)}" placeholder="you@users.noreply.github.com">
        </div>
        <div class="field">
          <label for="wsDefaultGitBranch">Default branch</label>
          <input type="text" id="wsDefaultGitBranch" class="input mono" maxlength="64" value="${escapeHtml(defaultGitBranch)}" data-initial="${escapeHtml(defaultGitBranch)}" placeholder="main">
        </div>
      </div>
      ${actionBar("workspaceGitActions", "saveWorkspaceGitDefaults()", "cancelWorkspaceGitDefaults()", "Save changes", "saveWorkspaceGitBtn")}
    </div>

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Upload links</h2>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">Link expiry</div><div class="row-desc">Lifetime of temporary upload URLs.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "wsPresignedTtl", options: [{ value: "5", label: "5 min" }, { value: "10", label: "10 min" }, { value: "15", label: "15 min" }, { value: "30", label: "30 min" }, { value: "60", label: "60 min" }], selectedValue: String(presignedUrlTtlMin), onchange: "updateWorkspaceNumber('presignedUrlTtlMin', Number(this.value))", ariaLabel: "Upload link expiry" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Max files per link</div><div class="row-desc">Limit for a single upload URL.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "wsPresignedMaxFiles", options: [{ value: "1", label: "1" }, { value: "5", label: "5" }, { value: "10", label: "10" }, { value: "20", label: "20" }], selectedValue: String(presignedUrlMaxFiles), onchange: "updateWorkspaceNumber('presignedUrlMaxFiles', Number(this.value))", ariaLabel: "Max files per link" })}
          </div>
        </div>
      </div>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // AI & MCP
  // ---------------------------------------------------------------------------

  const agentHtml = `
    ${pageHead("AI & MCP", "Control how Krix exposes resources, prompts, and tool output.", "statusAgent")}

    <div class="panel settings-panel">
      <div class="settings-panel-head" style="margin-bottom:8px;">
        <h2 class="panel-title">Capabilities</h2>
      </div>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">MCP resources</div><div class="row-desc">Expose sandbox:// and repo:// context URIs.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${enableMcpResources ? "checked" : ""} onchange="updatePrefToggle('enableMcpResources', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Workflow prompts</div><div class="row-desc">Enable built-in slash-command templates.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${enableMcpPrompts ? "checked" : ""} onchange="updatePrefToggle('enableMcpPrompts', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Tool discovery</div><div class="row-desc">Allow AI clients to search enabled tools on demand.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${enableToolDiscovery ? "checked" : ""} onchange="updatePrefToggle('enableToolDiscovery', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Output</h2>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">Response format</div><div class="row-desc">Verbosity of tool replies.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "prefMcpResponseFormat", options: [{ value: "compact", label: "Compact" }, { value: "detailed", label: "Detailed" }, { value: "minimal", label: "Minimal" }], selectedValue: mcpResponseFormat, onchange: "updatePrefValue('mcpResponseFormat', this.value)", ariaLabel: "Response format" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Output truncation</div><div class="row-desc">Maximum size for command logs.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "prefMaxToolOutputKb", options: [{ value: "32", label: "32 KB" }, { value: "64", label: "64 KB" }, { value: "100", label: "100 KB" }, { value: "256", label: "256 KB" }], selectedValue: String(maxToolOutputKb), onchange: "updatePrefValue('maxToolOutputKb', Number(this.value))", ariaLabel: "Output truncation" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Inline image previews</div><div class="row-desc">Return sandbox images directly to the AI.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${inlineImagePreviews ? "checked" : ""} onchange="updatePrefToggle('inlineImagePreviews', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Timing metadata</div><div class="row-desc">Include execution duration in responses.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${includeToolMeta ? "checked" : ""} onchange="updatePrefToggle('includeToolMeta', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Git & GitHub
  // ---------------------------------------------------------------------------

  const gitHtml = `
    ${pageHead("Git & GitHub", "Defaults for pull requests, commits, and cloning.", "statusGit")}

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Pull requests &amp; commits</h2>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">Draft PRs by default</div><div class="row-desc">Open new pull requests as drafts.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${defaultPrDraft ? "checked" : ""} onchange="updatePrefToggle('defaultPrDraft', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Commit style</div><div class="row-desc">Preferred commit message format.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "prefCommitStyle", options: [{ value: "conventional", label: "Conventional" }, { value: "concise", label: "Concise" }, { value: "detailed", label: "Detailed" }], selectedValue: commitStyle, onchange: "updatePrefValue('commitStyle', this.value)", ariaLabel: "Commit style" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Prefer squash merge</div><div class="row-desc">Default merge strategy hint.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${preferSquashMerge ? "checked" : ""} onchange="updatePrefToggle('preferSquashMerge', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Auto-delete branch hint</div><div class="row-desc">Suggest removing merged feature branches.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${autoDeleteBranchHint ? "checked" : ""} onchange="updatePrefToggle('autoDeleteBranchHint', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Browsing &amp; cloning</h2>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">List page size</div><div class="row-desc">Items per page for issues and PRs.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "prefGithubPerPage", options: [{ value: "15", label: "15" }, { value: "30", label: "30" }, { value: "50", label: "50" }, { value: "100", label: "100" }], selectedValue: String(githubPerPage), onchange: "updatePrefValue('githubPerPage', Number(this.value))", ariaLabel: "List page size" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Clone depth</div><div class="row-desc">Shallow clones are faster for large repos.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "prefGitCloneDepth", options: [{ value: "1", label: "Shallow (1)" }, { value: "20", label: "20 commits" }, { value: "50", label: "50 commits" }, { value: "0", label: "Full history" }], selectedValue: String(gitCloneDepth), onchange: "updatePrefValue('gitCloneDepth', Number(this.value))", ariaLabel: "Clone depth" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Show dotfiles</div><div class="row-desc">Include hidden files in listings.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${showDotfiles ? "checked" : ""} onchange="updatePrefToggle('showDotfiles', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Interface
  // ---------------------------------------------------------------------------

  const experienceHtml = `
    ${pageHead("Interface", "Layout, motion, and productivity preferences.", "statusInterface")}

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Layout</h2>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">Default files view</div><div class="row-desc">Initial layout on the Files page.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "prefDefaultStoreView", options: [{ value: "table", label: "Table" }, { value: "grid", label: "Grid" }], selectedValue: defaultStoreView, onchange: "updatePrefValue('defaultStoreView', this.value, 'krix-store-view')", ariaLabel: "Default files view" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Items per page</div><div class="row-desc">Default pagination count.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "prefUiPageSize", options: [{ value: "10", label: "10 items" }, { value: "24", label: "24 items" }, { value: "36", label: "36 items" }, { value: "48", label: "48 items" }], selectedValue: String(uiPageSize), onchange: "updatePrefValue('uiPageSize', Number(this.value), 'krix-page-size')", ariaLabel: "Items per page" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Compact density</div><div class="row-desc">Tighter spacing across panels and rows.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${compactDensity ? "checked" : ""} onchange="updateLiveUiToggle('compactDensity', 'krix-compact', this.checked)"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Reduced motion</div><div class="row-desc">Minimize transitions and animations.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${reducedMotion ? "checked" : ""} onchange="updateLiveUiToggle('reducedMotion', 'krix-reduced-motion', this.checked)"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Productivity</h2>
      <div class="rows">
        <div class="row settings-row">
          <div><div class="row-title">Toast duration</div><div class="row-desc">How long status messages stay visible.</div></div>
          <div class="settings-select-wrap">
            ${renderCustomDropdown({ id: "prefToastDurationMs", options: [{ value: "2000", label: "2s" }, { value: "3400", label: "3.4s" }, { value: "5000", label: "5s" }, { value: "8000", label: "8s" }], selectedValue: String(toastDurationMs), onchange: "updatePrefValue('toastDurationMs', Number(this.value), 'krix-toast-ms')", ariaLabel: "Toast duration" })}
          </div>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Search shortcut (/)</div><div class="row-desc">Open global search with the slash key.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${keyboardShortcuts ? "checked" : ""} onchange="updatePrefToggle('keyboardShortcuts', this.checked, 'krix-shortcuts')"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Auto-copy share links</div><div class="row-desc">Copy new links to your clipboard automatically.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${autoCopyShareLinks ? "checked" : ""} onchange="updatePrefToggle('autoCopyShareLinks', this.checked, 'krix-autocopy')"><span class="krix-slider"></span></label>
        </div>
        <div class="row settings-row">
          <div><div class="row-title">Relative timestamps</div><div class="row-desc">Show "5m ago" instead of full dates.</div></div>
          <label class="switch krix-switch"><input type="checkbox" ${relativeTimestamps ? "checked" : ""} onchange="updatePrefToggle('relativeTimestamps', this.checked, 'krix-rel-time')"><span class="krix-slider"></span></label>
        </div>
      </div>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Tool permissions
  // ---------------------------------------------------------------------------

  const toolsHtml = `
    ${pageHead("Tool permissions", "Extended GitHub tools remain off by default.", "statusTools")}

    <div class="panel settings-panel">
      <div class="settings-panel-head" style="margin-bottom:14px;">
        <div>
          <h2 class="panel-title">Workspace tools</h2>
          <p class="settings-sub">Default tool availability for all keys unless overridden.</p>
        </div>
        <span class="badge tabular" id="settingsToolsCount">${enabledToolCount} enabled</span>
      </div>
      <div class="search block" style="margin-bottom:12px;">
        ${renderSvg("search", 15)}
        <input type="search" id="toolSearchInput" placeholder="Search tools" oninput="filterToolRows()" autocomplete="off" spellcheck="false" aria-label="Search tools">
      </div>
      <div class="settings-pill-scroll">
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
            <div class="grow" style="min-width:0;">
              <div class="list-name mono" style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(t.name)}</div>
              <div class="list-meta">${escapeHtml(cat)}${blockedLabel ? ` · ${escapeHtml(blockedLabel)}${escapeHtml(returnsHint)}` : ""}${skippedLabel ? ` · ${escapeHtml(skippedLabel)}` : ""}</div>
            </div>
            <label class="switch krix-switch" title="${blockedLabel ? escapeHtml(blockedLabel) : "Toggle tool"}">
              <input type="checkbox" aria-label="${escapeHtml(t.name)}" onchange="toggleToolPermission('${escapeHtml(t.name)}', this.checked, this)" ${isEnabled ? "checked" : ""}${credentialBlocked ? " disabled" : ""}>
              <span class="krix-slider"></span>
            </label>
          </div>`;
          })
          .join("")}
      </div>
      <div id="settingsToolsEmpty" class="settings-empty" hidden>No matching tools found.</div>
      <div class="pager permission-pagination">
        <span id="settingsToolsPageInfo" class="tabular">Page 1 of 1</span>
        <div class="cluster">
          <button type="button" id="settingsToolsPrev" class="pager-btn pager-prev" onclick="changeSettingsToolsPage(-1)" aria-label="Previous page">${renderSvg("chevron-left", 16)}<span>Previous</span></button>
          <button type="button" id="settingsToolsNext" class="pager-btn pager-next" onclick="changeSettingsToolsPage(1)" aria-label="Next page"><span>Next</span>${renderSvg("chevron-right", 16)}</button>
        </div>
      </div>
    </div>

    <div class="panel settings-panel danger">
      <div class="rows">
        <div class="row settings-row action-row">
          <div><div class="row-title">Reset Tool Permissions</div><div class="row-desc">Reset all tool access overrides back to default permissions.</div></div>
          <button type="button" class="btn danger danger-zone-btn" onclick="resetToolDefaults()">${renderSvg("refresh", 15)}<span>Reset tools</span></button>
        </div>
      </div>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Resource quota
  // ---------------------------------------------------------------------------

  const dailyLimit = Number(params.userQuota?.dailyRequestLimit || (isOwner ? 100000 : 500));
  const dailyUsed = Math.max(0, Number(params.dailyRequestsToday || 0));
  const dailyPct = Math.min(100, Math.round((dailyUsed / Math.max(1, dailyLimit)) * 100));
  const dailyLimitFormatted = dailyLimit.toLocaleString();

  const quotaBarTone = dailyPct >= 95 ? " is-danger" : dailyPct >= 80 ? " is-warn" : "";

  const quotaHtml = `
    ${pageHead("Resource quota", isOwner ? "Owner tier limits and live daily usage." : "Standard tier limits and live daily usage.")}

    <div class="panel settings-panel quota-meter-card">
      <div class="quota-meter-head">
        <div>
          <div class="quota-meter-eyebrow">Daily API &amp; MCP requests</div>
          <div class="quota-meter-figures tabular">
            <span class="quota-meter-used">${dailyUsed.toLocaleString()}</span>
            <span class="quota-meter-sep">/</span>
            <span class="quota-meter-total">${dailyLimitFormatted}</span>
          </div>
        </div>
        <span class="badge settings-role-badge">${escapeHtml(roleBadge)}</span>
      </div>
      <div class="quota-meter-track" role="progressbar" aria-valuenow="${dailyPct}" aria-valuemin="0" aria-valuemax="100">
        <span class="quota-meter-fill${quotaBarTone}" style="width:${dailyPct}%;"></span>
      </div>
      <div class="quota-meter-foot tabular">
        <span>${dailyPct}% used &middot; ${Math.max(0, dailyLimit - dailyUsed).toLocaleString()} remaining</span>
        <span>Resets at 00:00 UTC</span>
      </div>
    </div>

    <div class="quota-grid-2x2">
      <div class="quota-tile">
        <div class="quota-tile-head">${renderSvg("database", 14)}<span>Storage</span></div>
        <div class="quota-tile-val mono tabular">${quotaLimitDisplay}</div>
        <div class="quota-tile-sub">Cloud files &amp; persistent sandbox</div>
      </div>
      <div class="quota-tile">
        <div class="quota-tile-head">${renderSvg("settings-workspace", 14)}<span>Output buffer</span></div>
        <div class="quota-tile-val mono tabular">${bufferLimit}</div>
        <div class="quota-tile-sub">Max output per command</div>
      </div>
      <div class="quota-tile">
        <div class="quota-tile-head">${renderSvg("settings-quota", 14)}<span>Processes</span></div>
        <div class="quota-tile-val mono tabular">${pidsLimit}</div>
        <div class="quota-tile-sub">Max concurrent container PIDs</div>
      </div>
      <div class="quota-tile">
        <div class="quota-tile-head">${renderSvg("key", 14)}<span>Active API keys</span></div>
        <div class="quota-tile-val mono tabular">${(params.keys || []).length}</div>
        <div class="quota-tile-sub">Configured under this account</div>
      </div>
    </div>

    <div class="panel settings-panel">
      <h2 class="panel-title settings-section-title">Workspace capabilities</h2>
      <div class="rows">
        <div class="row settings-row">
          <div>
            <div class="row-title">Sandbox execution</div>
            <div class="row-desc">Isolated Linux container for builds, scripts, and git operations.</div>
          </div>
          <span class="badge${sandboxAllowed ? " success" : ""}">${sandboxAllowed ? "Enabled" : "Restricted"}</span>
        </div>
      </div>
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Appearance & alerts
  // ---------------------------------------------------------------------------

  const appearanceHtml = `
    ${pageHead("Appearance", "Theme mode and browser notifications.", "statusAppearance")}

    <div class="cs-section">
      <h2 class="cs-section-heading">General</h2>
      <div class="rows cs-rows">
        <div class="row settings-row">
          <div>
            <div class="row-title">Theme</div>
            <div class="row-desc">Match your system or pick light or dark mode.</div>
          </div>
          <div class="theme-segmented" role="group" aria-label="Theme mode">
            <button type="button" class="theme-seg-btn settings-theme-card" data-theme-mode="system" onclick="window.setThemeMode('system')" title="System theme" aria-label="System theme" aria-pressed="false">${renderSvg("monitor", 16)}</button>
            <button type="button" class="theme-seg-btn settings-theme-card" data-theme-mode="light" onclick="window.setThemeMode('light')" title="Light theme" aria-label="Light theme" aria-pressed="false">${renderSvg("sun", 16)}</button>
            <button type="button" class="theme-seg-btn settings-theme-card" data-theme-mode="dark" onclick="window.setThemeMode('dark')" title="Dark theme" aria-label="Dark theme" aria-pressed="false">${renderSvg("moon", 16)}</button>
          </div>
        </div>
      </div>
    </div>

    <div class="cs-section">
      <h2 class="cs-section-heading">Notifications</h2>
      <div class="rows cs-rows">
        <div class="row settings-row action-row">
          <div>
            <div class="row-title">Browser alerts <span id="browserNotifBadge" class="badge" style="margin-left:6px;">Off</span></div>
            <div class="row-desc">Alerts for sign-ins, keys, and account changes.</div>
          </div>
          <button type="button" id="browserNotifToggleBtn" class="btn friendly-zone-btn" onclick="window.krixNotifications && window.krixNotifications.toggle()">${renderSvg("settings-bell", 15)}<span>Enable</span></button>
        </div>
      </div>
    </div>
  `;


  // ---------------------------------------------------------------------------
  // Environment variables (Global — available to every key & sandbox by default)
  // ---------------------------------------------------------------------------

  const envRowsHtml = globalEnvVars.length > 0
    ? `<div class="env-vault-card">
        <div class="env-vault-head" aria-hidden="true">
          <span>Key</span>
          <span>Value</span>
          <span class="env-vault-head-actions">Actions</span>
        </div>
        <div class="env-vault-list">${globalEnvVars.map((v) => {
          const masked = maskEnvVal(v.value, v.secret !== false);
          const safeName = escapeHtml(v.name);
          const safeVal = escapeHtml(v.value);
          const safeNote = escapeHtml(v.note || "");
          return `
          <div class="env-vault-row" data-env-name="${safeName}">
            <div class="env-vault-key-col">
              <span class="env-vault-key mono">${safeName}</span>
              ${safeNote ? `<span class="env-vault-note">${safeNote}</span>` : ""}
            </div>
            <div class="env-vault-val-col">
              <code class="env-vault-val env-var-val mono" data-revealed="false" data-secret="${safeVal}" data-masked="${escapeHtml(masked)}">${escapeHtml(masked)}</code>
            </div>
            <div class="env-vault-actions">
              <button type="button" class="btn ghost icon sm" onclick="toggleEnvRowReveal(this)" title="Show value" aria-label="Show value for ${safeName}"><span class="env-reveal-icon">${renderSvg("eye", 14)}</span></button>
              <button type="button" class="btn ghost icon sm" onclick="copyEnvRowValue(this)" title="Copy value" aria-label="Copy value for ${safeName}">${renderSvg("copy", 14)}</button>
              <button type="button" class="btn ghost icon sm" onclick="editGlobalEnvVar(this)" data-name="${safeName}" data-value="${safeVal}" data-note="${safeNote}" data-secret="${v.secret !== false ? "true" : "false"}" title="Edit variable" aria-label="Edit ${safeName}">${renderSvg("edit", 14)}</button>
              <button type="button" class="btn ghost icon sm danger-icon" data-name="${safeName}" onclick="openDeleteEnvModal(this.dataset.name)" title="Delete variable" aria-label="Delete ${safeName}">${renderSvg("trash", 14)}</button>
            </div>
          </div>`;
        }).join("")}</div>
      </div>`
    : `<div class="env-vault-empty">
        <div class="env-empty-icon">${renderSvg("settings-env", 18)}</div>
        <div class="env-empty-title">No environment variables yet</div>
        <div class="env-empty-desc">Variables added above are encrypted at rest and injected into every sandbox shell.</div>
      </div>`;

  const envHtml = `
    ${pageHead("Environment variables", "Encrypted variables injected into every sandbox shell.", "statusEnv")}

    <div class="panel settings-panel" id="envEditorPanel">
      <div class="settings-panel-head" style="margin-bottom:16px;">
        <div>
          <h2 class="panel-title" id="envFormTitle">Add variable</h2>
          <p class="settings-sub">Stored encrypted and exposed in sandboxes as <code class="mono">$NAME</code>.</p>
        </div>
        <span class="badge tabular">${globalEnvVars.length} / 50</span>
      </div>

      <div class="env-editor-grid">
        <div class="field">
          <label for="envVarName">Key</label>
          <input type="text" id="envVarName" class="input mono" placeholder="Enter Your Environment Variable" maxlength="64" autocomplete="off" spellcheck="false" oninput="syncGlobalEnvDirty()">
        </div>
        <div class="field">
          <label for="envVarValue">Value</label>
          <div class="settings-secret-control">
            <input type="password" id="envVarValue" class="input mono" placeholder="Enter value" autocomplete="new-password" oninput="syncGlobalEnvDirty()">
            <button type="button" id="envVarMaskBtn" class="btn ghost icon" onclick="toggleEnvInputMask(this)" title="Show value" aria-label="Show value" aria-pressed="false">${renderSvg("eye", 15)}</button>
          </div>
        </div>
        <div class="field env-editor-full">
          <label for="envVarNote">Note <span style="color:var(--fg-3); font-weight:400;">(optional)</span></label>
          <input type="text" id="envVarNote" class="input" placeholder="Short description for this variable" maxlength="80" oninput="syncGlobalEnvDirty()">
        </div>
      </div>

      <div id="envEditorActionsBar" class="settings-actions-bar" hidden aria-hidden="true">
        <span class="settings-dirty-indicator"><span class="settings-dirty-dot"></span><span id="envDirtyLabel">Unsaved changes</span></span>
        <div class="settings-actions-btns">
          <button type="button" id="cancelEnvEditBtn" class="btn secondary" onclick="cancelGlobalEnvEdit()">Cancel</button>
          <button type="button" id="saveEnvVarBtn" class="btn primary" onclick="saveGlobalEnvVar()">Save variable</button>
        </div>
      </div>
    </div>

    <div class="panel settings-panel" style="overflow:visible;">
      <div class="settings-panel-head" style="margin-bottom:12px;">
        <div>
          <h2 class="panel-title">Configured variables</h2>
          <p class="settings-sub">Available across all workspaces by default.</p>
        </div>
      </div>
      ${envRowsHtml}
    </div>

    <div id="deleteEnvModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="deleteEnvTitle" onclick="if(event.target===this) closeDeleteEnvModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="deleteEnvTitle">Delete environment variable?</h3>
        <p class="modal-text">Remove <strong id="deleteEnvNameLabel" class="mono"></strong> from global sandbox variables? Any scripts relying on it will stop receiving this value.</p>
        <div class="modal-actions">
          <button type="button" class="btn" onclick="closeDeleteEnvModal()">Cancel</button>
          <button type="button" id="confirmDeleteEnvBtn" class="btn danger" onclick="confirmDeleteGlobalEnvVar()">Delete variable</button>
        </div>
      </div>
    </div>
  `;

  const shortcutsHtml = `
    ${pageHead("Keyboard shortcuts", "Navigate Krix and trigger commands faster from your keyboard.")}

    <div class="panel settings-panel">
      <div class="rows">
        <div class="row settings-row">
          <div>
            <div class="row-title">Single-key quick search</div>
            <div class="row-desc">Allow pressing <kbd class="krix-kbd krix-kbd-inline">/</kbd> outside text fields to jump straight into search.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="prefShortcutsQuickToggle" ${keyboardShortcuts ? "checked" : ""} onchange="updatePrefToggle('keyboardShortcuts', this.checked, 'krix-shortcuts')">
            <span class="switch-track"></span>
          </label>
        </div>
      </div>
    </div>

    <div class="kbd-group-card">
      <div class="kbd-group-head">Global navigation</div>
      <div class="kbd-list">
        <div class="kbd-row">
          <div class="kbd-info">
            <div class="kbd-title">Open command palette</div>
            <div class="kbd-desc">Search and jump to any page, tool, or setting.</div>
          </div>
          <div class="kbd-combo" aria-label="Ctrl plus K">
            <kbd class="krix-kbd" data-mod-key="true">Ctrl</kbd>
            <span class="kbd-sep">+</span>
            <kbd class="krix-kbd">K</kbd>
          </div>
        </div>
        <div class="kbd-row">
          <div class="kbd-info">
            <div class="kbd-title">Toggle navigation menu</div>
            <div class="kbd-desc">Show or collapse the main workspace drawer.</div>
          </div>
          <div class="kbd-combo" aria-label="Ctrl plus B">
            <kbd class="krix-kbd" data-mod-key="true">Ctrl</kbd>
            <span class="kbd-sep">+</span>
            <kbd class="krix-kbd">B</kbd>
          </div>
        </div>
        <div class="kbd-row">
          <div class="kbd-info">
            <div class="kbd-title">Quick search</div>
            <div class="kbd-desc">Open command search immediately with a single keystroke.</div>
          </div>
          <div class="kbd-combo" aria-label="Forward slash">
            <kbd class="krix-kbd">/</kbd>
          </div>
        </div>
      </div>
    </div>

    <div class="kbd-group-card">
      <div class="kbd-group-head">Command palette &amp; dialogs</div>
      <div class="kbd-list">
        <div class="kbd-row">
          <div class="kbd-info">
            <div class="kbd-title">Move selection</div>
            <div class="kbd-desc">Step up or down through matching results.</div>
          </div>
          <div class="kbd-combo" aria-label="Up or Down arrow">
            <kbd class="krix-kbd">&uarr;</kbd>
            <kbd class="krix-kbd">&darr;</kbd>
          </div>
        </div>
        <div class="kbd-row">
          <div class="kbd-info">
            <div class="kbd-title">Open highlighted item</div>
            <div class="kbd-desc">Navigate to the currently selected command or page.</div>
          </div>
          <div class="kbd-combo" aria-label="Enter">
            <kbd class="krix-kbd">Enter</kbd>
          </div>
        </div>
        <div class="kbd-row">
          <div class="kbd-info">
            <div class="kbd-title">Dismiss overlay</div>
            <div class="kbd-desc">Close the active modal, dropdown, or command palette.</div>
          </div>
          <div class="kbd-combo" aria-label="Escape">
            <kbd class="krix-kbd">Esc</kbd>
          </div>
        </div>
      </div>
    </div>

    <p class="kbd-footnote">Shortcuts pause automatically while your cursor is inside an input, textarea, or code editor.</p>
  `;

  const activeSection: SettingsSection = section === "hub" ? "account" : section;

  const sidebarNavGroups: Array<Array<{ id: SettingsSection; href: string; icon: string; label: string; keywords: string }>> = [
    [
      { id: "account", href: "/settings/account", icon: "user", label: "Account", keywords: "profile name email sign out delete" },
      { id: "quota", href: "/settings/quota", icon: "settings-quota", label: "Resource quota", keywords: "limits usage storage daily requests billing plan" },
    ],
    [
      { id: "appearance", href: "/settings/appearance", icon: "settings-appearance", label: "Appearance", keywords: "theme dark light system alerts notifications" },
      { id: "experience", href: "/settings/experience", icon: "settings-interface", label: "Interface", keywords: "layout density compact motion toast shortcuts pagination store view" },
      { id: "agent", href: "/settings/agent", icon: "mcp", label: "AI & MCP", keywords: "mcp protocol resources prompts discovery truncation response format timing images" },
      { id: "tools", href: "/settings/tools", icon: "settings-tools", label: "Tool permissions", keywords: "tools enable disable github render sandbox reset" },
      { id: "workspace", href: "/settings/workspace", icon: "settings-workspace", label: "Workspace", keywords: "sandbox cli timeout shell git author branch upload ttl" },
      { id: "git", href: "/settings/git", icon: "settings-git", label: "Git & GitHub", keywords: "pr draft commit squash merge branch clone depth dotfiles" },
      { id: "security", href: "/settings/security", icon: "settings-guardrails", label: "Security", keywords: "guardrails lockdown read only sanitize token isolation pat scope global lock" },
    ],
    [
      { id: "credentials", href: "/settings/credentials", icon: "key", label: "Credentials", keywords: "github pat render api key token host alias" },
      { id: "env", href: "/settings/env", icon: "settings-env", label: "Environment", keywords: "env vars secrets variables sandbox" },
      { id: "shortcuts", href: "/settings/shortcuts", icon: "settings-shortcuts", label: "Shortcuts", keywords: "keyboard hotkeys ctrl k search" },
    ],
  ];

  const sidebarNavHtml = sidebarNavGroups
    .map(
      (group, idx) => `
      ${idx > 0 ? '<div class="cs-nav-divider" role="separator"></div>' : ""}
      <div class="cs-nav-group">
        ${group
          .map(
            (item) => `
          <a href="${item.href}" class="cs-nav-item${activeSection === item.id ? " active" : ""}" data-cs-search="${escapeHtml((item.label + " " + item.keywords).toLowerCase())}" aria-current="${activeSection === item.id ? "page" : "false"}">
            <span class="cs-nav-icon">${renderSvg(item.icon, 16)}</span>
            <span class="cs-nav-label">${escapeHtml(item.label)}</span>
          </a>`,
          )
          .join("")}
      </div>`,
    )
    .join("");

  const bodyBySection: Record<SettingsSection, string> = {
    hub: accountHtml,
    account: accountHtml,
    credentials: credentialsHtml,
    env: envHtml,
    security: securityHtml,
    workspace: workspaceHtml,
    agent: agentHtml,
    git: gitHtml,
    experience: experienceHtml,
    tools: toolsHtml,
    quota: quotaHtml,
    appearance: appearanceHtml,
    shortcuts: shortcutsHtml,
  };

  const content = `
    <style>
      .settings-shell {
        max-width: 100%;
        margin: 0 auto;
        width: 100%;
      }
      .settings-page-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 18px;
      }
      .settings-saved-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
        font-weight: 500;
        color: var(--fg-2);
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-full);
        padding: 4px 10px;
        opacity: 0;
        transform: translateY(-2px);
        pointer-events: none;
        transition: opacity .18s ease, transform .18s ease;
        flex-shrink: 0;
      }
      .settings-saved-chip.is-visible {
        opacity: 1;
        transform: translateY(0);
      }

      .settings-panel {
        background: var(--bg-surface-0);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-xl);
        padding: 20px 22px;
        margin-bottom: 16px;
        transition: border-color .15s ease;
      }
      .settings-panel.danger {
        border-color: color-mix(in srgb, var(--error) 28%, var(--border-subtle));
      }
      .settings-danger-title { color: var(--error); margin-bottom: 6px; }
      .settings-section-title { margin-bottom: 6px; }
      .settings-panel-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
      }
      .settings-sub { font-size: 13px; color: var(--fg-3); margin: 3px 0 0; line-height: 1.45; }
      .settings-hint { font-size: 12px; color: var(--fg-3); line-height: 1.4; }
      .settings-divider { height: 1px; background: var(--border-subtle); margin: 16px 0; }
      .settings-form-stack { gap: 14px; }
      .env-editor-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .env-editor-full { grid-column: 1 / -1; }
      .env-editor-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-subtle); flex-wrap: wrap; }
      .env-mask-toggle { display: inline-flex; align-items: center; gap: 10px; font-size: 13px; color: var(--fg-2); cursor: pointer; user-select: none; }
      .env-item-main { min-width: 0; flex: 1; }
      .env-item-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .env-type-tag { font-size: 11px; color: var(--fg-3); background: var(--bg-surface-2); border: 1px solid var(--border-subtle); border-radius: var(--radius-full); padding: 1px 7px; }
      .env-var-val { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
      .env-item-actions { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }
      .env-rows-list, .env-item-row { overflow: visible !important; }
      .env-editor-btns { display: flex; align-items: center; gap: 8px; }
      .env-kebab-wrap { position: relative; flex-shrink: 0; }
      .env-kebab-menu {
        position: absolute;
        right: 0;
        top: calc(100% + 4px);
        min-width: 176px;
        padding: 4px;
        border-radius: var(--radius-lg);
        background: var(--bg-surface-1);
        border: 1px solid var(--border-medium);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.36);
        z-index: 50;
      }
      .env-kebab-menu[hidden] { display: none !important; }
      @media (max-width: 640px) {
        .env-editor-grid { grid-template-columns: 1fr; }
        .env-editor-footer { flex-direction: column; align-items: stretch; }
        .env-editor-btns { width: 100%; justify-content: flex-end; }
        .env-editor-btns .btn { flex: 1; justify-content: center; }
      }
      .settings-field-label { display: inline-flex; align-items: center; gap: 7px; }
      .tabular { font-variant-numeric: tabular-nums; }

      /* Dirty-state Save/Cancel bar: hidden until edited */
      .settings-actions-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-top: 16px;
        padding-top: 14px;
        border-top: 1px solid var(--border-subtle);
        animation: settingsBarIn .16s ease;
      }
      .settings-actions-bar[hidden] { display: none !important; }
      .settings-actions-btns { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
      .settings-dirty-indicator {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 12.5px;
        color: var(--fg-2);
        font-weight: 500;
      }
      .settings-dirty-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--accent);
        flex-shrink: 0;
      }
      @keyframes settingsBarIn {
        from { opacity: 0; transform: translateY(4px); }
        to { opacity: 1; transform: translateY(0); }
      }

      /* Profile hero card */
      .settings-profile-card {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 16px 18px;
        background: var(--bg-surface-0);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-xl);
        text-decoration: none;
        color: var(--fg);
        margin-bottom: 20px;
        transition: background .14s ease, border-color .14s ease;
      }
      .settings-profile-card:hover {
        background: var(--bg-surface-2);
        border-color: var(--border-medium);
      }
      .settings-profile-card:hover .settings-nav-chevron { transform: translateX(2px); }
      .settings-profile-card:focus-visible,
      .settings-nav-tile:focus-visible,
      .settings-theme-card:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .settings-account-hero { display: flex; align-items: center; gap: 16px; }
      .settings-hero-name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .settings-hero-name { font-size: 17px !important; }
      .settings-role-badge { font-variant-numeric: tabular-nums; flex-shrink: 0; }
      .settings-sync-note {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
        color: var(--fg-3);
        margin-top: 5px;
      }
      .settings-avatar {
        border-radius: 50%;
        overflow: hidden;
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 600;
        color: var(--fg-2);
        flex-shrink: 0;
        transition: box-shadow .14s ease;
      }
      .settings-avatar.has-ring {
        box-shadow: 0 0 0 2px var(--bg-surface-0), 0 0 0 3px var(--border-subtle);
      }
      .settings-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .settings-profile-body { flex: 1; min-width: 0; }
      .settings-profile-name {
        font-size: 15px;
        font-weight: 600;
        color: var(--fg);
        line-height: 1.3;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .settings-profile-meta {
        font-size: 13px;
        color: var(--fg-3);
        margin-top: 2px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      /* Hub groups & tiles */
      .settings-group-label {
        font-size: 11.5px;
        font-weight: 600;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        color: var(--fg-3);
        padding: 0 4px;
        margin: 0 0 8px;
      }
      .settings-tile-group {
        background: var(--bg-surface-0);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-xl);
        overflow: hidden;
        margin-bottom: 20px;
      }
      .settings-nav-tile {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 13px 16px;
        min-height: 60px;
        text-decoration: none;
        color: var(--fg);
        border-bottom: 1px solid var(--border-subtle);
        transition: background .12s ease;
      }
      .settings-nav-tile:last-child { border-bottom: none; }
      .settings-nav-tile:hover { background: var(--bg-surface-2); }
      .settings-nav-tile:hover .settings-nav-icon {
        border-color: var(--border-medium);
        color: var(--fg);
      }
      .settings-nav-tile:hover .settings-nav-chevron {
        color: var(--fg-2);
        transform: translateX(2px);
      }
      .settings-nav-icon {
        width: 36px;
        height: 36px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--fg-2);
        transition: border-color .14s ease, color .14s ease, background .14s ease;
      }
      .settings-nav-icon.tone-gemini {
        color: var(--accent);
        background: color-mix(in srgb, var(--accent) 10%, var(--bg-surface-2));
        border-color: color-mix(in srgb, var(--accent) 22%, var(--border-subtle));
      }
      .settings-nav-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .settings-nav-title { font-size: 14px; font-weight: 500; color: var(--fg); line-height: 1.3; }
      .settings-nav-desc {
        font-size: 12.5px;
        color: var(--fg-3);
        line-height: 1.35;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .settings-tile-pill {
        font-size: 11.5px;
        font-weight: 500;
        color: var(--fg-2);
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-full);
        padding: 2px 8px;
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
      }
      .settings-nav-chevron {
        color: var(--fg-3);
        flex-shrink: 0;
        display: inline-flex;
        transition: transform .14s ease, color .14s ease;
      }

      /* Gemini MCP badge */
      .settings-gemini-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 500;
        color: var(--accent);
        background: color-mix(in srgb, var(--accent) 10%, var(--bg-surface-2));
        border: 1px solid color-mix(in srgb, var(--accent) 24%, var(--border-subtle));
        border-radius: var(--radius-full);
        padding: 2px 9px;
      }

      /* Rows & custom select */
      .settings-row {
        gap: 16px;
        padding: 13px 6px;
        margin: 0 -6px;
        border-radius: var(--radius-md);
        transition: background .12s ease;
        min-height: 52px;
      }
      .settings-row:hover { background: color-mix(in srgb, var(--bg-surface-2) 55%, transparent); }
      .settings-panel .rows > .settings-row:first-child { padding-top: 10px; }
      .settings-panel .rows > .settings-row:last-child { padding-bottom: 10px; }
      .settings-select-wrap { position: relative; flex-shrink: 0; }
      .settings-select-wrap::after {
        content: "";
        position: absolute;
        right: 11px;
        top: 50%;
        width: 6px;
        height: 6px;
        border-right: 1.5px solid var(--fg-3);
        border-bottom: 1.5px solid var(--fg-3);
        transform: translateY(-65%) rotate(45deg);
        pointer-events: none;
      }
      .settings-select {
        appearance: none;
        -webkit-appearance: none;
        width: auto;
        min-width: 128px;
        padding-right: 28px;
        cursor: pointer;
        font-variant-numeric: tabular-nums;
      }
      .settings-secret-control { display: flex; align-items: center; gap: 6px; }
      .settings-secret-control .input { flex: 1; min-width: 0; }
      .settings-secret-control .btn.icon { flex-shrink: 0; width: 38px; height: 38px; }
      .env-reveal-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .settings-actions-btns .btn { min-width: 112px; justify-content: center; }

      /* Appearance theme cards */
      .settings-theme-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;
      }
      .settings-theme-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 16px 12px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-1);
        color: var(--fg-2);
        cursor: pointer;
        font: inherit;
        transition: background .14s ease, border-color .14s ease, color .14s ease;
      }
      .settings-theme-card:hover {
        background: var(--bg-surface-2);
        border-color: var(--border-medium);
        color: var(--fg);
      }
      .settings-theme-card.active,
      .settings-theme-card[aria-pressed="true"] {
        border-color: var(--accent);
        background: color-mix(in srgb, var(--accent) 8%, var(--bg-surface-0));
        color: var(--fg);
      }
      .settings-theme-icon { display: inline-flex; align-items: center; justify-content: center; }
      .settings-theme-label { font-size: 13px; font-weight: 500; }

      /* Quota cards */
      .settings-quota-grid { margin-bottom: 16px; }
      .settings-quota-grid .stat-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      /* Tools toolbar & list */
      .settings-tools-toolbar {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 12px;
      }
      .settings-tools-search { flex: 1; min-width: 0; max-width: none; }
      .settings-pill-scroll {
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
        padding-bottom: 2px;
      }
      .settings-pill-scroll::-webkit-scrollbar { display: none; }
      .settings-pill-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
      .settings-pill-dot.on { background: #22c55e; }
      .settings-tile-pill { display: inline-flex; align-items: center; gap: 6px; }
      .settings-theme-preview {
        width: 100%;
        height: 44px;
        border-radius: var(--radius-md);
        border: 1px solid var(--border-subtle);
        padding: 7px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        overflow: hidden;
        box-sizing: border-box;
      }
      .settings-theme-preview span { display: block; height: 5px; border-radius: 99px; }
      .settings-theme-preview span:first-child { width: 58%; }
      .settings-theme-preview span:last-child { width: 84%; opacity: 0.55; }
      .preview-light { background: #faf9f5; }
      .preview-light span { background: #141413; }
      .preview-dark { background: #262624; }
      .preview-dark span { background: #dedcd1; }
      .preview-system { background: linear-gradient(135deg, #faf9f5 50%, #262624 50%); }
      .preview-system span:first-child { background: #c6613f; }
      .preview-system span:last-child { background: #8a8880; }
      .settings-theme-meta { display: inline-flex; align-items: center; gap: 6px; }
      .settings-nav-tile:active { background: var(--bg-surface-3); }
      .settings-tools-grid {
        display: flex;
        flex-direction: column;
        margin-top: 12px;
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-lg);
        overflow: hidden;
        background: var(--bg-surface-1);
      }
      .settings-tool-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 14px;
        border-bottom: 1px solid var(--border-subtle);
        background: var(--bg-surface-0);
        transition: background .12s ease;
      }
      .settings-tool-row:hover { background: color-mix(in srgb, var(--bg-surface-2) 55%, var(--bg-surface-0)); }
      .settings-tool-row:last-child { border-bottom: 0; }
      .settings-tool-row.tool-blocked { opacity: 0.68; }
      .settings-empty {
        text-align: center;
        font-size: 13px;
        color: var(--fg-3);
        padding: 28px 12px;
      }

      @media (max-width: 640px) {
        .settings-panel { padding: 16px; }
        .settings-account-hero { gap: 14px; }
        .settings-row { padding: 12px 4px; margin: 0 -4px; }
        .settings-select { min-width: 112px; }
        .settings-actions-bar {
          flex-direction: column;
          align-items: stretch;
          gap: 10px;
        }
        .settings-actions-btns {
          display: grid;
          grid-template-columns: 1fr 1fr;
          width: 100%;
        }
        .settings-actions-btns .btn { justify-content: center; }
        .settings-theme-grid { gap: 8px; }
        .settings-theme-card { padding: 14px 8px; }
      }

      @media (prefers-reduced-motion: reduce) {
        .settings-saved-chip,
        .settings-actions-bar,
        .settings-nav-tile,
        .settings-nav-chevron,
        .settings-nav-icon,
        .settings-profile-card,
        .settings-row,
        .settings-theme-card,
        .settings-tool-row {
          transition: none !important;
          animation: none !important;
        }
      }

      /* Environment variables UI */
      .env-form-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }
      .env-form-span { grid-column: 1 / -1; }
      .env-form-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-top: 14px;
        padding-top: 12px;
        border-top: 1px solid var(--border-subtle);
      }
      .env-mask-check {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-size: 13px;
        color: var(--fg-secondary);
        cursor: pointer;
        user-select: none;
      }
      .env-mask-check input { accent-color: var(--accent); width: 15px; height: 15px; }
      .env-list {
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-lg);
        overflow: hidden;
        background: var(--bg-surface-1);
      }
      .env-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 14px;
        border-bottom: 1px solid var(--border-subtle);
        transition: background .12s ease;
      }
      .env-row:last-child { border-bottom: none; }
      .env-row:hover { background: var(--bg-surface-2); }
      .env-row-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
      .env-row-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
      .env-var-key {
        font-family: var(--font-mono);
        font-size: 13px;
        font-weight: 600;
        color: var(--fg-primary);
      }
      .env-scope-pill {
        font-size: 11px;
        font-weight: 500;
        padding: 2px 7px;
        border-radius: 999px;
        border: 1px solid var(--border-subtle);
        color: var(--fg-muted);
        background: var(--bg-surface-2);
      }
      .env-scope-pill.global {
        color: var(--accent);
        border-color: color-mix(in srgb, var(--accent) 32%, var(--border-subtle));
        background: color-mix(in srgb, var(--accent) 10%, transparent);
      }
      .env-var-val {
        font-size: 12.5px;
        color: var(--fg-secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .env-var-note { font-size: 12px; color: var(--fg-muted); }
      .env-row-actions { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }
      .env-row-actions .danger-icon:hover { color: var(--danger, #e5484d); }
      .env-empty {
        padding: 28px 18px;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
      }
      .env-empty-icon {
        width: 40px; height: 40px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        display: flex; align-items: center; justify-content: center;
        color: var(--fg-muted);
        margin-bottom: 4px;
      }
      .env-empty-title { font-size: 14px; font-weight: 600; color: var(--fg-primary); }
      .env-empty-desc { font-size: 12.5px; color: var(--fg-muted); max-width: 420px; line-height: 1.5; }
      .env-tip-panel { background: var(--bg-surface-2); }
      .env-tip-title { font-size: 13px; font-weight: 600; color: var(--fg-primary); }
      .env-code-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }
      .env-code-row span {
        font-size: 12px;
        padding: 4px 9px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-1);
        border: 1px solid var(--border-subtle);
        color: var(--fg-secondary);
      }
      @media (max-width: 640px) {
        .env-form-grid { grid-template-columns: 1fr; }
        .env-form-footer { flex-direction: column; align-items: stretch; }
        .env-row { flex-direction: column; align-items: stretch; gap: 8px; }
        .env-row-actions { justify-content: flex-end; }
      }

      .desc-mobile { display: none; }
      .desc-desktop { display: inline; }
      @media (max-width: 640px) {
        .desc-desktop { display: none; }
        .desc-mobile { display: inline; }
      }
      .settings-nav-tile, .settings-profile-card, .settings-row, .settings-theme-card { -webkit-tap-highlight-color: transparent; }
      @media (hover: none) {
        .settings-nav-tile:hover, .settings-profile-card:hover { background: inherit !important; }
      }
      .row.settings-row { display: flex !important; flex-direction: row !important; flex-wrap: nowrap !important; align-items: center !important; justify-content: space-between !important; gap: 16px !important; }
      .row.settings-row > div:first-child { flex: 1 1 auto !important; min-width: 0 !important; }
      .row.settings-row > .switch, .row.settings-row > .btn, .row.settings-row > .badge, .row.settings-row > .settings-select-wrap, .row.settings-row > .krix-custom-dropdown, .row.settings-row > .cluster, .row.settings-row > kbd, .row.settings-row > .env-kebab-wrap { flex-shrink: 0 !important; }
      @media (max-width: 640px) {
        .row.settings-row.action-row,
        .row.settings-row:has(.danger-zone-btn, .friendly-zone-btn, .krix-custom-dropdown) {
          flex-direction: column !important;
          align-items: stretch !important;
          gap: 12px !important;
        }
        .row.settings-row.action-row > .btn,
        .row.settings-row:has(.danger-zone-btn, .friendly-zone-btn) > .btn,
        .row.settings-row:has(.krix-custom-dropdown) > .krix-custom-dropdown {
          width: 100% !important;
          min-width: 0 !important;
        }
      }
      .settings-select-wrap { width: auto !important; min-width: 120px; }
      .settings-gemini-badge { background: var(--bg-surface-2) !important; color: var(--fg-2) !important; border-color: var(--border-subtle) !important; }
      .krix-kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 26px; height: 26px; padding: 0 7px; font-family: var(--font-mono); font-size: 12px; font-weight: 500; color: var(--fg); background: var(--bg-surface-2); border: 1px solid var(--border-medium); border-bottom-width: 2px; border-radius: 6px; }

    </style>

    <style>
      /* Claude-style centered Settings dialog (not full-screen on desktop or mobile) */
      body[data-tab="settings"] .page {
        padding-top: 12px !important;
        padding-bottom: 24px !important;
        max-width: 100% !important;
      }
      .cs-stage {
        display: flex;
        align-items: flex-start;
        justify-content: center;
        width: 100%;
        padding: 12px 16px 24px;
        box-sizing: border-box;
      }
      .cs-dialog {
        width: 100%;
        max-width: 900px;
        height: min(690px, calc(100dvh - 104px));
        min-height: 520px;
        background: var(--bg-surface-0);
        border: 1px solid var(--border-subtle);
        border-radius: 14px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.42), 0 0 0 1px rgba(255, 255, 255, 0.03) inset;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .cs-header {
        height: 52px;
        min-height: 52px;
        padding: 0 14px 0 20px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        border-bottom: 1px solid var(--border-subtle);
        background: var(--bg-surface-0);
      }
      .cs-header-title {
        font-size: 14.5px;
        font-weight: 600;
        color: var(--fg);
        letter-spacing: -0.01em;
        margin: 0;
      }
      .cs-header-right {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .cs-close-btn {
        width: 30px;
        height: 30px;
        border-radius: 8px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--fg-3);
        text-decoration: none;
        transition: background .12s ease, color .12s ease;
      }
      .cs-close-btn:hover {
        background: var(--bg-surface-2);
        color: var(--fg);
      }
      .cs-body {
        flex: 1;
        min-height: 0;
        display: flex;
        overflow: hidden;
      }
      .cs-sidebar {
        width: 232px;
        min-width: 232px;
        border-right: 1px solid var(--border-subtle);
        padding: 12px 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        background: var(--bg-surface-0);
        overflow: hidden;
      }
      .cs-search-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }
      .cs-search-wrap svg {
        position: absolute;
        left: 10px;
        color: var(--fg-3);
        pointer-events: none;
      }
      .cs-search-input {
        width: 100%;
        height: 34px;
        padding: 0 10px 0 32px;
        border-radius: 8px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-1);
        color: var(--fg);
        font-size: 13px;
        font-family: inherit;
        outline: none;
        transition: border-color .14s ease, background .14s ease;
      }
      .cs-search-input::placeholder { color: var(--fg-3); }
      .cs-search-input:focus {
        border-color: var(--border-medium);
        background: var(--bg-surface-2);
      }
      .cs-nav-scroll {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding-right: 2px;
        scrollbar-width: thin;
      }
      .cs-nav-group {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .cs-nav-divider {
        height: 1px;
        background: var(--border-subtle);
        margin: 8px 6px;
      }
      .cs-nav-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 7.5px 10px;
        border-radius: 8px;
        text-decoration: none;
        color: var(--fg-2);
        font-size: 13.5px;
        font-weight: 450;
        line-height: 1.3;
        transition: background .12s ease, color .12s ease;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .cs-nav-item:hover {
        background: color-mix(in srgb, var(--bg-surface-2) 65%, transparent);
        color: var(--fg);
      }
      .cs-nav-item.active {
        background: var(--bg-surface-2);
        color: var(--fg);
        font-weight: 500;
      }
      .cs-nav-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 18px;
        height: 18px;
        flex-shrink: 0;
        color: var(--fg-3);
      }
      .cs-nav-item.active .cs-nav-icon,
      .cs-nav-item:hover .cs-nav-icon { color: var(--fg); }
      .cs-sidebar-foot {
        padding-top: 8px;
        border-top: 1px solid var(--border-subtle);
      }
      .cs-ext-link {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 7px 10px;
        border-radius: 8px;
        text-decoration: none;
        font-size: 13px;
        color: var(--fg-2);
        transition: background .12s ease, color .12s ease;
      }
      .cs-ext-link:hover {
        background: var(--bg-surface-2);
        color: var(--fg);
      }
      .cs-content {
        flex: 1;
        min-width: 0;
        overflow-y: auto;
        padding: 22px 28px 32px;
        background: var(--bg-surface-0);
      }
      .cs-content .settings-page-head {
        margin-bottom: 18px;
      }
      .cs-content .page-title {
        font-size: 16px;
        font-weight: 600;
        letter-spacing: -0.015em;
        margin: 0;
      }
      .cs-content .page-sub {
        font-size: 13px;
        color: var(--fg-3);
        margin: 3px 0 0;
      }
      /* Flatten nested panels inside Claude dialog into clean hairline sections */
      .cs-content .settings-panel {
        background: transparent;
        border: none;
        border-radius: 0;
        padding: 0 0 20px;
        margin-bottom: 20px;
        border-bottom: 1px solid var(--border-subtle);
      }
      .cs-content .settings-panel:last-child {
        border-bottom: none;
        margin-bottom: 0;
        padding-bottom: 0;
      }
      .cs-content .settings-panel.danger {
        background: color-mix(in srgb, var(--error) 4%, var(--bg-surface-1));
        border: 1px solid color-mix(in srgb, var(--error) 24%, var(--border-subtle));
        border-radius: 10px;
        padding: 16px 18px;
        margin-top: 8px;
      }
      .cs-section {
        margin-bottom: 24px;
      }
      .cs-section:last-child { margin-bottom: 0; }
      .cs-section-heading,
      .cs-content .panel-title {
        font-size: 13.5px;
        font-weight: 600;
        color: var(--fg);
        margin: 0 0 8px;
      }
      .cs-content .rows > .settings-row {
        border-bottom: 1px solid var(--border-subtle);
        border-radius: 0;
        margin: 0;
        padding: 13px 0;
      }
      .cs-content .rows > .settings-row:last-child { border-bottom: none; }
      .cs-content .rows > .settings-row:hover { background: transparent; }

      /* Claude-style 3-icon segmented Theme switcher */
      .theme-segmented {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 3px;
        border-radius: 9px;
        background: var(--bg-surface-1);
        border: 1px solid var(--border-subtle);
        flex-shrink: 0;
      }
      .theme-seg-btn {
        width: 34px;
        height: 28px;
        padding: 0;
        border: 1px solid transparent;
        border-radius: 6px;
        background: transparent;
        color: var(--fg-3);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background .14s ease, color .14s ease, border-color .14s ease;
      }
      .theme-seg-btn:hover {
        color: var(--fg);
        background: color-mix(in srgb, var(--bg-surface-2) 60%, transparent);
      }
      .theme-seg-btn.active,
      .theme-seg-btn[aria-pressed="true"] {
        background: var(--bg-surface-3);
        border-color: var(--border-medium);
        color: var(--fg);
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
      }

      /* Redesigned Configured Variables container */
      .env-vault-card {
        border: 1px solid var(--border-subtle);
        border-radius: 10px;
        background: var(--bg-surface-1);
        overflow: hidden;
      }
      .env-vault-head {
        display: grid;
        grid-template-columns: minmax(140px, 1.1fr) minmax(130px, 1.2fr) auto;
        gap: 12px;
        padding: 9px 14px;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--fg-3);
        background: var(--bg-surface-2);
        border-bottom: 1px solid var(--border-subtle);
      }
      .env-vault-head-actions { text-align: right; min-width: 120px; }
      .env-vault-list { display: flex; flex-direction: column; }
      .env-vault-row {
        display: grid;
        grid-template-columns: minmax(140px, 1.1fr) minmax(130px, 1.2fr) auto;
        align-items: center;
        gap: 12px;
        padding: 11px 14px;
        border-bottom: 1px solid var(--border-subtle);
        transition: background .12s ease;
      }
      .env-vault-row:last-child { border-bottom: none; }
      .env-vault-row:hover { background: color-mix(in srgb, var(--bg-surface-2) 45%, transparent); }
      .env-vault-key-col { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .env-vault-key {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--fg);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .env-vault-note {
        font-size: 11.5px;
        color: var(--fg-3);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .env-vault-val-col { min-width: 0; display: flex; align-items: center; }
      .env-vault-val {
        display: inline-block;
        max-width: 100%;
        font-size: 12px;
        color: var(--fg-2);
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        border-radius: 6px;
        padding: 3px 8px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .env-vault-actions {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        gap: 2px;
        flex-shrink: 0;
        min-width: 120px;
      }
      .env-vault-actions .btn.icon.sm {
        width: 28px;
        height: 28px;
        padding: 0;
        border-radius: 6px;
      }
      .env-vault-actions .danger-icon:hover { color: var(--error); }
      .env-vault-empty {
        border: 1px dashed var(--border-subtle);
        border-radius: 10px;
        background: var(--bg-surface-1);
        padding: 28px 18px;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
      }

      /* Redesigned Account Profile rows (Claude-style horizontal controls) */
      .cs-profile-rows .cs-profile-row {
        gap: 16px;
        padding: 14px 0;
      }
      .cs-profile-avatar-cell {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        flex-shrink: 0;
      }
      .cs-inline-input {
        width: 240px;
        max-width: 100%;
        height: 36px;
        padding: 0 12px;
        font-size: 13px;
        border-radius: 8px;
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        color: var(--text-primary);
        flex-shrink: 0;
      }
      .cs-inline-input:focus {
        border-color: var(--border-focus);
        outline: none;
      }
      .cs-readonly-input {
        color: var(--text-secondary);
        background: var(--bg-surface-1);
        cursor: default;
        opacity: 0.9;
      }

      /* Redesigned Resource Quota meter & 2x2 tiles */
      .quota-meter-card {
        padding: 18px 20px !important;
      }
      .quota-meter-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 14px;
      }
      .quota-meter-eyebrow {
        font-size: 12px;
        font-weight: 500;
        color: var(--text-secondary);
        margin-bottom: 4px;
      }
      .quota-meter-figures {
        display: flex;
        align-items: baseline;
        gap: 6px;
        line-height: 1.1;
      }
      .quota-meter-used {
        font-size: 24px;
        font-weight: 600;
        color: var(--text-primary);
        letter-spacing: -0.02em;
      }
      .quota-meter-sep {
        font-size: 15px;
        color: var(--text-muted);
      }
      .quota-meter-total {
        font-size: 15px;
        font-weight: 500;
        color: var(--text-secondary);
      }
      .quota-meter-track {
        width: 100%;
        height: 7px;
        border-radius: 999px;
        background: var(--bg-surface-3);
        overflow: hidden;
      }
      .quota-meter-fill {
        display: block;
        height: 100%;
        border-radius: 999px;
        background: var(--text-primary);
        transition: width 0.25s ease;
      }
      .quota-meter-fill.is-warn { background: #e5a93c; }
      .quota-meter-fill.is-danger { background: var(--error); }
      .quota-meter-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-top: 10px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .quota-grid-2x2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
        margin-bottom: 16px;
      }
      .quota-tile {
        border: 1px solid var(--border-subtle);
        border-radius: 10px;
        background: var(--bg-surface-1);
        padding: 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .quota-tile-head {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 500;
        color: var(--text-secondary);
      }
      .quota-tile-val {
        font-size: 18px;
        font-weight: 600;
        color: var(--text-primary);
        letter-spacing: -0.01em;
      }
      .quota-tile-sub {
        font-size: 11.5px;
        color: var(--text-muted);
      }

      /* Redesigned Keyboard Shortcuts cards & tactile keycaps */
      .kbd-group-card {
        border: 1px solid var(--border-subtle);
        border-radius: 10px;
        background: var(--bg-surface-1);
        overflow: hidden;
        margin-bottom: 14px;
      }
      .kbd-group-head {
        padding: 10px 16px;
        font-size: 11.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted);
        background: var(--bg-surface-2);
        border-bottom: 1px solid var(--border-subtle);
      }
      .kbd-list {
        display: flex;
        flex-direction: column;
      }
      .kbd-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 13px 16px;
        border-bottom: 1px solid var(--border-subtle);
      }
      .kbd-row:last-child { border-bottom: none; }
      .kbd-info { min-width: 0; }
      .kbd-title {
        font-size: 13.5px;
        font-weight: 500;
        color: var(--text-primary);
        line-height: 1.3;
      }
      .kbd-desc {
        font-size: 12px;
        color: var(--text-secondary);
        margin-top: 2px;
        line-height: 1.4;
      }
      .kbd-combo {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .kbd-sep {
        font-size: 11px;
        color: var(--text-muted);
        font-weight: 500;
      }
      .krix-kbd {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 26px;
        height: 25px;
        padding: 0 7px;
        border-radius: 6px;
        border: 1px solid var(--border-default);
        border-bottom-width: 2px;
        background: var(--bg-surface-2);
        color: var(--text-primary);
        font-family: var(--font-mono);
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
      }
      .krix-kbd-inline {
        min-width: 20px;
        height: 20px;
        padding: 0 5px;
        font-size: 11px;
        vertical-align: middle;
        margin: 0 2px;
      }
      .kbd-footnote {
        font-size: 12px;
        color: var(--text-muted);
        margin: 2px 2px 0;
        line-height: 1.5;
      }

      /* Mobile: still a contained centered modal card (NOT full-screen) */
      @media (max-width: 768px) {
        .cs-stage { padding: 10px 10px 20px; }
        .cs-dialog {
          max-width: 100%;
          height: auto;
          max-height: calc(100dvh - 82px);
          min-height: 0;
          border-radius: 14px;
        }
        .cs-body {
          flex-direction: column;
        }
        .cs-sidebar {
          width: 100%;
          min-width: 0;
          border-right: none;
          border-bottom: 1px solid var(--border-subtle);
          padding: 10px 12px;
          gap: 8px;
          flex-shrink: 0;
        }
        .cs-nav-scroll {
          display: flex;
          flex-direction: row;
          align-items: center;
          gap: 4px;
          overflow-x: auto;
          overflow-y: hidden;
          scrollbar-width: none;
          padding-bottom: 2px;
        }
        .cs-nav-scroll::-webkit-scrollbar { display: none; }
        .cs-nav-group { flex-direction: row; gap: 4px; }
        .cs-nav-divider { width: 1px; height: 18px; margin: 0 4px; flex-shrink: 0; }
        .cs-nav-item { padding: 6px 10px; font-size: 12.5px; flex-shrink: 0; }
        .cs-sidebar-foot { display: none; }
        .cs-content {
          padding: 16px 16px 24px;
          max-height: calc(100dvh - 235px);
        }
        .env-vault-head { display: none; }
        .env-vault-row {
          grid-template-columns: 1fr;
          gap: 8px;
        }
        .env-vault-actions { justify-content: flex-start; min-width: 0; }
        .cs-profile-rows .cs-profile-row { flex-direction: column; align-items: stretch; gap: 8px; }
        .cs-inline-input { width: 100%; }
        .quota-grid-2x2 { grid-template-columns: 1fr; }
        .quota-meter-foot { flex-direction: column; align-items: flex-start; gap: 3px; }
        .kbd-row { flex-direction: column; align-items: flex-start; gap: 8px; }
      }
    </style>

    <div class="cs-stage">
      <div class="cs-dialog" role="region" aria-label="Settings">
        <div class="cs-header">
          <h1 class="cs-header-title">Settings</h1>
          <div class="cs-header-right">
            <span id="csGlobalSavedChip" class="settings-saved-chip" aria-live="polite">${renderSvg("check", 13)}<span>Saved</span></span>
            <a href="/" class="cs-close-btn" title="Close settings" aria-label="Close settings">${renderSvg("x", 18)}</a>
          </div>
        </div>
        <div class="cs-body">
          <aside class="cs-sidebar" aria-label="Settings navigation">
            <div class="cs-search-wrap">
              ${renderSvg("search", 14)}
              <input type="search" id="settingsSidebarSearch" class="cs-search-input" placeholder="Search" aria-label="Search settings" oninput="filterSettingsSidebar(this.value)" autocomplete="off" spellcheck="false">
            </div>
            <nav class="cs-nav-scroll" id="settingsSidebarNav">
              ${sidebarNavHtml}
            </nav>
            <div class="cs-sidebar-foot">
              <a href="/api" class="cs-ext-link"><span>API keys</span>${renderSvg("external-link", 14)}</a>
            </div>
          </aside>
          <div class="cs-content settings-shell">
            ${bodyBySection[activeSection]}
          </div>
        </div>
      </div>
    </div>

    <div id="resetToolsModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="resetToolsTitle" onclick="if(event.target===this) closeResetToolsModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="resetToolsTitle">Reset tool permissions?</h3>
        <p class="modal-text">All custom tool overrides will be cleared back to default.</p>
        <div class="modal-actions">
          <button type="button" class="btn" onclick="closeResetToolsModal()">Cancel</button>
          <button type="button" id="confirmResetToolsBtn" class="btn danger" onclick="submitResetToolDefaults()">Reset</button>
        </div>
      </div>
    </div>

    <div id="deleteAccountModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="deleteAccountTitle" onclick="if(event.target===this) closeDeleteAccountModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="deleteAccountTitle">Delete account?</h3>
        <p class="modal-text">Your account, keys, and files will be scheduled for deletion after 30 days.</p>
        <div class="modal-body">
          <div class="field">
            <label for="deleteAccountConfirmInput">Type <strong>DELETE</strong> to confirm</label>
            <input type="text" id="deleteAccountConfirmInput" class="input mono" placeholder="DELETE" autocomplete="off">
          </div>
        </div>
        <div class="modal-actions" style="margin-top:0;">
          <button type="button" class="btn" onclick="closeDeleteAccountModal()">Cancel</button>
          <button type="button" id="confirmDeleteAccountBtn" class="btn danger" onclick="submitDeleteAccount()">Delete</button>
        </div>
      </div>
    </div>

    <script>
      const activeKeyId = ${JSON.stringify(currentKeyId)};
      let currentSettingsCategory = 'All';
      let currentSettingsToolsPage = 1;
      function getDevicePageSizePresets() {
        const w = window.innerWidth;
        if (w <= 640) return { device: 'mobile', def: 10, options: [6, 10, 15, 20] };
        if (w <= 1024) return { device: 'tablet', def: 18, options: [12, 18, 24, 36] };
        return { device: 'desktop', def: 24, options: [16, 24, 36, 48] };
      }
      function getSettingsToolsPageSize() {
        const saved = Number(localStorage.getItem('krix-page-size') || 0);
        const preset = getDevicePageSizePresets();
        if (saved >= 5 && saved <= 100) return saved;
        return preset.def;
      }
      function syncDevicePageSizeDropdown() { /* handled cleanly by renderCustomDropdown */ }
      function togglePlainFieldEdit(inputId) {
        const input = document.getElementById(inputId);
        if (!input) return;
        input.readOnly = false;
        input.removeAttribute('readonly');
        input.tabIndex = 0;
        input.dataset.editing = 'true';
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }

      const LOCK_SVG = '${renderSvg("lock", 15)}';
      const UNLOCK_SVG = '${renderSvg("unlock", 15)}';

      // Dirty-state tracker: Save/Cancel bars remain hidden until a field differs from baseline
      const dirtyForms = new Map();
      let savedChipTimer = null;

      function flashSavedChip() {
        const chip = document.querySelector('.settings-saved-chip');
        if (!chip) return;
        chip.classList.add('is-visible');
        if (savedChipTimer) clearTimeout(savedChipTimer);
        savedChipTimer = setTimeout(() => chip.classList.remove('is-visible'), 2000);
      }

      function setBarVisible(barId, show) {
        const bar = document.getElementById(barId);
        if (!bar) return;
        bar.hidden = !show;
        bar.setAttribute('aria-hidden', show ? 'false' : 'true');
      }

      function updateDirtyState(key) {
        const entry = dirtyForms.get(key);
        if (!entry) return;
        const isDirty = entry.ids.some(id => {
          const el = document.getElementById(id);
          if (!el) return false;
          return el.value !== (el.dataset.initial || '');
        });
        entry.dirty = isDirty;
        setBarVisible(entry.barId, isDirty);
      }

      function registerDirtyForm(key, barId, ids) {
        const existing = ids.filter(id => document.getElementById(id));
        if (!existing.length) return;
        dirtyForms.set(key, { barId, ids: existing, dirty: false });
        existing.forEach(id => {
          const el = document.getElementById(id);
          el.addEventListener('input', () => updateDirtyState(key));
          el.addEventListener('change', () => updateDirtyState(key));
        });
        setBarVisible(barId, false);
      }

      function commitDirtyForm(key) {
        const entry = dirtyForms.get(key);
        if (!entry) return;
        entry.ids.forEach(id => {
          const el = document.getElementById(id);
          if (el) el.dataset.initial = el.value;
        });
        entry.dirty = false;
        setBarVisible(entry.barId, false);
      }

      function revertDirtyForm(key) {
        const entry = dirtyForms.get(key);
        if (!entry) return;
        entry.ids.forEach(id => {
          const el = document.getElementById(id);
          if (el) el.value = el.dataset.initial || '';
        });
        entry.dirty = false;
        setBarVisible(entry.barId, false);
      }

      function anyDirtyForm() {
        for (const entry of dirtyForms.values()) {
          if (entry.dirty) return true;
        }
        const gh = document.getElementById('settingsGithubInput');
        const rn = document.getElementById('settingsRenderInput');
        if ((gh && gh.dataset.editing === 'true') || (rn && rn.dataset.editing === 'true')) {
          return true;
        }
        return false;
      }

      window.addEventListener('beforeunload', (e) => {
        if (anyDirtyForm()) {
          e.preventDefault();
          e.returnValue = '';
        }
      });

      function setBtnBusy(id, busy, busyText, idleText) {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.disabled = busy;
        btn.textContent = busy ? busyText : idleText;
      }

      function filterSettingsSidebar(q) {
        const query = String(q || '').trim().toLowerCase();
        const items = document.querySelectorAll('#settingsSidebarNav .cs-nav-item');
        items.forEach(item => {
          const hay = (item.getAttribute('data-cs-search') || item.textContent || '').toLowerCase();
          item.style.display = !query || hay.includes(query) ? '' : 'none';
        });
      }

      // Theme segmented toggle active state sync
      function syncThemeCards() {
        const cards = document.querySelectorAll('.settings-theme-card[data-theme-mode]');
        if (!cards.length) return;
        let active = 'system';
        try {
          active = localStorage.getItem('qw-theme') || localStorage.getItem('krix-theme-mode') || 'system';
        } catch (e) {}
        cards.forEach(card => {
          const isMatch = card.getAttribute('data-theme-mode') === active;
          card.classList.toggle('active', isMatch);
          card.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
        });
      }

      document.querySelectorAll('.settings-theme-card[data-theme-mode]').forEach(card => {
        card.addEventListener('click', () => {
          const mode = card.getAttribute('data-theme-mode') || 'system';
          document.querySelectorAll('.settings-theme-card[data-theme-mode]').forEach(c => {
            const on = c.getAttribute('data-theme-mode') === mode;
            c.classList.toggle('active', on);
            c.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        });
      });


      let pendingDeleteEnvName = '';

      function closeAllEnvKebabs() {
        document.querySelectorAll('.env-kebab-menu').forEach(m => { m.hidden = true; });
        document.querySelectorAll('.env-kebab-wrap .krix-kebab-trigger').forEach(b => b.setAttribute('aria-expanded', 'false'));
      }
      function toggleEnvKebab(trigger, ev) {
        if (ev) ev.stopPropagation();
        const wrap = trigger.closest('.env-kebab-wrap');
        const menu = wrap?.querySelector('.env-kebab-menu');
        if (!menu) return;
        const willOpen = menu.hidden;
        closeAllEnvKebabs();
        menu.hidden = !willOpen;
        trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      }
      document.addEventListener('click', (e) => {
        if (!e.target.closest('.env-kebab-wrap')) closeAllEnvKebabs();
      });

      const EYE_SVG = '${renderSvg("eye", 15)}';
      const EYE_OFF_SVG = '${renderSvg("eye-off", 15)}';
      let isEditingGlobalEnv = false;

      function syncGlobalEnvDirty() {
        const name = (document.getElementById('envVarName')?.value || '').trim();
        const value = document.getElementById('envVarValue')?.value || '';
        const note = (document.getElementById('envVarNote')?.value || '').trim();
        const dirty = isEditingGlobalEnv || Boolean(name || value || note);
        setBarVisible('envEditorActionsBar', dirty);
      }

      function toggleEnvInputMask(btn) {
        const inp = document.getElementById('envVarValue');
        if (!inp) return;
        const showing = inp.type === 'password';
        inp.type = showing ? 'text' : 'password';
        const target = btn || document.getElementById('envVarMaskBtn');
        if (target) {
          target.innerHTML = showing ? EYE_OFF_SVG : EYE_SVG;
          target.setAttribute('aria-pressed', String(showing));
          target.title = showing ? 'Hide value' : 'Show value';
          target.setAttribute('aria-label', showing ? 'Hide value' : 'Show value');
        }
      }
      function toggleEnvRowReveal(btn) {
        const row = btn.closest('[data-env-name]');
        const valEl = row?.querySelector('.env-var-val');
        if (!valEl) return;
        const shown = valEl.dataset.revealed === 'true';
        valEl.textContent = shown ? (valEl.dataset.masked || '') : (valEl.dataset.secret || '');
        valEl.dataset.revealed = shown ? 'false' : 'true';
        const iconWrap = btn.querySelector('.env-reveal-icon');
        if (iconWrap) iconWrap.innerHTML = shown ? EYE_SVG : EYE_OFF_SVG;
        const lbl = btn.querySelector('.env-reveal-label');
        if (lbl) lbl.textContent = shown ? 'Show value' : 'Hide value';
        closeAllEnvKebabs();
      }
      async function copyEnvRowValue(btn) {
        const row = btn.closest('[data-env-name]');
        const valEl = row?.querySelector('.env-var-val');
        const secret = valEl?.dataset.secret || '';
        closeAllEnvKebabs();
        try {
          await navigator.clipboard.writeText(secret);
          if (window.showToast) window.showToast('Value copied', 'success');
        } catch {
          if (window.showToast) window.showToast('Copy failed', 'error');
        }
      }
      function editGlobalEnvVar(btn) {
        closeAllEnvKebabs();
        const nameEl = document.getElementById('envVarName');
        const valEl = document.getElementById('envVarValue');
        const noteEl = document.getElementById('envVarNote');
        const titleEl = document.getElementById('envFormTitle');
        const saveBtn = document.getElementById('saveEnvVarBtn');
        const maskBtn = document.getElementById('envVarMaskBtn');
        if (!nameEl || !valEl) return;
        isEditingGlobalEnv = true;
        nameEl.value = btn.dataset.name || '';
        valEl.value = btn.dataset.value || '';
        valEl.type = 'password';
        if (maskBtn) {
          maskBtn.innerHTML = EYE_SVG;
          maskBtn.setAttribute('aria-pressed', 'false');
          maskBtn.title = 'Show value';
          maskBtn.setAttribute('aria-label', 'Show value');
        }
        if (noteEl) noteEl.value = btn.dataset.note || '';
        if (titleEl) titleEl.textContent = 'Edit variable';
        if (saveBtn) saveBtn.textContent = 'Save changes';
        setBarVisible('envEditorActionsBar', true);
        const panel = document.getElementById('envEditorPanel');
        if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        valEl.focus();
      }
      function cancelGlobalEnvEdit() {
        const nameEl = document.getElementById('envVarName');
        const valEl = document.getElementById('envVarValue');
        const noteEl = document.getElementById('envVarNote');
        const titleEl = document.getElementById('envFormTitle');
        const saveBtn = document.getElementById('saveEnvVarBtn');
        const maskBtn = document.getElementById('envVarMaskBtn');
        isEditingGlobalEnv = false;
        if (nameEl) nameEl.value = '';
        if (valEl) { valEl.value = ''; valEl.type = 'password'; }
        if (noteEl) noteEl.value = '';
        if (maskBtn) {
          maskBtn.innerHTML = EYE_SVG;
          maskBtn.setAttribute('aria-pressed', 'false');
          maskBtn.title = 'Show value';
          maskBtn.setAttribute('aria-label', 'Show value');
        }
        if (titleEl) titleEl.textContent = 'Add variable';
        if (saveBtn) saveBtn.textContent = 'Save variable';
        setBarVisible('envEditorActionsBar', false);
      }
      async function saveGlobalEnvVar() {
        const name = (document.getElementById('envVarName')?.value || '').trim();
        const value = document.getElementById('envVarValue')?.value ?? '';
        const note = (document.getElementById('envVarNote')?.value || '').trim();
        const secret = true;
        if (!name) {
          if (window.showToast) window.showToast('Enter a variable name', 'error');
          return;
        }
        setBtnBusy('saveEnvVarBtn', true, 'Saving...', 'Save variable');
        try {
          const res = await fetch('/settings/api/env-vars', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scope: 'global', keyId: activeKeyId, name, value, secret, note })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save variable');
          flashSavedChip();
          if (window.showToast) window.showToast('Saved ' + name, 'success');
          setTimeout(() => window.location.reload(), 250);
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
          setBtnBusy('saveEnvVarBtn', false, 'Saving...', 'Save variable');
        }
      }
      function openDeleteEnvModal(name) {
        closeAllEnvKebabs();
        pendingDeleteEnvName = name || '';
        const lbl = document.getElementById('deleteEnvNameLabel');
        if (lbl) lbl.textContent = pendingDeleteEnvName;
        const m = document.getElementById('deleteEnvModal');
        if (m) {
          if (m.parentNode !== document.body) document.body.appendChild(m);
          m.hidden = false;
          m.style.display = 'flex';
        }
      }
      function closeDeleteEnvModal() {
        pendingDeleteEnvName = '';
        const m = document.getElementById('deleteEnvModal');
        if (m) { m.hidden = true; m.style.display = 'none'; }
      }
      async function confirmDeleteGlobalEnvVar() {
        if (!pendingDeleteEnvName) return;
        const name = pendingDeleteEnvName;
        setBtnBusy('confirmDeleteEnvBtn', true, 'Deleting...', 'Delete variable');
        try {
          const res = await fetch('/settings/api/env-vars', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scope: 'global', keyId: activeKeyId, name })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to delete variable');
          closeDeleteEnvModal();
          flashSavedChip();
          if (window.showToast) window.showToast('Deleted ' + name, 'success');
          setTimeout(() => window.location.reload(), 200);
        } catch (err) {
          setBtnBusy('confirmDeleteEnvBtn', false, 'Deleting...', 'Delete variable');
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      async function saveAccountProfile() {
        const input = document.getElementById('accountDisplayName');
        const displayName = input ? input.value.trim() : '';
        setBtnBusy('saveAccountProfileBtn', true, 'Saving...', 'Save profile');
        try {
          const res = await fetch('/settings/api/account/profile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save profile');
          commitDirtyForm('accountProfile');
          flashSavedChip();
          if (window.showToast) window.showToast('Profile saved', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        } finally {
          setBtnBusy('saveAccountProfileBtn', false, 'Saving...', 'Save profile');
        }
      }
      function cancelAccountProfile() { revertDirtyForm('accountProfile'); }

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
          if (!res.ok) throw new Error(data.error || 'Failed to save');
          flashSavedChip();
          if (window.showToast) window.showToast('Saved', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      async function saveSecurityIdentitySettings() {
        const githubAlias = (document.getElementById('secGithubAlias')?.value || '').trim();
        const githubHost = (document.getElementById('secGithubHost')?.value || '').trim();
        setBtnBusy('saveGithubHostBtn', true, 'Saving...', 'Save changes');
        try {
          const res = await fetch('/settings/api/security-policy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: activeKeyId, githubAlias, githubHost })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save');
          commitDirtyForm('githubHost');
          flashSavedChip();
          if (window.showToast) window.showToast('Saved', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        } finally {
          setBtnBusy('saveGithubHostBtn', false, 'Saving...', 'Save changes');
        }
      }
      function cancelGithubHostSettings() {
        revertDirtyForm('githubHost');
        ['secGithubAlias', 'secGithubHost'].forEach((id) => {
          const el = document.getElementById(id);
          if (el) { el.readOnly = true; el.tabIndex = -1; el.dataset.editing = 'false'; }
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
          if (!res.ok) throw new Error(data.error || 'Failed to save');
          flashSavedChip();
          if (window.showToast) window.showToast(toastMsg || 'Saved', 'success');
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
        postUserPreference(patch, 'Saved');
      }

      function updatePrefValue(field, value, storageKey) {
        if (storageKey) {
          try { localStorage.setItem(storageKey, String(value)); } catch (e) {}
        }
        const patch = {};
        patch[field] = value;
        postUserPreference(patch, 'Saved');
      }

      function updateLiveUiToggle(field, className, checked) {
        document.documentElement.classList.toggle(className, Boolean(checked));
        try { localStorage.setItem(className, checked ? 'true' : 'false'); } catch (e) {}
        const patch = {};
        patch[field] = Boolean(checked);
        postUserPreference(patch, 'Saved');
      }

      async function postWorkspaceConfig(patch, toastMsg, onDone) {
        try {
          const res = await fetch('/settings/api/workspace-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.assign({ keyId: activeKeyId }, patch))
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save');
          if (onDone) onDone();
          flashSavedChip();
          if (window.showToast) window.showToast(toastMsg || 'Saved', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function updateWorkspaceToggle(field, value) {
        const patch = {};
        patch[field] = Boolean(value);
        postWorkspaceConfig(patch, 'Saved');
      }

      function updateWorkspaceNumber(field, value) {
        const patch = {};
        patch[field] = Number(value);
        postWorkspaceConfig(patch, 'Saved');
      }

      async function saveWorkspaceGitDefaults() {
        const gitAuthorName = (document.getElementById('wsGitAuthorName')?.value || '').trim();
        const gitAuthorEmail = (document.getElementById('wsGitAuthorEmail')?.value || '').trim();
        const defaultGitBranch = (document.getElementById('wsDefaultGitBranch')?.value || '').trim();
        setBtnBusy('saveWorkspaceGitBtn', true, 'Saving...', 'Save changes');
        await postWorkspaceConfig(
          { gitAuthorName, gitAuthorEmail, defaultGitBranch },
          'Saved',
          () => commitDirtyForm('workspaceGit')
        );
        setBtnBusy('saveWorkspaceGitBtn', false, 'Saving...', 'Save changes');
      }
      function cancelWorkspaceGitDefaults() { revertDirtyForm('workspaceGit'); }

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
          if (!res.ok) throw new Error(data.error || 'Failed to update');
          btn.dataset.locked = nextLocked ? 'true' : 'false';
          btn.innerHTML = (nextLocked ? UNLOCK_SVG : LOCK_SVG) + '<span>' + (nextLocked ? 'Unlock changes' : 'Lock changes') + '</span>';
          const badge = document.getElementById('globalLockBadge');
          if (badge) {
            badge.textContent = nextLocked ? 'Locked' : 'Unlocked';
            badge.classList.toggle('success', nextLocked);
          }
          flashSavedChip();
          if (window.showToast) window.showToast(nextLocked ? 'Locked' : 'Unlocked', 'success');
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function toggleSettingsSecret(id, mode, btn) {
        const el = document.getElementById(id);
        if (!el) return;
        const revealBtn = btn || document.querySelector('[data-reveal-for="' + id + '"]');
        if (mode === 'reveal') {
          const revealed = el.dataset.revealed === 'true';
          const nextRevealed = !revealed;
          el.dataset.revealed = String(nextRevealed);
          if (el.dataset.editing === 'true') {
            el.type = nextRevealed ? 'text' : 'password';
          } else {
            el.type = 'text';
            el.value = nextRevealed ? (el.dataset.secret || '') : (el.dataset.masked || '');
          }
          if (revealBtn) {
            revealBtn.innerHTML = nextRevealed ? EYE_OFF_SVG : EYE_SVG;
            revealBtn.setAttribute('aria-pressed', String(nextRevealed));
            revealBtn.title = nextRevealed ? 'Hide token' : 'Show token';
            revealBtn.setAttribute('aria-label', nextRevealed ? 'Hide token' : 'Show token');
          }
        } else if (mode === 'edit') {
          el.dataset.editing = 'true';
          el.dataset.revealed = 'true';
          el.type = 'text';
          el.readOnly = false;
          el.removeAttribute('tabindex');
          el.value = el.dataset.secret || '';
          if (revealBtn) {
            revealBtn.innerHTML = EYE_OFF_SVG;
            revealBtn.setAttribute('aria-pressed', 'true');
            revealBtn.title = 'Hide token';
            revealBtn.setAttribute('aria-label', 'Hide token');
          }
          el.focus();
          setBarVisible('credentialsTokenActions', true);
        }
      }

      function cancelSettingsCredentials() {
        ['settingsGithubInput', 'settingsRenderInput'].forEach(id => {
          const el = document.getElementById(id);
          if (!el) return;
          el.dataset.editing = 'false';
          el.dataset.revealed = 'false';
          el.type = 'text';
          el.readOnly = true;
          el.tabIndex = -1;
          el.value = el.dataset.masked || '';
          const revealBtn = document.querySelector('[data-reveal-for="' + id + '"]');
          if (revealBtn) {
            revealBtn.innerHTML = EYE_SVG;
            revealBtn.setAttribute('aria-pressed', 'false');
            revealBtn.title = 'Show token';
            revealBtn.setAttribute('aria-label', 'Show token');
          }
        });
        setBarVisible('credentialsTokenActions', false);
      }

      async function saveSettingsCredentials() {
        const ghEl = document.getElementById('settingsGithubInput');
        const rnEl = document.getElementById('settingsRenderInput');
        const body = { keyId: activeKeyId };
        if (ghEl && ghEl.dataset.editing === 'true') body.githubToken = ghEl.value.trim();
        if (rnEl && rnEl.dataset.editing === 'true') body.renderToken = rnEl.value.trim();
        setBtnBusy('settingsSaveCredentialsBtn', true, 'Saving...', 'Save tokens');
        try {
          const res = await fetch('/settings/api/credentials', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save');
          if (ghEl) ghEl.dataset.editing = 'false';
          if (rnEl) rnEl.dataset.editing = 'false';
          setBarVisible('credentialsTokenActions', false);
          if (window.showToast) window.showToast('Credentials saved', 'success');
          setTimeout(() => window.location.reload(), 250);
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
          setBtnBusy('settingsSaveCredentialsBtn', false, 'Saving...', 'Save tokens');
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
        const countEl = document.getElementById('settingsToolsCount');
        if (countEl) countEl.textContent = matched.length + (matched.length === 1 ? ' tool' : ' tools');
        const emptyEl = document.getElementById('settingsToolsEmpty');
        const gridEl = document.getElementById('settingsToolsGrid');
        if (emptyEl) emptyEl.hidden = matched.length > 0;
        if (gridEl) gridEl.hidden = matched.length === 0;

        const pageSize = getSettingsToolsPageSize();
        const totalPages = Math.max(1, Math.ceil(matched.length / pageSize));
        currentSettingsToolsPage = Math.min(Math.max(1, currentSettingsToolsPage), totalPages);
        const start = (currentSettingsToolsPage - 1) * pageSize;
        const pageItems = matched.slice(start, start + pageSize);
        const visible = new Set(pageItems);
        rows.forEach(r => { r.style.display = visible.has(r) ? 'flex' : 'none'; });
        const info = document.getElementById('settingsToolsPageInfo');
        const end = start + pageItems.length;
        if (info) info.textContent = matched.length ? (window.innerWidth <= 640 ? ('Page ' + currentSettingsToolsPage + ' of ' + totalPages) : ('Showing ' + (start + 1) + '–' + end + ' of ' + matched.length + ' tools · Page ' + currentSettingsToolsPage + ' of ' + totalPages)) : 'No matching tools';
        const prev = document.getElementById('settingsToolsPrev');
        const next = document.getElementById('settingsToolsNext');
        if (prev) prev.disabled = currentSettingsToolsPage <= 1 || !matched.length;
        if (next) next.disabled = currentSettingsToolsPage >= totalPages || !matched.length;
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
          if (!res.ok) throw new Error(data.error || 'Failed to update');
          flashSavedChip();
          if (window.showToast) window.showToast(toolName + (enabled ? ' enabled' : ' disabled'), 'success');
        } catch (err) {
          if (checkbox) checkbox.checked = !enabled;
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      function resetToolDefaults() { const m = document.getElementById('resetToolsModal'); if (m) { m.hidden = false; m.style.display = 'flex'; } }
      function closeResetToolsModal() { const m = document.getElementById('resetToolsModal'); if (m) { m.hidden = true; m.style.display = 'none'; } }
      async function submitResetToolDefaults() {
        try {
          const res = await fetch('/settings/api/tools/reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: activeKeyId })
          });
          if (!res.ok) throw new Error('Failed to reset');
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
          if (window.showToast) window.showToast('Type DELETE to confirm', 'error');
          return;
        }
        const btn = document.getElementById('confirmDeleteAccountBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
        try {
          const res = await fetch('/api/account/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.error) throw new Error(data.error || 'Failed to delete account');
          if (window.showToast) window.showToast(data.message || 'Account deletion scheduled', 'success');
          window.location.href = '/';
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Delete'; }
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          closeResetToolsModal();
          closeDeleteAccountModal();
          closeDeleteEnvModal();
          closeAllEnvKebabs();
        }
      });

      // Initialize dirty-state tracking across editable forms
      registerDirtyForm('accountProfile', 'accountProfileActions', ['accountDisplayName']);
      registerDirtyForm('githubHost', 'githubHostActions', ['secGithubAlias', 'secGithubHost']);
      registerDirtyForm('workspaceGit', 'workspaceGitActions', ['wsGitAuthorName', 'wsGitAuthorEmail', 'wsDefaultGitBranch']);
      syncThemeCards();
      if (/(Mac|iPhone|iPod|iPad)/i.test(navigator.platform || navigator.userAgent || '')) {
        document.querySelectorAll('[data-mod-key="true"]').forEach(function (el) { el.textContent = '⌘'; });
      }
      syncDevicePageSizeDropdown();
      window.addEventListener('resize', () => { syncDevicePageSizeDropdown(); if (document.getElementById('settingsToolsGrid')) applyToolFilters(); });
      if (document.getElementById('settingsToolsGrid')) {
        applyToolFilters();
      }
    </script>
  `;

  const titles: Record<SettingsSection, string> = {
    hub: "Settings",
    account: "Settings · Account",
    credentials: "Settings · Credentials",
    env: "Settings · Environment variables",
    security: "Settings · Permissions & safety",
    workspace: "Settings · Workspace defaults",
    agent: "Settings · AI & MCP",
    git: "Settings · Git & GitHub",
    experience: "Settings · Interface",
    tools: "Settings · Tool permissions",
    quota: "Settings · Resource quota",
    appearance: "Settings · Appearance & alerts",
    shortcuts: "Settings · Keyboard shortcuts",
  };

  return renderPageShell({
    title: titles[section] || "Settings",
    activeTab: "settings",
    owner: params.owner,
    footer: false,
    content,
  });
}
