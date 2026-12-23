// Web Ingestion Workbench Page
// Contract Invariants: "Drag and drop files here, or click to browse", "drop-zone", "Search files", "Permanent Storage", "switch-wrap", ">Keep<", "toastContainer", id="confirmModal" class="modal-backdrop" hidden

import {
  renderPageShell,
  renderAuthRequiredCard,
  escapeHtml,
} from "../components.js";
import { renderSvg } from "../icons.js";

export function renderUploadPage(nonce: string = "", info?: any): string {
  const isOwner = Boolean(info?.owner);
  const nonceAttr = nonce ? `nonce="${escapeHtml(nonce)}"` : "";

  if (!isOwner) {
    return renderPageShell({
      title: "Upload",
      activeTab: "upload",
      owner: null,
      nonce,
      content: renderAuthRequiredCard(
        "Upload",
        "You must sign in with your Google Account to access the Upload page.",
        "/upload",
      ),
    });
  }

  const maxFileMb = info?.maxFileMb ?? 25;
  const maxTotalMb = info?.maxTotalMb ?? 100;
  const maxFiles = info?.maxFiles ?? 20;
  const storageQuotaMb: number | undefined = info?.storageQuotaMb;
  const storageUsedMb: number = info?.storageUsedMb ?? 0;
  const storageFreeMb =
    storageQuotaMb !== undefined
      ? Math.max(0, Math.round((storageQuotaMb - storageUsedMb) * 10) / 10)
      : undefined;
  const storageRoleLabel =
    info?.storageRole === "owner" ? "Owner tier" : "Standard tier";
  const quotaNum = storageQuotaMb ?? maxTotalMb;
  const quotaValue = `${quotaNum} MB`;
  const quotaPct = Math.min(
    100,
    Math.max(0, Math.round((storageUsedMb / Math.max(1, quotaNum)) * 100)),
  );
  const quotaBarTone =
    quotaPct >= 95 ? " is-danger" : quotaPct >= 80 ? " is-warn" : "";
  const quotaSub =
    storageFreeMb !== undefined
      ? `${storageFreeMb} MB free &middot; ${storageRoleLabel}`
      : `Up to ${maxFiles} files`;

  const content = `
    <div class="page-head up-page-head">
      <div>
        <h1 class="page-title">Upload</h1>
        <p class="page-sub">Drop, browse, or paste files directly into your isolated sandbox.</p>
      </div>
      <div class="page-actions">
        <a href="/store" class="btn">${renderSvg("files", 15)}<span>Open files</span></a>
      </div>
    </div>

    <div class="up-telemetry-bar" aria-label="Upload session status">
      <div class="up-tele-group">
        <div class="up-tele-item">
          <span class="up-tele-ico" id="upSessionDot" aria-hidden="true">${renderSvg("terminal", 13)}</span>
          <span class="up-tele-label">Folder</span>
          <code id="valSessionFolder" class="up-tele-code">N/A</code>
        </div>
        <span class="up-tele-divider" aria-hidden="true"></span>
        <div class="up-tele-item">
          <span class="up-tele-label">Session</span>
          <span id="valUploadCount" class="up-tele-val tabular">0 files</span>
          <span id="valUploadSub" class="up-tele-muted tabular">Session active</span>
        </div>
      </div>

      <div class="up-tele-quota">
        <div class="up-tele-quota-top">
          <span class="up-tele-quota-label">Storage quota</span>
          <span class="up-tele-quota-cap mono tabular">${quotaValue}</span>
        </div>
        <div class="up-tele-quota-track" role="progressbar" aria-valuenow="${quotaPct}" aria-valuemin="0" aria-valuemax="100">
          <span class="up-tele-quota-fill${quotaBarTone}" style="width:${quotaPct}%;"></span>
        </div>
        <div class="up-tele-quota-sub tabular">
          <span>${quotaSub}</span>
          <span>&middot;</span>
          <span>${maxFileMb} MB per file</span>
        </div>
      </div>
    </div>

    <div id="session" class="up-workspace">
      <div class="panel up-composer-card">
        <div class="drop-zone dropzone up-dropzone" id="drop" tabindex="0" role="button" aria-label="Drop files to upload">
          <div class="up-drop-icon">${renderSvg("upload", 22)}</div>
          <div class="up-drop-title">Drag and drop files here, or click to browse</div>
          <div class="up-drop-sub">Multi-file &amp; chunked transfers &middot; Paste with <kbd class="up-kbd">Ctrl+V</kbd></div>
          <div class="up-drop-caps">
            <span class="up-cap-pill">Max ${maxFileMb} MB/file</span>
            <span class="up-cap-pill">Up to ${maxFiles} files/batch</span>
          </div>
        </div>
        <input id="picker" type="file" multiple hidden>

        <div class="up-composer-foot">
          <div class="switch-wrap up-retention-inline" data-feature="Permanent Storage">
            <label class="switch krix-switch" title="Store permanently instead of deleting after 24 hours">
              <input type="checkbox" id="permSave" aria-label="Permanent">
              <span class="krix-slider"></span>
            </label>
            <div class="up-retention-copy">
              <div class="up-retention-title-row">
                <label for="permSave" class="up-retention-label">Permanent</label>
                <span id="permModeChip" class="up-mode-chip">24h</span>
              </div>
              <span class="up-retention-hint">Keep in store instead of auto-expiring</span>
            </div>
          </div>

          <button type="button" id="browseBtn" class="btn primary up-browse-btn">${renderSvg("upload", 14)}<span>Choose files</span></button>
        </div>
      </div>

      <div class="panel up-queue-card">
        <div class="up-queue-head">
          <div class="up-queue-title-group">
            <h2 class="panel-title">Sandbox files</h2>
            <span class="badge tabular" id="filesCountBadge">0 files</span>
            <span id="upLiveRate" class="up-live-pill tabular" style="display:none;"></span>
          </div>
          <div class="up-queue-controls">
            <div class="search krix-pill-search up-search">
              ${renderSvg("search", 14)}
              <input type="text" id="fileFilter" class="search-input" placeholder="Search files" aria-label="Search files">
            </div>
            <button type="button" id="clearDoneBtn" class="btn up-clear-btn" style="display:none;" title="Hide completed items from this list">Clear done</button>
          </div>
        </div>
        <span id="usage" class="sr-only"></span>

        <ul id="list" class="up-list"></ul>
        <div id="emptyFilesMsg" class="up-empty">
          <div class="up-empty-icon">${renderSvg("files", 20)}</div>
          <div class="up-empty-title">No files in queue</div>
          <div class="up-empty-sub">Drop files on the left, choose from disk, or paste a clipboard image.</div>
        </div>

        <div id="uploadPagination" class="pager up-pager" style="display:none;">
          <div id="uploadPageInfo">Showing 0-0 of 0 items</div>
          <div class="cluster">
            <button type="button" class="pager-btn pager-prev" id="uploadPrevPageBtn" aria-label="Previous page">${renderSvg("chevron-left", 16)}<span>Previous</span></button>
            <span id="uploadPageIndicator" class="mono" style="font-size:12px;">1 / 1</span>
            <button type="button" class="pager-btn pager-next" id="uploadNextPageBtn" aria-label="Next page"><span>Next</span>${renderSvg("chevron-right", 16)}</button>
          </div>
        </div>

        <div class="up-queue-foot">
          <div class="err" id="upErr" role="alert"></div>
          <a href="/store" id="viewStoreLink" class="btn up-store-link" style="display:none;">${renderSvg("files", 15)}<span>Manage in Files</span></a>
        </div>
      </div>
    </div>

    <div id="toastContainer" class="toast-container" aria-live="polite"></div>

    <div id="confirmModal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div class="modal-card">
        <h3 id="modalTitle" class="modal-title">Confirm action</h3>
        <p id="modalDesc" class="modal-text"></p>
        <div class="modal-actions">
          <button type="button" class="btn" id="modalCancelBtn">Cancel</button>
          <button type="button" id="modalConfirmBtn" class="btn danger">Delete</button>
        </div>
      </div>
    </div>

    <style ${nonceAttr}>
      .up-page-head { margin-bottom: 14px; }

      /* Compact telemetry bar replacing 4 oversized stat cards */
      .up-telemetry-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 18px;
        flex-wrap: wrap;
        padding: 12px 16px;
        margin-bottom: 16px;
        border-radius: 12px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-1);
      }
      .up-tele-group {
        display: flex;
        align-items: center;
        gap: 14px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .up-tele-item {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        font-size: 13px;
        min-width: 0;
      }
      .up-tele-ico {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--text-muted);
        flex-shrink: 0;
        transition: color 0.16s ease;
      }
      .up-tele-ico.is-live { color: var(--text-primary); }
      .up-tele-label {
        font-size: 12px;
        color: var(--text-muted);
      }
      .up-tele-code {
        font-family: var(--font-mono);
        font-size: 12px;
        padding: 2px 7px;
        border-radius: 6px;
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        color: var(--text-primary);
      }
      .up-tele-val {
        font-weight: 600;
        color: var(--text-primary);
      }
      .up-tele-muted {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .up-tele-divider {
        width: 1px;
        height: 18px;
        background: var(--border-subtle);
      }
      .up-tele-quota {
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 240px;
        flex: 0 1 300px;
      }
      .up-tele-quota-top {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
        font-size: 12px;
      }
      .up-tele-quota-label { color: var(--text-secondary); font-weight: 500; }
      .up-tele-quota-cap { color: var(--text-primary); font-weight: 600; font-size: 12.5px; }
      .up-tele-quota-track {
        width: 100%;
        height: 5px;
        border-radius: 999px;
        background: var(--bg-surface-3);
        overflow: hidden;
      }
      .up-tele-quota-fill {
        display: block;
        height: 100%;
        border-radius: 999px;
        background: var(--text-primary);
        transition: width 0.25s ease;
      }
      .up-tele-quota-fill.is-warn { background: #e5a93c; }
      .up-tele-quota-fill.is-danger { background: var(--error); }
      .up-tele-quota-sub {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        color: var(--text-muted);
      }

      /* Two-column workspace on desktop, stacked on mobile */
      .up-workspace {
        display: grid;
        grid-template-columns: minmax(310px, 380px) minmax(0, 1fr);
        gap: 16px;
        align-items: start;
      }
      .up-composer-card,
      .up-queue-card {
        margin: 0 !important;
        padding: 16px !important;
        display: flex;
        flex-direction: column;
        min-width: 0;
        overflow: hidden;
      }

      /* Compact interactive dropzone */
      .up-dropzone {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 28px 20px;
        border-radius: 10px;
        border: 1.5px dashed var(--border-medium);
        background:
          radial-gradient(ellipse at 50% 0%, rgba(255, 255, 255, 0.03), transparent 70%),
          var(--bg-surface-0);
        cursor: pointer;
        transition: border-color 0.16s ease, background 0.16s ease, transform 0.16s ease;
      }
      .up-dropzone:hover,
      .up-dropzone:focus-visible {
        border-color: var(--text-secondary);
        background:
          radial-gradient(ellipse at 50% 0%, rgba(255, 255, 255, 0.055), transparent 72%),
          var(--bg-surface-1);
        outline: none;
      }
      .up-dropzone.dragover {
        border-color: var(--text-primary);
        background:
          radial-gradient(ellipse at 50% 0%, rgba(255, 255, 255, 0.08), transparent 75%),
          var(--bg-surface-1);
        transform: scale(0.995);
      }
      .up-drop-icon {
        width: 44px;
        height: 44px;
        border-radius: 11px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-2);
        color: var(--text-primary);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 12px;
      }
      .up-drop-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--text-primary);
        line-height: 1.35;
      }
      .up-drop-sub {
        margin-top: 5px;
        font-size: 12px;
        color: var(--text-secondary);
        line-height: 1.45;
      }
      .up-kbd {
        display: inline-block;
        font-family: var(--font-mono);
        font-size: 10.5px;
        padding: 1px 5px;
        border-radius: 4px;
        border: 1px solid var(--border-default);
        background: var(--bg-surface-2);
        color: var(--text-primary);
      }
      .up-drop-caps {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 14px;
      }
      .up-cap-pill {
        font-size: 11px;
        color: var(--text-muted);
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        border-radius: 999px;
        padding: 2px 9px;
      }

      /* Tight inline composer footer */
      .up-composer-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--border-subtle);
      }
      .up-retention-inline {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .up-retention-copy {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .up-retention-title-row {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .up-retention-label {
        font-size: 13px;
        font-weight: 500;
        color: var(--text-primary);
        cursor: pointer;
      }
      .up-mode-chip {
        font-size: 10.5px;
        font-weight: 600;
        padding: 1px 6px;
        border-radius: 999px;
        background: var(--bg-surface-2);
        color: var(--text-secondary);
        border: 1px solid var(--border-subtle);
      }
      .up-mode-chip.is-keep {
        background: var(--text-primary);
        color: var(--bg);
        border-color: var(--text-primary);
      }
      .up-retention-hint {
        font-size: 11.5px;
        color: var(--text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .up-browse-btn {
        height: 34px;
        padding: 0 13px;
        font-size: 13px;
        flex-shrink: 0;
      }

      /* Transfer queue & sandbox files card */
      .up-queue-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding-bottom: 12px;
        border-bottom: 1px solid var(--border-subtle);
        margin-bottom: 8px;
      }
      .up-queue-title-group {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .up-live-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 500;
        padding: 2px 8px;
        border-radius: 6px;
        background: var(--bg-surface-2);
        color: var(--text-primary);
        border: 1px solid var(--border-medium);
      }
      .up-queue-controls {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: 0 1 auto;
        min-width: 0;
      }
      .up-search {
        height: 34px !important;
        max-width: 220px !important;
        width: 200px;
      }
      .up-clear-btn {
        height: 34px;
        padding: 0 10px;
        font-size: 12px;
        flex-shrink: 0;
      }

      .up-list {
        list-style: none;
        max-height: 440px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
        padding: 2px 0;
      }
      .up-row {
        display: grid;
        grid-template-columns: 36px minmax(0, 1fr) auto;
        align-items: center;
        gap: 12px;
        padding: 10px 12px;
        border-radius: 9px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-0);
        min-width: 0;
        transition: border-color 0.15s ease, background 0.15s ease;
      }
      .up-row:hover { border-color: var(--border-medium); }
      .up-row.done { background: var(--bg-surface-1); }
      .up-row.error { border-color: rgba(239, 68, 68, 0.35); background: rgba(239, 68, 68, 0.04); }

      .up-row-thumb {
        width: 36px;
        height: 36px;
        border-radius: 8px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-2);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        flex-shrink: 0;
      }
      .up-row-thumb img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .up-row-body {
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 0;
      }
      .up-row-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-width: 0;
      }
      .up-name {
        font-family: var(--font-mono);
        font-size: 13px;
        font-weight: 500;
        color: var(--text-primary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
      }
      .up-status-badge {
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 999px;
        background: var(--bg-surface-2);
        color: var(--text-secondary);
        border: 1px solid var(--border-subtle);
        white-space: nowrap;
        flex-shrink: 0;
      }
      .up-status-badge.is-uploading {
        background: var(--bg-surface-3);
        color: var(--text-primary);
        border-color: var(--border-medium);
      }
      .up-status-badge.is-done {
        background: var(--bg-surface-2);
        color: var(--text-primary);
        border-color: var(--border-subtle);
      }
      .up-status-badge.is-error {
        background: rgba(239, 68, 68, 0.1);
        color: var(--error);
        border-color: rgba(239, 68, 68, 0.28);
      }

      .up-row-stats {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 11.5px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .up-meta {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .up-stat-chip {
        display: inline-flex;
        align-items: center;
        padding: 1px 6px;
        border-radius: 5px;
        background: var(--bg-surface-2);
        color: var(--text-secondary);
        font-family: var(--font-mono);
        font-size: 11px;
      }
      .up-stat-pct {
        font-family: var(--font-mono);
        font-weight: 600;
        color: var(--text-primary);
        flex-shrink: 0;
      }
      .up-row.error .up-meta { color: var(--error); }

      .up-bar {
        height: 4px;
        border-radius: 999px;
        background: var(--bg-surface-3);
        overflow: hidden;
      }
      .up-bar > span {
        display: block;
        height: 100%;
        width: 0;
        border-radius: 999px;
        background: var(--text-primary);
        transition: width 0.16s linear;
      }
      .up-row.done .up-bar { height: 2px; opacity: 0.35; }
      .up-row.done .up-bar > span { background: var(--text-secondary); }
      .up-row.error .up-bar > span { background: var(--error); }

      .up-row-actions {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .up-action-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        background: transparent;
        border: 1px solid var(--border-subtle);
        color: var(--fg-3);
        border-radius: 7px;
        padding: 4px 9px;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        line-height: 1;
        flex-shrink: 0;
        transition: color 0.14s ease, border-color 0.14s ease, background 0.14s ease;
      }
      .up-action-btn:hover { color: var(--fg); border-color: var(--border); background: var(--bg-surface-2); }
      .up-action-btn.icon-cancel,
      .up-action-btn.icon-copy { width: 28px; height: 28px; padding: 0; }
      .up-action-btn.icon-cancel:hover { color: var(--error); border-color: rgba(239, 68, 68, 0.45); background: rgba(239, 68, 68, 0.1); }

      .up-empty {
        padding: 36px 16px;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
      }
      .up-empty-icon {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        background: var(--bg-surface-2);
        border: 1px solid var(--border-subtle);
        color: var(--text-muted);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 4px;
      }
      .up-empty-title { font-size: 13.5px; font-weight: 500; color: var(--text-primary); }
      .up-empty-sub { font-size: 12px; color: var(--text-muted); max-width: 300px; line-height: 1.45; }

      .up-pager { padding: 12px 0 2px; margin-top: 6px; border-top: 1px solid var(--border-subtle); }
      .up-queue-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-top: 8px;
      }
      #upErr { color: var(--error); font-size: 12.5px; }
      .up-store-link { height: 32px; padding: 0 12px; font-size: 12.5px; }

      #confirmModal .modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
      #confirmModal .modal-actions .btn { min-width: 112px; justify-content: center; }

      @media (max-width: 960px) {
        .up-workspace { grid-template-columns: 1fr; }
        .up-tele-quota { min-width: 100%; flex: 1 1 100%; }
      }
      @media (max-width: 640px) {
        .up-queue-controls { width: 100%; }
        .up-search { width: 100%; max-width: none !important; flex: 1; }
        .up-composer-foot { flex-wrap: wrap; }
        .up-browse-btn { width: 100%; justify-content: center; }
        #confirmModal .modal-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        #confirmModal .modal-actions .btn { width: 100%; min-width: 0; }
      }
    </style>

    <script ${nonceAttr}>
      (function () {
        var MAX_FILES = ${maxFiles};
        var MAX_FILE_BYTES = ${maxFileMb} * 1024 * 1024;
        var MAX_TOTAL_BYTES = ${maxTotalMb} * 1024 * 1024;
        var drop = document.getElementById('drop');
        var picker = document.getElementById('picker');
        var browseBtn = document.getElementById('browseBtn');
        var list = document.getElementById('list');
        var emptyMsg = document.getElementById('emptyFilesMsg');
        var errBox = document.getElementById('upErr');
        var storeLink = document.getElementById('viewStoreLink');
        var liveRatePill = document.getElementById('upLiveRate');
        var clearDoneBtn = document.getElementById('clearDoneBtn');
        var permSaveEl = document.getElementById('permSave');
        var permModeChip = document.getElementById('permModeChip');
        var token = null;
        var sessionPromise = null;
        var count = 0;
        var bytes = 0;
        var CHUNK_THRESHOLD = 2 * 1024 * 1024;
        var CHUNK_SIZE = 2 * 1024 * 1024;
        var MAX_CONCURRENT_FILES = 3;
        var MAX_CONCURRENT_CHUNKS = 4;
        var MAX_CHUNK_RETRIES = 3;
        var queue = [];
        var activeWorkers = 0;
        var queuedBytes = 0;
        var activeSpeeds = new Map();
        var inFlightSignatures = new Set();
        function fileSig(f) { return [f.name || '', f.size || 0, f.lastModified || 0].join('::'); }

        var CANCEL_X_SVG = ${JSON.stringify(renderSvg("x", 14))};
        var RETRY_SVG = ${JSON.stringify(renderSvg("refresh", 13))};
        var COPY_SVG = ${JSON.stringify(renderSvg("copy", 13))};
        var FILE_ICONS = {
          image: { svg: ${JSON.stringify(renderSvg("file-image", 17))}, color: 'var(--text-secondary)' },
          archive: { svg: ${JSON.stringify(renderSvg("file-archive", 17))}, color: 'var(--text-secondary)' },
          sheet: { svg: ${JSON.stringify(renderSvg("file-sheet", 17))}, color: 'var(--text-secondary)' },
          audio: { svg: ${JSON.stringify(renderSvg("file-audio", 17))}, color: 'var(--text-secondary)' },
          video: { svg: ${JSON.stringify(renderSvg("file-video", 17))}, color: 'var(--text-secondary)' },
          pdf: { svg: ${JSON.stringify(renderSvg("file-text", 17))}, color: 'var(--text-secondary)' },
          code: { svg: ${JSON.stringify(renderSvg("file-code", 17))}, color: 'var(--text-secondary)' },
          doc: { svg: ${JSON.stringify(renderSvg("file-text", 17))}, color: 'var(--text-secondary)' }
        };

        function getFileIconSpec(name) {
          var n = String(name || '');
          if (/\.(png|jpe?g|gif|webp|svg|bmp|ico|avif|heic)$/i.test(n)) return FILE_ICONS.image;
          if (/\.(zip|tar|gz|tgz|bz2|xz|7z|rar)$/i.test(n)) return FILE_ICONS.archive;
          if (/\.(csv|tsv|xlsx?|parquet|ods)$/i.test(n)) return FILE_ICONS.sheet;
          if (/\.(mp3|wav|flac|ogg|m4a|aac)$/i.test(n)) return FILE_ICONS.audio;
          if (/\.(mp4|mov|mkv|webm|avi)$/i.test(n)) return FILE_ICONS.video;
          if (/\.pdf$/i.test(n)) return FILE_ICONS.pdf;
          if (/\.(js|jsx|ts|tsx|py|rb|go|rs|java|c|h|cpp|cs|php|sh|sql|json|ya?ml|toml|html|css|md|xml|ipynb)$/i.test(n)) return FILE_ICONS.code;
          return FILE_ICONS.doc;
        }

        function toast(msg, type, dur) { if (window.showToast) window.showToast(msg, type, dur); }
        function fmt(n) {
          if (n < 1024) return n + ' B';
          if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
          return (n / 1048576).toFixed(1) + ' MB';
        }
        function fmtSpeed(bytesPerSec) {
          if (!bytesPerSec || !isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
          if (bytesPerSec >= 1048576) return (bytesPerSec / 1048576).toFixed(1) + ' MB/s';
          return Math.max(1, Math.round(bytesPerSec / 1024)) + ' KB/s';
        }
        function fmtEta(remBytes, bytesPerSec) {
          if (!bytesPerSec || !isFinite(bytesPerSec) || bytesPerSec <= 0 || remBytes <= 0) return '';
          var sec = Math.ceil(remBytes / bytesPerSec);
          if (sec < 60) return '~' + sec + 's left';
          var m = Math.floor(sec / 60);
          var s = sec % 60;
          return '~' + m + 'm ' + (s < 10 ? '0' : '') + s + 's left';
        }

        function syncPermChip() {
          if (!permModeChip || !permSaveEl) return;
          var keep = Boolean(permSaveEl.checked);
          permModeChip.textContent = keep ? 'Keep' : '24h';
          permModeChip.classList.toggle('is-keep', keep);
        }
        if (permSaveEl) {
          permSaveEl.addEventListener('change', syncPermChip);
          syncPermChip();
        }

        function updateSummary() {
          var label = count + (count === 1 ? ' file' : ' files');
          var el;
          el = document.getElementById('valUploadCount'); if (el) el.textContent = label;
          el = document.getElementById('valUploadSub');
          if (el) {
            el.textContent = activeWorkers > 0
              ? (fmt(bytes) + ' saved · ' + activeWorkers + ' active' + (queue.length ? ', ' + queue.length + ' queued' : ''))
              : (fmt(bytes) + ' in sandbox');
          }
          el = document.getElementById('filesCountBadge'); if (el) el.textContent = label;
          if (emptyMsg) emptyMsg.style.display = list.children.length ? 'none' : '';
          if (storeLink) storeLink.style.display = count ? 'inline-flex' : 'none';
          if (clearDoneBtn) {
            var hasDone = Boolean(list.querySelector('.up-row.done'));
            clearDoneBtn.style.display = hasDone ? 'inline-flex' : 'none';
          }
          if (liveRatePill) {
            if (activeWorkers > 0) {
              var totalBps = 0;
              activeSpeeds.forEach(function (v) { totalBps += v || 0; });
              var spdStr = fmtSpeed(totalBps);
              liveRatePill.textContent = activeWorkers + ' uploading' + (spdStr ? ' · ' + spdStr : '');
              liveRatePill.style.display = 'inline-flex';
            } else {
              liveRatePill.style.display = 'none';
            }
          }
          if (typeof applyUploadPagination === 'function') applyUploadPagination();
        }

        function makeRow(name, size, fileObj) {
          var li = document.createElement('li');
          li.className = 'up-row';

          var thumb = document.createElement('div');
          thumb.className = 'up-row-thumb';
          var previewUrl = null;
          if (fileObj && fileObj.type && fileObj.type.indexOf('image/') === 0 && window.URL && URL.createObjectURL) {
            try {
              previewUrl = URL.createObjectURL(fileObj);
              var img = document.createElement('img');
              img.src = previewUrl;
              img.alt = '';
              thumb.appendChild(img);
            } catch (e) { previewUrl = null; }
          }
          if (!previewUrl) {
            var spec = getFileIconSpec(name);
            thumb.style.color = spec.color;
            thumb.innerHTML = spec.svg;
          }

          var body = document.createElement('div');
          body.className = 'up-row-body';

          var top = document.createElement('div');
          top.className = 'up-row-top';
          var n = document.createElement('span');
          n.className = 'up-name';
          n.textContent = name;
          n.title = name;
          var statusBadge = document.createElement('span');
          statusBadge.className = 'up-status-badge';
          statusBadge.textContent = 'Queued';
          top.appendChild(n);
          top.appendChild(statusBadge);

          var statsRow = document.createElement('div');
          statsRow.className = 'up-row-stats';
          var m = document.createElement('span');
          m.className = 'up-meta';
          m.innerHTML = '<span class="up-stat-chip">' + fmt(size) + '</span>';
          var pctEl = document.createElement('span');
          pctEl.className = 'up-stat-pct';
          pctEl.textContent = '0%';
          statsRow.appendChild(m);
          statsRow.appendChild(pctEl);

          var bar = document.createElement('div');
          bar.className = 'up-bar';
          var fill = document.createElement('span');
          bar.appendChild(fill);

          body.appendChild(top);
          body.appendChild(statsRow);
          body.appendChild(bar);

          var actions = document.createElement('div');
          actions.className = 'up-row-actions';
          var act = document.createElement('button');
          act.type = 'button';
          act.className = 'up-action-btn';
          act.style.display = 'none';
          actions.appendChild(act);

          li.appendChild(thumb);
          li.appendChild(body);
          li.appendChild(actions);
          list.insertBefore(li, list.firstChild);

          return {
            li: li,
            name: name,
            size: size,
            meta: m,
            pctEl: pctEl,
            statusBadge: statusBadge,
            fill: fill,
            act: act,
            previewUrl: previewUrl
          };
        }

        function setRowState(row, opts) {
          var state = opts.state || '';
          row.li.className = 'up-row' + (state ? ' ' + state : '');
          if (opts.statusLabel) {
            row.statusBadge.textContent = opts.statusLabel;
            row.statusBadge.className = 'up-status-badge' + (opts.statusTone ? ' ' + opts.statusTone : '');
          }
          if (opts.chips) {
            row.meta.innerHTML = '';
            opts.chips.forEach(function (c) {
              if (!c) return;
              var sp = document.createElement('span');
              sp.className = c.chip ? 'up-stat-chip' : '';
              sp.textContent = c.text;
              row.meta.appendChild(sp);
            });
          } else if (typeof opts.text === 'string') {
            row.meta.textContent = opts.text;
          }
          if (typeof opts.pct === 'number') {
            var clamped = Math.max(0, Math.min(100, opts.pct));
            row.fill.style.width = clamped + '%';
            row.pctEl.textContent = state === 'error' ? '' : (clamped + '%');
            row.pctEl.style.display = state === 'done' || state === 'error' ? 'none' : '';
          }
        }

        var pendingConfirmAction = null;
        function closeConfirmModal() {
          var m = document.getElementById('confirmModal');
          if (m) { m.hidden = true; m.style.display = 'none'; }
          pendingConfirmAction = null;
        }
        function openConfirmModal(title, desc, confirmLabel, onConfirm) {
          var m = document.getElementById('confirmModal');
          var t = document.getElementById('modalTitle');
          var d = document.getElementById('modalDesc');
          var c = document.getElementById('modalConfirmBtn');
          if (!m) { if (onConfirm) onConfirm(); return; }
          if (t) t.textContent = title || 'Confirm action';
          if (d) d.textContent = desc || '';
          if (c) c.textContent = confirmLabel || 'Confirm';
          pendingConfirmAction = onConfirm || null;
          m.hidden = false;
          m.style.display = 'flex';
        }

        function setRowAction(row, label, onClick) {
          if (!row.act) return;
          if (!label) {
            row.act.style.display = 'none';
            row.act.onclick = null;
            row.act.className = 'up-action-btn';
            row.act.innerHTML = '';
            return;
          }
          if (label === 'Cancel') {
            row.act.className = 'up-action-btn icon-cancel';
            row.act.innerHTML = CANCEL_X_SVG;
            row.act.title = 'Cancel upload';
            row.act.setAttribute('aria-label', 'Cancel upload');
          } else if (label === 'Retry') {
            row.act.className = 'up-action-btn retry';
            row.act.innerHTML = RETRY_SVG + '<span>Retry</span>';
            row.act.title = 'Retry upload';
            row.act.setAttribute('aria-label', 'Retry upload');
          } else if (label === 'CopyPath') {
            row.act.className = 'up-action-btn icon-copy';
            row.act.innerHTML = COPY_SVG;
            row.act.title = 'Copy sandbox path (upload/' + row.name + ')';
            row.act.setAttribute('aria-label', 'Copy sandbox path');
          } else {
            row.act.className = 'up-action-btn';
            row.act.textContent = label;
            row.act.title = label;
            row.act.setAttribute('aria-label', label);
          }
          row.act.style.display = 'inline-flex';
          row.act.onclick = onClick;
        }

        function copySandboxPath(filename) {
          var target = 'upload/' + filename;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(target).then(function () {
              toast('Copied "' + target + '"', 'success', 1800);
            }).catch(function () {});
          }
        }

        function setSessionUi(active) {
          var fld = document.getElementById('valSessionFolder');
          var dot = document.getElementById('upSessionDot');
          if (fld) fld.textContent = active ? 'upload/' : 'N/A';
          if (dot) dot.classList.toggle('is-live', Boolean(active));
        }

        function openSession(forceRefresh) {
          if (sessionPromise && !forceRefresh) return sessionPromise;
          sessionPromise = fetch('/upload/api/session', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: '{}'
          }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (d) {
              if (!r.ok) {
                setSessionUi(false);
                throw new Error(d.error || 'Could not open an upload session (HTTP ' + r.status + ')');
              }
              token = d.token;
              setSessionUi(true);
              return d;
            });
          }).catch(function (err) {
            setSessionUi(false);
            sessionPromise = null;
            throw err;
          });
          return sessionPromise;
        }
        async function ensureToken(force) {
          if (!token || force) await openSession(Boolean(force));
          return token;
        }

        function sendFileSingle(file, job) {
          return new Promise(function (resolve, reject) {
            var xhr = new XMLHttpRequest();
            job.activeXhrs.push(xhr);
            var startAt = Date.now();
            xhr.open('POST', '/upload/api/files');
            xhr.setRequestHeader('x-upload-token', token);
            xhr.setRequestHeader('x-filename', encodeURIComponent(file.name));
            xhr.setRequestHeader('x-permanent', job.keep ? 'true' : 'false');
            xhr.setRequestHeader('Content-Type', 'application/octet-stream');
            xhr.upload.onprogress = function (e) {
              if (e.lengthComputable && !job.cancelled) {
                var elapsed = Math.max(0.1, (Date.now() - startAt) / 1000);
                var bps = e.loaded / elapsed;
                activeSpeeds.set(job, bps);
                var pct = Math.round(e.loaded / e.total * 100);
                var spd = fmtSpeed(bps);
                var eta = fmtEta(Math.max(0, e.total - e.loaded), bps);
                var chips = [{ text: fmt(e.loaded) + ' / ' + fmt(file.size), chip: true }];
                if (spd) chips.push({ text: spd, chip: true });
                if (eta) chips.push({ text: eta, chip: false });
                setRowState(job.row, {
                  state: '',
                  statusLabel: 'Uploading',
                  statusTone: 'is-uploading',
                  chips: chips,
                  pct: pct
                });
                updateSummary();
              }
            };
            xhr.onabort = function () { reject(new Error('Cancelled')); };
            xhr.onerror = function () { reject(new Error('Network error')); };
            xhr.onload = function () {
              var data = {};
              try { data = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
              if (xhr.status >= 200 && xhr.status < 300) resolve(data);
              else { var err = new Error(data.error || ('Upload failed (HTTP ' + xhr.status + ')')); err.status = xhr.status; reject(err); }
            };
            xhr.send(file);
          });
        }

        function sendChunk(uploadId, partIndex, blob, job, onProgress) {
          return new Promise(function (resolve, reject) {
            var xhr = new XMLHttpRequest();
            job.activeXhrs.push(xhr);
            xhr.open('PUT', '/upload/api/chunks/' + encodeURIComponent(uploadId) + '/' + partIndex);
            xhr.setRequestHeader('x-upload-token', token);
            xhr.setRequestHeader('Content-Type', 'application/octet-stream');
            xhr.upload.onprogress = function (e) {
              if (e.lengthComputable) onProgress(e.loaded);
            };
            xhr.onabort = function () { reject(Object.assign(new Error('Cancelled'), { cancelled: true })); };
            xhr.onerror = function () { reject(new Error('Network error on chunk ' + (partIndex + 1))); };
            xhr.onload = function () {
              var data = {};
              try { data = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
              if (xhr.status >= 200 && xhr.status < 300) {
                onProgress(blob.size);
                resolve(data);
              } else {
                var err = new Error(data.error || ('Chunk ' + (partIndex + 1) + ' failed (HTTP ' + xhr.status + ')'));
                err.status = xhr.status;
                reject(err);
              }
            };
            xhr.send(blob);
          });
        }

        async function uploadFileChunked(file, job) {
          var initRes = await fetch('/upload/api/chunks/init', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-upload-token': token },
            body: JSON.stringify({ filename: file.name, size: file.size, permanent: job.keep })
          });
          var initData = await initRes.json().catch(function () { return {}; });
          if (!initRes.ok) {
            var err = new Error(initData.error || ('Chunk init failed (HTTP ' + initRes.status + ')'));
            err.status = initRes.status;
            throw err;
          }

          var uploadId = initData.uploadId;
          var chunkSize = initData.chunkSize || CHUNK_SIZE;
          var totalChunks = initData.totalChunks || Math.ceil(file.size / chunkSize);
          job.uploadId = uploadId;

          var loadedPerPart = new Array(totalChunks).fill(0);
          var doneParts = 0;
          var startAt = Date.now();
          var nextIdx = 0;

          function renderProgress() {
            if (job.cancelled) return;
            var totalLoaded = loadedPerPart.reduce(function (a, b) { return a + b; }, 0);
            var elapsed = Math.max(0.1, (Date.now() - startAt) / 1000);
            var bps = totalLoaded / elapsed;
            activeSpeeds.set(job, bps);
            var pct = Math.min(99, Math.round(totalLoaded / file.size * 100));
            var spd = fmtSpeed(bps);
            var eta = fmtEta(Math.max(0, file.size - totalLoaded), bps);
            var chips = [
              { text: fmt(totalLoaded) + ' / ' + fmt(file.size), chip: true },
              { text: doneParts + '/' + totalChunks + ' parts', chip: true }
            ];
            if (spd) chips.push({ text: spd, chip: true });
            if (eta) chips.push({ text: eta, chip: false });
            setRowState(job.row, {
              state: '',
              statusLabel: 'Uploading',
              statusTone: 'is-uploading',
              chips: chips,
              pct: pct
            });
            updateSummary();
          }

          async function worker() {
            while (nextIdx < totalChunks) {
              if (job.cancelled) throw Object.assign(new Error('Cancelled'), { cancelled: true });
              var idx = nextIdx++;
              var start = idx * chunkSize;
              var end = Math.min(file.size, start + chunkSize);
              var blob = file.slice(start, end);
              var attempt = 0;
              while (true) {
                if (job.cancelled) throw Object.assign(new Error('Cancelled'), { cancelled: true });
                try {
                  await sendChunk(uploadId, idx, blob, job, function (loaded) {
                    loadedPerPart[idx] = loaded;
                    renderProgress();
                  });
                  doneParts++;
                  renderProgress();
                  break;
                } catch (e) {
                  if (e && e.cancelled) throw e;
                  if (e && e.status && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) {
                    throw e;
                  }
                  attempt++;
                  if (attempt >= MAX_CHUNK_RETRIES) throw e;
                  loadedPerPart[idx] = 0;
                  await new Promise(function (r) { setTimeout(r, 350 * attempt); });
                }
              }
            }
          }

          var workers = [];
          var parallel = Math.min(MAX_CONCURRENT_CHUNKS, totalChunks);
          for (var w = 0; w < parallel; w++) workers.push(worker());
          await Promise.all(workers);

          setRowState(job.row, {
            state: '',
            statusLabel: 'Finalizing',
            statusTone: 'is-uploading',
            chips: [{ text: fmt(file.size), chip: true }, { text: 'Assembling parts...', chip: false }],
            pct: 99
          });
          var compRes = await fetch('/upload/api/chunks/' + encodeURIComponent(uploadId) + '/complete', {
            method: 'POST',
            headers: { 'x-upload-token': token }
          });
          var compData = await compRes.json().catch(function () { return {}; });
          if (!compRes.ok) {
            var cerr = new Error(compData.error || ('Finalize failed (HTTP ' + compRes.status + ')'));
            cerr.status = compRes.status;
            throw cerr;
          }
          return compData;
        }

        function cancelJob(job) {
          job.cancelled = true;
          job.inFlight = false;
          if (job.sig) inFlightSignatures.delete(job.sig);
          activeSpeeds.delete(job);
          job.activeXhrs.forEach(function (x) { try { x.abort(); } catch (e) {} });
          job.activeXhrs = [];
          if (job.uploadId && token) {
            fetch('/upload/api/chunks/' + encodeURIComponent(job.uploadId), {
              method: 'DELETE',
              headers: { 'x-upload-token': token }
            }).catch(function () {});
          }
          setRowState(job.row, {
            state: 'error',
            statusLabel: 'Cancelled',
            statusTone: 'is-error',
            text: fmt(job.file.size) + ' · Upload cancelled',
            pct: 100
          });
          setRowAction(job.row, 'Retry', function () {
            job.cancelled = false;
            job.uploadId = null;
            enqueueJob(job);
          });
          updateSummary();
        }

        async function runJob(job) {
          var file = job.file;
          if (file.size === 0) {
            setRowState(job.row, { state: 'error', statusLabel: 'Invalid', statusTone: 'is-error', text: 'Empty file (0 B)', pct: 100 });
            toast('"' + file.name + '" is empty and cannot be uploaded.', 'error', 4200);
            return;
          }
          if (file.size > MAX_FILE_BYTES) {
            setRowState(job.row, { state: 'error', statusLabel: 'Too large', statusTone: 'is-error', text: 'Exceeds ' + fmt(MAX_FILE_BYTES) + ' limit', pct: 100 });
            toast('"' + file.name + '" exceeds the ' + fmt(MAX_FILE_BYTES) + ' per-file limit.', 'error', 4500);
            return;
          }

          setRowAction(job.row, 'Cancel', function () { openConfirmModal('Cancel upload?', 'Stop uploading "' + job.file.name + '"? Any partial progress will be discarded.', 'Cancel upload', function () { cancelJob(job); }); });
          setRowState(job.row, {
            state: '',
            statusLabel: 'Starting',
            statusTone: 'is-uploading',
            chips: [{ text: fmt(file.size), chip: true }, { text: 'Connecting...', chip: false }],
            pct: 2
          });
          try {
            await ensureToken(false);
            var useChunks = file.size > CHUNK_THRESHOLD;
            try {
              if (useChunks) await uploadFileChunked(file, job);
              else await sendFileSingle(file, job);
            } catch (e) {
              if (job.cancelled) return;
              if (e && e.status === 401) {
                await ensureToken(true);
                if (useChunks) await uploadFileChunked(file, job);
                else await sendFileSingle(file, job);
              } else {
                throw e;
              }
            }
            if (job.cancelled) return;
            count += 1;
            bytes += file.size;
            setRowState(job.row, {
              state: 'done',
              statusLabel: job.keep ? 'Permanent' : 'Saved',
              statusTone: 'is-done',
              chips: [{ text: fmt(file.size), chip: true }, { text: job.keep ? 'Kept permanently' : '24h retention', chip: false }],
              pct: 100
            });
            setRowAction(job.row, 'CopyPath', function () { copySandboxPath(file.name); });
          } catch (e) {
            if (job.cancelled) return;
            setRowState(job.row, {
              state: 'error',
              statusLabel: 'Failed',
              statusTone: 'is-error',
              text: e.message || 'Upload failed',
              pct: 100
            });
            setRowAction(job.row, 'Retry', function () {
              job.cancelled = false;
              job.uploadId = null;
              enqueueJob(job);
            });
            if (errBox) errBox.textContent = e.message || 'Upload failed';
          } finally {
            job.inFlight = false;
            if (job.sig) inFlightSignatures.delete(job.sig);
            activeSpeeds.delete(job);
            job.activeXhrs = [];
            queuedBytes = Math.max(0, queuedBytes - file.size);
          }
        }

        function pumpQueue() {
          while (activeWorkers < MAX_CONCURRENT_FILES && queue.length > 0) {
            var nextJob = queue.shift();
            if (!nextJob || nextJob.cancelled) continue;
            activeWorkers++;
            updateSummary();
            runJob(nextJob).finally(function () {
              activeWorkers--;
              updateSummary();
              pumpQueue();
            });
          }
        }

        function enqueueJob(job) {
          if (job.inFlight) return;
          job.inFlight = true;
          if (job.sig) inFlightSignatures.add(job.sig);
          queuedBytes += job.file.size;
          setRowState(job.row, {
            state: '',
            statusLabel: 'Queued',
            statusTone: '',
            chips: [{ text: fmt(job.file.size), chip: true }, { text: 'Waiting in queue', chip: false }],
            pct: 0
          });
          setRowAction(job.row, 'Cancel', function () { openConfirmModal('Cancel upload?', 'Stop uploading "' + job.file.name + '"? Any partial progress will be discarded.', 'Cancel upload', function () { cancelJob(job); }); });
          queue.push(job);
          updateSummary();
          pumpQueue();
        }

        function handleFiles(fileList) {
          var files = Array.prototype.slice.call(fileList || []);
          if (!files.length) return;
          if (files.length > MAX_FILES) {
            toast('Batch limit exceeded: you can add up to ' + MAX_FILES + ' files at once.', 'error', 4800);
            return;
          }
          var batchBytes = files.reduce(function (acc, f) { return acc + (f.size || 0); }, 0);
          if (bytes + queuedBytes + batchBytes > MAX_TOTAL_BYTES) {
            toast('Session quota exceeded: total uploads cannot exceed ' + fmt(MAX_TOTAL_BYTES) + '.', 'error', 4800);
            return;
          }
          if (errBox) errBox.textContent = '';
          var keep = Boolean(permSaveEl && permSaveEl.checked);
          var added = 0;
          var skipped = 0;
          var firstAddedName = '';
          files.forEach(function (file) {
            var sig = fileSig(file);
            if (inFlightSignatures.has(sig)) {
              skipped += 1;
              return;
            }
            if (!firstAddedName) firstAddedName = file.name;
            var job = {
              file: file,
              sig: sig,
              keep: keep,
              row: makeRow(file.name, file.size, file),
              cancelled: false,
              inFlight: false,
              uploadId: null,
              activeXhrs: []
            };
            enqueueJob(job);
            added += 1;
          });
          if (added === 1) toast('Added "' + firstAddedName + '" to upload queue', 'info', 2000);
          else if (added > 1) toast('Added ' + added + ' files to upload queue', 'info', 2200);
          if (skipped > 0) toast(skipped === 1 ? 'Skipped duplicate file already uploading' : ('Skipped ' + skipped + ' duplicate files already uploading'), 'info', 2200);
        }

        drop.addEventListener('click', function () { picker.click(); });
        browseBtn.addEventListener('click', function (e) { e.stopPropagation(); picker.click(); });
        drop.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); picker.click(); }
        });
        ['dragenter', 'dragover'].forEach(function (t) {
          drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('dragover'); });
        });
        ['dragleave', 'dragend'].forEach(function (t) {
          drop.addEventListener(t, function () { drop.classList.remove('dragover'); });
        });
        drop.addEventListener('drop', function (e) {
          e.preventDefault();
          e.stopPropagation();
          drop.classList.remove('dragover');
          handleFiles(e.dataTransfer && e.dataTransfer.files);
        });
        picker.addEventListener('change', function () {
          var chosen = Array.prototype.slice.call(picker.files || []);
          picker.value = '';
          handleFiles(chosen);
        });

        // Clipboard paste-to-upload support
        window.addEventListener('paste', function (e) {
          var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
          if (tag === 'input' || tag === 'textarea') return;
          var dt = e.clipboardData;
          if (!dt || !dt.files || !dt.files.length) return;
          e.preventDefault();
          handleFiles(dt.files);
        });

        if (clearDoneBtn) {
          clearDoneBtn.addEventListener('click', function () {
            list.querySelectorAll('.up-row.done').forEach(function (el) { el.remove(); });
            updateSummary();
          });
        }

        var currentUploadPage = 1;
        function getUploadPageSize() {
          try {
            var saved = Number(localStorage.getItem('krix-page-size') || 0);
            if (saved >= 5 && saved <= 100) return saved;
          } catch (e) {}
          return window.innerWidth <= 768 ? 10 : 24;
        }
        function applyUploadPagination() {
          var q = (document.getElementById('fileFilter')?.value || '').toLowerCase().trim();
          var allRows = Array.prototype.slice.call(list.children);
          var filtered = allRows.filter(function (li) {
            return !q || li.textContent.toLowerCase().indexOf(q) !== -1;
          });
          var total = filtered.length;
          var pageSize = getUploadPageSize();
          var maxPage = Math.max(1, Math.ceil(total / pageSize));
          currentUploadPage = Math.min(Math.max(1, currentUploadPage), maxPage);
          var start = (currentUploadPage - 1) * pageSize;
          var end = start + pageSize;
          var pageRows = filtered.slice(start, end);
          allRows.forEach(function (li) { li.style.display = 'none'; });
          pageRows.forEach(function (li) { li.style.display = ''; });
          var pager = document.getElementById('uploadPagination');
          if (pager) pager.style.display = allRows.length > pageSize ? 'flex' : 'none';
          var pageInfo = document.getElementById('uploadPageInfo');
          if (pageInfo) {
            pageInfo.textContent = total === 0
              ? (q ? 'No matching items' : (window.innerWidth <= 640 ? 'Page 1 of 1' : 'Showing 0-0 of 0 items'))
              : (window.innerWidth <= 640 ? ('Page ' + currentUploadPage + ' of ' + maxPage) : ('Showing ' + (start + 1) + '-' + (start + pageRows.length) + ' of ' + total + ' items'));
          }
          var indicator = document.getElementById('uploadPageIndicator');
          if (indicator) indicator.textContent = currentUploadPage + ' / ' + maxPage;
          var prevBtn = document.getElementById('uploadPrevPageBtn');
          var nextBtn = document.getElementById('uploadNextPageBtn');
          if (prevBtn) prevBtn.disabled = currentUploadPage <= 1 || total === 0;
          if (nextBtn) nextBtn.disabled = currentUploadPage >= maxPage || total === 0;
        }
        var prevUpBtn = document.getElementById('uploadPrevPageBtn');
        var nextUpBtn = document.getElementById('uploadNextPageBtn');
        if (prevUpBtn) prevUpBtn.addEventListener('click', function () { currentUploadPage -= 1; applyUploadPagination(); });
        if (nextUpBtn) nextUpBtn.addEventListener('click', function () { currentUploadPage += 1; applyUploadPagination(); });
        window.addEventListener('resize', applyUploadPagination, { passive: true });
        var filter = document.getElementById('fileFilter');
        if (filter) filter.addEventListener('input', function () {
          currentUploadPage = 1;
          applyUploadPagination();
        });

        var cancel = document.getElementById('modalCancelBtn');
        if (cancel) cancel.addEventListener('click', closeConfirmModal);
        var confirmBtn = document.getElementById('modalConfirmBtn');
        if (confirmBtn) confirmBtn.addEventListener('click', function () {
          var fn = pendingConfirmAction;
          closeConfirmModal();
          if (typeof fn === 'function') fn();
        });
        var modalBackdrop = document.getElementById('confirmModal');
        if (modalBackdrop) modalBackdrop.addEventListener('click', function (e) {
          if (e.target === modalBackdrop) closeConfirmModal();
        });
        document.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' && modalBackdrop && !modalBackdrop.hidden) closeConfirmModal();
        });

        // Show files already in the upload folder
        openSession().then(function (d) {
          (d.files || []).forEach(function (f) {
            var row = makeRow(f.name, f.size, null);
            setRowState(row, {
              state: 'done',
              statusLabel: f.permanent ? 'Permanent' : 'Saved',
              statusTone: 'is-done',
              chips: [{ text: fmt(f.size), chip: true }, { text: f.permanent ? 'Kept permanently' : 'In sandbox', chip: false }],
              pct: 100
            });
            setRowAction(row, 'CopyPath', function () { copySandboxPath(f.name); });
            count += 1; bytes += f.size;
          });
          updateSummary();
        }).catch(function (e) {
          if (errBox) errBox.textContent = e.message || '';
        });

        window.addEventListener('pagehide', function () {
          if (token && navigator.sendBeacon) {
            navigator.sendBeacon('/upload/api/end', new Blob([JSON.stringify({ token: token })], { type: 'application/json' }));
          }
        });
      })();
    </script>
  `;

  return renderPageShell({
    title: "Upload",
    activeTab: "upload",
    owner: info?.owner,
    nonce,
    content,
  });
}
