// >>>>>>>>>>>>>>>>>>>> MODULE: 07d_cli_shell_ui.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07D: OPTION 4 COPILOT CLI-STYLE 4-TAB SHELL UI === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  const C = Z?.uiCtrl;
  if (!Z || !C || !Z.registerModule('07d_cli_shell_ui', { name: 'CLI 4-Tab Shell UI & Mode Switcher' })) return;

  const { h, makeSvg, ICONS, autoResize, uid, fmtTime } = Z.dom;
  const {
    WIDTH_PRESETS,
    isPlaygroundRoute,
    hasNativeShellContainer,
    appendMarkedSnippet,
    appendMarkedRegex,
    appendMarkedInline,
    findPromptMatch,
    captureSelectionBookmarkMeta,
    jumpToBookmark,
    toggleTurnBookmark,
    reapplyActiveFindOnNode,
    clearActiveFind,
    stepToActiveFindHit,
    openSearchResult,
    renderStatus,
    updateComposerButtons,
    renderThinkingLevelSelect,
    syncToolsUi,
    renderModelSelect,
    closeMoveMenu,
    createNewChatHelper,
    createNewPromptHelper,
    deleteChatInteractive,
    bindListRootDropHandlers,
    renderChatsList,
    renderPromptsList,
    renderChatMessages,
    jumpToTurnById,
    closeSettingsModal,
    renderStudioPopover,
    openSettingsModal,
    syncBottomToggles,
    saveActiveDraft,
    flushActiveDraft,
    syncComposerDraftForActiveChat,
    syncJumpBottomBtn,
    stopJumpBottomAnim,
    jumpToBottom,
    stepTurnNavigation,
    renderAll,
  } = C;

  const CLI_TABS = ['current', 'sessions', 'prompts', 'settings'];
  const CLI_TAB_LABELS = {
    current: 'Current',
    sessions: 'Sessions',
    prompts: 'Prompts',
    settings: 'Settings',
  };
  const CLI_SOURCES = ['all', 'local', 'linked', 'drive', 'pinned'];
  const CLI_SOURCE_LABELS = {
    all: 'All',
    local: 'Local',
    linked: 'Linked',
    drive: 'Drive',
    pinned: 'Pinned',
  };

  const SLASH_COMMANDS = [
    { cmd: '/new', arg: '', desc: 'Start a new local session' },
    { cmd: '/rename', arg: '<title>', desc: 'Rename active session' },
    { cmd: '/sessions', arg: '[all|local|linked|drive|pinned]', desc: 'Open Sessions tab with optional source filter' },
    { cmd: '/model', arg: '[query]', desc: 'Open model picker or switch by name/ID substring' },
    { cmd: '/think', arg: '[off|min|low|med|high|xhigh]', desc: 'Set thinking level for the active model' },
    { cmd: '/temp', arg: '<0..2|auto>', desc: 'Set temperature (e.g. 0.4) or reset to model default' },
    { cmd: '/sys', arg: '[name|none]', desc: 'Open Prompts tab, select prompt by title, or clear' },
    { cmd: '/drive', arg: '[push|pull|open|browse]', desc: 'Sync active session with AI Studio Drive' },
    { cmd: '/export', arg: '[md|md-backup|txt|html|zip|all-zip|pdf]', desc: 'Export session (opens format picker when empty)' },
    { cmd: '/tools', arg: '[search|url|code|drive]', desc: 'Jump to Tools or toggle a specific tool' },
    { cmd: '/settings', arg: '', desc: 'Open Settings tab' },
    { cmd: '/ready', arg: '', desc: 'Verify AI Studio session & refresh models', aliases: ['/status'] },
    { cmd: '/exit', arg: '', desc: 'Return to native Google AI Studio', aliases: ['/ais'] },
    { cmd: '/help', arg: '[command]', desc: 'Show commands & shortcuts (filter optional)', aliases: ['/?'] },
  ];

  const NEEDS_ARG_PREFILL_CMDS = new Set(['/temp', '/think', '/rename']);

  function getAllSlashCommands() {
    const ext = Z.getSlashCommands?.() || [];
    return [...SLASH_COMMANDS, ...ext];
  }

  let uiRefs = null;
  let navKeyBound = false;
  let uiBuilt = false;
  let uiMountedEmitted = false;
  let cachedRootEl = null;
  let cachedPortalEl = null;
  let cachedLauncherEl = null;
  let launcherSyncScheduled = false;
  let userToggledWorkspace = false;
  let launcherObserverInstalled = false;
  let freshSessionBootChecked = false;
  let activePickerBackdrop = null;

  function formatRelativeTime(ts) {
    const t = Number(ts) || 0;
    if (!t) return '-';
    const diff = Math.max(0, Date.now() - t);
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return 'just now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    if (day === 1) return 'yesterday';
    if (day < 7) return `${day}d ago`;
    const wk = Math.floor(day / 7);
    if (wk < 5) return `${wk}w ago`;
    const mo = Math.floor(day / 30);
    return `${mo}mo ago`;
  }

  function isFeatEnabled(key) {
    const prefs = Z.db?.store?.prefs || {};
    if (typeof Z.isFeatureEnabled === 'function') return Z.isFeatureEnabled(key);
    if (key === 'enableBookmarkSelectionPopup') {
      return Boolean(prefs.enableBookmarks && prefs.enableBookmarkSelectionPopup);
    }
    return Boolean(prefs[key]);
  }

  function closeActivePicker() {
    if (!activePickerBackdrop) return false;
    const el = activePickerBackdrop;
    activePickerBackdrop = null;
    el._cleanup?.();
    el.remove();
    return true;
  }

  function openCliPicker({ title, placeholder = 'Filter...', note = '', items = [], initialFilter = '', onSelect }) {
    closeActivePicker();
    Z.turns?.closeActiveTurnMoreMenu?.();
    const host = cachedPortalEl || document.getElementById('__zero_portal') || document.getElementById('__zero_root') || document.body;
    if (!host) return null;

    let selectedIdx = 0;
    let filtered = [...items];

    const filterInput = placeholder !== null ? h('input', {
      type: 'text',
      className: 'cli-picker-input',
      placeholder,
      value: initialFilter,
    }) : null;
    const listEl = h('div', { className: 'cli-picker-list' });

    const renderList = () => {
      const q = (filterInput?.value || '').trim().toLowerCase();
      filtered = q
        ? items.filter((it) => `${it.label} ${it.sub || ''} ${it.search || ''}`.toLowerCase().includes(q))
        : [...items];
      if (!filtered.length) {
        listEl.replaceChildren(h('div', { className: 'cli-s-empty', style: 'margin:6px;', textContent: 'No matching items.' }));
        return;
      }
      if (selectedIdx >= filtered.length) selectedIdx = 0;
      if (selectedIdx < 0) selectedIdx = filtered.length - 1;
      const rows = filtered.map((it, idx) => h('button', {
        type: 'button',
        className: 'cli-picker-item' + (idx === selectedIdx ? ' is-active' : ''),
        onMouseenter: () => {
          selectedIdx = idx;
          Array.from(listEl.children).forEach((ch, ci) => ch.classList.toggle('is-active', ci === idx));
        },
        onClick: async () => {
          closeActivePicker();
          await (it.run ? it.run() : onSelect?.(it));
        },
      },
        h('span', { textContent: it.label }),
        it.sub ? h('span', { className: 'cli-picker-item-sub', textContent: it.sub }) : null
      ));
      listEl.replaceChildren(...rows);
      try { listEl.children[selectedIdx]?.scrollIntoView?.({ block: 'nearest' }); } catch (_) {}
    };

    const onKey = async (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeActivePicker();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        if (filtered.length) {
          selectedIdx = (selectedIdx + 1) % filtered.length;
          renderList();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (filtered.length) {
          selectedIdx = (selectedIdx - 1 + filtered.length) % filtered.length;
          renderList();
        }
      } else if (e.key === 'Enter' && filtered[selectedIdx]) {
        e.preventDefault();
        e.stopPropagation();
        const chosen = filtered[selectedIdx];
        closeActivePicker();
        await (chosen.run ? chosen.run() : onSelect?.(chosen));
      }
    };

    if (filterInput) {
      filterInput.addEventListener('input', () => {
        selectedIdx = 0;
        renderList();
      });
    }

    const box = h('div', { className: 'cli-picker-box', onClick: (e) => e.stopPropagation() },
      h('div', { className: 'cli-picker-head' },
        h('span', { textContent: title }),
        h('button', {
          type: 'button',
          className: 'cli-btn',
          textContent: 'Esc',
          onClick: () => closeActivePicker(),
        })
      ),
      note ? h('div', { className: 'cli-picker-note', textContent: note }) : null,
      filterInput,
      listEl
    );

    const backdrop = h('div', {
      className: 'cli-picker-backdrop',
      onClick: () => closeActivePicker(),
    }, box);
    backdrop._cleanup = () => {
      document.removeEventListener('keydown', onKey, true);
    };
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
    activePickerBackdrop = backdrop;
    renderList();
    requestAnimationFrame(() => {
      if (filterInput) filterInput.focus?.();
    });
    return backdrop;
  }

  function openExportPicker(chat) {
    if (!chat) {
      Z.io?.showToast?.('No active session to export');
      return null;
    }
    const label = String(chat.title || '').trim() || 'Untitled';
    return openCliPicker({
      title: `Export "${label}"`,
      placeholder: null,
      items: [
        { label: 'Markdown (.md)', sub: 'Readable Markdown, hidden turns skipped', run: () => Z.io?.exportChatMarkdown?.(chat.id) },
        { label: 'Plain Text (.txt)', sub: 'Readable text, hidden turns skipped', run: () => Z.io?.exportChatText?.(chat.id) },
        { label: 'Printable HTML (.html)', sub: 'Light theme with @media print CSS', run: () => Z.io?.exportChatHtml?.(chat.id) },
        { label: 'Single Chat Backup (.zip)', sub: 'Lossless backup (.md + media, keeps hidden turns)', run: () => Z.io?.exportSingleChat?.(chat.id) },
        { label: 'All Chats Backup (.zip)', sub: 'Full local workspace backup (lossless)', run: () => Z.io?.exportAllChatsZip?.() },
        { label: 'Optical Chat-to-PDF', sub: 'High-density grayscale PDF', run: () => C.openOpticalPdfModal?.(chat.id) },
      ],
    });
  }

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
      if (changed && uiRefs?.prBodyTa && Z.db?.getActiveSystemPrompt?.()?.id === livePrompt.id) {
        uiRefs.prBodyTa.value = livePrompt.text;
      }
      if (uiRefs?.syncPromptsEditor) uiRefs.syncPromptsEditor();
      renderPromptsList();
      uiRefs?.syncCliFooter?.();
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
    uiRefs?.syncPromptsEditor?.();
    renderPromptsList();
    Z.io?.showToast?.('Unlinked local file', 2000);
    return true;
  }

  function ensureUiBuilt() {
    if (uiBuilt && cachedRootEl) return cachedRootEl;
    if (!document.body) return null;
    Z.themes?.injectBaseStyles?.();

    const store = Z.db.store;

    // ── Shared Top-level Elements ──
    let cancelTopEsc = false;
    let titleWrap = null;
    let pmPathEl = null;
    const syncTopTitleUi = () => {
      const c = Z.db.getActiveChat();
      const titleText = c?.title || 'Untitled';
      if (titleWrap) {
        const dirty = Boolean(c && titleInput.value.trim() !== (c.title || ''));
        titleWrap.classList.toggle('is-dirty', dirty);
        titleInput.title = titleText;
      }
      if (pmPathEl) {
        pmPathEl.textContent = `~/${titleText}`;
        pmPathEl.title = titleText;
      }
    };
    const commitTopTitle = async (silent = false) => {
      const c = Z.db.getActiveChat();
      if (!c) return;
      const next = titleInput.value.trim() || c.title || 'Untitled';
      const changed = next !== c.title;
      titleInput.value = next;
      if (changed) {
        c.title = next;
        c.updatedAt = Date.now();
        await Z.db.markChatDirty(c.id, true);
        renderChatsList();
      }
      syncTopTitleUi();
      if (!silent) {
        titleInput.blur();
        Z.io?.showToast?.('Chat title saved');
      }
    };
    const titleInput = h('input', {
      className: 'zs-title-input',
      placeholder: 'Session title...',
      onFocus: () => { cancelTopEsc = false; syncTopTitleUi(); },
      onInput: () => syncTopTitleUi(),
      onKeydown: async (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          await commitTopTitle(false);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancelTopEsc = true;
          const c = Z.db.getActiveChat();
          titleInput.value = c?.title || '';
          syncTopTitleUi();
          titleInput.blur();
        }
      },
      onBlur: async () => {
        if (cancelTopEsc) { cancelTopEsc = false; syncTopTitleUi(); return; }
        await commitTopTitle(true);
      },
    });
    const titleSaveBtn = h('button', {
      type: 'button',
      className: 'zs-title-save',
      title: 'Save session name',
      onMousedown: (e) => { e.preventDefault(); e.stopPropagation(); },
      onClick: async (e) => {
        e.stopPropagation();
        await commitTopTitle(false);
      },
    }, makeSvg(ICONS.check, 14));
    titleWrap = h('div', { className: 'zs-title-wrap' }, titleInput, titleSaveBtn);

    const hdrTokBtn = h('button', {
      type: 'button',
      className: 'zs-hdr-tok-pill',
      title: 'Exact context token count — click to open Context Manager',
      textContent: '... tok',
      onClick: () => C.openContextManagerModal?.(false),
    });

    // ── Bookmarks Popover (opt-in) ──
    let bmScope = 'all';
    let bmFilterQuery = '';
    const bmBadgeEl = h('span', { className: 'zs-bm-badge' });
    const bmIconEl = makeSvg(ICONS.bookmarkOutline, 16);
    let bookmarksPop = null;
    let bmSearchInput = null;
    let bmListBox = null;
    let bmScopeAllBtn = null;
    let bmScopeChatBtn = null;
    let bmHeadTitleEl = null;

    const syncBookmarkBadgeUi = () => {
      const cnt = (Z.db?.getBookmarks?.() || []).length;
      bmBadgeEl.textContent = cnt > 99 ? '99+' : String(cnt);
      bmBadgeEl.classList.toggle('visible', cnt > 0);
      const p = bmIconEl.querySelector('path');
      if (p) p.setAttribute('d', cnt > 0 ? ICONS.bookmark : ICONS.bookmarkOutline);
    };

    const closeBookmarksPop = () => {
      if (!Z.uiState.bookmarksOpen && !bookmarksPop?.classList?.contains('open')) return;
      Z.uiState.bookmarksOpen = false;
      bookmarksBtn.classList.remove('is-active');
      bookmarksPop?.classList?.remove('open');
    };

    const renderBookmarksPopover = () => {
      if (!bookmarksPop || !bmListBox) return;
      const all = Z.db?.getBookmarks?.() || [];
      const activeChatId = Z.db?.getActiveChat?.()?.id || '';
      const qRaw = bmFilterQuery.trim();
      const qLow = qRaw.toLowerCase();
      if (bmHeadTitleEl) bmHeadTitleEl.textContent = `Bookmarks (${all.length})`;
      if (bmScopeAllBtn) bmScopeAllBtn.classList.toggle('active', bmScope === 'all');
      if (bmScopeChatBtn) bmScopeChatBtn.classList.toggle('active', bmScope === 'chat');
      const filtered = all.filter((bm) => {
        if (bmScope === 'chat' && bm.chatId !== activeChatId) return false;
        if (!qLow) return true;
        const cTitle = store.chats.find((c) => c.id === bm.chatId)?.title || bm.chatTitle || '';
        return cTitle.toLowerCase().includes(qLow)
          || String(bm.quote || '').toLowerCase().includes(qLow)
          || String(bm.snippet || '').toLowerCase().includes(qLow);
      });
      if (!filtered.length) {
        bmListBox.replaceChildren(h('div', {
          className: 'zs-bm-empty',
          textContent: all.length
            ? 'No bookmarks match the current filter.'
            : 'No bookmarks yet.\nSelect any text inside a message and click Bookmark, or click the bookmark icon on a message card.',
        }));
        return;
      }
      const cards = filtered.map((bm) => {
        const liveChat = store.chats.find((c) => c.id === bm.chatId);
        const liveTitle = liveChat?.title || bm.chatTitle || 'Deleted chat';
        const roleLabel = bm.turnRole === 'user' ? 'User' : `Model${bm.abSide ? ' ' + bm.abSide : ''}`;
        const sideMeta = bm.inThought ? `${roleLabel} · Thoughts` : roleLabel;
        const quoteEl = h('div', { className: 'zs-bm-quote' });
        const displayTxt = bm.quote || bm.snippet || '(empty)';
        if (qRaw) appendMarkedRegex(quoteEl, displayTxt, qRaw, false, false);
        else quoteEl.textContent = displayTxt;
        return h('div', {
          className: 'zs-bm-card',
          title: 'Open chat & jump to bookmark',
          onClick: async () => {
            closeBookmarksPop();
            switchTab('current');
            await jumpToBookmark(bm);
          },
        },
          h('div', { className: 'zs-bm-card-top' },
            h('span', { className: 'zs-bm-chat-tag', textContent: liveTitle, title: liveTitle }),
            h('span', { className: 'zs-bm-role', textContent: sideMeta }),
            bm.createdAt ? h('span', { className: 'zs-bm-time', textContent: fmtTime(bm.createdAt) }) : null,
            h('button', {
              type: 'button',
              className: 'zs-bm-del',
              title: 'Remove bookmark',
              textContent: '×',
              onClick: (e) => {
                e.stopPropagation();
                Z.db.removeBookmark(bm.id);
              },
            })
          ),
          quoteEl
        );
      });
      bmListBox.replaceChildren(...cards);
    };

    const bookmarksBtn = h('button', {
      type: 'button',
      className: 'cli-btn zs-bm-btn',
      title: 'Bookmarks — saved quotes & messages',
      'aria-label': 'Bookmarks',
      onClick: (e) => {
        e.stopPropagation();
        document.querySelector('.zs-mm-tip')?.classList.remove('visible');
        const nextOpen = !Z.uiState.bookmarksOpen;
        if (nextOpen) {
          Z.emit('popovers:closeOthers', 'bookmarks');
          Z.uiState.bookmarksOpen = true;
          bookmarksBtn.classList.add('is-active');
          renderBookmarksPopover();
          if (bookmarksPop) {
            const rect = bookmarksBtn.getBoundingClientRect();
            const rightPx = Math.max(12, Math.round(window.innerWidth - rect.right));
            bookmarksPop.style.right = `${rightPx}px`;
            bookmarksPop.classList.add('open');
            requestAnimationFrame(() => bmSearchInput?.focus?.());
          }
        } else {
          closeBookmarksPop();
        }
      },
    }, bmIconEl, bmBadgeEl);

    bmHeadTitleEl = h('span', { className: 'zs-bm-head-title' }, makeSvg(ICONS.bookmark, 15), 'Bookmarks (0)');
    bmScopeAllBtn = h('button', { type: 'button', className: 'zs-bm-scope-btn active', textContent: 'All chats', onClick: () => { bmScope = 'all'; renderBookmarksPopover(); } });
    bmScopeChatBtn = h('button', { type: 'button', className: 'zs-bm-scope-btn', textContent: 'This chat', onClick: () => { bmScope = 'chat'; renderBookmarksPopover(); } });
    bmSearchInput = h('input', {
      className: 'zs-input',
      placeholder: 'Search bookmarks...',
      onInput: (e) => { bmFilterQuery = e.target.value || ''; renderBookmarksPopover(); },
      onKeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeBookmarksPop(); } },
    });
    bmListBox = h('div', { className: 'zs-bm-list' });
    bookmarksPop = h('div', { className: 'zs-bm-pop', onClick: (e) => e.stopPropagation() },
      h('div', { className: 'zs-bm-head' }, bmHeadTitleEl, h('div', { className: 'zs-bm-scope-tabs' }, bmScopeAllBtn, bmScopeChatBtn)),
      bmSearchInput,
      bmListBox
    );
    syncBookmarkBadgeUi();

    // ── Exit Button ──
    const exitBtn = h('button', {
      type: 'button',
      className: 'ais-re-exit-btn',
      title: 'Return to Google AI Studio (Alt+Shift+R)',
      'aria-label': 'Back to AI Studio',
      textContent: '\u2190 AI Studio',
      onClick: (e) => {
        e.stopPropagation();
        closeWorkspace();
      },
    });

    // ── Top 4-Tab Bar ──
    const tabBtns = {};
    const tabsLeftEl = h('nav', { className: 'cli-tabs-left', role: 'tablist', 'aria-label': 'Workspace views' },
      ...CLI_TABS.map((id) => {
        const btn = h('button', {
          type: 'button',
          role: 'tab',
          className: 'cli-tab' + (id === 'current' ? ' is-active' : ''),
          'data-tab': id,
          'aria-selected': id === 'current' ? 'true' : 'false',
          textContent: CLI_TAB_LABELS[id],
          onClick: () => switchTab(id),
        });
        tabBtns[id] = btn;
        return btn;
      })
    );
    const tabsRightEl = h('div', { className: 'cli-tabs-right' }, exitBtn);
    const tabsBarEl = h('header', { className: 'cli-tabs-bar ais-re-header' }, tabsLeftEl, tabsRightEl);

    // ── Drive Sync Popover (shared across Session Box, Bottom Meta, and Sessions tab) ──
    let driveSyncMenuEl = null;
    const closeDriveSyncMenu = () => {
      if (driveSyncMenuEl) {
        driveSyncMenuEl.remove();
        driveSyncMenuEl = null;
      }
    };
    const openDriveSyncMenuFrom = (anchorEl) => {
      if (driveSyncMenuEl) {
        closeDriveSyncMenu();
        return;
      }
      Z.emit('popovers:closeOthers', 'driveSync');
      const activeChat = Z.db.getActiveChat();
      const linkedId = activeChat?.linkedDriveId || '';
      const nativeDriveId = Z.io?.getCurrentNativeDrivePromptId?.() || null;
      const makeItem = (icon, label, fn, extraStyle = '') => h('button', {
        type: 'button',
        className: 'zs-move-item',
        style: extraStyle,
        onClick: async (ev) => {
          ev.stopPropagation();
          closeDriveSyncMenu();
          await fn();
        },
      }, makeSvg(icon, 14), h('span', { className: 'zs-move-item-txt', textContent: label }));

      const menu = h('div', { className: 'zs-move-menu', onClick: (ev) => ev.stopPropagation() },
        h('div', { className: 'zs-move-lbl', textContent: linkedId ? 'Linked to AI Studio Drive' : 'Local-only session' })
      );
      if (activeChat) {
        if (linkedId) {
          menu.append(
            makeItem(ICONS.upload, 'Update on AI Studio Drive', () => Z.io?.pushChatToDrive?.(activeChat.id)),
            makeItem(ICONS.download, 'Pull Latest from Drive', () => Z.io?.pullDrivePromptById?.(linkedId, { targetChatId: activeChat.id })),
            makeItem(ICONS.copy, 'Save as New Drive Copy', () => Z.io?.pushChatToDrive?.(activeChat.id, { forceNew: true })),
            makeItem(ICONS.openExt, 'Open in AI Studio', () => Z.io?.openLinkedInNativeAiStudio?.(linkedId)),
            makeItem(ICONS.close, 'Unlink Drive ID', () => Z.io?.unlinkChatDrive?.(activeChat.id), 'color:var(--ais-muted,#68729c);')
          );
        } else {
          menu.append(makeItem(ICONS.drive, 'Save to AI Studio Drive', () => Z.io?.pushChatToDrive?.(activeChat.id)));
        }
        menu.append(h('div', { className: 'zs-move-sep' }));
      }
      if (nativeDriveId) {
        menu.append(makeItem(ICONS.download, 'Pull Current AI Studio Chat', () => Z.io?.pullDrivePromptById?.(nativeDriveId)));
      }
      menu.append(makeItem(ICONS.folderOpen, 'Browse Drive in Sessions...', () => {
        setSessionsSource('drive');
        switchTab('sessions');
      }));

      const rect = anchorEl.getBoundingClientRect();
      const mw = 236;
      menu.style.left = `${Math.max(8, Math.min(window.innerWidth - mw - 8, Math.round(rect.left)))}px`;
      if (rect.top > window.innerHeight * 0.6) {
        menu.style.bottom = `${Math.round(window.innerHeight - rect.top + 6)}px`;
      } else {
        menu.style.top = `${Math.round(rect.bottom + 6)}px`;
      }
      (cachedPortalEl || document.getElementById('__zero_root') || document.body).appendChild(menu);
      driveSyncMenuEl = menu;
    };

    const sbSyncDotEl = h('span', { className: 'cli-dot-l' });
    const sbSyncLblEl = h('span', { textContent: 'local' });
    const sbSyncBtn = h('button', {
      type: 'button',
      className: 'cli-sync-chip',
      title: 'Session Drive sync status',
      onClick: (e) => {
        e.stopPropagation();
        openDriveSyncMenuFrom(sbSyncBtn);
      },
    }, sbSyncDotEl, sbSyncLblEl);

    const metaSyncDotEl = h('span', { className: 'cli-dot-l' });
    const metaSyncLblEl = h('span', { textContent: 'local' });
    const driveSyncBtn = h('button', {
      type: 'button',
      className: 'cli-sync-chip',
      title: 'Sync session with Google AI Studio Drive',
      'aria-label': 'AI Studio Drive sync',
      onClick: (e) => {
        e.stopPropagation();
        openDriveSyncMenuFrom(driveSyncBtn);
      },
    }, metaSyncDotEl, metaSyncLblEl);

    const syncDriveSyncBtn = () => {
      const linked = Boolean(Z.db.getActiveChat()?.linkedDriveId);
      for (const [btn, dot, lbl, linkedText] of [
        [sbSyncBtn, sbSyncDotEl, sbSyncLblEl, 'synced'],
        [driveSyncBtn, metaSyncDotEl, metaSyncLblEl, 'Drive synced'],
      ]) {
        btn.classList.toggle('is-linked', linked);
        dot.className = linked ? 'cli-dot-g' : 'cli-dot-l';
        lbl.textContent = linked ? linkedText : 'local';
      }
      driveSyncBtn.title = linked
        ? 'Linked to Google AI Studio Drive (click to sync)'
        : 'Sync session with Google AI Studio Drive';
    };

    // ── Fixed Slim Session Sub-bar (outside scroller so it stays pinned) ──
    const sessionSubbarEl = h('div', { className: 'cli-session-subbar' },
      h('div', { className: 'cli-ssb-left' }, titleWrap, sbSyncBtn),
      h('div', { className: 'cli-ssb-right' },
        ...[['/new', '/new'], ['/model', '/model'], ['/think', '/think'], ['/drive', '/drive'], ['/exit', '/exit'], ['/help', '/help']].flatMap(([label, cmd], idx) => [
          idx > 0 ? h('span', { textContent: '\u00b7' }) : null,
          h('button', {
            type: 'button',
            className: 'cli-cmd-link',
            textContent: label,
            onClick: () => runSlashCommand(cmd),
          }),
        ])
      )
    );

    // ── Stream Scroller & Minimap (scroller holds ONLY chatCol) ──
    const chatCol = h('div', { className: 'zs-chat-column' });
    const scroller = h('div', { className: 'zs-scroller' }, chatCol);
    const mmCanvas = h('canvas');
    const mmVisor = h('div', { className: 'zs-mm-visor' });
    const mmRoot = h('div', { className: 'zs-minimap' }, mmCanvas, mmVisor);
    const mmTip = h('div', { className: 'zs-mm-tip' });

    scroller.addEventListener('scroll', () => {
      Z.turns?.schedulePinnedSubheads?.();
      syncJumpBottomBtn();
    }, { passive: true });
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        Z.turns?.schedulePinnedSubheads?.();
        syncJumpBottomBtn();
        Z.dom?.refitAllMediaFootnames?.();
      }).observe(scroller);
    }
    scroller.addEventListener('wheel', stopJumpBottomAnim, { passive: true });
    scroller.addEventListener('touchstart', stopJumpBottomAnim, { passive: true });
    scroller.addEventListener('mousedown', stopJumpBottomAnim, { passive: true });

    // ── Find Bar & Jump-to-bottom ──
    const findBarQueryEl = h('span', { className: 'zs-chat-find-q' });
    const findBarCntEl = h('span', { className: 'zs-chat-find-cnt' });
    const findBarPrevBtn = h('button', { type: 'button', className: 'zs-chat-find-btn', title: 'Previous match', textContent: '▲', onClick: () => { if (Z.uiState.activeFind) stepToActiveFindHit(Z.uiState.activeFind.currentIdx - 1); } });
    const findBarNextBtn = h('button', { type: 'button', className: 'zs-chat-find-btn', title: 'Next match', textContent: '▼', onClick: () => { if (Z.uiState.activeFind) stepToActiveFindHit(Z.uiState.activeFind.currentIdx + 1); } });
    const findBarCloseBtn = h('button', { type: 'button', className: 'zs-chat-find-btn', title: 'Close highlight bar', textContent: '×', onClick: () => clearActiveFind(true) });
    const findBarEl = h('div', { className: 'zs-chat-find-bar' }, makeSvg(ICONS.search, 13), findBarQueryEl, findBarCntEl, findBarPrevBtn, findBarNextBtn, findBarCloseBtn);

    const jumpBottomBtn = h('button', {
      type: 'button',
      className: 'zs-jump-bottom-btn',
      title: 'Jump to bottom (Ctrl+Down / Up between turns)',
      'aria-label': 'Jump to bottom',
      onMousedown: (e) => e.preventDefault(),
      onClick: (e) => { e.preventDefault(); e.stopPropagation(); jumpToBottom(); },
    }, makeSvg(ICONS.arrowDown, 16));

    // ── Slash Command Autocomplete & Executor ──
    const cliSlashPop = h('div', { className: 'cli-slash-pop', role: 'listbox', 'aria-label': 'Slash commands' });
    let slashMatches = [];
    let slashIdx = 0;
    let preCommandsDraft = null;

    const closeSlashPop = () => {
      cliSlashPop.classList.remove('open');
      slashMatches = [];
      slashIdx = 0;
    };

    const renderSlashPop = () => {
      const val = String(composerTa.value || '');
      if (!val.startsWith('/') || val.startsWith('//') || val.includes('\n')) {
        closeSlashPop();
        return;
      }
      const token = val.split(/\s+/)[0].toLowerCase();
      if (val.includes(' ')) {
        closeSlashPop();
        return;
      }
      slashMatches = getAllSlashCommands().filter((c) => (
        c.cmd.startsWith(token)
        || (Array.isArray(c.aliases) && c.aliases.some((a) => a.startsWith(token)))
      ));
      if (!slashMatches.length) {
        closeSlashPop();
        return;
      }
      if (slashIdx >= slashMatches.length) slashIdx = 0;
      cliSlashPop.replaceChildren(...slashMatches.map((it, idx) => h('button', {
        type: 'button',
        className: 'cli-slash-item' + (idx === slashIdx ? ' is-active' : ''),
        onMousedown: (e) => e.preventDefault(),
        onClick: () => {
          composerTa.value = '';
          saveActiveDraft('', true);
          closeSlashPop();
          if (it.arg && NEEDS_ARG_PREFILL_CMDS.has(it.cmd)) {
            composerTa.value = `${it.cmd} `;
            composerTa.focus?.();
            return;
          }
          runSlashCommand(it.cmd);
        },
      },
        h('span', { className: 'cli-slash-cmd', textContent: it.cmd }),
        h('span', { className: 'cli-slash-desc', textContent: it.desc }),
        h('span', { className: 'cli-slash-arg', textContent: it.arg || '' })
      )));
      cliSlashPop.classList.add('open');
    };

    const openModelPicker = (initialFilter = '') => {
      const models = Z.rpc?.state?.models?.length
        ? Z.rpc.state.models
        : [{ id: store.prefs.modelId, name: String(store.prefs.modelId || '').replace(/^models\//, '') }];
      const items = models.map((m) => ({
        label: m.name || m.id.replace(/^models\//, ''),
        sub: m.id === store.prefs.modelId ? `${m.id} (active)` : m.id,
        search: m.id,
        run: () => {
          store.prefs.modelId = m.id;
          Z.db.markPrefsDirty(true);
          renderModelSelect();
          Z.tokens?.scheduleTokenRefresh?.(true);
          Z.io?.showToast?.(`Model: ${m.name || m.id}`);
        },
      }));
      openCliPicker({
        title: 'Select Model (Ctrl+M)',
        placeholder: 'Filter models...',
        initialFilter,
        items,
      });
    };

    const openHelpModal = (filterQuery = '') => {
      const cleanFilter = String(filterQuery || '').trim().replace(/^\/+/, '');
      const qLow = cleanFilter.toLowerCase();
      const allCmds = getAllSlashCommands();
      const exactMatch = qLow
        ? allCmds.find((c) => c.cmd.slice(1).toLowerCase() === qLow || (Array.isArray(c.aliases) && c.aliases.some((a) => a.slice(1).toLowerCase() === qLow)))
        : null;
      const items = [
        ...allCmds.map((c) => ({
          label: `${c.cmd}${c.arg ? ' ' + c.arg : ''}`,
          sub: c.aliases?.length ? `${c.desc} (alias: ${c.aliases.join(', ')})` : c.desc,
          run: () => {
            if (c.arg && NEEDS_ARG_PREFILL_CMDS.has(c.cmd)) {
              composerTa.value = `${c.cmd} `;
              switchTab('current');
              composerTa.focus?.();
            } else {
              runSlashCommand(c.cmd);
            }
          },
        })),
        { label: 'Alt+1..4', sub: 'Jump to Current / Sessions / Prompts / Settings', run: () => {} },
        { label: 'Tab / Shift+Tab', sub: 'Cycle tabs (outside inputs or in empty composer)', run: () => {} },
        { label: 'Ctrl+M', sub: 'Open Model Picker', run: () => openModelPicker() },
        { label: 'Alt+Shift+R', sub: 'Toggle RE-Remake / Google AI Studio', run: () => closeWorkspace() },
      ];
      const note = exactMatch
        ? `Usage: ${exactMatch.cmd}${exactMatch.arg ? ' ' + exactMatch.arg : ''} — ${exactMatch.desc}`
        : 'Tip: Use /help <cmd> or /? to filter. Examples: /think high · /temp auto · /export html · /compact 2 · See docs/COMMANDS.md';
      openCliPicker({
        title: 'Commands & Shortcuts',
        placeholder: 'Filter help...',
        initialFilter: cleanFilter,
        note,
        items,
      });
    };

    const openCommandPalette = () => {
      if (!isFeatEnabled('enableCommandPalette')) return;
      const items = [
        ...CLI_TABS.map((t) => ({ label: `Tab: ${CLI_TAB_LABELS[t]}`, sub: `Alt+${CLI_TABS.indexOf(t) + 1}`, run: () => switchTab(t) })),
        ...getAllSlashCommands().map((c) => ({
          label: c.cmd,
          sub: c.desc,
          run: () => {
            if (c.arg && NEEDS_ARG_PREFILL_CMDS.has(c.cmd)) {
              composerTa.value = `${c.cmd} `;
              switchTab('current');
              composerTa.focus?.();
            } else {
              runSlashCommand(c.cmd);
            }
          },
        })),
        ...(store.chats || []).slice(0, 12).map((c) => ({
          label: `Session: ${c.title || 'Untitled'}`,
          sub: formatRelativeTime(c.updatedAt),
          run: async () => {
            await Z.db.selectChat(c.id, null);
            switchTab('current');
          },
        })),
      ];
      openCliPicker({
        title: 'Command Palette (Ctrl+K)',
        placeholder: 'Type a command or session...',
        items,
      });
    };

    const runSlashCommand = async (rawLine) => {
      preCommandsDraft = null;
      const line = String(rawLine || '').trim();
      if (!line.startsWith('/')) return false;
      const firstWs = line.search(/\s/);
      const cmd = (firstWs >= 0 ? line.slice(0, firstWs) : line).toLowerCase();
      const rawArg = firstWs >= 0 ? line.slice(firstWs + 1) : '';
      const arg = rawArg.replace(/[\r\n\t]+/g, ' ').trim();
      const argLow = arg.toLowerCase();

      if (cmd === '/new') {
        const res = await startFreshSession();
        switchTab('current');
        Z.io?.showToast?.(res?.reused === 'active' ? 'Already in a fresh empty session' : 'Started new session');
        return true;
      }
      if (cmd === '/rename') {
        const c = Z.db.getActiveChat?.();
        if (!c) return true;
        const nextTitle = Array.from(arg).slice(0, 120).join('').trim();
        if (!nextTitle) {
          switchTab('current');
          titleInput.focus?.();
          titleInput.select?.();
          Z.io?.showToast?.('Usage: /rename <new title>');
          return true;
        }
        if (nextTitle !== c.title) {
          c.title = nextTitle;
          c.updatedAt = Date.now();
          await Z.db.markChatDirty(c.id, true);
          renderChatsList();
        }
        titleInput.value = nextTitle;
        syncTopTitleUi();
        Z.io?.showToast?.(`Renamed to "${nextTitle}"`);
        return true;
      }
      if (cmd === '/sessions') {
        if (CLI_SOURCES.includes(argLow)) setSessionsSource(argLow);
        switchTab('sessions');
        return true;
      }
      if (cmd === '/model') {
        if (arg) {
          const models = Z.rpc?.state?.models || [];
          const hit = models.find((m) => m.id.toLowerCase() === argLow || m.id.toLowerCase().includes(argLow) || String(m.name || '').toLowerCase().includes(argLow));
          if (hit) {
            store.prefs.modelId = hit.id;
            Z.db.markPrefsDirty(true);
            renderModelSelect();
            Z.tokens?.scheduleTokenRefresh?.(true);
            Z.io?.showToast?.(`Model: ${hit.name || hit.id}`);
            return true;
          }
        }
        openModelPicker(arg);
        return true;
      }
      if (cmd === '/think') {
        const meta = Z.rpc?.getModelMeta?.(store.prefs.modelId);
        const levels = Array.isArray(meta?.thinkingLevels) ? meta.thinkingLevels : [];
        const labels = Z.rpc?.THINKING_LEVEL_LABELS || { 6: 'None', 4: 'Minimal', 1: 'Low', 2: 'Medium', 3: 'High', 5: 'Extra High', 7: 'Extra High (XHIGH)' };
        const map = { off: 6, none: 6, '6': 6, min: 4, minimal: 4, '4': 4, low: 1, '1': 1, med: 2, medium: 2, '2': 2, high: 3, '3': 3, xhigh: 5, 'extra': 5, '5': 5, '7': 7 };
        if (argLow && map[argLow] !== undefined) {
          const target = map[argLow];
          Z.rpc?.setThinkingLevelForModel?.(store.prefs.modelId, target);
          renderThinkingLevelSelect();
          syncCliFooter();
          const eff = Z.rpc?.getEffectiveThinkingLevel?.(store.prefs.modelId) ?? target;
          Z.io?.showToast?.(`Thinking: ${labels[eff] || eff}`);
          return true;
        }
        const items = levels.length
          ? levels.map((lvl) => ({
              label: labels[lvl] || `Level ${lvl}`,
              sub: String(lvl),
              run: () => {
                Z.rpc?.setThinkingLevelForModel?.(store.prefs.modelId, lvl);
                renderThinkingLevelSelect();
                syncCliFooter();
                Z.io?.showToast?.(`Thinking: ${labels[lvl] || lvl}`);
              },
            }))
          : [{ label: 'Default (fixed)', sub: 'This model does not expose thinking levels', run: () => {} }];
        openCliPicker({ title: 'Thinking Level', placeholder: null, items });
        return true;
      }
      if (cmd === '/temp') {
        if (!argLow) {
          Z.io?.showToast?.(`Temperature: ${store.prefs.temperature ?? 'Auto'}`);
          return true;
        }
        if (argLow === 'auto' || argLow === 'default' || argLow === 'reset') {
          store.prefs.temperature = null;
          Z.db.markPrefsDirty(true);
          syncRunSettingsParams();
          syncCliFooter();
          Z.io?.showToast?.('Temperature reset to model default');
          return true;
        }
        const n = Number(arg);
        if (!Number.isFinite(n) || n < 0 || n > 2) {
          Z.io?.showToast?.('Usage: /temp <0..2|auto>');
          return true;
        }
        store.prefs.temperature = Math.round(n * 1000) / 1000;
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
        syncCliFooter();
        Z.io?.showToast?.(`Temperature: ${store.prefs.temperature}`);
        return true;
      }
      if (cmd === '/sys') {
        if (!arg) {
          switchTab('prompts');
          return true;
        }
        if (argLow === 'none' || argLow === 'off' || argLow === 'clear') {
          Z.db.setChatSystemPrompt?.(null);
          renderPromptsList();
          syncCliFooter();
          Z.io?.showToast?.('System instruction cleared');
          return true;
        }
        const pHit = (store.prompts || []).find((p) => String(p.title || '').toLowerCase().includes(argLow));
        if (pHit) {
          Z.db.setChatSystemPrompt?.(pHit.id);
          renderPromptsList();
          syncCliFooter();
          Z.io?.showToast?.(`System: ${pHit.title}`);
          return true;
        }
        switchTab('prompts');
        return true;
      }
      if (cmd === '/drive') {
        const activeChat = Z.db.getActiveChat();
        if (argLow === 'pull' && activeChat?.linkedDriveId) {
          await Z.io?.pullDrivePromptById?.(activeChat.linkedDriveId, { targetChatId: activeChat.id });
          return true;
        }
        if (argLow === 'open' && activeChat?.linkedDriveId) {
          Z.io?.openLinkedInNativeAiStudio?.(activeChat.linkedDriveId);
          return true;
        }
        if (argLow === 'push' && activeChat) {
          await Z.io?.pushChatToDrive?.(activeChat.id);
          return true;
        }
        setSessionsSource('drive');
        switchTab('sessions');
        return true;
      }
      if (cmd === '/export') {
        const activeChat = Z.db.getActiveChat();
        if (argLow === 'all-zip' || argLow === 'all') { await Z.io?.exportAllChatsZip?.(); return true; }
        if (argLow === 'pdf') { C.openOpticalPdfModal?.(activeChat?.id || null); return true; }
        if (!activeChat) {
          Z.io?.showToast?.('No active session to export');
          return true;
        }
        if (argLow === 'md' || argLow === 'markdown') { await Z.io?.exportChatMarkdown?.(activeChat.id); return true; }
        if (argLow === 'md-backup' || argLow === 'backup-md') { await Z.io?.exportChatMarkdown?.(activeChat.id, { backup: true }); return true; }
        if (argLow === 'txt' || argLow === 'text') { await Z.io?.exportChatText?.(activeChat.id); return true; }
        if (argLow === 'html') { await Z.io?.exportChatHtml?.(activeChat.id); return true; }
        if (argLow === 'zip') { await Z.io?.exportSingleChat?.(activeChat.id); return true; }
        openExportPicker(activeChat);
        return true;
      }
      if (cmd === '/tools') {
        if (argLow === 'search') {
          store.prefs.useGoogleSearch = !Boolean(store.prefs.useGoogleSearch);
          Z.db.markPrefsDirty(true);
          syncToolsUi();
          Z.io?.showToast?.(`Google Search: ${store.prefs.useGoogleSearch ? 'ON' : 'OFF'}`);
          return true;
        }
        if (argLow === 'url') {
          store.prefs.useUrlContext = !Boolean(store.prefs.useUrlContext);
          Z.db.markPrefsDirty(true);
          syncToolsUi();
          Z.io?.showToast?.(`URL Context: ${store.prefs.useUrlContext ? 'ON' : 'OFF'}`);
          return true;
        }
        if (argLow === 'code' || argLow === 'exec' || argLow === 'codeexec') {
          store.prefs.useCodeExecution = !Boolean(store.prefs.useCodeExecution);
          Z.db.markPrefsDirty(true);
          syncToolsUi();
          Z.io?.showToast?.(`Code Execution: ${store.prefs.useCodeExecution ? 'ON' : 'OFF'}`);
          return true;
        }
        if (argLow === 'drive') {
          store.prefs.uploadMediaToDrive = !Boolean(store.prefs.uploadMediaToDrive);
          Z.db.markPrefsDirty(true);
          syncToolsUi();
          Z.io?.showToast?.(`Upload to Drive: ${store.prefs.uploadMediaToDrive ? 'ON' : 'OFF'}`);
          return true;
        }
        switchTab('settings');
        requestAnimationFrame(() => settingsToolsCard?.scrollIntoView?.({ block: 'start' }));
        return true;
      }
      if (cmd === '/settings') {
        switchTab('settings');
        return true;
      }
      if (cmd === '/ready' || cmd === '/status') {
        await runReadyProbe();
        return true;
      }
      if (cmd === '/exit' || cmd === '/ais') {
        closeWorkspace();
        return true;
      }
      if (cmd === '/help' || cmd === '/?') {
        openHelpModal(arg);
        return true;
      }
      for (const extCmd of Z.getSlashCommands?.() || []) {
        if (extCmd.cmd === cmd || (Array.isArray(extCmd.aliases) && extCmd.aliases.includes(cmd))) {
          await extCmd.handler({ cmd, arg, argLow, rawLine: line });
          return true;
        }
      }
      Z.io?.showToast?.(`Unknown command: ${cmd} (type /help)`);
      return true;
    };

    // ── Composer & 3-Tier Prompt Dock ──
    const composerTa = h('textarea', {
      id: '__zero_composer_ta',
      className: 'zs-composer-ta',
      rows: 1,
      placeholder: 'Ask Gemini... (/ commands, drop files)',
      onInput: (e) => {
        preCommandsDraft = null;
        autoResize(e.target, 18, 210);
        saveActiveDraft(e.target.value, false);
        Z.tokens?.scheduleDraftTokenRefresh?.();
        renderSlashPop();
        for (const fn of Z.getComposerInputHooks?.() || []) {
          try { fn(e, e.target); } catch (err) { console.error('[AISZero:composerInput]', err); }
        }
      },
      onKeydown: (e) => {
        for (const fn of Z.getComposerKeydownHooks?.() || []) {
          try {
            if (fn(e, composerTa) === true || e.defaultPrevented) return;
          } catch (err) {
            console.error('[AISZero:composerKeydown]', err);
          }
        }
        if (cliSlashPop.classList.contains('open') && slashMatches.length) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            slashIdx = (slashIdx + 1) % slashMatches.length;
            renderSlashPop();
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            slashIdx = (slashIdx - 1 + slashMatches.length) % slashMatches.length;
            renderSlashPop();
            return;
          }
          if (e.key === 'Tab') {
            e.preventDefault();
            const chosen = slashMatches[slashIdx] || slashMatches[0];
            composerTa.value = chosen.arg ? `${chosen.cmd} ` : chosen.cmd;
            closeSlashPop();
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeSlashPop();
            return;
          }
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            const chosen = slashMatches[slashIdx] || slashMatches[0];
            const raw = composerTa.value.trim();
            composerTa.value = '';
            saveActiveDraft('', true);
            closeSlashPop();
            if (/\s/.test(raw) || raw === chosen.cmd) runSlashCommand(raw);
            else if (chosen.arg && NEEDS_ARG_PREFILL_CMDS.has(chosen.cmd)) {
              composerTa.value = `${chosen.cmd} `;
              composerTa.focus?.();
            } else {
              runSlashCommand(chosen.cmd);
            }
            return;
          }
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          submitComposerInput();
        }
      },
    });

    const submitComposerInput = () => {
      const val = String(composerTa.value || '');
      if (val.startsWith('//')) {
        composerTa.value = val.slice(1);
        saveActiveDraft(composerTa.value, true);
        Z.rpc?.runGeneration?.(null);
        return;
      }
      if (/^\/([a-z]|\?)/i.test(val.trim())) {
        const cmdLine = val.trim();
        composerTa.value = '';
        saveActiveDraft('', true);
        closeSlashPop();
        runSlashCommand(cmdLine);
        return;
      }
      Z.rpc?.runGeneration?.(null);
    };

    let savedComposerSel = null;
    const captureComposerSelection = () => {
      if (!composerTa) return;
      const curVal = String(composerTa.value || '');
      const s = typeof composerTa.selectionStart === 'number' ? composerTa.selectionStart : curVal.length;
      const en = typeof composerTa.selectionEnd === 'number' ? composerTa.selectionEnd : s;
      savedComposerSel = { start: s, end: en };
    };
    const insertSnippetIntoComposer = (sn) => {
      if (!sn || !composerTa) return false;
      const rawText = String(sn.text ?? '');
      if (!rawText) { Z.io?.showToast?.('Snippet is empty'); return false; }
      const s = savedComposerSel ? savedComposerSel.start : null;
      const en = savedComposerSel ? savedComposerSel.end : null;
      const res = Z.perf?.insertTextareaText
        ? Z.perf.insertTextareaText(composerTa, rawText, s, en)
        : (() => {
            const cur = String(composerTa.value || '');
            const p0 = s !== null ? Math.max(0, Math.min(cur.length, s)) : cur.length;
            const p1 = en !== null ? Math.max(p0, Math.min(cur.length, en)) : p0;
            const nextVal = cur.slice(0, p0) + rawText + cur.slice(p1);
            const caret = p0 + rawText.length;
            composerTa.value = nextVal;
            try { composerTa.focus({ preventScroll: true }); } catch (_) {}
            try { composerTa.setSelectionRange(caret, caret); } catch (_) {}
            composerTa.dispatchEvent(new Event('input', { bubbles: true }));
            return { value: nextVal, caret };
          })();
      if (res && Number.isFinite(res.caret)) savedComposerSel = { start: res.caret, end: res.caret };
      if (composerTa.dataset?.zsVcActive !== '1') autoResize(composerTa, 18, 210);
      return true;
    };

    // Quick Snippets Popover (opt-in)
    const snipBadgeEl = h('span', { className: 'zs-snip-badge' });
    let snippetsPop = null;
    let snipListBox = null;
    let snipSearchInput = null;
    let snipHeadTitleEl = null;
    const syncSnippetsBadgeUi = () => {
      const cnt = (Z.db?.getSnippets?.() || []).length;
      snipBadgeEl.textContent = cnt > 99 ? '99+' : String(cnt);
      snipBadgeEl.classList.toggle('visible', cnt > 0);
    };
    const closeSnippetsPop = (refocusComposer = false) => {
      const wasOpen = Boolean(Z.uiState.snippetsOpen || snippetsPop?.classList?.contains('open'));
      if (!wasOpen) return;
      Z.uiState.snippetsOpen = false;
      C.state.confirmingDeleteSnippetId = null;
      snippetsBtn.classList.remove('is-active');
      snippetsPop?.classList?.remove('open');
      if (refocusComposer) try { composerTa?.focus?.({ preventScroll: true }); } catch (_) {}
    };
    const renderSnippetsPopover = () => {
      if (!snippetsPop || !snipListBox) return;
      const all = Z.db?.getSnippets?.() || [];
      const q = (Z.uiState.snippetFilter || '').trim();
      if (snipHeadTitleEl) snipHeadTitleEl.textContent = `Quick snippets (${all.length})`;
      const matched = [];
      for (const sn of all) {
        const m = findPromptMatch(sn, q);
        if (m.matched) matched.push({ sn, m });
      }
      if (!matched.length) {
        snipListBox.replaceChildren(h('div', {
          className: 'zs-bm-empty',
          textContent: all.length ? 'No snippets match your search.' : 'No saved snippets yet.\nClick "+ New" to save a reusable idea or template.',
        }));
        return;
      }
      const cards = matched.map(({ sn, m }) => {
        const isConfirmDel = C.state.confirmingDeleteSnippetId === sn.id;
        const len = String(sn.text || '').length;
        const lenLabel = len >= 10000 ? `${(len / 1000).toFixed(1)}K ch` : `${len} ch`;
        const titleEl = h('span', { className: 'zs-snip-title' });
        appendMarkedInline(titleEl, sn.title || 'Untitled', q);
        const prevEl = h('div', { className: 'zs-snip-preview' });
        if (q && m.bodyStart >= 0) appendMarkedSnippet(prevEl, m.rawText, m.bodyStart, m.bodyLen, 26);
        else prevEl.textContent = String(sn.text || '').replace(/\s+/g, ' ').trim().slice(0, 220) || '(empty)';
        return h('div', {
          className: 'zs-snip-card' + (isConfirmDel ? ' confirming-del' : ''),
          onMousedown: (e) => { if (!e.target?.closest?.('.zs-nav-act')) e.preventDefault(); },
          onClick: (e) => {
            if (C.state.confirmingDeleteSnippetId === sn.id) { C.state.confirmingDeleteSnippetId = null; renderSnippetsPopover(); return; }
            insertSnippetIntoComposer(sn);
            if (!e.shiftKey) closeSnippetsPop(true);
          },
        },
          h('div', { className: 'zs-snip-card-top' },
            titleEl,
            h('div', { className: 'zs-snip-trail' },
              h('span', { className: 'zs-snip-len', textContent: lenLabel }),
              isConfirmDel
                ? h('div', { className: 'zs-nav-actions is-confirming' },
                    h('button', { type: 'button', className: 'zs-nav-act confirm-del', title: 'Confirm delete snippet', onClick: (e) => { e.stopPropagation(); C.state.confirmingDeleteSnippetId = null; Z.db?.deleteSnippet?.(sn.id); } }, makeSvg(ICONS.trash, 14)),
                    h('button', { type: 'button', className: 'zs-nav-act cancel-del', title: 'Cancel', onClick: (e) => { e.stopPropagation(); C.state.confirmingDeleteSnippetId = null; renderSnippetsPopover(); } }, makeSvg(ICONS.close, 14))
                  )
                : h('div', { className: 'zs-nav-actions' },
                    h('button', { type: 'button', className: 'zs-nav-act', title: 'Edit snippet', onClick: (e) => { e.stopPropagation(); C.state.confirmingDeleteSnippetId = null; C.openSnippetEditorModal?.(sn, false); } }, makeSvg(ICONS.edit, 14)),
                    h('button', { type: 'button', className: 'zs-nav-act danger', title: 'Delete snippet', onClick: (e) => { e.stopPropagation(); C.state.confirmingDeleteSnippetId = sn.id; renderSnippetsPopover(); } }, makeSvg(ICONS.trash, 14))
                  )
            )
          ),
          prevEl
        );
      });
      snipListBox.replaceChildren(...cards);
    };
    const snippetsBtn = h('button', {
      type: 'button',
      className: 'zs-composer-circle-btn zs-snip-btn',
      title: 'Quick snippets — insert at cursor',
      'aria-label': 'Quick snippets',
      onMousedown: (e) => { e.preventDefault(); captureComposerSelection(); },
      onClick: (e) => {
        e.stopPropagation();
        const nextOpen = !Z.uiState.snippetsOpen;
        if (nextOpen) {
          Z.emit('popovers:closeOthers', 'snippets');
          Z.uiState.snippetsOpen = true;
          snippetsBtn.classList.add('is-active');
          renderSnippetsPopover();
          if (snippetsPop) {
            const rect = snippetsBtn.getBoundingClientRect();
            snippetsPop.style.right = `${Math.max(12, Math.round(window.innerWidth - rect.right))}px`;
            snippetsPop.style.bottom = `${Math.max(58, Math.round(window.innerHeight - rect.top + 8))}px`;
            snippetsPop.classList.add('open');
            requestAnimationFrame(() => snipSearchInput?.focus?.());
          }
        } else {
          closeSnippetsPop(true);
        }
      },
    }, makeSvg(ICONS.bolt, 16), snipBadgeEl);
    snipHeadTitleEl = h('span', { className: 'zs-bm-head-title' }, makeSvg(ICONS.bolt, 15), 'Quick snippets (0)');
    snipSearchInput = h('input', {
      className: 'zs-input',
      placeholder: 'Search snippets...',
      value: Z.uiState.snippetFilter || '',
      onInput: (e) => { Z.uiState.snippetFilter = e.target.value || ''; renderSnippetsPopover(); },
      onKeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSnippetsPop(true); } },
    });
    snipListBox = h('div', { className: 'zs-snip-list' });
    snippetsPop = h('div', { className: 'zs-snip-pop', onClick: (e) => e.stopPropagation() },
      h('div', { className: 'zs-snip-head' },
        snipHeadTitleEl,
        h('div', { className: 'zs-snip-head-acts' },
          h('button', { type: 'button', className: 'zs-pill-btn', onClick: async () => { await Z.db.initDb(); C.openSnippetEditorModal?.(null, true); } }, makeSvg(ICONS.add, 14), 'New')
        )
      ),
      snipSearchInput,
      snipListBox
    );
    syncSnippetsBadgeUi();

    const sendBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn primary',
      title: 'Run single response (Enter)',
      onClick: () => submitComposerInput(),
    }, makeSvg(ICONS.send, 14), 'Run');
    const stopBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn',
      style: 'display:none; color:#ff7a93; border-color:rgba(255,122,147,0.45);',
      onClick: () => Z.rpc?.stopGeneration?.(),
    }, makeSvg(ICONS.stop, 14), 'Stop');
    const errLine = h('span', { className: 'zs-err-line' });

    let addingTurnBusy = false;
    const addTurnHelper = async (role) => {
      if (addingTurnBusy) return;
      addingTurnBusy = true;
      try {
        await Z.db.initDb();
        const c = Z.db.getActiveChat();
        if (!c) return;
        const msgs = Z.db.getActiveMessages();
        const draftVal = composerTa.value || '';
        const draftAtts = (Z.db.getDraftAttachments?.(c.id) || []).map((a) => Z.db.serializeAttachment(a)).filter(Boolean);
        const nm = { id: uid('msg'), role, text: draftVal, timestamp: Date.now() };
        if (draftAtts.length) nm.attachments = draftAtts;
        msgs.push(nm);
        c.messageCount = msgs.length;
        c.updatedAt = Date.now();
        if (!draftVal.trim() && !draftAtts.length) Z.uiState.editingTurnId = nm.id;
        composerTa.value = '';
        Z.db.setChatDraft?.(c.id, '', false);
        Z.db.setDraftAttachments?.(c.id, [], true);
        C.renderComposerAttachments?.();
        Z.db.markChatDirty(c.id);
        renderChatMessages();
      } finally {
        addingTurnBusy = false;
      }
    };
    const manualTurnsStack = h('div', { className: 'zs-role-add-stack' },
      h('button', { type: 'button', className: 'zs-small-btn', textContent: '+ User', onClick: () => addTurnHelper('user') }),
      h('button', { type: 'button', className: 'zs-small-btn', textContent: '+ Model', onClick: () => addTurnHelper('model') })
    );

    const attTray = h('div', { className: 'zs-att-tray', style: 'display:none;' });
    const attachInput = h('input', {
      type: 'file',
      multiple: true,
      style: 'display:none;',
      onChange: async (e) => {
        const files = e.target.files;
        if (files?.length) await C.handleComposerFiles?.(files);
        e.target.value = '';
      },
    });
    const syncLargePasteBtn = () => {
      const on = store.prefs.autoFileLargePaste !== false;
      largePasteBtn.classList.toggle('is-active', on);
      largePasteBtn.title = on
        ? 'Large paste (>25K chars): auto-convert to local .txt file'
        : 'Large paste (>25K chars): paste as plain text';
    };
    const largePasteBtn = h('button', {
      type: 'button',
      className: 'zs-composer-circle-btn zs-paste-mode-btn',
      textContent: 'TXT',
      'aria-label': 'Toggle auto-convert >25K paste to local text file',
      onClick: () => {
        store.prefs.autoFileLargePaste = !(store.prefs.autoFileLargePaste !== false);
        syncLargePasteBtn();
        Z.db.markPrefsDirty(true);
        Z.io?.showToast?.(store.prefs.autoFileLargePaste ? 'Paste >25K chars → local .txt file' : 'Paste >25K chars → plain text');
      },
    });
    syncLargePasteBtn();
    const attachBtn = h('button', {
      type: 'button',
      className: 'zs-composer-circle-btn',
      title: 'Attach files (or drag & drop)',
      'aria-label': 'Attach files',
      onClick: () => attachInput.click(),
    }, makeSvg(ICONS.add, 16));

    const composerBarEl = h('div', { className: 'zs-composer-bar cli-prompt-bar' },
      errLine,
      h('span', { className: 'zs-grow' }),
      h('span', { className: 'cli-prompt-hint', textContent: 'enter send \u00b7 shift+enter newline' }),
      largePasteBtn,
      attachBtn,
      sendBtn,
      stopBtn
    );

    const mountedComposerProviders = new Set();
    const mountComposerProvider = (entry) => {
      const fn = typeof entry === 'function' ? entry : entry?.fn;
      const slot = (entry && typeof entry === 'object' && entry.slot) ? entry.slot : 'beforeAttach';
      if (typeof fn !== 'function' || mountedComposerProviders.has(fn)) return;
      mountedComposerProviders.add(fn);
      try {
        const res = fn({ composerBarEl, sendBtn, attachBtn, stopBtn, errLine });
        const nodes = Array.isArray(res) ? res.filter(Boolean) : (res ? [res] : []);
        const anchor = slot === 'beforeSend' ? sendBtn : attachBtn;
        for (const n of nodes) composerBarEl.insertBefore(n, anchor);
      } catch (err) {
        console.error('[AISZero:composerAction]', err);
      }
    };
    for (const provider of Z.getComposerActionProviders?.() || []) mountComposerProvider(provider);
    Z.on('composerActions:added', mountComposerProvider);

    const mountedTopbarProviders = new Set();
    const mountTopbarProvider = (provider) => {
      if (typeof provider !== 'function' || mountedTopbarProviders.has(provider)) return;
      mountedTopbarProviders.add(provider);
      try {
        const res = provider({ tabsRightEl, exitBtn, bookmarksBtn });
        const nodes = Array.isArray(res) ? res.filter(Boolean) : (res ? [res] : []);
        const anchor = bookmarksBtn.isConnected ? bookmarksBtn : exitBtn;
        for (const n of nodes) tabsRightEl.insertBefore(n, anchor);
      } catch (err) {
        console.error('[AISZero:topbarAction]', err);
      }
    };
    for (const provider of Z.getTopbarActionProviders?.() || []) mountTopbarProvider(provider);
    Z.on('topbarActions:added', mountTopbarProvider);

    const composerBox = h('div', { className: 'zs-composer-box cli-prompt-box' },
      cliSlashPop,
      attTray,
      composerTa,
      attachInput,
      composerBarEl
    );

    let compDragDepth = 0;
    composerBox.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault(); compDragDepth++; composerBox.classList.add('is-file-drag-over');
    });
    composerBox.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; composerBox.classList.add('is-file-drag-over');
    });
    composerBox.addEventListener('dragleave', (e) => {
      compDragDepth = Math.max(0, compDragDepth - 1);
      if (compDragDepth === 0 || !composerBox.contains(e.relatedTarget)) { compDragDepth = 0; composerBox.classList.remove('is-file-drag-over'); }
    });
    composerBox.addEventListener('drop', async (e) => {
      compDragDepth = 0; composerBox.classList.remove('is-file-drag-over');
      const files = e.dataTransfer?.files;
      if (!files?.length) return;
      e.preventDefault(); e.stopPropagation();
      await C.handleComposerFiles?.(files);
    });
    composerTa.addEventListener('paste', async (e) => {
      const dt = e.clipboardData;
      if (!dt) return;
      const files = Array.from(dt.files || []).filter(Boolean);
      if (!files.length && dt.items) {
        for (const it of Array.from(dt.items)) {
          if (it.kind === 'file') { const f = it.getAsFile?.(); if (f) files.push(f); }
        }
      }
      if (files.length) { e.preventDefault(); e.stopPropagation(); await C.handleComposerFiles?.(files); return; }
      const clip = dt.getData('text/plain');
      if (typeof clip === 'string' && C.maybeHandleLargeComposerPaste?.(clip)) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);

    pmPathEl = h('span', { className: 'cli-pm-path', textContent: '~/New chat' });
    const pmModelBtn = h('button', {
      type: 'button',
      className: 'cli-pm-model-btn',
      textContent: 'Model',
      title: 'Change model (Ctrl+M)',
      onClick: () => openModelPicker(),
    });
    const pmThinkBtn = h('button', {
      type: 'button',
      className: 'cli-pm-model-btn cli-pm-think-btn',
      'data-think-tier': 'med',
      textContent: 'Default',
      title: 'Change thinking level (/think)',
      onClick: () => runSlashCommand('/think'),
    });
    const promptMetaEl = h('div', { className: 'cli-prompt-meta' },
      h('div', { className: 'cli-pm-left' }, pmPathEl, driveSyncBtn),
      h('div', { className: 'cli-pm-right' },
        h('span', { textContent: 'Model:' }),
        pmModelBtn,
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        h('span', { textContent: 'Think:' }),
        pmThinkBtn,
        h('span', { className: 'cli-fb-sep cli-pm-hint-part', textContent: '\u00b7' }),
        h('span', { className: 'cli-hk cli-pm-hint-part', textContent: 'ctrl+m' }),
        h('span', { className: 'cli-pm-hint-part', textContent: 'change model' })
      )
    );

    const fbSysValEl = h('span', { className: 'cli-fb-sys-val', textContent: 'None' });
    const fbSysBtn = h('button', {
      type: 'button',
      className: 'cli-fb-chip',
      title: 'Edit system instructions (Prompts tab)',
      onClick: () => switchTab('prompts'),
    }, 'Sys: ', fbSysValEl);
    const fbReadyDotEl = h('span', { className: 'cli-ready-dot' });
    const fbReadyLblEl = h('span', { textContent: 'Warming' });
    let readyProbeInFlight = false;
    const syncReadyChip = () => {
      const rpc = Z.rpc?.state;
      const isGen = Boolean(Z.rpc?.isAnyGenerating?.() || rpc?.isGenerating);
      const tone = (rpc?.statusTone === 'err' || Boolean(rpc?.errorText)) ? 'err' : (rpc?.statusTone === 'ok' ? 'ok' : 'wait');
      const statusTxt = String(rpc?.statusText || '');
      const isMaxTok = tone === 'wait' && !isGen && /Max tokens/i.test(statusTxt);
      const isPreSend = isGen && /Preparing|Waiting|Uploading/i.test(statusTxt);
      const label = tone === 'ok'
        ? 'Ready'
        : (tone === 'err'
          ? 'Error'
          : (isGen ? (isPreSend ? 'Preparing' : 'Streaming') : (isMaxTok ? 'Max tok' : 'Warming')));
      const detail = rpc?.errorText || statusTxt || (tone === 'ok' ? 'AI Studio session ready' : (isGen ? 'Generating response' : 'Warming up AI Studio session'));
      fbReadyBtn.dataset.readyState = tone;
      fbReadyLblEl.textContent = label;
      fbReadyBtn.title = `${detail} — click or type /ready to verify`;
    };
    const runReadyProbe = async () => {
      if (readyProbeInFlight) return null;
      if (typeof Z.rpc?.probeSessionReady !== 'function') {
        Z.io?.showToast?.('AI Studio RPC is still initializing...');
        return null;
      }
      readyProbeInFlight = true;
      fbReadyBtn.disabled = true;
      try {
        const res = await Z.rpc.probeSessionReady();
        syncReadyChip();
        if (!res?.ok) {
          Z.io?.showToast?.(Z.rpc?.state?.statusText || 'AI Studio RPC not ready yet');
        } else if (res.ready) {
          Z.io?.showToast?.(`AI Studio session ready (${res.tokenLen}b)`);
        } else {
          Z.io?.showToast?.('Session warming up — interact or try again shortly');
        }
        return res;
      } finally {
        readyProbeInFlight = false;
        fbReadyBtn.disabled = false;
      }
    };
    const fbReadyBtn = h('button', {
      type: 'button',
      className: 'cli-fb-chip cli-fb-ready',
      'data-ready-state': 'wait',
      'aria-label': 'Verify AI Studio session',
      title: 'Warming up AI Studio session — click or type /ready to verify',
      onClick: () => runReadyProbe(),
    }, fbReadyDotEl, fbReadyLblEl);
    syncReadyChip();
    const setComposerRaw = (val) => {
      composerTa.value = val;
      if (composerTa.dataset?.zsVcActive === '1' && Z.perf?.setTextareaValue) {
        Z.perf.setTextareaValue(composerTa, val);
      } else {
        autoResize(composerTa, 18, 210);
      }
    };
    const restorePreCommandsDraftIfNeeded = () => {
      if (preCommandsDraft !== null) {
        const prev = preCommandsDraft;
        preCommandsDraft = null;
        if (composerTa.value === '/') setComposerRaw(prev);
      }
    };
    const fbCommandsBtn = h('button', {
      type: 'button',
      className: 'cli-fb-chip',
      textContent: '/ commands',
      onClick: () => {
        if (cliSlashPop.classList.contains('open') && composerTa.value === '/') {
          closeSlashPop();
          restorePreCommandsDraftIfNeeded();
          return;
        }
        preCommandsDraft = (composerTa.value === '/') ? '' : composerTa.value;
        setComposerRaw('/');
        switchTab('current');
        composerTa.focus?.();
        renderSlashPop();
      },
    });
    const footerBarEl = h('div', { className: 'cli-footer-bar' },
      h('div', { className: 'cli-fb-left' },
        fbSysBtn,
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        fbCommandsBtn,
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        h('button', {
          type: 'button',
          className: 'cli-fb-chip cli-fb-help',
          title: 'Commands & shortcuts (/help or /?)',
          onClick: () => openHelpModal(),
        }, h('span', { className: 'cli-hk', textContent: '/?' }), ' help'),
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        h('button', { type: 'button', className: 'cli-fb-chip', title: 'Next tab (Tab outside text input or in empty composer / Alt+1..4)', onClick: () => cycleTab(1) }, h('span', { className: 'cli-hk', textContent: 'tab' }), ' next tab')
      ),
      h('div', { className: 'cli-fb-right' },
        hdrTokBtn,
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        fbReadyBtn
      )
    );

    const syncCliFooter = () => {
      const mId = store.prefs.modelId || '';
      const meta = Z.rpc?.getModelMeta?.(mId);
      const mName = meta?.name || String(mId).replace(/^models\//, '') || 'Model';
      pmModelBtn.textContent = mName;
      const lvl = Z.rpc?.getEffectiveThinkingLevel?.(mId);
      const labels = Z.rpc?.THINKING_LEVEL_LABELS || { 6: 'None', 4: 'Minimal', 1: 'Low', 2: 'Medium', 3: 'High', 5: 'Extra High', 7: 'Extra High (XHIGH)' };
      const tier = C.getThinkTierKey ? C.getThinkTierKey(lvl) : 'med';
      const fullThinkLbl = lvl !== null && lvl !== undefined ? (labels[lvl] || `L${lvl}`) : 'Default';
      const shortThinkLbl = (fullThinkLbl === 'Extra High (XHIGH)' || fullThinkLbl === 'Extra High') ? 'XHigh' : fullThinkLbl;
      pmThinkBtn.textContent = shortThinkLbl;
      pmThinkBtn.dataset.thinkTier = tier;
      pmThinkBtn.title = `Thinking: ${fullThinkLbl} \u2014 click to change (/think)`;
      const sysP = Z.db.getActiveSystemPrompt?.();
      fbSysValEl.textContent = sysP?.title || 'None';
      syncTopTitleUi();
      const activeChat = Z.db?.getActiveChat?.();
      const curMsgs = activeChat ? Z.db?.store?.bodies?.get?.(activeChat.id) : null;
      if (Z.db?.store?.ready && activeChat && Array.isArray(curMsgs) && curMsgs.length === 0 && chatCol.querySelector('.cli-neofetch') && C.buildNeofetchBootNode) {
        chatCol.replaceChildren(C.buildNeofetchBootNode());
      }
    };

    const bottomDockEl = h('footer', { className: 'cli-bottom-dock' }, promptMetaEl, composerBox, footerBarEl);
    const centerStage = h('div', { className: 'zs-chat-stage' }, scroller, findBarEl, jumpBottomBtn);
    const currentMainEl = h('main', { className: 'cli-current-main zs-main' }, sessionSubbarEl, centerStage, bottomDockEl);
    const panelCurrent = h('section', { className: 'cli-tab-panel cli-view-current is-active', 'data-panel': 'current' }, currentMainEl);

    // ── Tab 2: Sessions ──
    let sessionsSource = Z.uiState.sessionsSource || 'all';
    let sessionsSelectedIdx = 0;
    let lastSyncedActiveChatId = null;
    let sessionsQuery = '';
    let sessionsRenamingId = null;
    let driveRemoteItems = [];
    let driveRemoteLoading = false;
    let driveRemoteError = '';
    let driveRemoteLoadedOnce = false;
    let sessionsVisibleRows = [];

    const sFilterChips = {};
    const sFilterLeft = h('div', { className: 'cli-filter-left' },
      h('span', { className: 'cli-filter-lbl', textContent: 'Source:' }),
      ...CLI_SOURCES.map((src) => {
        const chip = h('button', {
          type: 'button',
          className: 'cli-src-chip' + (src === sessionsSource ? ' is-active' : ''),
          'data-source': src,
          textContent: CLI_SOURCE_LABELS[src],
          onClick: () => setSessionsSource(src),
        });
        sFilterChips[src] = chip;
        return chip;
      })
    );
    const sStatsEl = h('div', { className: 'cli-filter-right' });
    const sNewBtn = h('button', {
      type: 'button',
      className: 'cli-btn primary',
      textContent: '+ New',
      onClick: async () => {
        const res = await startFreshSession();
        switchTab('current');
        if (res?.reused === 'active') Z.io?.showToast?.('Already in a fresh empty session');
      },
    });
    const sImportBtn = h('button', {
      type: 'button',
      className: 'cli-btn',
      textContent: 'Import',
      onClick: () => (Z.io?.openChatImportModal ? Z.io.openChatImportModal() : Z.io?.pickChatImportFiles?.()),
    });
    const sRefreshBtn = h('button', {
      type: 'button',
      className: 'cli-btn',
      textContent: 'Refresh',
      style: 'display:none;',
      onClick: () => loadDriveSessions(true),
    });
    const sSearchRow = h('div', { className: 'cli-inline-search-row' });
    const sSearchInput = h('input', {
      type: 'text',
      className: 'zs-input',
      placeholder: 'Filter sessions... (Esc to close)',
      onInput: (e) => {
        sessionsQuery = e.target.value || '';
        sessionsSelectedIdx = 0;
        renderSessionsTable();
      },
      onKeydown: (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          sSearchRow.classList.remove('open');
          sSearchInput.blur?.();
          panelSessions.focus?.();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          activateSelectedSession();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (sessionsVisibleRows.length) {
            sessionsSelectedIdx = (sessionsSelectedIdx + 1) % sessionsVisibleRows.length;
            renderSessionsTable({ scrollIntoView: true });
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (sessionsVisibleRows.length) {
            sessionsSelectedIdx = (sessionsSelectedIdx - 1 + sessionsVisibleRows.length) % sessionsVisibleRows.length;
            renderSessionsTable({ scrollIntoView: true });
          }
        }
      },
    });
    sSearchRow.append(
      sSearchInput,
      h('button', {
        type: 'button',
        className: 'cli-btn',
        textContent: 'Clear',
        onClick: () => {
          sessionsQuery = '';
          sSearchInput.value = '';
          sessionsSelectedIdx = 0;
          sSearchRow.classList.remove('open');
          renderSessionsTable();
        },
      })
    );

    const sTableBody = h('div', { className: 'cli-s-body' });
    const sTableHead = h('div', { className: 'cli-s-head' },
      h('span', {}),
      h('span', {}),
      h('span', { textContent: 'Session' }),
      h('span', { className: 'cli-col-model', textContent: 'Model' }),
      h('span', { className: 'cli-s-num cli-col-turns', textContent: 'Turns' }),
      h('span', { className: 'cli-s-num cli-col-tokens', textContent: 'Tokens' }),
      h('span', { className: 'is-sort', textContent: 'Last updated' }),
      h('span', { textContent: 'Sync' })
    );

    const setSessionsSource = (src) => {
      if (!CLI_SOURCES.includes(src)) return;
      sessionsSource = src;
      Z.uiState.sessionsSource = src;
      sessionsSelectedIdx = 0;
      for (const k of CLI_SOURCES) {
        sFilterChips[k]?.classList?.toggle('is-active', k === src);
      }
      sRefreshBtn.style.display = src === 'drive' ? '' : 'none';
      if (src === 'drive' && !driveRemoteLoadedOnce && !driveRemoteLoading) {
        loadDriveSessions(false);
      } else {
        renderSessionsTable({ syncActive: true });
      }
    };

    const loadDriveSessions = async (force = false) => {
      if (driveRemoteLoading) return;
      if (driveRemoteLoadedOnce && !force) { renderSessionsTable({ syncActive: true }); return; }
      if (!Z.rpc?.listDrivePromptFiles) {
        driveRemoteError = 'Google Drive API helper unavailable.';
        renderSessionsTable();
        return;
      }
      driveRemoteLoading = true;
      driveRemoteError = '';
      renderSessionsTable();
      try {
        driveRemoteItems = await Z.rpc.listDrivePromptFiles(200);
        driveRemoteLoadedOnce = true;
      } catch (err) {
        driveRemoteError = String(err?.message || err);
      } finally {
        driveRemoteLoading = false;
        renderSessionsTable(sessionsSource === 'drive' ? { syncActive: true } : undefined);
      }
    };

    const activateSelectedSession = async () => {
      const row = sessionsVisibleRows[sessionsSelectedIdx];
      if (!row) return;
      if (row.kind === 'drive') {
        const res = await Z.io?.pullDrivePromptById?.(row.item.id);
        if (res?.ok) switchTab('current');
      } else {
        await Z.db.selectChat(row.item.id, null);
        switchTab('current');
      }
    };

    const renderSessionsTable = (opts = null) => {
      const syncActive = Boolean(opts?.syncActive);
      const activeId = store.prefs?.activeChatId || null;
      const activeChanged = Boolean(activeId && activeId !== lastSyncedActiveChatId);
      const scrollIntoView = Boolean(opts?.scrollIntoView || syncActive || activeChanged);
      const allChats = store.chats || [];
      const linkedCount = allChats.filter((c) => Boolean(c?.linkedDriveId)).length;
      const pinnedCount = allChats.filter((c) => Boolean(c?.starred)).length;
      sStatsEl.replaceChildren(
        h('span', { textContent: `${allChats.length} sessions` }),
        h('span', { textContent: '\u00b7' }),
        h('strong', { textContent: `${linkedCount} drive linked` }),
        h('span', { textContent: '\u00b7' }),
        h('span', { textContent: `${pinnedCount} pinned` }),
        sRefreshBtn,
        sNewBtn,
        sImportBtn
      );

      const q = sessionsQuery.trim().toLowerCase();
      if (sessionsSource === 'drive') {
        if (driveRemoteLoading) {
          sessionsVisibleRows = [];
          sTableBody.replaceChildren(h('div', { className: 'cli-s-empty', textContent: 'Loading Google AI Studio Drive prompts...' }));
          return;
        }
        if (driveRemoteError) {
          sessionsVisibleRows = [];
          sTableBody.replaceChildren(h('div', { className: 'cli-s-empty', textContent: `Drive list error: ${driveRemoteError}` }));
          return;
        }
        const linkedMap = new Map();
        for (const c of allChats) if (c?.linkedDriveId) linkedMap.set(c.linkedDriveId, c);
        const list = (driveRemoteItems || [])
          .filter((f) => !q || String(f.name || '').toLowerCase().includes(q))
          .map((f) => ({ kind: 'drive', item: f, local: linkedMap.get(f.id) || null }));
        sessionsVisibleRows = list;
        if (!list.length) {
          sTableBody.replaceChildren(h('div', { className: 'cli-s-empty', textContent: q ? 'No Drive prompts match filter.' : 'No AI Studio prompt files found on Google Drive.' }));
          return;
        }
        if ((syncActive || activeChanged) && list.length) {
          const activeChat = Z.db.getActiveChat?.();
          if (activeChat?.linkedDriveId) {
            const hit = list.findIndex((e) => e.item.id === activeChat.linkedDriveId);
            if (hit >= 0) {
              sessionsSelectedIdx = hit;
              lastSyncedActiveChatId = activeId;
            }
          }
        }
        if (sessionsSelectedIdx >= list.length) sessionsSelectedIdx = list.length - 1;
        if (sessionsSelectedIdx < 0) sessionsSelectedIdx = 0;
        const rows = list.map((ent, idx) => {
          const isAct = idx === sessionsSelectedIdx;
          const isLinked = Boolean(ent.local);
          const mTs = ent.item.modifiedTime ? Date.parse(ent.item.modifiedTime) : 0;
          const szStr = ent.item.size ? (C.formatStorageBytes?.(Number(ent.item.size)) || '-') : '-';
          return h('div', {
            className: 'cli-s-row' + (isAct ? ' is-active' : ''),
            'data-drive-id': ent.item.id,
            onClick: () => { sessionsSelectedIdx = idx; renderSessionsTable(); },
            onDblclick: () => { sessionsSelectedIdx = idx; activateSelectedSession(); },
          },
            h('span', { className: 'cli-s-cur', textContent: isAct ? '\u203a' : '' }),
            h('span', { className: isLinked ? 'cli-dot-g' : 'cli-dot-l', style: 'margin:0 auto;' }),
            h('span', { className: 'cli-s-title', textContent: ent.item.name || 'Untitled Drive prompt' }),
            h('span', { className: 'cli-s-model cli-col-model', textContent: 'ai-studio' }),
            h('span', { className: 'cli-s-num cli-col-turns', textContent: '-' }),
            h('span', { className: 'cli-s-num cli-col-tokens', textContent: szStr }),
            h('span', { className: 'cli-s-upd', textContent: mTs ? formatRelativeTime(mTs) : '-' }),
            h('span', { className: 'cli-s-sync ' + (isLinked ? 'is-drive' : 'is-remote') },
              isLinked ? h('span', { className: 'cli-dot-g' }) : null,
              h('span', { textContent: isLinked ? 'Linked' : 'Remote' })
            )
          );
        });
        sTableBody.replaceChildren(...rows);
        if (scrollIntoView) rows[sessionsSelectedIdx]?.scrollIntoView?.({ block: 'nearest' });
        return;
      }

      const filtered = allChats.filter((c) => {
        if (sessionsSource === 'local' && c.linkedDriveId) return false;
        if (sessionsSource === 'linked' && !c.linkedDriveId) return false;
        if (sessionsSource === 'pinned' && !c.starred) return false;
        if (q && !String(c.title || '').toLowerCase().includes(q)) return false;
        return true;
      }).slice().sort((a, b) => {
        const sa = Boolean(a.starred);
        const sb = Boolean(b.starred);
        if (sa !== sb) return sa ? -1 : 1;
        return (Number(b.updatedAt) || Number(b.sortOrder) || 0) - (Number(a.updatedAt) || Number(a.sortOrder) || 0);
      });

      sessionsVisibleRows = filtered.map((c) => ({ kind: 'local', item: c }));
      if (!filtered.length) {
        sTableBody.replaceChildren(h('div', { className: 'cli-s-empty', textContent: q ? 'No sessions match filter.' : 'No sessions in this source view.' }));
        return;
      }
      if ((syncActive || activeChanged) && activeId) {
        const actIdx = filtered.findIndex((c) => c.id === activeId);
        if (actIdx >= 0) {
          sessionsSelectedIdx = actIdx;
          lastSyncedActiveChatId = activeId;
        } else if (sessionsSource === 'all' && !q) {
          lastSyncedActiveChatId = activeId;
        }
      }
      if (sessionsSelectedIdx >= filtered.length) sessionsSelectedIdx = filtered.length - 1;
      if (sessionsSelectedIdx < 0) sessionsSelectedIdx = 0;

      const shortModel = String(store.prefs.modelId || '').replace(/^models\//, '') || '-';
      const rows = filtered.map((c, idx) => {
        const isAct = idx === sessionsSelectedIdx;
        const isRenaming = sessionsRenamingId === c.id;
        const loaded = store.bodies.get(c.id);
        const turns = Array.isArray(loaded) ? loaded.length : (Number(c.messageCount) || 0);
        const tokInfo = Z.tokens?.getChatListTokenInfo?.(c);
        const tokStr = tokInfo && tokInfo.tokens !== null ? `${tokInfo.exact ? '' : '~'}${Z.tokens.formatTokCompact(tokInfo.tokens)}` : '-';
        let titleEl;
        if (isRenaming) {
          let done = false;
          const inp = h('input', {
            type: 'text',
            className: 'zs-chat-rename-in',
            value: c.title || '',
            onClick: (e) => e.stopPropagation(),
            onKeydown: async (e) => {
              if (e.key === 'Enter') {
                e.preventDefault(); e.stopPropagation();
                if (done) return; done = true;
                c.title = inp.value.trim() || c.title || 'Untitled';
                c.updatedAt = Date.now();
                sessionsRenamingId = null;
                await Z.db.markChatDirty(c.id, true);
                renderChatsList();
                renderSessionsTable();
              } else if (e.key === 'Escape') {
                e.preventDefault(); e.stopPropagation();
                if (done) return; done = true;
                sessionsRenamingId = null;
                renderSessionsTable();
              }
            },
            onBlur: async () => {
              if (done) return; done = true;
              c.title = inp.value.trim() || c.title || 'Untitled';
              sessionsRenamingId = null;
              await Z.db.markChatDirty(c.id, true);
              renderChatsList();
              renderSessionsTable();
            },
          });
          titleEl = inp;
          requestAnimationFrame(() => { inp.focus?.(); inp.select?.(); });
        } else {
          titleEl = h('span', { className: 'cli-s-title', textContent: c.title || 'Untitled' });
        }

        const iconNode = c.starred
          ? h('span', { className: 'cli-s-pin', textContent: '\u2605' })
          : h('span', { className: c.linkedDriveId ? 'cli-dot-g' : 'cli-dot-l', style: 'margin:0 auto;' });

        return h('div', {
          className: 'cli-s-row' + (isAct ? ' is-active' : ''),
          'data-chat-id': c.id,
          onClick: () => { sessionsSelectedIdx = idx; renderSessionsTable(); },
          onDblclick: () => { sessionsSelectedIdx = idx; activateSelectedSession(); },
        },
          h('span', { className: 'cli-s-cur', textContent: isAct ? '\u203a' : '' }),
          iconNode,
          titleEl,
          h('span', { className: 'cli-s-model cli-col-model', textContent: shortModel }),
          h('span', { className: 'cli-s-num cli-col-turns', textContent: String(turns) }),
          h('span', { className: 'cli-s-num cli-col-tokens', textContent: tokStr }),
          h('span', { className: 'cli-s-upd', textContent: formatRelativeTime(c.updatedAt || c.sortOrder) }),
          h('span', { className: 'cli-s-sync' + (c.linkedDriveId ? ' is-drive' : '') },
            c.linkedDriveId ? h('span', { className: 'cli-dot-g' }) : null,
            h('span', { textContent: c.linkedDriveId ? 'Drive' : 'local' })
          )
        );
      });
      sTableBody.replaceChildren(...rows);
      if (scrollIntoView) rows[sessionsSelectedIdx]?.scrollIntoView?.({ block: 'nearest' });
    };

    const makeKbBtn = (key, label, fn) => h('button', {
      type: 'button',
      className: 'cli-kb-btn',
      onClick: fn,
    }, h('b', { textContent: key }), ` ${label}`);

    const sessionsKeybar = h('footer', { className: 'cli-keybar' },
      makeKbBtn('/', 'search', () => { sSearchRow.classList.add('open'); sSearchInput.focus?.(); }),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      h('span', {}, h('b', { textContent: '\u2191/\u2193' }), ' navigate'),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('enter', 'open', () => activateSelectedSession()),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      h('span', {}, h('b', { textContent: '\u2190/\u2192' }), ' source'),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('n', 'new', async () => {
        const res = await startFreshSession();
        switchTab('current');
        if (res?.reused === 'active') Z.io?.showToast?.('Already in a fresh empty session');
      }),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('r', 'rename', () => {
        const row = sessionsVisibleRows[sessionsSelectedIdx];
        if (row?.kind === 'local') { sessionsRenamingId = row.item.id; renderSessionsTable(); }
      }),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('d', 'delete', async () => {
        const row = sessionsVisibleRows[sessionsSelectedIdx];
        if (row?.kind === 'local') { await deleteChatInteractive(row.item, false); renderSessionsTable(); }
      }),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('p', 'pin', () => {
        const row = sessionsVisibleRows[sessionsSelectedIdx];
        if (row?.kind === 'local') { Z.db?.toggleItemStar?.('chat', row.item.id); renderSessionsTable(); }
      }),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('u', 'sync', async () => {
        const row = sessionsVisibleRows[sessionsSelectedIdx];
        if (!row) return;
        if (row.kind === 'drive') { await Z.io?.pullDrivePromptById?.(row.item.id); renderSessionsTable(); }
        else { await Z.io?.pushChatToDrive?.(row.item.id); renderSessionsTable(); }
      }),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('e', 'export', () => {
        const row = sessionsVisibleRows[sessionsSelectedIdx];
        if (!row) return;
        if (row.kind === 'local') openExportPicker(row.item);
        else Z.io?.showToast?.('Pull Drive session locally before exporting');
      }),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('tab', 'next tab', () => cycleTab(1)),
      h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
      makeKbBtn('esc', 'back', () => switchTab('current'))
    );

    const panelSessions = h('section', {
      className: 'cli-tab-panel cli-view-sessions',
      'data-panel': 'sessions',
      tabindex: '-1',
    },
      h('div', { className: 'cli-filter-bar' }, sFilterLeft, sStatsEl),
      sSearchRow,
      h('div', { className: 'cli-sessions-table-wrap' }, sTableHead, sTableBody),
      sessionsKeybar
    );

    // ── Tab 3: Prompts (2-Pane Split) ──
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

    // ── Tab 4: Settings ──
    const wrapSelect = (sel) => h('div', { className: 'zs-select-wrap' },
      sel,
      h('span', { className: 'zs-select-arrow' }, makeSvg(ICONS.chevron, 14))
    );

    const modelSelect = h('select', {
      className: 'zs-select',
      onChange: (e) => {
        store.prefs.modelId = e.target.value;
        Z.db.markPrefsDirty(true);
        renderThinkingLevelSelect();
        syncToolsUi();
        syncCliFooter();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    });
    const thinkLevelSelect = h('select', {
      className: 'zs-select',
      onChange: (e) => {
        Z.rpc?.setThinkingLevelForModel?.(store.prefs.modelId, e.target.value);
        syncCliFooter();
      },
    });
    const tempValEl = h('span', { className: 'zs-rs-val-pill' });
    const tempResetBtn = h('button', { type: 'button', className: 'zs-rs-reset-btn', textContent: 'Reset', onClick: () => { store.prefs.temperature = null; Z.db.markPrefsDirty(true); syncRunSettingsParams(); syncCliFooter(); } });
    const tempRange = h('input', { type: 'range', min: '0', max: '2', step: '0.05', onInput: (e) => { store.prefs.temperature = Math.max(0, Math.min(2, Math.round(Number(e.target.value) * 100) / 100)); Z.db.markPrefsDirty(false); syncRunSettingsParams(); syncCliFooter(); }, onChange: () => Z.db.markPrefsDirty(true) });
    const tempNumIn = h('input', {
      type: 'number', min: '0', max: '2', step: '0.05', className: 'zs-rs-num-in', placeholder: 'Auto',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) store.prefs.temperature = null;
        else { const v = Number(raw); if (Number.isFinite(v)) store.prefs.temperature = Math.max(0, Math.min(2, Math.round(v * 1000) / 1000)); }
        Z.db.markPrefsDirty(true); syncRunSettingsParams(); syncCliFooter();
      },
    });
    const topPValEl = h('span', { className: 'zs-rs-val-pill' });
    const topPResetBtn = h('button', { type: 'button', className: 'zs-rs-reset-btn', textContent: 'Reset', onClick: () => { store.prefs.topP = null; Z.db.markPrefsDirty(true); syncRunSettingsParams(); } });
    const topPRange = h('input', { type: 'range', min: '0', max: '1', step: '0.01', onInput: (e) => { store.prefs.topP = Math.max(0, Math.min(1, Math.round(Number(e.target.value) * 100) / 100)); Z.db.markPrefsDirty(false); syncRunSettingsParams(); }, onChange: () => Z.db.markPrefsDirty(true) });
    const topPNumIn = h('input', {
      type: 'number', min: '0', max: '1', step: '0.01', className: 'zs-rs-num-in', placeholder: 'Auto',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) store.prefs.topP = null;
        else { const v = Number(raw); if (Number.isFinite(v)) store.prefs.topP = Math.max(0, Math.min(1, Math.round(v * 1000) / 1000)); }
        Z.db.markPrefsDirty(true); syncRunSettingsParams();
      },
    });
    const maxTokValEl = h('span', { className: 'zs-rs-val-pill' });
    const maxTokResetBtn = h('button', { type: 'button', className: 'zs-rs-reset-btn', textContent: 'Reset', onClick: () => { store.prefs.maxOutputTokens = null; Z.db.markPrefsDirty(true); syncRunSettingsParams(); } });
    const maxTokNumIn = h('input', {
      type: 'number', min: '1', max: '65536', step: '1', className: 'zs-rs-num-in', style: 'width:100%; text-align:left;', placeholder: 'Model default (65536)',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) store.prefs.maxOutputTokens = null;
        else {
          const v = Number(raw);
          const cap = Z.rpc?.getModelMeta?.(store.prefs.modelId)?.maxOutTokens || 65536;
          if (Number.isFinite(v)) store.prefs.maxOutputTokens = Math.max(1, Math.min(cap, Math.round(v)));
        }
        Z.db.markPrefsDirty(true); syncRunSettingsParams();
      },
    });
    const maxTokCapNoteEl = h('div', { className: 'ais-re-cap-note', textContent: 'Up to 65,536 output tokens.' });
    const mediaResSelect = h('select', {
      className: 'zs-select',
      onChange: (e) => {
        const val = Number(e.target.value);
        store.prefs.mediaResolution = (val === 1 || val === 2 || val === 3) ? val : 0;
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
        Z.tokens?.scheduleDraftTokenRefresh?.();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    },
      h('option', { value: '0', textContent: 'Default (Model auto)' }),
      h('option', { value: '1', textContent: 'Low (1)' }),
      h('option', { value: '2', textContent: 'Medium (2)' }),
      h('option', { value: '3', textContent: 'High (3)' })
    );

    // Stop Sequences tag editor (wired to prefs.stopSequences -> RPC cfg[1])
    const stopChipsEl = h('div', { className: 'cli-stop-chips' });
    const stopInput = h('input', {
      type: 'text',
      className: 'zs-input',
      placeholder: 'Add stop sequence (max 5)...',
      onKeydown: (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addStopSeq();
        }
      },
    });
    const renderStopChips = () => {
      const list = Z.rpc?.normalizeStopSequences
        ? Z.rpc.normalizeStopSequences(store.prefs.stopSequences)
        : (Array.isArray(store.prefs.stopSequences) ? store.prefs.stopSequences : []);
      if (!list.length) {
        stopChipsEl.replaceChildren(h('span', { className: 'ais-re-cap-note', textContent: 'No stop sequences configured.' }));
        return;
      }
      stopChipsEl.replaceChildren(...list.map((seq, idx) =>
        h('span', { className: 'cli-stop-chip' },
          h('span', { textContent: seq }),
          h('button', {
            type: 'button',
            'aria-label': `Remove stop sequence ${seq}`,
            textContent: '\u00d7',
            onClick: () => {
              const next = list.filter((_, i) => i !== idx);
              store.prefs.stopSequences = next;
              Z.db.markPrefsDirty(true);
              renderStopChips();
            },
          })
        )
      ));
    };
    const addStopSeq = () => {
      const raw = stopInput.value.trim();
      if (!raw) return;
      const cur = Array.isArray(store.prefs.stopSequences) ? [...store.prefs.stopSequences] : [];
      cur.push(raw);
      store.prefs.stopSequences = Z.rpc?.normalizeStopSequences ? Z.rpc.normalizeStopSequences(cur) : cur.slice(0, 5);
      stopInput.value = '';
      Z.db.markPrefsDirty(true);
      renderStopChips();
    };

    const SAFETY_ITEMS = [
      [7, 'Harassment'],
      [8, 'Hate Speech'],
      [9, 'Sexually Explicit'],
      [10, 'Dangerous Content'],
    ];
    const safetySelects = new Map();
    const safetyRows = SAFETY_ITEMS.map(([cat, label]) => {
      const sel = h('select', {
        className: 'zs-select zs-rs-safety-sel',
        onChange: (e) => {
          if (!store.prefs.safetySettings || typeof store.prefs.safetySettings !== 'object') {
            store.prefs.safetySettings = { 7: 5, 8: 5, 9: 5, 10: 5 };
          }
          store.prefs.safetySettings[cat] = Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 5)));
          Z.db.markPrefsDirty(true);
        },
      },
        h('option', { value: '5', textContent: 'Off (5)' }),
        h('option', { value: '4', textContent: 'Block few (4)' }),
        h('option', { value: '3', textContent: 'Block some (3)' }),
        h('option', { value: '2', textContent: 'Block most (2)' }),
        h('option', { value: '1', textContent: 'Strict (1)' })
      );
      safetySelects.set(cat, sel);
      return h('div', { className: 'zs-rs-safety-row' },
        h('span', { className: 'zs-rs-safety-lbl', textContent: label, title: label }),
        wrapSelect(sel)
      );
    });
    let safetyPanelOpen = false;
    const safetyPanelEl = h('div', { className: 'zs-rs-safety-list ais-re-safety-panel is-collapsed' }, ...safetyRows);
    const safetyEditBtn = h('button', {
      type: 'button',
      className: 'cli-btn ais-re-safety-edit-btn',
      textContent: 'Edit',
      onClick: () => {
        safetyPanelOpen = !safetyPanelOpen;
        safetyPanelEl.classList.toggle('is-collapsed', !safetyPanelOpen);
        safetyEditBtn.textContent = safetyPanelOpen ? 'Done' : 'Edit';
      },
    });

    const syncRunSettingsParams = () => {
      const meta = Z.rpc?.getModelMeta?.(store.prefs.modelId);
      const defTemp = (typeof meta?.defaultTemp === 'number' && Number.isFinite(meta.defaultTemp)) ? meta.defaultTemp : 1;
      const curTemp = store.prefs.temperature;
      const hasTemp = curTemp !== null && curTemp !== undefined && curTemp !== '' && Number.isFinite(Number(curTemp));
      tempRange.value = String(hasTemp ? Math.max(0, Math.min(2, Number(curTemp))) : defTemp);
      tempNumIn.value = hasTemp ? String(Math.max(0, Math.min(2, Number(curTemp)))) : '';
      tempValEl.textContent = hasTemp ? String(curTemp) : `Default (${defTemp})`;
      tempResetBtn.style.display = hasTemp ? '' : 'none';

      const defTopP = (typeof meta?.defaultTopP === 'number' && Number.isFinite(meta.defaultTopP)) ? meta.defaultTopP : 0.95;
      const curTopP = store.prefs.topP;
      const hasTopP = curTopP !== null && curTopP !== undefined && curTopP !== '' && Number.isFinite(Number(curTopP));
      topPRange.value = String(hasTopP ? Math.max(0, Math.min(1, Number(curTopP))) : defTopP);
      topPNumIn.value = hasTopP ? String(Math.max(0, Math.min(1, Number(curTopP)))) : '';
      topPValEl.textContent = hasTopP ? String(curTopP) : `Default (${defTopP})`;
      topPResetBtn.style.display = hasTopP ? '' : 'none';

      const capTok = (typeof meta?.maxOutTokens === 'number' && meta.maxOutTokens > 0) ? Math.round(meta.maxOutTokens) : 65536;
      const curMax = store.prefs.maxOutputTokens;
      const hasMax = curMax !== null && curMax !== undefined && curMax !== '' && Number.isFinite(Number(curMax));
      maxTokNumIn.max = String(capTok);
      maxTokNumIn.value = hasMax ? String(Math.max(1, Math.min(capTok, Math.round(Number(curMax))))) : '';
      maxTokNumIn.placeholder = `Default (${capTok})`;
      maxTokValEl.textContent = hasMax ? String(Math.max(1, Math.min(capTok, Math.round(Number(curMax))))) : `Default (${capTok})`;
      maxTokResetBtn.style.display = hasMax ? '' : 'none';
      maxTokCapNoteEl.textContent = `Up to ${capTok.toLocaleString('en-US')} output tokens.`;

      const mr = Number(store.prefs.mediaResolution);
      mediaResSelect.value = (mr === 1 || mr === 2 || mr === 3) ? String(mr) : '0';

      const sMap = store.prefs.safetySettings || {};
      for (const [cat, sel] of safetySelects.entries()) {
        sel.value = String(Math.max(1, Math.min(5, Math.round(Number(sMap[cat] ?? sMap[String(cat)] ?? 5) || 5))));
      }
      renderStopChips();
      syncCliFooter();
    };

    const makeToolToggle = ({ icon, name, sub, title, prefKey, extraBtn }) => {
      const input = h('input', {
        type: 'checkbox',
        checked: Boolean(store.prefs[prefKey]),
        onChange: (e) => {
          store.prefs[prefKey] = Boolean(e.target.checked);
          Z.db.markPrefsDirty(true);
          syncToolsUi();
        },
      });
      const subEl = h('span', { className: 'zs-tool-sub', textContent: sub });
      const switchWrap = h('label', { className: 'zs-switch', onClick: (e) => e.stopPropagation() }, input, h('span', { className: 'zs-switch-track' }));
      const rightEl = h('span', { style: 'display:inline-flex; align-items:center; gap:6px; flex-shrink:0;' });
      if (extraBtn) rightEl.appendChild(extraBtn);
      rightEl.appendChild(switchWrap);
      const row = h('div', {
        className: 'zs-tool-row',
        title,
        onClick: (e) => {
          if (extraBtn && (e.target === extraBtn || extraBtn.contains(e.target))) return;
          if (input.disabled) return;
          input.checked = !input.checked;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
      },
        h('span', { className: 'zs-tool-left' },
          h('span', { className: 'zs-tool-ic' }, makeSvg(icon, 16)),
          h('span', { className: 'zs-tool-meta' }, h('span', { className: 'zs-tool-name', textContent: name }), subEl)
        ),
        rightEl
      );
      return { row, input, subEl };
    };
    const searchToolCtrl = makeToolToggle({ icon: ICONS.globe, name: 'Google Search', sub: 'Web grounding & citations', title: 'Grounding with Google Search', prefKey: 'useGoogleSearch' });
    const urlToolCtrl = makeToolToggle({ icon: ICONS.link, name: 'URL Context', sub: 'Fetch links pasted in chat', title: 'Allow model to read URLs mentioned in conversation', prefKey: 'useUrlContext' });
    const codeExecToolCtrl = makeToolToggle({ icon: ICONS.terminal, name: 'Code Execution', sub: 'Run Python in Google sandbox', title: 'Allow model to write and execute Python code', prefKey: 'useCodeExecution' });
    const driveGearBtn = h('button', {
      type: 'button', className: 'zs-tool-gear', title: 'Configure Drive PDF split settings', 'aria-label': 'Configure Drive PDF split settings',
      onClick: (e) => { e.preventDefault(); e.stopPropagation(); C.openDriveSplitSettingsModal?.(); },
    }, makeSvg(ICONS.settings, 14));
    const driveToolCtrl = makeToolToggle({ icon: ICONS.drive, name: 'Upload to Drive', sub: 'Off · local IndexedDB', title: 'Upload media to Google Drive (SHA-256 deduplicated)', prefKey: 'uploadMediaToDrive', extraBtn: driveGearBtn });

    const setFeatOn = (key, val) => {
      if (typeof Z.setFeatureEnabled === 'function') Z.setFeatureEnabled(key, val);
      else {
        store.prefs[key] = Boolean(val);
        Z.db.markPrefsDirty(true);
        Z.emit('features:changed', { key, enabled: isFeatEnabled(key) });
      }
    };
    const makeSwitchRow = (label, checked, onChange, { desc = '', indent = false, disabled = false } = {}) => {
      const input = h('input', {
        type: 'checkbox',
        checked: disabled ? false : Boolean(checked),
        disabled,
        onChange: (e) => onChange(Boolean(e.target.checked)),
      });
      return h('label', { className: 'ais-re-opt-row' + (indent ? ' is-sub' : '') + (disabled ? ' is-disabled' : '') },
        h('span', { className: 'ais-re-opt-row-meta' },
          h('span', { textContent: label }),
          desc ? h('span', { className: 'ais-re-opt-row-desc', textContent: desc }) : null
        ),
        h('label', { className: 'zs-switch', onClick: (e) => e.stopPropagation() }, input, h('span', { className: 'zs-switch-track' }))
      );
    };

    const settingsRunCard = h('div', { className: 'cli-set-card', 'data-section': 'run-parameters' },
      h('div', { className: 'cli-set-card-head' },
        h('span', { className: 'cli-set-card-title', textContent: 'Run Parameters' }),
        h('button', {
          type: 'button',
          className: 'cli-btn',
          textContent: 'Reset defaults',
          onClick: () => {
            store.prefs.temperature = null;
            store.prefs.topP = null;
            store.prefs.maxOutputTokens = null;
            store.prefs.stopSequences = [];
            store.prefs.mediaResolution = 0;
            store.prefs.safetySettings = { 7: 5, 8: 5, 9: 5, 10: 5 };
            Z.db.markPrefsDirty(true);
            syncRunSettingsParams();
            Z.tokens?.scheduleDraftTokenRefresh?.();
            Z.tokens?.scheduleTokenRefresh?.(true);
          },
        })
      ),
      h('div', { className: 'cli-set-two-col' },
        h('div', { className: 'zs-rs-param-row' }, h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Model' })), wrapSelect(modelSelect)),
        h('div', { className: 'zs-rs-param-row' }, h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Thinking level' })), wrapSelect(thinkLevelSelect)),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' }, h('span', { textContent: 'Temperature' }), h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, tempResetBtn, tempValEl)),
          h('div', { className: 'zs-rs-range-row' }, tempRange, tempNumIn)
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' }, h('span', { textContent: 'Top-P' }), h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, topPResetBtn, topPValEl)),
          h('div', { className: 'zs-rs-range-row' }, topPRange, topPNumIn)
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' }, h('span', { textContent: 'Output length' }), h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, maxTokResetBtn, maxTokValEl)),
          maxTokNumIn,
          maxTokCapNoteEl
        ),
        h('div', { 'data-test-id': 'mediaResolution' }, h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Media resolution' })), wrapSelect(mediaResSelect))
      ),
      h('div', { className: 'cli-stop-wrap', 'data-test-id': 'stopSequences' },
        h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Stop sequences (max 5)' })),
        stopChipsEl,
        h('div', { className: 'cli-stop-add-row' },
          stopInput,
          h('button', { type: 'button', className: 'cli-btn', textContent: 'Add', onClick: addStopSeq })
        )
      ),
      h('div', { className: 'zs-rs-param-row' },
        h('div', { className: 'ais-re-safety-row-head' },
          h('span', { style: 'font-size:12px; color:var(--cli-muted);', textContent: 'Safety settings' }),
          safetyEditBtn
        ),
        safetyPanelEl
      )
    );

    const settingsToolsCard = h('div', { className: 'cli-set-card', 'data-section': 'tools' },
      h('div', { className: 'cli-set-card-head' }, h('span', { className: 'cli-set-card-title', textContent: 'Tools' })),
      h('div', { className: 'zs-tool-list' }, codeExecToolCtrl.row, searchToolCtrl.row, urlToolCtrl.row, driveToolCtrl.row)
    );

    const settingsWorkspaceBody = h('div', { style: 'display:flex; flex-direction:column; gap:10px;' });
    const settingsWorkspaceCard = h('div', { className: 'cli-set-card', 'data-section': 'workspace' },
      h('div', { className: 'cli-set-card-head' }, h('span', { className: 'cli-set-card-title', textContent: 'Workspace & Behavior' })),
      settingsWorkspaceBody
    );

    const settingsExtBody = h('div', { className: 'cli-ext-list' });
    const settingsExtCard = h('div', { className: 'cli-set-card', 'data-section': 'reremake-options' },
      h('div', { className: 'cli-set-card-head' }, h('span', { className: 'cli-set-card-title', textContent: 'Extensions (Default OFF)' })),
      settingsExtBody
    );

    let copyDiagResetTimer = 0;
    const copyDiagBtn = h('button', {
      type: 'button',
      className: 'cli-btn',
      'data-action': 'copy-diagnostics',
      textContent: 'Copy Diagnostics',
      onClick: async () => {
        try {
          const snap = Z.getDiagnostics?.() || {};
          const json = JSON.stringify(snap, null, 2);
          if (!navigator.clipboard?.writeText) throw new Error('clipboard-unavailable');
          await navigator.clipboard.writeText(json);
          copyDiagBtn.textContent = 'Copied';
          if (copyDiagResetTimer) clearTimeout(copyDiagResetTimer);
          copyDiagResetTimer = setTimeout(() => {
            copyDiagResetTimer = 0;
            copyDiagBtn.textContent = 'Copy Diagnostics';
          }, 1200);
          Z.io?.showToast?.('Diagnostics JSON copied');
        } catch (_) {
          Z.io?.showToast?.('Clipboard unavailable — run window.__aisZero.getDiagnostics() in Console');
        }
      },
    });
    let legacyDataStatusText = 'Copies prompts and prompt folders read-only from ais_zero_db_v1.';
    const legacyStatusEl = h('div', { className: 'ais-re-cap-note', textContent: legacyDataStatusText });
    const settingsDataCard = h('div', { className: 'cli-set-card', 'data-section': 'data-storage' },
      h('div', { className: 'cli-set-card-head' }, h('span', { className: 'cli-set-card-title', textContent: 'Data & Storage' })),
      h('div', { className: 'ais-re-opts-grid', style: 'grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));' },
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Storage Manager', onClick: () => C.openStorageManagerModal?.() }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Export Chats (ZIP)', onClick: () => Z.io?.exportAllChatsZip?.() }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Import Chats', onClick: () => (Z.io?.openChatImportModal ? Z.io.openChatImportModal() : Z.io?.pickChatImportFiles?.()) }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Export Prompts', onClick: () => Z.io?.exportAllPromptsZip?.() }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Import Prompts', onClick: () => (Z.io?.openPromptImportModal ? Z.io.openPromptImportModal() : Z.io?.pickPromptImportFiles?.()) }),
        h('button', { type: 'button', className: 'cli-btn', textContent: 'Optical Chat-to-PDF', onClick: () => C.openOpticalPdfModal?.(null) }),
        copyDiagBtn
      ),
      h('button', {
        type: 'button',
        className: 'cli-btn',
        style: 'align-self:flex-start;',
        textContent: 'Import Legacy Prompts',
        onClick: async () => {
          const res = await Z.db?.importLegacyPrompts?.({ force: true });
          if (res?.importedPrompts > 0 || res?.importedFolders > 0) {
            legacyDataStatusText = `Imported ${res.importedPrompts} prompt(s) and ${res.importedFolders} folder(s) from ais_zero_db_v1.`;
          } else if (res?.reason === 'no-legacy-db') {
            legacyDataStatusText = 'Legacy database ais_zero_db_v1 not found.';
          } else if (res?.reason === 'databases-api-unavailable') {
            legacyDataStatusText = 'indexedDB.databases() unavailable in this browser.';
          } else {
            legacyDataStatusText = 'No new legacy prompts found.';
          }
          legacyStatusEl.textContent = legacyDataStatusText;
          renderPromptsList();
        },
      }),
      legacyStatusEl,
      h('div', { className: 'zs-settings-divider' }),
      h('div', { className: 'cli-shortcuts-grid' },
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Toggle RE-Remake workspace' }), h('span', { className: 'zs-kbd', textContent: 'Alt+Shift+R' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Switch tab directly' }), h('span', { className: 'zs-kbd', textContent: 'Alt+1..4' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Model Picker' }), h('span', { className: 'zs-kbd', textContent: 'Ctrl+M' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Open Settings tab' }), h('span', { className: 'zs-kbd', textContent: 'Alt+Shift+S' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Step turns on Current' }), h('span', { className: 'zs-kbd', textContent: 'Ctrl/Cmd+Up/Down' }))
      )
    );

    const syncSettingsTab = () => {
      const p = store.prefs;
      const curW = Number(p.chatMaxWidthPx) || 1800;
      const widthValLabel = h('span', { className: 'zs-rs-val-pill', textContent: curW >= 1800 ? '100%' : `${curW}px` });
      const widthRange = h('input', {
        type: 'range', min: '520', max: '1800', step: '20', value: String(curW),
        onInput: (e) => {
          p.chatMaxWidthPx = Number(e.target.value);
          widthValLabel.textContent = p.chatMaxWidthPx >= 1800 ? '100%' : `${p.chatMaxWidthPx}px`;
          Z.themes?.applyThemeAndLayout?.();
          Z.db.markPrefsDirty(false);
        },
        onChange: () => Z.db.markPrefsDirty(true),
      });
      const widthChips = h('div', { className: 'zs-width-presets' },
        ...WIDTH_PRESETS.map(([val, label]) => h('button', {
          type: 'button',
          className: 'zs-width-chip' + ((curW === val || (val >= 1800 && curW >= 1800)) ? ' active' : ''),
          textContent: label,
          onClick: () => { p.chatMaxWidthPx = val; Z.themes?.applyThemeAndLayout?.(); Z.db.markPrefsDirty(true); syncSettingsTab(); },
        }))
      );
      if (uiRefs) { uiRefs.studioWidthRange = widthRange; uiRefs.studioWidthLabel = widthValLabel; }
      settingsWorkspaceBody.replaceChildren(
        makeSwitchRow('Auto-open RE-Remake on New Chat', Boolean(p.autoOpenWorkspace), (v) => { p.autoOpenWorkspace = v; Z.db.markPrefsDirty(true); Z.themes?.saveBootPrefsSync?.(p); }, { desc: 'Automatically enter RE-Remake on /prompts/new_chat' }),
        makeSwitchRow('Remember last system prompt', p.persistLastSystemPrompt !== false, (v) => { p.persistLastSystemPrompt = v; Z.db.markPrefsDirty(true); }),
        makeSwitchRow('Monospace prose', Boolean(p.monospaceProse), (v) => { p.monospaceProse = v; Z.themes?.applyThemeAndLayout?.(); Z.db.markPrefsDirty(true); }, { desc: 'Render conversation text in monospace font' }),
        makeSwitchRow('Wrap code lines', p.codeWrapLines !== false, (v) => { p.codeWrapLines = v; Z.themes?.applyThemeAndLayout?.(); Z.db.markPrefsDirty(true); }),
        makeSwitchRow('Collapse all code blocks', Boolean(p.collapseAllCode), (v) => { Z.tokens?.applyCollapseAllCode?.(v); syncSettingsTab(); }, { desc: 'Collapse code blocks by default across the active chat' }),
        makeSwitchRow('Exclude model thoughts from context', Boolean(p.hideThoughtsCtx), (v) => { Z.tokens?.applyHideThoughtsToggle?.(v); syncSettingsTab(); }, { desc: 'Exclude unprotected model thought blocks from AI context' }),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' }, h('span', { textContent: 'Stream width' }), widthValLabel),
          h('div', { className: 'zs-rs-range-row' }, widthRange),
          widthChips
        )
      );

      const bmOn = isFeatEnabled('enableBookmarks');
      const dynamicExts = (Z.getSettingsExtensions?.() || []).map((ext) => {
        const disabled = ext.isDisabled ? Boolean(ext.isDisabled()) : false;
        return makeSwitchRow(
          ext.label,
          isFeatEnabled(ext.key),
          (v) => {
            setFeatOn(ext.key, v);
            ext.onChange?.(v);
            syncSettingsTab();
          },
          { desc: ext.desc || '', indent: Boolean(ext.indent), disabled }
        );
      });
      settingsExtBody.replaceChildren(
        makeSwitchRow('Manual +User / +Model turns', isFeatEnabled('enableManualTurns'), (v) => setFeatOn('enableManualTurns', v)),
        makeSwitchRow('Canvas Minimap Scrollbar', isFeatEnabled('enableMinimap'), (v) => setFeatOn('enableMinimap', v)),
        makeSwitchRow('Bookmarks', bmOn, (v) => { setFeatOn('enableBookmarks', v); syncSettingsTab(); }),
        makeSwitchRow('Bookmark Selection Popup', isFeatEnabled('enableBookmarkSelectionPopup'), (v) => setFeatOn('enableBookmarkSelectionPopup', v), { indent: true, disabled: !bmOn }),
        makeSwitchRow('Quick Snippets', isFeatEnabled('enableSnippets'), (v) => setFeatOn('enableSnippets', v)),
        makeSwitchRow('Command Palette (Ctrl+K)', isFeatEnabled('enableCommandPalette'), (v) => setFeatOn('enableCommandPalette', v)),
        ...dynamicExts
      );
      syncRunSettingsParams();
    };

    const settingsNav = h('div', { className: 'cli-settings-nav' },
      ...[
        ['Run Parameters', settingsRunCard],
        ['Tools', settingsToolsCard],
        ['Workspace', settingsWorkspaceCard],
        ['Extensions', settingsExtCard],
        ['Data & Storage', settingsDataCard],
      ].map(([label, target]) => h('button', {
        type: 'button',
        className: 'cli-btn',
        textContent: label,
        onClick: () => target.scrollIntoView?.({ block: 'start' }),
      }))
    );

    const panelSettings = h('section', {
      className: 'cli-tab-panel cli-view-settings',
      'data-panel': 'settings',
      tabindex: '-1',
    },
      settingsNav,
      h('div', { className: 'cli-settings-scroll' },
        h('div', { className: 'cli-settings-grid' },
          settingsRunCard,
          settingsToolsCard,
          settingsWorkspaceCard,
          settingsExtCard,
          settingsDataCard
        )
      ),
      h('footer', { className: 'cli-keybar' },
        makeKbBtn('tab', 'next tab', () => cycleTab(1)),
        h('span', { className: 'cli-fb-sep', textContent: '\u00b7' }),
        makeKbBtn('esc', 'back', () => switchTab('current'))
      )
    );

    // ── Tab Panels Host & Switcher ──
    const panelsMap = {
      current: panelCurrent,
      sessions: panelSessions,
      prompts: panelPrompts,
      settings: panelSettings,
    };
    const tabPanelsEl = h('div', { className: 'cli-tab-panels' }, panelCurrent, panelSessions, panelPrompts, panelSettings);

    const switchTab = (tabId) => {
      const next = CLI_TABS.includes(tabId) ? tabId : 'current';
      Z.turns?.closeActiveTurnMoreMenu?.();
      Z.uiState.activeTab = next;
      Z.uiState.settingsOpen = next === 'settings';
      closeSlashPop();
      closeMoveMenu();
      closeDriveSyncMenu();
      for (const id of CLI_TABS) {
        const active = id === next;
        tabBtns[id]?.classList?.toggle('is-active', active);
        tabBtns[id]?.setAttribute?.('aria-selected', active ? 'true' : 'false');
        panelsMap[id]?.classList?.toggle('is-active', active);
      }
      if (next === 'sessions') {
        renderSessionsTable({ syncActive: true });
        requestAnimationFrame(() => panelSessions.focus?.());
      } else if (next === 'prompts') {
        renderPromptsList();
        syncPromptsEditor();
        requestAnimationFrame(() => panelPrompts.focus?.());
      } else if (next === 'settings') {
        syncSettingsTab();
        requestAnimationFrame(() => panelSettings.focus?.());
      } else {
        syncCliFooter();
        requestAnimationFrame(() => {
          Z.minimap?.updateLayout?.(false);
          composerTa.focus?.({ preventScroll: true });
        });
      }
      Z.emit('cli:tabChanged', { tab: next });
      return next;
    };

    const cycleTab = (delta = 1) => {
      const curIdx = Math.max(0, CLI_TABS.indexOf(Z.uiState.activeTab || 'current'));
      const nextIdx = (curIdx + delta + CLI_TABS.length) % CLI_TABS.length;
      return switchTab(CLI_TABS[nextIdx]);
    };

    // ── Bookmark Selection Popup (opt-in) ──
    let bmSelPopEl = null;
    const closeBmSelPop = () => { if (bmSelPopEl) { bmSelPopEl.remove(); bmSelPopEl = null; } };
    let bmSelTimer = 0;
    let bmSelAbortCtrl = null;
    const onBookmarkSelectionMouseUp = (e) => {
      if (!Z.uiState.workspaceOpen || !isFeatEnabled('enableBookmarkSelectionPopup')) return;
      if (e.target?.closest?.('.zs-bm-sel-pop, .zs-bm-pop')) return;
      closeBmSelPop();
      clearTimeout(bmSelTimer);
      bmSelTimer = setTimeout(() => {
        if (!isFeatEnabled('enableBookmarkSelectionPopup') || !uiRefs?.chatCol?.isConnected) return;
        const meta = captureSelectionBookmarkMeta();
        if (!meta || !meta.quote || meta.quote.length < 2) return;
        const sel = window.getSelection?.();
        if (!sel || !sel.rangeCount) return;
        const r = sel.getRangeAt(0).getBoundingClientRect();
        if (!r || (!r.width && !r.height)) return;
        const btn = h('button', {
          type: 'button', className: 'zs-bm-sel-pop', title: 'Save selection to Bookmarks',
          onMousedown: (ev) => ev.preventDefault(),
          onClick: (ev) => { ev.stopPropagation(); Z.db.addBookmark(meta); closeBmSelPop(); Z.io?.showToast?.('Added to Bookmarks'); },
        }, makeSvg(ICONS.bookmark, 13), 'Bookmark');
        btn.style.left = `${Math.max(10, Math.min(window.innerWidth - 122, Math.round(r.left)))}px`;
        btn.style.top = `${r.top > 48 ? Math.round(r.top - 36) : Math.round(r.bottom + 8)}px`;
        (document.getElementById('__zero_root') || document.body).appendChild(btn);
        bmSelPopEl = btn;
      }, 95);
    };

    document.addEventListener('click', (e) => {
      if (!Z.uiState.workspaceOpen) return;
      if (e.target?.nodeType === 1 && !document.contains(e.target)) return;
      if (C.state.activeMoveMenuEl && !C.state.activeMoveMenuEl.contains(e.target) && (!C.state.moveMenuTriggerEl || !C.state.moveMenuTriggerEl.contains(e.target))) {
        closeMoveMenu();
      }
      if (driveSyncMenuEl && !driveSyncMenuEl.contains(e.target) && !driveSyncBtn.contains(e.target) && !sbSyncBtn.contains(e.target)) closeDriveSyncMenu();
      if (bmSelPopEl && !bmSelPopEl.contains(e.target)) closeBmSelPop();
      if (Z.uiState.bookmarksOpen && bookmarksPop && !bookmarksPop.contains(e.target) && !bookmarksBtn.contains(e.target)) closeBookmarksPop();
      if (Z.uiState.snippetsOpen && snippetsPop && !snippetsPop.contains(e.target) && !snippetsBtn.contains(e.target) && !document.querySelector('.zs-prompt-modal-backdrop, .zs-confirm-backdrop')) closeSnippetsPop();
      if (cliSlashPop.classList.contains('open') && !composerBox.contains(e.target) && !fbCommandsBtn.contains(e.target)) {
        closeSlashPop();
        restorePreCommandsDraftIfNeeded();
      }
      if ((C.state.confirmingDeletePromptId || C.state.confirmingDeleteFolderKey) && !e.target?.closest?.('.zs-nav-actions.is-confirming')) {
        const res = C.clearConfirmStates();
        if (res.hadPr) renderPromptsList();
      }
    });

    const portalEl = h('div', { id: '__zero_portal', className: 'ais-re-hidden' });
    const root = h('div', { id: '__zero_root', className: 'zs-boot-pending ais-re-hidden' }, tabsBarEl, tabPanelsEl);

    cachedRootEl = root;
    cachedPortalEl = portalEl;
    uiBuilt = true;

    const syncFeatureVisibility = () => {
      if (isFeatEnabled('enableManualTurns')) {
        if (!manualTurnsStack.isConnected) composerBarEl.insertBefore(manualTurnsStack, composerBarEl.firstChild || errLine);
      } else if (manualTurnsStack.isConnected) manualTurnsStack.remove();

      if (isFeatEnabled('enableSnippets')) {
        if (!snippetsBtn.isConnected) composerBarEl.insertBefore(snippetsBtn, attachBtn);
        if (!snippetsPop.isConnected) portalEl.appendChild(snippetsPop);
        syncSnippetsBadgeUi();
      } else {
        closeSnippetsPop(false);
        if (snippetsBtn.isConnected) snippetsBtn.remove();
        if (snippetsPop.isConnected) snippetsPop.remove();
      }

      if (isFeatEnabled('enableBookmarks')) {
        if (!bookmarksBtn.isConnected) tabsRightEl.insertBefore(bookmarksBtn, exitBtn);
        if (!bookmarksPop.isConnected) portalEl.appendChild(bookmarksPop);
        syncBookmarkBadgeUi();
      } else {
        closeBookmarksPop();
        if (bookmarksBtn.isConnected) bookmarksBtn.remove();
        if (bookmarksPop.isConnected) bookmarksPop.remove();
      }

      updateComposerButtons();

      if (isFeatEnabled('enableBookmarkSelectionPopup')) {
        if (!bmSelAbortCtrl) {
          bmSelAbortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
          document.addEventListener('mouseup', onBookmarkSelectionMouseUp, bmSelAbortCtrl ? { passive: true, signal: bmSelAbortCtrl.signal } : { passive: true });
        }
      } else {
        clearTimeout(bmSelTimer);
        closeBmSelPop();
        if (bmSelAbortCtrl) { try { bmSelAbortCtrl.abort(); } catch (_) {} bmSelAbortCtrl = null; }
      }

      if (Z.minimap?.mount && Z.minimap?.unmount) {
        if (isFeatEnabled('enableMinimap')) Z.minimap.mount();
        else Z.minimap.unmount();
      }
    };

    const runSettingsBadges = h('span', { className: 'zs-rs-badges', style: 'display:none;' });

    uiRefs = {
      rightSide: panelSettings,
      headerEl: tabsBarEl,
      toolbarGroupEl: tabsRightEl,
      portalEl,
      driveSyncBtn,
      syncDriveSyncBtn,
      closeDriveSyncMenu,
      reopenRightBtn: tabBtns.settings,
      openSystemDrawer: () => switchTab('prompts'),
      closeSystemDrawer: () => { if (Z.uiState.activeTab === 'prompts') switchTab('current'); },
      manualTurnsStack,
      titleInput,
      syncTopTitleUi,
      commitTopTitle,
      modelSelect,
      thinkLevelSelect,
      searchToolCtrl,
      urlToolCtrl,
      codeExecToolCtrl,
      driveToolCtrl,
      runSettingsCard: settingsRunCard,
      runSettingsBadges,
      syncRunSettingsParams,
      syncSystemBar: syncPromptsEditor,
      composerBox,
      composerBarEl,
      attTray,
      attachBtn,
      largePasteBtn,
      syncLargePasteBtn,
      attachInput,
      promptsListBox,
      chatCol,
      scroller,
      jumpBottomBtn,
      composerTa,
      snippetsBtn,
      snippetsPop,
      syncSnippetsBadgeUi,
      renderSnippetsPopover,
      closeSnippetsPop,
      insertSnippetIntoComposer,
      sendBtn,
      stopBtn,
      errLine,
      hdrTokBtn,
      bookmarksBtn,
      bookmarksPop,
      syncBookmarkBadgeUi,
      renderBookmarksPopover,
      closeBookmarksPop,
      findBarEl,
      findBarQueryEl,
      findBarCntEl,
      findBarPrevBtn,
      findBarNextBtn,
      syncFeatureVisibility,
      switchTab,
      cycleTab,
      setSessionsSource,
      syncSessionsTab: renderSessionsTable,
      syncPromptsEditor,
      prDelBtn,
      prSyncBtn,
      prUnlinkBtn,
      prBodyTa,
      syncSettingsTab,
      syncCliFooter,
      syncReadyChip,
      runReadyProbe,
      runSlashCommand,
      closeSlashPop,
      isSlashPopOpen: () => cliSlashPop.classList.contains('open'),
      openModelPicker,
      openCommandPalette,
      openHelpModal,
      studioWidthRange: null,
      studioWidthLabel: null,
    };
    Z.uiRefs = uiRefs;
    Z.minimap?.attachHost?.({ stage: centerStage, scroller, root: mmRoot, canvas: mmCanvas, visor: mmVisor, tip: mmTip, zeroRoot: root });
    syncFeatureVisibility();
    syncSettingsTab();
    syncPromptsEditor();
    syncCliFooter();

    // ── Global Keyboard Dispatcher (Focus-Guarded) ──
    if (!navKeyBound) {
      navKeyBound = true;
      window.addEventListener('keydown', (e) => {
        // Mode Switcher hotkey always active
        if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
          const code = String(e.code || '');
          const keyLow = String(e.key || '').toLowerCase();
          if (code === 'KeyR' || keyLow === 'r') {
            e.preventDefault();
            e.stopPropagation();
            toggleWorkspace();
            return;
          }
        }
        if (!Z.uiState.workspaceOpen) return;
        if (!uiRefs?.scroller?.isConnected || !document.getElementById('__zero_root')) return;

        // Alt+1..4 direct tab jump
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
          const d = e.key;
          if (d === '1' || d === '2' || d === '3' || d === '4') {
            e.preventDefault();
            e.stopPropagation();
            switchTab(CLI_TABS[Number(d) - 1]);
            return;
          }
        }

        // Alt+Shift+S
        if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
          const code = String(e.code || '');
          const keyLow = String(e.key || '').toLowerCase();
          if (code === 'KeyS' || keyLow === 's') {
            e.preventDefault();
            e.stopPropagation();
            if (Z.uiState.activeTab === 'settings') switchTab('current');
            else switchTab('settings');
            return;
          }
        }

        // Ctrl+M Model Picker, Ctrl+K Command Palette (opt-in)
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
          const k = String(e.key || '').toLowerCase();
          if (k === 'm') {
            e.preventDefault();
            e.stopPropagation();
            if (activePickerBackdrop) closeActivePicker();
            else openModelPicker();
            return;
          }
          if (k === 'k' && isFeatEnabled('enableCommandPalette')) {
            e.preventDefault();
            e.stopPropagation();
            if (activePickerBackdrop) closeActivePicker();
            else openCommandPalette();
            return;
          }
        }

        // Escape cascade
        if (e.key === 'Escape') {
          if (closeActivePicker()) { e.preventDefault(); e.stopPropagation(); return; }
          closeMoveMenu();
          closeDriveSyncMenu();
          closeBookmarksPop();
          if (cliSlashPop.classList.contains('open')) {
            closeSlashPop();
            restorePreCommandsDraftIfNeeded();
            return;
          }
          if (Z.uiState.snippetsOpen && !document.querySelector('.zs-prompt-modal-backdrop, .zs-confirm-backdrop')) {
            closeSnippetsPop(true);
            return;
          }
          if (C.state.confirmingDeletePromptId || C.state.confirmingDeleteSnippetId || C.state.confirmingDeleteFolderKey) {
            const res = C.clearConfirmStates();
            if (res.hadPr) renderPromptsList();
            if (res.hadSn && Z.uiState.snippetsOpen) renderSnippetsPopover();
            return;
          }
          const activeEl = document.activeElement;
          const inInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable);
          if (!inInput && !document.querySelector('.zs-prompt-modal-backdrop, .zs-confirm-backdrop, .zs-ctx-backdrop, .zs-lightbox-backdrop, .zs-opdf-backdrop, [role="dialog"][aria-modal="true"]') && Z.uiState.activeTab !== 'current') {
            e.preventDefault();
            switchTab('current');
            return;
          }
        }

        const active = document.activeElement;
        const isEmptyComposer = Boolean(active === composerTa && !String(composerTa?.value || '').length);
        const isFormFocus = Boolean(active && !isEmptyComposer && (
          active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable
        ));
        const hasModal = Boolean(activePickerBackdrop || document.querySelector('.zs-prompt-modal-backdrop, .zs-confirm-backdrop, .zs-ctx-backdrop, .zs-lightbox-backdrop, .zs-opdf-backdrop, [role="dialog"][aria-modal="true"]'));

        // Strict focus-guarded Tab tab switching
        if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (!isFormFocus && !hasModal && !cliSlashPop.classList.contains('open')) {
            e.preventDefault();
            e.stopPropagation();
            cycleTab(e.shiftKey ? -1 : 1);
            return;
          }
        }

        // Sessions tab keyboard shortcuts
        if (Z.uiState.activeTab === 'sessions' && !isFormFocus && !hasModal && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const k = String(e.key || '');
          if (k === '/') { e.preventDefault(); sSearchRow.classList.add('open'); sSearchInput.focus?.(); return; }
          if (k === 'ArrowDown') { e.preventDefault(); if (sessionsVisibleRows.length) { sessionsSelectedIdx = (sessionsSelectedIdx + 1) % sessionsVisibleRows.length; renderSessionsTable({ scrollIntoView: true }); } return; }
          if (k === 'ArrowUp') { e.preventDefault(); if (sessionsVisibleRows.length) { sessionsSelectedIdx = (sessionsSelectedIdx - 1 + sessionsVisibleRows.length) % sessionsVisibleRows.length; renderSessionsTable({ scrollIntoView: true }); } return; }
          if (k === 'Enter') { e.preventDefault(); activateSelectedSession(); return; }
          if (k === 'ArrowRight') { e.preventDefault(); const idx = CLI_SOURCES.indexOf(sessionsSource); setSessionsSource(CLI_SOURCES[(idx + 1) % CLI_SOURCES.length]); return; }
          if (k === 'ArrowLeft') { e.preventDefault(); const idx = CLI_SOURCES.indexOf(sessionsSource); setSessionsSource(CLI_SOURCES[(idx - 1 + CLI_SOURCES.length) % CLI_SOURCES.length]); return; }
          if (k.toLowerCase() === 'n') {
            e.preventDefault();
            startFreshSession().then((res) => {
              switchTab('current');
              if (res?.reused === 'active') Z.io?.showToast?.('Already in a fresh empty session');
            });
            return;
          }
          if (k.toLowerCase() === 'r') { const row = sessionsVisibleRows[sessionsSelectedIdx]; if (row?.kind === 'local') { e.preventDefault(); sessionsRenamingId = row.item.id; renderSessionsTable(); } return; }
          if (k.toLowerCase() === 'd') { const row = sessionsVisibleRows[sessionsSelectedIdx]; if (row?.kind === 'local') { e.preventDefault(); deleteChatInteractive(row.item, false).then(() => renderSessionsTable()); } return; }
          if (k.toLowerCase() === 'p') { const row = sessionsVisibleRows[sessionsSelectedIdx]; if (row?.kind === 'local') { e.preventDefault(); Z.db?.toggleItemStar?.('chat', row.item.id); renderSessionsTable(); } return; }
          if (k.toLowerCase() === 'u') {
            const row = sessionsVisibleRows[sessionsSelectedIdx];
            if (row) {
              e.preventDefault();
              if (row.kind === 'drive') Z.io?.pullDrivePromptById?.(row.item.id).then(() => renderSessionsTable());
              else Z.io?.pushChatToDrive?.(row.item.id).then(() => renderSessionsTable());
            }
            return;
          }
          if (k.toLowerCase() === 'e') {
            const row = sessionsVisibleRows[sessionsSelectedIdx];
            if (row) {
              e.preventDefault();
              if (row.kind === 'local') openExportPicker(row.item);
              else Z.io?.showToast?.('Pull Drive session locally before exporting');
            }
            return;
          }
        }

        // Prompts tab shortcuts
        if (Z.uiState.activeTab === 'prompts' && !isFormFocus && !hasModal && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === '/') { e.preventDefault(); promptsSearch.focus?.(); return; }
          if (e.key.toLowerCase() === 'n') { e.preventDefault(); createNewPromptHelper(null).then(() => syncPromptsEditor()); return; }
        }

        // Ctrl/Cmd + ArrowUp/ArrowDown turn stepping on Current
        if (Z.uiState.activeTab !== 'current') return;
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        if (hasModal) return;
        if (active) {
          if (active.tagName === 'INPUT' || active.isContentEditable) return;
          if (active.closest?.('.zs-turn-editor, .zs-vc-host.is-turn-ed, .zs-turn.is-editing')) return;
          if (active === uiRefs.composerTa || active.closest?.('.zs-composer-box')) {
            const val = uiRefs.composerTa?.value || '';
            if (val.includes('\n') || (active.tagName === 'TEXTAREA' && active.selectionStart !== active.selectionEnd)) return;
          } else if (active.tagName === 'TEXTAREA') return;
        }
        if (!uiRefs.chatCol?.children?.length) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        stepTurnNavigation(e.key === 'ArrowDown' ? 1 : -1);
      }, true);
    }

    const revealRoot = () => {
      if (!root.classList.contains('zs-boot-pending')) return;
      requestAnimationFrame(() => root.classList.remove('zs-boot-pending'));
    };
    const dbWait = Z.db?.initDb ? Promise.race([Z.db.initDb().catch(() => {}), new Promise((r) => setTimeout(r, 250))]) : Promise.resolve();
    Promise.all([dbWait]).then(revealRoot, revealRoot);
    setTimeout(revealRoot, 480);
    return root;
  }

  function closeTransientPopovers() {
    closeActivePicker();
    closeMoveMenu();
    uiRefs?.closeLeftOverflowMenu?.();
    uiRefs?.closeDriveSyncMenu?.();
    uiRefs?.closeBookmarksPop?.();
    uiRefs?.closeSnippetsPop?.();
  }

  function ensureLauncherMounted() {
    if (!document.body) return null;
    if (!cachedLauncherEl) {
      cachedLauncherEl = h('button', {
        id: '__zero_launcher',
        type: 'button',
        'aria-label': 'Open RE-Remake workspace',
        title: 'Open RE-Remake local workspace (Alt+Shift+R)',
        onClick: (e) => { e.preventDefault(); e.stopPropagation(); openWorkspace(); },
      },
        makeSvg(ICONS.spark, 14),
        h('span', { className: 'ais-re-launcher-lbl', textContent: 'RE-Remake' })
      );
    }
    const navContent = document.querySelector('ms-navbar-v2 .nav-content');
    const navEl = document.querySelector('ms-navbar-v2 nav');
    const canDockInNav = Boolean(navEl && (!navContent || !navContent.classList?.contains('collapsed')));
    if (canDockInNav) {
      cachedLauncherEl.classList.add('ais-re-launcher-nav');
      cachedLauncherEl.classList.remove('ais-re-launcher-float');
      const firstEl = navEl.firstElementChild || navEl.children?.[0] || null;
      if (cachedLauncherEl.parentNode !== navEl || firstEl !== cachedLauncherEl) navEl.insertBefore(cachedLauncherEl, firstEl);
    } else {
      cachedLauncherEl.classList.add('ais-re-launcher-float');
      cachedLauncherEl.classList.remove('ais-re-launcher-nav');
      if (cachedLauncherEl.parentNode !== document.body) document.body.appendChild(cachedLauncherEl);
    }
    cachedLauncherEl.classList.toggle('ais-re-hidden', Boolean(Z.uiState.workspaceOpen));
    return cachedLauncherEl;
  }

  function scheduleLauncherSync() {
    if (launcherSyncScheduled) return;
    launcherSyncScheduled = true;
    const run = () => { launcherSyncScheduled = false; ensureLauncherMounted(); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 0);
  }

  function isInsideOwnUi(node) {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentNode;
    if (!el || typeof el.closest !== 'function') return false;
    return Boolean(el.closest('#__zero_root, #__zero_portal, #__zero_launcher'));
  }

  function installLauncherObserver() {
    if (launcherObserverInstalled || typeof MutationObserver !== 'function') return;
    const target = document.body || document.documentElement;
    if (!target) return;
    launcherObserverInstalled = true;
    try {
      const mo = new MutationObserver((mutations) => {
        if (!cachedLauncherEl?.isConnected) { scheduleLauncherSync(); return; }
        for (let i = 0; i < mutations.length; i++) {
          const m = mutations[i];
          if (isInsideOwnUi(m.target)) continue;
          if (m.type === 'attributes' && m.target?.classList?.contains?.('nav-content')) { scheduleLauncherSync(); return; }
          if (m.type === 'childList') { scheduleLauncherSync(); return; }
        }
      });
      mo.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    } catch (_) {}
  }

  function isDefaultChatTitle(title) {
    const t = String(title || '').trim();
    return !t || /^new chat$/i.test(t) || /^chat\s+\d+$/i.test(t) || /^untitled$/i.test(t);
  }

  function isCleanEmptyChatSync(c) {
    const store = Z.db?.store;
    if (!c || !store) return false;
    if (c.folderId || c.starred || c.linkedDriveId) return false;
    if (!isDefaultChatTitle(c.title)) return false;
    if (Z.rpc?.isChatGenerating?.(c.id)) return false;
    const bLen = Array.isArray(store.bodies.get(c.id)) ? store.bodies.get(c.id).length : 0;
    if ((Number(c.messageCount) || 0) > 0 || bLen > 0) return false;
    const draftStr = c.id === store.prefs?.activeChatId
      ? String(uiRefs?.composerTa?.value || store.drafts?.get?.(c.id) || '').trim()
      : String(store.drafts?.get?.(c.id) || '').trim();
    if (draftStr.length > 0) return false;
    if ((store.draftAttachments?.get?.(c.id) || []).length > 0) return false;
    return true;
  }

  async function isVerifiedCleanEmptyChat(c) {
    if (!isCleanEmptyChatSync(c)) return false;
    if (await Z.db?.isChatOpenInOtherTab?.(c.id)) return false;
    const body = typeof Z.db?.loadChatBody === 'function'
      ? await Z.db.loadChatBody(c.id)
      : (Z.db?.store?.bodies?.get?.(c.id) || []);
    return Array.isArray(body) && body.length === 0;
  }

  let sessionLifecycleQueue = Promise.resolve();
  function enqueueSessionOp(fn) {
    const next = sessionLifecycleQueue.then(fn, fn);
    sessionLifecycleQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  async function pruneExtraEmptyChatsInner(keepChatId) {
    const store = Z.db?.store;
    if (!store?.chats?.length) return 0;
    const candidates = store.chats.filter((c) => c && c.id !== keepChatId && isCleanEmptyChatSync(c));
    let pruned = 0;
    for (const c of candidates) {
      if (store.chats.length <= 1) break;
      if (c.id === keepChatId || c.id === store.prefs?.activeChatId) continue;
      if (!(await isVerifiedCleanEmptyChat(c))) continue;
      if (store.chats.length <= 1) break;
      if (c.id === keepChatId || c.id === store.prefs?.activeChatId) continue;
      if (!isCleanEmptyChatSync(c)) continue;
      try {
        await Z.db.deleteChatRecord(c.id);
        store.chats = store.chats.filter((x) => x && x.id !== c.id);
        pruned++;
      } catch (_) {}
    }
    if (pruned > 0) renderChatsList();
    return pruned;
  }

  async function activateReusableEmptyChat(chatObj) {
    const now = Date.now();
    chatObj.updatedAt = now;
    chatObj.sortOrder = now;
    if (typeof Z.db.getInheritedSystemPromptId === 'function') {
      chatObj.systemPromptId = Z.db.getInheritedSystemPromptId();
      Z.db.syncActivePromptFromChat?.(chatObj);
    }
    await Z.db.markChatDirty(chatObj.id, true);
    if (Z.db.store.prefs.activeChatId !== chatObj.id) {
      await Z.db.selectChat(chatObj.id, null);
    } else {
      renderAll();
    }
  }

  function startFreshSession() {
    return enqueueSessionOp(async () => {
      await Z.db.initDb();
      flushActiveDraft();
      const store = Z.db.store;
      const active = Z.db.getActiveChat?.() || null;
      if (active && isCleanEmptyChatSync(active)) {
        const now = Date.now();
        active.updatedAt = now;
        active.sortOrder = now;
        if (store.prefs.persistLastSystemPrompt === false && active.systemPromptId) {
          active.systemPromptId = null;
          Z.db.syncActivePromptFromChat?.(active);
        }
        await Z.db.markChatDirty(active.id, true);
        await pruneExtraEmptyChatsInner(active.id);
        renderAll();
        return { id: active.id, reused: 'active' };
      }
      const sorted = (store.chats || [])
        .filter((c) => c && c.id !== active?.id)
        .slice()
        .sort((a, b) => (Number(b?.updatedAt) || Number(b?.sortOrder) || 0) - (Number(a?.updatedAt) || Number(a?.sortOrder) || 0));
      for (const c of sorted) {
        if (await isVerifiedCleanEmptyChat(c)) {
          if (!isCleanEmptyChatSync(c)) continue;
          await activateReusableEmptyChat(c);
          await pruneExtraEmptyChatsInner(c.id);
          return { id: c.id, reused: 'existing' };
        }
      }
      const newId = await createNewChatHelper(null);
      await pruneExtraEmptyChatsInner(newId);
      return { id: newId, reused: 'created' };
    });
  }

  function ensureFreshSessionOnEnter() {
    return enqueueSessionOp(async () => {
      const store = Z.db?.store;
      if (!store?.ready) return false;
      const active = Z.db.getActiveChat?.() || null;
      if (active) {
        const bodyLen = Array.isArray(store.bodies.get(active.id)) ? store.bodies.get(active.id).length : 0;
        const activeCount = Math.max(Number(active.messageCount) || 0, bodyLen);
        const activeDraft = String(uiRefs?.composerTa?.value || store.drafts?.get?.(active.id) || '').trim();
        const activeAtts = store.draftAttachments?.get?.(active.id) || [];
        const isGenerating = Boolean(Z.rpc?.isChatGenerating?.(active.id));
        if (activeCount === 0 || isGenerating || activeDraft.length > 0 || activeAtts.length > 0) {
          if (activeCount === 0 && !isGenerating) {
            await pruneExtraEmptyChatsInner(active.id);
          }
          return false;
        }
      }
      const sorted = (store.chats || [])
        .filter((c) => c && c.id !== active?.id)
        .slice()
        .sort((a, b) => (Number(b?.updatedAt) || Number(b?.sortOrder) || 0) - (Number(a?.updatedAt) || Number(a?.sortOrder) || 0));
      for (const c of sorted) {
        if (await isVerifiedCleanEmptyChat(c)) {
          if (!isCleanEmptyChatSync(c)) continue;
          await activateReusableEmptyChat(c);
          await pruneExtraEmptyChatsInner(c.id);
          return true;
        }
      }
      const newId = await createNewChatHelper(null);
      await pruneExtraEmptyChatsInner(newId);
      return true;
    });
  }

  function openWorkspace(opts = {}) {
    if (!document.body) return false;
    const root = ensureUiBuilt();
    if (!root) return false;
    if (root.parentNode !== document.body) document.body.appendChild(root);
    if (cachedPortalEl && cachedPortalEl.parentNode !== document.body) document.body.appendChild(cachedPortalEl);
    if (!opts?.fromAuto) userToggledWorkspace = true;
    Z.uiState.workspaceOpen = true;
    root.classList.remove('ais-re-hidden');
    if (Z.db?.store?.ready) root.classList.remove('zs-boot-pending');
    cachedPortalEl?.classList?.remove('ais-re-hidden');
    if (cachedLauncherEl) cachedLauncherEl.classList.add('ais-re-hidden');
    Z.themes?.applyThemeAndLayout?.();
    if (Z.db?.store?.ready) {
      freshSessionBootChecked = true;
      ensureFreshSessionOnEnter().catch(() => {});
    }
    uiRefs?.syncCliFooter?.();
    Z.minimap?.updateLayout?.(false);
    Z.perf?.scheduleSyncWindows?.();
    Z.emit('workspace:toggled', { open: true });
    return true;
  }

  function closeWorkspace(opts = {}) {
    if (!opts?.fromAuto) userToggledWorkspace = true;
    Z.uiState.workspaceOpen = false;
    closeTransientPopovers();
    cachedRootEl?.classList?.add('ais-re-hidden');
    cachedPortalEl?.classList?.add('ais-re-hidden');
    ensureLauncherMounted();
    Z.emit('workspace:toggled', { open: false });
    return false;
  }

  function toggleWorkspace() {
    return Z.uiState.workspaceOpen ? closeWorkspace() : openWorkspace();
  }

  function mountUi() {
    if (!document.body) return;
    const root = ensureUiBuilt();
    if (root && root.parentNode !== document.body) document.body.appendChild(root);
    if (cachedPortalEl && cachedPortalEl.parentNode !== document.body) document.body.appendChild(cachedPortalEl);
    const shouldEmitMounted = !uiMountedEmitted;
    if (shouldEmitMounted) {
      uiMountedEmitted = true;
      Z.themes?.applyThemeAndLayout?.();
      renderAll();
    }
    ensureLauncherMounted();
    installLauncherObserver();
    const nativeShell = hasNativeShellContainer();
    const bootSnap = Z.themes?.loadBootPrefsSync?.() || null;
    if (!nativeShell || (bootSnap?.autoOpenWorkspace && isPlaygroundRoute())) {
      openWorkspace({ fromAuto: true });
    } else {
      Z.uiState.workspaceOpen = false;
      cachedRootEl?.classList?.add('ais-re-hidden');
      cachedPortalEl?.classList?.add('ais-re-hidden');
      cachedLauncherEl?.classList?.remove('ais-re-hidden');
    }
    if (shouldEmitMounted) {
      Z.emit('ui:mounted');
    }
  }

  if (typeof Z.registerSelectionProvider === 'function') {
    Z.registerSelectionProvider(({ selectedText, chatId, turnId, closePopover }) => {
      if (!isFeatEnabled('enableBookmarkSelectionPopup') || !turnId || !chatId) return null;
      const snap = captureSelectionBookmarkMeta();
      const bmPayload = snap || {
        chatId,
        chatTitle: Z.db?.getActiveChat?.()?.title || 'Untitled',
        msgId: turnId,
        turnRole: (Z.db?.getActiveMessages?.() || []).find((x) => x?.id === turnId)?.role || 'model',
        abSide: (Z.db?.getActiveMessages?.() || []).find((x) => x?.id === turnId)?.abSide || '',
        inThought: false,
        quote: String(selectedText || '').trim(),
        occurrenceIdx: 0,
      };
      return h('div', { style: 'display:flex;align-items:center;gap:6px;margin-top:4px;padding-top:4px;border-top:1px solid var(--ais-border-soft, rgba(255,255,255,0.1));' },
        h('button', {
          type: 'button', className: 'zs-pill-btn', style: 'flex:1 1 auto;justify-content:center;',
          title: 'Save highlighted text to Bookmarks',
          onMousedown: (e) => e.preventDefault(),
          onClick: () => { Z.db?.addBookmark?.(bmPayload); closePopover?.(); Z.io?.showToast?.('Added to Bookmarks'); },
        }, makeSvg(ICONS.bookmark, 13), 'Bookmark')
      );
    });
  }

  Z.on('popovers:closeOthers', (who) => {
    if (who !== 'moveMenu') closeMoveMenu();
    if (who !== 'driveSync') uiRefs?.closeDriveSyncMenu?.();
    if (who !== 'bookmarks') uiRefs?.closeBookmarksPop?.();
    if (who !== 'snippets') uiRefs?.closeSnippetsPop?.();
  });
  Z.on('folders:changed', ({ kind } = {}) => {
    if (!kind || kind === 'chat' || kind === 'all') renderChatsList();
    if (!kind || kind === 'prompt' || kind === 'all') renderPromptsList();
  });
  Z.on('bookmarks:changed', () => { uiRefs?.syncBookmarkBadgeUi?.(); if (Z.uiState.bookmarksOpen) uiRefs?.renderBookmarksPopover?.(); });
  Z.on('snippets:changed', () => { uiRefs?.syncSnippetsBadgeUi?.(); if (Z.uiState.snippetsOpen) uiRefs?.renderSnippetsPopover?.(); });
  Z.on('db:ready', () => {
    uiRefs?.syncFeatureVisibility?.();
    uiRefs?.syncBookmarkBadgeUi?.();
    uiRefs?.syncSnippetsBadgeUi?.();
    uiRefs?.syncSettingsTab?.();
    uiRefs?.syncPromptsEditor?.();
    Z.themes?.applyThemeAndLayout?.();
    renderAll();
    if (!userToggledWorkspace && !Z.uiState.workspaceOpen && hasNativeShellContainer() && Z.db?.store?.prefs?.autoOpenWorkspace && isPlaygroundRoute()) {
      openWorkspace({ fromAuto: true });
    } else if (Z.uiState.workspaceOpen && !freshSessionBootChecked) {
      freshSessionBootChecked = true;
      ensureFreshSessionOnEnter().catch(() => {});
    }
  });
  Z.on('features:changed', ({ key } = {}) => {
    uiRefs?.syncFeatureVisibility?.();
    if (!key || key === 'enableBookmarks') renderChatMessages();
    if (Z.uiState.activeTab === 'settings') uiRefs?.syncSettingsTab?.();
  });
  Z.on('settingsExtensions:added', () => {
    if (Z.uiState.activeTab === 'settings') uiRefs?.syncSettingsTab?.();
  });
  Z.on('chats:indexed', () => { renderChatsList(); });
  Z.on('media:changed', () => C.renderComposerAttachments?.());
  Z.on('sync:chats', (msgId) => {
    renderChatsList();
    if (msgId && msgId === Z.db.store.prefs.activeChatId && !Z.rpc?.isChatGenerating?.(msgId) && !Z.uiState.editingTurnId) {
      Z.db.loadChatBody(msgId, true).then(() => { renderChatMessages(); renderStatus(); }).catch(() => {});
      return;
    }
    renderStatus();
  });
  Z.on('db:remote-claim', () => renderChatsList());
  Z.on('sync:prompts', () => { renderPromptsList(); uiRefs?.syncPromptsEditor?.(); renderStatus(); });
  Z.on('ui:renderAll', () => { C.closeContextManagerModal?.(); renderAll(); });
  Z.on('chat:render', () => { renderChatMessages(); updateComposerButtons(); });
  Z.on('models:loaded', () => { renderModelSelect(); renderStatus(); });
  Z.on('rpc:status', renderStatus);
  Z.on('rpc:generating', () => { updateComposerButtons(); renderChatsList(); });

  Z.ui = {
    mountUi,
    ensureLauncherMounted,
    openWorkspace,
    closeWorkspace,
    toggleWorkspace,
    openCliPicker,
    openExportPicker,
    closeSlashPop: () => uiRefs?.closeSlashPop?.(),
    isSlashPopOpen: () => Boolean(uiRefs?.isSlashPopOpen?.()),
    syncPromptFromLocalFile,
    unlinkPromptLocalFile,
    switchTab: (t) => uiRefs?.switchTab?.(t),
    cycleTab: (d) => uiRefs?.cycleTab?.(d),
    setSessionsSource: (s) => uiRefs?.setSessionsSource?.(s),
    runSlashCommand: (cmd) => uiRefs?.runSlashCommand?.(cmd),
    runReadyProbe: () => uiRefs?.runReadyProbe?.(),
    ensureFreshSessionOnEnter,
    startFreshSession,
    commitActiveTitle: (silent = true) => uiRefs?.commitTopTitle?.(silent),
    isPlaygroundRoute,
    createNewChatHelper,
    renderAll,
    renderStatus,
    renderChatsList,
    syncDriveSyncBtn: () => uiRefs?.syncDriveSyncBtn?.(),
    renderPromptsList,
    renderChatMessages,
    renderModelSelect,
    renderThinkingLevelSelect,
    openSettingsModal,
    closeSettingsModal,
    renderStudioPopover,
    renderComposerAttachments: (...a) => C.renderComposerAttachments?.(...a),
    handleComposerFiles: (...a) => C.handleComposerFiles?.(...a),
    maybeHandleLargeComposerPaste: (...a) => C.maybeHandleLargeComposerPaste?.(...a),
    openImageLightbox: (...a) => C.openImageLightbox?.(...a),
    openTextAttachmentModal: (...a) => C.openTextAttachmentModal?.(...a),
    openStorageManagerModal: (...a) => C.openStorageManagerModal?.(...a),
    openDriveSplitSettingsModal: (...a) => C.openDriveSplitSettingsModal?.(...a),
    openOpticalPdfModal: (...a) => C.openOpticalPdfModal?.(...a),
    openContextManagerModal: (...a) => C.openContextManagerModal?.(...a),
    closeContextManagerModal: (...a) => C.closeContextManagerModal?.(...a),
    refreshContextManagerIfOpen: (...a) => C.refreshContextManagerIfOpen?.(...a),
    downloadAttachmentObj: (...a) => C.downloadAttachmentObj?.(...a),
    formatStorageBytes: (...a) => C.formatStorageBytes?.(...a),
    updateComposerButtons,
    syncBottomToggles,
    saveActiveDraft,
    flushActiveDraft,
    syncComposerDraftForActiveChat,
    jumpToBottom,
    syncJumpBottomBtn,
    stepTurnNavigation,
    jumpToTurnById,
    jumpToBookmark,
    toggleTurnBookmark,
    openSearchResult,
    reapplyActiveFindOnNode,
    clearActiveFind,
  };

  if (document.body) {
    mountUi();
  } else {
    document.addEventListener('DOMContentLoaded', mountUi, { once: true });
    const bodyMo = new MutationObserver(() => {
      if (document.body) { mountUi(); bodyMo.disconnect(); }
    });
    bodyMo.observe(document.documentElement || document, { childList: true, subtree: true });
  }
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07d_cli_shell_ui.js <<<<<<<<<<<<<<<<<<<<
