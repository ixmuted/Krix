// Key-specific credentials, identity, tool permissions, and access controls.
// Route: /api/settings?key=<id>[&section=hub|identity|credentials|tools|controls]

import { renderPageShell, escapeHtml, formatCompactCount } from "../components.js";
import { renderSvg, getAppLogoSvg } from "../icons.js";
import { getToolCredentialRequirement } from "../../security.js";
import {
  blockedToolReasonLabel,
  credentialRequiredMessage,
  globalSkippedLabel,
  isDefaultGithubTool,
} from "../../toolDefaults.js";

export type ApiKeySettingsSection =
  | "hub"
  | "identity"
  | "credentials"
  | "env"
  | "tools"
  | "controls";

export function renderApiKeySettingsPage(params: {
  base: string;
  section?: ApiKeySettingsSection;
  isOwner?: boolean;
  owner?: any;
  key: any;
  toolsCatalog: any[];
  keySettings: any;
  globalKeySettings?: any;
  apiKeyToken?: string;
  credentialAvailability?: {
    github?: boolean;
    render?: boolean;
    workspaceGithub?: boolean;
    workspaceRender?: boolean;
    sandboxEnabled?: boolean;
  };
  sandboxAllowed?: boolean;
  /** Per-tool on/off decided by the server (same rules as tools/list). */
  toolStates?: Record<string, { enabled: boolean; reason?: string; remembered?: boolean }>;
  /** True when the workspace stops global tool enables from reaching keys. */
  globalLocked?: boolean;
  /** True when this page is the workspace (global) key itself. */
  isWorkspaceKey?: boolean;
}): string {
  const section: ApiKeySettingsSection = params.section || "hub";
  const key = params.key || {};
  const sandboxAllowed = params.sandboxAllowed !== false;
  const rawKeyId = String(key.id || key.clientId || "");
  const keyId = escapeHtml(rawKeyId);
  const jsKeyId = JSON.stringify(rawKeyId).replace(/</g, "\\u003c");
  const urlKeyId = encodeURIComponent(rawKeyId).replace(/'/g, "%27");
  const baseKeyHref = `/api/settings?key=${encodeURIComponent(rawKeyId)}`;
  const sectionHref = (sec: ApiKeySettingsSection) =>
    sec === "hub" ? baseKeyHref : `${baseKeyHref}&section=${sec}`;

  const rawKeyName = String(
    key.label || key.clientName || key.name || `Key ${rawKeyId.slice(0, 4)}`,
  );
  const keyName = escapeHtml(rawKeyName);
  const clientWebsite =
    key.logoUri ||
    key.clientUri ||
    key.client_uri ||
    key.website ||
    key.url ||
    (Array.isArray(key.redirectUris)
      ? key.redirectUris.find((u: string) => !u.includes("localhost") && !u.includes("127.0.0.1"))
      : Array.isArray(key.redirect_uris)
        ? key.redirect_uris.find((u: string) => !u.includes("localhost") && !u.includes("127.0.0.1"))
        : undefined);
  const keyLogoHtml =
    key.type === "oauth"
      ? getAppLogoSvg(rawKeyName, 22, clientWebsite)
      : renderSvg("settings-credentials", 20);

  const tools = Array.isArray(params.toolsCatalog) ? params.toolsCatalog : [];
  const settings = params.keySettings || {};
  const globalSettings =
    rawKeyId !== "primary-key" ? params.globalKeySettings || {} : {};
  const enabledTools = new Set<string>(
    Array.isArray(settings.enabledTools) ? settings.enabledTools : [],
  );
  const disabledTools = new Set<string>(
    Array.isArray(settings.disabledTools) ? settings.disabledTools : [],
  );
  const globalEnabledTools = new Set<string>(
    Array.isArray(globalSettings.enabledTools) ? globalSettings.enabledTools : [],
  );
  const globalDisabledTools = new Set<string>(
    Array.isArray(globalSettings.disabledTools) ? globalSettings.disabledTools : [],
  );
  const enabledCategories = new Set<string>(
    Array.isArray(settings.enabledCategories) ? settings.enabledCategories : [],
  );

  const isKeyDisabled = !!settings.disabled;
  const globalLocked = params.globalLocked === true;
  const showGlobalMode = rawKeyId !== "primary-key" && params.isWorkspaceKey !== true;
  const globalMode: "follow" | "accept" | "block" =
    settings.acceptGlobalEnables === true
      ? "accept"
      : settings.acceptGlobalEnables === false
        ? "block"
        : "follow";
  const inheritsGlobal =
    globalMode === "accept" || (globalMode === "follow" && !globalLocked);

  const serverToolStates:
    | Record<string, { enabled: boolean; reason?: string; remembered?: boolean }>
    | undefined =
    params.toolStates && typeof params.toolStates === "object"
      ? params.toolStates
      : undefined;

  const isToolEnabled = (tool: any): boolean => {
    const name = String(tool.name || "");
    if (serverToolStates && serverToolStates[name])
      return Boolean(serverToolStates[name].enabled);
    const category = String(tool.category || "");
    if (
      ["Sandbox", "Files", "Execution", "Filesystem"].includes(category) &&
      (!sandboxAllowed || params.credentialAvailability?.sandboxEnabled === false)
    ) {
      return false;
    }
    if (disabledTools.has(name)) return false;
    if (enabledTools.has(name)) return true;
    if (globalDisabledTools.has(name)) return false;
    if (globalEnabledTools.has(name)) return true;
    if (name === "web_search") return false;
    const categoryKeys: Record<string, string[]> = {
      GitHub: [],
      Sandbox: ["sandbox"],
      Files: ["files"],
      Execution: ["sandbox"],
      Filesystem: ["files"],
      "Code Graph": ["codegraph"],
      Search: ["search"],
    };
    if (category === "GitHub" && params.credentialAvailability?.github)
      return isDefaultGithubTool(name);
    if (category === "Sandbox" && params.credentialAvailability?.github)
      return true;
    return (
      category !== "Code Graph" &&
      category !== "Search" &&
      (categoryKeys[category] || []).some((item) => enabledCategories.has(item))
    );
  };

  const enabledToolCount = tools.filter((t) => isToolEnabled(t)).length;

  const createdDate = key.createdAt
    ? new Date(key.createdAt).toLocaleDateString()
    : "Recent";
  const appName = escapeHtml(
    key.clientName ||
      key.app ||
      (key.type === "oauth" ? "OAuth Client" : "Direct API"),
  );
  const requestCount = formatCompactCount(
    Number(key.totalRequests || key.requestCount || 0),
  );
  const lastActive = key.lastActiveAt
    ? new Date(key.lastActiveAt).toLocaleString()
    : "No activity yet";

  const rawApiToken = String(params.apiKeyToken || "");
  const clientId = String(
    key.clientId || (key.type === "oauth" ? key.id : "") || "",
  );
  const maskedApiToken = rawApiToken
    ? `${rawApiToken.slice(0, 4)}••••••••${rawApiToken.slice(-4)}`
    : "Not available for this key";
  const maskIdentity = (value: string) =>
    value.length > 8
      ? `${value.slice(0, 3)}••••••••${value.slice(-3)}`
      : "••••••••";
  const maskedClientId = maskIdentity(clientId || rawKeyId);
  const showTokenField =
    Boolean(rawApiToken) || (key.type !== "oauth" && key.type !== "master");
  const githubSecret = String(settings.customGitHubToken || "");
  const renderSecret = String(settings.customRenderToken || "");
  const keyEnvVars: Array<{ name: string; value: string; secret?: boolean; note?: string; updatedAt?: number }> =
    Array.isArray(settings.envVars) ? settings.envVars : [];
  const globalEnvVars: Array<{ name: string; value: string; secret?: boolean; note?: string; updatedAt?: number }> =
    !params.isWorkspaceKey && Array.isArray(params.globalKeySettings?.envVars)
      ? params.globalKeySettings.envVars
      : [];
  const keyEnvNameSet = new Set(keyEnvVars.map((v) => v.name));
  const maskEnvVal = (val: string, secret = true) => {
    if (!secret) return val.length > 44 ? val.slice(0, 44) + "…" : val;
    if (!val) return "Empty";
    if (val.length <= 6) return "••••••••";
    return val.slice(0, 3) + "••••••••" + val.slice(-3);
  };

  const customOverrideCount =
    (githubSecret ? 1 : 0) + (renderSecret ? 1 : 0);
  const maskSecret = (value: string) =>
    value
      ? `${value.slice(0, 4)}••••••••${value.slice(-4)}`
      : "Inherits workspace";

  const categories = ["All", "Sandbox", "Render", "GitHub", "Code Graph"];
  const categoryCounts = new Map<string, number>();
  for (const tool of tools) {
    let category = String(tool.category || "General");
    if (category === "Files" || category === "Search") category = "Sandbox";
    categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
  }

  // ---------------------------------------------------------------------------
  // Shared Key Header + Section Switcher (zero back-arrow buttons)
  // ---------------------------------------------------------------------------

  const sectionLabels: Record<ApiKeySettingsSection, string> = {
    hub: keyName,
    identity: "Identity & tokens",
    credentials: "Credential overrides",
    env: "Environment variables",
    tools: "Tool permissions",
    controls: "Key controls",
  };

  const keyHeaderHtml = section === "hub"
    ? `
    <div class="page-head ks-hub-head">
      <div style="min-width:0; width:100%;">
        <div class="cluster" style="gap:12px; align-items:center;">
          <div class="logo-tile" style="width:40px; height:40px; flex-basis:40px;">${keyLogoHtml}</div>
          <h1 class="page-title">${keyName}</h1>
        </div>
        <div class="anthropic-id-pill">
          <code class="anthropic-id-val">${keyId}</code>
        </div>
      </div>
    </div>
    <span id="ksSavedChip" class="ks-saved-chip" aria-live="polite">${renderSvg("check", 13)}<span>Saved</span></span>`
    : `
    <div class="page-head ks-sub-head">
      <div style="min-width:0;">
        <div class="ks-sub-kicker">
          <a href="${sectionHref("hub")}" class="ks-sub-parent">${keyName}</a>
          <span class="ks-sub-sep">/</span>
          <span>${sectionLabels[section]}</span>
        </div>
        <h1 class="page-title">${sectionLabels[section]}</h1>
      </div>
    </div>
    <span id="ksSavedChip" class="ks-saved-chip" aria-live="polite">${renderSvg("check", 13)}<span>Saved</span></span>`;

  const navTile = (
    href: string,
    icon: string,
    title: string,
    desc: string,
    pill = "",
    dotClass = "",
  ) => `
    <a href="${href}" class="ks-nav-tile">
      <span class="ks-nav-icon">${renderSvg(icon, 18)}</span>
      <span class="ks-nav-body">
        <span class="ks-nav-title">${escapeHtml(title)}</span>
        <span class="ks-nav-desc">${escapeHtml(desc)}</span>
      </span>
      ${pill ? `<span class="ks-tile-pill">${dotClass ? `<span class="ks-mini-dot ${dotClass}"></span>` : ""}<span>${escapeHtml(pill)}</span></span>` : ""}
      <span class="ks-nav-chevron">${renderSvg("chevron-right", 16)}</span>
    </a>`;

  // ---------------------------------------------------------------------------
  // Section: Hub (Overview)
  // ---------------------------------------------------------------------------

  const hubHtml = `
    <div class="key-metadata-grid">
      <div class="stat key-status-top-card">
        <div><div class="key-meta-label">Key Status</div><div id="keyStatusText" class="key-meta-value" style="color:${isKeyDisabled ? "var(--error)" : "var(--success)"};">${isKeyDisabled ? "Disabled" : "Active"}</div></div>
      </div>
      <div class="stat"><div class="key-meta-label">Created Date</div><div class="key-meta-value">${escapeHtml(createdDate)}</div></div>
      <div class="stat"><div class="key-meta-label">Connected App</div><div class="key-meta-value">${appName}</div></div>
      <div class="stat"><div class="key-meta-label">Total Invocations</div><div class="key-meta-value">${requestCount} calls</div></div>
      <div class="stat"><div class="key-meta-label">Last Active</div><div class="key-meta-value">${escapeHtml(lastActive)}</div></div>
    </div>

    <div class="ks-group-label">Configuration</div>
    <div class="ks-tile-group">
      ${navTile(
        sectionHref("identity"),
        "settings-account",
        "Identity & tokens",
        "API secret and client ID",
      )}
      ${navTile(
        sectionHref("credentials"),
        "key",
        "Credential overrides",
        "Custom GitHub and Render tokens",
      )}
      ${navTile(
        sectionHref("env"),
        "settings-env",
        "Environment variables",
        "Key-scoped sandbox variables",
      )}
      ${navTile(
        sectionHref("tools"),
        "settings-tools",
        "Tool permissions",
        "Allowed tools for this key",
      )}
    </div>

    <div class="ks-group-label">Management</div>
    <div class="ks-tile-group">
      ${navTile(
        sectionHref("controls"),
        "settings-guardrails",
        "Controls & access",
        "Status, rename, reset, and revoke",
      )}
    </div>
  `;

  // ---------------------------------------------------------------------------
  // Section: Identity & tokens
  // ---------------------------------------------------------------------------

  const identityHtml = `
    <section class="panel ks-panel">
      <h2 class="panel-title">Key identity</h2>
      <p class="ks-sub" style="margin-bottom:16px;">Credentials used by clients to authenticate with this key.</p>
      <div class="stack ks-form-stack">
        ${
          showTokenField
            ? `<div class="field">
          <label class="ks-field-label">API key token</label>
          <div class="ks-secret-row">
            <code id="apiKeyTokenValue" class="ks-secret-value" data-raw="${escapeHtml(rawApiToken)}" data-masked="${escapeHtml(rawApiToken ? maskedApiToken : "••••••••••••")}" data-is-visible="false" data-fetch-url="/api/keys/${encodeURIComponent(rawKeyId)}/secret">${escapeHtml(rawApiToken ? maskedApiToken : "••••••••••••")}</code>
            <div class="ks-secret-actions">
              <button type="button" class="btn ghost icon" onclick="toggleKeyIdentityReveal('apiKeyTokenValue',this)" title="Reveal token" aria-label="Reveal token">${renderSvg("eye", 15)}</button>
              <button type="button" class="btn ghost icon" onclick="copyKeyIdentity('apiKeyTokenValue',this)" title="Copy token" aria-label="Copy token">${renderSvg("copy", 15)}</button>
            </div>
          </div>
        </div>`
            : ""
        }
        <div class="field">
          <label class="ks-field-label">Client ID</label>
          <div class="ks-secret-row">
            <code id="oauthClientIdValue" class="ks-secret-value" data-raw="${escapeHtml(clientId || rawKeyId)}" data-masked="${escapeHtml(maskedClientId)}" data-is-visible="false">${escapeHtml(maskedClientId)}</code>
            <div class="ks-secret-actions">
              <button type="button" class="btn ghost icon" onclick="toggleKeyIdentityReveal('oauthClientIdValue',this)" title="Reveal client ID" aria-label="Reveal client ID">${renderSvg("eye", 15)}</button>
              <button type="button" class="btn ghost icon" onclick="copyKeyIdentity('oauthClientIdValue',this)" title="Copy client ID" aria-label="Copy client ID">${renderSvg("copy", 15)}</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  // ---------------------------------------------------------------------------
  // Section: Credential overrides
  // ---------------------------------------------------------------------------

  const credentialsHtml = `
    <section class="panel ks-panel">
      <h2 class="panel-title">Credential overrides</h2>
      <p class="ks-sub" style="margin-bottom:16px;">Optional provider tokens scoped only to this key. Leave blank to inherit workspace credentials.</p>
      <div class="stack ks-form-stack">
        <div class="field">
          <label class="ks-field-label" for="customGithubToken">${renderSvg("github", 15)}<span>GitHub token</span></label>
          <div class="ks-secret-row" id="githubCredentialView">
            <code id="githubCredentialMasked" class="ks-secret-value${!githubSecret ? " not-configured" : ""}" data-raw="${escapeHtml(githubSecret)}" data-is-configured="${githubSecret ? "true" : "false"}">${githubSecret ? escapeHtml(maskSecret(githubSecret)) : `Not configured<span class="hide-sm"> · inherits workspace</span>`}</code>
            <div class="ks-secret-actions">
              <button type="button" id="githubRevealBtn" class="btn ghost icon" onclick="toggleOverrideReveal('github',this)" title="Reveal token" aria-label="Reveal GitHub token" style="${githubSecret ? "" : "display:none;"}">${renderSvg("eye", 15)}</button>
              <button type="button" class="btn ghost icon" onclick="editOverride('github')" title="Edit token" aria-label="Edit GitHub token">${renderSvg("edit", 15)}</button>
            </div>
          </div>
          <div id="githubCredentialEdit" class="ks-secret-edit" style="display:none;">
            <input class="input mono" type="password" id="customGithubToken" value="${escapeHtml(githubSecret)}" placeholder="Leave blank to inherit workspace token" autocomplete="new-password">
            <button type="button" class="btn ghost icon" onclick="toggleOverrideInput('customGithubToken',this)" aria-label="Show GitHub token">${renderSvg("eye", 15)}</button>
          </div>
        </div>

        <div class="field">
          <label class="ks-field-label" for="customRenderKey">${renderSvg("render", 15)}<span>Render API key</span></label>
          <div class="ks-secret-row" id="renderCredentialView">
            <code id="renderCredentialMasked" class="ks-secret-value${!renderSecret ? " not-configured" : ""}" data-raw="${escapeHtml(renderSecret)}" data-is-configured="${renderSecret ? "true" : "false"}">${renderSecret ? escapeHtml(maskSecret(renderSecret)) : `Not configured<span class="hide-sm"> · inherits workspace</span>`}</code>
            <div class="ks-secret-actions">
              <button type="button" id="renderRevealBtn" class="btn ghost icon" onclick="toggleOverrideReveal('render',this)" title="Reveal token" aria-label="Reveal Render token" style="${renderSecret ? "" : "display:none;"}">${renderSvg("eye", 15)}</button>
              <button type="button" class="btn ghost icon" onclick="editOverride('render')" title="Edit token" aria-label="Edit Render token">${renderSvg("edit", 15)}</button>
            </div>
          </div>
          <div id="renderCredentialEdit" class="ks-secret-edit" style="display:none;">
            <input class="input mono" type="password" id="customRenderKey" value="${escapeHtml(renderSecret)}" placeholder="Leave blank to inherit workspace key" autocomplete="new-password">
            <button type="button" class="btn ghost icon" onclick="toggleOverrideInput('customRenderKey',this)" aria-label="Show Render token">${renderSvg("eye", 15)}</button>
          </div>
        </div>
      </div>

      <div id="keyCredActionsBar" class="ks-actions-bar" hidden aria-hidden="true">
        <span class="ks-dirty-indicator"><span class="ks-dirty-dot"></span>Unsaved changes</span>
        <div class="ks-actions-btns">
          <button type="button" id="cancelKeySettingsButton" class="btn secondary" onclick="cancelKeySettings()">Cancel</button>
          <button type="button" id="saveKeySettingsButton" class="btn primary" onclick="saveKeySettings()">Save changes</button>
        </div>
      </div>
    </section>
  `;

  // ---------------------------------------------------------------------------
  // Section: Tool permissions
  // ---------------------------------------------------------------------------

  const toolsHtml = `
    <section class="panel ks-panel">
      <div class="ks-panel-head" style="margin-bottom:14px;">
        <div>
          <h2 class="panel-title">Tool permissions</h2>
          <p class="ks-sub">Choose the exact tools this key is allowed to use.</p>
        </div>
        <span class="badge tabular" id="keyToolsEnabledBadge">${enabledToolCount} enabled</span>
      </div>

      <div class="search block" style="margin-bottom:12px;">
        ${renderSvg("search", 15)}
        <input type="search" id="keyToolSearch" placeholder="Search tools" aria-label="Search tools" oninput="filterKeyTools()" autocomplete="off" spellcheck="false">
      </div>

      <div class="ks-pill-scroll" style="margin-bottom:14px;">
        <div class="category-filter-grid">
          ${categories.map((category) => `<button type="button" class="category-filter-pill${category === "All" ? " active" : ""}" data-cat="${escapeHtml(category)}" onclick="selectKeyToolCategory('${escapeHtml(category).replace(/'/g, "\\'")}',this)">${escapeHtml(category)} (${category === "All" ? tools.length : categoryCounts.get(category) || 0})</button>`).join("")}
        </div>
      </div>

      <div id="keyToolGrid" class="ks-tool-list">
        ${
          tools.length
            ? tools
                .map((tool) => {
                  const toolName = String(tool.name || "");
                  const rawCategory = String(tool.category || "General");
                  const category =
                    rawCategory === "Files" || rawCategory === "Search"
                      ? "Sandbox"
                      : rawCategory;
                  const requires = getToolCredentialRequirement(toolName) || "";
                  const toolState = serverToolStates?.[toolName];
                  const blockedLabel = blockedToolReasonLabel(toolState?.reason);
                  const skippedLabel = globalSkippedLabel(toolState?.reason);
                  const credentialBlocked = /^needs-/.test(String(toolState?.reason || ""));
                  const checked =
                    credentialBlocked && toolState
                      ? Boolean(toolState.remembered)
                      : isToolEnabled(tool);
                  const returnsHint =
                    credentialBlocked && toolState?.remembered
                      ? " · back on once added"
                      : "";
                  return `<div class="key-tool-row${credentialBlocked ? " tool-blocked" : ""}" data-requires="${requires}" data-cat="${escapeHtml(category)}" data-search="${escapeHtml(`${toolName} ${category} ${tool.description || ""}`.toLowerCase())}">
            <div class="grow" style="min-width:0;">
              <div class="list-name mono" style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(toolName)}</div>
              <div class="list-meta">${escapeHtml(category)}${Number(tool.totalCalls) > 0 ? ` · ${formatCompactCount(Number(tool.totalCalls))} call${Number(tool.totalCalls) === 1 ? "" : "s"}` : ""}${blockedLabel ? ` · ${escapeHtml(blockedLabel)}${escapeHtml(returnsHint)}` : ""}${skippedLabel ? ` · ${escapeHtml(skippedLabel)}` : ""}</div>
            </div>
            <label class="switch krix-switch" title="${blockedLabel ? escapeHtml(blockedLabel) : `Toggle permission for ${escapeHtml(toolName)}`}">
              <input type="checkbox" class="key-tool-check" value="${escapeHtml(toolName)}" ${checked ? "checked" : ""}${credentialBlocked ? " disabled" : ""} onchange="onKeyToolToggle(this)">
              <span class="krix-slider"></span>
            </label>
          </div>`;
                })
                .join("")
            : `<div class="ks-empty">No tools available.</div>`
        }
      </div>
      <div id="keyToolsEmpty" class="ks-empty" hidden>No matching tools found.</div>

      <div class="pager ks-pagination">
        <span id="keyToolsPageInfo" class="tabular">Page 1 of 1</span>
        <div class="cluster">
          <button type="button" class="pager-btn pager-prev" id="keyToolsPrev" onclick="changeKeyToolsPage(-1)" aria-label="Previous page">${renderSvg("chevron-left", 16)}<span>Previous</span></button>
          <button type="button" class="pager-btn pager-next" id="keyToolsNext" onclick="changeKeyToolsPage(1)" aria-label="Next page"><span>Next</span>${renderSvg("chevron-right", 16)}</button>
        </div>
      </div>
    </section>
  `;

  // ---------------------------------------------------------------------------
  // Section: Controls & access
  // ---------------------------------------------------------------------------

  const controlsHtml = `
    <section class="panel ks-panel">
      <h2 class="panel-title ks-section-title">Access &amp; controls</h2>
      <div class="rows">
        <div class="row ks-row action-row">
          <div class="grow">
            <div class="row-title">Key status</div>
            <div class="row-desc">${rawKeyId === "primary-key" ? "The primary key is always active." : "Pause or resume this key without revoking it."}</div>
          </div>
          <button type="button" id="keyActiveToggleBtn" class="btn friendly-zone-btn" data-active="${!isKeyDisabled ? "true" : "false"}" onclick="toggleKeyActiveStatus()" ${rawKeyId === "primary-key" ? "disabled" : ""}>${renderSvg(isKeyDisabled ? "unlock" : "lock", 15)}<span>${isKeyDisabled ? "Enable Key" : "Disable Key"}</span></button>
        </div>
        ${
          showGlobalMode
            ? `<div class="row ks-row action-row">
          <div class="grow">
            <div class="row-title">Inherit global tool changes${globalLocked && globalMode === "follow" ? ` <span id="globalModeWorkspaceBadge" class="badge" style="margin-left:6px;">Locked by workspace</span>` : ""}</div>
            <div class="row-desc">When off, global tool changes won't affect this key.</div>
          </div>
          <button type="button" id="globalModeBtn" class="btn friendly-zone-btn" data-inherits="${inheritsGlobal ? "true" : "false"}" aria-label="Inherit global tool changes">${renderSvg(inheritsGlobal ? "lock" : "unlock", 15)}<span>${inheritsGlobal ? "Disable" : "Enable"}</span></button>
        </div>`
            : ""
        }
        <div class="row ks-row action-row">
          <div class="grow">
            <div class="row-title">Rename ${key.type === "oauth" ? "app" : "API key"}</div>
            <div class="row-desc">Update the display name (4–16 characters).</div>
          </div>
          <button type="button" class="btn friendly-zone-btn" onclick="openRenameKeySettingsModal()" ${rawKeyId === "primary-key" ? "disabled" : ""}>${renderSvg("edit", 15)}<span>Rename</span></button>
        </div>
      </div>
    </section>

    <section class="panel ks-panel danger">
      <h2 class="panel-title ks-danger-title">Danger zone</h2>
      <div class="rows">
        <div class="row ks-row action-row">
          <div class="grow">
            <div class="row-title">Reset tool permissions</div>
            <div class="row-desc">Clear per-key overrides and follow workspace defaults again.</div>
          </div>
          <button type="button" class="btn danger danger-zone-btn" onclick="resetKeyToolOverrides()">${renderSvg("refresh", 15)}<span>Reset defaults</span></button>
        </div>
        <div class="row ks-row action-row">
          <div class="grow">
            <div class="row-title danger">Delete ${key.type === "oauth" ? "OAuth access" : "API key"}</div>
            <div class="row-desc">${rawKeyId === "primary-key" ? "The primary key cannot be deleted." : "Permanently revoke access. Connected clients disconnect immediately."}</div>
          </div>
          <button type="button" class="btn danger danger-zone-btn" onclick="openDeleteKeySettingsModal()" ${rawKeyId === "primary-key" ? "disabled" : ""}>${renderSvg("trash", 15)}<span>Delete</span></button>
        </div>
      </div>
    </section>
  `;


  // ---------------------------------------------------------------------------
  // Section: Environment variables (Key-only + Inherited Global)
  // ---------------------------------------------------------------------------

  const keyEnvRowsHtml = keyEnvVars.length > 0
    ? `<div class="rows env-rows-list">${keyEnvVars.map((v) => {
        const masked = maskEnvVal(v.value, v.secret !== false);
        const safeName = escapeHtml(v.name);
        const safeVal = escapeHtml(v.value);
        const safeNote = escapeHtml(v.note || "");
        return `
        <div class="row ks-row env-item-row" data-env-name="${safeName}">
          <div class="env-item-main">
            <div class="row-title mono">${safeName}</div>
            <div class="row-desc mono ks-env-val env-var-val" data-revealed="false" data-secret="${safeVal}" data-masked="${escapeHtml(masked)}">${escapeHtml(masked)}</div>
            ${safeNote ? `<div class="list-meta" style="margin-top:2px;">${safeNote}</div>` : ""}
          </div>
          <div class="env-kebab-wrap">
            <button type="button" class="krix-kebab-trigger" onclick="toggleKsEnvKebab(this, event)" aria-haspopup="menu" aria-expanded="false" aria-label="Variable actions">${renderSvg("more-vertical", 16)}</button>
            <div class="env-kebab-menu" role="menu" hidden>
              <button type="button" class="krix-dropdown-item" role="menuitem" onclick="toggleKsEnvReveal(this)"><span class="env-reveal-icon">${renderSvg("eye", 15)}</span><span class="env-reveal-label">Show value</span></button>
              <button type="button" class="krix-dropdown-item" role="menuitem" onclick="copyKsEnvValue(this)">${renderSvg("copy", 15)}<span>Copy value</span></button>
              <button type="button" class="krix-dropdown-item" role="menuitem" onclick="editKeyEnvVar(this)" data-name="${safeName}" data-value="${safeVal}" data-note="${safeNote}" data-secret="${v.secret !== false ? "true" : "false"}">${renderSvg("edit", 15)}<span>Edit</span></button>
              <div class="krix-dropdown-divider"></div>
              <button type="button" class="krix-dropdown-item danger" role="menuitem" data-name="${safeName}" onclick="openKsDeleteEnvModal(this.dataset.name)">${renderSvg("trash", 15)}<span>Delete</span></button>
            </div>
          </div>
        </div>`;
      }).join("")}</div>`
    : `<div class="empty" style="padding:24px 16px;">No ${params.isWorkspaceKey ? "global" : "key-only"} environment variables configured yet.</div>`;

  const inheritedEnvRowsHtml = !params.isWorkspaceKey
    ? (globalEnvVars.length > 0
        ? `<div class="rows">${globalEnvVars.map((v) => {
            const overridden = keyEnvNameSet.has(v.name);
            const masked = maskEnvVal(v.value, v.secret !== false);
            return `
            <div class="row ks-row"${overridden ? ' style="opacity:0.65;"' : ""}>
              <div class="env-item-main">
                <div class="row-title mono">${escapeHtml(v.name)}</div>
                <div class="row-desc mono env-var-val">${escapeHtml(masked)}</div>
                ${v.note ? `<div class="list-meta" style="margin-top:2px;">${escapeHtml(v.note)}</div>` : ""}
              </div>
              <span class="badge${overridden ? "" : " success"}">${overridden ? "Overridden" : "Inherited"}</span>
            </div>`;
          }).join("")}</div>`
        : `<div class="empty" style="padding:24px 16px;">No inherited global variables.</div>`)
    : "";

  const envHtml = `
    <div class="panel ks-panel" id="ksEnvEditorPanel">
      <div class="ks-panel-head" style="margin-bottom:16px;">
        <div>
          <h2 class="panel-title" id="ksEnvFormTitle">Add ${params.isWorkspaceKey ? "global" : "key"} variable</h2>
          <p class="ks-sub">${params.isWorkspaceKey ? "Stored encrypted and injected into every sandbox." : "Scoped strictly to this key. Overrides matching global variables."}</p>
        </div>
        <span class="badge tabular">${keyEnvVars.length} / 50</span>
      </div>

      <div class="env-editor-grid">
        <div class="field">
          <label for="ksEnvName">Key</label>
          <input type="text" id="ksEnvName" class="input mono" placeholder="Enter Your Environment Variable" maxlength="64" autocomplete="off" spellcheck="false" oninput="syncKsEnvDirty()">
        </div>
        <div class="field">
          <label for="ksEnvValue">Value</label>
          <div class="ks-secret-edit">
            <input type="password" id="ksEnvValue" class="input mono" placeholder="Enter value" autocomplete="new-password" oninput="syncKsEnvDirty()">
            <button type="button" id="ksEnvMaskBtn" class="btn ghost icon" onclick="toggleKsEnvInputMask(this)" title="Show value" aria-label="Show value" aria-pressed="false">${renderSvg("eye", 15)}</button>
          </div>
        </div>
        <div class="field env-editor-full">
          <label for="ksEnvNote">Note <span style="color:var(--fg-3); font-weight:400;">(optional)</span></label>
          <input type="text" id="ksEnvNote" class="input" placeholder="Short description for this variable" maxlength="80" oninput="syncKsEnvDirty()">
        </div>
      </div>

      <div id="ksEnvActionsBar" class="ks-actions-bar" hidden aria-hidden="true">
        <span class="ks-dirty-indicator"><span class="ks-dirty-dot"></span><span>Unsaved changes</span></span>
        <div class="ks-actions-btns">
          <button type="button" id="ksCancelEnvBtn" class="btn secondary" onclick="cancelKeyEnvEdit()">Cancel</button>
          <button type="button" id="ksSaveEnvBtn" class="btn primary" onclick="saveKeyEnvVar()">Save variable</button>
        </div>
      </div>
    </div>

    <div class="panel ks-panel" style="overflow:visible;">
      <div class="ks-panel-head" style="margin-bottom:12px;">
        <div>
          <h2 class="panel-title">${params.isWorkspaceKey ? "Configured variables" : "Key variables"}</h2>
          <p class="ks-sub">${params.isWorkspaceKey ? "Available to all keys by default." : "Active only when using this API key."}</p>
        </div>
      </div>
      ${keyEnvRowsHtml}
    </div>

    ${!params.isWorkspaceKey ? `
    <div class="panel ks-panel">
      <div class="ks-panel-head" style="margin-bottom:12px;">
        <div>
          <h2 class="panel-title">Inherited global variables</h2>
          <p class="ks-sub">Applied automatically unless overridden above.</p>
        </div>
      </div>
      ${inheritedEnvRowsHtml}
    </div>` : ""}

    <div id="ksDeleteEnvModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="ksDeleteEnvTitle" onclick="if(event.target===this) closeKsDeleteEnvModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="ksDeleteEnvTitle">Delete environment variable?</h3>
        <p class="modal-text">Remove <strong id="ksDeleteEnvNameLabel" class="mono"></strong> from this key? Any scripts relying on it will stop receiving this value.</p>
        <div class="modal-actions">
          <button type="button" class="btn" onclick="closeKsDeleteEnvModal()">Cancel</button>
          <button type="button" id="ksConfirmDeleteEnvBtn" class="btn danger" onclick="confirmDeleteKeyEnvVar()">Delete variable</button>
        </div>
      </div>
    </div>
  `;

  const bodyBySection: Record<ApiKeySettingsSection, string> = {
    hub: hubHtml,
    identity: identityHtml,
    credentials: credentialsHtml,
    env: envHtml,
    tools: toolsHtml,
    controls: controlsHtml,
  };

  const content = `
    <style>
      .ks-shell {
        max-width: 100%;
        margin: 0 auto;
        width: 100%;
      }
      .tabular { font-variant-numeric: tabular-nums; }

      /* Unified key hero + segmented section bar */
      .ks-hero {
        background: var(--bg-surface-0);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-xl);
        margin-bottom: 18px;
        overflow: hidden;
      }
      .ks-hero-top {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 18px 20px 16px;
      }
      .ks-logo-tile {
        width: 44px;
        height: 44px;
        border-radius: var(--radius-lg);
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--fg-2);
      }
      .ks-hero-body { flex: 1; min-width: 0; }
      .ks-hero-title-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }
      .ks-hero-title {
        font-size: 19px;
        font-weight: 600;
        letter-spacing: -0.02em;
        color: var(--fg);
        margin: 0;
        line-height: 1.25;
      }
      .ks-status-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 500;
        padding: 2px 9px;
        border-radius: var(--radius-full);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-1);
        color: var(--fg-2);
      }
      .ks-status-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--fg-3);
      }
      .ks-status-pill.is-on .ks-status-dot { background: #22c55e; }
      .ks-status-pill.is-off .ks-status-dot { background: var(--error); }
      .ks-status-pill.is-off { color: var(--error); border-color: color-mix(in srgb, var(--error) 30%, var(--border-subtle)); }

      .ks-hero-meta {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 6px;
        font-size: 12.5px;
        color: var(--fg-3);
        flex-wrap: wrap;
      }
      .ks-id-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 8px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-1);
        border: 1px solid var(--border-subtle);
        color: var(--fg-2);
        font-size: 12px;
        cursor: pointer;
        max-width: 100%;
        transition: border-color .12s ease, color .12s ease;
      }
      .ks-id-chip:hover { border-color: var(--border-medium); color: var(--fg); }
      .ks-id-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
      .ks-meta-sep { opacity: 0.45; }

      .ks-hub-head { margin-bottom: 18px !important; }
      .ks-sub-head { margin-bottom: 18px !important; }
      .ks-sub-kicker { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--fg-3); margin-bottom: 4px; }
      .ks-sub-parent { color: var(--fg-3); text-decoration: none; transition: color .12s ease; }
      .ks-sub-parent:hover { color: var(--fg); }
      .ks-sub-sep { opacity: 0.45; }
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
      .ks-saved-chip {
        position: fixed;
        top: 68px;
        right: 20px;
        z-index: 60;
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
        transform: translateY(-4px);
        pointer-events: none;
        transition: opacity .18s ease, transform .18s ease;
        flex-shrink: 0;
      }
      .ks-saved-chip.is-visible { opacity: 1; transform: translateY(0); }

      /* Section switcher strip inside hero */
      .ks-subnav {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 0 14px;
        border-top: 1px solid var(--border-subtle);
        background: var(--bg-surface-1);
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
      }
      .ks-subnav::-webkit-scrollbar { display: none; }
      .ks-subnav-link {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 11px 12px;
        font-size: 13px;
        font-weight: 500;
        color: var(--fg-3);
        text-decoration: none;
        white-space: nowrap;
        flex-shrink: 0;
        transition: color .12s ease;
      }
      .ks-subnav-link:hover { color: var(--fg); }
      .ks-subnav-link.active { color: var(--fg); }
      .ks-subnav-link.active::after {
        content: "";
        position: absolute;
        left: 10px;
        right: 10px;
        bottom: 0;
        height: 2px;
        border-radius: 2px 2px 0 0;
        background: var(--fg);
      }
      .ks-subnav-count {
        font-size: 11px;
        padding: 1px 6px;
        border-radius: var(--radius-full);
        background: var(--bg-surface-2);
        color: var(--fg-2);
      }

      /* Stats grid on overview */
      .ks-stats-grid { margin-bottom: 20px; }
      .ks-stats-grid .stat-label { display: inline-flex; align-items: center; gap: 6px; }
      .ks-stat-denom { font-size: 14px; font-weight: 400; color: var(--fg-3); margin-left: 1px; }
      .ks-stat-date { font-size: 13.5px !important; line-height: 1.35; }

      /* Hub groups & tiles (matching /settings) */
      .ks-group-label {
        font-size: 11.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--fg-3);
        padding: 0 4px;
        margin: 0 0 8px;
      }
      .ks-tile-group {
        background: var(--bg-surface-0);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-xl);
        overflow: hidden;
        margin-bottom: 18px;
      }
      .ks-nav-tile {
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
      .ks-nav-tile:last-child { border-bottom: none; }
      .ks-nav-tile:hover { background: var(--bg-surface-2); }
      .ks-nav-tile:hover .ks-nav-icon { border-color: var(--border-medium); color: var(--fg); }
      .ks-nav-tile:hover .ks-nav-chevron { color: var(--fg-2); transform: translateX(2px); }
      .ks-nav-tile:focus-visible,
      .ks-subnav-link:focus-visible,
      .ks-id-chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .ks-nav-icon {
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
        transition: border-color .14s ease, color .14s ease;
      }
      .ks-nav-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .ks-nav-title { font-size: 14px; font-weight: 500; color: var(--fg); line-height: 1.3; }
      .ks-nav-desc {
        font-size: 12.5px;
        color: var(--fg-3);
        line-height: 1.35;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ks-tile-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        font-weight: 500;
        color: var(--fg-2);
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-full);
        padding: 2px 9px;
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
      }
      .ks-mini-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
      .ks-mini-dot.on { background: #22c55e; }
      .ks-mini-dot.off { background: var(--error); }
      .ks-nav-chevron {
        color: var(--fg-3);
        flex-shrink: 0;
        display: inline-flex;
        transition: transform .14s ease, color .14s ease;
      }

      /* Sub-page panels */
      .ks-panel {
        background: var(--bg-surface-0);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-xl);
        padding: 20px 22px;
        margin-bottom: 16px;
      }
      .ks-panel.danger {
        border-color: color-mix(in srgb, var(--error) 28%, var(--border-subtle));
      }
      .ks-panel-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
      }
      .ks-section-title { margin-bottom: 6px; }
      .ks-danger-title { color: var(--error); margin-bottom: 6px; }
      .ks-sub { font-size: 13px; color: var(--fg-3); margin: 3px 0 0; line-height: 1.45; }
      .ks-form-stack { gap: 14px; }
      .ks-field-label { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 500; }

      .ks-secret-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .ks-secret-value {
        display: block;
        min-width: 0;
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        padding: 9px 12px;
        background: var(--bg-surface-1);
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-md);
        font: 13px var(--font-mono);
        color: var(--fg);
      }
      .ks-secret-value.not-configured { color: var(--fg-3); }
      .ks-secret-actions { display: flex; gap: 4px; flex-shrink: 0; }
      .ks-secret-edit { display: flex; align-items: center; gap: 6px; width: 100%; }
      .ks-secret-edit .input { flex: 1; min-width: 0; }
      .ks-secret-edit .btn.icon { flex-shrink: 0; width: 38px; height: 38px; }
      .env-reveal-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }

      /* Dirty-state Save / Cancel bar */
      .ks-actions-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-top: 16px;
        padding-top: 14px;
        border-top: 1px solid var(--border-subtle);
      }
      .ks-actions-bar[hidden] { display: none !important; }
      .ks-actions-btns { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
      .ks-actions-btns .btn { min-width: 112px; justify-content: center; }
      .ks-dirty-indicator { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--fg-2); font-weight: 500; }
      .ks-dirty-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); flex-shrink: 0; }

      /* Tools list (clean inner card, natural scroll, no height trap) */
      .ks-pill-scroll {
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        scrollbar-width: none;
      }
      .ks-pill-scroll::-webkit-scrollbar { display: none; }
      .ks-tool-list {
        border: 1px solid var(--border-subtle);
        border-radius: var(--radius-lg);
        overflow: hidden;
        background: var(--bg-surface-1);
      }
      .key-tool-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 14px;
        border-bottom: 1px solid var(--border-subtle);
        background: var(--bg-surface-0);
        transition: background .12s ease;
      }
      .key-tool-row:hover { background: color-mix(in srgb, var(--bg-surface-2) 55%, var(--bg-surface-0)); }
      .key-tool-row[hidden] { display: none !important; }
      .key-tool-row:last-child { border-bottom: 0; }
      .key-tool-row.tool-blocked { opacity: 0.65; }
      .ks-empty { text-align: center; font-size: 13px; color: var(--fg-3); padding: 28px 12px; }
      .ks-pagination { padding-top: 14px; }

      /* Controls rows */
      .ks-row {
        gap: 16px;
        padding: 13px 6px;
        margin: 0 -6px;
        border-radius: var(--radius-md);
        transition: background .12s ease;
        min-height: 52px;
      }
      .ks-row:hover { background: color-mix(in srgb, var(--bg-surface-2) 55%, transparent); }
      .ks-panel .rows > .ks-row:first-child { padding-top: 10px; }
      .ks-panel .rows > .ks-row:last-child { padding-bottom: 10px; }

      @media (max-width: 640px) {
        .ks-hero-top { padding: 16px 16px 14px; align-items: flex-start; }
        .ks-panel { padding: 16px; }
        .ks-id-chip span { max-width: 150px; }
        .ks-actions-bar { flex-direction: column; align-items: stretch; gap: 10px; }
        .ks-actions-btns { display: grid; grid-template-columns: 1fr 1fr; width: 100%; }
        .ks-actions-btns .btn { justify-content: center; }
        .ks-row { padding: 12px 4px; margin: 0 -4px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .ks-saved-chip, .ks-nav-tile, .ks-nav-chevron, .ks-nav-icon, .ks-row, .key-tool-row {
          transition: none !important;
        }
      }

      /* Environment variables section */
      .ks-env-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .ks-env-span { grid-column: 1 / -1; }
      .ks-env-footer {
        display: flex; align-items: center; justify-content: space-between;
        gap: 12px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border-subtle);
      }
      .ks-env-check {
        display: inline-flex; align-items: center; gap: 8px;
        font-size: 13px; color: var(--fg-secondary); cursor: pointer; user-select: none;
      }
      .ks-env-check input { accent-color: var(--accent); width: 15px; height: 15px; }
      .ks-env-list {
        border: 1px solid var(--border-subtle); border-radius: var(--radius-lg);
        overflow: hidden; background: var(--bg-surface-1);
      }
      .ks-env-row {
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        padding: 12px 14px; border-bottom: 1px solid var(--border-subtle);
        transition: background .12s ease;
      }
      .ks-env-row:last-child { border-bottom: none; }
      .ks-env-row:hover { background: var(--bg-surface-2); }
      .ks-env-row.is-overridden { opacity: 0.62; }
      .ks-env-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
      .ks-env-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
      .ks-env-key { font-family: var(--font-mono); font-size: 13px; font-weight: 600; color: var(--fg-primary); }
      .ks-env-pill {
        font-size: 11px; font-weight: 500; padding: 2px 7px; border-radius: 999px;
        border: 1px solid var(--border-subtle); color: var(--fg-muted); background: var(--bg-surface-2);
      }
      .ks-env-pill.custom {
        color: var(--accent);
        border-color: color-mix(in srgb, var(--accent) 32%, var(--border-subtle));
        background: color-mix(in srgb, var(--accent) 10%, transparent);
      }
      .ks-env-pill.ok { color: #22c55e; border-color: rgba(34,197,94,.3); background: rgba(34,197,94,.08); }
      .ks-env-pill.warn { color: #f59e0b; border-color: rgba(245,158,11,.3); background: rgba(245,158,11,.08); }
      .ks-env-val { font-size: 12.5px; color: var(--fg-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .ks-env-note { font-size: 12px; color: var(--fg-muted); }
      .ks-env-actions { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }
      .ks-danger-icon:hover { color: var(--danger, #e5484d); }
      .ks-env-empty { padding: 24px 16px; text-align: center; }
      .ks-env-empty-title { font-size: 14px; font-weight: 600; color: var(--fg-primary); margin-bottom: 4px; }
      .ks-env-empty-desc { font-size: 12.5px; color: var(--fg-muted); line-height: 1.5; }
      @media (max-width: 640px) {
        .ks-env-grid { grid-template-columns: 1fr; }
        .ks-env-footer { flex-direction: column; align-items: stretch; }
        .ks-env-row { flex-direction: column; align-items: stretch; gap: 8px; }
        .ks-env-actions { justify-content: flex-end; }
      }

      .key-metadata-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:18px}
      .key-metadata-grid>.stat{display:flex;justify-content:space-between;align-items:center;gap:10px}
      .key-meta-label{font-size:12px;color:var(--fg-3)}
      .key-meta-value{font-size:14px;font-weight:500;margin-top:4px;overflow-wrap:anywhere}
      @media(max-width:640px){
        .key-metadata-grid{grid-template-columns:1fr 1fr}
        .key-metadata-grid>.stat{flex-direction:column;align-items:flex-start;justify-content:flex-start;gap:4px}
        .key-metadata-grid>.stat:first-child{flex-direction:row;align-items:center;justify-content:space-between}
        .key-metadata-grid>.stat:last-child{grid-column:1/-1;flex-direction:row;align-items:center;justify-content:space-between}
      }
      .ks-back-link { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--fg-3); text-decoration: none; -webkit-tap-highlight-color: transparent; }
      .ks-back-link:hover { color: var(--fg); }
      .ks-nav-tile { -webkit-tap-highlight-color: transparent; }
      @media (hover: none) { .ks-nav-tile:hover { background: inherit !important; } }
      .row.ks-row { display: flex !important; flex-direction: row !important; flex-wrap: nowrap !important; align-items: center !important; justify-content: space-between !important; gap: 16px !important; }
      .row.ks-row > div:first-child { flex: 1 1 auto !important; min-width: 0 !important; }
      .row.ks-row > .switch, .row.ks-row > .btn, .row.ks-row > .badge, .row.ks-row > .cluster, .row.ks-row > .env-kebab-wrap { flex-shrink: 0 !important; }
      @media (max-width: 640px) {
        .row.ks-row.action-row,
        .row.ks-row:has(.danger-zone-btn, .friendly-zone-btn, .krix-custom-dropdown) {
          flex-direction: column !important;
          align-items: stretch !important;
          gap: 12px !important;
        }
        .row.ks-row.action-row > .btn,
        .row.ks-row:has(.danger-zone-btn, .friendly-zone-btn) > .btn {
          width: 100% !important;
          min-width: 0 !important;
        }
      }

    </style>

    <div class="ks-shell">
      ${keyHeaderHtml}
      ${bodyBySection[section]}
    </div>

    <div id="renameKeySettingsModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="renameKeySettingsTitle" onclick="if(event.target===this) closeRenameKeySettingsModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="renameKeySettingsTitle">Rename ${key.type === "oauth" ? "app" : "API key"}</h3>
        <p class="modal-text">${key.type === "oauth" ? "Choose a new display name for this authorized app." : "Enter a new name (4–16 characters)."}</p>
        <div class="modal-body">
          <input type="text" id="renameKeySettingsInput" class="input" minlength="4" maxlength="16" value="${keyName}" aria-label="New name">
        </div>
        <div class="modal-actions" style="margin-top:0;">
          <button type="button" class="btn" onclick="closeRenameKeySettingsModal()">Cancel</button>
          <button type="button" id="renameKeySettingsSubmitBtn" class="btn primary" onclick="submitRenameKeySettings()">Save changes</button>
        </div>
      </div>
    </div>

    <div id="resetKeyToolsModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="resetKeyToolsTitle" onclick="if(event.target===this) closeResetKeyToolsModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="resetKeyToolsTitle">Reset tool permissions?</h3>
        <p class="modal-text">Remove this key's own tool choices so it follows your workspace defaults again.</p>
        <div class="modal-actions">
          <button type="button" class="btn" onclick="closeResetKeyToolsModal()">Cancel</button>
          <button type="button" id="resetKeyToolsConfirmBtn" class="btn danger" onclick="submitResetKeyToolOverrides()">Reset defaults</button>
        </div>
      </div>
    </div>

    <div id="deleteKeySettingsModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="deleteKeySettingsTitle" onclick="if(event.target===this) closeDeleteKeySettingsModal()">
      <div class="modal-card">
        <h3 class="modal-title" id="deleteKeySettingsTitle">Delete ${key.type === "oauth" ? "OAuth access" : "API key"}?</h3>
        <p class="modal-text">Permanently delete "${keyName}"? Any connected clients will lose access immediately.</p>
        <div class="modal-actions">
          <button type="button" class="btn" onclick="closeDeleteKeySettingsModal()">Cancel</button>
          <button type="button" id="deleteKeySettingsConfirmBtn" class="btn danger" onclick="submitDeleteKeySettings()">Delete</button>
        </div>
      </div>
    </div>

    <script>
      const credentialReady = {
        github: ${Boolean(params.credentialAvailability?.github)},
        render: ${Boolean(params.credentialAvailability?.render)}
      };
      const workspaceCredentialReady = {
        github: ${Boolean(params.credentialAvailability?.workspaceGithub ?? params.credentialAvailability?.github)},
        render: ${Boolean(params.credentialAvailability?.workspaceRender ?? params.credentialAvailability?.render)}
      };
      const keyOverrideConfigured = {
        github: ${Boolean(githubSecret)},
        render: ${Boolean(renderSecret)}
      };
      const credentialMessages = {
        github: ${JSON.stringify(credentialRequiredMessage("github", undefined, "key")).replace(/</g, "\\u003c")},
        render: ${JSON.stringify(credentialRequiredMessage("render", undefined, "key")).replace(/</g, "\\u003c")}
      };
      const RAW_KEY_ID = ${jsKeyId};
      const EYE_SVG = '${renderSvg("eye", 15)}';
      const EYE_OFF_SVG = '${renderSvg("eye-off", 15)}';
      const COPY_SVG = '${renderSvg("copy", 15)}';
      const CHECK_SVG = '${renderSvg("check", 15)}';
      const LOCK_SVG = '${renderSvg("lock", 15)}';
      const UNLOCK_SVG = '${renderSvg("unlock", 15)}';

      let savedChipTimer = null;
      function flashSavedChip() {
        const chip = document.getElementById('ksSavedChip');
        if (!chip) return;
        chip.classList.add('is-visible');
        if (savedChipTimer) clearTimeout(savedChipTimer);
        savedChipTimer = setTimeout(() => chip.classList.remove('is-visible'), 2000);
      }

      function showToast(message, type) {
        if (window.showToast) window.showToast(message, type || 'success');
      }

      async function copyRawKeyId(btn) {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(RAW_KEY_ID);
          }
          showToast('Key ID copied', 'success');
        } catch (e) {
          showToast('Copy failed', 'error');
        }
      }

      function getKeyToolPageSize() {
        const saved = Number(localStorage.getItem('krix-page-size') || 0);
        if (saved >= 5 && saved <= 100) return saved;
        const w = window.innerWidth;
        if (w <= 640) return 10;
        if (w <= 1024) return 18;
        return 24;
      }
      let keyToolPage = 1;
      let keyToolCategory = 'All';
      let overrideEditing = { github: false, render: false };

      function visibleKeyToolRows() {
        const query = (document.getElementById('keyToolSearch')?.value || '').toLowerCase().trim();
        return Array.from(document.querySelectorAll('.key-tool-row')).filter(row => {
          const rowCat = row.dataset.cat || '';
          const categoryMatch = keyToolCategory === 'All'
            || rowCat === keyToolCategory
            || (keyToolCategory === 'Sandbox' && (rowCat === 'Sandbox' || rowCat === 'Files' || rowCat === 'Search'));
          return categoryMatch && (!query || (row.dataset.search || '').includes(query));
        });
      }

      function updateEnabledToolBadge() {
        const badge = document.getElementById('keyToolsEnabledBadge');
        if (!badge) return;
        const onCount = document.querySelectorAll('.key-tool-check:checked').length;
        badge.textContent = onCount + ' enabled';
      }

      function renderKeyToolsPage() {
        const allRows = Array.from(document.querySelectorAll('.key-tool-row'));
        if (!allRows.length) return;
        const matches = visibleKeyToolRows();
        const emptyEl = document.getElementById('keyToolsEmpty');
        const listEl = document.getElementById('keyToolGrid');
        if (emptyEl) emptyEl.hidden = matches.length > 0;
        if (listEl) listEl.hidden = matches.length === 0;

        const pageSize = getKeyToolPageSize();
        const pages = Math.max(1, Math.ceil(matches.length / pageSize));
        keyToolPage = Math.min(Math.max(1, keyToolPage), pages);
        const start = (keyToolPage - 1) * pageSize;
        const pageItems = matches.slice(start, start + pageSize);
        allRows.forEach(row => row.hidden = true);
        pageItems.forEach(row => row.hidden = false);
        const info = document.getElementById('keyToolsPageInfo');
        const prev = document.getElementById('keyToolsPrev');
        const next = document.getElementById('keyToolsNext');
        const end = start + pageItems.length;
        if (info) info.textContent = matches.length ? (window.innerWidth <= 640 ? ('Page ' + keyToolPage + ' of ' + pages) : ('Showing ' + (start + 1) + '–' + end + ' of ' + matches.length + ' · Page ' + keyToolPage + ' of ' + pages)) : 'No matching tools';
        if (prev) prev.disabled = keyToolPage <= 1 || !matches.length;
        if (next) next.disabled = keyToolPage >= pages || !matches.length;
      }

      function providerReady(provider) {
        const inputId = provider === 'github' ? 'customGithubToken' : 'customRenderKey';
        if (overrideEditing[provider]) {
          const val = (document.getElementById(inputId)?.value || '').trim();
          if (val) return true;
          return Boolean(workspaceCredentialReady[provider]);
        }
        return Boolean(keyOverrideConfigured[provider] || workspaceCredentialReady[provider] || credentialReady[provider]);
      }

      async function onKeyToolToggle(input) {
        const requires = input.closest('.key-tool-row')?.dataset.requires || '';
        const toolName = input.value;
        const enabled = input.checked;
        if (enabled && requires && !providerReady(requires)) {
          input.checked = false;
          showToast('"' + toolName + '" ' + credentialMessages[requires].replace(/^This tool /, ''), 'error');
          return;
        }
        input.disabled = true;
        try {
          const res = await fetch('/settings/api/tool-toggle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: ${jsKeyId}, toolName: toolName, enabled: enabled })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to toggle tool.');
          updateEnabledToolBadge();
          flashSavedChip();
          showToast(toolName + (enabled ? ' enabled' : ' disabled'), 'success');
        } catch (err) {
          input.checked = !enabled;
          showToast(err.message || 'Failed to toggle tool', 'error');
        } finally {
          input.disabled = false;
        }
      }

      const workspaceGlobalLocked = ${globalLocked ? "true" : "false"};
      const globalModeBtn = document.getElementById('globalModeBtn');
      if (globalModeBtn) {
        globalModeBtn.addEventListener('click', async () => {
          const nextInherits = globalModeBtn.dataset.inherits !== 'true';
          const mode = nextInherits === !workspaceGlobalLocked
            ? 'follow'
            : (nextInherits ? 'accept' : 'block');
          globalModeBtn.disabled = true;
          try {
            const res = await fetch('/settings/api/key-global-mode', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ keyId: ${jsKeyId}, mode: mode })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) throw new Error(data.error || 'Could not update this key.');
            globalModeBtn.dataset.inherits = data.accepts ? 'true' : 'false';
            globalModeBtn.innerHTML = (data.accepts ? LOCK_SVG : UNLOCK_SVG) + '<span>' + (data.accepts ? 'Disable' : 'Enable') + '</span>';
            flashSavedChip();
            showToast(data.accepts ? 'Now inherits global tool changes' : 'Now ignores global tool changes', 'success');
            setTimeout(() => location.reload(), 450);
          } catch (err) {
            showToast(err.message || 'Could not update this key.', 'error');
          } finally {
            globalModeBtn.disabled = false;
          }
        });
      }

      function changeKeyToolsPage(delta) { keyToolPage += delta; renderKeyToolsPage(); }
      function filterKeyTools() { keyToolPage = 1; renderKeyToolsPage(); }
      function selectKeyToolCategory(category, button) {
        keyToolCategory = category;
        keyToolPage = 1;
        document.querySelectorAll('.category-filter-pill').forEach(item => {
          item.classList.toggle('active', item === button);
        });
        renderKeyToolsPage();
      }
      window.addEventListener('resize', renderKeyToolsPage, { passive: true });

      let initialGithubSecret = ${JSON.stringify(githubSecret || "")};
      let initialRenderSecret = ${JSON.stringify(renderSecret || "")};

      function setKeyStatusLabel(active) {
        const label = document.getElementById('keyStatusText');
        const pill = document.getElementById('keyStatusBadge');
        if (label) label.textContent = active ? 'Active' : 'Disabled';
        if (pill) {
          pill.classList.toggle('is-on', active);
          pill.classList.toggle('is-off', !active);
        }
      }
      function syncKeyActiveButton(active) {
        const btn = document.getElementById('keyActiveToggleBtn');
        if (!btn) return;
        btn.dataset.active = active ? 'true' : 'false';
        btn.innerHTML = (active ? LOCK_SVG : UNLOCK_SVG) + '<span>' + (active ? 'Disable Key' : 'Enable Key') + '</span>';
      }
      async function toggleKeyActiveStatus() {
        const btn = document.getElementById('keyActiveToggleBtn');
        const currentlyActive = btn?.dataset.active !== 'false';
        const nextActive = !currentlyActive;
        setKeyStatusLabel(nextActive);
        syncKeyActiveButton(nextActive);
        if (btn) btn.disabled = true;
        try {
          const response = await fetch('/api/keys/${urlKeyId}/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ disabled: !nextActive })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.success === false) throw new Error(data.error || 'Could not update this key.');
          flashSavedChip();
          showToast(nextActive ? 'Key enabled' : 'Key disabled', 'success');
        } catch (error) {
          setKeyStatusLabel(currentlyActive);
          syncKeyActiveButton(currentlyActive);
          showToast(error.message || 'Could not update this key.', 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      function setCredBarVisible(show) {
        const bar = document.getElementById('keyCredActionsBar');
        if (!bar) return;
        bar.hidden = !show;
        bar.setAttribute('aria-hidden', show ? 'false' : 'true');
      }

      window.addEventListener('beforeunload', (e) => {
        if (overrideEditing.github || overrideEditing.render) {
          e.preventDefault();
          e.returnValue = '';
        }
      });

      function cancelKeySettings() {
        if (overrideEditing.github) {
          const input = document.getElementById('customGithubToken');
          if (input) input.value = initialGithubSecret;
          const view = document.getElementById('githubCredentialView');
          const edit = document.getElementById('githubCredentialEdit');
          if (view) view.style.display = 'flex';
          if (edit) edit.style.display = 'none';
          overrideEditing.github = false;
        }
        if (overrideEditing.render) {
          const input = document.getElementById('customRenderKey');
          if (input) input.value = initialRenderSecret;
          const view = document.getElementById('renderCredentialView');
          const edit = document.getElementById('renderCredentialEdit');
          if (view) view.style.display = 'flex';
          if (edit) edit.style.display = 'none';
          overrideEditing.render = false;
        }
        setCredBarVisible(false);
      }

      async function ensureIdentityRaw(el) {
        if (el.dataset.raw) return el.dataset.raw;
        const url = el.dataset.fetchUrl;
        if (!url) return '';
        try {
          const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.key) throw new Error(data.error || 'Could not load this key.');
          el.dataset.raw = data.key;
          el.dataset.masked = data.key.slice(0, 4) + '••••••••' + data.key.slice(-4);
          return data.key;
        } catch (err) {
          showToast(err.message || 'Could not load this key.', 'error');
          return '';
        }
      }

      async function toggleKeyIdentityReveal(id, button) {
        const el = document.getElementById(id);
        if (!el) return;
        const visible = el.dataset.isVisible === 'true';
        if (!visible) {
          const raw = await ensureIdentityRaw(el);
          if (!raw) return;
        }
        el.textContent = visible ? el.dataset.masked : el.dataset.raw;
        el.dataset.isVisible = visible ? 'false' : 'true';
        if (button) button.innerHTML = visible ? EYE_SVG : EYE_OFF_SVG;
      }

      async function copyKeyIdentity(id, button) {
        const el = document.getElementById(id);
        if (!el) return;
        const raw = await ensureIdentityRaw(el);
        if (!raw) return;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(raw);
          }
          if (button) {
            button.innerHTML = CHECK_SVG;
            setTimeout(() => { button.innerHTML = COPY_SVG; }, 1600);
          }
          showToast('Copied to clipboard', 'success');
        } catch (e) {
          showToast('Copy failed', 'error');
        }
      }

      function editOverride(provider) {
        overrideEditing[provider] = true;
        const view = document.getElementById(provider + 'CredentialView');
        const edit = document.getElementById(provider + 'CredentialEdit');
        if (view) view.style.display = 'none';
        if (edit) edit.style.display = 'flex';
        const input = document.getElementById(provider === 'github' ? 'customGithubToken' : 'customRenderKey');
        input?.focus();
        setCredBarVisible(true);
      }

      function toggleOverrideReveal(provider, button) {
        const id = provider === 'github' ? 'githubCredentialMasked' : 'renderCredentialMasked';
        const el = document.getElementById(id);
        if (!el) return;
        const raw = el.dataset.raw || '';
        if (!raw) return;
        const isVisible = el.dataset.visible === 'true';
        el.textContent = isVisible ? (raw.slice(0, 4) + '••••••••' + raw.slice(-4)) : raw;
        el.dataset.visible = isVisible ? 'false' : 'true';
        if (button) button.innerHTML = isVisible ? EYE_SVG : EYE_OFF_SVG;
      }

      function toggleOverrideInput(id, button) {
        const input = document.getElementById(id);
        if (!input) return;
        input.type = input.type === 'password' ? 'text' : 'password';
        if (button) button.innerHTML = input.type === 'password' ? EYE_SVG : EYE_OFF_SVG;
      }

      async function saveKeySettings() {
        const button = document.getElementById('saveKeySettingsButton');
        if (button) { button.disabled = true; button.textContent = 'Saving...'; }
        const body = {};
        if (overrideEditing.github) body.githubToken = document.getElementById('customGithubToken')?.value || '';
        if (overrideEditing.render) body.renderApiKey = document.getElementById('customRenderKey')?.value || '';
        try {
          const response = await fetch('/api/keys/${urlKeyId}/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data.success === false) throw new Error(data.error || 'Could not save credentials.');
          const credentialsChanged = overrideEditing.github || overrideEditing.render;
          overrideEditing.github = false;
          overrideEditing.render = false;
          setCredBarVisible(false);
          flashSavedChip();
          showToast('Credentials saved', 'success');
          if (credentialsChanged) setTimeout(() => window.location.reload(), 450);
        } catch (error) {
          showToast(error.message || 'Failed to save credentials', 'error');
        } finally {
          if (button) { button.disabled = false; button.textContent = 'Save changes'; }
        }
      }

      function resetKeyToolOverrides() {
        const modal = document.getElementById('resetKeyToolsModal');
        if (modal) {
          if (modal.parentNode !== document.body) document.body.appendChild(modal);
          modal.hidden = false;
          modal.style.display = 'flex';
        }
      }
      function closeResetKeyToolsModal() {
        const modal = document.getElementById('resetKeyToolsModal');
        if (modal) { modal.hidden = true; modal.style.display = 'none'; }
      }
      async function submitResetKeyToolOverrides() {
        const btn = document.getElementById('resetKeyToolsConfirmBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Resetting...'; }
        try {
          const res = await fetch('/settings/api/tools/reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyId: ${jsKeyId} })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) throw new Error(data.error || 'Could not reset tool permissions.');
          closeResetKeyToolsModal();
          showToast('Tool permissions reset to defaults', 'success');
          setTimeout(() => location.reload(), 450);
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Reset defaults'; }
          showToast(err.message || 'Could not reset tool permissions.', 'error');
        }
      }

      const isOAuthKeyType = ${JSON.stringify(key.type === "oauth")};
      function openRenameKeySettingsModal() {
        const modal = document.getElementById('renameKeySettingsModal');
        const input = document.getElementById('renameKeySettingsInput');
        if (input) input.value = ${JSON.stringify(rawKeyName)};
        if (modal) {
          if (modal.parentNode !== document.body) document.body.appendChild(modal);
          modal.hidden = false;
          modal.style.display = 'flex';
          setTimeout(() => { input?.focus(); input?.select(); }, 50);
        }
      }
      function closeRenameKeySettingsModal() {
        const modal = document.getElementById('renameKeySettingsModal');
        if (modal) { modal.hidden = true; modal.style.display = 'none'; }
      }
      async function submitRenameKeySettings() {
        const input = document.getElementById('renameKeySettingsInput');
        const newName = (input?.value || '').trim();
        if (newName.length < 4 || newName.length > 16) {
          showToast('Name must be 4–16 characters long', 'error');
          return;
        }
        const btn = document.getElementById('renameKeySettingsSubmitBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
        try {
          const url = isOAuthKeyType ? '/oauth/authorizations/${urlKeyId}' : '/api/keys/${urlKeyId}';
          const payload = isOAuthKeyType ? { name: newName } : { label: newName };
          const res = await fetch(url, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.ok === false || data.success === false) throw new Error(data.error || 'Rename failed');
          showToast('Renamed successfully', 'success');
          closeRenameKeySettingsModal();
          setTimeout(() => window.location.reload(), 350);
        } catch (err) {
          showToast(err.message || 'Rename failed', 'error');
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = 'Save changes'; }
        }
      }

      function openDeleteKeySettingsModal() {
        const modal = document.getElementById('deleteKeySettingsModal');
        if (modal) {
          if (modal.parentNode !== document.body) document.body.appendChild(modal);
          modal.hidden = false;
          modal.style.display = 'flex';
        }
      }
      function closeDeleteKeySettingsModal() {
        const modal = document.getElementById('deleteKeySettingsModal');
        if (modal) { modal.hidden = true; modal.style.display = 'none'; }
      }
      async function submitDeleteKeySettings() {
        const btn = document.getElementById('deleteKeySettingsConfirmBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
        try {
          const url = isOAuthKeyType ? '/oauth/authorizations/${urlKeyId}' : '/api/keys/${urlKeyId}';
          const res = await fetch(url, { method: 'DELETE' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.ok === false || data.success === false) throw new Error(data.error || 'Delete failed');
          showToast('Deleted successfully', 'success');
          setTimeout(() => { window.location.href = '/api'; }, 400);
        } catch (err) {
          showToast(err.message || 'Delete failed', 'error');
          if (btn) { btn.disabled = false; btn.textContent = 'Delete'; }
        }
      }

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          closeResetKeyToolsModal();
          closeRenameKeySettingsModal();
          closeDeleteKeySettingsModal();
        }
      });

      window.openRenameKeySettingsModal = openRenameKeySettingsModal;
      window.closeRenameKeySettingsModal = closeRenameKeySettingsModal;
      window.submitRenameKeySettings = submitRenameKeySettings;
      window.openDeleteKeySettingsModal = openDeleteKeySettingsModal;
      window.closeDeleteKeySettingsModal = closeDeleteKeySettingsModal;
      window.submitDeleteKeySettings = submitDeleteKeySettings;

      renderKeyToolsPage();

      let pendingKsDeleteEnvName = '';

      function closeAllKsEnvKebabs() {
        document.querySelectorAll('.env-kebab-menu').forEach(m => { m.hidden = true; });
        document.querySelectorAll('.env-kebab-wrap .krix-kebab-trigger').forEach(b => b.setAttribute('aria-expanded', 'false'));
      }
      function toggleKsEnvKebab(trigger, ev) {
        if (ev) ev.stopPropagation();
        const wrap = trigger.closest('.env-kebab-wrap');
        const menu = wrap?.querySelector('.env-kebab-menu');
        if (!menu) return;
        const willOpen = menu.hidden;
        closeAllKsEnvKebabs();
        menu.hidden = !willOpen;
        trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      }
      document.addEventListener('click', (e) => {
        if (!e.target.closest('.env-kebab-wrap')) closeAllKsEnvKebabs();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          closeAllKsEnvKebabs();
          closeKsDeleteEnvModal();
        }
      });

      let isEditingKsEnv = false;
      function syncKsEnvDirty() {
        const name = (document.getElementById('ksEnvName')?.value || '').trim();
        const value = document.getElementById('ksEnvValue')?.value || '';
        const note = (document.getElementById('ksEnvNote')?.value || '').trim();
        const dirty = isEditingKsEnv || Boolean(name || value || note);
        const bar = document.getElementById('ksEnvActionsBar');
        if (bar) {
          bar.hidden = !dirty;
          bar.setAttribute('aria-hidden', String(!dirty));
        }
      }
      function toggleKsEnvInputMask(btn) {
        const inp = document.getElementById('ksEnvValue');
        if (!inp) return;
        const showing = inp.type === 'password';
        inp.type = showing ? 'text' : 'password';
        const target = btn || document.getElementById('ksEnvMaskBtn');
        if (target) {
          target.innerHTML = showing ? EYE_OFF_SVG : EYE_SVG;
          target.setAttribute('aria-pressed', String(showing));
          target.title = showing ? 'Hide value' : 'Show value';
          target.setAttribute('aria-label', showing ? 'Hide value' : 'Show value');
        }
      }
      function toggleKsEnvReveal(btn) {
        const row = btn.closest('[data-env-name]');
        const valEl = row?.querySelector('.ks-env-val');
        if (!valEl) return;
        const shown = valEl.dataset.revealed === 'true';
        valEl.textContent = shown ? (valEl.dataset.masked || '') : (valEl.dataset.secret || '');
        valEl.dataset.revealed = shown ? 'false' : 'true';
        const iconWrap = btn.querySelector('.env-reveal-icon');
        if (iconWrap) iconWrap.innerHTML = shown ? EYE_SVG : EYE_OFF_SVG;
        const lbl = btn.querySelector('.env-reveal-label');
        if (lbl) lbl.textContent = shown ? 'Show value' : 'Hide value';
        closeAllKsEnvKebabs();
      }
      async function copyKsEnvValue(btn) {
        const row = btn.closest('[data-env-name]');
        const valEl = row?.querySelector('.ks-env-val');
        const secret = valEl?.dataset.secret || '';
        closeAllKsEnvKebabs();
        try {
          await navigator.clipboard.writeText(secret);
          if (window.showToast) window.showToast('Value copied', 'success');
        } catch {
          if (window.showToast) window.showToast('Copy failed', 'error');
        }
      }
      function editKeyEnvVar(btn) {
        closeAllKsEnvKebabs();
        const nameEl = document.getElementById('ksEnvName');
        const valEl = document.getElementById('ksEnvValue');
        const noteEl = document.getElementById('ksEnvNote');
        const titleEl = document.getElementById('ksEnvFormTitle');
        const saveBtn = document.getElementById('ksSaveEnvBtn');
        const maskBtn = document.getElementById('ksEnvMaskBtn');
        if (!nameEl || !valEl) return;
        isEditingKsEnv = true;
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
        syncKsEnvDirty();
        const panel = document.getElementById('ksEnvEditorPanel');
        if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        valEl.focus();
      }
      function cancelKeyEnvEdit() {
        const nameEl = document.getElementById('ksEnvName');
        const valEl = document.getElementById('ksEnvValue');
        const noteEl = document.getElementById('ksEnvNote');
        const titleEl = document.getElementById('ksEnvFormTitle');
        const saveBtn = document.getElementById('ksSaveEnvBtn');
        const maskBtn = document.getElementById('ksEnvMaskBtn');
        isEditingKsEnv = false;
        if (nameEl) nameEl.value = '';
        if (valEl) { valEl.value = ''; valEl.type = 'password'; }
        if (noteEl) noteEl.value = '';
        if (maskBtn) {
          maskBtn.innerHTML = EYE_SVG;
          maskBtn.setAttribute('aria-pressed', 'false');
          maskBtn.title = 'Show value';
          maskBtn.setAttribute('aria-label', 'Show value');
        }
        if (titleEl) titleEl.textContent = isWorkspaceKey ? 'Add global variable' : 'Add key variable';
        if (saveBtn) saveBtn.textContent = 'Save variable';
        syncKsEnvDirty();
      }
      async function saveKeyEnvVar() {
        const name = (document.getElementById('ksEnvName')?.value || '').trim();
        const value = document.getElementById('ksEnvValue')?.value ?? '';
        const note = (document.getElementById('ksEnvNote')?.value || '').trim();
        const secret = true;
        if (!name) {
          if (window.showToast) window.showToast('Enter a variable name', 'error');
          return;
        }
        const btn = document.getElementById('ksSaveEnvBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
        try {
          const res = await fetch('/settings/api/env-vars', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scope: isWorkspaceKey ? 'global' : 'key', keyId: keyId, name, value, secret, note })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to save variable');
          if (window.showToast) window.showToast('Saved ' + name, 'success');
          setTimeout(() => window.location.reload(), 250);
        } catch (err) {
          if (window.showToast) window.showToast(err.message, 'error');
          if (btn) { btn.disabled = false; btn.textContent = 'Save variable'; }
        }
      }
      function openKsDeleteEnvModal(name) {
        closeAllKsEnvKebabs();
        pendingKsDeleteEnvName = name || '';
        const lbl = document.getElementById('ksDeleteEnvNameLabel');
        if (lbl) lbl.textContent = pendingKsDeleteEnvName;
        const m = document.getElementById('ksDeleteEnvModal');
        if (m) {
          if (m.parentNode !== document.body) document.body.appendChild(m);
          m.hidden = false;
          m.style.display = 'flex';
        }
      }
      function closeKsDeleteEnvModal() {
        pendingKsDeleteEnvName = '';
        const m = document.getElementById('ksDeleteEnvModal');
        if (m) { m.hidden = true; m.style.display = 'none'; }
      }
      async function confirmDeleteKeyEnvVar() {
        if (!pendingKsDeleteEnvName) return;
        const name = pendingKsDeleteEnvName;
        const btn = document.getElementById('ksConfirmDeleteEnvBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
        try {
          const res = await fetch('/settings/api/env-vars', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scope: isWorkspaceKey ? 'global' : 'key', keyId: keyId, name })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to delete variable');
          closeKsDeleteEnvModal();
          if (window.showToast) window.showToast('Deleted ' + name, 'success');
          setTimeout(() => window.location.reload(), 200);
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Delete variable'; }
          if (window.showToast) window.showToast(err.message, 'error');
        }
      }
    </script>
  `;

  const sectionTitles: Record<ApiKeySettingsSection, string> = {
    hub: keyName,
    identity: `${keyName} · Identity`,
    credentials: `${keyName} · Credentials`,
    env: `${keyName} · Environment`,
    tools: `${keyName} · Tools`,
    controls: `${keyName} · Controls`,
  };

  return renderPageShell({
    title: sectionTitles[section] || keyName,
    activeTab: "api",
    content,
    owner: params.owner,
    footer: true,
  });
}
