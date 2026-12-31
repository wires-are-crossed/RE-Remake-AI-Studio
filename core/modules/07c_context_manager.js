// >>>>>>>>>>>>>>>>>>>> MODULE: 07c_context_manager.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07C: CONTEXT MANAGER MODAL === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  const C = Z?.uiCtrl;
  if (!Z || !C || !Z.registerModule('07c_context_manager', { name: 'Context Manager Modal' })) return;

  const { h, makeSvg, ICONS, fmtTime } = Z.dom;

  let ctxBackdropEl = null;
  let ctxSearchQuery = '';
  let ctxRoleFilter = 'all';
  let ctxCaseSensitive = false;
  let ctxRegexMode = false;
  let ctxSortMode = 'order'; // 'order' | 'tok_desc' | 'tok_asc'

  function closeContextManagerModal() {
    if (!ctxBackdropEl) return;
    const ref = ctxBackdropEl;
    ctxBackdropEl = null;
    ref._cleanup?.();
    ref.remove();
  }

  function refreshContextManagerIfOpen() {
    if (ctxBackdropEl && ctxBackdropEl.isConnected && typeof ctxBackdropEl._rerender === 'function') {
      ctxBackdropEl._rerender();
    }
  }

  function openContextManagerModal(focusSearch = false) {
    if (ctxBackdropEl && ctxBackdropEl.isConnected) {
      if (focusSearch) ctxBackdropEl._focusSearch?.();
      else closeContextManagerModal();
      return;
    }
    const host = document.getElementById('__zero_root') || document.body;
    const chat = Z.db?.getActiveChat?.();
    if (!host || !chat) return;

    let filterPopOpen = false;
    let deleteSelectMode = false;
    const selectedDeleteIds = new Set();
    let lastAnchorTurnId = null;
    let confirmDeleteStep = false;
    let visibleMsgOrder = [];
    const renderedCardRefs = new Map();

    const closeModal = () => closeContextManagerModal();
    const onKey = (e) => {
      if (document.querySelector('.zs-confirm-backdrop, .zs-prompt-modal-backdrop')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (filterPopOpen) {
          closeFilterPop();
          return;
        }
        if (confirmDeleteStep) {
          confirmDeleteStep = false;
          syncDelBar();
          return;
        }
        if (deleteSelectMode) {
          setDeleteMode(false);
          return;
        }
        closeModal();
      }
    };

    const backdrop = h('div', {
      className: 'zs-ctx-backdrop',
      onClick: (e) => { if (e.target === backdrop) closeModal(); },
    });
    const dialog = h('div', {
      className: 'zs-ctx-dialog',
      role: 'dialog',
      'aria-label': 'Context Manager & Smart Search',
      onClick: (e) => {
        e.stopPropagation();
        if (filterPopOpen && !filterWrap.contains(e.target)) closeFilterPop();
      },
    });

    const syncRecalcBtn = () => {
      const st = Z.tokens?.getRecalcState?.();
      if (st?.running) {
        recalcBtn.textContent = `Counting ${st.done}/${st.total}…`;
        recalcBtn.classList.add('is-active');
        recalcBtn.title = 'Click to stop API recalculation';
      } else {
        recalcBtn.textContent = 'Recalc API';
        recalcBtn.classList.remove('is-active');
        recalcBtn.title = 'Recalculate exact tokens for all messages via Google API';
      }
    };

    const recalcBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn',
      title: 'Recalculate exact tokens for all messages via Google API',
      textContent: 'Recalc API',
      onClick: () => {
        recalcBtn.blur();
        const st = Z.tokens?.getRecalcState?.();
        if (st?.running) {
          Z.tokens?.cancelRecalcActiveChat?.();
        } else {
          Z.tokens?.recalcActiveChatExactTokens?.();
        }
        syncRecalcBtn();
      },
    });

    const resetBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn',
      textContent: 'Reset filters',
      onClick: () => {
        resetBtn.blur();
        const msgs = Z.db.getActiveMessages?.() || [];
        const liveSummaryIds = Z.compactLinks?.getLiveSummaryIds?.(msgs) || new Set();
        let changed = false;
        let touchedAttOrCode = false;
        let touchedCompact = false;
        for (const m of msgs) {
          if (!m) continue;
          const isLiveCompSrc = Boolean(Z.compactLinks?.isCompactedIntoLiveSummary?.(m, liveSummaryIds));
          if (isLiveCompSrc) {
            if (!m.hidden) {
              m.hidden = true;
              changed = true;
            }
            continue;
          } else {
            if (m.compactedIntoId) {
              delete m.compactedIntoId;
              delete m.preCompactHidden;
              changed = true;
              touchedCompact = true;
            }
            if (m.hidden || m.shielded || typeof m.thoughtHidden === 'boolean') changed = true;
            delete m.hidden;
            delete m.shielded;
            delete m.thoughtHidden;
          }
          if (Array.isArray(m.omittedCodeBlocks) && m.omittedCodeBlocks.length) {
            delete m.omittedCodeBlocks;
            changed = true;
            touchedAttOrCode = true;
          }
          if (Array.isArray(m.attachments)) {
            for (const att of m.attachments) {
              if (att?.hidden || att?.trimmed) {
                if (att.hidden) att.hidden = false;
                if (att.trimmed) delete att.trimmed;
                changed = true;
                touchedAttOrCode = true;
              }
            }
          }
        }
        Z.compactLinks?.syncSummaryCounts?.(msgs);
        syncCtxGlobalToggles();
        ctxSearchQuery = '';
        ctxRoleFilter = 'all';
        ctxCaseSensitive = false;
        ctxRegexMode = false;
        ctxSortMode = 'order';
        searchInp.value = '';
        if (changed) {
          Z.db.markChatDirty(chat.id);
          if (touchedAttOrCode) C.renderChatMessages();
          else Z.turns?.syncTurnContextStates?.();
          if (touchedCompact) Z.emit('compact:changed', { chatId: chat.id });
          Z.tokens?.scheduleTokenRefresh?.(true);
        }
        renderList();
        Z.io?.showToast?.('Context filters reset');
      },
    });

    const delModeIcoSlot = h('span', { style: 'display:inline-flex;align-items:center;' }, makeSvg(ICONS.trash, 15));
    const delModeLbl = h('span', { textContent: 'Delete messages' });
    const delModeBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn is-danger',
      title: 'Select specific messages to permanently delete from chat',
      onClick: () => {
        delModeBtn.blur();
        setDeleteMode(!deleteSelectMode);
      },
    }, delModeIcoSlot, delModeLbl);

    const closeBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-close',
      title: 'Close (Esc)',
      onClick: closeModal,
    }, makeSvg(ICONS.close, 18));

    const syncCtxGlobalToggles = () => {
      const p = Z.db?.store?.prefs || {};
      collapseCodeToggleBtn.classList.toggle('is-active', Boolean(p.collapseAllCode));
      collapseCodeToggleBtn.title = p.collapseAllCode
        ? 'Code blocks collapsed — click to expand all'
        : 'Collapse all code blocks across this chat';
      hideThoughtsToggleBtn.classList.toggle('is-active', Boolean(p.hideThoughtsCtx));
      hideThoughtsToggleBtn.title = p.hideThoughtsCtx
        ? 'Unprotected thoughts excluded from context — click to include'
        : 'Exclude all unprotected model thoughts from AI context';
    };
    const collapseCodeToggleBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn',
      textContent: 'Collapse code',
      onClick: () => {
        collapseCodeToggleBtn.blur();
        Z.tokens?.applyCollapseAllCode?.(!Z.db?.store?.prefs?.collapseAllCode);
        syncCtxGlobalToggles();
        renderList();
      },
    });
    const hideThoughtsToggleBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn',
      textContent: 'Hide thoughts',
      onClick: () => {
        hideThoughtsToggleBtn.blur();
        Z.tokens?.applyHideThoughtsToggle?.(!Z.db?.store?.prefs?.hideThoughtsCtx);
        syncCtxGlobalToggles();
        renderList();
      },
    });
    syncCtxGlobalToggles();

    const hdr = h('div', { className: 'zs-ctx-hdr' },
      h('div', { className: 'zs-ctx-hdr-actions' }, recalcBtn, resetBtn, collapseCodeToggleBtn, hideThoughtsToggleBtn, delModeBtn),
      closeBtn
    );

    const barFill = h('div', { className: 'zs-ctx-bar-fill' });
    const statsRow = h('div', { className: 'zs-ctx-stats-row' });
    const budget = h('div', { className: 'zs-ctx-budget' },
      h('div', { className: 'zs-ctx-bar-track' }, barFill),
      statsRow
    );

    const searchInp = h('input', {
      type: 'text',
      className: 'zs-ctx-search-inp',
      placeholder: 'Search messages, files, thoughts...',
      value: ctxSearchQuery,
      onInput: () => {
        ctxSearchQuery = searchInp.value;
        renderList();
      },
    });
    const clearSearchBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-search-clear',
      title: 'Clear search',
      textContent: '×',
      onClick: () => {
        ctxSearchQuery = '';
        searchInp.value = '';
        renderList();
        searchInp.focus();
      },
    });
    const searchBox = h('div', { className: 'zs-ctx-search-box' },
      h('span', { className: 'zs-ctx-search-ico' }, makeSvg(ICONS.search, 16)),
      searchInp,
      clearSearchBtn
    );

    const filterDefs = [
      ['all', 'All'],
      ['user', '👤 User'],
      ['files', '📎 Files'],
      ['model', '🤖 Model'],
      ['thoughts', '✨ Thoughts'],
      ['code', '</> Code'],
      ['hidden', 'Hidden'],
      ['shielded', 'Shielded'],
    ];
    const filterBtns = {};
    const filterTabs = h('div', { className: 'zs-ctx-filter-tabs' });
    for (const [id, label] of filterDefs) {
      const b = h('button', {
        type: 'button',
        className: 'zs-ctx-pill-btn',
        textContent: label,
        onClick: () => {
          b.blur();
          ctxRoleFilter = id;
          renderList();
        },
      });
      filterBtns[id] = b;
      filterTabs.appendChild(b);
    }
    const caseBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn',
      title: 'Case sensitive',
      textContent: 'Aa',
      onClick: () => { caseBtn.blur(); ctxCaseSensitive = !ctxCaseSensitive; renderList(); },
    });
    const regexBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn',
      title: 'Regular expression',
      textContent: '.*',
      onClick: () => { regexBtn.blur(); ctxRegexMode = !ctxRegexMode; renderList(); },
    });
    const filterPop = h('div', { className: 'zs-ctx-filter-pop', hidden: true },
      filterTabs,
      h('div', { className: 'zs-ctx-filter-opt-row' }, caseBtn, regexBtn)
    );
    filterPop.hidden = true;

    const closeFilterPop = () => {
      if (!filterPopOpen) return;
      filterPopOpen = false;
      filterPop.hidden = true;
      filterToggleBtn.classList.remove('is-open');
    };
    const filterToggleBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn',
      title: 'Filters & Search options',
      textContent: 'Filter ▾',
      onClick: (e) => {
        e.stopPropagation();
        filterToggleBtn.blur();
        filterPopOpen = !filterPopOpen;
        filterPop.hidden = !filterPopOpen;
        filterToggleBtn.classList.toggle('is-open', filterPopOpen);
      },
    });
    const filterWrap = h('div', { className: 'zs-ctx-filter-wrap' }, filterToggleBtn, filterPop);

    const sortLabels = { order: 'Sort: # 1→N', tok_desc: 'Sort: Tokens ↓', tok_asc: 'Sort: Tokens ↑' };
    const sortBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-pill-btn',
      title: 'Cycle sort order: Turn # (1→N) / Tokens descending / Tokens ascending',
      textContent: sortLabels[ctxSortMode] || 'Sort: # 1→N',
      onClick: () => {
        sortBtn.blur();
        ctxSortMode = ctxSortMode === 'order' ? 'tok_desc' : (ctxSortMode === 'tok_desc' ? 'tok_asc' : 'order');
        renderList();
      },
    });

    const searchBar = h('div', { className: 'zs-ctx-search-bar' }, searchBox, filterWrap, sortBtn);
    const listEl = h('div', { className: 'zs-ctx-list' });

    const delInfoEl = h('div', { className: 'zs-ctx-del-info' });
    const delActionsEl = h('div', { className: 'zs-ctx-del-actions' });
    const delBar = h('div', { className: 'zs-ctx-del-bar' }, delInfoEl, delActionsEl);

    const selAllBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-del-btn',
      textContent: 'Select all',
      onClick: () => {
        selAllBtn.blur();
        confirmDeleteStep = false;
        for (const id of visibleMsgOrder) selectedDeleteIds.add(id);
        if (visibleMsgOrder.length) lastAnchorTurnId = visibleMsgOrder[visibleMsgOrder.length - 1];
        syncDeleteSelectionUi();
      },
    });
    const clearSelBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-del-btn',
      textContent: 'Clear',
      onClick: () => {
        clearSelBtn.blur();
        confirmDeleteStep = false;
        selectedDeleteIds.clear();
        lastAnchorTurnId = null;
        syncDeleteSelectionUi();
      },
    });
    const execDelBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-del-btn is-exec',
      textContent: 'Delete (0)',
      onClick: () => {
        execDelBtn.blur();
        if (!selectedDeleteIds.size) return;
        confirmDeleteStep = true;
        syncDelBar();
      },
    });
    const backConfirmBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-del-btn',
      textContent: 'Back',
      onClick: () => {
        backConfirmBtn.blur();
        confirmDeleteStep = false;
        syncDelBar();
      },
    });
    const confirmDelBtn = h('button', {
      type: 'button',
      className: 'zs-ctx-del-btn is-confirm-yes',
      textContent: 'Confirm Delete',
      onClick: () => {
        confirmDelBtn.blur();
        if (Z.rpc?.isChatGenerating?.(chat.id)) {
          Z.io?.showToast?.('Stop generation before deleting messages');
          return;
        }
        const msgs = Z.db.getActiveMessages?.() || [];
        const before = msgs.length;
        const kept = msgs.filter(m => !selectedDeleteIds.has(m.id));
        const removed = before - kept.length;
        if (removed > 0) {
          msgs.length = 0;
          msgs.push(...kept);
          const healRes = Z.compactLinks?.healOrphanedCompactedRefs?.(msgs);
          chat.messageCount = msgs.length;
          Z.db.markChatDirty(chat.id);
          if (healRes?.healedCount > 0) Z.emit('compact:changed', { chatId: chat.id });
          C.renderChatMessages();
          C.renderChatsList();
          Z.tokens?.scheduleTokenRefresh?.(true);
          C.renderStatus();
          const healNote = healRes?.healedCount > 0
            ? ` · restored ${healRes.healedCount} compacted turn${healRes.healedCount === 1 ? '' : 's'}`
            : '';
          Z.io?.showToast?.(`Deleted ${removed} message${removed === 1 ? '' : 's'}${healNote}`);
        }
        selectedDeleteIds.clear();
        lastAnchorTurnId = null;
        confirmDeleteStep = false;
        setDeleteMode(false);
      },
    });

    const syncDelBar = () => {
      delBar.classList.toggle('is-open', deleteSelectMode);
      if (!deleteSelectMode) return;
      const totalVis = visibleMsgOrder.length;
      const selCount = selectedDeleteIds.size;
      if (confirmDeleteStep && selCount > 0) {
        delInfoEl.replaceChildren(
          h('span', {
            className: 'zs-ctx-del-confirm-msg',
            textContent: `Delete ${selCount} selected message${selCount === 1 ? '' : 's'}?`,
          })
        );
        delActionsEl.replaceChildren(backConfirmBtn, confirmDelBtn);
      } else {
        confirmDeleteStep = false;
        delInfoEl.replaceChildren(
          h('span', { textContent: `${selCount} selected` }),
          h('span', { className: 'is-sub', textContent: `(${totalVis} shown · Shift+click range)` })
        );
        const allVisSelected = totalVis > 0 && visibleMsgOrder.every(id => selectedDeleteIds.has(id));
        selAllBtn.disabled = totalVis === 0 || allVisSelected;
        clearSelBtn.disabled = selCount === 0;
        execDelBtn.disabled = selCount === 0;
        execDelBtn.textContent = `Delete (${selCount})`;
        delActionsEl.replaceChildren(selAllBtn, clearSelBtn, execDelBtn);
      }
    };

    const syncDeleteSelectionUi = () => {
      for (const [tid, ref] of renderedCardRefs.entries()) {
        const checked = selectedDeleteIds.has(tid);
        ref.card.classList.toggle('is-del-selected', deleteSelectMode && checked);
        if (ref.chk) {
          ref.chk.classList.toggle('is-checked', checked);
          ref.chk.setAttribute('aria-checked', String(checked));
        }
      }
      syncDelBar();
    };

    const setDeleteMode = (on) => {
      const next = Boolean(on);
      if (deleteSelectMode === next) return;
      deleteSelectMode = next;
      confirmDeleteStep = false;
      if (!next) {
        selectedDeleteIds.clear();
        lastAnchorTurnId = null;
      }
      delModeBtn.classList.toggle('is-active', next);
      delModeIcoSlot.replaceChildren(makeSvg(next ? ICONS.close : ICONS.trash, 15));
      delModeLbl.textContent = next ? 'Cancel delete' : 'Delete messages';
      renderList();
    };

    const toggleSelectTurn = (msgId, shiftKey) => {
      if (!msgId) return;
      confirmDeleteStep = false;
      if (shiftKey && lastAnchorTurnId && lastAnchorTurnId !== msgId) {
        const a = visibleMsgOrder.indexOf(lastAnchorTurnId);
        const b = visibleMsgOrder.indexOf(msgId);
        if (a !== -1 && b !== -1) {
          const lo = Math.min(a, b);
          const hi = Math.max(a, b);
          const targetState = selectedDeleteIds.has(lastAnchorTurnId);
          for (let k = lo; k <= hi; k++) {
            if (targetState) selectedDeleteIds.add(visibleMsgOrder[k]);
            else selectedDeleteIds.delete(visibleMsgOrder[k]);
          }
          syncDeleteSelectionUi();
          return;
        }
      }
      if (selectedDeleteIds.has(msgId)) selectedDeleteIds.delete(msgId);
      else selectedDeleteIds.add(msgId);
      lastAnchorTurnId = msgId;
      syncDeleteSelectionUi();
    };

    const buildSearchMatcher = () => {
      const q = ctxSearchQuery.trim();
      if (!q) return null;
      if (ctxRegexMode) {
        try {
          return new RegExp(q, ctxCaseSensitive ? 'g' : 'gi');
        } catch (_) {
          return { invalid: true };
        }
      }
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(escaped, ctxCaseSensitive ? 'g' : 'gi');
    };

    const appendHighlightedText = (parent, textStr, re) => {
      if (!textStr) return;
      if (!re || re.invalid) {
        parent.textContent = textStr;
        return;
      }
      re.lastIndex = 0;
      let last = 0;
      let match;
      let count = 0;
      while ((match = re.exec(textStr)) !== null && count < 12) {
        if (!match[0]) { re.lastIndex++; continue; }
        if (match.index > last) parent.appendChild(document.createTextNode(textStr.slice(last, match.index)));
        const mk = document.createElement('mark');
        mk.textContent = match[0];
        parent.appendChild(mk);
        last = match.index + match[0].length;
        count++;
      }
      if (last < textStr.length) parent.appendChild(document.createTextNode(textStr.slice(last)));
    };

    const fmtSpaced = (n) => Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const fmtTokCompact = Z.tokens?.formatTokCompact || ((n) => String(Math.round(Number(n) || 0)));

    const renderList = () => {
      const liveChat = Z.db?.getActiveChat?.();
      if (!liveChat || !backdrop.isConnected) return;
      const msgs = Z.db.getActiveMessages?.() || [];
      const prefs = Z.db.store?.prefs || {};
      const modelId = prefs.modelId || '';
      const hdrSum = Z.tokens?.computeHeaderSummary?.() || {
        totalSent: 0, limit: 1048576, pct: 0, sysTokens: 0, historySent: 0, draftTokens: 0, savedTokens: 0, exactAll: true,
      };

      const draftTxt = Z.uiRefs?.composerTa ? (Z.uiRefs.composerTa.value || '') : '';
      const draftTxtTok = draftTxt.trim() ? (Z.tokens?.getTextTokenInfo?.(draftTxt, 'user')?.tokens || 0) : 0;
      const draftAtts = Z.db?.getDraftAttachments?.(liveChat.id) || [];
      let draftFileTok = 0;
      for (const a of draftAtts) {
        if (!a || a.hidden) continue;
        draftFileTok += (Z.tokens?.getAttachmentTokenInfo?.(a, modelId)?.tokens || 0);
      }

      let userTokens = draftTxtTok;
      let fileTokens = draftFileTok;
      let modelTokens = 0;
      let thoughtTokens = 0;

      const rowModels = [];
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (!m) continue;
        const mi = Z.tokens?.getMessageTokenInfo?.(m) || {
          sent: 0, fullBodyTokens: 0, effBodyTokens: 0, exact: true, saved: 0, thoughtTok: 0, thoughtActive: 0, excluded: Boolean(m.hidden),
        };
        const atts = Array.isArray(m.attachments) ? m.attachments : [];
        let attActiveTok = 0;
        let attFullTok = 0;
        for (const a of atts) {
          if (!a) continue;
          const ai = Z.tokens?.getAttachmentTokenInfo?.(a, modelId)?.tokens || 0;
          attFullTok += ai;
          if (!a.hidden) attActiveTok += ai;
        }
        const textActiveTok = Math.max(0, mi.effBodyTokens - attActiveTok);
        if (!m.hidden && !mi.excluded) {
          if (m.role === 'user') userTokens += textActiveTok;
          else modelTokens += textActiveTok;
          fileTokens += attActiveTok;
        }
        thoughtTokens += Math.max(0, mi.thoughtActive || 0);

        rowModels.push({
          idx: i,
          num: i + 1,
          msg: m,
          isThought: false,
          info: mi,
          atts,
          attFullTok,
          attActiveTok,
          fences: m.text ? (Z.tokens?.findCodeFencesInText?.(m.text) || []) : [],
          sentTok: mi.sent,
          baseTok: mi.fullBodyTokens,
        });

        if (m.thought && m.thought.trim()) {
          const thExcl = Z.tokens?.isThoughtExcluded?.(m, prefs) ?? Boolean(m.hidden);
          rowModels.push({
            idx: i,
            num: i + 1,
            msg: m,
            isThought: true,
            info: mi,
            atts: [],
            attFullTok: 0,
            attActiveTok: 0,
            fences: [],
            thExcl,
            sentTok: thExcl ? 0 : mi.thoughtTok,
            baseTok: mi.thoughtTok,
          });
        }
      }

      const pct = Math.min(100, (hdrSum.totalSent / Math.max(1, hdrSum.limit)) * 100);
      barFill.style.width = `${pct.toFixed(1)}%`;
      barFill.classList.toggle('is-warn', pct >= 80 && pct < 95);
      barFill.classList.toggle('is-danger', pct >= 95);

      const totPrefix = hdrSum.exactAll ? '' : '~';
      const totChildren = [
        'Total: ',
        h('strong', { textContent: `${totPrefix}${hdrSum.totalSent.toLocaleString('en-US')} / ${hdrSum.limit.toLocaleString('en-US')} (${pct.toFixed(1)}%)` }),
      ];
      if (hdrSum.savedTokens > 0) {
        totChildren.push(' ');
        totChildren.push(h('span', { className: 'zs-hdr-tok-saved', textContent: `-${fmtTokCompact(hdrSum.savedTokens)}` }));
      }
      const totEl = h('div', null, ...totChildren);
      const makeCat = (ico, title, val) => h('span', { title }, `${ico} `, h('strong', { textContent: fmtSpaced(val) }));
      const sep = () => h('span', { className: 'zs-ctx-stat-sep', textContent: '|' });
      const breakdownEl = h('div', { className: 'zs-ctx-stats-breakdown' },
        makeCat('⚙️', 'System instructions', hdrSum.sysTokens),
        sep(),
        makeCat('👤', 'User messages & draft', userTokens),
        sep(),
        makeCat('📎', 'Files & attachments', fileTokens),
        sep(),
        makeCat('🤖', 'Model responses', modelTokens),
        sep(),
        makeCat('✨', 'Thoughts (active)', thoughtTokens)
      );
      statsRow.replaceChildren(totEl, breakdownEl);

      for (const [id] of filterDefs) filterBtns[id].classList.toggle('is-active', ctxRoleFilter === id);
      const hasAnyPopFilter = ctxRoleFilter !== 'all' || ctxCaseSensitive || ctxRegexMode;
      filterToggleBtn.classList.toggle('is-active', hasAnyPopFilter);
      const activeFilterLabel = ctxRoleFilter !== 'all' ? (filterDefs.find(([id]) => id === ctxRoleFilter)?.[1] || 'Filter') : 'Filter';
      filterToggleBtn.textContent = `${activeFilterLabel} ▾`;
      sortBtn.textContent = sortLabels[ctxSortMode] || 'Sort: # 1→N';
      sortBtn.classList.toggle('is-active', ctxSortMode !== 'order');
      caseBtn.classList.toggle('is-active', ctxCaseSensitive);
      regexBtn.classList.toggle('is-active', ctxRegexMode);
      clearSearchBtn.style.display = ctxSearchQuery ? '' : 'none';

      const matcher = buildSearchMatcher();
      if (matcher?.invalid) {
        listEl.replaceChildren(h('div', { className: 'zs-ctx-item', textContent: 'Invalid regular expression pattern.' }));
        return;
      }

      const items = [];
      for (const row of rowModels) {
        const m = row.msg;
        const hasFiles = !row.isThought && row.atts.length > 0;
        const hasCompressedCode = !row.isThought && Array.isArray(m.omittedCodeBlocks) && m.omittedCodeBlocks.length > 0;
        const hasHiddenAtt = !row.isThought && row.atts.some(a => a?.hidden);
        const isRowExcluded = row.isThought ? row.thExcl : Boolean(m.hidden || row.info.excluded);

        if (ctxRoleFilter === 'user' && (row.isThought || m.role !== 'user')) continue;
        if (ctxRoleFilter === 'files' && !hasFiles) continue;
        if (ctxRoleFilter === 'model' && (row.isThought || m.role !== 'model')) continue;
        if (ctxRoleFilter === 'thoughts' && !row.isThought) continue;
        if (ctxRoleFilter === 'code' && !row.fences.length) continue;
        if (ctxRoleFilter === 'hidden' && !isRowExcluded && !hasCompressedCode && !hasHiddenAtt) continue;
        if (ctxRoleFilter === 'shielded' && !m.shielded) continue;

        const rawBody = row.isThought ? String(m.thought || '') : String(m.text || '');
        const attNames = hasFiles ? row.atts.map(a => a?.name || a?.kind || 'file').join(', ') : '';
        const searchHay = hasFiles && attNames ? `${attNames}\n${rawBody}` : rawBody;
        let displayText = rawBody || (hasFiles ? `Attachments: ${attNames}` : '(Empty turn)');
        if (matcher) {
          matcher.lastIndex = 0;
          const mMain = matcher.exec(searchHay);
          if (!mMain) continue;
          const start = Math.max(0, mMain.index - 90);
          const slice = searchHay.slice(start, start + 420);
          displayText = (start > 0 ? '…' : '') + slice.replace(/\s+/g, ' ') + (start + 420 < searchHay.length ? '…' : '');
        } else {
          displayText = displayText.replace(/\s+/g, ' ').trim();
          if (displayText.length > 420) displayText = displayText.slice(0, 420) + '…';
        }
        items.push({ row, displayText, hasFiles, isRowExcluded, hasCompressedCode });
      }

      if (ctxSortMode !== 'order') {
        const dir = ctxSortMode === 'tok_desc' ? -1 : 1;
        const tokKey = (r) => (ctxRoleFilter === 'hidden' ? r.baseTok : r.sentTok);
        items.sort((a, b) => {
          const d = (tokKey(a.row) - tokKey(b.row)) * dir;
          if (d !== 0) return d;
          const db = (a.row.baseTok - b.row.baseTok) * dir;
          if (db !== 0) return db;
          return (a.row.num - b.row.num) || (a.row.isThought ? 1 : -1);
        });
      }

      renderedCardRefs.clear();
      const seenMsgIds = new Set();
      visibleMsgOrder = [];
      for (const it of items) {
        if (!it.row.isThought && !seenMsgIds.has(it.row.msg.id)) {
          seenMsgIds.add(it.row.msg.id);
          visibleMsgOrder.push(it.row.msg.id);
        }
      }
      const validIds = new Set(msgs.map(m => m.id));
      for (const sid of Array.from(selectedDeleteIds)) {
        if (!validIds.has(sid)) selectedDeleteIds.delete(sid);
      }

      const frag = document.createDocumentFragment();
      const maxRender = 250;
      for (let i = 0; i < Math.min(items.length, maxRender); i++) {
        const { row, displayText, hasFiles, isRowExcluded, hasCompressedCode } = items[i];
        const m = row.msg;
        const isDelSel = deleteSelectMode && !row.isThought && selectedDeleteIds.has(m.id);
        const pctShare = hdrSum.limit > 0 ? ((row.sentTok / hdrSum.limit) * 100).toFixed(1) : '0.0';

        const card = h('div', {
          className: `zs-ctx-item${isRowExcluded ? ' is-excluded' : ''}${m.shielded && !row.isThought ? ' is-protected' : ''}${isDelSel ? ' is-del-selected' : ''}`,
        });

        const roleCls = row.isThought ? 'thought' : (m.role === 'user' ? 'user' : 'model');
        const roleLabel = row.isThought
          ? `#${row.num} ✨ Thought`
          : (m.role === 'user' ? `#${row.num} 👤 User` : `#${row.num} 🤖 Model`);
        const fileTag = hasFiles
          ? h('span', {
              className: 'zs-ctx-role file',
              title: row.atts.map(a => a?.name || 'file').join(', '),
              textContent: row.atts.length === 1 ? `📎 ${row.atts[0]?.name || 'File'}` : `📎 ${row.atts.length} files`,
            })
          : null;

        const exactPre = (row.isThought ? row.info.thoughtExact : row.info.exact) ? '' : '~';
        const tokText = isRowExcluded
          ? `Hidden (${exactPre}${fmtTokCompact(row.baseTok)} tok)`
          : (row.sentTok < row.baseTok
            ? `${exactPre}${row.baseTok.toLocaleString('en-US')} → ${row.sentTok.toLocaleString('en-US')} tok (${pctShare}%)`
            : `${exactPre}${row.sentTok.toLocaleString('en-US')} tok (${pctShare}%)`);
        const tokPill = h('span', {
          className: `zs-ctx-tok-pill${isRowExcluded ? ' is-filtered' : (hasCompressedCode ? ' is-compressed' : '')}`,
          textContent: tokText,
        });
        const metaRow = h('div', { className: 'zs-ctx-item-meta' },
          h('span', { className: `zs-ctx-role ${roleCls}`, textContent: roleLabel }),
          fileTag,
          tokPill
        );

        let ctrls;
        let delChkBtn = null;
        if (deleteSelectMode && !row.isThought) {
          delChkBtn = h('button', {
            type: 'button',
            role: 'checkbox',
            'aria-checked': String(isDelSel),
            className: `zs-ctx-del-chk${isDelSel ? ' is-checked' : ''}`,
            title: 'Select message (Shift+click for range)',
            onMousedown: (e) => { if (e.shiftKey) e.preventDefault(); },
            onClick: (e) => {
              e.stopPropagation();
              delChkBtn.blur();
              toggleSelectTurn(m.id, e.shiftKey);
            },
          }, makeSvg(ICONS.check, 15));
          ctrls = h('div', { className: 'zs-ctx-item-ctrls' }, delChkBtn);
        } else if (row.isThought) {
          const thEyeB = h('button', {
            type: 'button',
            className: `zs-ctx-icon-btn is-eye${row.thExcl ? ' is-active' : ''}`,
            title: m.hidden
              ? 'Parent turn is hidden from AI context'
              : (row.thExcl ? 'Include thoughts in AI context' : 'Exclude thoughts from AI context'),
            onClick: (e) => {
              e.stopPropagation();
              thEyeB.blur();
              if (m.hidden) {
                Z.io?.showToast?.('Parent message is excluded — unhide the turn first');
                return;
              }
              m.thoughtHidden = !row.thExcl;
              Z.db.markChatDirty(liveChat.id);
              Z.turns?.syncTurnContextStates?.();
              renderList();
            },
          }, makeSvg(row.thExcl ? ICONS.eyeOff : ICONS.eye, 15));
          ctrls = h('div', { className: 'zs-ctx-item-ctrls' }, thEyeB);
        } else {
          const shieldB = h('button', {
            type: 'button',
            className: `zs-ctx-icon-btn is-shield${m.shielded ? ' is-active' : ''}`,
            title: m.shielded ? 'Unlock (allow "Hide above")' : 'Lock (protect from "Hide above")',
            onClick: (e) => {
              e.stopPropagation();
              shieldB.blur();
              m.shielded = !m.shielded;
              let detached = false;
              if (m.shielded) {
                m.hidden = false;
                detached = Boolean(Z.compactLinks?.detachCompactedSource?.(m, Z.db.getActiveMessages?.() || []));
              }
              Z.db.markChatDirty(liveChat.id);
              Z.turns?.syncTurnContextStates?.();
              if (detached) Z.emit('compact:changed', { chatId: liveChat.id });
              renderList();
            },
          }, makeSvg(m.shielded ? ICONS.lock : ICONS.lockOpen, 15));

          const eyeB = h('button', {
            type: 'button',
            className: `zs-ctx-icon-btn is-eye${m.hidden ? ' is-active' : ''}`,
            title: m.shielded ? 'Locked (protected) — unlock first' : (m.hidden ? 'Hidden from context — click to show' : 'In context — click to hide'),
            onClick: (e) => {
              e.stopPropagation();
              eyeB.blur();
              if (m.shielded) {
                Z.io?.showToast?.('Message is locked (protected) — unlock first');
                return;
              }
              m.hidden = !m.hidden;
              const detached = !m.hidden && Boolean(Z.compactLinks?.detachCompactedSource?.(m, Z.db.getActiveMessages?.() || []));
              Z.db.markChatDirty(liveChat.id);
              Z.turns?.syncTurnContextStates?.();
              if (detached) Z.emit('compact:changed', { chatId: liveChat.id });
              renderList();
            },
          }, makeSvg(m.hidden ? ICONS.eyeOff : ICONS.eye, 15));

          const eyeUpB = h('button', {
            type: 'button',
            className: 'zs-ctx-icon-btn is-eyeup',
            title: 'Hide this turn & all above (respects Lock)',
            onClick: (e) => {
              e.stopPropagation();
              eyeUpB.blur();
              Z.turns?.hideAboveFrom?.(row.idx);
              renderList();
            },
          }, makeSvg(ICONS.eyeUp, 15));

          ctrls = h('div', { className: 'zs-ctx-item-ctrls' }, shieldB, eyeB, eyeUpB);
        }

        if (!row.isThought) {
          renderedCardRefs.set(m.id, { card, chk: delChkBtn });
        }

        const snipEl = h('div', { className: 'zs-ctx-snippet' });
        appendHighlightedText(snipEl, displayText, matcher);

        const mainArea = h('div', {
          className: 'zs-ctx-item-main',
          title: deleteSelectMode && !row.isThought ? 'Click to select (Shift+click for range)' : 'Click to jump to turn in chat',
          onMousedown: (e) => {
            if (deleteSelectMode && !row.isThought && e.shiftKey) e.preventDefault();
          },
          onClick: (e) => {
            if (deleteSelectMode && !row.isThought) {
              e.preventDefault();
              toggleSelectTurn(m.id, e.shiftKey);
              return;
            }
            closeModal();
            C.jumpToTurnById(m.id, row.isThought);
          },
        }, h('div', { className: 'zs-ctx-item-head' }, metaRow, ctrls), snipEl);

        card.appendChild(mainArea);

        if (hasFiles) {
          const attList = h('div', { className: 'zs-ctx-att-list' });
          for (const att of row.atts) {
            if (!att) continue;
            const ai = Z.tokens?.getAttachmentTokenInfo?.(att, modelId) || { tokens: 0, exact: true };
            const srcLbl = att.kind === 'text' ? 'Inline' : (att.driveId ? 'Drive' : 'Local');
            const kindLbl = att.kind === 'pdf'
              ? `PDF${att.pageCount ? ` · ${att.pageCount}p` : ''}`
              : (att.kind === 'image'
                ? 'IMG'
                : (att.kind === 'video'
                  ? 'VID'
                  : (att.kind === 'audio' ? 'AUD' : 'TXT')));
            const attPre = ai.exact ? '' : '~';
            const canTrimAtt = att.kind === 'text' && Boolean(
              Z.tokens?.isTextTrimmable
                ? Z.tokens.isTextTrimmable(att.text)
                : (String(att.text || '').replace(/\r\n?/g, '\n').split('\n').length >= 20)
            );
            const attTrimmed = Boolean(canTrimAtt && att.trimmed);
            const attEye = !deleteSelectMode ? h('button', {
              type: 'button',
              className: `zs-ctx-icon-btn is-eye${att.hidden ? ' is-active' : ''}`,
              title: att.hidden ? 'Include attachment in AI context' : 'Exclude attachment from AI context',
              onClick: (e) => {
                e.stopPropagation();
                attEye.blur();
                att.hidden = !att.hidden;
                Z.db.markChatDirty(liveChat.id);
                Z.turns?.patchTurnCard?.(m.id);
                Z.tokens?.scheduleTokenRefresh?.(true);
                renderList();
              },
            }, makeSvg(att.hidden ? ICONS.eyeOff : ICONS.eye, 13)) : null;
            const attTrimBtn = !deleteSelectMode && canTrimAtt ? h('button', {
              type: 'button',
              className: `zs-ctx-icon-btn is-trim${attTrimmed ? ' is-active' : ''}`,
              title: attTrimmed ? 'Restore full file in AI context' : 'Trim file middle in AI context (keep head & tail)',
              onClick: (e) => {
                e.stopPropagation();
                attTrimBtn.blur();
                att.trimmed = !att.trimmed;
                Z.db.markChatDirty(liveChat.id);
                Z.turns?.patchTurnCard?.(m.id);
                Z.tokens?.scheduleTokenRefresh?.(true);
                renderList();
              },
            }, makeSvg(ICONS.trimCut || ICONS.eye, 13)) : null;
            const origTok = ai.origTokens ?? ai.tokens;
            const showTrim = !att.hidden && attTrimmed && ai.trimmed && origTok > ai.tokens;
            attList.appendChild(h('div', { className: `zs-ctx-att-row${att.hidden ? ' is-excluded' : (attTrimmed ? ' is-compressed' : '')}` },
              h('div', { className: 'zs-ctx-cb-info' },
                h('strong', { textContent: kindLbl }),
                h('span', { className: 'zs-ctx-cb-prev', textContent: `${att.name || 'file'} (${srcLbl})`, title: att.name || '' }),
                h('span', {
                  className: `zs-ctx-tok-pill${att.hidden ? ' is-filtered' : (showTrim ? ' is-compressed' : '')}`,
                  textContent: att.hidden
                    ? `Hidden (${attPre}${fmtTokCompact(origTok)} tok)`
                    : (showTrim ? `${attPre}${fmtTokCompact(origTok)} → ${fmtTokCompact(ai.tokens)} tok` : `${attPre}${fmtTokCompact(ai.tokens)} tok`),
                })
              ),
              attTrimBtn,
              attEye
            ));
          }
          card.appendChild(attList);
        }

        if (!row.isThought && row.fences.length > 0) {
          const cbList = h('div', { className: 'zs-ctx-cb-list' });
          for (const sp of row.fences) {
            const cbTrimmable = Boolean(
              Z.tokens?.isTextTrimmable
                ? Z.tokens.isTextTrimmable(sp.content)
                : (String(sp.content || '').replace(/\r\n?/g, '\n').split('\n').length >= 20)
            );
            const isComp = Boolean(cbTrimmable && (Z.tokens?.isCodeBlockOmitted?.(m, sp.idx) || false));
            const st = Z.tokens?.getCodeBlockTokenInfo?.(sp.content, isComp) || { orig: 0, compressed: 0, exact: true, trimmed: false };
            const firstLine = String(sp.content || '').trim().split('\n')[0]?.replace(/\s+/g, ' ').slice(0, 180) || '';
            const cbTitle = sp.lang ? `#${sp.idx + 1} ${sp.lang}` : `#${sp.idx + 1}`;
            const cbPre = st.exact ? '' : '~';
            const cbEye = !deleteSelectMode && cbTrimmable ? h('button', {
              type: 'button',
              className: `zs-ctx-icon-btn is-trim${isComp ? ' is-active' : ''}`,
              title: isComp ? 'Send full code block to AI' : 'Trim code block for AI (keep head & tail lines)',
              onClick: (e) => {
                e.stopPropagation();
                cbEye.blur();
                Z.tokens?.toggleCodeBlockOmission?.(m.id, sp.idx);
                renderList();
              },
            }, makeSvg(ICONS.trimCut || ICONS.eye, 13)) : null;
            cbList.appendChild(h('div', { className: `zs-ctx-cb-row${isComp ? ' is-compressed' : ''}` },
              h('div', { className: 'zs-ctx-cb-info' },
                h('strong', { textContent: cbTitle }),
                h('span', { className: 'zs-ctx-cb-prev', textContent: firstLine }),
                h('span', {
                  className: `zs-ctx-tok-pill${st.trimmed ? ' is-compressed' : ''}`,
                  textContent: st.trimmed ? `${cbPre}${fmtTokCompact(st.orig)} → ${fmtTokCompact(st.compressed)} tok` : `${cbPre}${fmtTokCompact(st.orig)} tok`,
                })
              ),
              cbEye
            ));
          }
          card.appendChild(cbList);
        }

        frag.appendChild(card);
      }

      if (items.length > maxRender) {
        frag.appendChild(h('div', { className: 'zs-ctx-item', textContent: `Showing first ${maxRender} of ${items.length} items — refine search or filters to see more.` }));
      } else if (!items.length) {
        frag.appendChild(h('div', { className: 'zs-ctx-item', textContent: 'No matching context items found.' }));
      }

      listEl.replaceChildren(frag);
      syncDelBar();
      syncRecalcBtn();
    };

    const offRecalcProgress = Z.on?.('tokens:recalc-progress', (st) => {
      if (!backdrop.isConnected) return;
      syncRecalcBtn();
      if (!st?.running || st.done === st.total || st.done % 6 === 0) {
        renderList();
      }
    });

    dialog.append(hdr, budget, searchBar, delBar, listEl);
    backdrop.appendChild(dialog);
    backdrop._rerender = renderList;
    backdrop._focusSearch = () => { searchInp.focus(); searchInp.select(); };
    backdrop._cleanup = () => {
      document.removeEventListener('keydown', onKey, true);
      if (typeof offRecalcProgress === 'function') offRecalcProgress();
    };

    ctxBackdropEl = backdrop;
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
    renderList();
    Z.tokens?.scheduleTokenRefresh?.(false);

    if (focusSearch) {
      requestAnimationFrame(() => {
        if (searchInp.isConnected) { searchInp.focus(); searchInp.select(); }
      });
    }
  }

  Object.assign(C, {
    openContextManagerModal,
    closeContextManagerModal,
    refreshContextManagerIfOpen,
  });
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07c_context_manager.js <<<<<<<<<<<<<<<<<<<<
