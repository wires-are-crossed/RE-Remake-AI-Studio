// >>>>>>>>>>>>>>>>>>>> MODULE: 07d_cli_sessions_tab.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07D: CLI SESSIONS TAB & EMPTY-SESSION LIFECYCLE === */
(() => {
  'use strict';
  try { if (window.top !== window.self) return; } catch (_) { return; }

  const Z = window.__aisZero;
  const C = Z?.uiCtrl;
  if (!Z || !C || !Z.registerModule('07d_cli_sessions_tab', { name: 'CLI Sessions Tab & Lifecycle' })) return;

  const { h } = Z.dom;
  const {
    createNewChatHelper,
    deleteChatInteractive,
    renderChatsList,
    flushActiveDraft,
    renderAll,
  } = C;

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
      ? String(Z.uiRefs?.composerTa?.value || store.drafts?.get?.(c.id) || '').trim()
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
        const activeDraft = String(Z.uiRefs?.composerTa?.value || store.drafts?.get?.(active.id) || '').trim();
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

  function buildSessionsTab(uiCtx) {
    const {
      store,
      CLI_SOURCES,
      CLI_SOURCE_LABELS,
      formatRelativeTime,
      makeKbBtn,
      openExportPicker,
      switchTab,
      cycleTab,
    } = uiCtx;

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

    const handleKeydown = (e) => {
      const k = String(e.key || '');
      if (k === '/') { e.preventDefault(); sSearchRow.classList.add('open'); sSearchInput.focus?.(); return true; }
      if (k === 'ArrowDown') { e.preventDefault(); if (sessionsVisibleRows.length) { sessionsSelectedIdx = (sessionsSelectedIdx + 1) % sessionsVisibleRows.length; renderSessionsTable({ scrollIntoView: true }); } return true; }
      if (k === 'ArrowUp') { e.preventDefault(); if (sessionsVisibleRows.length) { sessionsSelectedIdx = (sessionsSelectedIdx - 1 + sessionsVisibleRows.length) % sessionsVisibleRows.length; renderSessionsTable({ scrollIntoView: true }); } return true; }
      if (k === 'Enter') { e.preventDefault(); activateSelectedSession(); return true; }
      if (k === 'ArrowRight') { e.preventDefault(); const idx = CLI_SOURCES.indexOf(sessionsSource); setSessionsSource(CLI_SOURCES[(idx + 1) % CLI_SOURCES.length]); return true; }
      if (k === 'ArrowLeft') { e.preventDefault(); const idx = CLI_SOURCES.indexOf(sessionsSource); setSessionsSource(CLI_SOURCES[(idx - 1 + CLI_SOURCES.length) % CLI_SOURCES.length]); return true; }
      if (k.toLowerCase() === 'n') {
        e.preventDefault();
        startFreshSession().then((res) => {
          switchTab('current');
          if (res?.reused === 'active') Z.io?.showToast?.('Already in a fresh empty session');
        });
        return true;
      }
      if (k.toLowerCase() === 'r') { const row = sessionsVisibleRows[sessionsSelectedIdx]; if (row?.kind === 'local') { e.preventDefault(); sessionsRenamingId = row.item.id; renderSessionsTable(); } return true; }
      if (k.toLowerCase() === 'd') { const row = sessionsVisibleRows[sessionsSelectedIdx]; if (row?.kind === 'local') { e.preventDefault(); deleteChatInteractive(row.item, false).then(() => renderSessionsTable()); } return true; }
      if (k.toLowerCase() === 'p') { const row = sessionsVisibleRows[sessionsSelectedIdx]; if (row?.kind === 'local') { e.preventDefault(); Z.db?.toggleItemStar?.('chat', row.item.id); renderSessionsTable(); } return true; }
      if (k.toLowerCase() === 'u') {
        const row = sessionsVisibleRows[sessionsSelectedIdx];
        if (row) {
          e.preventDefault();
          if (row.kind === 'drive') Z.io?.pullDrivePromptById?.(row.item.id).then(() => renderSessionsTable());
          else Z.io?.pushChatToDrive?.(row.item.id).then(() => renderSessionsTable());
        }
        return true;
      }
      if (k.toLowerCase() === 'e') {
        const row = sessionsVisibleRows[sessionsSelectedIdx];
        if (row) {
          e.preventDefault();
          if (row.kind === 'local') openExportPicker(row.item);
          else Z.io?.showToast?.('Pull Drive session locally before exporting');
        }
        return true;
      }
      return false;
    };

    return {
      panel: panelSessions,
      setSource: setSessionsSource,
      render: renderSessionsTable,
      onActivate: () => {
        renderSessionsTable({ syncActive: true });
        requestAnimationFrame(() => panelSessions.focus?.());
      },
      handleKeydown,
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
  C._cliTabs.sessions = {
    build: buildSessionsTab,
    startFreshSession,
    ensureFreshSessionOnEnter,
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07d_cli_sessions_tab.js <<<<<<<<<<<<<<<<<<<<
