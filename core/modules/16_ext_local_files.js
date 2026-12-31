// >>>>>>>>>>>>>>>>>>>> MODULE: 16_ext_local_files.js >>>>>>>>>>>>>>>>>>>>

/* === EXTENSION MODULE 16: READ-ONLY LOCAL FILES (@file) & COPY AGY HANDOFF ===
 * Default-OFF opt-in Layer 2 extension (personal branch) providing:
 *   1. Read-only local folder mounting via File System Access API
 *   2. @file autocomplete popup in the composer (mutual exclusion with /commands)
 *   3. Live fresh-disk re-read on send (256 KB cap, 8 KB null-byte binary skip)
 *   4. 1-click permission re-grant gate modal in #__zero_portal
 *   5. 1-click "Copy AGY Handoff" on settled code cards and model turns
 * Zero disk writes, zero external daemon, zero Native FC schema overhead.
 */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('16_ext_local_files', { name: 'Local Workspace Files (@file) & AGY Handoff' })) return;

  const { h, makeSvg, ICONS, uid } = Z.dom;
  const EXT_KEY = 'enableLocalFiles';
  const ROOT_HANDLE_KV_KEY = 'local_files:root_v1';

  const IGNORED_DIRS = new Set([
    '.git',
    'node_modules',
    'dist',
    'build',
    '.venv',
    '.local',
    '__pycache__',
    'target',
  ]);
  const EXTENSIONLESS_FILE_NAMES = new Set([
    'makefile',
    'dockerfile',
    'license',
    'license.txt',
    'readme',
    'changelog',
    '.gitignore',
    '.gitattributes',
    '.editorconfig',
  ]);
  const MAX_FILE_BYTES = 256 * 1024;
  const BINARY_SNIFF_BYTES = 8 * 1024;
  const MAX_INDEX_FILES = 4000;
  const MAX_INDEX_DEPTH = 12;
  const MAX_VISITED_ENTRIES = 20000;
  const MAX_FILES_PER_SEND = 12;
  const MAX_TOTAL_BYTES_PER_SEND = 1024 * 1024;
  const INDEX_YIELD_EVERY = 80;
  const MAX_RECENT_PATHS = 24;
  const MAX_SUGGEST_ITEMS = 12;

  const state = {
    dirHandle: null,
    rootName: '',
    permState: 'none', // 'none' | 'prompt' | 'granted' | 'denied'
    files: [], // [{ path, name, parentDir, pathLow, nameLow }]
    fileMap: new Map(), // pathLow -> entry
    scanning: false,
    truncated: false,
    scanGen: 0,
    mountGen: 0,
    recentPaths: [],
    hydratedForSession: false,
    hydrating: false,
  };

  let chipBtn = null;
  let atPopEl = null;
  let atMatches = [];
  let atIdx = 0;
  let atTrigger = null;
  let atActionMode = null; // null | 'mount' | 'perm'
  let boundTa = null;
  let boundTaCleanup = null;
  let activeModalClose = null;
  let docClickBound = false;

  function injectStyles() {
    if (document.getElementById('__zero_ext_local_files_css')) return true;
    const root = document.head || document.documentElement;
    if (!root) return false;
    const st = document.createElement('style');
    st.id = '__zero_ext_local_files_css';
    st.textContent = `
      #__zero_root .zs-lf-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 26px;
        max-width: 150px;
        padding: 0 8px;
        border: 1px solid var(--cli-border, #414868);
        border-radius: 2px;
        background: var(--cli-bg-deep, #16161e);
        color: var(--cli-fg, #a9b1d6);
        font-family: var(--cli-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
        font-size: 11.5px;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
        white-space: nowrap;
        overflow: hidden;
      }
      #__zero_root .zs-lf-chip:hover {
        background: var(--cli-row-sel, #292e42);
        border-color: var(--cli-border-strong, #565f89);
        color: #fff;
      }
      #__zero_root .zs-lf-chip.is-mounted {
        border-color: rgba(125, 207, 255, 0.45);
        color: var(--cli-cyan, #7dcfff);
      }
      #__zero_root .zs-lf-chip.is-needs-perm {
        border-color: rgba(224, 175, 104, 0.55);
        color: var(--cli-yellow, #e0af68);
      }
      #__zero_root .zs-lf-chip-lbl {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
      }
      #__zero_root .zs-lf-at-pop {
        position: absolute;
        left: 0;
        right: 0;
        bottom: calc(100% + 6px);
        z-index: 62;
        max-height: 260px;
        overflow-y: auto;
        background: var(--cli-panel, #1f2335);
        border: 1px solid var(--cli-border-strong, #565f89);
        border-radius: 3px;
        box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.48);
        display: none;
        flex-direction: column;
        padding: 4px;
        gap: 1px;
        font-family: var(--cli-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
      }
      #__zero_root .zs-lf-at-pop.open { display: flex; }
      #__zero_root .zs-lf-at-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 3px 8px 5px;
        border-bottom: 1px solid var(--cli-rule, #292e42);
        margin-bottom: 2px;
        font-size: 10.5px;
        color: var(--cli-muted, #565f89);
      }
      #__zero_root .zs-lf-at-head-root {
        color: var(--cli-cyan, #7dcfff);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #__zero_root .zs-lf-at-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        width: 100%;
        padding: 5px 10px;
        border: 1px solid transparent;
        border-radius: 2px;
        background: transparent;
        color: var(--cli-fg, #a9b1d6);
        font-family: inherit;
        font-size: 12px;
        text-align: left;
        cursor: pointer;
        box-sizing: border-box;
      }
      #__zero_root .zs-lf-at-item:hover,
      #__zero_root .zs-lf-at-item.is-active {
        background: var(--cli-row-sel, #292e42);
        border-color: var(--cli-border, #414868);
        color: #fff;
      }
      #__zero_root .zs-lf-at-name {
        color: var(--cli-fg-bright, #c0caf5);
        font-weight: 600;
        flex-shrink: 0;
        max-width: 55%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #__zero_root .zs-lf-at-dir {
        color: var(--cli-muted, #565f89);
        font-size: 11px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
        text-align: right;
      }
      #__zero_root .zs-lf-at-empty {
        padding: 7px 10px;
        font-size: 11.5px;
        color: var(--cli-muted, #565f89);
      }
      #__zero_root .zs-lf-at-action {
        color: var(--cli-cyan, #7dcfff);
      }
      #__zero_root .zs-lf-at-action.is-warn {
        color: var(--cli-yellow, #e0af68);
      }
      #__zero_root .zs-lf-handoff-btn {
        color: var(--cli-cyan, #7dcfff);
        border-color: rgba(125, 207, 255, 0.35);
      }
      #__zero_root .zs-lf-handoff-btn:hover {
        border-color: var(--cli-cyan, #7dcfff);
        color: #fff;
        background: rgba(125, 207, 255, 0.12);
      }
      .zs-lf-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 2147483646;
        background: rgba(10, 11, 16, 0.72);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        box-sizing: border-box;
      }
      .zs-lf-modal {
        width: min(660px, calc(100vw - 24px));
        max-height: min(82vh, 640px);
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px 16px;
        box-sizing: border-box;
        background: var(--cli-panel, #1f2335);
        border: 1px solid var(--cli-border-strong, #565f89);
        border-radius: 3px;
        box-shadow: 0 18px 52px rgba(0, 0, 0, 0.65);
        color: var(--cli-fg, #a9b1d6);
        font-family: var(--cli-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
        font-size: 12px;
        overflow-y: auto;
      }
      .zs-lf-modal-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-bottom: 8px;
        border-bottom: 1px solid var(--cli-rule, #292e42);
      }
      .zs-lf-modal-title {
        font-size: 13px;
        font-weight: 700;
        color: var(--cli-blue, #7aa2f7);
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .zs-lf-modal-close {
        width: 26px;
        height: 26px;
        border: 1px solid transparent;
        border-radius: 2px;
        background: transparent;
        color: var(--cli-fg, #a9b1d6);
        font-size: 16px;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
      }
      .zs-lf-modal-close:hover {
        background: var(--cli-row-sel, #292e42);
        border-color: var(--cli-border, #414868);
        color: #fff;
      }
      .zs-lf-modal-body {
        display: flex;
        flex-direction: column;
        gap: 8px;
        line-height: 1.48;
      }
      .zs-lf-meta-box {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 8px 10px;
        background: var(--cli-bg-deep, #16161e);
        border: 1px solid var(--cli-rule, #292e42);
        border-radius: 2px;
        font-size: 11.5px;
      }
      .zs-lf-meta-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
      }
      .zs-lf-meta-k { color: var(--cli-muted, #565f89); }
      .zs-lf-meta-v { color: var(--cli-fg-bright, #c0caf5); word-break: break-all; }
      .zs-lf-meta-v.is-ok { color: var(--cli-green, #9ece6a); }
      .zs-lf-meta-v.is-warn { color: var(--cli-yellow, #e0af68); }
      .zs-lf-meta-v.is-cyan { color: var(--cli-cyan, #7dcfff); }
      .zs-lf-file-list {
        display: flex;
        flex-direction: column;
        gap: 3px;
        max-height: 180px;
        overflow-y: auto;
        padding: 6px 8px;
        background: var(--cli-bg, #1a1b26);
        border: 1px solid var(--cli-rule, #292e42);
        border-radius: 2px;
        font-size: 11.5px;
      }
      .zs-lf-file-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        min-width: 0;
      }
      .zs-lf-file-path {
        color: var(--cli-cyan, #7dcfff);
        word-break: break-all;
        min-width: 0;
      }
      .zs-lf-file-reason {
        color: var(--cli-yellow, #e0af68);
        flex-shrink: 0;
        font-size: 11px;
      }
      .zs-lf-modal-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        padding-top: 6px;
        border-top: 1px solid var(--cli-rule, #292e42);
      }
      .zs-lf-btn {
        height: 28px;
        padding: 0 11px;
        border: 1px solid var(--cli-border, #414868);
        border-radius: 2px;
        background: var(--cli-bg-deep, #16161e);
        color: var(--cli-fg-bright, #c0caf5);
        font-family: inherit;
        font-size: 11.5px;
        cursor: pointer;
        white-space: nowrap;
      }
      .zs-lf-btn:hover:not(:disabled) {
        background: var(--cli-row-sel, #292e42);
        border-color: var(--cli-border-strong, #565f89);
        color: #fff;
      }
      .zs-lf-btn.primary {
        background: var(--cli-tab-active, #3d59a1);
        border-color: var(--cli-blue, #7aa2f7);
        color: #fff;
      }
      .zs-lf-btn.primary:hover:not(:disabled) {
        background: #4b6cb7;
      }
      .zs-lf-btn.danger {
        color: var(--cli-red, #f7768e);
        border-color: rgba(247, 118, 142, 0.45);
      }
      .zs-lf-btn.danger:hover:not(:disabled) {
        background: rgba(247, 118, 142, 0.14);
        border-color: var(--cli-red, #f7768e);
      }
      @media (max-width: 960px) {
        #__zero_root .zs-lf-chip { max-width: 112px; padding: 0 6px; }
      }
      @media (max-width: 680px) {
        .zs-lf-modal { padding: 12px; }
        .zs-lf-modal-actions { justify-content: stretch; }
        .zs-lf-modal-actions .zs-lf-btn { flex: 1 1 auto; }
      }
    `;
    root.appendChild(st);
    return true;
  }

  if (!injectStyles()) {
    const mo = new MutationObserver(() => {
      if (injectStyles()) mo.disconnect();
    });
    mo.observe(document, { childList: true, subtree: true });
  }

  function isEnabled() {
    return typeof Z.isFeatureEnabled === 'function'
      ? Z.isFeatureEnabled(EXT_KEY)
      : Boolean(Z.db?.store?.prefs?.[EXT_KEY]);
  }

  function hasDirectoryPicker() {
    return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
  }

  function isValidAtBoundary(prevChar) {
    if (!prevChar) return true;
    return /[\s([{"'`<,;:!?\u3001\u3002\uFF08\u300C\u300E]/.test(prevChar);
  }

  function normalizeRelPath(raw) {
    return String(raw || '').replace(/\\/g, '/').trim();
  }

  function isSafeRelativePath(raw) {
    const p = normalizeRelPath(raw);
    if (!p) return false;
    if (p.startsWith('/') || p.endsWith('/')) return false;
    if (/^[A-Za-z]:/.test(p)) return false;
    if (/[\x00-\x1F\x7F]/.test(p)) return false;
    const parts = p.split('/');
    for (const seg of parts) {
      if (!seg || seg === '.' || seg === '..') return false;
      if (seg.includes(':')) return false;
    }
    return true;
  }

  function isLikelyFileToken(token, indexedFiles) {
    if (!token || !isSafeRelativePath(token)) return false;
    const low = token.toLowerCase();
    if (token.includes('/')) return true;
    if (Array.isArray(indexedFiles) && indexedFiles.length) {
      if (indexedFiles.some((f) => f.pathLow === low || f.nameLow === low)) return true;
    }
    if (EXTENSIONLESS_FILE_NAMES.has(low)) return true;
    return /\.[A-Za-z0-9]{1,10}$/.test(token);
  }

  function stripFencedCodeBlocks(text) {
    const src = String(text || '').replace(/\r\n?/g, '\n');
    if (!src.includes('```') && !src.includes('~~~')) return src;
    const lines = src.split('\n');
    const out = [];
    let fenceChar = '';
    let fenceLen = 0;
    for (const line of lines) {
      const m = line.match(/^[ \t]{0,3}(`{3,}|~{3,})/);
      if (!fenceChar) {
        if (m) {
          fenceChar = m[1][0];
          fenceLen = m[1].length;
          out.push('');
        } else {
          out.push(line);
        }
      } else {
        const closeRe = new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
        if (closeRe.test(line)) {
          fenceChar = '';
          fenceLen = 0;
        }
        out.push('');
      }
    }
    return out.join('\n');
  }

  function findActiveAtTrigger(text, caretPos) {
    const src = String(text || '');
    if (caretPos === null || caretPos === undefined) return null;
    const caret = Math.max(0, Math.min(src.length, Number(caretPos)));
    const before = src.slice(0, caret);
    const lineStart = Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1;

    // Scan backward on the active line to handle quoted @"path with spaces" and unquoted @path
    let atPos = -1;
    let quoted = false;
    for (let i = caret - 1; i >= lineStart; i--) {
      if (src[i] === '@') {
        const prev = i > 0 ? src[i - 1] : '';
        if (!isValidAtBoundary(prev)) return null;
        const afterAt = src.slice(i + 1, caret);
        if (afterAt.startsWith('"')) {
          const inner = afterAt.slice(1);
          if (inner.includes('"')) return null;
          atPos = i;
          quoted = true;
        } else {
          if (/\s/.test(afterAt)) return null;
          atPos = i;
          quoted = false;
        }
        break;
      }
    }
    if (atPos < 0) return null;
    const query = quoted ? src.slice(atPos + 2, caret) : src.slice(atPos + 1, caret);
    let end = caret;
    if (quoted) {
      const closeQ = src.indexOf('"', caret);
      const nlIdx = src.indexOf('\n', caret);
      const crIdx = src.indexOf('\r', caret);
      const lineEnd = (nlIdx >= 0 && crIdx >= 0) ? Math.min(nlIdx, crIdx) : (nlIdx >= 0 ? nlIdx : crIdx);
      if (closeQ >= caret && (lineEnd < 0 || closeQ < lineEnd)) {
        end = closeQ + 1;
      } else {
        end = caret;
      }
    } else {
      while (end < src.length && !/[\s()[\]{}\u3001\u3002\uFF08\uFF09\u300C\u300D\u300E\u300F\uFF0C\uFF1B\uFF1A\uFF01\uFF1F]/.test(src[end])) {
        if (/[.,;:!?]/.test(src[end])) {
          const nextCh = end + 1 < src.length ? src[end + 1] : '';
          if (!nextCh || /[\s.,;:!?()[\]{}\u3001\u3002\uFF08\uFF09\u300C\u300D\u300E\u300F\uFF0C\uFF1B\uFF1A\uFF01\uFF1F]/.test(nextCh)) {
            break;
          }
        }
        end++;
      }
    }
    return { start: atPos, end, query, quoted };
  }

  function formatAtInsertion(relPath) {
    const clean = normalizeRelPath(relPath);
    if (/[\s"'()[\]{},;:]/.test(clean)) return `@"${clean}" `;
    return `@${clean} `;
  }

  function extractFileRefsFromPrompt(text, indexedFiles = []) {
    const prose = stripFencedCodeBlocks(text);
    if (!prose.includes('@')) return [];
    const exactSet = new Set();
    if (Array.isArray(indexedFiles)) {
      for (const f of indexedFiles) {
        if (f?.pathLow) exactSet.add(f.pathLow);
      }
    }
    const seen = new Set();
    const refs = [];
    const pushRef = (raw) => {
      const clean = normalizeRelPath(raw);
      if (!isSafeRelativePath(clean)) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      refs.push(clean);
    };

    const len = prose.length;
    let i = 0;
    while (i < len) {
      const ch = prose[i];
      if (ch === '`') {
        let tickEnd = i;
        while (tickEnd < len && prose[tickEnd] === '`') tickEnd++;
        const tickLen = tickEnd - i;
        const closeMarker = '`'.repeat(tickLen);
        const closeIdx = prose.indexOf(closeMarker, tickEnd);
        if (closeIdx >= 0) {
          i = closeIdx + tickLen;
          continue;
        }
        i = tickEnd;
        continue;
      }
      if (ch === '@') {
        const prev = i > 0 ? prose[i - 1] : '';
        if (!isValidAtBoundary(prev)) {
          i++;
          continue;
        }
        if (prose[i + 1] === '"') {
          const closeQ = prose.indexOf('"', i + 2);
          const nlIdx = prose.indexOf('\n', i + 2);
          if (closeQ > i + 2 && (nlIdx < 0 || closeQ < nlIdx)) {
            const inner = prose.slice(i + 2, closeQ);
            pushRef(inner);
            i = closeQ + 1;
            continue;
          }
          i++;
          continue;
        }
        let end = i + 1;
        while (end < len && !/[\s<>"'`]/.test(prose[end])) end++;
        let token = prose.slice(i + 1, end);
        if (token) {
          const normRaw = normalizeRelPath(token);
          if (!exactSet.has(normRaw.toLowerCase())) {
            while (token.length && /[.,;:!?)\]}\u3001\u3002\uFF09\u300D\u300F\uFF0C\uFF1B\uFF1A\uFF01\uFF1F]/.test(token[token.length - 1])) {
              token = token.slice(0, -1);
              if (exactSet.has(normalizeRelPath(token).toLowerCase())) break;
            }
          }
          if (token && isLikelyFileToken(token, indexedFiles)) {
            pushRef(token);
          }
        }
        i = end;
        continue;
      }
      i++;
    }
    return refs;
  }

  function scoreFileMatch(entry, qLow) {
    if (!qLow) return 1;
    const { pathLow, nameLow } = entry;
    if (pathLow === qLow) return 1000;
    if (nameLow === qLow) return 900;
    if (nameLow.startsWith(qLow)) return 750 - Math.min(100, nameLow.length - qLow.length);
    if (pathLow.startsWith(qLow)) return 650 - Math.min(100, pathLow.length - qLow.length);
    const namePos = nameLow.indexOf(qLow);
    if (namePos >= 0) return 520 - Math.min(100, namePos);
    const pathPos = pathLow.indexOf(qLow);
    if (pathPos >= 0) return 420 - Math.min(120, pathPos);
    // Linear fuzzy subsequence check
    let qi = 0;
    let gapPenalty = 0;
    let lastMatch = -1;
    for (let i = 0; i < pathLow.length && qi < qLow.length; i++) {
      if (pathLow[i] === qLow[qi]) {
        if (lastMatch >= 0) gapPenalty += Math.max(0, i - lastMatch - 1);
        lastMatch = i;
        qi++;
      }
    }
    if (qi === qLow.length) return Math.max(50, 260 - Math.min(200, gapPenalty));
    return 0;
  }

  function matchIndexedFiles(files, query, limit = MAX_SUGGEST_ITEMS, recentPaths = []) {
    const list = Array.isArray(files) ? files : [];
    const qLow = normalizeRelPath(query).toLowerCase();
    const recentRank = new Map();
    if (Array.isArray(recentPaths)) {
      recentPaths.forEach((p, idx) => {
        const k = normalizeRelPath(p).toLowerCase();
        if (k && !recentRank.has(k)) recentRank.set(k, recentPaths.length - idx);
      });
    }
    const scored = [];
    for (const entry of list) {
      const base = scoreFileMatch(entry, qLow);
      if (base <= 0) continue;
      const boost = recentRank.get(entry.pathLow) || 0;
      scored.push({ entry, score: qLow ? base + Math.min(10, boost) : (100 + boost) });
    }
    scored.sort((a, b) => (b.score - a.score) || a.entry.path.localeCompare(b.entry.path, 'en'));
    return scored.slice(0, Math.max(1, limit)).map((x) => x.entry);
  }

  function makeIndexEntry(relPath) {
    const clean = normalizeRelPath(relPath);
    const slashIdx = clean.lastIndexOf('/');
    const name = slashIdx >= 0 ? clean.slice(slashIdx + 1) : clean;
    const parentDir = slashIdx >= 0 ? clean.slice(0, slashIdx) : '';
    return {
      path: clean,
      name,
      parentDir,
      pathLow: clean.toLowerCase(),
      nameLow: name.toLowerCase(),
    };
  }

  function recordRecentPath(relPath) {
    const clean = normalizeRelPath(relPath);
    if (!clean) return;
    const low = clean.toLowerCase();
    state.recentPaths = [clean, ...state.recentPaths.filter((p) => p.toLowerCase() !== low)].slice(0, MAX_RECENT_PATHS);
  }

  function syncChipUi() {
    if (!chipBtn) return;
    const lbl = chipBtn.querySelector('.zs-lf-chip-lbl');
    chipBtn.classList.toggle('is-mounted', Boolean(state.dirHandle && state.permState === 'granted'));
    chipBtn.classList.toggle('is-needs-perm', Boolean(state.dirHandle && state.permState !== 'granted'));
    if (!state.dirHandle) {
      if (lbl) lbl.textContent = '@file';
      chipBtn.title = hasDirectoryPicker()
        ? 'Mount a read-only local folder for @file context (/files)'
        : 'Local folder picker requires a Chromium browser (HTTPS or localhost)';
      return;
    }
    const name = state.rootName || state.dirHandle.name || 'folder';
    if (state.permState !== 'granted') {
      if (lbl) lbl.textContent = `${name} !`;
      chipBtn.title = `Click to grant read access to "${name}" (/files)`;
      return;
    }
    if (state.scanning) {
      if (lbl) lbl.textContent = `${name} (...)`;
      chipBtn.title = `Indexing "${name}" (read-only)...`;
      return;
    }
    if (lbl) lbl.textContent = name;
    chipBtn.title = `Mounted read-only: ${name} (${state.files.length}${state.truncated ? '+' : ''} files). Click to manage (/files)`;
  }

  function closeAtPop() {
    if (atPopEl) {
      atPopEl.classList.remove('open');
      atPopEl.replaceChildren();
    }
    atMatches = [];
    atIdx = 0;
    atTrigger = null;
    atActionMode = null;
  }

  function getPortalHost() {
    return Z.uiRefs?.portalEl || document.getElementById('__zero_portal') || document.getElementById('__zero_root') || document.body;
  }

  function openModal({ title, bodyNodes, actions, onDismiss = null }) {
    if (activeModalClose) {
      try { activeModalClose(); } catch (_) {}
    }
    const host = getPortalHost();
    if (!host) return () => {};
    let closed = false;
    const finish = (invokeDismiss = false) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      if (activeModalClose === finish) activeModalClose = null;
      if (invokeDismiss && typeof onDismiss === 'function') onDismiss();
    };
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.zs-confirm-backdrop, .cli-picker-backdrop, .zs-prompt-modal-backdrop, .zs-ctx-backdrop, .zs-lightbox-backdrop, .zs-opdf-backdrop')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      finish(true);
    };
    const closeBtn = h('button', {
      type: 'button',
      className: 'zs-lf-modal-close',
      'aria-label': 'Close dialog',
      textContent: '\u00d7',
      onClick: () => finish(true),
    });
    const actionBtns = (actions || []).map((act) => h('button', {
      type: 'button',
      className: 'zs-lf-btn' + (act.variant ? ` ${act.variant}` : ''),
      textContent: act.label,
      onClick: () => act.onClick(finish),
    }));
    const modal = h('div', {
      className: 'zs-lf-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': title,
      onClick: (e) => e.stopPropagation(),
    },
      h('div', { className: 'zs-lf-modal-head' },
        h('span', { className: 'zs-lf-modal-title', textContent: title }),
        closeBtn
      ),
      h('div', { className: 'zs-lf-modal-body' }, ...bodyNodes.filter(Boolean)),
      h('div', { className: 'zs-lf-modal-actions' }, ...actionBtns)
    );
    const backdrop = h('div', {
      className: 'zs-lf-modal-backdrop',
      onClick: () => finish(true),
    }, modal);
    document.addEventListener('keydown', onKeyDown, true);
    host.appendChild(backdrop);
    activeModalClose = () => finish(true);
    const firstPrimary = modal.querySelector('.zs-lf-btn.primary') || modal.querySelector('.zs-lf-btn');
    try { firstPrimary?.focus?.(); } catch (_) {}
    return () => finish(false);
  }

  async function indexDirectory(dirHandle) {
    if (!dirHandle || !isEnabled()) return { count: 0, truncated: false, aborted: true };
    const gen = ++state.scanGen;
    state.scanning = true;
    state.truncated = false;
    syncChipUi();

    const collected = [];
    let visited = 0;
    let truncated = false;

    const walk = async (handle, prefix, depth) => {
      if (gen !== state.scanGen || !isEnabled() || truncated) return;
      if (depth > MAX_INDEX_DEPTH) return;
      let iter;
      try {
        iter = typeof handle.values === 'function' ? handle.values() : null;
      } catch (_) {
        return;
      }
      if (!iter) return;
      try {
        for await (const entry of iter) {
          if (gen !== state.scanGen || !isEnabled() || truncated) return;
          visited++;
          if (visited > MAX_VISITED_ENTRIES) {
            truncated = true;
            return;
          }
          if (visited % INDEX_YIELD_EVERY === 0) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            if (gen !== state.scanGen || !isEnabled() || truncated) return;
          }
          const entryName = String(entry?.name || '');
          if (!entryName || entryName === '.' || entryName === '..') continue;
          if (entry.kind === 'directory') {
            if (IGNORED_DIRS.has(entryName.toLowerCase())) continue;
            await walk(entry, prefix ? `${prefix}/${entryName}` : entryName, depth + 1);
          } else if (entry.kind === 'file') {
            const rel = prefix ? `${prefix}/${entryName}` : entryName;
            if (!isSafeRelativePath(rel)) continue;
            collected.push(makeIndexEntry(rel));
            if (collected.length >= MAX_INDEX_FILES) {
              truncated = true;
              return;
            }
          }
        }
      } catch (_) {
        // Skip unreadable directories without breaking the entire index
      }
    };

    try {
      await walk(dirHandle, '', 0);
    } finally {
      if (gen === state.scanGen) {
        state.scanning = false;
      }
    }

    if (gen !== state.scanGen || !isEnabled()) {
      return { count: state.files.length, truncated: state.truncated, aborted: true };
    }
    collected.sort((a, b) => a.path.localeCompare(b.path, 'en'));
    const nextMap = new Map();
    for (const f of collected) nextMap.set(f.pathLow, f);
    state.files = collected;
    state.fileMap = nextMap;
    state.truncated = truncated;
    syncChipUi();
    return { count: collected.length, truncated, aborted: false };
  }

  async function saveRootHandle(handle) {
    try {
      await Z.db?.saveKvImmediate?.(ROOT_HANDLE_KV_KEY, handle);
    } catch (_) {}
  }

  async function clearRootHandle() {
    try {
      await Z.db?.deleteKvImmediate?.(ROOT_HANDLE_KV_KEY);
    } catch (_) {}
  }

  function applyMountedHandle(handle) {
    state.mountGen++;
    state.dirHandle = handle;
    state.rootName = String(handle?.name || 'workspace');
    state.permState = 'granted';
    state.files = [];
    state.fileMap = new Map();
    state.truncated = false;
    syncChipUi();
  }

  async function mountFolderInteractive() {
    if (!isEnabled()) {
      Z.io?.showToast?.('Enable Local Workspace Files in Settings -> Extensions');
      return { ok: false, reason: 'disabled' };
    }
    if (!hasDirectoryPicker()) {
      Z.io?.showToast?.('Local folder mounting requires a Chromium browser with showDirectoryPicker');
      return { ok: false, reason: 'unsupported' };
    }
    const genBefore = state.mountGen;
    let handle;
    try {
      // Must execute synchronously before any await to preserve transient user activation
      handle = await window.showDirectoryPicker({ id: 'reremake-local-files', mode: 'read' });
    } catch (err) {
      if (err?.name === 'AbortError') return { ok: false, cancelled: true };
      Z.io?.showToast?.(`Could not mount folder: ${err?.message || err}`);
      return { ok: false, error: err };
    }
    if (!handle || !isEnabled() || state.mountGen !== genBefore) return { ok: false, cancelled: true };
    applyMountedHandle(handle);
    const curMountGen = state.mountGen;
    await saveRootHandle(handle);
    if (!isEnabled() || state.mountGen !== curMountGen || state.dirHandle !== handle) {
      return { ok: false, cancelled: true };
    }
    const idxRes = await indexDirectory(handle);
    if (!idxRes.aborted) {
      const cap = idxRes.truncated ? ` (capped)` : '';
      Z.io?.showToast?.(`Mounted "${state.rootName}" (${idxRes.count} files${cap})`);
    }
    return { ok: true, rootName: state.rootName, count: idxRes.count, truncated: idxRes.truncated };
  }

  async function requestRootPermissionAndIndex() {
    const handle = state.dirHandle;
    const gen = state.mountGen;
    if (!handle) return { ok: false, reason: 'unmounted' };
    let perm = 'prompt';
    try {
      // Synchronous call inside click gesture
      perm = typeof handle.requestPermission === 'function'
        ? await handle.requestPermission({ mode: 'read' })
        : 'granted';
    } catch (err) {
      perm = 'prompt';
    }
    if (state.dirHandle !== handle || state.mountGen !== gen || !isEnabled()) {
      return { ok: false, cancelled: true };
    }
    state.permState = perm || 'prompt';
    syncChipUi();
    if (perm !== 'granted') {
      Z.io?.showToast?.(`Read access not granted for "${state.rootName}"`);
      return { ok: false, permState: state.permState };
    }
    const idxRes = await indexDirectory(handle);
    if (!idxRes.aborted) {
      Z.io?.showToast?.(`Read access granted: "${state.rootName}" (${idxRes.count} files)`);
    }
    return { ok: true, permState: 'granted', count: idxRes.count };
  }

  async function unmountFolder() {
    state.mountGen++;
    state.scanGen++;
    state.dirHandle = null;
    state.rootName = '';
    state.permState = 'none';
    state.files = [];
    state.fileMap = new Map();
    state.scanning = false;
    state.truncated = false;
    closeAtPop();
    syncChipUi();
    await clearRootHandle();
    Z.io?.showToast?.('Local workspace unmounted');
    return true;
  }

  async function hydrateSavedRoot() {
    if (!isEnabled() || !Z.db?.getKvImmediate || state.hydratedForSession || state.hydrating) return;
    if (!Z.db?.store?.ready) return;
    state.hydrating = true;
    try {
      const saved = await Z.db.getKvImmediate(ROOT_HANDLE_KV_KEY);
      state.hydratedForSession = true;
      if (!saved || typeof saved !== 'object' || !isEnabled()) return;
      state.dirHandle = saved;
      state.rootName = String(saved.name || 'workspace');
      let perm = 'prompt';
      if (typeof saved.queryPermission === 'function') {
        try {
          perm = await saved.queryPermission({ mode: 'read' });
        } catch (_) {
          perm = 'prompt';
        }
      } else {
        perm = 'granted';
      }
      state.permState = perm || 'prompt';
      syncChipUi();
      if (state.permState === 'granted' && isEnabled()) {
        await indexDirectory(saved);
      }
    } catch (_) {
      state.hydratedForSession = true;
    } finally {
      state.hydrating = false;
    }
  }

  function openFolderManagerModal() {
    if (!state.dirHandle) {
      mountFolderInteractive();
      return;
    }
    const statusText = state.permState === 'granted'
      ? (state.scanning ? 'Indexing...' : `Read-only (${state.files.length}${state.truncated ? `+ (cap ${MAX_INDEX_FILES})` : ''} files)`)
      : `Permission required (${state.permState})`;
    const statusCls = state.permState === 'granted' ? 'is-ok' : 'is-warn';
    const metaBox = h('div', { className: 'zs-lf-meta-box' },
      h('div', { className: 'zs-lf-meta-row' },
        h('span', { className: 'zs-lf-meta-k', textContent: 'Folder' }),
        h('span', { className: 'zs-lf-meta-v is-cyan', textContent: state.rootName || 'workspace' })
      ),
      h('div', { className: 'zs-lf-meta-row' },
        h('span', { className: 'zs-lf-meta-k', textContent: 'Access' }),
        h('span', { className: `zs-lf-meta-v ${statusCls}`, textContent: statusText })
      ),
      h('div', { className: 'zs-lf-meta-row' },
        h('span', { className: 'zs-lf-meta-k', textContent: 'Limits' }),
        h('span', { className: 'zs-lf-meta-v', textContent: '256 KB/file \u00b7 8 KB binary sniff \u00b7 12 files/send' })
      ),
      h('div', { className: 'zs-lf-meta-row' },
        h('span', { className: 'zs-lf-meta-k', textContent: 'Ignored' }),
        h('span', { className: 'zs-lf-meta-v', textContent: Array.from(IGNORED_DIRS).join(', ') })
      )
    );
    const actions = [];
    if (state.permState !== 'granted') {
      actions.push({
        label: 'Grant Read Access',
        variant: 'primary',
        onClick: (close) => {
          const p = requestRootPermissionAndIndex();
          close();
          return p;
        },
      });
    } else {
      actions.push({
        label: 'Refresh Index',
        variant: 'primary',
        onClick: async (close) => {
          close();
          const res = await indexDirectory(state.dirHandle);
          if (!res.aborted) {
            Z.io?.showToast?.(`Refreshed "${state.rootName}" (${res.count} files)`);
          }
        },
      });
    }
    actions.push(
      {
        label: 'Switch Folder',
        onClick: (close) => {
          const p = mountFolderInteractive();
          close();
          return p;
        },
      },
      {
        label: 'Unmount',
        variant: 'danger',
        onClick: async (close) => {
          close();
          await unmountFolder();
        },
      },
      {
        label: 'Close',
        onClick: (close) => close(),
      }
    );
    openModal({
      title: 'Local Workspace Files (Read-Only)',
      bodyNodes: [
        h('div', { textContent: 'Type @ in the composer to reference files. Referenced files are always re-read fresh from disk on send (zero writes).' }),
        metaBox,
      ],
      actions,
    });
  }

  function insertAtSelection(ta, entry) {
    if (!ta || !entry || !atTrigger) return;
    const insertion = formatAtInsertion(entry.path);
    const start = atTrigger.start;
    const end = atTrigger.end;
    if (Z.perf?.insertTextareaText) {
      Z.perf.insertTextareaText(ta, insertion, start, end);
    } else {
      const cur = String(ta.value || '');
      const next = cur.slice(0, start) + insertion + cur.slice(end);
      const caret = start + insertion.length;
      ta.value = next;
      try { ta.focus?.({ preventScroll: true }); } catch (_) {}
      try { ta.setSelectionRange?.(caret, caret); } catch (_) {}
      Z.dom.autoResize?.(ta, 18, 210);
      Z.ui?.saveActiveDraft?.(next, true);
      Z.tokens?.scheduleDraftTokenRefresh?.();
    }
    recordRecentPath(entry.path);
    // Explicitly close because Z.perf.insertTextareaText does not emit a DOM input event in attached mode
    closeAtPop();
  }

  function renderAtPop(ta) {
    if (!isEnabled() || !ta || !atPopEl) {
      closeAtPop();
      return;
    }
    if (Z.ui?.isSlashPopOpen?.()) {
      closeAtPop();
      return;
    }
    const selStart = typeof ta.selectionStart === 'number' ? ta.selectionStart : String(ta.value || '').length;
    const selEnd = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : selStart;
    if (selStart !== selEnd) {
      closeAtPop();
      return;
    }
    const trig = findActiveAtTrigger(ta.value, selStart);
    if (!trig) {
      closeAtPop();
      return;
    }
    atTrigger = trig;

    if (!state.dirHandle) {
      atMatches = [];
      atIdx = 0;
      atActionMode = 'mount';
      const btn = h('button', {
        type: 'button',
        className: 'zs-lf-at-item is-active',
        onMousedown: (e) => e.preventDefault(),
        onClick: () => {
          closeAtPop();
          mountFolderInteractive();
        },
      },
        h('span', { className: 'zs-lf-at-action', textContent: hasDirectoryPicker() ? 'Mount local folder (read-only)...' : 'Local folder picker unavailable in this browser' }),
        h('span', { className: 'zs-lf-at-dir', textContent: 'Tab / click' })
      );
      atPopEl.replaceChildren(
        h('div', { className: 'zs-lf-at-head' },
          h('span', { textContent: '@file workspace' }),
          h('span', { textContent: 'not mounted' })
        ),
        btn
      );
      atPopEl.classList.add('open');
      return;
    }

    if (state.permState !== 'granted') {
      atMatches = [];
      atIdx = 0;
      atActionMode = 'perm';
      const btn = h('button', {
        type: 'button',
        className: 'zs-lf-at-item is-active',
        onMousedown: (e) => e.preventDefault(),
        onClick: () => {
          closeAtPop();
          requestRootPermissionAndIndex();
        },
      },
        h('span', { className: 'zs-lf-at-action is-warn', textContent: `Grant read access to "${state.rootName}"...` }),
        h('span', { className: 'zs-lf-at-dir', textContent: 'Tab / click' })
      );
      atPopEl.replaceChildren(
        h('div', { className: 'zs-lf-at-head' },
          h('span', { className: 'zs-lf-at-head-root', textContent: state.rootName }),
          h('span', { textContent: `permission: ${state.permState}` })
        ),
        btn
      );
      atPopEl.classList.add('open');
      return;
    }

    atActionMode = null;
    atMatches = matchIndexedFiles(state.files, trig.query, MAX_SUGGEST_ITEMS, state.recentPaths);
    if (atIdx >= atMatches.length) atIdx = 0;

    const head = h('div', { className: 'zs-lf-at-head' },
      h('span', { className: 'zs-lf-at-head-root', textContent: `@ ${state.rootName} (read-only)` }),
      h('span', {
        textContent: state.scanning
          ? 'indexing...'
          : `${state.files.length}${state.truncated ? '+' : ''} files`,
      })
    );

    if (!atMatches.length) {
      atPopEl.replaceChildren(
        head,
        h('div', { className: 'zs-lf-at-empty', textContent: state.scanning ? 'Indexing local folder...' : `No matches for "${trig.query}"` })
      );
      atPopEl.classList.add('open');
      return;
    }

    const rows = atMatches.map((entry, idx) => h('button', {
      type: 'button',
      className: 'zs-lf-at-item' + (idx === atIdx ? ' is-active' : ''),
      onMousedown: (e) => e.preventDefault(),
      onClick: () => insertAtSelection(ta, entry),
    },
      h('span', { className: 'zs-lf-at-name', textContent: entry.name }),
      h('span', { className: 'zs-lf-at-dir', textContent: entry.parentDir || '.' })
    ));
    atPopEl.replaceChildren(head, ...rows);
    atPopEl.classList.add('open');
  }

  function onComposerInput(_e, ta) {
    if (!isEnabled()) return;
    renderAtPop(ta);
  }

  function onComposerKeydown(e, ta) {
    if (!isEnabled() || !atPopEl || !atPopEl.classList.contains('open')) return false;
    if (e.isComposing || e.keyCode === 229) return false;
    if (Z.ui?.isSlashPopOpen?.()) {
      closeAtPop();
      return false;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeAtPop();
      return true;
    }
    if (atActionMode === 'mount' || atActionMode === 'perm') {
      // Only Tab (or explicit click) triggers mount/re-grant so Enter still sends normal @mentions
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        const mode = atActionMode;
        closeAtPop();
        if (mode === 'mount') mountFolderInteractive();
        else requestRootPermissionAndIndex();
        return true;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        closeAtPop();
      }
      return false;
    }
    if (!atMatches.length) return false;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      atIdx = (atIdx + 1) % atMatches.length;
      renderAtPop(ta);
      return true;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      atIdx = (atIdx - 1 + atMatches.length) % atMatches.length;
      renderAtPop(ta);
      return true;
    }
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      const chosen = atMatches[atIdx] || atMatches[0];
      insertAtSelection(ta, chosen);
      return true;
    }
    return false;
  }

  async function resolveFileHandle(dirHandle, relPath) {
    const clean = normalizeRelPath(relPath);
    if (!isSafeRelativePath(clean)) return { ok: false, reason: 'invalid path' };
    const segs = clean.split('/');
    let cur = dirHandle;
    try {
      for (let i = 0; i < segs.length - 1; i++) {
        cur = await cur.getDirectoryHandle(segs[i], { create: false });
      }
      const fh = await cur.getFileHandle(segs[segs.length - 1], { create: false });
      return { ok: true, handle: fh, path: clean };
    } catch (err) {
      if (segs.length === 1 && err?.name === 'NotFoundError') {
        const targetLow = segs[0].toLowerCase();
        const hits = state.files.filter((f) => f.nameLow === targetLow);
        if (hits.length === 1) {
          return resolveFileHandle(dirHandle, hits[0].path);
        }
        if (hits.length > 1) {
          return { ok: false, reason: `ambiguous (${hits.length} matches)` };
        }
      }
      if (err?.name === 'NotFoundError') return { ok: false, reason: 'not found' };
      if (err?.name === 'TypeMismatchError') return { ok: false, reason: 'not a file' };
      return { ok: false, reason: err?.name || 'unreadable' };
    }
  }

  async function readFreshFileAttachment(dirHandle, relPath) {
    const resolved = await resolveFileHandle(dirHandle, relPath);
    if (!resolved.ok) return { ok: false, path: relPath, reason: resolved.reason };
    let file;
    try {
      file = await resolved.handle.getFile();
    } catch (err) {
      return { ok: false, path: resolved.path, reason: err?.name === 'NotFoundError' ? 'not found' : 'unreadable' };
    }
    if (Number(file.size) > MAX_FILE_BYTES) {
      return { ok: false, path: resolved.path, reason: `exceeds ${Math.round(MAX_FILE_BYTES / 1024)} KB` };
    }
    try {
      const headBlob = typeof file.slice === 'function' ? file.slice(0, BINARY_SNIFF_BYTES) : file;
      if (headBlob && typeof headBlob.arrayBuffer === 'function') {
        const buf = await headBlob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i++) {
          if (bytes[i] === 0) return { ok: false, path: resolved.path, reason: 'binary file' };
        }
      }
    } catch (_) {
      return { ok: false, path: resolved.path, reason: 'binary check failed' };
    }
    let rawText;
    try {
      rawText = await file.text();
    } catch (_) {
      return { ok: false, path: resolved.path, reason: 'read failed' };
    }
    const cleanText = String(rawText ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (cleanText.includes('\u0000')) {
      return { ok: false, path: resolved.path, reason: 'binary file' };
    }
    return {
      ok: true,
      path: resolved.path,
      size: Number(file.size) || cleanText.length,
      attachment: {
        id: uid('att'),
        kind: 'text',
        name: resolved.path,
        mimeType: 'text/plain',
        size: Number(file.size) || cleanText.length,
        text: cleanText,
      },
    };
  }

  function promptPermissionOrMountGate({ mode, refs, signal }) {
    return new Promise((resolve) => {
      if (signal?.aborted) {
        resolve('cancel');
        return;
      }
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(val);
      };
      const onAbort = () => {
        try { closeFn?.(); } catch (_) {}
        done('cancel');
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      const previewRefs = refs.slice(0, 8).map((p) => h('div', { className: 'zs-lf-file-row' },
        h('span', { className: 'zs-lf-file-path', textContent: `@${p}` })
      ));
      if (refs.length > 8) {
        previewRefs.push(h('div', { className: 'zs-lf-file-reason', textContent: `+${refs.length - 8} more` }));
      }
      const isMount = mode === 'mount';
      const isDenied = !isMount && state.permState === 'denied';
      const title = isMount
        ? 'Mount Local Folder for @file'
        : (isDenied
          ? `Read Access Denied for "${state.rootName}"`
          : `Grant Read Access to "${state.rootName}"`);
      const desc = isMount
        ? 'This message references local @file paths, but no folder is mounted yet. Mount a read-only folder to attach live contents.'
        : (isDenied
          ? 'Browser read permission is denied for this folder. Re-select the folder (or allow it in browser site settings) to attach live contents.'
          : 'Browser read permission expired (e.g. after reload). Click once below to re-grant read-only access and send with fresh disk contents.');

      const actions = [];
      if (isMount) {
        actions.push({
          label: 'Mount Folder & Send',
          variant: 'primary',
          onClick: (close) => {
            let p;
            try {
              p = window.showDirectoryPicker({ id: 'reremake-local-files', mode: 'read' });
            } catch (err) {
              if (err?.name !== 'AbortError') Z.io?.showToast?.(`Could not mount folder: ${err?.message || err}`);
              close();
              done('cancel');
              return;
            }
            close();
            p.then(async (handle) => {
              if (!handle) { done('cancel'); return; }
              applyMountedHandle(handle);
              await saveRootHandle(handle);
              done('proceed');
            }).catch((err) => {
              if (err?.name !== 'AbortError') Z.io?.showToast?.(`Could not mount folder: ${err?.message || err}`);
              done('cancel');
            });
          },
        });
      } else {
        if (!isDenied) {
          actions.push({
            label: 'Grant Read Access & Send',
            variant: 'primary',
            onClick: (close) => {
              const handle = state.dirHandle;
              const gen = state.mountGen;
              if (!handle || typeof handle.requestPermission !== 'function') {
                close();
                done('proceed');
                return;
              }
              let p;
              try {
                // Must invoke synchronously inside the click gesture
                p = handle.requestPermission({ mode: 'read' });
              } catch (_) {
                close();
                done('cancel');
                return;
              }
              close();
              p.then((perm) => {
                if (state.dirHandle !== handle || state.mountGen !== gen) { done('cancel'); return; }
                state.permState = perm || 'prompt';
                syncChipUi();
                if (perm === 'granted') {
                  if (!state.files.length && !state.scanning) indexDirectory(handle);
                  done('proceed');
                } else {
                  Z.io?.showToast?.(`Read access not granted for "${state.rootName}"`);
                  done('cancel');
                }
              }).catch(() => done('cancel'));
            },
          });
        }
        actions.push({
          label: 'Pick Folder Again',
          variant: isDenied ? 'primary' : undefined,
          onClick: (close) => {
            let p;
            try {
              p = window.showDirectoryPicker({ id: 'reremake-local-files', mode: 'read' });
            } catch (err) {
              if (err?.name !== 'AbortError') Z.io?.showToast?.(`Could not mount folder: ${err?.message || err}`);
              close();
              done('cancel');
              return;
            }
            close();
            p.then(async (handle) => {
              if (!handle) { done('cancel'); return; }
              applyMountedHandle(handle);
              await saveRootHandle(handle);
              done('proceed');
            }).catch((err) => {
              if (err?.name !== 'AbortError') Z.io?.showToast?.(`Could not mount folder: ${err?.message || err}`);
              done('cancel');
            });
          },
        });
      }
      actions.push(
        {
          label: 'Send Without @files',
          onClick: (close) => {
            close();
            done('skip');
          },
        },
        {
          label: 'Cancel',
          onClick: (close) => {
            close();
            done('cancel');
          },
        }
      );

      const closeFn = openModal({
        title,
        bodyNodes: [
          h('div', { textContent: desc }),
          h('div', { className: 'zs-lf-file-list' }, ...previewRefs),
        ],
        actions,
        onDismiss: () => done('cancel'),
      });
    });
  }

  function promptAllSkippedModal({ skipped, signal }) {
    return new Promise((resolve) => {
      if (signal?.aborted) {
        resolve('cancel');
        return;
      }
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(val);
      };
      const onAbort = () => {
        try { closeFn?.(); } catch (_) {}
        done('cancel');
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      const rows = skipped.map((s) => h('div', { className: 'zs-lf-file-row' },
        h('span', { className: 'zs-lf-file-path', textContent: s.path }),
        h('span', { className: 'zs-lf-file-reason', textContent: s.reason })
      ));

      const closeFn = openModal({
        title: 'No @file References Attached',
        bodyNodes: [
          h('div', { textContent: 'None of the referenced local files could be attached:' }),
          h('div', { className: 'zs-lf-file-list' }, ...rows),
        ],
        actions: [
          {
            label: 'Send Without @files',
            onClick: (close) => { close(); done('skip'); },
          },
          {
            label: 'Cancel & Edit',
            variant: 'primary',
            onClick: (close) => { close(); done('cancel'); },
          },
        ],
        onDismiss: () => done('cancel'),
      });
    });
  }

  async function continueResolveAfterPermission(ctx, refs, permPromise, initialPermError) {
    if (ctx.signal?.aborted || ctx.masterJob?.cancelled) return { abort: true };
    let perm = initialPermError ? 'prompt' : 'granted';
    if (permPromise) {
      try {
        perm = await permPromise;
      } catch (_) {
        perm = 'prompt';
      }
    }
    if (ctx.signal?.aborted || ctx.masterJob?.cancelled) return { abort: true };
    state.permState = perm || 'prompt';
    syncChipUi();

    if (perm !== 'granted') {
      // Wait for user to click 1-click re-grant, skip, or cancel
      ctx.setStatus?.('Waiting for folder access...');
      const choice = await promptPermissionOrMountGate({ mode: 'perm', refs, signal: ctx.signal });
      if (ctx.signal?.aborted || ctx.masterJob?.cancelled || choice === 'cancel') return { abort: true };
      if (choice === 'skip') return null;
    }

    if (!state.dirHandle) return { abort: true };
    if (!state.files.length && !state.scanning) {
      if (refs.some((r) => !r.includes('/'))) {
        await indexDirectory(state.dirHandle);
        if (ctx.signal?.aborted || ctx.masterJob?.cancelled) return { abort: true };
      } else {
        indexDirectory(state.dirHandle);
      }
    }

    ctx.setStatus?.('Reading @file context...');
    const existingAtts = Array.isArray(ctx.attachments) ? ctx.attachments : [];
    const resolvedAtts = [];
    const skipped = [];
    let totalBytes = 0;

    for (let i = 0; i < refs.length; i++) {
      if (ctx.signal?.aborted || ctx.masterJob?.cancelled) return { abort: true };
      const rel = refs[i];
      if (resolvedAtts.length >= MAX_FILES_PER_SEND) {
        skipped.push({ path: rel, reason: `send limit (${MAX_FILES_PER_SEND} files)` });
        continue;
      }
      const res = await readFreshFileAttachment(state.dirHandle, rel);
      if (ctx.signal?.aborted || ctx.masterJob?.cancelled) return { abort: true };
      if (!res.ok) {
        skipped.push({ path: res.path || rel, reason: res.reason });
        continue;
      }
      if (totalBytes + res.size > MAX_TOTAL_BYTES_PER_SEND) {
        skipped.push({ path: res.path, reason: 'total 1 MB cap' });
        continue;
      }
      const isDup = [...existingAtts, ...resolvedAtts].some((a) => (
        a && a.kind === 'text' && !a.hidden && a.name === res.attachment.name && a.text === res.attachment.text
      ));
      if (isDup) continue;
      totalBytes += res.size;
      resolvedAtts.push(res.attachment);
      recordRecentPath(res.path);
    }

    if (ctx.signal?.aborted || ctx.masterJob?.cancelled) return { abort: true };
    if (!resolvedAtts.length && skipped.length) {
      const choice = await promptAllSkippedModal({ skipped, signal: ctx.signal });
      if (ctx.signal?.aborted || ctx.masterJob?.cancelled || choice === 'cancel') return { abort: true };
      return null;
    }
    if (resolvedAtts.length) {
      const skipNote = skipped.length ? ` (skipped ${skipped.length}: ${skipped[0].path} - ${skipped[0].reason})` : '';
      Z.io?.showToast?.(`Attached ${resolvedAtts.length} fresh file${resolvedAtts.length === 1 ? '' : 's'}${skipNote}`);
      return { extraAttachments: resolvedAtts };
    }
    return null;
  }

  // Must stay synchronous at entry (no async keyword!) so requestPermission runs before the first await
  function onBeforeSend(ctx) {
    if (!isEnabled()) return null;
    const refs = extractFileRefsFromPrompt(ctx?.draft, state.files);
    if (!refs.length) return null;

    if (!state.dirHandle) {
      if (!hasDirectoryPicker()) {
        Z.io?.showToast?.('Local folder picker unavailable; sending without @file attachments');
        return null;
      }
      ctx.setStatus?.('Waiting for folder mount...');
      return promptPermissionOrMountGate({ mode: 'mount', refs, signal: ctx.signal }).then((choice) => {
        if (ctx.signal?.aborted || ctx.masterJob?.cancelled || choice === 'cancel') return { abort: true };
        if (choice === 'skip') return null;
        return continueResolveAfterPermission(ctx, refs, null, false);
      });
    }

    if (state.permState === 'prompt') {
      // Trigger permission prompt synchronously while transient user activation is alive
      let permPromise = null;
      let permErr = false;
      if (typeof state.dirHandle.requestPermission === 'function') {
        try {
          permPromise = Promise.resolve(state.dirHandle.requestPermission({ mode: 'read' }));
        } catch (_) {
          permErr = true;
        }
      }
      return continueResolveAfterPermission(ctx, refs, permPromise, permErr);
    }

    if (state.permState === 'denied') {
      let permPromise = null;
      let permErr = false;
      if (typeof state.dirHandle.requestPermission === 'function') {
        try {
          permPromise = Promise.resolve(state.dirHandle.requestPermission({ mode: 'read' }));
        } catch (_) {
          permErr = true;
        }
      }
      return continueResolveAfterPermission(ctx, refs, permPromise, permErr);
    }

    // Verify cached 'granted' permission passively; if silently revoked, fall back to the 1-click re-grant modal
    if (typeof state.dirHandle.queryPermission === 'function') {
      let qp;
      try {
        qp = state.dirHandle.queryPermission({ mode: 'read' });
      } catch (_) {
        return continueResolveAfterPermission(ctx, refs, null, true);
      }
      return Promise.resolve(qp).then((perm) => {
        if (perm === 'granted') {
          return continueResolveAfterPermission(ctx, refs, null, false);
        }
        state.permState = perm || 'prompt';
        syncChipUi();
        return continueResolveAfterPermission(ctx, refs, Promise.resolve(perm || 'prompt'), false);
      });
    }

    return continueResolveAfterPermission(ctx, refs, null, false);
  }

  function computeSafeFence(code) {
    const src = String(code || '');
    const runs = src.match(/`+/g);
    let maxRun = 2;
    if (runs) {
      for (const r of runs) {
        if (r.length > maxRun) maxRun = r.length;
      }
    }
    return '`'.repeat(Math.max(3, maxRun + 1));
  }

  function detectPatchKind(code, lang) {
    const src = String(code || '');
    const cleanLang = String(lang || '').trim().toLowerCase();
    if (/^<{5,}\s*SEARCH\b/m.test(src) && /^={5,}\s*$/m.test(src) && /^>{5,}\s*REPLACE\b/m.test(src)) {
      return 'SEARCH/REPLACE patch';
    }
    const isDiff = Z.md?.isDiffLang ? Z.md.isDiffLang(cleanLang) : (cleanLang === 'diff' || cleanLang === 'patch');
    if (isDiff || (/^---\s+/m.test(src) && /^\+\+\+\s+/m.test(src) && /^@@\s+/m.test(src))) {
      return 'Unified diff';
    }
    return 'Code / implementation snippet';
  }

  function collectTurnContextFiles(msg, messages) {
    if (!msg || !Array.isArray(messages) || !messages.length) return [];
    const idx = messages.findIndex((m) => m && m.id === msg.id);
    if (idx <= 0) return [];
    let userMsg = null;
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user' && !messages[i].hidden) {
        userMsg = messages[i];
        break;
      }
    }
    if (!userMsg) return [];
    const out = [];
    const seen = new Set();
    const pushName = (n) => {
      const clean = normalizeRelPath(n);
      if (!clean) return;
      const low = clean.toLowerCase();
      if (seen.has(low)) return;
      seen.add(low);
      out.push(clean);
    };
    if (Array.isArray(userMsg.attachments)) {
      for (const att of userMsg.attachments) {
        if (att && !att.hidden && att.kind === 'text' && att.name) pushName(att.name);
      }
    }
    for (const ref of extractFileRefsFromPrompt(userMsg.text, state.files)) {
      pushName(ref);
    }
    return out;
  }

  function formatInlineCode(raw) {
    const clean = String(raw ?? '').replace(/[\r\n]+/g, ' ');
    const runs = clean.match(/`+/g);
    let maxRun = 0;
    if (runs) {
      for (const r of runs) {
        if (r.length > maxRun) maxRun = r.length;
      }
    }
    const delim = '`'.repeat(maxRun + 1);
    const pad = (clean.startsWith('`') || clean.endsWith('`')) ? ' ' : '';
    return `${delim}${pad}${clean}${pad}${delim}`;
  }

  function buildCodeCardHandoff({ code, lang, suggestedFileName, msg, messages, rootName }) {
    const cleanCode = String(code ?? '').replace(/\r\n?/g, '\n');
    const cleanLang = String(lang || '').trim();
    const kind = detectPatchKind(cleanCode, cleanLang);
    const fence = computeSafeFence(cleanCode);
    const ctxFiles = collectTurnContextFiles(msg, messages);
    const lines = ['# AGY Handoff — Apply & Verify', ''];
    if (rootName) lines.push(`- **Workspace**: ${formatInlineCode(rootName)}`);
    if (suggestedFileName && !/^ai_studio_code\./i.test(suggestedFileName)) {
      lines.push(`- **Target file**: ${formatInlineCode(suggestedFileName)}`);
    }
    if (ctxFiles.length) {
      lines.push(`- **Referenced files**: ${ctxFiles.map((f) => formatInlineCode(f)).join(', ')}`);
    }
    lines.push(`- **Payload**: ${kind}`);
    lines.push(
      '',
      '## Instructions',
      '1. Apply the change below cleanly while preserving existing formatting, line endings, and repository conventions.',
      '2. Run the relevant build/test/verification checks and inspect any failures.',
      '3. Report exact files modified and verification output (do not skip failing checks).',
      '',
      `${fence}${cleanLang}`,
      cleanCode,
      fence
    );
    return lines.join('\n');
  }

  function buildTurnHandoff({ msg, messages, rootName }) {
    const body = String(msg?.text ?? '').replace(/\r\n?/g, '\n').trim();
    const ctxFiles = collectTurnContextFiles(msg, messages);
    const lines = ['# AGY Handoff — Implement & Verify', ''];
    if (rootName) lines.push(`- **Workspace**: ${formatInlineCode(rootName)}`);
    if (ctxFiles.length) {
      lines.push(`- **Referenced files**: ${ctxFiles.map((f) => formatInlineCode(f)).join(', ')}`);
    }
    lines.push(
      '',
      '## Instructions',
      '1. Review the design/patch guidance below against the live repository files.',
      '2. Implement the minimal correct changes (keep unrelated files untouched).',
      '3. Run build and test verification gates, then summarize modified files and results.',
      '',
      '## Guidance from AI Studio',
      '',
      body
    );
    return lines.join('\n');
  }

  async function copyToClipboard(text) {
    try {
      if (!navigator?.clipboard?.writeText) return false;
      await navigator.clipboard.writeText(String(text || ''));
      return true;
    } catch (_) {
      return false;
    }
  }

  function bindComposerListeners() {
    const ta = Z.uiRefs?.composerTa;
    const box = Z.uiRefs?.composerBox;
    if (!ta || !box) return;
    if (!atPopEl) {
      atPopEl = h('div', { className: 'zs-lf-at-pop', role: 'listbox', 'aria-label': 'Local workspace files' });
    }
    if (isEnabled() && atPopEl.parentNode !== box) {
      box.insertBefore(atPopEl, box.firstChild || null);
    } else if (!isEnabled() && atPopEl.parentNode) {
      closeAtPop();
      atPopEl.remove();
    }
    if (boundTa === ta) return;
    if (boundTaCleanup) {
      try { boundTaCleanup(); } catch (_) {}
      boundTaCleanup = null;
    }
    boundTa = ta;
    const onTaClick = () => { if (isEnabled()) renderAtPop(ta); };
    const onTaKeyup = (e) => {
      if (!isEnabled()) return;
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Backspace', 'Delete'].includes(e.key)) {
        renderAtPop(ta);
      }
    };
    const onTaPaste = () => { closeAtPop(); };
    ta.addEventListener('click', onTaClick);
    ta.addEventListener('keyup', onTaKeyup);
    ta.addEventListener('paste', onTaPaste);
    boundTaCleanup = () => {
      ta.removeEventListener('click', onTaClick);
      ta.removeEventListener('keyup', onTaKeyup);
      ta.removeEventListener('paste', onTaPaste);
    };
  }

  function ensureChipMounted() {
    if (!isEnabled()) {
      if (chipBtn) { chipBtn.remove(); chipBtn = null; }
      return;
    }
    const bar = Z.uiRefs?.composerBarEl;
    const attachBtn = Z.uiRefs?.attachBtn;
    if (!bar) return;
    if (!chipBtn) {
      chipBtn = h('button', {
        type: 'button',
        className: 'zs-lf-chip',
        onClick: (e) => {
          e.stopPropagation();
          if (!state.dirHandle) mountFolderInteractive();
          else if (state.permState !== 'granted') requestRootPermissionAndIndex();
          else openFolderManagerModal();
        },
      },
        makeSvg(ICONS.folder || ICONS.file, 13),
        h('span', { className: 'zs-lf-chip-lbl', textContent: '@file' })
      );
    }
    if (!chipBtn.isConnected) {
      bar.insertBefore(chipBtn, attachBtn || null);
    }
    syncChipUi();
  }

  function bindGlobalCloseListener() {
    if (docClickBound) return;
    docClickBound = true;
    document.addEventListener('click', (e) => {
      if (!atPopEl || !atPopEl.classList.contains('open')) return;
      const box = Z.uiRefs?.composerBox;
      if (box && box.contains(e.target)) return;
      closeAtPop();
    });
  }

  function syncExtensionState() {
    const on = isEnabled();
    ensureChipMounted();
    bindComposerListeners();
    bindGlobalCloseListener();
    if (!on) {
      state.scanGen++;
      state.scanning = false;
      closeAtPop();
      if (activeModalClose) {
        try { activeModalClose(); } catch (_) {}
      }
    } else if (Z.db?.store?.ready && !state.hydratedForSession) {
      hydrateSavedRoot();
    }
    if (Z.uiRefs?.chatCol?.isConnected) {
      Z.ui?.renderChatMessages?.();
    }
  }

  // ── Register Core Hooks ──
  Z.registerSettingsExtension?.({
    key: EXT_KEY,
    label: 'Local Workspace Files (@file & AGY Handoff)',
    desc: 'Mount a read-only local folder for live @file context injection and 1-click Copy AGY Handoff (zero disk writes).',
    defaultVal: false,
    onChange: () => syncExtensionState(),
  });

  Z.registerComposerAction?.(() => {
    if (!isEnabled()) return null;
    ensureChipMounted();
    return null; // managed explicitly so toggle ON/OFF cleanly mounts & unmounts
  }, { slot: 'beforeAttach' });

  Z.registerComposerInputHook?.(onComposerInput);
  Z.registerComposerKeydownHook?.(onComposerKeydown);
  Z.registerBeforeSendHook?.(onBeforeSend);

  Z.registerCodeCardAction?.((actionCtx) => {
    if (!isEnabled() || actionCtx.isStreaming || actionCtx.isThought) return null;
    const btn = h('button', {
      type: 'button',
      className: 'zs-small-btn zs-lf-handoff-btn',
      textContent: 'AGY Handoff',
      title: 'Copy AGY Handoff prompt for this code block',
      onClick: async (e) => {
        e.stopPropagation();
        const liveMessages = Z.db?.getActiveMessages?.() || (actionCtx.msg ? [actionCtx.msg] : []);
        const text = buildCodeCardHandoff({
          code: actionCtx.code,
          lang: actionCtx.lang,
          suggestedFileName: actionCtx.suggestedFileName,
          msg: actionCtx.msg,
          messages: liveMessages,
          rootName: state.rootName,
        });
        const ok = await copyToClipboard(text);
        if (ok) {
          btn.textContent = 'Copied';
          Z.io?.showToast?.('Copied AGY Handoff prompt');
          setTimeout(() => { if (btn.isConnected) btn.textContent = 'AGY Handoff'; }, 1200);
        } else {
          Z.io?.showToast?.('Clipboard copy failed');
        }
      },
    });
    return btn;
  });

  Z.registerTurnAction?.(({ msg }) => {
    if (!isEnabled() || !msg || msg.role !== 'model' || msg.isStreaming || msg.isCompactSummary) return null;
    if (!String(msg.text || '').trim()) return null;
    return h('button', {
      type: 'button',
      className: 'zs-act-btn',
      'data-act': 'copy-agy-handoff',
      'data-menu-label': 'Copy AGY Handoff',
      title: 'Copy AGY Handoff prompt for this turn',
      onClick: async (e) => {
        e.stopPropagation();
        const liveMessages = Z.db?.getActiveMessages?.() || [];
        const liveMsg = liveMessages.find((m) => m && m.id === msg.id) || msg;
        const text = buildTurnHandoff({
          msg: liveMsg,
          messages: liveMessages,
          rootName: state.rootName,
        });
        const ok = await copyToClipboard(text);
        Z.io?.showToast?.(ok ? 'Copied AGY Handoff prompt' : 'Clipboard copy failed');
      },
    }, makeSvg(ICONS.terminal || ICONS.copy, 15));
  });

  Z.registerSlashCommand?.({
    cmd: '/files',
    arg: '[mount | refresh | unmount | status]',
    desc: 'Manage read-only local workspace folder (@file)',
    aliases: ['/folder'],
    handler: async ({ argLow }) => {
      if (!isEnabled()) {
        Z.io?.showToast?.('Enable Local Workspace Files in Settings -> Extensions');
        return;
      }
      if (argLow === 'mount' || argLow === 'open' || argLow === 'switch') {
        await mountFolderInteractive();
        return;
      }
      if (argLow === 'unmount' || argLow === 'clear' || argLow === 'remove') {
        await unmountFolder();
        return;
      }
      if (argLow === 'refresh' || argLow === 'reindex') {
        if (!state.dirHandle) {
          Z.io?.showToast?.('No local folder mounted (run /files mount)');
          return;
        }
        if (state.permState !== 'granted') {
          await requestRootPermissionAndIndex();
          return;
        }
        const res = await indexDirectory(state.dirHandle);
        if (!res.aborted) {
          Z.io?.showToast?.(`Refreshed "${state.rootName}" (${res.count} files)`);
        }
        return;
      }
      if (argLow === 'status') {
        if (!state.dirHandle) {
          Z.io?.showToast?.('No local folder mounted (run /files mount)');
        } else {
          Z.io?.showToast?.(`Local folder: ${state.rootName} · ${state.permState} · ${state.files.length}${state.truncated ? '+' : ''} files`);
        }
        return;
      }
      openFolderManagerModal();
    },
  });

  // ── Lifecycle Events ──
  Z.on('features:changed', (ev) => {
    if (!ev?.key || ev.key === EXT_KEY) syncExtensionState();
  });
  Z.on('db:ready', () => {
    if (isEnabled()) hydrateSavedRoot();
  });
  Z.on('ui:mounted', () => {
    ensureChipMounted();
    bindComposerListeners();
    bindGlobalCloseListener();
    if (isEnabled() && Z.db?.store?.ready) hydrateSavedRoot();
  });
  Z.on('cli:tabChanged', () => closeAtPop());

  if (Z.uiRefs?.composerBarEl) {
    ensureChipMounted();
    bindComposerListeners();
    bindGlobalCloseListener();
    if (isEnabled() && Z.db?.store?.ready) hydrateSavedRoot();
  }

  Z.extLocalFiles = {
    EXT_KEY,
    ROOT_HANDLE_KV_KEY,
    IGNORED_DIRS,
    MAX_FILE_BYTES,
    BINARY_SNIFF_BYTES,
    MAX_INDEX_FILES,
    MAX_INDEX_DEPTH,
    MAX_VISITED_ENTRIES,
    MAX_FILES_PER_SEND,
    MAX_TOTAL_BYTES_PER_SEND,
    isEnabled,
    isValidAtBoundary,
    isSafeRelativePath,
    stripFencedCodeBlocks,
    findActiveAtTrigger,
    formatAtInsertion,
    extractFileRefsFromPrompt,
    matchIndexedFiles,
    computeSafeFence,
    formatInlineCode,
    detectPatchKind,
    collectTurnContextFiles,
    buildCodeCardHandoff,
    buildTurnHandoff,
    mountFolderInteractive,
    requestRootPermissionAndIndex,
    unmountFolder,
    indexDirectory,
    hydrateSavedRoot,
    readFreshFileAttachment,
    openFolderManagerModal,
    closeAtPop,
    onBeforeSend,
    getState: () => ({
      mounted: Boolean(state.dirHandle),
      rootName: state.rootName,
      permState: state.permState,
      fileCount: state.files.length,
      truncated: state.truncated,
      scanning: state.scanning,
      files: state.files.map((f) => f.path),
      recentPaths: [...state.recentPaths],
    }),
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 16_ext_local_files.js <<<<<<<<<<<<<<<<<<<<
