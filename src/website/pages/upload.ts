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
  const quotaValue = `${storageQuotaMb ?? maxTotalMb} MB`;
  const quotaSub =
    storageFreeMb !== undefined
      ? `${storageFreeMb} MB free &middot; ${storageRoleLabel}`
      : `Up to ${maxFiles} files`;

  const content = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Upload</h1>
        <p class="page-sub">Send files, datasets and scripts to your isolated sandbox.</p>
      </div>
      <div class="page-actions">
        <a href="/store" class="btn primary">${renderSvg("files", 16)}<span>Store</span></a>
      </div>
    </div>

    <div class="stats equal-stats" style="margin-bottom:16px;">
      <div class="stat">
        <div class="stat-label">Folder</div>
        <div class="stat-value sm"><code id="valSessionFolder" class="inline-code">N/A</code></div>
        <div class="list-meta" style="margin-top:4px;">Sandbox directory</div>
      </div>
      <div class="stat">
        <div class="stat-label">Files Uploaded</div>
        <div id="valUploadCount" class="stat-value sm">0 files</div>
        <div id="valUploadSub" class="list-meta" style="margin-top:4px;">Session active</div>
      </div>
      <div class="stat">
        <div class="stat-label">Single File Limit</div>
        <div class="stat-value sm">${maxFileMb} MB</div>
        <div class="list-meta" style="margin-top:4px;">Max per file</div>
      </div>
      <div class="stat">
        <div class="stat-label">Storage Quota</div>
        <div class="stat-value sm">${quotaValue}</div>
        <div class="list-meta" style="margin-top:4px;">${quotaSub}</div>
      </div>
    </div>

    <div id="session" class="upload-grid">
      <div class="panel" style="margin:0;">
        <div class="panel-head" style="padding-bottom:14px; margin-bottom:14px; border-bottom:1px solid var(--border-subtle);">
          <h2 class="panel-title">Add files</h2>
          <span class="badge">${maxFileMb} MB per file</span>
        </div>

        <div class="switch-wrap upload-retention-box" data-feature="Permanent Storage" style="margin-bottom:14px; padding-bottom:14px; border-bottom:1px solid var(--border-subtle);">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
            <label for="permSave" class="row-title" style="cursor:pointer;">Permanent</label>
            <label class="switch krix-switch" title="Permanent Storage">
              <input type="checkbox" id="permSave" aria-label="Permanent">
              <span class="krix-slider"></span>
            </label>
          </div>
          <div class="row-desc" style="margin-top:4px;">Store permanently instead of deleting after 24 hours.</div>
        </div>

        <div class="drop-zone dropzone" id="drop" tabindex="0" role="button" aria-label="Drop files to upload">
          <div style="display:flex; justify-content:center; margin-bottom:10px; color:var(--fg);">${renderSvg("upload", 28)}</div>
          <div class="row-title">Drag and drop files here, or click to browse</div>
          <button type="button" id="browseBtn" class="btn" style="margin-top:16px;">Choose files</button>
        </div>
        <input id="picker" type="file" multiple hidden>
      </div>

      <div class="panel" style="margin:0;">
        <div class="panel-head">
          <div class="cluster"><h2 class="panel-title">Sandbox files</h2><span class="badge" id="filesCountBadge">0 files</span></div>
          <span id="usage" class="text-muted" style="font-size:13px;"></span>
        </div>
        <div class="search block" style="margin-bottom:12px;">
          ${renderSvg("search", 15)}
          <input type="text" id="fileFilter" class="search-input" placeholder="Search files" aria-label="Search files">
        </div>
        <ul id="list" class="up-list"></ul>
        <div id="emptyFilesMsg" class="empty">No files yet. Drop files above or choose them to begin.</div>
        <div id="uploadPagination" class="pager" style="padding:14px 0 4px; border-top:1px solid var(--border-subtle); display:none;">
          <div id="uploadPageInfo">Showing 0-0 of 0 items</div>
          <div class="cluster">
            <button type="button" class="pager-btn pager-prev" id="uploadPrevPageBtn" aria-label="Previous page">${renderSvg("chevron-left", 16)}<span>Previous</span></button>
            <span id="uploadPageIndicator" class="mono" style="font-size:12px;">1 / 1</span>
            <button type="button" class="pager-btn pager-next" id="uploadNextPageBtn" aria-label="Next page"><span>Next</span>${renderSvg("chevron-right", 16)}</button>
          </div>
        </div>
        <a href="/store" id="viewStoreLink" class="btn primary" style="display:none; margin-top:12px;">${renderSvg("files", 16)}<span>View in files</span></a>
        <div class="err" id="upErr" role="alert" style="color:var(--error); font-size:13px; margin-top:8px;"></div>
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
      .upload-grid { display: flex; flex-direction: column; gap: 16px; }
      .upload-grid > .panel { width: 100%; display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
      .up-list { list-style: none; max-height: 380px; overflow-y: auto; display: flex; flex-direction: column; min-width: 0; }
      .up-row { border-bottom: 1px solid var(--border-subtle); padding: 10px 2px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .up-row:last-child { border-bottom: 0; }
      .up-row-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-width: 0; }
      .up-name { font-size: 14px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
      .up-meta { font-size: 12px; color: var(--fg-3); white-space: nowrap; }
      .up-bar { height: 4px; border-radius: 999px; background: var(--bg-surface-3); overflow: hidden; }
      .up-bar > span { display: block; height: 100%; width: 0; background: var(--accent); transition: width .15s linear; }
      .up-row.done .up-bar > span { background: #166534; }
      .up-row.error .up-bar > span { background: var(--error); }
      .up-row.error .up-meta { color: var(--error); }
      .up-action-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; background: transparent; border: 1px solid var(--border-subtle); color: var(--fg-3); border-radius: 6px; padding: 3px 9px; font-size: 12px; font-weight: 500; cursor: pointer; line-height: 1; flex-shrink: 0; transition: color .14s ease, border-color .14s ease, background .14s ease; }
      .up-action-btn:hover { color: var(--fg); border-color: var(--border); background: var(--bg-surface-2); }
      .up-action-btn.icon-cancel { width: 28px; height: 28px; padding: 0; border-radius: 7px; }
      .up-action-btn.icon-cancel:hover { color: var(--error); border-color: rgba(239, 68, 68, .45); background: rgba(239, 68, 68, .1); }
      #confirmModal .modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
      #confirmModal .modal-actions .btn { min-width: 112px; justify-content: center; }
      @media (max-width: 640px) {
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
        var token = null;
        var sessionPromise = null;
        var count = 0;
        var bytes = 0;
        var CHUNK_THRESHOLD = 2 * 1024 * 1024; // Files > 2 MiB use parallel chunked uploads
        var CHUNK_SIZE = 2 * 1024 * 1024;
        var MAX_CONCURRENT_FILES = 3;
        var MAX_CONCURRENT_CHUNKS = 4;
        var MAX_CHUNK_RETRIES = 3;
        var queue = [];
        var activeWorkers = 0;
        var queuedBytes = 0;

        function toast(msg, type, dur) { if (window.showToast) window.showToast(msg, type, dur); }
        function fmt(n) {
          if (n < 1024) return n + ' B';
          if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
          return (n / 1048576).toFixed(1) + ' MB';
        }
        function fmtSpeed(bytesPerSec) {
          if (!bytesPerSec || !isFinite(bytesPerSec)) return '';
          if (bytesPerSec >= 1048576) return (bytesPerSec / 1048576).toFixed(1) + ' MB/s';
          return Math.round(bytesPerSec / 1024) + ' KB/s';
        }
        function updateSummary() {
          var label = count + (count === 1 ? ' file' : ' files');
          var el;
          el = document.getElementById('valUploadCount'); if (el) el.textContent = label;
          el = document.getElementById('valUploadSub');
          if (el) {
            el.textContent = activeWorkers > 0
              ? (fmt(bytes) + ' saved · ' + activeWorkers + ' uploading' + (queue.length ? ', ' + queue.length + ' queued' : ''))
              : (fmt(bytes) + ' in sandbox');
          }
          el = document.getElementById('filesCountBadge'); if (el) el.textContent = label;
          if (emptyMsg) emptyMsg.style.display = list.children.length ? 'none' : '';
          if (storeLink) storeLink.style.display = count ? 'inline-flex' : 'none';
          if (typeof applyUploadPagination === 'function') applyUploadPagination();
        }
        function makeRow(name, size) {
          var li = document.createElement('li');
          li.className = 'up-row';
          var top = document.createElement('div'); top.className = 'up-row-top';
          var n = document.createElement('span'); n.className = 'up-name'; n.textContent = name; n.title = name;
          var m = document.createElement('span'); m.className = 'up-meta'; m.textContent = fmt(size) + ' - queued';
          var act = document.createElement('button'); act.type = 'button'; act.className = 'up-action-btn'; act.style.display = 'none';
          top.appendChild(n); top.appendChild(m); top.appendChild(act);
          var bar = document.createElement('div'); bar.className = 'up-bar';
          var fill = document.createElement('span'); bar.appendChild(fill);
          li.appendChild(top); li.appendChild(bar);
          list.insertBefore(li, list.firstChild);
          return { li: li, meta: m, fill: fill, act: act };
        }
        function setRow(row, state, text, pct) {
          row.li.className = 'up-row ' + state;
          row.meta.textContent = text;
          if (typeof pct === 'number') row.fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
        }
        var CANCEL_X_SVG = ${JSON.stringify(renderSvg("x", 14))};
        var RETRY_SVG = ${JSON.stringify(renderSvg("refresh", 13))};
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
          } else {
            row.act.className = 'up-action-btn';
            row.act.textContent = label;
            row.act.title = label;
            row.act.setAttribute('aria-label', label);
          }
          row.act.style.display = 'inline-flex';
          row.act.onclick = onClick;
        }

        function setSessionUi(active) {
          var fld = document.getElementById('valSessionFolder');
          if (fld) fld.textContent = active ? 'upload/' : 'N/A';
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
                var pct = Math.round(e.loaded / e.total * 100);
                var spd = fmtSpeed(e.loaded / elapsed);
                setRow(job.row, '', fmt(file.size) + ' · ' + pct + '%' + (spd ? ' · ' + spd : ''), pct);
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
            var pct = Math.min(99, Math.round(totalLoaded / file.size * 100));
            var spd = fmtSpeed(totalLoaded / elapsed);
            setRow(
              job.row,
              '',
              fmt(file.size) + ' · ' + pct + '% · ' + doneParts + '/' + totalChunks + ' chunks' + (spd ? ' · ' + spd : ''),
              pct
            );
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

          setRow(job.row, '', fmt(file.size) + ' · finalizing...', 99);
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
          job.activeXhrs.forEach(function (x) { try { x.abort(); } catch (e) {} });
          job.activeXhrs = [];
          if (job.uploadId && token) {
            fetch('/upload/api/chunks/' + encodeURIComponent(job.uploadId), {
              method: 'DELETE',
              headers: { 'x-upload-token': token }
            }).catch(function () {});
          }
          setRow(job.row, 'error', 'Cancelled', 100);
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
            setRow(job.row, 'error', 'Empty file', 100);
            toast('"' + file.name + '" is empty and cannot be uploaded.', 'error', 4200);
            return;
          }
          if (file.size > MAX_FILE_BYTES) {
            setRow(job.row, 'error', 'Exceeds ' + fmt(MAX_FILE_BYTES) + ' limit', 100);
            toast('"' + file.name + '" exceeds the ' + fmt(MAX_FILE_BYTES) + ' per-file limit.', 'error', 4500);
            return;
          }

          setRowAction(job.row, 'Cancel', function () { openConfirmModal('Cancel upload?', 'Stop uploading "' + job.file.name + '"? Any partial progress will be discarded.', 'Cancel upload', function () { cancelJob(job); }); });
          setRow(job.row, '', fmt(file.size) + ' · starting...', 1);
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
            setRow(job.row, 'done', fmt(file.size) + ' · uploaded' + (job.keep ? ' · kept' : ''), 100);
            setRowAction(job.row, null);
          } catch (e) {
            if (job.cancelled) return;
            setRow(job.row, 'error', e.message || 'Upload failed', 100);
            setRowAction(job.row, 'Retry', function () {
              job.cancelled = false;
              job.uploadId = null;
              enqueueJob(job);
            });
            if (errBox) errBox.textContent = e.message || 'Upload failed';
          } finally {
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
          queuedBytes += job.file.size;
          setRow(job.row, '', fmt(job.file.size) + ' · queued', 0);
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
          var keepEl = document.getElementById('permSave');
          var keep = Boolean(keepEl && keepEl.checked);
          files.forEach(function (file) {
            var job = {
              file: file,
              keep: keep,
              row: makeRow(file.name, file.size),
              cancelled: false,
              uploadId: null,
              activeXhrs: []
            };
            enqueueJob(job);
          });
          if (files.length === 1) toast('Added "' + files[0].name + '" to upload queue', 'info', 2000);
          else toast('Added ' + files.length + ' files to upload queue', 'info', 2200);
        }

        drop.addEventListener('click', function (e) {
          if (e.target.closest && e.target.closest('#browseBtn')) return;
          picker.click();
        });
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
          drop.classList.remove('dragover');
          handleFiles(e.dataTransfer && e.dataTransfer.files);
        });
        picker.addEventListener('change', function () {
          var chosen = Array.prototype.slice.call(picker.files || []);
          picker.value = '';
          handleFiles(chosen);
        });

        var currentUploadPage = 1;
        function getUploadPageSize() {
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
          if (pager) pager.style.display = allRows.length ? 'flex' : 'none';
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

        // Show files already in the upload folder (opens a session; failure is not fatal).
        openSession().then(function (d) {
          (d.files || []).forEach(function (f) {
            var row = makeRow(f.name, f.size);
            setRow(row, 'done', fmt(f.size) + (f.permanent ? ' - kept' : ''), 100);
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
