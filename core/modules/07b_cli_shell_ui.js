// >>>>>>>>>>>>>>>>>>>> MODULE: 07b_cli_shell_ui.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07B: CLI SHELL UI & MODE SWITCHER === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  const C = Z?.uiCtrl;
  if (!Z || !C || !Z.registerModule('07b_cli_shell_ui', { name: 'CLI Shell UI & Mode Switcher' })) return;

  const { h, makeSvg, ICONS, autoResize, uid, fmtTime } = Z.dom;
  const {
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
    hidePreviewNow,
    renderStatus,
    updateComposerButtons,
    renderThinkingLevelSelect,
    syncToolsUi,
    renderModelSelect,
    closeMoveMenu,
    createNewChatHelper,
    createNewPromptHelper,
    bindListRootDropHandlers,
    renderChatsList,
    openSnippetEditorModal,
    formatStorageBytes,
    downloadAttachmentObj,
    openImageLightbox,
    openTextAttachmentModal,
    openStorageManagerModal,
    openDriveSplitSettingsModal,
    openOpticalPdfModal,
    renderComposerAttachments,
    maybeHandleLargeComposerPaste,
    handleComposerFiles,
    renderPromptsList,
    renderChatMessages,
    closeContextManagerModal,
    refreshContextManagerIfOpen,
    jumpToTurnById,
    notifyUndecidedDualPair,
    openContextManagerModal,
    closeSettingsModal,
    renderStudioPopover,
    openSettingsModal,
    buildWorkspaceOptionsSection,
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

  function mountUi() {
    if (!document.body) return;
    const root = ensureUiBuilt();
    if (root && root.parentNode !== document.body) document.body.appendChild(root);
    if (cachedPortalEl && cachedPortalEl.parentNode !== document.body) document.body.appendChild(cachedPortalEl);
    if (!uiMountedEmitted) {
      uiMountedEmitted = true;
      Z.themes?.applyThemeAndLayout?.();
      renderAll();
      Z.emit('ui:mounted');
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
  }

  function ensureUiBuilt() {
    if (uiBuilt && cachedRootEl) return cachedRootEl;
    if (!document.body) return null;
    Z.themes?.injectBaseStyles?.();

    const store = Z.db.store;

    let cancelTopEsc = false;
    let titleWrap = null;
    const syncTopTitleUi = () => {
      if (!titleWrap) return;
      const c = Z.db.getActiveChat();
      const dirty = Boolean(c && titleInput.value.trim() !== (c.title || ''));
      titleWrap.classList.toggle('is-dirty', dirty);
      titleInput.title = c?.title || titleInput.value || '';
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
      placeholder: 'Chat title...',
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
      title: 'Save chat name',
      onMousedown: (e) => { e.preventDefault(); e.stopPropagation(); },
      onClick: async (e) => {
        e.stopPropagation();
        await commitTopTitle(false);
      },
    }, makeSvg(ICONS.check, 15));
    titleWrap = h('div', { className: 'zs-title-wrap' }, titleInput, titleSaveBtn);

    const hdrTokBtn = h('button', {
      type: 'button',
      className: 'zs-hdr-tok-pill',
      title: 'Exact context token count — click to open Context Manager',
      textContent: '... tok',
      onClick: () => openContextManagerModal(false),
    });

    let bmScope = 'all'; // 'all' | 'chat'
    let bmFilterQuery = '';
    const bmBadgeEl = h('span', { className: 'zs-bm-badge' });
    const bmIconEl = makeSvg(ICONS.bookmarkOutline, 18);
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
        const cTitle = store.chats.find(c => c.id === bm.chatId)?.title || bm.chatTitle || '';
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
        const liveChat = store.chats.find(c => c.id === bm.chatId);
        const liveTitle = liveChat?.title || bm.chatTitle || 'Deleted chat';
        const roleLabel = bm.turnRole === 'user'
          ? 'User'
          : `Model${bm.abSide ? ' ' + bm.abSide : ''}`;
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
      className: 'zs-icon-btn zs-bm-btn',
      title: 'Bookmarks — saved quotes & messages',
      'aria-label': 'Bookmarks',
      onClick: (e) => {
        e.stopPropagation();
        hidePreviewNow();
        document.querySelector('.zs-mm-tip')?.classList.remove('visible');
        const nextOpen = !Z.uiState.bookmarksOpen;
        if (nextOpen) {
          Z.emit('popovers:closeOthers', 'bookmarks');
          closeSettingsModal();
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
    bmScopeAllBtn = h('button', {
      type: 'button',
      className: 'zs-bm-scope-btn active',
      textContent: 'All chats',
      onClick: () => { bmScope = 'all'; renderBookmarksPopover(); },
    });
    bmScopeChatBtn = h('button', {
      type: 'button',
      className: 'zs-bm-scope-btn',
      textContent: 'This chat',
      onClick: () => { bmScope = 'chat'; renderBookmarksPopover(); },
    });
    bmSearchInput = h('input', {
      className: 'zs-input',
      placeholder: 'Search bookmarks...',
      onInput: (e) => {
        bmFilterQuery = e.target.value || '';
        renderBookmarksPopover();
      },
      onKeydown: (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          closeBookmarksPop();
        }
      },
    });
    bmListBox = h('div', { className: 'zs-bm-list' });
    bookmarksPop = h('div', { className: 'zs-bm-pop', onClick: (e) => e.stopPropagation() },
      h('div', { className: 'zs-bm-head' },
        bmHeadTitleEl,
        h('div', { className: 'zs-bm-scope-tabs' }, bmScopeAllBtn, bmScopeChatBtn)
      ),
      bmSearchInput,
      bmListBox
    );
    syncBookmarkBadgeUi();

    const refreshActiveFindAfterOptChange = () => {
      const qCur = Z.uiState.chatFilter.trim();
      if (qCur.length < 2) {
        clearActiveFind(true);
        return;
      }
      const af = Z.uiState.activeFind;
      const activeId = store.prefs.activeChatId;
      if (af && activeId && af.chatId === activeId) {
        openSearchResult(activeId, af.flatHits?.[af.currentIdx]?.msgId || null, 0, Boolean(af.flatHits?.[af.currentIdx]?.inThought));
      }
    };

    const searchMinHint = h('span', { className: 'zs-search-min-hint', textContent: '2+ chars' });
    const searchClearBtn = h('button', {
      type: 'button',
      className: 'zs-search-clear',
      title: 'Clear search & highlights',
      textContent: '×',
      onClick: () => {
        chatsSearch.value = '';
        Z.uiState.chatFilter = '';
        Z.uiState.chatSearchExpandedChats?.clear?.();
        searchClearBtn.classList.remove('visible');
        searchMinHint.classList.remove('visible');
        clearActiveFind(true);
        renderChatsList();
      },
    });
    const exactMatchCb = h('input', {
      type: 'checkbox',
      checked: store.prefs?.chatSearchExact !== false,
      onChange: (e) => {
        store.prefs.chatSearchExact = Boolean(e.target.checked);
        Z.db.markPrefsDirty(true);
        renderChatsList();
        refreshActiveFindAfterOptChange();
      },
    });
    const caseSearchBtn = h('button', {
      type: 'button',
      className: 'zs-search-case-btn' + (store.prefs?.chatSearchCase ? ' active' : ''),
      title: 'Case sensitive search',
      textContent: 'Aa',
      onClick: () => {
        store.prefs.chatSearchCase = !Boolean(store.prefs.chatSearchCase);
        caseSearchBtn.classList.toggle('active', Boolean(store.prefs.chatSearchCase));
        Z.db.markPrefsDirty(true);
        renderChatsList();
        refreshActiveFindAfterOptChange();
      },
    });
    const chatsSearch = h('input', {
      className: 'zs-input',
      placeholder: 'Search chats (2+ chars)...',
      onFocus: () => {
        if ((Z.uiState.chatFilter || '').trim().length >= 2) Z.db.warmAllChatBodies?.();
      },
      onInput: (e) => {
        const val = e.target.value;
        const qTrim = val.trim();
        Z.uiState.chatFilter = val;
        searchClearBtn.classList.toggle('visible', Boolean(val));
        searchMinHint.classList.toggle('visible', qTrim.length === 1);
        if (qTrim.length < 2) {
          clearActiveFind(true);
        } else {
          Z.db.warmAllChatBodies?.();
        }
        renderChatsList();
      },
      onKeydown: (e) => {
        if (e.key === 'Enter') {
          const qCur = Z.uiState.chatFilter.trim();
          if (qCur.length < 2) return;
          e.preventDefault();
          const activeId = store.prefs.activeChatId;
          if (Z.uiState.activeFind?.chatId === activeId && Z.uiState.activeFind?.query === qCur && Z.uiState.activeFind.flatHits?.length) {
            stepToActiveFindHit(Z.uiState.activeFind.currentIdx + (e.shiftKey ? -1 : 1));
          } else if (activeId) {
            const activeChat = store.chats.find(c => c.id === activeId);
            const ex = store.prefs?.chatSearchExact !== false;
            const cs = Boolean(store.prefs?.chatSearchCase);
            const mActive = activeChat ? Z.db.findChatMatch(activeChat, qCur, { exact: ex, caseSensitive: cs }) : null;
            if (mActive?.hits?.length) {
              openSearchResult(activeId, mActive.hits[0].msgId, 0, Boolean(mActive.hits[0].inThought));
            } else {
              const firstMatched = store.chats.find(c => Z.db.findChatMatch(c, qCur, { exact: ex, caseSensitive: cs }).matched);
              if (firstMatched) openSearchResult(firstMatched.id, null, 0, false);
            }
          }
        } else if (e.key === 'Escape' && chatsSearch.value) {
          e.stopPropagation();
          searchClearBtn.click();
        }
      },
    });
    const searchWrapEl = h('div', { className: 'zs-search-wrap' },
      h('div', { className: 'zs-search-input-wrap' }, chatsSearch, searchClearBtn),
      h('div', { className: 'zs-search-opts' },
        h('label', { className: 'zs-search-exact-lbl', title: 'Match whole words / exact phrases instead of substrings' },
          exactMatchCb,
          h('span', { textContent: 'Exact match' })
        ),
        searchMinHint,
        caseSearchBtn
      )
    );
    const chatsListBox = h('div', { className: 'zs-side-scroll' });
    chatsListBox.addEventListener('scroll', () => { hidePreviewNow(); closeMoveMenu(); }, { passive: true });
    bindListRootDropHandlers(chatsListBox, 'chat');

    let leftOverflowMenuEl = null;
    const closeLeftOverflowMenu = () => {
      if (leftOverflowMenuEl) {
        leftOverflowMenuEl.remove();
        leftOverflowMenuEl = null;
      }
    };
    const leftMenuBtn = h('button', {
      type: 'button',
      className: 'zs-icon-sm-btn',
      title: 'More chat actions',
      'aria-label': 'More chat actions',
      onClick: (e) => {
        e.stopPropagation();
        if (leftOverflowMenuEl) {
          closeLeftOverflowMenu();
          return;
        }
        Z.emit('popovers:closeOthers', 'leftMenu');
        const makeMenuItem = (icon, label, fn) => h('button', {
          type: 'button',
          className: 'zs-move-item',
          onClick: async (ev) => {
            ev.stopPropagation();
            closeLeftOverflowMenu();
            await fn();
          },
        }, makeSvg(icon, 14), h('span', { className: 'zs-move-item-txt', textContent: label }));
        const menu = h('div', { className: 'zs-move-menu', onClick: (ev) => ev.stopPropagation() });
        const nativeDriveId = Z.io?.getCurrentNativeDrivePromptId?.() || null;
        if (nativeDriveId) {
          menu.appendChild(makeMenuItem(ICONS.download, 'Pull Current AI Studio Chat', () => Z.io?.pullDrivePromptById?.(nativeDriveId)));
          menu.appendChild(h('div', { className: 'zs-move-sep' }));
        }
        menu.append(
          makeMenuItem(ICONS.folderPlus, 'New Folder', async () => {
            await Z.db.initDb();
            const fld = Z.db.addFolder('chat');
            C.state.renamingFolderKey = `chat:${fld.id}`;
            C.state.confirmingDeleteFolderKey = null;
            renderChatsList();
          }),
          makeMenuItem(ICONS.upload, 'Import Chats', () => {
            if (Z.io?.openChatImportModal) Z.io.openChatImportModal();
            else Z.io?.pickChatImportFiles?.();
          }),
          makeMenuItem(ICONS.download, 'Export All ZIP', () => Z.io?.exportAllChatsZip?.()),
          makeMenuItem(ICONS.pdf, 'Optical Chat-to-PDF', () => openOpticalPdfModal(null))
        );
        const rect = leftMenuBtn.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.round(rect.left - 140))}px`;
        menu.style.top = `${Math.round(rect.bottom + 4)}px`;
        (cachedPortalEl || document.getElementById('__zero_root') || document.body).appendChild(menu);
        leftOverflowMenuEl = menu;
      },
    }, makeSvg(ICONS.moreVert, 16));

    let driveSyncMenuEl = null;
    const closeDriveSyncMenu = () => {
      if (driveSyncMenuEl) {
        driveSyncMenuEl.remove();
        driveSyncMenuEl = null;
      }
    };
    const driveSyncBtn = h('button', {
      type: 'button',
      className: 'ais-re-tb-btn',
      title: 'Sync session with Google AI Studio Drive',
      'aria-label': 'AI Studio Drive sync',
      onClick: (e) => {
        e.stopPropagation();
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
              makeItem(ICONS.close, 'Unlink Drive ID', () => Z.io?.unlinkChatDrive?.(activeChat.id), 'color:var(--ais-muted,#8c8c8c);')
            );
          } else {
            menu.append(
              makeItem(ICONS.drive, 'Save to AI Studio Drive', () => Z.io?.pushChatToDrive?.(activeChat.id))
            );
          }
          menu.append(h('div', { className: 'zs-move-sep' }));
        }
        if (nativeDriveId) {
          menu.append(makeItem(ICONS.download, 'Pull Current AI Studio Chat', () => Z.io?.pullDrivePromptById?.(nativeDriveId)));
        }
        menu.append(makeItem(ICONS.folderOpen, 'Browse Google Drive Chats...', () => Z.io?.openChatImportModal?.()));

        const rect = driveSyncBtn.getBoundingClientRect();
        const mw = 232;
        menu.style.left = `${Math.max(8, Math.min(window.innerWidth - mw - 8, Math.round(rect.right - mw)))}px`;
        menu.style.top = `${Math.round(rect.bottom + 6)}px`;
        (cachedPortalEl || document.getElementById('__zero_root') || document.body).appendChild(menu);
        driveSyncMenuEl = menu;
      },
    }, makeSvg(ICONS.drive, 17));
    const syncDriveSyncBtn = () => {
      const linked = Boolean(Z.db.getActiveChat()?.linkedDriveId);
      driveSyncBtn.classList.toggle('is-linked', linked);
      driveSyncBtn.title = linked
        ? 'Linked to Google AI Studio Drive (click to sync)'
        : 'Sync session with Google AI Studio Drive';
    };

    const newLocalChatBtn = h('button', {
      type: 'button',
      className: 'ais-re-tb-btn',
      title: 'New local chat',
      'aria-label': 'New local chat',
      onClick: (e) => {
        e.stopPropagation();
        createNewChatHelper(null);
      },
    }, makeSvg(ICONS.add, 18));
    const reopenRightBtn = h('button', {
      type: 'button',
      className: 'ais-re-tb-btn',
      title: 'Open Run settings',
      'aria-label': 'Open Run settings',
      style: 'display:none;',
      onClick: (e) => {
        e.stopPropagation();
        store.prefs.rightCollapsed = false;
        Z.db.markPrefsDirty(true);
        uiRefs?.rightSide?.classList?.remove('collapsed');
        syncPanelReopenBtns();
      },
    }, makeSvg(ICONS.tune, 18));
    const reopenNavBtn = h('button', {
      type: 'button',
      className: 'ais-re-tb-btn',
      title: 'Show sidebar',
      'aria-label': 'Show sidebar',
      style: 'display:none;',
      onClick: (e) => {
        e.stopPropagation();
        store.prefs.leftCollapsed = false;
        Z.db.markPrefsDirty(true);
        uiRefs?.leftSide?.classList?.remove('collapsed');
        syncPanelReopenBtns();
      },
    }, makeSvg(ICONS.menu, 18));
    const syncPanelReopenBtns = () => {
      reopenRightBtn.style.display = store.prefs.rightCollapsed ? '' : 'none';
      reopenNavBtn.style.display = store.prefs.leftCollapsed ? '' : 'none';
    };

    const exitBarEl = h('div', { className: 'ais-re-exit-bar' },
      h('button', {
        type: 'button',
        className: 'ais-re-exit-btn',
        title: 'Return to Google AI Studio (Alt+Shift+R)',
        'aria-label': 'Back to AI Studio',
        textContent: '\u2190 AI Studio',
        onClick: (e) => {
          e.stopPropagation();
          closeWorkspace();
        },
      }),
      h('button', {
        type: 'button',
        className: 'ais-re-tb-btn',
        title: 'Hide sidebar',
        'aria-label': 'Hide sidebar',
        onClick: (e) => {
          e.stopPropagation();
          store.prefs.leftCollapsed = true;
          Z.db.markPrefsDirty(true);
          leftSide.classList.add('collapsed');
          syncPanelReopenBtns();
        },
      }, makeSvg(ICONS.menu, 16))
    );

    const leftSide = h('aside', {
      id: '__zero_left_rail',
      className: 'ais-re-left-rail zs-side-left',
      'aria-label': 'Local chats',
    },
      exitBarEl,
      h('div', { className: 'ais-re-left-actions-row' },
        h('button', {
          type: 'button',
          className: 'zs-pill-btn ais-re-left-new-btn',
          onClick: () => createNewChatHelper(null),
        }, makeSvg(ICONS.add, 15), 'New chat'),
        leftMenuBtn
      ),
      searchWrapEl,
      chatsListBox
    );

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

    const composerTa = h('textarea', {
      id: '__zero_composer_ta',
      className: 'zs-composer-ta',
      rows: 1,
      placeholder: 'Type a message (Enter — send, Shift+Enter — newline)...',
      onInput: (e) => {
        autoResize(e.target, 18, 210);
        saveActiveDraft(e.target.value, false);
        Z.tokens?.scheduleDraftTokenRefresh?.();
      },
      onKeydown: (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          Z.rpc?.runGeneration?.(null);
        }
      },
    });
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
      if (!rawText) {
        Z.io?.showToast?.('Snippet is empty');
        return false;
      }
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
      if (res && Number.isFinite(res.caret)) {
        savedComposerSel = { start: res.caret, end: res.caret };
      }
      if (composerTa.dataset?.zsVcActive !== '1') autoResize(composerTa, 18, 210);
      return true;
    };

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
      if (refocusComposer) {
        try { composerTa?.focus?.({ preventScroll: true }); } catch (_) {}
      }
    };

    const renderSnippetsPopover = () => {
      if (!snippetsPop || !snipListBox) return;
      const all = Z.db?.getSnippets?.() || [];
      const q = (Z.uiState.snippetFilter || '').trim();
      const qLow = q.toLowerCase();
      if (snipHeadTitleEl) snipHeadTitleEl.textContent = `Quick snippets (${all.length})`;

      const matched = [];
      for (const sn of all) {
        const m = findPromptMatch(sn, q);
        if (m.matched) matched.push({ sn, m });
      }

      if (!matched.length) {
        snipListBox.replaceChildren(h('div', {
          className: 'zs-bm-empty',
          textContent: all.length
            ? 'No snippets match your search.'
            : 'No saved snippets yet.\nClick "+ New" to save a reusable idea or template for instant insertion.',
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
        if (q && m.bodyStart >= 0) {
          appendMarkedSnippet(prevEl, m.rawText, m.bodyStart, m.bodyLen, 26);
        } else {
          const cleanPrev = String(sn.text || '').replace(/\s+/g, ' ').trim();
          prevEl.textContent = cleanPrev ? cleanPrev.slice(0, 220) : '(empty)';
        }

        return h('div', {
          className: 'zs-snip-card' + (isConfirmDel ? ' confirming-del' : ''),
          title: 'Click — insert at cursor · Shift+Click — insert and keep menu open',
          onMousedown: (e) => {
            if (!e.target?.closest?.('.zs-nav-act')) e.preventDefault();
          },
          onClick: (e) => {
            if (C.state.confirmingDeleteSnippetId === sn.id) {
              C.state.confirmingDeleteSnippetId = null;
              renderSnippetsPopover();
              return;
            }
            const keepOpen = e.shiftKey;
            insertSnippetIntoComposer(sn);
            if (!keepOpen) closeSnippetsPop(true);
          },
        },
          h('div', { className: 'zs-snip-card-top' },
            titleEl,
            h('div', { className: 'zs-snip-trail' },
              h('span', { className: 'zs-snip-len', textContent: lenLabel }),
              isConfirmDel
                ? h('div', { className: 'zs-nav-actions is-confirming' },
                    h('button', {
                      type: 'button',
                      className: 'zs-nav-act confirm-del',
                      title: 'Confirm delete snippet',
                      onClick: (e) => {
                        e.stopPropagation();
                        C.state.confirmingDeleteSnippetId = null;
                        Z.db?.deleteSnippet?.(sn.id);
                      },
                    }, makeSvg(ICONS.trash, 14)),
                    h('button', {
                      type: 'button',
                      className: 'zs-nav-act cancel-del',
                      title: 'Cancel',
                      onClick: (e) => {
                        e.stopPropagation();
                        C.state.confirmingDeleteSnippetId = null;
                        renderSnippetsPopover();
                      },
                    }, makeSvg(ICONS.close, 14))
                  )
                : h('div', { className: 'zs-nav-actions' },
                    h('button', {
                      type: 'button',
                      className: 'zs-nav-act',
                      title: 'Duplicate snippet',
                      onClick: (e) => {
                        e.stopPropagation();
                        Z.io?.duplicateSnippet?.(sn.id);
                      },
                    }, makeSvg(ICONS.copy, 14)),
                    h('button', {
                      type: 'button',
                      className: 'zs-nav-act',
                      title: 'Edit snippet',
                      onClick: (e) => {
                        e.stopPropagation();
                        C.state.confirmingDeleteSnippetId = null;
                        openSnippetEditorModal(sn, false);
                      },
                    }, makeSvg(ICONS.edit, 14)),
                    h('button', {
                      type: 'button',
                      className: 'zs-nav-act',
                      title: 'Export snippet (.md)',
                      onClick: (e) => {
                        e.stopPropagation();
                        Z.io?.exportSnippetMarkdown?.(sn.id);
                      },
                    }, makeSvg(ICONS.download, 14)),
                    h('button', {
                      type: 'button',
                      className: 'zs-nav-act danger',
                      title: 'Delete snippet',
                      onClick: (e) => {
                        e.stopPropagation();
                        C.state.confirmingDeleteSnippetId = sn.id;
                        renderSnippetsPopover();
                      },
                    }, makeSvg(ICONS.trash, 14))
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
      title: 'Quick snippets & saved ideas — insert at cursor',
      'aria-label': 'Quick snippets',
      onMousedown: (e) => {
        e.preventDefault();
        captureComposerSelection();
      },
      onClick: (e) => {
        e.stopPropagation();
        hidePreviewNow();
        document.querySelector('.zs-mm-tip')?.classList.remove('visible');
        const nextOpen = !Z.uiState.snippetsOpen;
        if (nextOpen) {
          Z.emit('popovers:closeOthers', 'snippets');
          closeSettingsModal();
          Z.uiState.snippetsOpen = true;
          snippetsBtn.classList.add('is-active');
          renderSnippetsPopover();
          if (snippetsPop) {
            const rect = snippetsBtn.getBoundingClientRect();
            const rightPx = Math.max(12, Math.round(window.innerWidth - rect.right));
            const bottomPx = Math.max(58, Math.round(window.innerHeight - rect.top + 8));
            snippetsPop.style.right = `${rightPx}px`;
            snippetsPop.style.bottom = `${bottomPx}px`;
            snippetsPop.classList.add('open');
            requestAnimationFrame(() => snipSearchInput?.focus?.());
          }
        } else {
          closeSnippetsPop(true);
        }
      },
    }, makeSvg(ICONS.bolt, 17), snipBadgeEl);

    snipHeadTitleEl = h('span', { className: 'zs-bm-head-title' }, makeSvg(ICONS.bolt, 15), 'Quick snippets (0)');
    snipSearchInput = h('input', {
      className: 'zs-input',
      placeholder: 'Search snippets & text...',
      value: Z.uiState.snippetFilter || '',
      onInput: (e) => {
        Z.uiState.snippetFilter = e.target.value || '';
        renderSnippetsPopover();
      },
      onKeydown: (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeSnippetsPop(true);
        }
      },
    });
    snipListBox = h('div', { className: 'zs-snip-list' });
    snippetsPop = h('div', { className: 'zs-snip-pop', onClick: (e) => e.stopPropagation() },
      h('div', { className: 'zs-snip-head' },
        snipHeadTitleEl,
        h('div', { className: 'zs-snip-head-acts' },
          h('button', {
            type: 'button',
            className: 'zs-icon-sm-btn',
            title: 'Import snippets (.md / .txt / .zip / .json)',
            onClick: () => (Z.io?.openSnippetImportModal ? Z.io.openSnippetImportModal() : Z.io?.pickSnippetImportFiles?.()),
          }, makeSvg(ICONS.upload, 14)),
          h('button', {
            type: 'button',
            className: 'zs-icon-sm-btn',
            title: 'Export all quick snippets (.zip)',
            onClick: () => Z.io?.exportAllSnippetsZip?.(),
          }, makeSvg(ICONS.download, 14)),
          h('button', {
            type: 'button',
            className: 'zs-pill-btn',
            onClick: async () => {
              await Z.db.initDb();
              openSnippetEditorModal(null, true);
            },
          }, makeSvg(ICONS.add, 14), 'New')
        )
      ),
      snipSearchInput,
      snipListBox,
      h('div', { className: 'zs-snip-foot' },
        h('span', { textContent: 'Click — insert at cursor (Undo: Ctrl+Z)' }),
        h('span', { textContent: 'Shift+Click — keep open' })
      )
    );
    syncSnippetsBadgeUi();

    const dualSendBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn zs-dual-run-btn',
      title: 'Generate 2 parallel responses side-by-side (A | B)',
      onClick: () => Z.rpc?.runDualGeneration?.(null),
    }, makeSvg(ICONS.split, 15), 'x2');
    const sendBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn primary',
      title: 'Run single response (Enter)',
      onClick: () => Z.rpc?.runGeneration?.(null),
    }, makeSvg(ICONS.send, 15), 'Run');
    const stopBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn',
      style: 'display:none; color:#f28b82; border-color:rgba(242,139,130,0.45);',
      onClick: () => Z.rpc?.stopGeneration?.(),
    }, makeSvg(ICONS.stop, 15), 'Stop');
    const errLine = h('span', { className: 'zs-err-line' });

    const collapseCodeBtn = h('button', {
      type: 'button',
      className: 'zs-composer-circle-btn zs-ccode-btn',
      title: 'Collapse or expand all code blocks in this chat',
      'aria-label': 'Toggle collapse all code blocks',
      onClick: () => Z.tokens?.applyCollapseAllCode?.(!store.prefs.collapseAllCode),
    }, makeSvg(ICONS.codeCollapse, 16));

    const hideThoughtsBtn = h('button', {
      type: 'button',
      className: 'zs-composer-circle-btn zs-hthoughts-btn',
      title: 'Exclude all unprotected model thoughts from AI context',
      'aria-label': 'Toggle exclude model thoughts from context',
      onClick: () => Z.tokens?.applyHideThoughtsToggle?.(!store.prefs.hideThoughtsCtx),
    }, makeSvg(ICONS.eye, 16));

    let addingTurnBusy = false;
    const addTurnHelper = async (role) => {
      if (addingTurnBusy) return;
      addingTurnBusy = true;
      try {
        await Z.db.initDb();
        const c = Z.db.getActiveChat();
        if (!c) return;
        const msgs = Z.db.getActiveMessages();
        const draftAtts = Z.db.getDraftAttachments?.(c.id) || [];
        const draftVal = composerTa ? composerTa.value : '';
        const hasPayload = Boolean(draftVal.trim() || draftAtts.length > 0);

        if (hasPayload) {
          if (draftAtts.some(a => a?._uploadPromise)) {
            Z.io?.showToast?.('Finishing Drive upload before adding turn...', 2500);
            for (const a of draftAtts) {
              if (a?._uploadPromise) {
                try { await a._uploadPromise; } catch (_) {}
              }
            }
          }
          const latestVal = composerTa ? composerTa.value : draftVal;
          const latestAtts = (Z.db.getDraftAttachments?.(c.id) || draftAtts).map(a => Z.db.serializeAttachment(a)).filter(Boolean);
          const nm = {
            id: uid('msg'),
            role,
            text: latestVal,
            timestamp: Date.now(),
          };
          if (latestAtts.length) nm.attachments = latestAtts;
          msgs.push(nm);
          c.messageCount = msgs.length;
          c.updatedAt = Date.now();
          Z.db.markChatDirty(c.id);

          if (composerTa) {
            composerTa.value = '';
            if (composerTa.dataset?.zsVcActive === '1' && Z.perf?.setTextareaValue) {
              Z.perf.setTextareaValue(composerTa, '');
            } else {
              Z.dom.autoResize(composerTa, 18, 210);
            }
          }
          Z.db.setChatDraft?.(c.id, '', false);
          Z.db.setDraftAttachments?.(c.id, [], true);
          renderComposerAttachments();
          Z.tokens?.scheduleDraftTokenRefresh?.();
          Z.tokens?.scheduleTokenRefresh?.(true);

          if (Z.turns?.appendTurnCard && uiRefs?.chatCol?.querySelector('.zs-turn')) {
            Z.turns.appendTurnCard(nm);
            renderChatsList();
          } else {
            renderChatMessages();
          }
          requestAnimationFrame(() => {
            if (uiRefs?.scroller) uiRefs.scroller.scrollTop = uiRefs.scroller.scrollHeight;
          });
          return;
        }

        const nm = { id: uid('msg'), role, text: '', timestamp: Date.now() };
        msgs.push(nm);
        c.messageCount = msgs.length;
        c.updatedAt = Date.now();
        Z.uiState.editingTurnId = nm.id;
        Z.db.markChatDirty(c.id);
        if (Z.turns?.appendTurnCard && uiRefs?.chatCol?.querySelector('.zs-turn')) {
          Z.turns.appendTurnCard(nm);
          renderChatsList();
        } else {
          renderChatMessages();
        }
      } finally {
        addingTurnBusy = false;
      }
    };

    const jumpBottomBtn = h('button', {
      type: 'button',
      className: 'zs-jump-bottom-btn',
      title: 'Jump to bottom (Ctrl+Down / Up between turns)',
      'aria-label': 'Jump to bottom',
      onMousedown: (e) => e.preventDefault(),
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        jumpToBottom();
      },
    }, makeSvg(ICONS.arrowDown, 18));

    const attTray = h('div', { className: 'zs-att-tray', style: 'display:none;' });
    const attachInput = h('input', {
      type: 'file',
      multiple: true,
      style: 'display:none;',
      onChange: async (e) => {
        const files = e.target.files;
        if (files?.length) await handleComposerFiles(files);
        e.target.value = '';
      },
    });
    const syncLargePasteBtn = () => {
      const on = store.prefs.autoFileLargePaste !== false;
      largePasteBtn.classList.toggle('is-active', on);
      largePasteBtn.title = on
        ? 'Large paste (>25K chars): auto-convert to local .txt file (click to paste as plain text)'
        : 'Large paste (>25K chars): paste as plain text (click to auto-convert to .txt file)';
    };
    const largePasteBtn = h('button', {
      type: 'button',
      className: 'zs-composer-circle-btn zs-paste-mode-btn',
      textContent: '>25K',
      'aria-label': 'Toggle auto-convert >25K paste to local text file',
      onClick: () => {
        const nextOn = !(store.prefs.autoFileLargePaste !== false);
        store.prefs.autoFileLargePaste = nextOn;
        syncLargePasteBtn();
        Z.db.markPrefsDirty(true);
        Z.io?.showToast?.(nextOn ? 'Paste >25K chars → local .txt file' : 'Paste >25K chars → plain text');
      },
    });
    syncLargePasteBtn();

    const attachBtn = h('button', {
      type: 'button',
      className: 'zs-composer-circle-btn',
      title: 'Attach text files, images, PDFs, audio (.mp3/.flac/.wav), or videos (or drag & drop)',
      'aria-label': 'Attach files',
      onClick: () => attachInput.click(),
    }, makeSvg(ICONS.add, 18));

    const manualTurnsStack = h('div', { className: 'zs-role-add-stack' },
      h('button', { type: 'button', className: 'zs-small-btn', textContent: '+ User', onClick: () => addTurnHelper('user') }),
      h('button', { type: 'button', className: 'zs-small-btn', textContent: '+ Model', onClick: () => addTurnHelper('model') })
    );

    const composerBarEl = h('div', { className: 'zs-composer-bar' },
      errLine,
      h('span', { className: 'zs-grow' }),
      collapseCodeBtn,
      hideThoughtsBtn,
      largePasteBtn,
      attachBtn,
      sendBtn,
      stopBtn
    );

    const mountedComposerProviders = new Set();
    const mountComposerProvider = (provider) => {
      if (typeof provider !== 'function' || mountedComposerProviders.has(provider)) return;
      mountedComposerProviders.add(provider);
      try {
        const res = provider();
        const nodes = Array.isArray(res) ? res.filter(Boolean) : (res ? [res] : []);
        for (const n of nodes) composerBarEl.insertBefore(n, attachBtn);
      } catch (err) {
        console.error('[AISZero:composerAction]', err);
      }
    };
    for (const provider of Z.getComposerActionProviders?.() || []) mountComposerProvider(provider);
    Z.on('composerActions:added', mountComposerProvider);

    const composerBox = h('div', { className: 'zs-composer-box' },
      attTray,
      composerTa,
      attachInput,
      composerBarEl
    );

    let compDragDepth = 0;
    composerBox.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      compDragDepth++;
      composerBox.classList.add('is-file-drag-over');
    });
    composerBox.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      composerBox.classList.add('is-file-drag-over');
    });
    composerBox.addEventListener('dragleave', (e) => {
      compDragDepth = Math.max(0, compDragDepth - 1);
      if (compDragDepth === 0 || !composerBox.contains(e.relatedTarget)) {
        compDragDepth = 0;
        composerBox.classList.remove('is-file-drag-over');
      }
    });
    composerBox.addEventListener('drop', async (e) => {
      compDragDepth = 0;
      composerBox.classList.remove('is-file-drag-over');
      const files = e.dataTransfer?.files;
      if (!files?.length) return;
      e.preventDefault();
      e.stopPropagation();
      await handleComposerFiles(files);
    });
    composerTa.addEventListener('paste', async (e) => {
      const dt = e.clipboardData;
      if (!dt) return;
      const files = [];
      for (const f of Array.from(dt.files || [])) {
        if (f) files.push(f);
      }
      if (!files.length && dt.items) {
        for (const it of Array.from(dt.items)) {
          if (it.kind === 'file') {
            const f = it.getAsFile?.();
            if (f) files.push(f);
          }
        }
      }
      if (files.length) {
        e.preventDefault();
        e.stopPropagation();
        await handleComposerFiles(files);
        return;
      }
      const clip = dt.getData('text/plain');
      if (typeof clip === 'string' && maybeHandleLargeComposerPaste(clip)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);

    const findBarQueryEl = h('span', { className: 'zs-chat-find-q' });
    const findBarCntEl = h('span', { className: 'zs-chat-find-cnt' });
    const findBarPrevBtn = h('button', {
      type: 'button',
      className: 'zs-chat-find-btn',
      title: 'Previous match',
      textContent: '▲',
      onClick: () => {
        if (Z.uiState.activeFind) stepToActiveFindHit(Z.uiState.activeFind.currentIdx - 1);
      },
    });
    const findBarNextBtn = h('button', {
      type: 'button',
      className: 'zs-chat-find-btn',
      title: 'Next match',
      textContent: '▼',
      onClick: () => {
        if (Z.uiState.activeFind) stepToActiveFindHit(Z.uiState.activeFind.currentIdx + 1);
      },
    });
    const findBarCloseBtn = h('button', {
      type: 'button',
      className: 'zs-chat-find-btn',
      title: 'Close highlight bar',
      textContent: '×',
      onClick: () => clearActiveFind(true),
    });
    const findBarEl = h('div', { className: 'zs-chat-find-bar' },
      makeSvg(ICONS.search, 13),
      findBarQueryEl,
      findBarCntEl,
      findBarPrevBtn,
      findBarNextBtn,
      findBarCloseBtn
    );

    const composerWrap = h('div', { className: 'zs-composer-wrap' }, composerBox);
    const centerStage = h('div', { className: 'zs-chat-stage' }, scroller, findBarEl, jumpBottomBtn);
    const centerMain = h('main', { className: 'zs-main' },
      centerStage,
      composerWrap
    );
    let lastComposerH = 0;
    const syncComposerHeightVar = () => {
      const hPx = Math.round(composerWrap.getBoundingClientRect().height || 0);
      if (hPx > 0 && hPx !== lastComposerH) {
        lastComposerH = hPx;
        centerMain.style.setProperty('--ais-composer-h', `${hPx}px`);
        return true;
      }
      return false;
    };
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        if (syncComposerHeightVar()) Z.minimap?.updateLayout?.(false);
      }).observe(composerWrap);
    }
    requestAnimationFrame(syncComposerHeightVar);

    const modelSelect = h('select', {
      className: 'zs-select',
      onChange: (e) => {
        store.prefs.modelId = e.target.value;
        Z.db.markPrefsDirty(true);
        renderThinkingLevelSelect();
        syncToolsUi();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    });
    const thinkLevelSelect = h('select', {
      className: 'zs-select',
      onChange: (e) => {
        Z.rpc?.setThinkingLevelForModel?.(store.prefs.modelId, e.target.value);
      },
    });

    const wrapSelect = (sel) => h('div', { className: 'zs-select-wrap' },
      sel,
      h('span', { className: 'zs-select-arrow' }, makeSvg(ICONS.chevron, 15))
    );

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
      const switchWrap = h('label', {
        className: 'zs-switch',
        onClick: (e) => e.stopPropagation(),
      },
        input,
        h('span', { className: 'zs-switch-track' })
      );
      const rightSide = h('span', { style: 'display:inline-flex; align-items:center; gap:6px; flex-shrink:0;' });
      if (extraBtn) rightSide.appendChild(extraBtn);
      rightSide.appendChild(switchWrap);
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
          h('span', { className: 'zs-tool-meta' },
            h('span', { className: 'zs-tool-name', textContent: name }),
            subEl
          )
        ),
        rightSide
      );
      return { row, input, subEl };
    };

    const searchToolCtrl = makeToolToggle({
      icon: ICONS.globe,
      name: 'Google Search',
      sub: 'Web grounding & citations',
      title: 'Grounding with Google Search',
      prefKey: 'useGoogleSearch',
    });
    const urlToolCtrl = makeToolToggle({
      icon: ICONS.link,
      name: 'URL Context',
      sub: 'Fetch links pasted in chat',
      title: 'Allow model to read URLs mentioned in conversation',
      prefKey: 'useUrlContext',
    });
    const driveGearBtn = h('button', {
      type: 'button',
      className: 'zs-tool-gear',
      title: 'Configure max part size / tokens / pages for Drive uploads',
      'aria-label': 'Configure Drive PDF split settings',
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        openDriveSplitSettingsModal();
      },
    }, makeSvg(ICONS.settings, 14));
    const driveToolCtrl = makeToolToggle({
      icon: ICONS.drive,
      name: 'Upload to Drive',
      sub: 'Off · local IndexedDB',
      title: 'Upload images & PDFs once to Google Drive (SHA-256 deduplicated) for fast multi-turn requests',
      prefKey: 'uploadMediaToDrive',
      extraBtn: driveGearBtn,
    });

    const promptsSearch = h('input', {
      className: 'zs-input',
      placeholder: 'Search prompts & body...',
      onInput: (e) => {
        Z.uiState.promptFilter = e.target.value;
        renderPromptsList();
      },
    });
    const promptsListBox = h('div', { className: 'zs-side-scroll' });
    promptsListBox.addEventListener('scroll', () => { hidePreviewNow(); closeMoveMenu(); }, { passive: true });
    bindListRootDropHandlers(promptsListBox, 'prompt');

    let sysDrawerOpen = false;
    let sysDrawerMode = 'editor'; // 'editor' | 'library'
    let sysDrawerBackdrop = null;
    const sysCardChipEl = h('span', { className: 'ais-re-sys-card-chip', style: 'display:none;' });
    const sysCardPreviewEl = h('div', { className: 'ais-re-sys-card-preview', textContent: 'Optional tone and style instructions for the model' });
    const sysCardBtn = h('button', {
      type: 'button',
      className: 'ais-re-sys-card',
      'data-test-id': 'system-instructions-card',
      onClick: () => openSystemDrawer('editor'),
    },
      h('div', { className: 'ais-re-sys-card-head' },
        h('span', { className: 'ais-re-sys-card-lbl', textContent: 'System instructions' }),
        sysCardChipEl
      ),
      sysCardPreviewEl
    );

    const sysPresetSelect = h('select', {
      className: 'zs-select',
      'aria-label': 'System instruction preset',
      onChange: async (e) => {
        const val = e.target.value;
        if (val === '__create_new__') {
          await createNewPromptHelper(null);
          sysDrawerMode = 'editor';
          syncSystemCardAndDrawer();
          return;
        }
        Z.db.setChatSystemPrompt?.(val || null);
        renderPromptsList();
        renderStatus();
        syncSystemCardAndDrawer();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    });
    const sysTitleInput = h('input', {
      className: 'zs-input',
      placeholder: 'Title',
      onInput: (e) => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (!activeSys) return;
        activeSys.title = e.target.value;
        activeSys.updatedAt = Date.now();
        Z.db.markPromptDirty?.(activeSys.id, false);
        syncSystemCardPreview();
      },
      onBlur: () => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (activeSys) {
          Z.db.markPromptDirty?.(activeSys.id, true);
          syncSystemCardAndDrawer();
          renderPromptsList();
        }
      },
    });
    const sysDrawerDelBtn = h('button', {
      type: 'button',
      className: 'zs-icon-sm-btn',
      title: 'Delete instruction',
      'aria-label': 'Delete instruction',
      onClick: async () => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (!activeSys) return;
        await Z.db.deletePromptRecord?.(activeSys.id);
        renderPromptsList();
        syncSystemCardAndDrawer();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    }, makeSvg(ICONS.trash, 14));
    const sysDrawerTa = h('textarea', {
      className: 'ais-re-sys-drawer-ta',
      placeholder: 'Optional tone and style instructions for the model',
      onInput: (e) => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (!activeSys) return;
        activeSys.text = e.target.value;
        activeSys.updatedAt = Date.now();
        Z.db.markPromptDirty?.(activeSys.id, false);
        syncSystemCardPreview();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
      onBlur: () => {
        const activeSys = Z.db.getActiveSystemPrompt?.();
        if (activeSys) {
          Z.db.markPromptDirty?.(activeSys.id, true);
          renderPromptsList();
        }
      },
    });
    const sysLibToggleBtn = h('button', {
      type: 'button',
      className: 'zs-small-btn',
      textContent: 'Library',
      onClick: () => {
        sysDrawerMode = sysDrawerMode === 'library' ? 'editor' : 'library';
        syncSystemDrawerMode();
      },
    });
    const sysEditorViewEl = h('div', { className: 'ais-re-sys-editor' },
      h('div', { className: 'ais-re-sys-title-row' }, sysTitleInput, sysDrawerDelBtn),
      sysDrawerTa
    );
    const sysLibViewEl = h('div', { className: 'ais-re-sys-lib', style: 'display:none;' },
      h('div', { style: 'display:flex; align-items:center; gap:5px; flex-wrap:wrap; flex-shrink:0;' },
        h('button', {
          type: 'button',
          className: 'zs-icon-sm-btn',
          title: 'Create new prompt folder',
          onClick: async () => {
            await Z.db.initDb();
            const fld = Z.db.addFolder('prompt');
            C.state.renamingFolderKey = `prompt:${fld.id}`;
            C.state.confirmingDeleteFolderKey = null;
            renderPromptsList();
          },
        }, makeSvg(ICONS.folderPlus, 14)),
        h('button', {
          type: 'button',
          className: 'zs-small-btn',
          title: 'Import legacy prompts read-only from ais_zero_db_v1',
          textContent: 'Import Legacy',
          onClick: async () => {
            const res = await Z.db?.importLegacyPrompts?.({ force: true });
            renderPromptsList();
            syncSystemCardAndDrawer();
            if (res?.importedPrompts > 0 || res?.importedFolders > 0) {
              Z.io?.showToast?.(`Imported ${res.importedPrompts} prompt(s) and ${res.importedFolders} folder(s)`);
            } else if (res?.reason === 'no-legacy-db') {
              Z.io?.showToast?.('Legacy database ais_zero_db_v1 not found');
            } else {
              Z.io?.showToast?.('No new legacy prompts to import');
            }
          },
        }),
        h('button', {
          type: 'button',
          className: 'zs-icon-sm-btn',
          title: 'Import prompt(s)',
          onClick: () => (Z.io?.openPromptImportModal ? Z.io.openPromptImportModal() : Z.io?.pickPromptImportFiles?.()),
        }, makeSvg(ICONS.upload, 14)),
        h('button', {
          type: 'button',
          className: 'zs-icon-sm-btn',
          title: 'Export all local prompts (.zip)',
          onClick: () => Z.io?.exportAllPromptsZip?.(),
        }, makeSvg(ICONS.download, 14))
      ),
      h('div', { className: 'zs-search-wrap', style: 'padding:0;' }, promptsSearch),
      promptsListBox
    );

    const syncSystemDrawerMode = () => {
      const isLib = sysDrawerMode === 'library';
      sysEditorViewEl.style.display = isLib ? 'none' : 'flex';
      sysLibViewEl.style.display = isLib ? 'flex' : 'none';
      sysLibToggleBtn.textContent = isLib ? 'Editor' : 'Library';
      sysLibToggleBtn.classList.toggle('active', isLib);
      if (isLib) renderPromptsList();
    };
    const syncSystemCardPreview = () => {
      const activeChat = Z.db.getActiveChat?.();
      const activeId = Z.db.getChatSystemPromptId ? Z.db.getChatSystemPromptId(activeChat) : (store.prefs.activeSystemId ?? null);
      const activePrompt = activeId ? (store.prompts || []).find(p => p.id === activeId) : null;
      if (activePrompt) {
        sysCardChipEl.textContent = activePrompt.title || 'Untitled';
        sysCardChipEl.style.display = '';
        const snippet = String(activePrompt.text || '').replace(/\s+/g, ' ').trim();
        sysCardPreviewEl.textContent = snippet || 'Optional tone and style instructions for the model';
      } else {
        sysCardChipEl.style.display = 'none';
        sysCardPreviewEl.textContent = 'Optional tone and style instructions for the model';
      }
    };
    const syncSystemCardAndDrawer = () => {
      const activeChat = Z.db.getActiveChat?.();
      const activeId = Z.db.getChatSystemPromptId ? Z.db.getChatSystemPromptId(activeChat) : (store.prefs.activeSystemId ?? null);
      const prompts = store.prompts || [];
      sysPresetSelect.replaceChildren(
        h('option', { value: '__create_new__', textContent: '+ Create new instruction' }),
        h('option', { value: '', textContent: '(No system instruction)' }),
        ...prompts.map(p => h('option', { value: p.id, textContent: p.title || 'Untitled prompt' }))
      );
      sysPresetSelect.value = activeId && prompts.some(p => p.id === activeId) ? activeId : '';
      const activePrompt = activeId ? prompts.find(p => p.id === activeId) : null;
      if (activePrompt) {
        sysTitleInput.disabled = false;
        sysDrawerTa.disabled = false;
        sysDrawerDelBtn.disabled = false;
        if (document.activeElement !== sysTitleInput && sysTitleInput.value !== String(activePrompt.title || '')) {
          sysTitleInput.value = String(activePrompt.title || '');
        }
        if (document.activeElement !== sysDrawerTa && sysDrawerTa.value !== String(activePrompt.text || '')) {
          sysDrawerTa.value = String(activePrompt.text || '');
        }
      } else {
        sysTitleInput.disabled = true;
        sysDrawerTa.disabled = true;
        sysDrawerDelBtn.disabled = true;
        if (document.activeElement !== sysTitleInput) sysTitleInput.value = '';
        if (document.activeElement !== sysDrawerTa) sysDrawerTa.value = '';
      }
      syncSystemCardPreview();
    };

    const closeSystemDrawer = () => {
      if (!sysDrawerOpen && !sysDrawerBackdrop?.classList?.contains('open')) return;
      sysDrawerOpen = false;
      sysDrawerBackdrop?.classList?.remove('open');
    };
    const openSystemDrawer = (mode = 'editor') => {
      sysDrawerMode = mode === 'library' ? 'library' : 'editor';
      Z.emit('popovers:closeOthers', 'systemDrawer');
      syncSystemCardAndDrawer();
      syncSystemDrawerMode();
      sysDrawerOpen = true;
      sysDrawerBackdrop?.classList?.add('open');
      if (sysDrawerMode === 'library') requestAnimationFrame(() => promptsSearch.focus?.());
      else if (!sysDrawerTa.disabled) requestAnimationFrame(() => sysDrawerTa.focus?.());
    };
    function openPromptLibraryModal() {
      openSystemDrawer('library');
    }

    const sysDrawerEl = h('aside', {
      className: 'ais-re-sys-drawer',
      onClick: (e) => e.stopPropagation(),
    },
      h('div', { className: 'ais-re-sys-drawer-head' },
        h('span', { className: 'ais-re-sys-drawer-title', textContent: 'System instructions' }),
        h('button', {
          type: 'button',
          className: 'ais-re-tb-btn',
          title: 'Close System instructions',
          'aria-label': 'Close System instructions',
          onClick: closeSystemDrawer,
        }, makeSvg(ICONS.close, 18))
      ),
      h('div', { className: 'ais-re-sys-preset-row' },
        wrapSelect(sysPresetSelect),
        h('button', {
          type: 'button',
          className: 'zs-small-btn',
          textContent: '+ New',
          onClick: async () => {
            await createNewPromptHelper(null);
            sysDrawerMode = 'editor';
            syncSystemCardAndDrawer();
            syncSystemDrawerMode();
          },
        }),
        sysLibToggleBtn
      ),
      sysEditorViewEl,
      sysLibViewEl,
      h('div', { className: 'ais-re-sys-drawer-foot' },
        h('span', { textContent: 'Instructions are saved in local IndexedDB (ais_reremake_db_v1).' })
      )
    );
    sysDrawerBackdrop = h('div', {
      className: 'ais-re-sys-backdrop',
      onClick: closeSystemDrawer,
    }, sysDrawerEl);

    const tempValEl = h('span', { className: 'zs-rs-val-pill' });
    const tempResetBtn = h('button', {
      type: 'button',
      className: 'zs-rs-reset-btn',
      textContent: 'Reset',
      onClick: () => {
        store.prefs.temperature = null;
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
      },
    });
    const tempRange = h('input', {
      type: 'range',
      min: '0',
      max: '2',
      step: '0.05',
      onInput: (e) => {
        store.prefs.temperature = Math.max(0, Math.min(2, Math.round(Number(e.target.value) * 100) / 100));
        Z.db.markPrefsDirty(false);
        syncRunSettingsParams();
      },
      onChange: () => Z.db.markPrefsDirty(true),
    });
    const tempNumIn = h('input', {
      type: 'number',
      min: '0',
      max: '2',
      step: '0.05',
      className: 'zs-rs-num-in',
      placeholder: 'Auto',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) {
          store.prefs.temperature = null;
        } else {
          const v = Number(raw);
          if (Number.isFinite(v)) store.prefs.temperature = Math.max(0, Math.min(2, Math.round(v * 1000) / 1000));
        }
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
      },
    });

    const topPValEl = h('span', { className: 'zs-rs-val-pill' });
    const topPResetBtn = h('button', {
      type: 'button',
      className: 'zs-rs-reset-btn',
      textContent: 'Reset',
      onClick: () => {
        store.prefs.topP = null;
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
      },
    });
    const topPRange = h('input', {
      type: 'range',
      min: '0',
      max: '1',
      step: '0.01',
      onInput: (e) => {
        store.prefs.topP = Math.max(0, Math.min(1, Math.round(Number(e.target.value) * 100) / 100));
        Z.db.markPrefsDirty(false);
        syncRunSettingsParams();
      },
      onChange: () => Z.db.markPrefsDirty(true),
    });
    const topPNumIn = h('input', {
      type: 'number',
      min: '0',
      max: '1',
      step: '0.01',
      className: 'zs-rs-num-in',
      placeholder: 'Auto',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) {
          store.prefs.topP = null;
        } else {
          const v = Number(raw);
          if (Number.isFinite(v)) store.prefs.topP = Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
        }
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
      },
    });

    const maxTokValEl = h('span', { className: 'zs-rs-val-pill' });
    const maxTokResetBtn = h('button', {
      type: 'button',
      className: 'zs-rs-reset-btn',
      textContent: 'Reset',
      onClick: () => {
        store.prefs.maxOutputTokens = null;
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
      },
    });
    const maxTokNumIn = h('input', {
      type: 'number',
      min: '1',
      max: '65536',
      step: '1',
      className: 'zs-rs-num-in',
      style: 'width:100%; text-align:left;',
      placeholder: 'Model default (65536)',
      onChange: (e) => {
        const raw = String(e.target.value || '').trim();
        if (!raw) {
          store.prefs.maxOutputTokens = null;
        } else {
          const v = Number(raw);
          const cap = Z.rpc?.getModelMeta?.(store.prefs.modelId)?.maxOutTokens || 65536;
          if (Number.isFinite(v)) store.prefs.maxOutputTokens = Math.max(1, Math.min(cap, Math.round(v)));
        }
        Z.db.markPrefsDirty(true);
        syncRunSettingsParams();
      },
    });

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
          const n = Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 5)));
          store.prefs.safetySettings[cat] = n;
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
        h('div', { className: 'zs-select-wrap' },
          sel,
          h('span', { className: 'zs-select-arrow' }, makeSvg(ICONS.chevron, 13))
        )
      );
    });

    const maxTokCapNoteEl = h('div', { className: 'ais-re-cap-note', textContent: 'Up to 65,536 output tokens.' });
    const syncRunSettingsParams = () => {
      const meta = Z.rpc?.getModelMeta?.(store.prefs.modelId);
      const defTemp = (typeof meta?.defaultTemp === 'number' && Number.isFinite(meta.defaultTemp)) ? meta.defaultTemp : 1;
      const curTemp = store.prefs.temperature;
      const hasTemp = curTemp !== null && curTemp !== undefined && curTemp !== '' && Number.isFinite(Number(curTemp));
      const effTemp = hasTemp ? Math.max(0, Math.min(2, Number(curTemp))) : defTemp;
      tempRange.value = String(effTemp);
      tempNumIn.value = hasTemp ? String(effTemp) : '';
      tempNumIn.placeholder = 'Auto';
      tempValEl.textContent = hasTemp ? String(effTemp) : `Default (${defTemp})`;
      tempResetBtn.style.display = hasTemp ? '' : 'none';

      const defTopP = (typeof meta?.defaultTopP === 'number' && Number.isFinite(meta.defaultTopP)) ? meta.defaultTopP : 0.95;
      const curTopP = store.prefs.topP;
      const hasTopP = curTopP !== null && curTopP !== undefined && curTopP !== '' && Number.isFinite(Number(curTopP));
      const effTopP = hasTopP ? Math.max(0, Math.min(1, Number(curTopP))) : defTopP;
      topPRange.value = String(effTopP);
      topPNumIn.value = hasTopP ? String(effTopP) : '';
      topPNumIn.placeholder = 'Auto';
      topPValEl.textContent = hasTopP ? String(effTopP) : `Default (${defTopP})`;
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
        const val = Math.max(1, Math.min(5, Math.round(Number(sMap[cat] ?? sMap[String(cat)] ?? 5) || 5)));
        sel.value = String(val);
      }
    };

    const modelCardTitleEl = h('div', { className: 'ais-re-model-title', textContent: String(store.prefs.modelId || '').replace(/^models\//, '') || 'Model' });
    const modelCardSubEl = h('div', { className: 'ais-re-model-sub', textContent: store.prefs.modelId || '' });
    const modelCard = h('div', { className: 'ais-re-model-card' },
      modelCardTitleEl,
      modelCardSubEl,
      wrapSelect(modelSelect)
    );

    const toolsArrow = h('span', { className: 'zs-rs-arrow', textContent: '▾' });
    const toolsSectionEl = h('div', { className: 'ais-re-rs-section' },
      h('button', {
        type: 'button',
        className: 'ais-re-rs-sec-head',
        onClick: () => {
          const col = toolsSectionEl.classList.toggle('is-collapsed');
          toolsArrow.textContent = col ? '▸' : '▾';
        },
      },
        h('span', { className: 'zs-rs-title-row' }, toolsArrow, h('span', { textContent: 'Tools' }))
      ),
      h('div', { className: 'ais-re-rs-sec-body' },
        h('div', { className: 'zs-tool-list' }, searchToolCtrl.row, urlToolCtrl.row, driveToolCtrl.row)
      )
    );

    let safetyPanelOpen = false;
    const safetyPanelEl = h('div', { className: 'zs-rs-safety-list ais-re-safety-panel is-collapsed' }, ...safetyRows);
    const safetyEditBtn = h('button', {
      type: 'button',
      className: 'ais-re-safety-edit-btn',
      textContent: 'Edit',
      onClick: () => {
        safetyPanelOpen = !safetyPanelOpen;
        safetyPanelEl.classList.toggle('is-collapsed', !safetyPanelOpen);
        safetyEditBtn.textContent = safetyPanelOpen ? 'Done' : 'Edit';
      },
    });

    const advArrow = h('span', { className: 'zs-rs-arrow', textContent: '▸' });
    const advSettingsCard = h('div', { className: 'ais-re-rs-section zs-rs-adv-card is-collapsed' },
      h('button', {
        type: 'button',
        className: 'ais-re-rs-sec-head zs-rs-adv-head',
        'data-test-id': 'advancedGroupHeader',
        onClick: () => {
          Z.uiState.advSettingsOpen = !Z.uiState.advSettingsOpen;
          const open = Boolean(Z.uiState.advSettingsOpen);
          advSettingsCard.classList.toggle('is-collapsed', !open);
          advArrow.textContent = open ? '▾' : '▸';
        },
      },
        h('span', { className: 'zs-rs-title-row' }, advArrow, h('span', { textContent: 'Advanced settings' }))
      ),
      h('div', { className: 'ais-re-rs-sec-body zs-rs-adv-body' },
        h('div', { 'data-test-id': 'mediaResolution' },
          h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Media resolution' })),
          wrapSelect(mediaResSelect)
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'ais-re-safety-row-head' },
            h('span', { style: 'font-size:12px; color:var(--ais-muted, #8c8c8c);', textContent: 'Safety settings' }),
            safetyEditBtn
          ),
          safetyPanelEl
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' },
            h('span', { textContent: 'Top-P' }),
            h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, topPResetBtn, topPValEl)
          ),
          h('div', { className: 'zs-rs-range-row' }, topPRange, topPNumIn)
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' },
            h('span', { textContent: 'Output length' }),
            h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, maxTokResetBtn, maxTokValEl)
          ),
          maxTokNumIn,
          maxTokCapNoteEl
        )
      )
    );

    const runSettingsCard = h('div', { className: 'zs-settings-card', style: 'background:transparent; border:none; padding:0; margin:0;' },
      modelCard,
      sysCardBtn,
      h('div', { className: 'zs-rs-param-row' },
        h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Thinking level' })),
        wrapSelect(thinkLevelSelect)
      ),
      h('div', { className: 'zs-rs-param-row' },
        h('div', { className: 'zs-rs-param-head' },
          h('span', { textContent: 'Temperature' }),
          h('span', { style: 'display:inline-flex; align-items:center; gap:5px;' }, tempResetBtn, tempValEl)
        ),
        h('div', { className: 'zs-rs-range-row' }, tempRange, tempNumIn)
      )
    );

    const runSettingsBadges = h('span', { className: 'zs-rs-badges', style: 'display:none;' });
    const resetRunSettings = () => {
      store.prefs.temperature = null;
      store.prefs.topP = null;
      store.prefs.maxOutputTokens = null;
      store.prefs.mediaResolution = 0;
      store.prefs.safetySettings = { 7: 5, 8: 5, 9: 5, 10: 5 };
      Z.db.markPrefsDirty(true);
      syncRunSettingsParams();
      Z.tokens?.scheduleDraftTokenRefresh?.();
      Z.tokens?.scheduleTokenRefresh?.(true);
    };
    const runSettingsHead = h('div', { className: 'ais-re-rs-header' },
      h('span', { className: 'ais-re-rs-title', textContent: 'Run settings' }),
      h('div', { className: 'ais-re-rs-hdr-acts' },
        h('button', {
          type: 'button',
          className: 'ais-re-rs-text-btn',
          title: 'Reset generation parameters to model defaults',
          textContent: 'Reset',
          onClick: resetRunSettings,
        }),
        h('button', {
          type: 'button',
          className: 'ais-re-tb-btn',
          title: 'Close Run settings',
          'aria-label': 'Close Run settings',
          onClick: () => {
            store.prefs.rightCollapsed = true;
            Z.db.markPrefsDirty(true);
            rightSide.classList.add('collapsed');
            uiRefs?.syncPanelReopenBtns?.();
          },
        }, makeSvg(ICONS.close, 16))
      )
    );

    const syncRunSettingsCollapsed = () => {
      const col = store.prefs.rightCollapsed === true;
      rightSide.classList.toggle('collapsed', col);
      uiRefs?.syncPanelReopenBtns?.();
    };
    const workspaceOptionsSectionEl = buildWorkspaceOptionsSection();
    syncRunSettingsParams();
    syncSystemCardAndDrawer();

    const rightSide = h('aside', { id: '__zero_right_host', className: 'zs-side zs-side-right' },
      runSettingsHead,
      h('div', { className: 'zs-rs-scroll' },
        runSettingsCard,
        toolsSectionEl,
        advSettingsCard,
        workspaceOptionsSectionEl
      )
    );
    syncRunSettingsCollapsed();

    let bmSelPopEl = null;
    const closeBmSelPop = () => {
      if (bmSelPopEl) {
        bmSelPopEl.remove();
        bmSelPopEl = null;
      }
    };
    let bmSelTimer = 0;
    let bmSelAbortCtrl = null;
    const onBookmarkSelectionMouseUp = (e) => {
      if (!Z.uiState.workspaceOpen) return;
      if (!isFeatEnabled('enableBookmarkSelectionPopup')) return;
      if (e.target?.closest?.('.zs-bm-sel-pop, .zs-bm-pop')) return;
      closeBmSelPop();
      clearTimeout(bmSelTimer);
      bmSelTimer = setTimeout(() => {
        if (!isFeatEnabled('enableBookmarkSelectionPopup')) return;
        if (!uiRefs?.chatCol?.isConnected) return;
        const meta = captureSelectionBookmarkMeta();
        if (!meta || !meta.quote || meta.quote.length < 2) return;
        const sel = window.getSelection?.();
        if (!sel || !sel.rangeCount) return;
        const r = sel.getRangeAt(0).getBoundingClientRect();
        if (!r || (!r.width && !r.height)) return;
        const btn = h('button', {
          type: 'button',
          className: 'zs-bm-sel-pop',
          title: 'Save selection to Bookmarks',
          onMousedown: (ev) => ev.preventDefault(),
          onClick: (ev) => {
            ev.stopPropagation();
            Z.db.addBookmark(meta);
            closeBmSelPop();
            Z.io?.showToast?.('Added to Bookmarks');
          },
        }, makeSvg(ICONS.bookmark, 13), 'Bookmark');
        const popW = 112;
        const left = Math.max(10, Math.min(window.innerWidth - popW - 10, Math.round(r.left)));
        const top = r.top > 48 ? Math.round(r.top - 36) : Math.round(r.bottom + 8);
        btn.style.left = `${left}px`;
        btn.style.top = `${top}px`;
        (document.getElementById('__zero_root') || document.body).appendChild(btn);
        bmSelPopEl = btn;
      }, 95);
    };
    const isFeatEnabled = (key) => (typeof Z.isFeatureEnabled === 'function'
      ? Z.isFeatureEnabled(key)
      : (key === 'enableBookmarkSelectionPopup'
        ? Boolean(store.prefs?.enableBookmarks && store.prefs?.enableBookmarkSelectionPopup)
        : Boolean(store.prefs?.[key])));

    document.addEventListener('click', (e) => {
      if (!Z.uiState.workspaceOpen) return;
      if (e.target?.nodeType === 1 && !document.contains(e.target)) return;
      if (C.state.activeMoveMenuEl && !C.state.activeMoveMenuEl.contains(e.target) && (!C.state.moveMenuTriggerEl || !C.state.moveMenuTriggerEl.contains(e.target))) {
        closeMoveMenu();
      }
      if (leftOverflowMenuEl && !leftOverflowMenuEl.contains(e.target) && !leftMenuBtn.contains(e.target)) {
        closeLeftOverflowMenu();
      }
      if (driveSyncMenuEl && !driveSyncMenuEl.contains(e.target) && !driveSyncBtn.contains(e.target)) {
        closeDriveSyncMenu();
      }
      if (bmSelPopEl && !bmSelPopEl.contains(e.target)) closeBmSelPop();
      if (Z.uiState.bookmarksOpen && bookmarksPop && !bookmarksPop.contains(e.target) && !bookmarksBtn.contains(e.target)) {
        closeBookmarksPop();
      }
      if (Z.uiState.snippetsOpen && snippetsPop && !snippetsPop.contains(e.target) && !snippetsBtn.contains(e.target) && !document.querySelector('.zs-prompt-modal-backdrop, .zs-confirm-backdrop')) {
        closeSnippetsPop();
      }
      if ((C.state.confirmingDeleteChatId || C.state.confirmingDeletePromptId || C.state.confirmingDeleteFolderKey) && !e.target?.closest?.('.zs-nav-actions.is-confirming')) {
        const hadCh = C.state.confirmingDeleteChatId !== null || C.state.confirmingDeleteFolderKey?.startsWith('chat:');
        const hadPr = C.state.confirmingDeletePromptId !== null || C.state.confirmingDeleteFolderKey?.startsWith('prompt:');
        C.state.confirmingDeleteChatId = null;
        C.state.confirmingDeletePromptId = null;
        C.state.confirmingDeleteFolderKey = null;
        if (hadCh) renderChatsList();
        if (hadPr) renderPromptsList();
      }
    });

    const sidePreview = h('div', { className: 'zs-side-preview' });

    const bootSnap = Z.themes?.loadBootPrefsSync?.() || null;
    if (bootSnap) {
      leftSide.classList.toggle('collapsed', Boolean(bootSnap.leftCollapsed));
      rightSide.classList.toggle('collapsed', Boolean(bootSnap.rightCollapsed));
    }

    const toolbarGroupEl = h('div', { className: 'ais-re-toolbar-group' },
      hdrTokBtn,
      driveSyncBtn,
      newLocalChatBtn,
      reopenRightBtn
    );

    const headerEl = h('header', { className: 'ais-re-header' },
      reopenNavBtn,
      titleWrap,
      h('span', { className: 'zs-grow' }),
      toolbarGroupEl
    );

    const mountedTopbarProviders = new Set();
    const mountTopbarProvider = (provider) => {
      if (typeof provider !== 'function' || mountedTopbarProviders.has(provider)) return;
      mountedTopbarProviders.add(provider);
      try {
        const res = provider();
        const nodes = Array.isArray(res) ? res.filter(Boolean) : (res ? [res] : []);
        const anchor = bookmarksBtn.isConnected ? bookmarksBtn : reopenRightBtn;
        for (const n of nodes) toolbarGroupEl.insertBefore(n, anchor);
      } catch (err) {
        console.error('[AISZero:topbarAction]', err);
      }
    };
    for (const provider of Z.getTopbarActionProviders?.() || []) mountTopbarProvider(provider);
    Z.on('topbarActions:added', mountTopbarProvider);

    const centerColEl = h('div', { className: 'ais-re-center-col' }, headerEl, centerMain);
    const portalEl = h('div', { id: '__zero_portal', className: 'ais-re-hidden' }, sysDrawerBackdrop, sidePreview);
    const root = h('div', { id: '__zero_root', className: 'zs-boot-pending ais-re-hidden' },
      leftSide,
      centerColEl,
      rightSide
    );

    cachedRootEl = root;
    cachedPortalEl = portalEl;
    uiBuilt = true;
    syncPanelReopenBtns();

    const syncFeatureVisibility = () => {
      const manualOn = isFeatEnabled('enableManualTurns');
      if (manualOn) {
        if (!manualTurnsStack.isConnected) composerBarEl.insertBefore(manualTurnsStack, composerBarEl.firstChild || errLine);
      } else if (manualTurnsStack.isConnected) {
        manualTurnsStack.remove();
      }

      const dualOn = isFeatEnabled('enableDualGen');
      if (dualOn) {
        if (!dualSendBtn.isConnected) composerBarEl.insertBefore(dualSendBtn, sendBtn);
      } else if (dualSendBtn.isConnected) {
        dualSendBtn.remove();
      }
      updateComposerButtons();

      const snOn = isFeatEnabled('enableSnippets');
      if (snOn) {
        if (!snippetsBtn.isConnected) {
          composerBarEl.insertBefore(snippetsBtn, dualSendBtn.isConnected ? dualSendBtn : sendBtn);
        }
        if (!snippetsPop.isConnected) portalEl.appendChild(snippetsPop);
        syncSnippetsBadgeUi();
      } else {
        closeSnippetsPop(false);
        if (snippetsBtn.isConnected) snippetsBtn.remove();
        if (snippetsPop.isConnected) snippetsPop.remove();
      }

      const bmOn = isFeatEnabled('enableBookmarks');
      if (bmOn) {
        if (!bookmarksBtn.isConnected) toolbarGroupEl.insertBefore(bookmarksBtn, reopenRightBtn);
        if (!bookmarksPop.isConnected) portalEl.appendChild(bookmarksPop);
        syncBookmarkBadgeUi();
      } else {
        closeBookmarksPop();
        if (bookmarksBtn.isConnected) bookmarksBtn.remove();
        if (bookmarksPop.isConnected) bookmarksPop.remove();
      }

      const bmSelOn = isFeatEnabled('enableBookmarkSelectionPopup');
      if (bmSelOn) {
        if (!bmSelAbortCtrl) {
          bmSelAbortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
          document.addEventListener(
            'mouseup',
            onBookmarkSelectionMouseUp,
            bmSelAbortCtrl ? { passive: true, signal: bmSelAbortCtrl.signal } : { passive: true }
          );
        }
      } else {
        clearTimeout(bmSelTimer);
        closeBmSelPop();
        if (bmSelAbortCtrl) {
          try { bmSelAbortCtrl.abort(); } catch (_) {}
          bmSelAbortCtrl = null;
        }
      }

      if (Z.minimap?.mount && Z.minimap?.unmount) {
        if (isFeatEnabled('enableMinimap')) Z.minimap.mount();
        else Z.minimap.unmount();
      }
    };

    uiRefs = {
      leftSide, rightSide, headerEl, toolbarGroupEl, portalEl, driveSyncBtn, syncDriveSyncBtn, closeDriveSyncMenu, newLocalChatBtn, reopenNavBtn, reopenRightBtn,
      openSystemDrawer, closeSystemDrawer, sysCardBtn, sysDrawerBackdrop,
      modelCardTitleEl, modelCardSubEl, syncPanelReopenBtns, manualTurnsStack,
      titleInput, syncTopTitleUi, commitTopTitle, modelSelect, thinkLevelSelect,
      searchToolCtrl, urlToolCtrl, driveToolCtrl, runSettingsCard, runSettingsBadges, syncRunSettingsCollapsed, syncRunSettingsParams,
      syncSystemBar: syncSystemCardAndDrawer, sysBarEl: sysCardBtn,
      composerBox, attTray, attachBtn, largePasteBtn, syncLargePasteBtn, attachInput,
      chatsListBox, promptsListBox, chatCol, scroller, jumpBottomBtn,
      composerTa, snippetsBtn, snippetsPop, syncSnippetsBadgeUi, renderSnippetsPopover, closeSnippetsPop, insertSnippetIntoComposer,
      dualSendBtn, sendBtn, stopBtn, errLine, hdrTokBtn, collapseCodeBtn, hideThoughtsBtn,
      bookmarksBtn, bookmarksPop, syncBookmarkBadgeUi, renderBookmarksPopover, closeBookmarksPop,
      exactMatchCb, caseSearchBtn, chatsSearch,
      findBarEl, findBarQueryEl, findBarCntEl, findBarPrevBtn, findBarNextBtn,
      studioPop: null, sidePreview, syncFeatureVisibility, closeLeftOverflowMenu,
      studioWidthRange: null, studioWidthLabel: null, studioWrapCb: null, studioMmBtn: null, studioClBtn: null,
    };
    Z.uiRefs = uiRefs;
    Z.minimap?.attachHost?.({ stage: centerStage, scroller, root: mmRoot, canvas: mmCanvas, visor: mmVisor, tip: mmTip, zeroRoot: root });
    syncFeatureVisibility();

    const toggleBothSidebars = () => {
      const nextCollapsed = !(Boolean(store.prefs.leftCollapsed) && Boolean(store.prefs.rightCollapsed));
      store.prefs.leftCollapsed = nextCollapsed;
      store.prefs.rightCollapsed = nextCollapsed;
      leftSide.classList.toggle('collapsed', nextCollapsed);
      rightSide.classList.toggle('collapsed', nextCollapsed);
      syncPanelReopenBtns();
      Z.db.markPrefsDirty(true);
    };

    if (!navKeyBound) {
      navKeyBound = true;
      window.addEventListener('keydown', (e) => {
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
        if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
          const code = String(e.code || '');
          const keyLow = String(e.key || '').toLowerCase();
          if (code === 'KeyF' || keyLow === 'f') {
            e.preventDefault();
            e.stopPropagation();
            toggleBothSidebars();
            return;
          }
          if (code === 'KeyS' || keyLow === 's') {
            e.preventDefault();
            e.stopPropagation();
            if (Z.uiState.settingsOpen) closeSettingsModal();
            else openSettingsModal();
            return;
          }
        }
        if (e.key === 'Escape') {
          closeMoveMenu();
          closeLeftOverflowMenu();
          closeDriveSyncMenu();
          if (!document.querySelector('.zs-prompt-modal-backdrop, .zs-confirm-backdrop')) {
            closeSystemDrawer();
          }
          closeBookmarksPop();
          if (Z.uiState.snippetsOpen && !document.querySelector('.zs-prompt-modal-backdrop, .zs-confirm-backdrop')) {
            closeSnippetsPop(true);
          }
          if (C.state.confirmingDeleteChatId || C.state.confirmingDeletePromptId || C.state.confirmingDeleteSnippetId || C.state.confirmingDeleteFolderKey) {
            const hadCh = C.state.confirmingDeleteChatId !== null || C.state.confirmingDeleteFolderKey?.startsWith('chat:');
            const hadPr = C.state.confirmingDeletePromptId !== null || C.state.confirmingDeleteFolderKey?.startsWith('prompt:');
            const hadSn = C.state.confirmingDeleteSnippetId !== null;
            C.state.confirmingDeleteChatId = null;
            C.state.confirmingDeletePromptId = null;
            C.state.confirmingDeleteSnippetId = null;
            C.state.confirmingDeleteFolderKey = null;
            if (hadCh) renderChatsList();
            if (hadPr) renderPromptsList();
            if (hadSn && Z.uiState.snippetsOpen) renderSnippetsPopover();
          }
        }
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        if (document.querySelector('.zs-prompt-modal-backdrop, .zs-confirm-backdrop')) return;
        const active = document.activeElement;
        if (active) {
          if (active.tagName === 'INPUT' || active.isContentEditable) return;
          if (active.closest?.('.zs-turn-editor, .zs-vc-host.is-turn-ed, .zs-turn.is-editing')) return;
          if (active === uiRefs.composerTa || active.closest?.('.zs-composer-box')) {
            const val = uiRefs.composerTa?.value || '';
            if (val.includes('\n') || (active.tagName === 'TEXTAREA' && active.selectionStart !== active.selectionEnd)) return;
          } else if (active.tagName === 'TEXTAREA') {
            return;
          }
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
    const dbWait = Z.db?.initDb ? Promise.race([Z.db.initDb().catch(() => {}), new Promise(r => setTimeout(r, 250))]) : Promise.resolve();
    const fontWait = document.fonts?.load
      ? Promise.race([
          Promise.allSettled([
            document.fonts.load('400 14px Inter'),
            document.fonts.load('500 14px Inter'),
            document.fonts.load('600 14px Inter'),
          ]),
          new Promise(r => setTimeout(r, 450)),
        ])
      : Promise.resolve();
    Promise.all([dbWait, fontWait]).then(revealRoot, revealRoot);
    setTimeout(revealRoot, 480);
    return root;
  }

  function closeTransientPopovers() {
    closeMoveMenu();
    uiRefs?.closeLeftOverflowMenu?.();
    uiRefs?.closeDriveSyncMenu?.();
    uiRefs?.closeSystemDrawer?.();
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
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          openWorkspace();
        },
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
      if (cachedLauncherEl.parentNode !== navEl || firstEl !== cachedLauncherEl) {
        navEl.insertBefore(cachedLauncherEl, firstEl);
      }
    } else {
      cachedLauncherEl.classList.add('ais-re-launcher-float');
      cachedLauncherEl.classList.remove('ais-re-launcher-nav');
      if (cachedLauncherEl.parentNode !== document.body) {
        document.body.appendChild(cachedLauncherEl);
      }
    }
    cachedLauncherEl.classList.toggle('ais-re-hidden', Boolean(Z.uiState.workspaceOpen));
    return cachedLauncherEl;
  }

  function scheduleLauncherSync() {
    if (launcherSyncScheduled) return;
    launcherSyncScheduled = true;
    const run = () => {
      launcherSyncScheduled = false;
      ensureLauncherMounted();
    };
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
        if (!cachedLauncherEl?.isConnected) {
          scheduleLauncherSync();
          return;
        }
        for (let i = 0; i < mutations.length; i++) {
          const m = mutations[i];
          if (isInsideOwnUi(m.target)) continue;
          if (m.type === 'attributes') {
            if (m.target?.classList?.contains?.('nav-content')) {
              scheduleLauncherSync();
              return;
            }
          } else if (m.type === 'childList') {
            scheduleLauncherSync();
            return;
          }
        }
      });
      mo.observe(target, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
      });
    } catch (_) {}
  }

  let freshSessionBootChecked = false;

  async function ensureFreshSessionOnEnter() {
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
        return false;
      }
    }
    const reusable = (store.chats || []).find((c) => {
      if (!c || c.folderId || c.starred || c.linkedDriveId) return false;
      const bLen = Array.isArray(store.bodies.get(c.id)) ? store.bodies.get(c.id).length : 0;
      if ((Number(c.messageCount) || 0) > 0 || bLen > 0) return false;
      if (String(store.drafts?.get?.(c.id) || '').trim()) return false;
      if ((store.draftAttachments?.get?.(c.id) || []).length > 0) return false;
      return true;
    });
    if (reusable) {
      await Z.db.selectChat(reusable.id, null);
      return true;
    }
    await createNewChatHelper(null);
    return true;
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
    const prefs = Z.db?.store?.prefs;
    if (prefs) {
      uiRefs?.leftSide?.classList?.toggle('collapsed', Boolean(prefs.leftCollapsed));
      uiRefs?.rightSide?.classList?.toggle('collapsed', Boolean(prefs.rightCollapsed));
    }
    uiRefs?.syncPanelReopenBtns?.();
    Z.themes?.applyThemeAndLayout?.();
    if (Z.db?.store?.ready) {
      freshSessionBootChecked = true;
      ensureFreshSessionOnEnter().catch(() => {});
    }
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

  if (typeof Z.registerSelectionProvider === 'function') {
    Z.registerSelectionProvider(({ selectedText, chatId, turnId, closePopover }) => {
      const bmSelOn = typeof Z.isFeatureEnabled === 'function'
        ? Z.isFeatureEnabled('enableBookmarkSelectionPopup')
        : Boolean(Z.db?.store?.prefs?.enableBookmarks && Z.db?.store?.prefs?.enableBookmarkSelectionPopup);
      if (!bmSelOn) return null;
      if (!turnId || !chatId) return null;
      const snap = captureSelectionBookmarkMeta();
      const bmPayload = snap || {
        chatId,
        chatTitle: Z.db?.getActiveChat?.()?.title || 'Untitled',
        msgId: turnId,
        turnRole: (Z.db?.getActiveMessages?.() || []).find(x => x?.id === turnId)?.role || 'model',
        abSide: (Z.db?.getActiveMessages?.() || []).find(x => x?.id === turnId)?.abSide || '',
        inThought: false,
        quote: String(selectedText || '').trim(),
        occurrenceIdx: 0,
      };
      return h('div', { style: 'display:flex;align-items:center;gap:6px;margin-top:4px;padding-top:4px;border-top:1px solid var(--ais-border-soft, rgba(255,255,255,0.1));' },
        h('button', {
          type: 'button',
          className: 'zs-pill-btn',
          style: 'flex:1 1 auto;justify-content:center;',
          title: 'Save highlighted text to Bookmarks',
          onMousedown: (e) => e.preventDefault(),
          onClick: () => {
            Z.db?.addBookmark?.(bmPayload);
            closePopover?.();
            Z.io?.showToast?.('Added to Bookmarks');
          },
        }, makeSvg(ICONS.bookmark, 13), 'Bookmark')
      );
    });
  }

  Z.on('popovers:closeOthers', (who) => {
    if (who !== 'moveMenu') closeMoveMenu();
    if (who !== 'leftMenu') uiRefs?.closeLeftOverflowMenu?.();
    if (who !== 'driveSync') uiRefs?.closeDriveSyncMenu?.();
    if (who !== 'systemDrawer') uiRefs?.closeSystemDrawer?.();
    if (who !== 'bookmarks') uiRefs?.closeBookmarksPop?.();
    if (who !== 'snippets') uiRefs?.closeSnippetsPop?.();
    if (who !== 'settings' && who !== 'systemDrawer' && who !== 'bookmarks' && who !== 'snippets' && who !== 'leftMenu' && who !== 'driveSync' && who !== 'moveMenu') {
      closeSettingsModal();
    }
  });
  Z.on('folders:changed', ({ kind } = {}) => {
    if (!kind || kind === 'chat' || kind === 'all') renderChatsList();
    if (!kind || kind === 'prompt' || kind === 'all') renderPromptsList();
  });
  Z.on('bookmarks:changed', () => {
    uiRefs?.syncBookmarkBadgeUi?.();
    if (Z.uiState.bookmarksOpen) uiRefs?.renderBookmarksPopover?.();
  });
  Z.on('snippets:changed', () => {
    uiRefs?.syncSnippetsBadgeUi?.();
    if (Z.uiState.snippetsOpen) uiRefs?.renderSnippetsPopover?.();
  });
  Z.on('db:ready', () => {
    if (uiRefs?.exactMatchCb) uiRefs.exactMatchCb.checked = Z.db?.store?.prefs?.chatSearchExact !== false;
    if (uiRefs?.caseSearchBtn) uiRefs.caseSearchBtn.classList.toggle('active', Boolean(Z.db?.store?.prefs?.chatSearchCase));
    uiRefs?.syncFeatureVisibility?.();
    uiRefs?.syncBookmarkBadgeUi?.();
    uiRefs?.syncSnippetsBadgeUi?.();
    Z.themes?.applyThemeAndLayout?.();
    renderAll();
    if (
      !userToggledWorkspace &&
      !Z.uiState.workspaceOpen &&
      hasNativeShellContainer() &&
      Z.db?.store?.prefs?.autoOpenWorkspace &&
      isPlaygroundRoute()
    ) {
      openWorkspace({ fromAuto: true });
    } else if (Z.uiState.workspaceOpen && !freshSessionBootChecked) {
      freshSessionBootChecked = true;
      ensureFreshSessionOnEnter().catch(() => {});
    }
  });
  Z.on('features:changed', ({ key } = {}) => {
    uiRefs?.syncFeatureVisibility?.();
    if (!key || key === 'enableDualGen' || key === 'enableBookmarks') {
      renderChatMessages();
    }
    if (Z.uiState.settingsOpen) renderStudioPopover();
  });
  Z.on('chats:indexed', () => {
    renderChatsList();
  });
  Z.on('media:changed', () => renderComposerAttachments());
  Z.on('sync:chats', (msgId) => {
    renderChatsList();
    if (msgId && msgId === Z.db.store.prefs.activeChatId && !Z.rpc?.isChatGenerating?.(msgId) && !Z.uiState.editingTurnId) {
      Z.db.loadChatBody(msgId, true).then(() => {
        renderChatMessages();
        renderStatus();
      }).catch(() => {});
      return;
    }
    renderStatus();
  });
  Z.on('db:remote-claim', () => renderChatsList());
  Z.on('sync:prompts', () => { renderPromptsList(); renderStatus(); });
  Z.on('ui:renderAll', () => { closeContextManagerModal(); renderAll(); });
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
    ensureFreshSessionOnEnter,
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
    renderComposerAttachments,
    handleComposerFiles,
    maybeHandleLargeComposerPaste,
    openImageLightbox,
    openTextAttachmentModal,
    openStorageManagerModal,
    openDriveSplitSettingsModal,
    openOpticalPdfModal,
    openContextManagerModal,
    closeContextManagerModal,
    refreshContextManagerIfOpen,
    downloadAttachmentObj,
    formatStorageBytes,
    updateComposerButtons,
    notifyUndecidedDualPair,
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
      if (document.body) {
        mountUi();
        bodyMo.disconnect();
      }
    });
    bodyMo.observe(document.documentElement || document, { childList: true, subtree: true });
  }
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07b_cli_shell_ui.js <<<<<<<<<<<<<<<<<<<<


