// >>>>>>>>>>>>>>>>>>>> MODULE: 07e_cli_prompts_tab.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07E: CLI PROMPTS TAB & LOCAL FILE SYNC === */
(() => {
  'use strict';
  try { if (window.top !== window.self) return; } catch (_) { return; }

  const Z = window.__aisZero;
  const C = Z?.uiCtrl;
  if (!Z || !C || !Z.registerModule('07e_cli_prompts_tab', { name: 'CLI Prompts Tab & Local Sync' })) return;

  const { h, fmtTime } = Z.dom;
  const {
    closeMoveMenu,
    createNewPromptHelper,
    bindListRootDropHandlers,
    renderPromptsList,
  } = C;

  const PROMPT_SYNC_KV_PREFIX = 'prompt_sync:';
  const promptSyncInFlight = new Set();

  function hasFsAccessPicker() {
    return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
  }

  async function ensureHandleReadPermission(handle) {
    if (!handle) return false;
    try {
      if (typeof handle.queryPermission === 'function') {
        const cur = await handle.queryPermission({ mode: 'read' });
        if (cur === 'granted') return true;
      }
      if (typeof handle.requestPermission === 'function') {
        const next = await handle.requestPermission({ mode: 'read' });
        return next === 'granted';
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  async function pickLocalPromptFile() {
    if (hasFsAccessPicker()) {
      try {
        const [handle] = await window.showOpenFilePicker({
          id: 'reremake-prompt-sync',
          multiple: false,
          excludeAcceptAllOption: false,
          types: [{
            description: 'Prompt text files',
            accept: {
              'text/markdown': ['.md', '.markdown'],
              'text/plain': ['.txt', '.prompt'],
              'application/json': ['.json'],
              'application/xml': ['.xml'],
              'text/yaml': ['.yaml', '.yml'],
            },
          }],
        });
        if (!handle) return null;
        const file = await handle.getFile();
        return { handle, file, persistent: true };
      } catch (err) {
        if (err?.name === 'AbortError') return null;
        throw err;
      }
    }
    return await new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.txt,.md,.markdown,.prompt,.xml,.yaml,.yml,.json';
      inp.style.display = 'none';
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        inp.remove();
        resolve(val);
      };
      inp.addEventListener('change', () => {
        const file = inp.files?.[0] || null;
        finish(file ? { handle: null, file, persistent: false } : null);
      }, { once: true });
      inp.addEventListener('cancel', () => finish(null), { once: true });
      document.body.appendChild(inp);
      inp.click();
    });
  }

  async function syncPromptFromLocalFile(prompt, opts = {}) {
    if (!prompt || !prompt.id) return { ok: false, reason: 'no-prompt' };
    if (promptSyncInFlight.has(prompt.id)) return { ok: false, reason: 'busy' };
    const forcePick = Boolean(opts.forcePick);
    promptSyncInFlight.add(prompt.id);
    try {
      let handle = null;
      let file = null;
      let persistent = false;

      if (!forcePick && hasFsAccessPicker()) {
        handle = await Z.db?.getKvImmediate?.(PROMPT_SYNC_KV_PREFIX + prompt.id);
        if (handle) {
          const okPerm = await ensureHandleReadPermission(handle);
          if (okPerm) {
            try {
              file = await handle.getFile();
              persistent = true;
            } catch (err) {
              if (err?.name === 'NotFoundError') {
                Z.io?.showToast?.(`Linked file "${prompt.syncFileName || handle.name || 'file'}" not found — pick a file to re-link`, 3800);
              }
              handle = null;
              file = null;
            }
          } else {
            Z.io?.showToast?.('File read permission denied — pick file to re-link', 3600);
            handle = null;
          }
        }
      }

      if (!file) {
        const picked = await pickLocalPromptFile();
        if (!picked || !picked.file) return { ok: false, cancelled: true };
        if (!Z.db?.store?.prompts?.some((x) => x && x.id === prompt.id)) {
          return { ok: false, reason: 'deleted' };
        }
        handle = picked.handle;
        file = picked.file;
        persistent = Boolean(picked.persistent && handle);
        if (persistent) {
          const saved = await Z.db?.saveKvImmediate?.(PROMPT_SYNC_KV_PREFIX + prompt.id, handle);
          if (saved === false) persistent = false;
        }
      }

      const livePrompt = Z.db?.store?.prompts?.find((x) => x && x.id === prompt.id);
      if (!livePrompt) {
        return { ok: false, reason: 'deleted' };
      }

      const rawText = await file.text();
      const nextText = String(rawText ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      const prevNorm = String(livePrompt.text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      const changed = nextText !== prevNorm;
      const delta = nextText.length - prevNorm.length;
      const fileName = String(file.name || livePrompt.syncFileName || 'prompt.txt');

      if (persistent) {
        livePrompt.syncFileName = fileName;
        livePrompt.syncUpdatedAt = Date.now();
      }
      if (changed) {
        livePrompt.text = nextText;
        livePrompt.updatedAt = Date.now();
      }
      if (changed || persistent) {
        await Z.db?.markPromptDirty?.(livePrompt.id, true);
      }
      if (changed && Z.uiRefs?.prBodyTa && Z.db?.getActiveSystemPrompt?.()?.id === livePrompt.id) {
        Z.uiRefs.prBodyTa.value = livePrompt.text;
      }
      if (Z.uiRefs?.syncPromptsEditor) Z.uiRefs.syncPromptsEditor();
      renderPromptsList();
      Z.uiRefs?.syncCliFooter?.();
      Z.tokens?.scheduleTokenRefresh?.(true);

      const deltaStr = !changed
        ? 'unchanged'
        : `${delta >= 0 ? '+' : ''}${delta} chars`;
      const verb = persistent ? 'Synced' : 'Loaded';
      Z.io?.showToast?.(`${verb} "${fileName}" (${deltaStr})`, 2800);
      return { ok: true, changed, delta, persistent, fileName };
    } catch (err) {
      const msg = String(err?.message || err);
      Z.io?.showToast?.(`Prompt file sync failed: ${msg}`, 3600);
      return { ok: false, error: msg };
    } finally {
      promptSyncInFlight.delete(prompt.id);
    }
  }

  async function unlinkPromptLocalFile(prompt) {
    if (!prompt || !prompt.id) return false;
    if (promptSyncInFlight.has(prompt.id)) {
      Z.io?.showToast?.('Wait for local file sync to finish', 2000);
      return false;
    }
    delete prompt.syncFileName;
    delete prompt.syncUpdatedAt;
    await Z.db?.deleteKvImmediate?.(PROMPT_SYNC_KV_PREFIX + prompt.id);
    await Z.db?.markPromptDirty?.(prompt.id, true);
    Z.uiRefs?.syncPromptsEditor?.();
    renderPromptsList();
    Z.io?.showToast?.('Unlinked local file', 2000);
    return true;
  }

  function buildPromptsTab(uiCtx) {
    const {
      makeKbBtn,
      switchTab,
      cycleTab,
      syncCliFooter,
    } = uiCtx;

    const promptsSearch = h('input', {
      className: 'zs-input',
      placeholder: 'Search prompts...',
      onInput: (e) => {
        Z.uiState.promptFilter = e.target.value;
        renderPromptsList();
      },
    });
    const promptsListBox = h('div', { className: 'zs-side-scroll' });
    promptsListBox.addEventListener('scroll', () => { closeMoveMenu(); }, { passive: true });
    bindListRootDropHandlers(promptsListBox, 'prompt');

    const prTitleIn = h('input', {
      type: 'text',
      className: 'zs-input',
      placeholder: 'Prompt title...',
      onInput: (e) => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (!activeSys) return;
        activeSys.title = e.target.value;
        activeSys.updatedAt = Date.now();
        Z.db.markPromptDirty?.(activeSys.id, false);
        syncCliFooter();
      },
      onBlur: () => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (activeSys) { Z.db.markPromptDirty?.(activeSys.id, true); renderPromptsList(); }
      },
    });
    const prBodyTa = h('textarea', {
      className: 'cli-pr-ed-ta',
      placeholder: 'Write system instructions for the model...',
      onInput: (e) => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (!activeSys) return;
        activeSys.text = e.target.value;
        activeSys.updatedAt = Date.now();
        Z.db.markPromptDirty?.(activeSys.id, false);
        updatePrFoot(activeSys.text);
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
      onBlur: () => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (activeSys) { Z.db.markPromptDirty?.(activeSys.id, true); renderPromptsList(); }
      },
    });
    const prMetaEl = h('span', { textContent: '0 chars' });
    const prDelBtn = h('button', {
      type: 'button',
      className: 'cli-btn danger',
      textContent: 'Delete',
      onClick: async () => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (!activeSys) return;
        const deleted = await C.deletePromptInteractive?.(activeSys);
        if (!deleted) return;
        renderPromptsList();
        syncPromptsEditor();
        syncCliFooter();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    });
    const prSyncBtn = h('button', {
      type: 'button',
      className: 'cli-btn cli-pr-sync-btn',
      textContent: 'Link file',
      onClick: async (e) => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (!activeSys) return;
        await syncPromptFromLocalFile(activeSys, { forcePick: Boolean(e?.shiftKey) || !activeSys.syncFileName });
      },
    });
    const prUnlinkBtn = h('button', {
      type: 'button',
      className: 'cli-btn cli-pr-unlink-btn',
      textContent: 'Unlink',
      style: 'display:none;',
      onClick: async () => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (!activeSys) return;
        await unlinkPromptLocalFile(activeSys);
      },
    });
    const prUnsetBtn = h('button', {
      type: 'button',
      className: 'cli-btn',
      textContent: 'Unset',
      onClick: () => {
        Z.db.setChatSystemPrompt?.(null);
        renderPromptsList();
        syncPromptsEditor();
        syncCliFooter();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    });
    const updatePrFoot = (txt) => {
      const len = String(txt || '').length;
      const approxTok = Math.ceil(len / 4);
      prMetaEl.textContent = `${len.toLocaleString('en-US')} chars \u00b7 ~${approxTok.toLocaleString('en-US')} tok`;
    };
    const syncPromptsEditor = () => {
      const activeSys = Z.db.getActiveSystemPrompt?.();
      const canPersist = hasFsAccessPicker();
      if (activeSys) {
        prTitleIn.disabled = false;
        prBodyTa.disabled = false;
        prDelBtn.disabled = false;
        prUnsetBtn.disabled = false;
        prSyncBtn.disabled = false;
        if (canPersist) {
          if (activeSys.syncFileName) {
            prSyncBtn.textContent = `Resync \u00b7 ${activeSys.syncFileName}`;
            const syncedAt = activeSys.syncUpdatedAt ? ` \u00b7 synced ${fmtTime(activeSys.syncUpdatedAt)}` : '';
            prSyncBtn.title = `Resync from ${activeSys.syncFileName}${syncedAt} (Shift+Click to choose another file)`;
            prUnlinkBtn.style.display = '';
          } else {
            prSyncBtn.textContent = 'Link file';
            prSyncBtn.title = 'Link a local text file for 1-click resync';
            prUnlinkBtn.style.display = 'none';
          }
        } else {
          prSyncBtn.textContent = 'Load file...';
          prSyncBtn.title = 'Load prompt text from a local file (one-shot)';
          prUnlinkBtn.style.display = 'none';
        }
        if (document.activeElement !== prTitleIn) prTitleIn.value = String(activeSys.title || '');
        if (document.activeElement !== prBodyTa) prBodyTa.value = String(activeSys.text || '');
        updatePrFoot(activeSys.text);
      } else {
        prTitleIn.disabled = true;
        prBodyTa.disabled = true;
        prDelBtn.disabled = true;
        prUnsetBtn.disabled = true;
        prSyncBtn.disabled = true;
        prSyncBtn.textContent = canPersist ? 'Link file' : 'Load file...';
        prSyncBtn.title = 'Select or create a system prompt first';
        prUnlinkBtn.style.display = 'none';
        if (document.activeElement !== prTitleIn) prTitleIn.value = '';
        if (document.activeElement !== prBodyTa) prBodyTa.value = '';
        prMetaEl.textContent = 'No system instruction bound to current session';
      }
    };

    const panelPrompts = h('section', {
      className: 'cli-tab-panel cli-view-prompts',
      'data-panel': 'prompts',
      tabindex: '-1',
    },
      h('div', { className: 'cli-prompts-split' },
        h('div', { className: 'cli-prompts-list-pane' },
          h('div', { className: 'cli-prompts-tools' },
            h('button', {
              type: 'button',
              className: 'cli-btn primary',
              textContent: '+ New',
              onClick: async () => { await createNewPromptHelper(null); syncPromptsEditor(); syncCliFooter(); },
            }),
            h('button', {
              type: 'button',
              className: 'cli-btn',
              title: 'Create prompt folder',
              textContent: 'Folder',
              onClick: async () => {
                await Z.db.initDb();
                const fld = Z.db.addFolder('prompt');
                C.state.renamingFolderKey = `prompt:${fld.id}`;
                C.state.confirmingDeleteFolderKey = null;
                renderPromptsList();
              },
            }),
            h('button', {
              type: 'button',
              className: 'cli-btn',
              title: 'Import prompts',
              textContent: 'Import',
              onClick: () => (Z.io?.openPromptImportModal ? Z.io.openPromptImportModal() : Z.io?.pickPromptImportFiles?.()),
            }),
            h('button', {
              type: 'button',
              className: 'cli-btn',
              title: 'Export prompts (.zip)',
              textContent: 'Export',
              onClick: () => Z.io?.exportAllPromptsZip?.(),
            })
          ),
          h('div', { className: 'cli-prompts-search' }, promptsSearch),
          promptsListBox
        ),
        h('div', { className: 'cli-prompts-editor-pane' },
          h('div', { className: 'cli-pr-ed-head' }, prTitleIn, prUnsetBtn, prDelBtn),
          prBodyTa,
          h('div', { className: 'cli-pr-ed-foot' },
            prMetaEl,
            h('div', { className: 'cli-pr-sync-wrap' }, prSyncBtn, prUnlinkBtn),
            h('span', { textContent: 'IDB (ais_reremake_db_v1)' })
          )
        )
      ),
      h('footer', { className: 'cli-keybar' },
        makeKbBtn('n', 'new prompt', async () => { await createNewPromptHelper(null); syncPromptsEditor(); }),
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        makeKbBtn('/', 'search', () => promptsSearch.focus?.()),
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        makeKbBtn('tab', 'next tab', () => cycleTab(1)),
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        makeKbBtn('esc', 'back', () => switchTab('current'))
      )
    );

    const handleKeydown = (e) => {
      if (e.key === '/') { e.preventDefault(); promptsSearch.focus?.(); return true; }
      if (e.key.toLowerCase() === 'n') { e.preventDefault(); createNewPromptHelper(null).then(() => syncPromptsEditor()); return true; }
      return false;
    };

    return {
      panel: panelPrompts,
      sync: syncPromptsEditor,
      onActivate: () => {
        renderPromptsList();
        syncPromptsEditor();
        requestAnimationFrame(() => panelPrompts.focus?.());
      },
      handleKeydown,
      refs: {
        promptsListBox,
        syncPromptsEditor,
        syncSystemBar: syncPromptsEditor,
        prDelBtn,
        prSyncBtn,
        prUnlinkBtn,
        prBodyTa,
      },
    };
  }

  if (!C._cliTabs) {
    Object.defineProperty(C, '_cliTabs', {
      value: Object.create(null),
      configurable: true,
      enumerable: false,
      writable: false,
    });
  }
  C._cliTabs.prompts = {
    build: buildPromptsTab,
    syncPromptFromLocalFile,
    unlinkPromptLocalFile,
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07e_cli_prompts_tab.js <<<<<<<<<<<<<<<<<<<<
