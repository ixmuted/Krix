import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import {
  updateUserPreferences,
  getEffectiveUserPreferences,
  applyMcpOutputPreferences,
} from "../src/userSettings.js";
import { SVG_ICONS } from "../src/website/icons.js";
import { renderPageShell } from "../src/website/components.js";
import { renderSettingsPage } from "../src/website/pages/settings.js";
import { renderApiKeySettingsPage } from "../src/website/pages/apiKeySettings.js";
import { renderStatsPage } from "../src/website/pages/stats.js";
import { renderStorePage } from "../src/website/pages/store.js";
import { renderUploadPage } from "../src/website/pages/upload.js";
import { StatsTracker } from "../src/stats.js";

test("UserPreferences persist all settings including theme and resolve via getEffectiveUserPreferences", () => {
  const testKey = `test-prefs-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const saved = updateUserPreferences(testKey, {
    theme: "dark",
    mcpResponseFormat: "minimal",
    maxToolOutputKb: 32,
    includeToolMeta: true,
    inlineImagePreviews: false,
    defaultPrDraft: true,
    preferSquashMerge: false,
    autoDeleteBranchHint: true,
    gitCloneDepth: 0,
    defaultStoreView: "grid",
    uiPageSize: 50,
    compactDensity: true,
    reducedMotion: true,
    relativeTimestamps: true,
  });

  assert.equal(saved.preferences?.theme, "dark");
  assert.equal(saved.preferences?.mcpResponseFormat, "minimal");
  assert.equal(saved.preferences?.maxToolOutputKb, 32);
  assert.equal(saved.preferences?.includeToolMeta, true);
  assert.equal(saved.preferences?.inlineImagePreviews, false);
  assert.equal(saved.preferences?.defaultPrDraft, true);
  assert.equal(saved.preferences?.preferSquashMerge, false);
  assert.equal(saved.preferences?.autoDeleteBranchHint, true);
  assert.equal(saved.preferences?.gitCloneDepth, 0);
  assert.equal(saved.preferences?.defaultStoreView, "grid");
  assert.equal(saved.preferences?.uiPageSize, 50);
  assert.equal(saved.preferences?.compactDensity, true);
  assert.equal(saved.preferences?.reducedMotion, true);

  const loaded = getEffectiveUserPreferences(testKey);
  assert.equal(loaded.theme, "dark");
  assert.equal(loaded.mcpResponseFormat, "minimal");
  assert.equal(loaded.maxToolOutputKb, 32);
  assert.equal(loaded.gitCloneDepth, 0);

  const effective = getEffectiveUserPreferences("nonexistent-subkey", testKey);
  assert.equal(effective.theme, "dark");
  assert.equal(effective.defaultPrDraft, true);
  assert.equal(effective.preferSquashMerge, false);
});

test("applyMcpOutputPreferences actually enforces inlineImagePreviews, maxToolOutputKb, mcpResponseFormat, and includeToolMeta", () => {
  // 1. inlineImagePreviews: false strips image blocks
  const withImage = {
    content: [
      { type: "text", text: "Hello world" },
      { type: "image", data: "base64data", mimeType: "image/png" },
    ],
  };
  const stripped = applyMcpOutputPreferences(
    withImage,
    { inlineImagePreviews: false },
    42,
  );
  assert.equal(stripped.content.length, 2);
  assert.equal(stripped.content[1].type, "text");
  assert.match(stripped.content[1].text, /Inline image preview omitted/i);

  // 2. maxToolOutputKb (minimum 16 KB) truncates large text payloads
  const bigText = "A".repeat(40 * 1024);
  const truncated = applyMcpOutputPreferences(
    { content: [{ type: "text", text: bigText }] },
    { maxToolOutputKb: 16 },
    15,
  );
  assert.ok(
    Buffer.byteLength(truncated.content[0].text, "utf8") <= 16 * 1024 + 64,
    "Output should be truncated to 16 KB",
  );
  assert.match(truncated.content[0].text, /Output truncated at 16 KB/i);

  // 3. mcpResponseFormat: "minimal" collapses excessive blank lines
  const verboseText = "Line 1\n\n\n\n\nLine 2   ";
  const minimized = applyMcpOutputPreferences(
    { content: [{ type: "text", text: verboseText }] },
    { mcpResponseFormat: "minimal" },
    10,
  );
  assert.equal(minimized.content[0].text, "Line 1\n\nLine 2");

  // 4. includeToolMeta: true attaches _meta with durationMs & responseFormat
  const withMeta = applyMcpOutputPreferences(
    { content: [{ type: "text", text: "Done" }] },
    { includeToolMeta: true, mcpResponseFormat: "detailed" },
    123,
  );
  assert.ok(withMeta._meta, "_meta should be attached");
  assert.equal(withMeta._meta.durationMs, 123);
  assert.equal(withMeta._meta.responseFormat, "detailed");
});

test("Icons use official MCP SVG logo and clean redesigned theme SVGs", () => {
  // Official Model Context Protocol logo path from modelcontextprotocol/docs favicon.svg
  assert.ok(SVG_ICONS.mcp, "SVG_ICONS.mcp should exist");
  assert.ok(
    SVG_ICONS.mcp.includes("M18 84.8528L85.8822"),
    "SVG_ICONS.mcp should use official MCP logo path",
  );
  assert.ok(
    SVG_ICONS["settings-gemini"].includes("M18 84.8528L85.8822"),
    "AI & MCP icon should use official MCP logo path",
  );

  // Clean redesigned theme switcher icons
  for (const name of ["monitor", "sun", "moon"] as const) {
    assert.ok(SVG_ICONS[name], `SVG_ICONS.${name} should exist`);
    assert.ok(
      SVG_ICONS[name].includes("<"),
      `SVG_ICONS.${name} should contain valid SVG markup`,
    );
  }
  assert.ok(SVG_ICONS.monitor.includes("<rect"), "monitor icon should have screen rect");
  assert.ok(SVG_ICONS.sun.includes("<circle"), "sun icon should have center circle");
  assert.ok(SVG_ICONS.moon.includes("<path"), "moon icon should have crescent path");
});

test("Footer renders ONLY on homepage and server preferences hydrate in renderPageShell", () => {
  const homeHtml = renderPageShell({
    title: "Home",
    activeTab: "home",
    content: "<p>Welcome</p>",
    footer: true,
  });
  assert.ok(homeHtml.includes('<footer class="hm-footer"'), "Homepage should render full homepage footer");

  const authGatedHtml = renderPageShell({
    title: "Usage",
    activeTab: "stats",
    content: '<div class="auth-gate auth-required-viewport">Sign in required</div>',
  });
  assert.ok(
    authGatedHtml.includes('<footer class="hm-footer"'),
    "Signed-out auth-gated pages should also render the full homepage footer",
  );

  for (const tab of ["settings", "api", "stats", "store", "tools", "upload"] as const) {
    const html = renderPageShell({
      title: tab,
      activeTab: tab,
      content: `<p>${tab}</p>`,
      footer: true,
    });
    assert.ok(
      !html.includes("<footer"),
      `Tab "${tab}" must NOT render footer even if footer:true is passed`,
    );
  }

  // Persist server preferences for a test user and verify renderPageShell hydrates them into <head>
  const email = `hydrate-${Date.now()}@example.com`;
  updateUserPreferences(
    `workspace:${email}`,
    {
      theme: "light",
      defaultStoreView: "grid",
      uiPageSize: 50,
      compactDensity: true,
    },
    email,
  );

  const hydratedHtml = renderPageShell({
    title: "Store",
    activeTab: "store",
    content: "<p>Store</p>",
    owner: { email, name: "Hydrate Tester" },
  });
  assert.ok(hydratedHtml.includes('class="surface-app"'), "Store uses dark charcoal surface-app");
  assert.ok(
    hydratedHtml.includes("krix-store-view") && hydratedHtml.includes('"grid"'),
    "Head bootstrap should hydrate defaultStoreView",
  );
  assert.ok(
    hydratedHtml.includes("krix-page-size") && hydratedHtml.includes("50"),
    "Head bootstrap should hydrate uiPageSize",
  );
  assert.ok(
    hydratedHtml.includes("window.setThemeMode") &&
      hydratedHtml.includes("/settings/api/preferences"),
    "setThemeMode should persist theme to /settings/api/preferences",
  );
});

test("Global Settings page uses Claude-style centered dialog, dark charcoal bg, MCP logo, theme segmented toggle, redesigned env vault, and no footer", () => {
  const appearanceHtml = renderSettingsPage({
    base: "https://krix.example",
    section: "appearance",
    owner: { email: "ankit@example.com", name: "Ankit" },
    keys: [],
    keySettings: { preferences: { theme: "dark" } },
    userQuota: {},
    toolsCatalog: [],
    credentialAvailability: {},
  });

  assert.ok(appearanceHtml.includes('class="surface-app"'), "Settings must use dark charcoal surface-app");
  assert.ok(appearanceHtml.includes('class="cs-stage"'), "Settings must use centered modal stage");
  assert.ok(appearanceHtml.includes('class="cs-dialog"'), "Settings must use centered Claude-style dialog");
  assert.ok(appearanceHtml.includes("max-width: 900px"), "Settings dialog should not take full screen on desktop");
  assert.ok(appearanceHtml.includes("theme-segmented"), "Appearance should use 3-icon segmented theme switcher");
  assert.ok(appearanceHtml.includes("M18 84.8528L85.8822"), "Sidebar AI & MCP item should use official MCP logo");
  assert.ok(!appearanceHtml.includes("<footer"), "Settings must NOT render footer");

  const envHtml = renderSettingsPage({
    base: "https://krix.example",
    section: "env",
    owner: { email: "ankit@example.com", name: "Ankit" },
    keys: [],
    keySettings: {
      envVars: [
        { name: "OPENAI_API_KEY", value: "sk-test-1234567890", secret: true, note: "Prod key" },
      ],
    },
    userQuota: {},
    toolsCatalog: [],
    credentialAvailability: {},
  });
  assert.ok(envHtml.includes("env-vault-card"), "Configured variables should use redesigned env-vault-card");
  assert.ok(envHtml.includes("env-vault-row"), "Configured variables should render structured vault rows");
  assert.ok(envHtml.includes("OPENAI_API_KEY"), "Variable name should be rendered");
  assert.ok(!envHtml.includes("<footer"), "Env settings must NOT render footer");
});

test("Per-Key API Key Settings page uses Claude-style centered dialog, single 5-section group without Management, no Inherited global variables, redesigned env vault, and no footer", () => {
  const mockKey = {
    id: "key-abc-123",
    label: "Cursor Desktop",
    type: "api_key",
    createdAt: Date.now() - 86400_000,
    totalRequests: 42,
  };

  const hubHtml = renderApiKeySettingsPage({
    base: "https://krix.example",
    section: "hub",
    owner: { email: "ankit@example.com", name: "Ankit" },
    key: mockKey,
    toolsCatalog: [],
    keySettings: { envVars: [] },
    globalKeySettings: {
      envVars: [{ name: "GLOBAL_SECRET", value: "top-secret-val", secret: true }],
    },
  });

  assert.ok(hubHtml.includes('class="surface-app"'), "Per-key settings must use dark charcoal surface-app");
  assert.ok(hubHtml.includes('class="ks-stage"'), "Per-key settings must use centered modal stage");
  assert.ok(hubHtml.includes('class="ks-dialog"'), "Per-key settings must use centered Claude-style dialog");
  assert.ok(hubHtml.includes("max-width: 900px"), "Per-key dialog should not take full screen on desktop");
  assert.ok(!hubHtml.includes("Management"), "Per-key settings must NOT have a Management section group");
  assert.ok(!hubHtml.includes("<footer"), "Per-key settings must NOT render footer");

  // All 5 sections must appear in ONE single nav group
  const navGroupMatches = hubHtml.match(/class="ks-nav-group"/g) || [];
  assert.equal(navGroupMatches.length, 1, "All 5 sections must be in one single nav group");
  for (const label of [
    "Identity &amp; tokens",
    "Credential overrides",
    "Environment variables",
    "Tool permissions",
    "Controls &amp; access",
  ]) {
    assert.ok(hubHtml.includes(label), `Sidebar must include "${label}"`);
  }

  // Env section must NOT show Inherited global variables and MUST use redesigned env-vault-card
  const envHtml = renderApiKeySettingsPage({
    base: "https://krix.example",
    section: "env",
    owner: { email: "ankit@example.com", name: "Ankit" },
    key: mockKey,
    toolsCatalog: [],
    keySettings: {
      envVars: [{ name: "KEY_ONLY_TOKEN", value: "tok_99999999", secret: true, note: "Scoped token" }],
    },
    globalKeySettings: {
      envVars: [{ name: "GLOBAL_SECRET", value: "top-secret-val", secret: true }],
    },
  });
  assert.ok(!envHtml.includes("Inherited global variables"), "Per-key env must NOT show Inherited global variables");
  assert.ok(!envHtml.includes("GLOBAL_SECRET"), "Global variables must NOT be rendered in per-key env");
  assert.ok(envHtml.includes("env-vault-card"), "Per-key env must use redesigned env-vault-card");
  assert.ok(envHtml.includes("KEY_ONLY_TOKEN"), "Key-scoped variable should be rendered");
  assert.ok(!envHtml.includes("<footer"), "Per-key env must NOT render footer");
});

test("Usage page supports >1-month history lazy loading without partial-month lock and without footer", () => {
  const html = renderStatsPage({
    base: "https://krix.example",
    owner: { email: "ankit@example.com", name: "Ankit" },
    summary: {
      totalRequests: 100,
      actualToolCalls: 90,
      errorCount: 2,
      avgDurationMs: 120,
      bytesIn: 1024,
      bytesOut: 2048,
      daily: [
        { date: "2026-11-28", requests: 5, errors: 0, actualToolCalls: 5, avgDurationMs: 100 },
        { date: "2026-12-01", requests: 10, errors: 0, actualToolCalls: 10, avgDurationMs: 110 },
      ],
      tools: [],
      keys: [],
      recentCalls: [],
      earliestRecordedDate: "2025-06-15",
    },
    scope: "global",
  });

  assert.ok(!html.includes("<footer"), "Usage page must NOT render footer");
  assert.ok(html.includes("getMinAllowedDate"), "Usage page should compute dynamic minAllowedDate for >1 month lookback");
  assert.ok(
    html.includes("ensureHistoryForOffset") && html.includes("daysInMonth"),
    "Usage page should only mark full months as loaded so partial prior months still lazy-load",
  );
  assert.ok(
    html.includes("async function renderTimelineChart"),
    "renderTimelineChart should be async to lazy-load older months when switching years",
  );
});

test("StatsTracker.loadHistoricalChunk returns historical days beyond 30 days for scoped and global queries", async () => {
  const tmpFile = path.join(
    os.tmpdir(),
    `krix-stats-hist-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  );
  const tracker = new StatsTracker(tmpFile);
  const today = new Date();
  const older = new Date(today);
  older.setUTCDate(older.getUTCDate() - 45);
  const olderKey = older.toISOString().slice(0, 10);
  const monthKey = olderKey.slice(0, 7);

  // Record a request so the key exists, then attach a 45-day-old daily record
  tracker.recordRequest({
    keyId: "key-hist-1",
    label: "Hist Key",
    type: "api_key",
    toolName: "sandbox_exec",
    isActualTool: true,
    durationMs: 100,
    statusCode: 200,
    bytesIn: 50,
    bytesOut: 100,
  });

  (tracker as any).globalDaily[olderKey] = {
    requests: 12,
    tools: 11,
    errors: 1,
  };
  const keyEntry = (tracker as any).keys.get("key-hist-1");
  keyEntry.daily = keyEntry.daily || {};
  keyEntry.dailyTools = keyEntry.dailyTools || {};
  keyEntry.dailyErrors = keyEntry.dailyErrors || {};
  keyEntry.daily[olderKey] = 7;
  keyEntry.dailyTools[olderKey] = 7;
  keyEntry.dailyErrors[olderKey] = 0;

  const globalChunk = await tracker.loadHistoricalChunk(monthKey);
  assert.ok(globalChunk[olderKey], "Global historical chunk should include 45-day-old date");
  assert.equal(globalChunk[olderKey].requests, 12);

  const scopedChunk = await tracker.loadHistoricalChunk(monthKey, new Set(["key-hist-1"]));
  assert.ok(scopedChunk[olderKey], "Scoped historical chunk should include 45-day-old date");
  assert.equal(scopedChunk[olderKey].requests, 7);

  try {
    fs.unlinkSync(tmpFile);
  } catch {}
});

test("Redesigned Keyboard shortcuts, Resource quota, and Account settings sections render cleanly", () => {
  const baseParams = {
    base: "https://krix.example",
    owner: { email: "ankit@example.com", name: "Ankit" },
    keys: [{ id: "k1", label: "Main", type: "api_key", createdAt: Date.now() }],
    keySettings: { preferences: { keyboardShortcuts: true } },
    userQuota: { dailyRequestLimit: 1000 },
    dailyRequestsToday: 850,
    toolsCatalog: [],
    credentialAvailability: {},
  };

  // 1. Keyboard shortcuts
  const shortcutsHtml = renderSettingsPage({ ...baseParams, section: "shortcuts" });
  assert.ok(shortcutsHtml.includes('class="kbd-group-card"'), "Shortcuts should use structured kbd-group-card containers");
  assert.ok(shortcutsHtml.includes("prefShortcutsQuickToggle"), "Shortcuts should include live single-key quick search toggle");
  assert.ok(shortcutsHtml.includes("Toggle navigation menu"), "Shortcuts should document Ctrl+B navigation menu toggle");
  assert.ok(shortcutsHtml.includes('data-mod-key="true"'), "Shortcuts should mark modifier keycaps for macOS Cmd swap");
  assert.ok(shortcutsHtml.includes("kbd-sep"), "Shortcuts should render clean + separators between combo keycaps");

  // 2. Resource quota
  const quotaHtml = renderSettingsPage({ ...baseParams, section: "quota" });
  assert.ok(quotaHtml.includes("quota-meter-card"), "Quota should use unified quota-meter-card");
  assert.ok(quotaHtml.includes("quota-grid-2x2"), "Quota should use balanced 2x2 limits grid");
  assert.ok(quotaHtml.includes("quota-meter-fill is-warn"), "Quota progress bar should apply warning tone at >=80%");
  assert.ok(!quotaHtml.includes("Daily request limit"), "Quota should not duplicate daily request limit in a bottom list");

  // 3. Account profile
  const accountHtml = renderSettingsPage({ ...baseParams, section: "account" });
  assert.ok(accountHtml.includes("cs-profile-rows"), "Account should use Claude-style horizontal profile rows");
  assert.ok(accountHtml.includes("cs-inline-input"), "Account should use inline right-aligned profile inputs");
  assert.ok(accountHtml.includes('id="accountDisplayName"'), "Account should preserve display name input ID");
  assert.ok(accountHtml.includes('id="accountEmailReadonly"'), "Account should preserve email input ID");
});

test("Store page places view toggle inline next to search bar, renders short date with black hover tooltip, and honors defaultStoreView", () => {
  const html = renderStorePage({
    base: "https://krix.example",
    isOwner: true,
    owner: { email: "ankit@example.com", name: "Ankit" },
    files: [
      {
        id: "file-1",
        name: "report.pdf",
        size: 102400,
        permanent: true,
        isPublic: false,
        createdAt: "2026-12-23T17:15:30.000Z",
      },
    ],
  });

  assert.ok(html.includes('class="store-toolbar-controls"'), "Toolbar should keep search and view toggle inline together");
  assert.ok(html.includes("flex-wrap: nowrap"), "Toolbar controls must not wrap toggle above search bar");
  assert.ok(html.includes("Dec 23, 2026"), "Table should display clean short date instead of raw ISO string");
  assert.ok(html.includes('class="store-date-pill"'), "Date should be wrapped in hoverable date pill");
  assert.ok(html.includes("store-date-tooltip") && html.includes("#09090b"), "Date hover should use sleek black floating tooltip");
  assert.ok(html.includes("setStoreView(prefView === 'grid' ? 'grid' : 'list', false)"), "Store page should immediately apply saved defaultStoreView preference");
  assert.ok(html.includes("localStorage.setItem('krix-store-view'"), "Manual view toggle should persist view selection");
});

test("Upload page uses compact telemetry strip, 2-column workspace, clipboard paste, and structured transfer cards", () => {
  const html = renderUploadPage("nonce-up", {
    owner: { email: "ankit@example.com", name: "Ankit" },
    maxFileMb: 25,
    maxTotalMb: 100,
    maxFiles: 20,
    storageQuotaMb: 300,
    storageUsedMb: 12.5,
    storageRole: "owner",
  });

  assert.ok(html.includes('class="up-telemetry-bar"'), "Upload should use compact single-row telemetry bar");
  assert.ok(html.includes('class="up-workspace"'), "Upload should use 2-column desktop workspace");
  assert.ok(html.includes('class="up-composer-foot"'), "Upload should use compact inline footer for Permanent toggle + Choose files");
  assert.ok(html.includes("window.addEventListener('paste'"), "Upload should support Ctrl+V paste-to-upload");
  assert.ok(html.includes("fmtEta("), "Upload rows should calculate and display ETA");
  assert.ok(html.includes("up-status-badge"), "Upload rows should display structured status badges");
  assert.ok(html.includes("URL.createObjectURL"), "Upload rows should support local image thumbnail previews");
  assert.ok(!html.includes("<footer"), "Signed-in upload page must NOT render footer");
});
