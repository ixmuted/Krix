// Reusable UI Components, Page Shell, Kebab Menus, and Modal Dialogs for Krix
// Zero Omission Policy, Strict Typing, and Contract Compatibility

import { getTokensCss } from "./tokens.css.js";
import { getClientScripts } from "./clientScripts.js";
import { renderHeader, renderFooter, renderHomeFooter, renderRecaptchaNotice } from "./shell.js";
import { renderSvg } from "./icons.js";
import { getKeySettings, isOwnerEmail } from "../userSettings.js";
export { renderAuthRequiredCard } from "./pages/authCard.js";

export function escapeHtml(str: string): string {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function renderRecaptchaScript(nonce?: string): string {
  const siteKey =
    process.env.RECAPTCHA_SITE_KEY ||
    process.env.GOOGLE_RECAPTCHA_SITE_KEY ||
    "6Ld_sample_krix_recaptcha_key";
  return `
    <script src="https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}"${nonce ? ` nonce="${escapeHtml(nonce)}"` : ""}></script>
    <script${nonce ? ` nonce="${escapeHtml(nonce)}"` : ""}>
      if (typeof grecaptcha !== 'undefined') {
        grecaptcha.ready(function() {
          // Google reCAPTCHA v3 active
        });
      }
    </script>
  `;
}

export function formatCompactCount(count: number): string {
  const n = Number(count) || 0;
  if (n <= 9999) return n.toLocaleString();
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`;
  }
  return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

export function getBaseStyles(): string {
  return getTokensCss();
}

export interface KebabItem {
  label: string;
  icon: string;
  href?: string;
  onclick?: string;
  danger?: boolean;
}

export function renderKebabMenu(items: KebabItem[], menuId: string): string {
  return `
    <div class="krix-dropdown">
      <button type="button" class="krix-kebab-trigger kebab-btn" onclick="window.toggleKebabMenu(event, '${escapeHtml(menuId)}')" aria-label="More Actions" title="Actions">
        ${renderSvg("more-vertical", 16)}
      </button>

      <div id="${escapeHtml(menuId)}" class="krix-dropdown-menu kebab-dropdown">
        ${items
          .map((item) => {
            const cleanLabel = escapeHtml(
              item.label.replace(/\.{2,}|…/g, "").trim(),
            );
            const dangerClass = item.danger ? "danger" : "";
            const iconSvg = renderSvg(item.icon, 15);

            if (item.href) {
              return `
                <a href="${escapeHtml(item.href)}" class="krix-dropdown-item ${dangerClass}">
                  ${iconSvg}
                  <span>${cleanLabel}</span>
                </a>
              `;
            }

            return `
              <button type="button" class="krix-dropdown-item ${dangerClass}" onclick="${escapeHtml(item.onclick || "")}">
                ${iconSvg}
                <span>${cleanLabel}</span>
              </button>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

export interface CustomDropdownOption {
  value: string;
  label: string;
  secondary?: string;
  selected?: boolean;
}

export function renderCustomDropdown(params: {
  id: string;
  options: CustomDropdownOption[];
  selectedValue?: string;
  onchange?: string;
  ariaLabel?: string;
  className?: string;
  style?: string;
}): string {
  const {
    id,
    options,
    selectedValue,
    onchange,
    ariaLabel,
    className = "",
    style = "",
  } = params;
  let activeOpt = options.find((o) =>
    selectedValue !== undefined ? o.value === selectedValue : o.selected,
  );
  if (!activeOpt && options.length > 0) activeOpt = options[0];
  const activeLabel = activeOpt ? activeOpt.label : "Select...";
  const safeId = escapeHtml(id);

  return `
    <div class="krix-custom-dropdown ${escapeHtml(className)}" id="${safeId}_wrapper"${style ? ` style="${escapeHtml(style)}"` : ""}>
      <button type="button" class="krix-dropdown-trigger" id="${safeId}_trigger" onclick="window.toggleCustomDropdown('${safeId}')" aria-haspopup="listbox" aria-expanded="false" aria-label="${escapeHtml(ariaLabel || activeLabel)}">
        <span class="krix-dropdown-label" id="${safeId}_label">${escapeHtml(activeLabel)}</span>
        <span class="krix-dropdown-chevron" aria-hidden="true">${renderSvg("chevron-down", 15)}</span>
      </button>
      <div class="krix-dropdown-popover" id="${safeId}_popover" role="listbox" hidden>
        ${options
          .map((opt) => {
            const isSelected = activeOpt
              ? opt.value === activeOpt.value
              : false;
            return `
          <div class="krix-dropdown-option ${isSelected ? "selected" : ""}" role="option" aria-selected="${isSelected ? "true" : "false"}" data-value="${escapeHtml(opt.value)}" onclick="window.selectCustomDropdownOption('${safeId}', '${escapeHtml(opt.value).replace(/'/g, "\\'")}', '${escapeHtml(opt.label).replace(/'/g, "\\'")}')">
            <span class="krix-dropdown-option-label">${escapeHtml(opt.label)}</span>
            ${renderSvg("check", 14, "krix-dropdown-check")}
          </div>
        `;
          })
          .join("")}
      </div>
      <select id="${safeId}" class="krix-dropdown-native" aria-hidden="true" tabindex="-1" onchange="${escapeHtml(onchange || "")}">
        ${options
          .map((opt) => {
            const isSelected = activeOpt
              ? opt.value === activeOpt.value
              : false;
            return `<option value="${escapeHtml(opt.value)}"${isSelected ? " selected" : ""}>${escapeHtml(opt.label)}</option>`;
          })
          .join("")}
      </select>
    </div>
  `;
}

export function renderCommandPaletteModal(): string {
  const views = [
    { name: "Home", path: "/", icon: "home", keywords: "dashboard overview start" },
    { name: "Upload files", path: "/upload", icon: "upload", keywords: "sandbox upload drag drop permanent save" },
    { name: "Files", path: "/store", icon: "files", keywords: "store downloads shares delete rename" },
    { name: "Tools", path: "/tools", icon: "terminal", keywords: "mcp catalog github render sandbox" },
    { name: "API keys", path: "/api", icon: "key", keywords: "tokens oauth clients revoke create" },
    { name: "Usage", path: "/stats", icon: "activity", keywords: "analytics metrics calls chart" },
    { name: "Settings", path: "/settings", icon: "settings", keywords: "preferences config hub" },
    { name: "Settings · Account", path: "/settings/account", icon: "user", keywords: "profile display name sign out delete account" },
    { name: "Settings · Environment variables", path: "/settings/env", icon: "settings-env", keywords: "env vars secrets sandbox variables global" },
  { name: "Settings · Credentials", path: "/settings/credentials", icon: "key", keywords: "github pat token render api key alias enterprise host" },
    { name: "Settings · Security & Guardrails", path: "/settings/security", icon: "shield-check", keywords: "aes 256 rsa 2048 sha 512 vault token proxy isolation lockdown read only sanitize pat scopes lock" },
    { name: "Settings · Workspace & Defaults", path: "/settings/workspace", icon: "terminal", keywords: "gh cli proxy shim timeout persistent shell git author email branch upload ttl presigned exclude" },
    { name: "Settings · AI & MCP Preferences", path: "/settings/agent", icon: "mcp", keywords: "mcp response format compact resources prompts discover tools truncation image previews metadata" },
    { name: "Settings · Git & GitHub Preferences", path: "/settings/git", icon: "github", keywords: "pull request draft commit style conventional squash merge delete branch dotfiles clone depth page size" },
    { name: "Settings · Interface & Productivity", path: "/settings/experience", icon: "layers", keywords: "store view table grid page size compact density reduced motion toast duration shortcuts auto copy timestamps" },
    { name: "Settings · Tool Permissions", path: "/settings/tools", icon: "sliders", keywords: "enable disable opt in github actions gists reset defaults" },
    { name: "Settings · Resource Quota", path: "/settings/quota", icon: "cpu", keywords: "storage limit buffer pids role tier" },
    { name: "Settings · Appearance & Alerts", path: "/settings/appearance", icon: "sun", keywords: "theme dark light system browser notifications alerts" },
    { name: "Settings · Keyboard Shortcuts", path: "/settings/shortcuts", icon: "settings-shortcuts", keywords: "keyboard shortcuts hotkeys keys ctrl k" },
    { name: "Help", path: "/help", icon: "help-circle", keywords: "docs guide faq troubleshooting" },
  ];

  return `
    <div id="krixCommandPalette" class="krix-palette-overlay" role="dialog" aria-modal="true" aria-label="Search pages and settings" onclick="if(event.target===this) window.toggleCommandPalette(false)">
      <div class="krix-palette-dialog">
        <div class="krix-palette-search">
          ${renderSvg("search", 18)}
          <input type="text" class="krix-palette-input" placeholder="Search pages, settings, or features..." autocomplete="off" oninput="filterPalette(this.value)">
          <kbd>Esc</kbd>
        </div>
        <div class="krix-palette-results">
          ${views
            .map(
              (v) => `
            <a href="${v.path}" class="krix-palette-item" data-keywords="${escapeHtml(v.keywords)}">
              ${renderSvg(v.icon, 16)}
              <span>${escapeHtml(v.name)}</span>
              <span class="krix-palette-path">${escapeHtml(v.path)}</span>
            </a>`,
            )
            .join("")}
          <div id="krixPaletteEmpty" style="display:none; padding:22px 16px; text-align:center; font-size:13px; color:var(--text-muted);">No matching pages or settings</div>
        </div>
        <div class="krix-palette-footer">
          <span><kbd>${renderSvg("arrow-up", 11)}</kbd> <kbd>${renderSvg("arrow-down", 11)}</kbd> Move</span>
          <span><kbd>${renderSvg("corner-down-left", 11)}</kbd> Open</span>
          <span style="margin-left:auto;"><kbd>Ctrl</kbd>+<kbd>K</kbd> or <kbd>/</kbd></span>
        </div>
      </div>
    </div>
  `;
}

export function renderCookieBanner(): string {
  return `
    <aside id="krixCookieBanner" class="krix-cookie-banner" role="dialog" aria-label="Cookie notice" hidden>
      <div class="krix-cookie-head">
        <span class="krix-cookie-icon" aria-hidden="true">${renderSvg("shield-check", 16)}</span>
        <strong class="krix-cookie-title">Cookie Notice</strong>
      </div>
      <p class="krix-cookie-text">Krix uses strictly necessary cookies for authentication and security. Review our <a href="/privacy">Privacy Policy</a> and <a href="/terms">Terms of Service</a>.</p>
      <div class="krix-cookie-actions">
        <button type="button" class="btn sm" data-cookie-choice="essential">Essential only</button>
        <button type="button" class="btn primary sm" data-cookie-choice="accepted">Accept</button>
      </div>
    </aside>
  `;
}

export function renderNotificationPrompt(): string {
  return `
    <aside id="krixNotifPrompt" class="krix-cookie-banner" role="dialog" aria-label="Browser notifications prompt" hidden>
      <div class="krix-cookie-head">
        <span class="krix-cookie-icon" aria-hidden="true">${renderSvg("shield-check", 16)}</span>
        <strong class="krix-cookie-title">Stay alerted on security events</strong>
      </div>
      <p class="krix-cookie-text">Enable browser notifications for new sign-in IPs, API key and OAuth changes, and workspace updates.</p>
      <div class="krix-cookie-actions">
        <button type="button" class="btn sm" data-notif-prompt="dismiss">Not now</button>
        <button type="button" class="btn primary sm" data-notif-prompt="enable">Enable</button>
      </div>
    </aside>
  `;
}

export function renderScrollProgressFab(): string {
  return "";
}

export interface PageShellOptions {
  title?: string;
  activeTab?: string;
  content: string;
  owner?: any;
  nonce?: string;
  headExtra?: string;
  pageClass?: string;
  wide?: boolean;
  narrow?: boolean;
  footer?: boolean;
  recaptchaNotice?: boolean;
}

const APP_SURFACE_TABS = new Set(["upload", "store", "tools", "api", "stats", "settings"]);

export function renderPageShell(options: PageShellOptions): string {
  const pageTitle = options.title ? escapeHtml(options.title) : "Krix";
  const nonceAttr = options.nonce ? `nonce="${escapeHtml(options.nonce)}"` : "";
  // Full homepage footer renders on the homepage ("/") and signed-out auth-gated pages.
  const isAuthGated = options.content.includes("auth-required-viewport");
  const showFooter =
    (options.activeTab === "home" || isAuthGated) && options.footer !== false;
  const ownerEmail = String(options.owner?.email || "").trim().toLowerCase();
  const serverPrefs = ownerEmail
    ? getKeySettings(isOwnerEmail(ownerEmail) ? "primary-key" : `workspace:${ownerEmail}`)?.preferences || null
    : null;
  const serverPrefsJson = JSON.stringify(serverPrefs).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${pageTitle}</title>
  <link rel="icon" type="image/svg+xml" href="/logo.svg?v=4">
  <link rel="icon" type="image/x-icon" href="/favicon.ico?v=3">
  <link rel="icon" type="image/png" sizes="48x48" href="/icon-48.png?v=3">
  <link rel="apple-touch-icon" sizes="180x180" href="/icon-192.png?v=3">
  <link rel="manifest" href="/manifest.webmanifest">
  <meta name="theme-color" content="#0b0d12">
  <meta name="description" content="Krix connects your AI tools to GitHub, Render and an isolated sandbox over MCP.">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Krix">
  <meta property="og:title" content="${pageTitle}">
  <meta property="og:description" content="Krix connects your AI tools to GitHub, Render and an isolated sandbox over MCP.">
  <meta property="og:image" content="${escapeHtml((process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, ""))}/icon-512.png">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${pageTitle}">
  <meta name="twitter:description" content="Krix connects your AI tools to GitHub, Render and an isolated sandbox over MCP.">
  <meta name="twitter:image" content="${escapeHtml((process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, ""))}/icon-512.png">
  <meta name="google-site-verification" content="j4y4eacWZlhy_F6fZE19I3wbB6n81WOTX8e0A6rnJvw">
  <script ${nonceAttr}>
    (function () {
      try {
        var sp = ${serverPrefsJson};
        if (sp && typeof sp === 'object') {
          if (sp.theme && ['system', 'light', 'dark'].indexOf(sp.theme) !== -1 && !localStorage.getItem('qw-theme')) {
            localStorage.setItem('qw-theme', sp.theme);
            localStorage.setItem('krix-theme-mode', sp.theme);
          }
          if (typeof sp.compactDensity === 'boolean') localStorage.setItem('krix-compact', sp.compactDensity ? 'true' : 'false');
          if (typeof sp.reducedMotion === 'boolean') localStorage.setItem('krix-reduced-motion', sp.reducedMotion ? 'true' : 'false');
          if (typeof sp.toastDurationMs === 'number') localStorage.setItem('krix-toast-ms', String(sp.toastDurationMs));
          if (typeof sp.keyboardShortcuts === 'boolean') localStorage.setItem('krix-shortcuts', sp.keyboardShortcuts ? 'true' : 'false');
          if (sp.defaultStoreView) localStorage.setItem('krix-store-view', sp.defaultStoreView);
          if (typeof sp.uiPageSize === 'number') localStorage.setItem('krix-page-size', String(sp.uiPageSize));
          if (typeof sp.autoCopyShareLinks === 'boolean') localStorage.setItem('krix-autocopy', sp.autoCopyShareLinks ? 'true' : 'false');
          if (typeof sp.relativeTimestamps === 'boolean') localStorage.setItem('krix-rel-time', sp.relativeTimestamps ? 'true' : 'false');
        }
        var m = localStorage.getItem('qw-theme') || (sp && sp.theme) || 'system';
        if (m !== 'dark' && m !== 'light') m = 'system';
        var dark = m === 'dark' || (m === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
        document.documentElement.classList.toggle('dark', dark);
        if (localStorage.getItem('krix-sidebar') === 'collapsed') document.documentElement.classList.add('sb-collapsed');
        if (localStorage.getItem('krix-compact') === 'true') document.documentElement.classList.add('krix-compact');
        if (localStorage.getItem('krix-reduced-motion') === 'true') document.documentElement.classList.add('krix-reduced-motion');
      } catch (e) {}
    })();
  </script>
  <style ${nonceAttr}>
    ${getTokensCss()}
    html.krix-compact .panel { padding: 14px 16px; }
    html.krix-compact .row, html.krix-compact .settings-nav-tile { padding-top: 10px; padding-bottom: 10px; }
    html.krix-reduced-motion *, html.krix-reduced-motion *::before, html.krix-reduced-motion *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  </style>
  ${options.headExtra || ""}
</head>
<body data-tab="${escapeHtml(options.activeTab || "home")}" class="${APP_SURFACE_TABS.has(options.activeTab || "") ? "surface-app" : ""}">
  <div class="app">
    ${renderHeader(options.activeTab, options.owner)}
    <div class="main">
      <main class="page${options.wide ? " wide" : ""}${options.narrow ? " narrow" : ""}${options.pageClass ? " " + escapeHtml(options.pageClass) : ""}">
        ${options.content}
        ${options.recaptchaNotice ? renderRecaptchaNotice() : ""}
      </main>
      ${showFooter ? renderHomeFooter(options.owner) : ""}
    </div>
  </div>

  <div id="krixToastContainer" aria-live="polite"></div>
  ${renderCookieBanner()}
  ${options.owner ? renderNotificationPrompt() : ""}
  ${renderCommandPaletteModal()}
  ${renderRecaptchaScript(options.nonce)}

  <script ${nonceAttr}>
    (function() {
      function applyTheme(mode) {
        var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        var isDark = mode === 'dark' || (mode === 'system' && prefersDark);
        document.documentElement.classList.toggle('dark', isDark);
        document.querySelectorAll('.theme-mode-button').forEach(function (button) {
          button.classList.toggle('active', button.dataset.themeMode === mode);
        });
      }
      var saved = localStorage.getItem('qw-theme');
      var initialMode = saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'system';
      applyTheme(initialMode);
      window.setThemeMode = function(mode) {
        var nextMode = ['system', 'light', 'dark'].includes(mode) ? mode : 'system';
        try {
          localStorage.setItem('qw-theme', nextMode);
          localStorage.setItem('krix-theme-mode', nextMode);
        } catch (e) {}
        applyTheme(nextMode);
        document.querySelectorAll('[data-theme-mode]').forEach(function (el) {
          var on = el.getAttribute('data-theme-mode') === nextMode;
          el.classList.toggle('active', on);
          el.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (${Boolean(options.owner)}) {
          fetch('/settings/api/preferences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ theme: nextMode }),
            credentials: 'same-origin'
          }).catch(function() {});
        }
      };
      window.toggleTheme = function() {
        window.setThemeMode(document.documentElement.classList.contains('dark') ? 'light' : 'dark');
      };
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', function () {
        if ((localStorage.getItem('qw-theme') || 'system') === 'system') applyTheme('system');
      });
    })();
    ${getClientScripts()}
  </script>
</body>
</html>`;
}
