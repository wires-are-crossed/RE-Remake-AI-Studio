// >>>>>>>>>>>>>>>>>>>> MODULE: 06_turn_cards.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 06: MESSAGE TURN CARDS, INLINE EDITOR & LIVE STREAMING === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('06_turn_cards', { name: 'Turn Cards & Live Streaming' })) return;

  const { h, makeSvg, ICONS, autoResize, uid, fmtTime } = Z.dom;
  let lastLiveRenderTs = 0;
  let lastThoughtRenderTs = 0;
  const activeThinkEls = new Set();
  let thinkTimerInterval = null;

  function formatThoughtHeaderLabel(msg, nowMs = Date.now()) {
    const startTs = Number(msg?.thoughtStartAt || 0);
    if (msg?.isStreaming && !msg?.text) {
      if (Number.isFinite(startTs) && startTs > 0) {
        const sec = Math.max(0, Math.floor((nowMs - startTs) / 1000));
        return `Thinking \u00b7 ${sec}s...`;
      }
      return 'Thinking...';
    }
    const endTs = Number(msg?.firstTextAt || msg?.thoughtEndAt || 0);
    if (Number.isFinite(startTs) && startTs > 0 && Number.isFinite(endTs) && endTs >= startTs) {
      return `Thought for ${((endTs - startTs) / 1000).toFixed(1)}s`;
    }
    return 'Thought';
  }

  function tickLiveThinkTimers() {
    const nowMs = Date.now();
    for (const el of Array.from(activeThinkEls)) {
      const startTs = Number(el?._zsThinkStartAt || 0);
      if (!el || !el.isConnected || !Number.isFinite(startTs) || startTs <= 0) {
        activeThinkEls.delete(el);
        continue;
      }
      const sec = Math.max(0, Math.floor((nowMs - startTs) / 1000));
      el.textContent = `Thinking \u00b7 ${sec}s...`;
    }
    if (activeThinkEls.size === 0 && thinkTimerInterval !== null) {
      clearInterval(thinkTimerInterval);
      thinkTimerInterval = null;
    }
  }

  function registerLiveThinkTimer(el, startAt) {
    if (!el) return;
    const startTs = Number(startAt || 0);
    if (!Number.isFinite(startTs) || startTs <= 0) {
      unregisterLiveThinkTimer(el);
      return;
    }
    el._zsThinkStartAt = startTs;
    activeThinkEls.add(el);
    if (thinkTimerInterval === null) {
      thinkTimerInterval = setInterval(tickLiveThinkTimers, 1000);
    }
  }

  function unregisterLiveThinkTimer(el) {
    if (!el) return;
    delete el._zsThinkStartAt;
    activeThinkEls.delete(el);
    if (activeThinkEls.size === 0 && thinkTimerInterval !== null) {
      clearInterval(thinkTimerInterval);
      thinkTimerInterval = null;
    }
  }

  async function branchChatFrom(idx) {
    await Z.db.initDb();
    await Z.db.flushPendingSaves();
    const cur = Z.db.getActiveChat();
    const msgs = Z.db.getActiveMessages();
    if (!cur) return;

    const slice = msgs.slice(0, idx + 1);
    const oldIds = slice.map((m) => m?.id || '');
    const cloned = slice.map(m => {
      const copy = { ...m, id: uid('msg'), isStreaming: false };
      if (Array.isArray(m.attachments)) copy.attachments = m.attachments.map(a => ({ ...a }));
      if (Array.isArray(m.omittedCodeBlocks)) copy.omittedCodeBlocks = m.omittedCodeBlocks.slice();
      if (m.groundingData) copy.groundingData = JSON.parse(JSON.stringify(m.groundingData));
      if (m.promptFeedback) copy.promptFeedback = JSON.parse(JSON.stringify(m.promptFeedback));
      if (m.compactMeta && typeof m.compactMeta === 'object') copy.compactMeta = JSON.parse(JSON.stringify(m.compactMeta));
      return copy;
    });
    Z.compactLinks?.remapCompactionLinks?.(cloned, oldIds);
    const now = Date.now();
    const newId = uid('chat');
    Z.db.store.chats.unshift({
      id: newId,
      title: `${cur.title || 'Chat'} (branch)`,
      sortOrder: now,
      updatedAt: now,
      messageCount: cloned.length,
      systemPromptId: cur.systemPromptId !== undefined ? cur.systemPromptId : (Z.db.store.prefs.activeSystemId ?? null),
    });
    Z.db.store.bodies.set(newId, cloned);
    Z.db.store.prefs.activeChatId = newId;
    await Z.db.acquireChatLock?.(newId);
    await Z.db.markChatDirty(newId, true);
    await Z.db.markPrefsDirty(true);
    Z.emit('ui:renderAll');
  }

  function fmtFullDateTime(ts) {
    if (!ts) return '';
    const d = new Date(Number(ts) || ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function isPrimaryRerunTurn(messages, idx) {
    if (!Array.isArray(messages) || idx < 0 || idx >= messages.length) return false;
    const cur = messages[idx];
    if (!cur || cur.isCompactSummary || cur.hidden) return false;
    let lastNonHiddenIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i] && !messages[i].hidden) {
        lastNonHiddenIdx = i;
        break;
      }
    }
    if (lastNonHiddenIdx < 0) return false;
    if (idx === lastNonHiddenIdx) return true;
    const pairAdapter = Z.getTurnPairAdapter?.() || null;
    return Boolean(pairAdapter?.isSameGroup?.(cur, messages[lastNonHiddenIdx]));
  }

  let activeTurnMoreMenu = null;
  function closeActiveTurnMoreMenu() {
    if (!activeTurnMoreMenu) return;
    const cur = activeTurnMoreMenu;
    activeTurnMoreMenu = null;
    cur.cleanup?.();
    cur.card?.classList?.remove('is-menu-open');
    cur.moreBtn?.setAttribute?.('aria-expanded', 'false');
    cur.menuEl?.remove?.();
  }

  function makeMenuIcon(pathD, size = 14) {
    return makeSvg(pathD, size);
  }

  function openTurnMoreMenu({ m, card, moreBtn, chat, messages, getIdx }) {
    if (activeTurnMoreMenu?.moreBtn === moreBtn) {
      closeActiveTurnMoreMenu();
      return;
    }
    closeActiveTurnMoreMenu();
    const liveMsgs = Z.db?.getActiveMessages?.() || messages || [];
    const liveIdx = getIdx();
    if (liveIdx < 0) return;
    const liveMsg = liveMsgs[liveIdx] || m;
    const isGenerating = Boolean(chat?.id && Z.rpc?.isChatGenerating?.(chat.id));
    const liveSumIds = Z.compactLinks?.getLiveSummaryIds?.(liveMsgs) || new Set();
    const isCompSrc = (x) => Boolean(Z.compactLinks?.isCompactedIntoLiveSummary?.(x, liveSumIds));
    const aboveSlice = liveMsgs.slice(0, liveIdx + 1).filter((x) => !x.shielded && !isCompSrc(x));
    const aboveAllHidden = aboveSlice.length > 0 && aboveSlice.every((x) => x.hidden) && liveMsgs.some((x) => x.hidden && !isCompSrc(x));
    const bookmarksEnabled = typeof Z.isFeatureEnabled === 'function'
      ? Z.isFeatureEnabled('enableBookmarks')
      : Boolean(Z.db?.store?.prefs?.enableBookmarks);
    const isBm = bookmarksEnabled && Boolean(chat?.id && Z.db?.isMsgBookmarked?.(chat.id, liveMsg.id));

    const menuEl = h('div', {
      className: 'zs-turn-more-menu',
      role: 'menu',
      'aria-label': 'More turn actions',
      onClick: (e) => e.stopPropagation(),
      onMousedown: (e) => e.stopPropagation(),
    });

    const addItem = ({ act, label, icon, badge, active, accent, disabled, title, onClick }) => {
      const lead = badge
        ? h('span', { className: 'zs-turn-more-badge', textContent: badge })
        : (icon ? makeMenuIcon(icon, 14) : null);
      const btn = h('button', {
        type: 'button',
        role: 'menuitem',
        className: `zs-turn-more-item${active ? ' is-active' : ''}${accent ? ' is-accent' : ''}`,
        'data-act': act || undefined,
        title: title || label,
        disabled: Boolean(disabled),
        onClick: (e) => {
          e.stopPropagation();
          closeActiveTurnMoreMenu();
          if (!disabled) onClick?.();
        },
      }, lead, h('span', { className: 'zs-turn-more-lbl', textContent: label }));
      menuEl.appendChild(btn);
      return btn;
    };

    if (!isPrimaryRerunTurn(liveMsgs, liveIdx) && !liveMsg.isCompactSummary && !liveMsg.hidden) {
      addItem({
        act: 'rerun',
        label: 'Rerun from here',
        icon: ICONS.rerun,
        disabled: isGenerating,
        onClick: () => requestRerunTurn(getIdx(), liveMsgs),
      });
    }

    addItem({
      act: 'branch',
      label: 'Branch chat from here',
      icon: ICONS.branch,
      onClick: () => branchChatFrom(getIdx()),
    });

    addItem({
      act: 'shield',
      label: liveMsg.shielded ? 'Unlock (allow "Hide above")' : 'Lock (protect from "Hide above")',
      icon: liveMsg.shielded ? ICONS.lock : ICONS.lockOpen,
      active: Boolean(liveMsg.shielded),
      onClick: () => {
        liveMsg.shielded = !liveMsg.shielded;
        let detached = false;
        if (liveMsg.shielded) {
          liveMsg.hidden = false;
          detached = Boolean(Z.compactLinks?.detachCompactedSource?.(liveMsg, liveMsgs));
        }
        Z.db.markChatDirty(chat.id);
        syncTurnContextStates();
        if (detached) Z.emit('compact:changed', { chatId: chat.id });
      },
    });

    addItem({
      act: 'eyeUp',
      label: aboveAllHidden ? 'Show all hidden turns' : 'Hide this & all above',
      icon: ICONS.eyeUp,
      active: aboveAllHidden,
      onClick: () => hideAboveFrom(getIdx()),
    });

    if (bookmarksEnabled) {
      addItem({
        act: 'bookmark',
        label: isBm ? 'Bookmarked (remove)' : 'Bookmark message',
        icon: isBm ? ICONS.bookmark : ICONS.bookmarkOutline,
        accent: isBm,
        onClick: () => Z.ui?.toggleTurnBookmark?.(liveMsg, chat, getIdx()),
      });
    }

    const extItems = [];
    for (const provider of Z.getTurnActionProviders?.() || []) {
      try {
        const res = provider({ msg: liveMsg, idx: liveIdx, chat, messages: liveMsgs, inMenu: true });
        if (Array.isArray(res)) extItems.push(...res.filter(Boolean));
        else if (res) extItems.push(res);
      } catch (err) {
        console.error('[AISZero:turnAction]', err);
      }
    }
    if (extItems.length) {
      menuEl.appendChild(h('div', { className: 'zs-turn-more-sep', role: 'separator' }));
      for (const extEl of extItems) {
        const extAct = extEl.getAttribute?.('data-act') || extEl.dataset?.act || undefined;
        const extLabel = extEl.getAttribute?.('data-menu-label')
          || extEl.dataset?.menuLabel
          || extEl.getAttribute?.('title')
          || extEl.title
          || extEl.textContent
          || 'Action';
        const svgPathEl = extEl.querySelector?.('path');
        const extIconPath = svgPathEl?.getAttribute?.('d') || null;
        const extTextBadge = (!extIconPath && String(extEl.textContent || '').trim())
          ? String(extEl.textContent).trim().slice(0, 4)
          : null;
        addItem({
          act: extAct,
          label: extLabel,
          icon: extIconPath,
          badge: extTextBadge,
          disabled: Boolean(extEl.disabled),
          title: extEl.getAttribute?.('title') || extEl.title || extLabel,
          onClick: () => extEl.click?.(),
        });
      }
    }

    const host = Z.uiRefs?.portalEl
      || document.getElementById('__zero_portal')
      || document.getElementById('__zero_root')
      || document.body;
    host.appendChild(menuEl);
    card?.classList?.add('is-menu-open');
    moreBtn?.setAttribute?.('aria-expanded', 'true');

    // Position relative to moreBtn within viewport bounds
    try {
      const btnRect = moreBtn.getBoundingClientRect?.();
      const vw = Number(window.innerWidth) || 1280;
      const vh = Number(window.innerHeight) || 800;
      const mRect = menuEl.getBoundingClientRect?.() || { width: 220, height: 180 };
      const mw = mRect.width || 220;
      const mh = mRect.height || 180;
      if (btnRect && btnRect.width > 0) {
        let left = btnRect.right - mw;
        if (left < 8) left = 8;
        if (left + mw > vw - 8) left = Math.max(8, vw - mw - 8);
        let top = btnRect.bottom + 4;
        if (top + mh > vh - 8 && btnRect.top - mh - 4 >= 8) {
          top = btnRect.top - mh - 4;
        } else if (top + mh > vh - 8) {
          top = Math.max(8, vh - mh - 8);
        }
        menuEl.style.left = `${Math.round(left)}px`;
        menuEl.style.top = `${Math.round(top)}px`;
      }
    } catch (_) {}

    const sc = Z.uiRefs?.scroller;
    const onDocPointer = (ev) => {
      if (ev?.target === moreBtn || moreBtn?.contains?.(ev?.target)) return;
      if (menuEl.contains?.(ev?.target)) return;
      closeActiveTurnMoreMenu();
    };
    const onDocKey = (ev) => {
      if (ev.key === 'Escape') {
        if (document.querySelector('.zs-confirm-backdrop, .cli-picker-backdrop, .zs-compact-backdrop, .zs-ctx-backdrop, .zs-prompt-modal-backdrop, .zs-lightbox-backdrop, .zs-opdf-backdrop')) return;
        ev.preventDefault();
        ev.stopPropagation();
        closeActiveTurnMoreMenu();
      }
    };
    const onScroll = () => closeActiveTurnMoreMenu();
    const onResize = () => closeActiveTurnMoreMenu();
    document.addEventListener('mousedown', onDocPointer, true);
    document.addEventListener('touchstart', onDocPointer, true);
    document.addEventListener('keydown', onDocKey, true);
    sc?.addEventListener?.('scroll', onScroll, { passive: true });
    window.addEventListener?.('resize', onResize, { passive: true });
    activeTurnMoreMenu = {
      card,
      moreBtn,
      menuEl,
      cleanup: () => {
        document.removeEventListener('mousedown', onDocPointer, true);
        document.removeEventListener('touchstart', onDocPointer, true);
        document.removeEventListener('keydown', onDocKey, true);
        sc?.removeEventListener?.('scroll', onScroll);
        window.removeEventListener?.('resize', onResize);
      },
    };
  }

  function syncPrimaryRerunStates() {
    const chat = Z.db?.getActiveChat?.();
    const chatCol = Z.uiRefs?.chatCol;
    if (!chatCol) return;
    const isGenerating = Boolean(chat?.id && Z.rpc?.isChatGenerating?.(chat.id));
    const msgs = Z.db?.getActiveMessages?.() || [];
    const idxById = new Map();
    for (let i = 0; i < msgs.length; i++) {
      if (msgs[i]?.id) idxById.set(msgs[i].id, i);
    }
    for (const el of chatCol.querySelectorAll('.zs-turn[data-msg-id]')) {
      const actionsEl = el._zsActionsEl;
      const rerunBtn = el._zsRerunBtn;
      const delBtn = el._zsDelBtn;
      if (!actionsEl || !rerunBtn || !delBtn) continue;
      const idx = idxById.has(el.dataset.msgId) ? idxById.get(el.dataset.msgId) : -1;
      const m = idx >= 0 ? msgs[idx] : null;
      const shouldShow = idx >= 0 && isPrimaryRerunTurn(msgs, idx);
      rerunBtn.disabled = isGenerating || Boolean(m?.isCompactSummary);
      if (shouldShow && !rerunBtn.isConnected) {
        actionsEl.insertBefore(rerunBtn, delBtn);
      } else if (!shouldShow && rerunBtn.isConnected) {
        rerunBtn.remove();
      }
    }
  }

  function syncTurnGeneratingStates() {
    const chat = Z.db?.getActiveChat?.();
    const chatCol = Z.uiRefs?.chatCol;
    if (!chatCol) return;
    const isGenerating = Boolean(chat?.id && Z.rpc?.isChatGenerating?.(chat.id));
    const msgs = Z.db?.getActiveMessages?.() || [];
    const streamingSet = new Set();
    const summarySet = new Set();
    for (let i = 0; i < msgs.length; i++) {
      if (msgs[i]?.isStreaming) streamingSet.add(msgs[i].id);
      if (msgs[i]?.isCompactSummary) summarySet.add(msgs[i].id);
    }
    for (const el of chatCol.querySelectorAll('.zs-turn[data-msg-id]')) {
      const msgStreaming = streamingSet.has(el.dataset.msgId);
      const isSummary = summarySet.has(el.dataset.msgId);
      if (el._zsRerunBtn) el._zsRerunBtn.disabled = isGenerating || isSummary;
      el.querySelectorAll('.zs-act-btn[data-act="rerun"]').forEach((b) => {
        b.disabled = isGenerating || isSummary;
      });
      el.querySelectorAll('.zs-err-retry-btn, .zs-max-tok-continue-btn').forEach((b) => {
        b.disabled = isGenerating;
      });
      el.querySelectorAll('.zs-act-btn[data-act="delete"]').forEach((b) => {
        b.disabled = msgStreaming;
      });
    }
    syncPrimaryRerunStates();
    Z.getTurnPairAdapter?.()?.syncGenerating?.(chatCol, streamingSet, isGenerating);
  }

  function syncTurnContextStates() {
    const chatCol = Z.uiRefs?.chatCol;
    const msgs = Z.db.getActiveMessages();
    if (!chatCol) return;
    const liveSummaryIds = Z.compactLinks?.getLiveSummaryIds?.(msgs) || new Set();
    const isProtectedCompactSrc = (m) => Boolean(Z.compactLinks?.isCompactedIntoLiveSummary?.(m, liveSummaryIds));
    const msgById = new Map();
    let anyHidden = false;
    for (let i = 0; i < msgs.length; i++) {
      msgById.set(msgs[i].id, { m: msgs[i], idx: i });
      if (msgs[i].hidden && !isProtectedCompactSrc(msgs[i])) anyHidden = true;
    }

    const prefixAllHidden = new Array(msgs.length).fill(false);
    let allNonShieldHidden = true;
    let hasNonShield = false;
    for (let i = 0; i < msgs.length; i++) {
      if (!msgs[i].shielded && !isProtectedCompactSrc(msgs[i])) {
        hasNonShield = true;
        if (!msgs[i].hidden) allNonShieldHidden = false;
      }
      prefixAllHidden[i] = anyHidden && hasNonShield && allNonShieldHidden;
    }

    const syncOneCardEl = (el) => {
      const rec = msgById.get(el.dataset?.msgId);
      if (!rec) return;
      const { m, idx } = rec;
      el.classList.toggle('is-hidden-ctx', Boolean(m.hidden));
      el.classList.toggle('is-shielded', Boolean(m.shielded));

      const eyeBtn = el.querySelector('.zs-act-btn[data-act="eye"]');
      if (eyeBtn) {
        eyeBtn.classList.toggle('active', Boolean(m.hidden));
        eyeBtn.title = m.hidden ? 'Hidden from context — click to show' : 'In context — click to hide';
        const svgPath = eyeBtn.querySelector('path');
        if (svgPath) svgPath.setAttribute('d', m.hidden ? ICONS.eyeOff : ICONS.eye);
      }

      const authRow = el.querySelector('.zs-author-row');
      if (authRow) {
        const curHideBadge = authRow.querySelector('.zs-ctx-badge:not(.is-shield):not(.is-compact)');
        if (m.hidden && !curHideBadge) {
          authRow.appendChild(h('span', { className: 'zs-ctx-badge', textContent: 'hidden from context' }));
        } else if (!m.hidden && curHideBadge) {
          curHideBadge.remove();
        }
        const curShieldBadge = authRow.querySelector('.zs-ctx-badge.is-shield');
        if (m.shielded && !curShieldBadge) {
          authRow.appendChild(h('span', { className: 'zs-ctx-badge is-shield', textContent: 'protected' }));
        } else if (!m.shielded && curShieldBadge) {
          curShieldBadge.remove();
        }
      }

      const thCard = el.querySelector('.zs-thought-card');
      if (thCard) {
        const thExcl = Z.tokens?.isThoughtExcluded
          ? Z.tokens.isThoughtExcluded(m)
          : (typeof m.thoughtHidden === 'boolean' ? m.thoughtHidden : Boolean(Z.db?.store?.prefs?.hideThoughtsCtx && !m.shielded));
        thCard.classList.toggle('is-ctx-excluded', thExcl);
        if (thExcl) {
          thCard.classList.remove('expanded');
          Z.uiState.expandedThoughts.delete(m.id);
        }
        const thEyeBtn = thCard.querySelector('.zs-th-eye-btn');
        if (thEyeBtn) {
          thEyeBtn.classList.toggle('is-excluded', thExcl);
          thEyeBtn.title = thExcl ? 'Include thoughts in AI context' : 'Exclude thoughts from AI context';
          const p = thEyeBtn.querySelector('path');
          if (p) p.setAttribute('d', thExcl ? ICONS.eyeOff : ICONS.eye);
        }
        const thDecos = Z.getThoughtDecorators?.();
        if (thDecos && thDecos.length) {
          const thHead = el.querySelector('.zs-thought-head');
          const thBody = el.querySelector('.zs-thought-body');
          const thChevron = el.querySelector('.cli-th-chev');
          const decoCtx = { msg: m, chat: Z.db.getActiveChat?.(), card: el, thCard, thHead, thBody, thChevron, isStreaming: Boolean(m.isStreaming), isExcluded: thExcl, isContextSync: true };
          for (let d = 0; d < thDecos.length; d++) {
            try { thDecos[d](decoCtx); } catch (_) {}
          }
        }
      }
    };

    const cards = chatCol.children;
    const pairAdapter = Z.getTurnPairAdapter?.() || null;
    for (let i = 0; i < cards.length; i++) {
      const el = cards[i];
      if (el.classList?.contains('zs-turn-pair') || el.dataset?.pairBId) {
        pairAdapter?.syncPairWrapper?.(el, msgs, msgById);
        if (el.dataset?.zsPlaceholder !== '1') {
          const subCards = el.querySelectorAll(':scope > .zs-turn[data-msg-id]');
          for (let k = 0; k < subCards.length; k++) syncOneCardEl(subCards[k]);
        }
      } else {
        syncOneCardEl(el);
      }
    }
    Z.ui?.updateComposerButtons?.();
    syncPrimaryRerunStates();
    Z.minimap?.updateLayout?.(true);
    Z.tokens?.scheduleTokenRefresh?.(true);
  }

  function hideAboveFrom(idx) {
    const chat = Z.db.getActiveChat();
    const msgs = Z.db.getActiveMessages();
    if (!chat || idx < 0) return;
    const liveSummaryIds = Z.compactLinks?.getLiveSummaryIds?.(msgs) || new Set();
    const isProtectedCompactSrc = (m) => Boolean(Z.compactLinks?.isCompactedIntoLiveSummary?.(m, liveSummaryIds));
    const targetSlice = msgs.slice(0, idx + 1).filter(m => !m.shielded && !isProtectedCompactSrc(m));
    const allHiddenHere = targetSlice.length > 0 && targetSlice.every(m => m.hidden);
    const anyHiddenAll = msgs.some(m => m.hidden && !isProtectedCompactSrc(m));
    if (allHiddenHere && anyHiddenAll) {
      for (const m of msgs) {
        if (!isProtectedCompactSrc(m)) m.hidden = false;
      }
    } else {
      for (let i = 0; i <= idx; i++) {
        if (!msgs[i].shielded) msgs[i].hidden = true;
      }
    }
    Z.db.markChatDirty(chat.id);
    syncTurnContextStates();
  }

  function normalizeThoughtText(raw) {
    return String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/\n[ \t]*\n+/g, '\n\n')
      .trim();
  }

  let pinnedRafId = 0;
  function syncPinnedSubheads() {
    const sc = Z.uiRefs?.scroller;
    const chatCol = Z.uiRefs?.chatCol;
    if (!sc || !chatCol) return;
    const scTop = sc.getBoundingClientRect().top;
    const scBot = scTop + (sc.clientHeight || window.innerHeight);
    const turns = chatCol.querySelectorAll('.zs-turn');
    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i];
      const tr = turn.getBoundingClientRect();
      if (tr.bottom < scTop || tr.top > scBot) {
        if (turn.classList.contains('has-pinned-subhead')) turn.classList.remove('has-pinned-subhead');
        continue;
      }
      let hasPinned = false;
      const heads = turn.querySelectorAll('.zs-thought-card.expanded > .zs-thought-head, .zs-code-card:not(.collapsed) > .zs-code-head');
      for (let j = 0; j < heads.length; j++) {
        const head = heads[j];
        const hr = head.getBoundingClientRect();
        const cardRect = head.parentElement.getBoundingClientRect();
        if (hr.top <= scTop + 14 && cardRect.bottom > scTop + 68) {
          hasPinned = true;
          break;
        }
      }
      turn.classList.toggle('has-pinned-subhead', hasPinned);
    }
  }

  function schedulePinnedSubheads() {
    if (pinnedRafId) return;
    pinnedRafId = requestAnimationFrame(() => {
      pinnedRafId = 0;
      syncPinnedSubheads();
    });
  }

  function unwrapGroundingUri(rawUri) {
    const u = String(rawUri || '').trim();
    if (!u) return '';
    try {
      const parsed = new URL(u);
      if (parsed.hostname.endsWith('google.com') && parsed.pathname === '/url') {
        const inner = parsed.searchParams.get('q') || parsed.searchParams.get('url') || '';
        if (/^https?:\/\//i.test(inner)) return inner;
      }
    } catch (_) {}
    return u;
  }

  function formatGroundingSourceLabel(rawUri, rawTitle) {
    const t = String(rawTitle || '').trim();
    const cleanUri = unwrapGroundingUri(rawUri);
    let host = '';
    try {
      host = new URL(cleanUri).hostname.replace(/^www\./, '');
    } catch (_) {}
    if (t && !/vertexaisearch\.cloud\./i.test(t)) return t;
    if (!host || /vertexaisearch\.cloud\./i.test(host)) return 'Source';
    return host;
  }

  function formatShortUrlLabel(rawUrl) {
    const clean = unwrapGroundingUri(rawUrl);
    try {
      const u = new URL(clean);
      const path = (u.pathname && u.pathname !== '/') ? u.pathname : '';
      return u.hostname.replace(/^www\./, '') + path + (u.search || '');
    } catch (_) {
      return clean;
    }
  }

  function encodeMdCiteHref(href) {
    return String(href || '').replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\|/g, '%7C').replace(/\]/g, '%5D');
  }

  function getFencedCodeRanges(str) {
    const ranges = [];
    let pos = 0;
    let inFence = false;
    let fenceChar = '';
    let fenceLen = 0;
    let fenceStart = 0;
    const len = str.length;
    while (pos <= len) {
      const nl = str.indexOf('\n', pos);
      const end = nl < 0 ? len : nl;
      const trimmed = str.slice(pos, end).trimStart();
      const m = trimmed.match(/^(`{3,}|~{3,})/);
      if (m) {
        if (!inFence) {
          inFence = true;
          fenceChar = m[1][0];
          fenceLen = m[1].length;
          fenceStart = pos;
        } else if (m[1][0] === fenceChar && m[1].length >= fenceLen && trimmed.slice(m[1].length).trim() === '') {
          inFence = false;
          ranges.push([fenceStart, end]);
        }
      }
      if (nl < 0) break;
      pos = nl + 1;
    }
    if (inFence) ranges.push([fenceStart, len]);
    return ranges;
  }

  function mapUtf8BytesToChars(str, sortedBytes) {
    const map = new Map();
    if (!sortedBytes.length) return map;
    let targetIdx = 0;
    let bytePos = 0;
    const n = str.length;
    for (let i = 0; i < n && targetIdx < sortedBytes.length; ) {
      const c = str.charCodeAt(i);
      let charLen = 1;
      let byteLen = 1;
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < n) {
        const c2 = str.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
          charLen = 2;
          byteLen = 4;
        } else {
          byteLen = 3;
        }
      } else if (c <= 0x7F) {
        byteLen = 1;
      } else if (c <= 0x7FF) {
        byteLen = 2;
      } else {
        byteLen = 3;
      }
      bytePos += byteLen;
      const charEnd = i + charLen;
      while (targetIdx < sortedBytes.length && sortedBytes[targetIdx] <= bytePos) {
        map.set(sortedBytes[targetIdx], charEnd);
        targetIdx++;
      }
      i = charEnd;
    }
    while (targetIdx < sortedBytes.length) {
      map.set(sortedBytes[targetIdx], n);
      targetIdx++;
    }
    return map;
  }

  function applyInlineGroundingToText(rawText, groundingData) {
    const text = String(rawText || '');
    const chunks = groundingData?.chunks;
    const supports = groundingData?.supports;
    if (!text || !Array.isArray(chunks) || !chunks.length || !Array.isArray(supports) || !supports.length) {
      return { displayText: text, citeMap: null };
    }
    const byteTargets = [...new Set(supports.map(s => Number(s?.endByte)).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
    if (!byteTargets.length) return { displayText: text, citeMap: null };

    const byteMap = mapUtf8BytesToChars(text, byteTargets);
    const codeRanges = getFencedCodeRanges(text);
    const isInCode = (pos) => codeRanges.some(([s, e]) => pos > s && pos <= e);
    const citeMap = new Map();
    const byPos = new Map();

    for (const sup of supports) {
      const rawChar = byteMap.get(Number(sup?.endByte));
      if (rawChar === undefined || !sup?.chunkIndices?.length) continue;
      let pos = Math.min(text.length, Math.max(0, rawChar));
      while (pos > 0 && (text[pos - 1] === '\n' || text[pos - 1] === '\r')) pos--;
      if (pos === 0 || isInCode(pos)) continue;
      let list = byPos.get(pos);
      if (!list) { list = []; byPos.set(pos, list); }
      for (const ci of sup.chunkIndices) {
        const ch = chunks[ci];
        if (!ch?.uri || list.includes(ci)) continue;
        list.push(ci);
      }
    }

    if (!byPos.size) return { displayText: text, citeMap: null };
    const positions = [...byPos.keys()].sort((a, b) => a - b);
    let out = '';
    let prev = 0;
    for (const pos of positions) {
      const idxs = byPos.get(pos);
      if (!idxs?.length) continue;
      out += text.slice(prev, pos);
      for (const ci of idxs) {
        const ch = chunks[ci];
        const href = encodeMdCiteHref(unwrapGroundingUri(ch.uri));
        citeMap.set(href, formatGroundingSourceLabel(ch.uri, ch.title));
        out += `[\u2063${ci + 1}](${href})`;
      }
      prev = pos;
    }
    out += text.slice(prev);
    return { displayText: out, citeMap };
  }

  function getStreamingShimmerText(msg, nowMs = Date.now()) {
    if (msg?.groundingData?.liveStatus) return msg.groundingData.liveStatus;
    if (msg?.thought) return formatThoughtHeaderLabel({ ...msg, isStreaming: true, text: '' }, nowMs);
    return 'Generating...';
  }

  function buildGroundingFooter(msg) {
    const gnd = msg?.groundingData;
    if (!gnd) return null;
    const chunks = Array.isArray(gnd.chunks) ? gnd.chunks : [];
    const validChunks = [];
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      if (ch?.uri) validChunks.push({ idx: i, uri: ch.uri, title: ch.title || '' });
    }
    const urls = Array.isArray(gnd.urls) ? gnd.urls.filter(u => u?.url) : [];
    const rawSuggestions = Array.isArray(gnd.searchSuggestions) && gnd.searchSuggestions.length
      ? gnd.searchSuggestions
      : (Array.isArray(gnd.queries) ? gnd.queries.map(q => ({ query: q, url: `https://www.google.com/search?q=${encodeURIComponent(q)}` })) : []);

    if (!validChunks.length && !urls.length && !rawSuggestions.length) return null;

    const wrap = h('div', { className: 'zs-gnd-wrap' });

    if (validChunks.length) {
      const row = h('div', { className: 'zs-gnd-row' },
        h('span', { className: 'zs-gnd-label' },
          makeSvg(ICONS.globe, 12),
          'Sources',
          h('span', { className: 'zs-gnd-info', title: 'Sources retrieved to ground this response' }, makeSvg(ICONS.info, 11))
        )
      );
      for (const sc of validChunks) {
        const href = unwrapGroundingUri(sc.uri);
        const label = formatGroundingSourceLabel(sc.uri, sc.title);
        row.appendChild(h('a', {
          className: 'zs-gnd-chip',
          href,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: `${label}\n${href}`,
        },
          h('span', { className: 'zs-gnd-chip-idx', textContent: String(sc.idx + 1) }),
          h('span', { className: 'zs-gnd-chip-txt', textContent: label })
        ));
      }
      wrap.appendChild(row);
    }

    if (urls.length) {
      const row = h('div', { className: 'zs-gnd-row' },
        h('span', { className: 'zs-gnd-label' },
          makeSvg(ICONS.link, 12),
          'URL context',
          h('span', { className: 'zs-gnd-info', title: 'Retrieval status for URLs referenced in the conversation' }, makeSvg(ICONS.info, 11))
        )
      );
      for (const u of urls) {
        const st = String(u.status || '');
        const isOk = st === 'URL_RETRIEVAL_STATUS_SUCCESS';
        const isPending = st === 'PENDING';
        const cls = isOk ? 'is-url-ok' : (isPending ? 'is-url-pending' : 'is-url-err');
        const statusShort = isOk ? '' : (isPending ? 'Reading...' : 'Failed');
        const shortLabel = formatShortUrlLabel(u.url);
        row.appendChild(h('a', {
          className: `zs-gnd-chip ${cls}`,
          href: u.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: `${u.url}\nStatus: ${st || 'UNKNOWN'}`,
        },
          h('span', { className: 'zs-gnd-dot' }),
          h('span', { className: 'zs-gnd-chip-txt', textContent: statusShort ? `${shortLabel} (${statusShort})` : shortLabel })
        ));
      }
      wrap.appendChild(row);
    }

    if (rawSuggestions.length) {
      const row = h('div', { className: 'zs-gnd-row' },
        h('span', { className: 'zs-gnd-label' },
          'Google Search Suggestions',
          h('span', { className: 'zs-gnd-info', title: 'Search queries suggested/executed for grounding' }, makeSvg(ICONS.info, 11))
        )
      );
      for (const sg of rawSuggestions) {
        row.appendChild(h('a', {
          className: 'zs-gnd-chip is-search-pill',
          href: sg.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: `Search Google: ${sg.query}`,
        },
          Z.dom.makeGoogleGIcon ? Z.dom.makeGoogleGIcon(12) : makeSvg(ICONS.search, 12),
          h('span', { className: 'zs-gnd-chip-txt', textContent: sg.query })
        ));
      }
      wrap.appendChild(row);
    }

    return wrap;
  }

  function renderTurnMarkdown(container, text, keyPrefix = '', ctx = null) {
    if (Z.md?.renderMarkdownInto) Z.md.renderMarkdownInto(container, text || '', keyPrefix, ctx);
    else container.textContent = text || '';
  }

  function isAboveLastModel(messages, idx) {
    const cur = messages[idx];
    const pairAdapter = Z.getTurnPairAdapter?.() || null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m?.role === 'model') {
        if (pairAdapter?.isSameGroup?.(cur, m)) return false;
        return idx < i;
      }
    }
    return false;
  }

  async function requestRerunTurn(idx, messages) {
    const activeChat = Z.db?.getActiveChat?.();
    if (Z.rpc?.isChatGenerating?.(activeChat?.id)) return;
    // Confirm only when rerunning a MODEL turn above the last model reply;
    // rerunning from a User turn simply regenerates the following model reply.
    if (messages[idx]?.role !== 'user' && isAboveLastModel(messages, idx)) {
      const ok = await Z.confirm({
        title: 'Regenerate response?',
        message: 'This model response is above the last model turn. Regenerate it?',
        confirmLabel: 'Regenerate',
        danger: true,
      });
      if (!ok) return;
    }
    Z.rpc?.rerunTurn?.(idx);
  }

  function watchAttachmentWrapResize(wrapEl, turnEl, chatId, turnId) {
    if (!wrapEl || !turnEl) return;
    if (typeof wrapEl._zsAttRoCleanup === 'function') wrapEl._zsAttRoCleanup();
    let lastH = wrapEl.offsetHeight;
    let alive = true;
    let timer = 0;
    let ro = null;
    const stop = () => {
      if (!alive) return;
      alive = false;
      if (timer) { clearTimeout(timer); timer = 0; }
      try { ro?.disconnect?.(); } catch (_) {}
      wrapEl._zsAttRoCleanup = null;
      wrapEl._zsSyncResize = null;
    };
    const checkResize = () => {
      if (!alive || !wrapEl.isConnected || !turnEl.isConnected) { stop(); return; }
      const curH = wrapEl.offsetHeight;
      const dh = curH - lastH;
      lastH = curH;
      if (Math.abs(dh) < 1) return;
      const sc = Z.uiRefs?.scroller;
      if (sc?.isConnected && sc.scrollTop > 1 && !Z.minimap?.state?.dragging) {
        const scRect = sc.getBoundingClientRect();
        const wrapRect = wrapEl.getBoundingClientRect();
        const turnRect = turnEl.getBoundingClientRect();
        const wasBottom = (sc.scrollHeight - dh - sc.clientHeight - sc.scrollTop) <= 48;
        if (turnRect.top < scRect.top + 4 || wrapRect.top < scRect.top + 80 || wasBottom) {
          sc.scrollTop = Math.max(0, sc.scrollTop + dh);
        }
      }
      const hostEl = turnEl.closest('.zs-turn-pair') || turnEl;
      if (hostEl.offsetHeight > 0) {
        Z.perf?.setMeasuredTurnHeight?.(chatId, hostEl.dataset?.msgId || turnId, hostEl.offsetHeight);
      }
      Z.minimap?.scheduleUpdate?.();
      schedulePinnedSubheads();
    };
    wrapEl._zsSyncResize = checkResize;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(checkResize);
      ro.observe(wrapEl);
    }
    timer = setTimeout(stop, 2600);
    wrapEl._zsAttRoCleanup = stop;
  }

  function patchTurnCard(turnId) {
    const chat = Z.db.getActiveChat();
    const msgs = Z.db.getActiveMessages();
    const chatCol = Z.uiRefs?.chatCol;
    if (!chat || !chatCol || !turnId) return null;
    const oldEl = chatCol.querySelector(`.zs-turn[data-msg-id="${turnId}"]`)
      || chatCol.querySelector(`.zs-turn-pair[data-msg-id="${turnId}"]`)
      || chatCol.querySelector(`.zs-turn-pair[data-pair-b-id="${turnId}"]`);
    if (!oldEl) return null;
    if (activeTurnMoreMenu && (activeTurnMoreMenu.card === oldEl || oldEl.contains?.(activeTurnMoreMenu.card))) {
      closeActiveTurnMoreMenu();
    }
    if (oldEl.dataset?.zsPlaceholder === '1') {
      const hydrated = hydrateTurnEl(oldEl);
      if (hydrated && hydrated !== oldEl) {
        if (hydrated.isConnected && hydrated.offsetHeight > 0) {
          Z.perf?.setMeasuredTurnHeight?.(chat.id, hydrated.dataset?.msgId || turnId, hydrated.offsetHeight);
        }
        Z.minimap?.scheduleUpdate?.();
        schedulePinnedSubheads();
        Z.tokens?.scheduleVisualSync?.();
        return hydrated.querySelector?.(`.zs-turn[data-msg-id="${turnId}"]`) || hydrated;
      }
      return null;
    }
    const idx = msgs.findIndex(x => x.id === turnId);
    if (idx < 0) return null;
    const pairHost = oldEl.closest('.zs-turn-pair');
    const measKey = pairHost?.dataset?.msgId || turnId;
    const sc = Z.uiRefs?.scroller;
    const savedScrollTop = sc ? sc.scrollTop : 0;
    const scRect = sc?.isConnected ? sc.getBoundingClientRect() : null;
    const oldH = (pairHost || oldEl).offsetHeight || 0;
    const oldRect = scRect ? oldEl.getBoundingClientRect() : null;
    const oldMd = oldEl.querySelector('.zs-turn-body');
    const insertBeforeY = (oldMd?.isConnected && scRect) ? oldMd.getBoundingClientRect().top : (oldRect?.top ?? 0);
    const wasAtBottom = sc ? (sc.scrollHeight - sc.clientHeight - sc.scrollTop) <= 48 : false;
    const belowAnchor = (sc && savedScrollTop > 1 && !Z.minimap?.state?.dragging)
      ? Z.perf?.captureVisualAnchor?.(sc, chatCol, new Set([measKey, turnId]))
      : null;
    const oldStrip = oldEl.querySelector('.zs-media-strip');
    const prevScrollLeft = oldStrip ? oldStrip.scrollLeft : 0;
    const prevCardCount = oldEl.querySelectorAll('.zs-media-strip .zs-media-card').length;
    oldEl.querySelector('.zs-att-turn-wrap')?._zsAttRoCleanup?.();
    Z.perf?.invalidateTurnHeight?.(chat.id, measKey);
    oldEl._zsMdCtrl?.clear?.();
    const fresh = buildTurnCard(msgs[idx], idx, chat, msgs);
    oldEl.replaceWith(fresh);
    if (pairHost) Z.getTurnPairAdapter?.()?.syncPairWrapper?.(pairHost, msgs);
    const newStrip = fresh.querySelector('.zs-media-strip');
    if (newStrip) {
      const newCardCount = newStrip.querySelectorAll('.zs-media-card').length;
      if (newCardCount > prevCardCount) {
        requestAnimationFrame(() => {
          if (newStrip.isConnected) newStrip.scrollLeft = newStrip.scrollWidth;
        });
      } else if (prevScrollLeft > 0) {
        requestAnimationFrame(() => {
          if (newStrip.isConnected) newStrip.scrollLeft = prevScrollLeft;
        });
      }
    }
    const measHost = fresh.closest('.zs-turn-pair') || fresh;
    if (sc && savedScrollTop > 1 && !Z.minimap?.state?.dragging) {
      if (belowAnchor?.el?.isConnected && scRect && oldRect && oldRect.bottom <= scRect.top + 8) {
        sc.scrollTop = savedScrollTop;
        Z.perf?.applyVisualAnchor?.(sc, chatCol, belowAnchor);
      } else if (scRect && oldRect && (oldRect.top < scRect.top + 4 || insertBeforeY < scRect.top + 80 || wasAtBottom)) {
        const dh = (measHost.offsetHeight || 0) - oldH;
        sc.scrollTop = Math.max(0, savedScrollTop + dh);
      } else if (Math.abs(sc.scrollTop - savedScrollTop) > 2) {
        sc.scrollTop = savedScrollTop;
      }
    } else if (sc && savedScrollTop > 0 && Math.abs(sc.scrollTop - savedScrollTop) > 2) {
      sc.scrollTop = savedScrollTop;
    }
    const freshAttWrap = fresh.querySelector('.zs-att-turn-wrap');
    if (freshAttWrap) watchAttachmentWrapResize(freshAttWrap, fresh, chat.id, turnId);
    Z.perf?.syncBidirectionalTurnWindow?.();
    if (measHost.isConnected && measHost.offsetHeight > 0) {
      Z.perf?.setMeasuredTurnHeight?.(chat.id, measHost.dataset?.msgId || turnId, measHost.offsetHeight);
    }
    Z.minimap?.scheduleUpdate?.();
    schedulePinnedSubheads();
    Z.tokens?.scheduleVisualSync?.();
    Z.emit('turn:rendered', { card: fresh, msg: msgs[idx], chat });
    return fresh;
  }

  function patchTurnAttachments(turnId) {
    const chat = Z.db.getActiveChat();
    const msgs = Z.db.getActiveMessages();
    const chatCol = Z.uiRefs?.chatCol;
    if (!chat || !chatCol || !turnId) return null;
    const turnEl = chatCol.querySelector(`.zs-turn[data-msg-id="${turnId}"]`);
    if (!turnEl || turnEl.dataset?.zsPlaceholder === '1') return patchTurnCard(turnId);
    const m = msgs.find(x => x.id === turnId);
    if (!m) return null;
    const mdHost = turnEl.querySelector('.zs-turn-body');
    if (!mdHost) return patchTurnCard(turnId);

    const oldAtt = turnEl.querySelector('.zs-att-turn-wrap');
    const sc = Z.uiRefs?.scroller;
    const scRect = sc?.isConnected ? sc.getBoundingClientRect() : null;
    const mdBeforeTop = (mdHost.isConnected && scRect) ? mdHost.getBoundingClientRect().top : null;
    const insertBeforeY = (oldAtt?.isConnected && scRect) ? oldAtt.getBoundingClientRect().top : mdBeforeTop;
    const turnBeforeTop = scRect ? turnEl.getBoundingClientRect().top : 0;
    const wasAtBottom = sc ? (sc.scrollHeight - sc.clientHeight - sc.scrollTop) <= 48 : false;
    const shouldAnchorBelow = Boolean(
      sc && scRect && mdBeforeTop !== null && sc.scrollTop > 1 && !Z.minimap?.state?.dragging
      && (turnBeforeTop < scRect.top + 4 || insertBeforeY < scRect.top + 80 || wasAtBottom)
    );
    const oldStrip = oldAtt?.querySelector('.zs-media-strip');
    const prevScrollLeft = oldStrip ? oldStrip.scrollLeft : 0;
    const prevCardCount = oldAtt ? oldAtt.querySelectorAll('.zs-media-strip .zs-media-card').length : 0;
    oldAtt?._zsAttRoCleanup?.();

    const freshAtt = buildTurnAttachmentsBlock(m, chat);
    if (freshAtt) {
      freshAtt.dataset.zsAttSig = JSON.stringify((m.attachments || []).map(a => [a.id, a.mediaId, a.driveId, a.hidden, Boolean(a.trimmed), a.name]));
      if (oldAtt) oldAtt.replaceWith(freshAtt);
      else mdHost.insertAdjacentElement('beforebegin', freshAtt);
      const newStrip = freshAtt.querySelector('.zs-media-strip');
      if (newStrip) {
        const newCardCount = newStrip.querySelectorAll('.zs-media-card').length;
        if (newCardCount > prevCardCount) {
          requestAnimationFrame(() => {
            if (newStrip.isConnected) newStrip.scrollLeft = newStrip.scrollWidth;
          });
        } else if (prevScrollLeft > 0) {
          requestAnimationFrame(() => {
            if (newStrip.isConnected) newStrip.scrollLeft = prevScrollLeft;
          });
        }
      }
      watchAttachmentWrapResize(freshAtt, turnEl, chat.id, turnId);
    } else if (oldAtt) {
      oldAtt.remove();
    }

    if (shouldAnchorBelow && mdHost.isConnected) {
      const mdAfterTop = mdHost.getBoundingClientRect().top;
      const dy = mdAfterTop - mdBeforeTop;
      if (Math.abs(dy) >= 1) {
        sc.scrollTop = Math.max(0, sc.scrollTop + dy);
      }
    }
    const measHost = turnEl.closest('.zs-turn-pair') || turnEl;
    if (measHost.isConnected && measHost.offsetHeight > 0) {
      Z.perf?.setMeasuredTurnHeight?.(chat.id, measHost.dataset?.msgId || turnId, measHost.offsetHeight);
    }
    Z.perf?.syncBidirectionalTurnWindow?.();
    Z.minimap?.scheduleUpdate?.();
    schedulePinnedSubheads();
    Z.tokens?.scheduleVisualSync?.();
    return turnEl;
  }

  function estimateTurnHeightForPlaceholder(m, charsPerLine = 110) {
    const len = (m?.text || '').length;
    const nlCount = Math.min(200, (m?.text || '').split('\n').length);
    const fenceCount = ((m?.text || '').match(/```/g) || []).length >> 1;
    const attH = (Array.isArray(m?.attachments) && m.attachments.length) ? 276 : 0;
    const thH = m?.thought ? 46 : 0;
    const visLines = Math.max(nlCount, Math.ceil(len / charsPerLine));
    return Math.min(24000, Math.max(76, 52 + visLines * 19 + fenceCount * 24 + attH + thH));
  }

  function buildPlaceholderTurnCard(m, exactH = null) {
    const isUser = m.role === 'user';
    const len = (m.text || '').length;
    const chatId = Z.db?.getActiveChat?.()?.id;
    const cachedH = exactH || Z.perf?.getMeasuredTurnHeight?.(chatId, m.id) || 0;
    let styleAttr;
    if (cachedH > 0) {
      styleAttr = `height:${cachedH}px; min-height:${cachedH}px; overflow:hidden;`;
    } else {
      const estH = estimateTurnHeightForPlaceholder(m, 110);
      styleAttr = `min-height:${estH}px;`;
    }
    return h('div', {
      className: `zs-turn role-${m.role} is-placeholder${m.hidden ? ' is-hidden-ctx' : ''}${m.shielded ? ' is-shielded' : ''}`,
      'data-msg-id': m.id,
      'data-zs-placeholder': '1',
      style: styleAttr,
    },
      h('div', { className: 'zs-author-row' },
        h('span', { className: 'zs-author-name', textContent: isUser ? 'User' : 'Model' }),
        h('span', { className: 'zs-turn-time', textContent: `${len.toLocaleString('en-US')} ch` })
      )
    );
  }

  function hydrateTurnEl(el) {
    if (!el || el.dataset?.zsPlaceholder !== '1') return el;
    const chat = Z.db.getActiveChat();
    const msgs = Z.db.getActiveMessages();
    const turnId = el.dataset.msgId;
    if (!chat || !turnId) return el;
    const idx = msgs.findIndex(x => x.id === turnId);
    if (idx < 0) return el;
    const pairBId = el.dataset?.pairBId;
    if (pairBId) {
      const hydratedPair = Z.getTurnPairAdapter?.()?.hydratePair?.(el, idx, chat, msgs);
      if (hydratedPair) return hydratedPair;
    }
    const fresh = buildTurnCard(msgs[idx], idx, chat, msgs);
    el.replaceWith(fresh);
    Z.ui?.reapplyActiveFindOnNode?.(fresh);
    Z.emit('turn:rendered', { card: fresh, msg: msgs[idx], chat });
    return fresh;
  }

  const SAFETY_HARM_TITLES = new Map([
    [7, 'Harassment'],
    [8, 'Hate'],
    [9, 'Sexually Explicit'],
    [10, 'Dangerous Content'],
  ]);
  const SAFETY_PROB_TITLES = new Map([
    [1, 'Negligible'],
    [2, 'Low'],
    [3, 'Medium'],
    [4, 'High'],
  ]);

  function cleanFeedbackMsg(rawMsg) {
    if (typeof rawMsg !== 'string' || !rawMsg.trim()) return '';
    const cleaned = rawMsg.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
    const first = cleaned.split(/(?<=[.!?])\s+/)[0] || '';
    return first.length <= 160 ? first : (first.slice(0, 157) + '…');
  }

  function buildBlockNoticeCard(m, chat) {
    const pf = m?.promptFeedback;
    if (!pf || pf.dismissed) return null;
    const fr = Number(pf.finishReason ?? 8);
    const codeLabel = pf.codeLabel || Z.rpc?.BLOCK_REASON_LABELS?.get(fr) || `CODE ${fr}`;
    const stageTxt = pf.rescueStage === 'answer'
      ? 'Generated text preserved up to the block point ("..."). Send "continue" below.'
      : pf.rescueStage === 'thought'
        ? 'Thoughts preserved above. Send "continue" below to generate the response.'
        : 'Blocked at token 0. Send "continue" below to bypass or edit your prompt.';

    const ratingsList = Array.isArray(pf.ratings) ? pf.ratings : [];
    const ratingChips = ratingsList.length
      ? h('div', { className: 'zs-block-notice-ratings' },
          ...ratingsList.map((r) => {
            const catLbl = SAFETY_HARM_TITLES.get(Number(r.category)) || `Category ${r.category}`;
            const probNum = Number(r.probability);
            const probLbl = SAFETY_PROB_TITLES.get(probNum) || String(r.probability || '');
            const sevCls = probNum >= 4 ? ' is-high' : (probNum === 3 ? ' is-med' : '');
            return h('span', { className: `zs-safety-chip${sevCls}`, textContent: `${catLbl}: ${probLbl}` });
          })
        )
      : null;

    const cleanMsg = cleanFeedbackMsg(pf.finishMessage);
    const subParts = [];
    if (cleanMsg) subParts.push(cleanMsg);
    subParts.push(stageTxt);

    const box = h('div', { className: 'zs-block-notice' },
      h('span', { className: 'zs-block-notice-icon', textContent: '🛡️' }),
      h('div', { className: 'zs-block-notice-body' },
        h('div', { className: 'zs-block-notice-head' },
          h('span', { className: 'zs-block-notice-title', textContent: `Response blocked · ${codeLabel}` }),
          h('span', { className: 'zs-block-notice-code', textContent: `finishReason: ${fr}` })
        ),
        ratingChips,
        h('div', { className: 'zs-block-notice-sub', textContent: subParts.join(' — ') })
      ),
      h('button', {
        type: 'button',
        className: 'zs-block-notice-close',
        title: 'Dismiss',
        'aria-label': 'Dismiss notice',
        textContent: '×',
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          pf.dismissed = true;
          if (chat?.id) Z.db.markChatDirty(chat.id, true);
          box.remove();
          Z.minimap?.scheduleUpdate?.();
        },
      })
    );
    return box;
  }

  function buildErrorNoticeCard(m, chat, messages, getIdx) {
    const errText = String(m?.errorMessage || '');
    const isGenerating = Boolean(chat?.id && Z.rpc?.isChatGenerating?.(chat.id));
    const copyBtn = h('button', {
      type: 'button',
      className: 'zs-small-btn zs-err-copy-btn',
      'data-act': 'copy-error',
      textContent: 'Copy error',
      title: 'Copy full error details',
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        const setLabel = (txt) => {
          copyBtn.textContent = txt;
          setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = 'Copy error'; }, 1200);
        };
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(errText).then(() => setLabel('Copied'), () => setLabel('Copy failed'));
        } else {
          setLabel('Copy failed');
        }
      },
    });
    const retryBtn = h('button', {
      type: 'button',
      className: 'zs-small-btn zs-err-retry-btn',
      'data-act': 'retry-error',
      textContent: 'Retry',
      title: 'Retry this response',
      disabled: isGenerating,
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (chat?.id && Z.rpc?.isChatGenerating?.(chat.id)) return;
        requestRerunTurn(getIdx(), messages);
      },
    });
    return h('div', { className: 'zs-block-notice is-error-card' },
      h('span', { className: 'zs-block-notice-icon', textContent: '\u26a0\ufe0f' }),
      h('div', { className: 'zs-block-notice-body' },
        h('div', { className: 'zs-block-notice-head' },
          h('span', { className: 'zs-block-notice-title', textContent: 'Generation interrupted' }),
          h('div', { className: 'zs-block-notice-actions' }, copyBtn, retryBtn)
        ),
        h('div', { className: 'zs-block-notice-sub', textContent: errText })
      )
    );
  }

  function buildMaxTokensNoticeCard(m, chat, messages) {
    const isGenerating = Boolean(chat?.id && Z.rpc?.isChatGenerating?.(chat.id));
    let lastNonHiddenIdx = -1;
    for (let i = (messages?.length || 0) - 1; i >= 0; i--) {
      if (messages[i] && !messages[i].hidden) {
        lastNonHiddenIdx = i;
        break;
      }
    }
    const isLatest = lastNonHiddenIdx >= 0 && messages[lastNonHiddenIdx]?.id === m.id;
    const contBtn = h('button', {
      type: 'button',
      className: 'zs-small-btn zs-max-tok-continue-btn',
      'data-act': 'continue-max-tokens',
      textContent: 'Continue',
      title: isLatest ? 'Send a continuation turn' : 'Continue is only available on the latest response',
      disabled: isGenerating || !isLatest,
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (chat?.id && Z.rpc?.isChatGenerating?.(chat.id)) return;
        Z.rpc?.continueMaxTokensTurn?.(m.id);
      },
    });
    const box = h('div', { className: 'zs-block-notice is-max-tokens-card' },
      h('span', { className: 'zs-block-notice-icon', textContent: '\u26a1' }),
      h('div', { className: 'zs-block-notice-body' },
        h('div', { className: 'zs-block-notice-head' },
          h('span', { className: 'zs-block-notice-title', textContent: 'Output limit reached (MAX_TOKENS)' }),
          h('div', { className: 'zs-block-notice-actions' }, contBtn)
        ),
        h('div', { className: 'zs-block-notice-sub', textContent: 'Response was truncated at the maximum output token limit.' })
      ),
      h('button', {
        type: 'button',
        className: 'zs-block-notice-close',
        title: 'Dismiss',
        'aria-label': 'Dismiss notice',
        textContent: '\u00d7',
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          m.maxTokensDismissed = true;
          if (chat?.id) Z.db.markChatDirty(chat.id, true);
          box.remove();
          Z.minimap?.scheduleUpdate?.();
        },
      })
    );
    return box;
  }

  function appendTurnCard(m) {
    const chat = Z.db.getActiveChat();
    const msgs = Z.db.getActiveMessages();
    const chatCol = Z.uiRefs?.chatCol;
    if (!chat || !chatCol || !m) return null;
    const empty = chatCol.querySelector('.zs-empty-state');
    if (empty) empty.remove();
    const idx = msgs.indexOf(m);
    const node = buildTurnCard(m, idx >= 0 ? idx : msgs.length - 1, chat, msgs);
    chatCol.appendChild(node);
    syncPrimaryRerunStates();
    const sc = Z.uiRefs?.scroller;
    if (sc) sc.scrollTop = sc.scrollHeight;
    Z.perf?.scheduleSyncWindows?.();
    Z.minimap?.scheduleUpdate?.();
    schedulePinnedSubheads();
    Z.tokens?.scheduleVisualSync?.();
    return node;
  }

  function computeInlineEditRoom(cardEl) {
    const sc = Z.uiRefs?.scroller;
    const scRect = sc?.getBoundingClientRect?.();
    const compWrap = Z.uiRefs?.composerTa?.closest?.('.zs-composer-wrap');
    const compTop = compWrap ? compWrap.getBoundingClientRect().top : (scRect ? scRect.bottom : window.innerHeight - 130);
    const cardRect = cardEl?.isConnected ? cardEl.getBoundingClientRect() : null;
    const scTop = scRect ? scRect.top : 56;
    const estEdTop = cardRect ? Math.max(cardRect.top + 46, scTop + 14) : (scTop + 56);
    return Math.max(64, Math.floor(compTop - estEdTop - 44));
  }

  function shouldAutoFullscreenEdit(m, oldCard) {
    const txt = String(m?.text || '');
    if (txt.length >= 6000) return true;
    const room = computeInlineEditRoom(oldCard);
    const colW = Math.max(320, (oldCard?.clientWidth || Z.uiRefs?.chatCol?.clientWidth || 720) - 36);
    const fs = Number(m?.role === 'model' ? Z.db?.store?.prefs?.modelFontSizePx : Z.db?.store?.prefs?.userFontSizePx) || 14;
    const lineH = Math.max(18, Math.round(fs * 1.5));
    const cpl = Math.max(32, Math.floor(colW / (fs * 0.54)));
    let wrappedLines = 0;
    const lines = txt.split('\n');
    for (let i = 0; i < lines.length; i++) {
      wrappedLines += Math.max(1, Math.ceil((lines[i].length || 1) / cpl));
      if (wrappedLines * lineH + 16 > room) return true;
    }
    return (wrappedLines * lineH + 16) > room;
  }

  function openTurnEditorModal(m, chat, messages, initialDraft = null) {
    if (!m || !chat) return;
    const existing = document.querySelector('.zs-prompt-modal-backdrop');
    if (existing) existing.remove();

    const origText = m.text || '';
    let draftText = initialDraft !== null ? String(initialDraft) : origText;
    Z.uiState.editingTurnId = m.id;
    Z.uiState.editingModalTurnId = m.id;
    if (document.querySelector(`.zs-turn[data-msg-id="${m.id}"]`)?.classList.contains('is-editing')) {
      patchTurnCard(m.id);
    }

    const rootHost = document.getElementById('__zero_root') || document.body;
    const isUser = m.role === 'user';
    let closed = false;

    const closeWithoutSave = () => {
      if (closed) return;
      closed = true;
      backdrop.remove();
      window.removeEventListener('keydown', onWinKey, true);
      if (Z.uiState.editingModalTurnId === m.id) delete Z.uiState.editingModalTurnId;
      if (Z.uiState.editingTurnId === m.id) Z.uiState.editingTurnId = null;
      patchTurnCard(m.id);
      Z.minimap?.scheduleUpdate?.();
    };

    const commitModal = async (andRerun = false) => {
      if (closed) return;
      closed = true;
      const val = hasPerf ? (ta.value ?? draftText) : ta.value;
      backdrop.remove();
      window.removeEventListener('keydown', onWinKey, true);
      if (Z.uiState.editingModalTurnId === m.id) delete Z.uiState.editingModalTurnId;
      if (Z.uiState.editingTurnId === m.id) Z.uiState.editingTurnId = null;
      if (val !== origText) {
        m.text = val;
        m.edited = true;
        chat.updatedAt = Date.now();
        Z.db.markChatDirty(chat.id);
      }
      patchTurnCard(m.id);
      Z.tokens?.scheduleTokenRefresh?.(true);
      Z.minimap?.scheduleUpdate?.();
      if (andRerun && isUser) {
        const idx = messages.findIndex(x => x.id === m.id);
        if (idx >= 0) await requestRerunTurn(idx, messages);
      }
    };

    const hasPerf = Boolean(Z.perf?.attachTextarea);
    const fmtSpNum = (n) => String(Math.max(0, Math.round(n || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const countLinesFast = (txt) => {
      const s = String(txt ?? '');
      let cnt = 1, pos = -1;
      while ((pos = s.indexOf('\n', pos + 1)) !== -1) cnt++;
      return cnt;
    };
    const formatEditorStats = (txt) => {
      const s = String(txt ?? '');
      return `${fmtSpNum(countLinesFast(s))} lines · ${fmtSpNum(s.length)} chars`;
    };
    const metaInfo = h('span', { textContent: formatEditorStats(draftText) });
    const ta = h('textarea', {
      className: 'zs-prompt-modal-ta',
      spellcheck: false,
      value: hasPerf ? '' : draftText,
      placeholder: isUser ? 'Edit user message...' : 'Edit model response...',
      onInput: (e) => {
        if (e.target.dataset?.zsVcActive === '1') return;
        draftText = e.target.value;
        metaInfo.textContent = formatEditorStats(draftText);
      },
      onKeydown: (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeWithoutSave();
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          commitModal(false);
        }
      },
    });
    const edGutter = h('div', { className: 'zs-ed-gutter' }, h('div', { className: 'zs-ed-gutter-inner' }));
    const taWrap = h('div', { className: 'zs-turn-modal-ta-wrap' },
      edGutter,
      h('div', { className: 'zs-turn-modal-ed-pane' }, ta)
    );

    const cancelBtn = h('button', {
      type: 'button',
      className: 'zs-small-btn',
      textContent: 'Cancel (Esc)',
      onClick: closeWithoutSave,
    });
    const rerunBtn = isUser ? h('button', {
      type: 'button',
      className: 'zs-small-btn',
      textContent: 'Save & Rerun',
      onClick: () => commitModal(true),
    }) : null;
    const saveBtn = h('button', {
      type: 'button',
      className: 'zs-small-btn zs-btn-primary',
      textContent: 'Save',
      onClick: () => commitModal(false),
    });

    const rolePill = h('span', {
      className: 'zs-turn-author',
      style: 'margin-right:auto;',
      textContent: isUser ? 'Edit User Turn' : 'Edit Model Turn',
    });

    const modal = h('div', {
      className: 'zs-prompt-modal',
      onClick: (e) => e.stopPropagation(),
    },
      h('div', { className: 'zs-prompt-modal-head' }, rolePill, rerunBtn, cancelBtn, saveBtn),
      taWrap,
      h('div', { className: 'zs-prompt-modal-foot' },
        h('span', { textContent: 'Enter — newline · Ctrl+Enter — save · Esc — cancel without saving' }),
        metaInfo
      )
    );

    const backdrop = h('div', {
      className: 'zs-prompt-modal-backdrop',
      onClick: closeWithoutSave,
    }, modal);

    const onWinKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeWithoutSave();
      }
    };
    window.addEventListener('keydown', onWinKey, true);
    rootHost.appendChild(backdrop);

    if (hasPerf) {
      const edCtrl = Z.perf.attachTextarea(ta, {
        minHeight: 160,
        getMaxHeight: () => Math.max(220, taWrap.clientHeight || (window.innerHeight - 210)),
        isTurnEditor: true,
        fillContainer: true,
        gutterEl: edGutter,
        initialValue: draftText,
        onValueChange: (val) => {
          draftText = val;
          metaInfo.textContent = formatEditorStats(val);
        },
        onKeyAction: (e, val) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            closeWithoutSave();
            return true;
          }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            draftText = val;
            commitModal(false);
            return true;
          }
          return false;
        },
      });
    }
    requestAnimationFrame(() => {
      if (hasPerf) Z.perf?.attachTextarea?.(ta)?.refreshLayout?.();
      ta.focus({ preventScroll: true });
    });
  }

  const drivePreviewUrls = new Map();
  const drivePreviewLoading = new Map();

  function ensureDrivePreviewUrl(driveId) {
    if (!driveId) return Promise.resolve('');
    if (drivePreviewUrls.has(driveId)) return Promise.resolve(drivePreviewUrls.get(driveId));
    if (drivePreviewLoading.has(driveId)) return drivePreviewLoading.get(driveId);
    const p = (async () => {
      try {
        const blob = await Z.rpc?.downloadDriveBlob?.(driveId);
        if (!blob) return '';
        const u = URL.createObjectURL(blob);
        drivePreviewUrls.set(driveId, u);
        return u;
      } catch (_) {
        return '';
      } finally {
        drivePreviewLoading.delete(driveId);
      }
    })();
    drivePreviewLoading.set(driveId, p);
    return p;
  }

  function buildTurnAttachmentsBlock(m, chat) {
    const atts = Array.isArray(m?.attachments) ? m.attachments.filter(Boolean) : [];
    if (!atts.length) return null;
    const wrap = h('div', { className: 'zs-att-turn-wrap' });
    const modelId = Z.db?.store?.prefs?.modelId || '';

    const fmtTok = (att) => {
      const info = Z.tokens?.getAttachmentTokenInfo?.(att, modelId) || { tokens: att.tokenCount || 0, exact: Boolean(att.tokenExact) };
      if (info.cleared) return '0 tok';
      if (!info.tokens) return '... tok';
      const pre = info.exact ? '' : '~';
      const fmtC = (n) => (Z.tokens?.formatTokCompact ? Z.tokens.formatTokCompact(n) : n);
      return `${pre}${fmtC(info.tokens)} tok`;
    };
    const fmtSize = (sz) => Z.ui?.formatStorageBytes ? Z.ui.formatStorageBytes(sz) : `${Math.round((Number(sz) || 0) / 1024)} KB`;

    const syncCardHideDom = (att, cardEl, eyeBtnEl, isClearedFlag = false) => {
      const hidden = Boolean(att?.hidden);
      cardEl.classList.toggle('is-ctx-excluded', Boolean(hidden || isClearedFlag));
      cardEl.classList.toggle('is-txt-trimmed', Boolean(att?.trimmed && !hidden));
      if (eyeBtnEl) {
        eyeBtnEl.classList.toggle('is-excluded', hidden);
        const k = att?.kind;
        const noun = k === 'pdf' ? 'PDF' : (k === 'video' ? 'video' : (k === 'audio' ? 'audio' : (k === 'text' ? 'file' : 'image')));
        eyeBtnEl.title = isClearedFlag
          ? (hidden ? 'Local file cleared (excluded & 0 tok)' : 'Local file cleared — exclude or remove card (already 0 tok)')
          : (hidden ? `Include ${noun} in AI context` : `Exclude ${noun} from AI context`);
        const p = eyeBtnEl.querySelector('path');
        if (p) p.setAttribute('d', hidden ? ICONS.eyeOff : ICONS.eye);
      }
    };

    const getAttSig = (list) => JSON.stringify((list || []).map(a => [a.id, a.mediaId, a.driveId, a.driveOwner || '', a.hidden, Boolean(a.trimmed), a.name]));

    const toggleAttHidden = (att, cardEl, eyeBtnEl, isClearedFlag = false) => {
      att.hidden = !att.hidden;
      Z.db.markChatDirty(chat.id);
      if (cardEl) {
        syncCardHideDom(att, cardEl, eyeBtnEl, isClearedFlag);
        wrap.dataset.zsAttSig = getAttSig(m.attachments);
      } else {
        patchTurnCard(m.id);
      }
      Z.tokens?.scheduleTokenRefresh?.(true);
    };

    const removeAtt = (att) => {
      m.attachments = (m.attachments || []).filter(x => x !== att && x?.id !== att.id);
      if (!m.attachments.length) delete m.attachments;
      Z.db.markChatDirty(chat.id);
      patchTurnCard(m.id);
      Z.tokens?.scheduleTokenRefresh?.(true);
    };

    const strip = h('div', { className: 'zs-media-strip' });
    const isSingle = atts.length === 1;
    for (const att of atts) {
      const isPdf = att.kind === 'pdf';
      const isVideo = att.kind === 'video';
      const isAudio = att.kind === 'audio';
      const isImg = att.kind === 'image';
      const isText = !isPdf && !isVideo && !isAudio && !isImg;
      const isCleared = !isText && Boolean(Z.db?.isAttachmentCleared?.(att));
      const canTrimText = isText && Boolean(
        Z.tokens?.isTextTrimmable
          ? Z.tokens.isTextTrimmable(att.text)
          : (String(att.text || '').replace(/\r\n?/g, '\n').split('\n').length >= 20)
      );
      const isTrimmedText = Boolean(canTrimText && att.trimmed);
      const kindCls = isPdf ? ' is-pdf-card' : (isVideo ? ' is-vid-card' : (isAudio ? ' is-aud-card' : (isText ? ' is-txt-card' : '')));
      const card = h('div', {
        className: `zs-media-card${kindCls}${isSingle ? ' is-single-card' : ''}${(att.hidden || isCleared) ? ' is-ctx-excluded' : ''}${isTrimmedText && !att.hidden ? ' is-txt-trimmed' : ''}`,
      });
      const tokInfoInit = Z.tokens?.getAttachmentTokenInfo?.(att, modelId);
      const tokBadge = h('span', {
        className: 'zs-att-tok-badge',
        'data-att-id': att.id,
        textContent: fmtTok(att),
        title: isTrimmedText && tokInfoInit && (tokInfoInit.origTokens ?? tokInfoInit.tokens) > tokInfoInit.tokens
          ? `Trimmed in AI context: ${tokInfoInit.tokens.toLocaleString('en-US')} of ${tokInfoInit.origTokens.toLocaleString('en-US')} tokens`
          : '',
      });
      let txtSheetEl = null;
      const curAcctEmail = String(Z.rpc?.getAccountInfo?.()?.email || '').trim().toLowerCase();
      const isForeignDrive = Boolean(!isText && att.driveId && att.driveOwner && curAcctEmail && String(att.driveOwner).trim().toLowerCase() !== curAcctEmail);
      const isOverInline = Boolean(!isText && Number(att.size) > 25 * 1024 * 1024);
      const needsDriveSync = Boolean(!isText && !isCleared && (isForeignDrive || (isOverInline && !att.driveId)));
      const makeSrcCornerPill = () => h('span', {
        className: 'zs-src-pill-corner ' + (isCleared ? 'is-cleared' : (needsDriveSync ? 'is-warn' : (!isText && att.driveId ? 'is-drive' : 'is-local'))),
        title: isCleared
          ? 'Local file deleted from IndexedDB — will not be sent to model (0 tok)'
          : (needsDriveSync
            ? (isForeignDrive
              ? (att.mediaId
                ? `Drive file from ${att.driveOwner} — local copy ready in IDB; click Upload to current Drive`
                : `Drive file belongs to ${att.driveOwner} with no local IndexedDB copy`)
              : 'File exceeds 25 MB inline limit — click Upload to current Drive to send cleanly')
            : (!isText && att.driveId ? `Stored & sent via Google Drive${att.driveOwner ? ` (${att.driveOwner})` : ''}` : (isText ? 'Stored inline in chat' : 'Stored locally in IndexedDB'))),
        textContent: isCleared ? 'Cleared' : (needsDriveSync ? (att.mediaId ? 'Drive !' : 'Other acct') : (!isText && att.driveId ? 'Drive' : 'Local')),
      });
      const noun = isPdf ? 'PDF' : (isVideo ? 'video' : (isAudio ? 'audio' : (isText ? 'file' : 'image')));
      const eyeBtn = h('button', {
        type: 'button',
        className: 'zs-media-card-btn' + (att.hidden ? ' is-excluded' : ''),
        title: isCleared
          ? (att.hidden ? 'Local file cleared (excluded & 0 tok)' : 'Local file cleared — exclude or remove card (already 0 tok)')
          : (att.hidden ? `Include ${noun} in AI context` : `Exclude ${noun} from AI context`),
        onClick: (e) => { e.stopPropagation(); toggleAttHidden(att, card, eyeBtn, isCleared); },
      }, makeSvg(att.hidden ? ICONS.eyeOff : ICONS.eye, 14));
      const dlBtn = h('button', {
        type: 'button',
        className: 'zs-media-card-btn',
        title: isPdf ? `Download PDF (${fmtSize(att.size)})` : (isText ? `Download file (${fmtSize(att.size)})` : (isVideo ? `Download video (${fmtSize(att.size)})` : (isAudio ? `Download audio (${fmtSize(att.size)})` : 'Download image'))),
        onClick: (e) => { e.stopPropagation(); Z.ui?.downloadAttachmentObj?.(att); },
      }, makeSvg(ICONS.download, 14));
      const delBtn = h('button', {
        type: 'button',
        className: 'zs-media-card-btn',
        title: `Remove ${noun} from message`,
        onClick: (e) => { e.stopPropagation(); removeAtt(att); },
      }, makeSvg(ICONS.close, 14));

      const toolBtns = [eyeBtn];
      if (canTrimText) {
        const trimBtn = h('button', {
          type: 'button',
          className: 'zs-media-card-btn' + (isTrimmedText ? ' is-trimmed' : ''),
          title: isTrimmedText
            ? 'Restore full file in AI context'
            : 'Trim middle from AI context (keep head & tail lines)',
          onClick: (e) => {
            e.stopPropagation();
            att.trimmed = !att.trimmed;
            const trimmedNow = Boolean(canTrimText && att.trimmed);
            const ti = Z.tokens?.getAttachmentTokenInfo?.(att, modelId) || { tokens: att.tokenCount || 0, exact: Boolean(att.tokenExact) };
            card.classList.toggle('is-txt-trimmed', trimmedNow && !att.hidden);
            trimBtn.classList.toggle('is-trimmed', trimmedNow);
            trimBtn.title = trimmedNow ? 'Restore full file in AI context' : 'Trim middle from AI context (keep head & tail lines)';
            tokBadge.textContent = fmtTok(att);
            tokBadge.title = trimmedNow && (ti.origTokens ?? ti.tokens) > ti.tokens
              ? `Trimmed in AI context: ${ti.tokens.toLocaleString('en-US')} of ${ti.origTokens.toLocaleString('en-US')} tokens`
              : '';
            if (txtSheetEl) {
              const keepNow = trimmedNow && Z.tokens?.getOmittedLineBounds ? Z.tokens.getOmittedLineBounds(att.text).headKeep : 0;
              Z.dom.applyTextPreviewZones?.(txtSheetEl, keepNow);
            }
            wrap.dataset.zsAttSig = getAttSig(m.attachments);
            Z.db.markChatDirty(chat.id);
            Z.tokens?.scheduleTokenRefresh?.(true);
          },
        }, makeSvg(ICONS.trimCut || ICONS.eye, 14));
        toolBtns.push(trimBtn);
      }
      if (dlBtn) toolBtns.push(dlBtn);
      if (needsDriveSync && att.mediaId && Z.rpc?.uploadBlobToDrive) {
        const reupBtn = h('button', {
          type: 'button',
          className: 'zs-media-card-btn is-warn',
          title: isForeignDrive
            ? `Upload local copy to current Google Drive (${Z.rpc?.getAccountInfo?.()?.email || 'current account'})`
            : 'Upload >25 MB file from IndexedDB to current Google Drive',
          onClick: async (e) => {
            e.stopPropagation();
            if (reupBtn.disabled) return;
            reupBtn.disabled = true;
            try {
              const rec = await Z.db.getMediaRecord(att.mediaId);
              if (!rec?.blob) throw new Error('Local IndexedDB blob missing');
              const up = await Z.rpc.uploadBlobToDrive({
                blob: rec.blob,
                name: att.name,
                mimeType: att.mimeType,
                sha256: att.sha256 || rec.sha256,
              });
              if (up?.driveId) {
                att.driveId = up.driveId;
                att.driveOwner = up.driveOwner || Z.rpc?.getAccountInfo?.()?.email || '';
                delete att._countErr;
                Z.db.markChatDirty(chat.id);
                patchTurnCard(m.id);
                Z.tokens?.scheduleTokenRefresh?.(true);
                Z.io?.showToast?.(`Uploaded "${att.name || 'file'}" to current Google Drive`);
              }
            } catch (err) {
              reupBtn.disabled = false;
              Z.io?.showToast?.('Drive upload failed: ' + String(err?.message || err));
            }
          },
        }, makeSvg(ICONS.drive || ICONS.upload, 14));
        toolBtns.push(reupBtn);
      }
      toolBtns.push(delBtn);

      const bar = h('div', { className: 'zs-media-card-bar' },
        tokBadge,
        h('div', { className: 'zs-media-card-tools' }, ...toolBtns)
      );
      card.appendChild(bar);

      const bodySlot = h('div', { className: 'zs-media-card-body' });
      const mountCoverOrImg = (src) => {
        const nodes = isAudio
          ? [
              h('div', { className: 'zs-att-aud-stage', style: 'padding:6px 0;', onClick: (e) => { e.stopPropagation(); Z.ui?.openImageLightbox?.(att); } },
                makeSvg(ICONS.audio, 26),
                h('span', { style: 'font-size:11px; color:var(--ais-muted, #9aa0a6);', textContent: `${att.duration ? `${Z.dom.formatDurationSec?.(att.duration)} · ` : ''}${fmtSize(att.size)}` })
              ),
              (() => {
                const aEl = h('audio', {
                  className: 'zs-media-audio',
                  src,
                  controls: true,
                  preload: (att.duration > 0 && (att.size || 0) > 2097152) ? 'none' : 'metadata',
                });
                aEl.addEventListener('loadedmetadata', () => {
                  if (!att.duration && Number.isFinite(aEl.duration) && aEl.duration > 0) {
                    att.duration = Math.round(aEl.duration * 100) / 100;
                    Z.db.markChatDirty(chat.id);
                  }
                }, { once: true });
                return aEl;
              })(),
            ]
          : (isVideo
            ? [(() => {
                const vEl = h('video', {
                  className: 'zs-media-video',
                  src,
                  controls: true,
                  preload: 'metadata',
                  playsinline: true,
                });
                vEl.addEventListener('loadedmetadata', () => {
                  if (!att.duration && Number.isFinite(vEl.duration) && vEl.duration > 0) {
                    att.duration = Math.round(vEl.duration * 100) / 100;
                    Z.db.markChatDirty(chat.id);
                  }
                }, { once: true });
                return vEl;
              })()]
            : [(() => {
                const imgEl = h('img', {
                  className: 'zs-media-img',
                  src,
                  alt: att.name || (isPdf ? 'PDF Preview' : 'Image'),
                  decoding: 'async',
                  onClick: (e) => { e.stopPropagation(); Z.ui?.openImageLightbox?.(att); },
                });
                imgEl.addEventListener('load', () => { wrap._zsSyncResize?.(); }, { once: true });
                return imgEl;
              })()]);
        if (isPdf) {
          nodes.push(h('span', {
            className: 'zs-pdf-cover-pill',
            textContent: `PDF${att.pageCount ? ` · ${att.pageCount}p` : ''} · ${fmtSize(att.size)}`,
          }));
        }
        nodes.push(makeSrcCornerPill());
        bodySlot.replaceChildren(...nodes);
        queueMicrotask(() => { wrap._zsSyncResize?.(); });
      };

      const mountClearedPlaceholder = (labelText) => {
        bodySlot.replaceChildren(
          h('div', {
            className: 'zs-media-cleared',
            style: isPdf ? 'cursor:pointer;' : '',
            onClick: isPdf ? (e) => { e.stopPropagation(); Z.ui?.downloadAttachmentObj?.(att); } : undefined,
          },
            makeSvg(isPdf ? ICONS.pdf : (isVideo ? ICONS.video : (isAudio ? ICONS.audio : ICONS.image)), 22),
            h('span', { textContent: labelText || `Local file cleared · ${att.name}` }),
            h('span', { style: 'font-size:10.5px; opacity:0.75;', textContent: `${att.pageCount ? `${att.pageCount}p · ` : ''}${fmtSize(att.size)}` })
          ),
          makeSrcCornerPill()
        );
      };

      const scheduleSettledMedia = (node, fn) => {
        let done = false;
        let timer = 0;
        let entry = null;
        const tryRun = () => {
          if (done) return;
          if (!node.isConnected) {
            done = true;
            if (entry) settledMediaWaiters.delete(entry);
            return;
          }
          if (Z.perf?.isFastScrolling?.()) {
            timer = setTimeout(tryRun, 60);
            return;
          }
          done = true;
          if (entry) settledMediaWaiters.delete(entry);
          fn();
        };
        entry = () => {
          if (timer) { clearTimeout(timer); timer = 0; }
          tryRun();
        };
        if (!Z.perf?.isFastScrolling?.()) {
          if (node.isConnected) fn();
          else queueMicrotask(tryRun);
          return;
        }
        settledMediaWaiters.add(entry);
        timer = setTimeout(tryRun, 75);
      };

      if (isText) {
        const keepLines = isTrimmedText && Z.tokens?.getOmittedLineBounds ? Z.tokens.getOmittedLineBounds(att.text).headKeep : 0;
        const sheet = h('div', {
          className: 'zs-txt-page-sheet',
          title: `Click to view / edit ${att.name || 'file'}`,
          onClick: (e) => {
            e.stopPropagation();
            Z.ui?.openTextAttachmentModal?.(att, {
              onSave: () => {
                Z.db.markChatDirty(chat.id);
                patchTurnCard(m.id);
              },
            });
          },
        }, Z.dom.buildTextPreviewBody(att.text, 24, 2200, true, 0, keepLines));
        txtSheetEl = sheet;
        bodySlot.replaceChildren(
          sheet,
          h('span', {
            className: 'zs-pdf-cover-pill is-txt-pill',
            textContent: `${Z.dom.getTextFilePillLabel(att)} · ${fmtSize(att.size)}`,
          }),
          makeSrcCornerPill()
        );
      } else if (isCleared) {
        mountClearedPlaceholder(`[Cleared] Local file cleared · ${att.name}`);
      } else if (isPdf) {
        if (att.coverUrl) {
          mountCoverOrImg(att.coverUrl);
        } else {
          bodySlot.appendChild(h('div', { className: 'zs-media-cleared', textContent: 'Loading preview...' }));
          scheduleSettledMedia(bodySlot, async () => {
            if (!bodySlot.isConnected) return;
            let hasLocal = true;
            if (!att.driveId && att.mediaId && Z.db?.getMediaRecord) {
              const rec = await Z.db.getMediaRecord(att.mediaId);
              hasLocal = Boolean(rec?.blob);
              if (rec?.coverUrl) att.coverUrl = rec.coverUrl;
              if (rec?.pageCount && !att.pageCount) att.pageCount = rec.pageCount;
            }
            const cov = att.coverUrl || (await Z.pdf?.ensurePdfCoverUrl?.(att)) || '';
            if (!bodySlot.isConnected) return;
            if (cov) {
              if (att.coverUrl !== cov) {
                att.coverUrl = cov;
                Z.db.markChatDirty(chat.id);
              }
              mountCoverOrImg(cov);
            } else if (!hasLocal && !att.driveId) {
              mountClearedPlaceholder(`[Cleared] Local file cleared · ${att.name}`);
            } else {
              mountClearedPlaceholder(`${att.driveId ? 'Drive PDF' : 'PDF Document'} · ${att.name}`);
            }
          });
        }
      } else {
        const useThumb = isImg && !isVideo && !isAudio;
        const cachedUrl = att.mediaId
          ? (useThumb ? (Z.db?.getCachedMediaThumbUrl?.(att.mediaId) || Z.db?.getCachedMediaUrl?.(att.mediaId)) : Z.db?.getCachedMediaUrl?.(att.mediaId))
          : (att.driveId ? (drivePreviewUrls.get(att.driveId) || '') : '');
        if (cachedUrl) {
          mountCoverOrImg(cachedUrl);
        } else if (att.mediaId) {
          bodySlot.appendChild(h('div', { className: 'zs-media-cleared', textContent: 'Loading...' }));
          scheduleSettledMedia(bodySlot, () => {
            if (!bodySlot.isConnected) return;
            const loadUrlPromise = useThumb
              ? (Z.db?.ensureMediaThumbUrl?.(att.mediaId) || Z.db?.ensureMediaUrl?.(att.mediaId))
              : Z.db?.ensureMediaUrl?.(att.mediaId);
            loadUrlPromise?.then((u) => {
              if (!bodySlot.isConnected) return;
              if (u) mountCoverOrImg(u);
              else if (att.driveId) {
                ensureDrivePreviewUrl(att.driveId).then((du) => {
                  if (!bodySlot.isConnected) return;
                  if (du) mountCoverOrImg(du);
                  else mountClearedPlaceholder();
                });
              } else {
                mountClearedPlaceholder();
              }
            });
          });
        } else if (att.driveId) {
          bodySlot.appendChild(h('div', { className: 'zs-media-cleared', textContent: 'Loading from Drive...' }));
          scheduleSettledMedia(bodySlot, () => {
            if (!bodySlot.isConnected) return;
            ensureDrivePreviewUrl(att.driveId).then((du) => {
              if (!bodySlot.isConnected) return;
              if (du) mountCoverOrImg(du);
              else mountClearedPlaceholder(`Drive preview unavailable · ${att.name}`);
            });
          });
        } else {
          mountClearedPlaceholder();
        }
      }
      card.appendChild(bodySlot);
      const baseFootName = att.name || (isPdf ? 'document.pdf' : (isVideo ? 'video.mp4' : (isAudio ? 'audio.mp3' : (isText ? 'file.txt' : 'Image'))));
      const durLbl = (isVideo || isAudio) && att.duration ? (Z.dom.formatDurationSec?.(att.duration) || '') : '';
      const footSuffix = durLbl ? ` · ${durLbl}` : ((isVideo || isAudio) && att.size ? ` · ${fmtSize(att.size)}` : '');
      const fullFootName = `${baseFootName}${footSuffix}`;
      const footTxtEl = h('span', { className: 'zs-media-foot-txt', textContent: fullFootName });
      footTxtEl.dataset.zsFullName = fullFootName;
      card.appendChild(h('div', {
        className: 'zs-media-card-foot',
        title: fullFootName,
      }, footTxtEl));
      strip.appendChild(card);
    }
    requestAnimationFrame(() => Z.dom.refitAllMediaFootnames?.(strip));
    wrap.appendChild(strip);

    return wrap;
  }

  function buildTurnCard(m, _idx, chat, messages) {
    const isUser = m.role === 'user';
    const isEditing = Z.uiState.editingTurnId === m.id && Z.uiState.editingModalTurnId !== m.id;
    const isGenerating = Boolean(Z.rpc?.isChatGenerating?.(chat?.id));
    const getIdx = () => {
      const i = messages.indexOf(m);
      return i >= 0 ? i : 0;
    };

    const card = h('div', {
      className: `zs-turn role-${m.role}${isEditing ? ' is-editing' : ''}${m.hidden ? ' is-hidden-ctx' : ''}${m.shielded ? ' is-shielded' : ''}`,
      'data-msg-id': m.id,
    });

    const eyeBtn = h('button', {
      type: 'button',
      'data-act': 'eye',
      className: 'zs-act-btn' + (m.hidden ? ' active' : ''),
      title: m.hidden ? 'Hidden from context — click to show' : 'In context — click to hide',
      onClick: () => {
        m.hidden = !m.hidden;
        const detached = !m.hidden && Boolean(Z.compactLinks?.detachCompactedSource?.(m, messages));
        Z.db.markChatDirty(chat.id);
        syncTurnContextStates();
        if (detached) Z.emit('compact:changed', { chatId: chat.id });
      },
    }, makeSvg(m.hidden ? ICONS.eyeOff : ICONS.eye, 16));

    const curIdxInit = getIdx();
    const editBtn = h('button', {
      type: 'button',
      className: 'zs-act-btn' + (isEditing ? ' active' : ''),
      title: isEditing ? 'Save changes (Enter) · Esc to cancel' : 'Edit message',
      disabled: Boolean(m.isStreaming),
      onClick: () => {
        if (isEditing) {
          card._zsCommitEdit?.();
          return;
        }
        const prevEditId = Z.uiState.editingTurnId;
        if (prevEditId && prevEditId !== m.id) {
          Z.uiState.editingTurnId = null;
          patchTurnCard(prevEditId);
        }
        if (shouldAutoFullscreenEdit(m, card)) {
          openTurnEditorModal(m, chat, messages);
          return;
        }
        Z.uiState.editingTurnId = m.id;
        delete Z.uiState.editingModalTurnId;
        patchTurnCard(m.id);
      },
    }, makeSvg(isEditing ? ICONS.check : ICONS.edit, 16));

    const rerunBtn = h('button', {
      type: 'button',
      'data-act': 'rerun',
      className: 'zs-act-btn',
      title: m.isCompactSummary ? 'Compaction summary cannot be rerun' : 'Rerun from here',
      disabled: isGenerating || Boolean(m.isCompactSummary),
      onClick: () => requestRerunTurn(getIdx(), messages),
    }, makeSvg(ICONS.rerun, 16));

    const copyBtn = h('button', {
      type: 'button',
      className: 'zs-act-btn',
      title: 'Copy text',
      onClick: () => navigator.clipboard?.writeText(m.text || '').catch(() => {}),
    }, makeSvg(ICONS.copy, 15));

    const moreBtn = h('button', {
      type: 'button',
      'data-act': 'more',
      className: 'zs-act-btn',
      title: 'More turn actions',
      'aria-label': 'More turn actions',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      onClick: (e) => {
        e.stopPropagation();
        openTurnMoreMenu({ m, card, moreBtn, chat, messages, getIdx });
      },
    }, makeSvg(ICONS.moreHoriz, 16));

    const delBtn = h('button', {
      type: 'button',
      'data-act': 'delete',
      className: 'zs-act-btn danger',
      title: 'Delete turn',
      disabled: Boolean(m.isStreaming),
      onClick: async () => {
        const ci = getIdx();
        if (isAboveLastModel(messages, ci)) {
          const ok = await Z.confirm({
            title: 'Delete message?',
            message: 'This message is above the last model response. Are you sure you want to delete it?',
            confirmLabel: 'Delete',
            danger: true,
          });
          if (!ok) return;
        }
        const pairHost = card.closest('.zs-turn-pair');
        const liveIdx = getIdx();
        if (pairHost && Z.getTurnPairAdapter?.()?.onDeleteTurn?.(m, card, chat, messages, pairHost)) {
          const healPair = Z.compactLinks?.healOrphanedCompactedRefs?.(messages);
          if (healPair?.healedCount > 0) {
            Z.db.markChatDirty(chat.id);
            Z.emit('compact:changed', { chatId: chat.id });
            Z.io?.showToast?.(`Restored ${healPair.healedCount} compacted turn${healPair.healedCount === 1 ? '' : 's'}`);
          }
          if (!messages.length) Z.emit('chat:render');
          else {
            syncTurnContextStates();
            Z.ui?.renderChatsList?.();
          }
          Z.emit('rpc:status');
          return;
        }
        if (liveIdx >= 0) messages.splice(liveIdx, 1);
        const healRes = Z.compactLinks?.healOrphanedCompactedRefs?.(messages);
        chat.messageCount = messages.length;
        Z.db.markChatDirty(chat.id);
        if (pairHost) pairHost.remove();
        else card.remove();
        if (healRes?.healedCount > 0) {
          Z.emit('compact:changed', { chatId: chat.id });
          Z.io?.showToast?.(`Restored ${healRes.healedCount} compacted turn${healRes.healedCount === 1 ? '' : 's'}`);
        }
        if (!messages.length) Z.emit('chat:render');
        else {
          syncTurnContextStates();
          Z.ui?.renderChatsList?.();
        }
        Z.emit('rpc:status');
      },
    }, makeSvg(ICONS.trash, 15));

    const showPrimaryRerun = isPrimaryRerunTurn(messages, curIdxInit);
    const actionsEl = h('div', { className: 'zs-turn-actions' },
      ...[copyBtn, editBtn, eyeBtn, showPrimaryRerun ? rerunBtn : null, delBtn, moreBtn].filter(Boolean)
    );
    card._zsActionsEl = actionsEl;
    card._zsRerunBtn = rerunBtn;
    card._zsDelBtn = delBtn;
    card.appendChild(h('div', { className: 'zs-turn-actions-sticky' }, actionsEl));

    const modelLabelText = (!isUser && (m.modelName || m.modelId))
      ? `(${m.modelName || String(m.modelId).replace(/^models\//, '')})`
      : '';

    if (m.isCompactSummary) card.dataset.roleSwapLocked = '1';
    const roleNameEl = h('span', {
      className: 'zs-author-name',
      title: m.isCompactSummary ? 'Compaction summary (role locked)' : 'Click to switch User / Model',
      textContent: isUser ? 'User' : 'Model',
      onClick: () => {
        if (m.isStreaming || card.dataset.roleSwapLocked === '1') return;
        m.role = isUser ? 'model' : 'user';
        Z.db.markChatDirty(chat.id);
        patchTurnCard(m.id);
        Z.minimap?.updateLayout?.(true);
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    });

    const authorRow = h('div', { className: 'zs-author-row' },
      h('span', { className: 'cli-turn-glyph ' + (isUser ? 'is-user' : 'is-model'), textContent: isUser ? '\u203a' : '\u25cf' }),
      roleNameEl,
      modelLabelText ? h('span', { className: 'zs-turn-model-tag', textContent: modelLabelText }) : null,
      m.timestamp ? h('span', { className: 'zs-turn-time', title: fmtFullDateTime(m.timestamp), textContent: fmtTime(m.timestamp) }) : null,
      h('span', { className: 'zs-turn-tok-badge' }),
      m.hidden ? h('span', { className: 'zs-ctx-badge', textContent: 'hidden from context' }) : null,
      m.shielded ? h('span', { className: 'zs-ctx-badge is-shield', textContent: 'protected' }) : null
    );
    card.appendChild(authorRow);
    Z.getTurnPairAdapter?.()?.decorateCard?.(card, { msg: m, idx: curIdxInit, chat, messages, authorRow, roleNameEl });

    if (isEditing) {
      const origText = m.text || '';
      let draftText = origText;
      let edResizeCleanup = null;
      const cleanupInlineWatch = () => {
        if (edResizeCleanup) {
          edResizeCleanup();
          edResizeCleanup = null;
        }
      };
      const commitAndClose = async (val, andRerun = false) => {
        cleanupInlineWatch();
        const nextVal = String(val ?? draftText);
        if (nextVal !== origText) {
          m.text = nextVal;
          m.edited = true;
          chat.updatedAt = Date.now();
          Z.db.markChatDirty(chat.id);
        }
        Z.uiState.editingTurnId = null;
        patchTurnCard(m.id);
        Z.tokens?.scheduleTokenRefresh?.(true);
        Z.minimap?.scheduleUpdate?.();
        if (andRerun && m.role === 'user') await requestRerunTurn(getIdx(), messages);
      };
      const cancelEdit = () => {
        cleanupInlineWatch();
        Z.uiState.editingTurnId = null;
        patchTurnCard(m.id);
        Z.minimap?.scheduleUpdate?.();
      };
      card._zsCommitEdit = () => commitAndClose(hasPerf ? (ta.value ?? draftText) : ta.value, false);
      card._zsCancelEdit = cancelEdit;

      const maxEdH = () => {
        const scRect = Z.uiRefs?.scroller?.getBoundingClientRect?.();
        const compWrap = Z.uiRefs?.composerTa?.closest?.('.zs-composer-wrap');
        const compTop = compWrap ? compWrap.getBoundingClientRect().top : (scRect ? scRect.bottom : window.innerHeight - 130);
        const taTop = (ta.isConnected && ta.getBoundingClientRect().height > 0)
          ? ta.getBoundingClientRect().top
          : (card.isConnected ? (card.getBoundingClientRect().top + 46) : ((scRect ? scRect.top : 56) + 56));
        const scTop = scRect ? scRect.top : 56;
        const baseTop = Math.max(taTop, scTop + 12);
        return Math.max(56, Math.floor(compTop - baseTop - 42));
      };
      const hasPerf = Boolean(Z.perf?.attachTextarea);
      const ta = h('textarea', {
        className: 'zs-turn-editor',
        rows: 1,
        value: hasPerf ? '' : origText,
        spellcheck: false,
        onInput: (e) => {
          if (e.target.dataset?.zsVcActive === '1') return;
          draftText = e.target.value;
          const cap = maxEdH();
          e.target.style.maxHeight = `${cap}px`;
          autoResize(e.target, 52, cap);
        },
        onKeydown: (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            cancelEdit();
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            commitAndClose(ta.value, true);
          } else if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            commitAndClose(ta.value, false);
          }
        },
      });
      const edWrap = h('div', { className: 'zs-turn-editor-wrap' }, ta);
      const fullscreenBtn = h('button', {
        type: 'button',
        className: 'zs-small-btn',
        textContent: 'Fullscreen',
        title: 'Expand editor into fullscreen modal',
        onClick: () => {
          cleanupInlineWatch();
          const curDraft = hasPerf ? (ta.value ?? draftText) : ta.value;
          openTurnEditorModal(m, chat, messages, curDraft);
        },
      });
      const cancelInlineBtn = h('button', {
        type: 'button',
        className: 'zs-small-btn',
        textContent: 'Cancel (Esc)',
        onClick: cancelEdit,
      });
      const saveInlineBtn = h('button', {
        type: 'button',
        className: 'zs-small-btn zs-btn-primary',
        textContent: 'Save',
        onClick: () => commitAndClose(hasPerf ? (ta.value ?? draftText) : ta.value, false),
      });
      card.append(
        edWrap,
        h('div', { className: 'zs-edit-hint-row' },
          h('div', { className: 'zs-edit-hint', textContent: 'Enter — save · Shift+Enter — newline · Ctrl+Enter — save & rerun · Esc — cancel' }),
          h('div', { className: 'zs-edit-actions' }, fullscreenBtn, cancelInlineBtn, saveInlineBtn)
        )
      );
      if (hasPerf) {
        Z.perf.attachTextarea(ta, {
          minHeight: 52,
          getMaxHeight: maxEdH,
          isTurnEditor: true,
          initialValue: origText,
          onValueChange: (val) => {
            draftText = val;
          },
          onKeyAction: (e, val) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              cancelEdit();
              return true;
            }
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commitAndClose(val, true);
              return true;
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              commitAndClose(val, false);
              return true;
            }
            return false;
          },
        });
      }
      const syncInlineCap = () => {
        if (!ta.isConnected) { cleanupInlineWatch(); return; }
        const cap = maxEdH();
        ta.style.maxHeight = `${cap}px`;
        if (ta.dataset?.zsVcActive !== '1') autoResize(ta, 52, cap);
      };
      const scEl = Z.uiRefs?.scroller;
      const onBoundEvt = () => syncInlineCap();
      window.addEventListener('resize', onBoundEvt, { passive: true });
      scEl?.addEventListener('scroll', onBoundEvt, { passive: true });
      edResizeCleanup = () => {
        window.removeEventListener('resize', onBoundEvt);
        scEl?.removeEventListener('scroll', onBoundEvt);
      };
      requestAnimationFrame(() => {
        syncInlineCap();
        ta.focus({ preventScroll: true });
      });
    } else {
      if (!isUser && (m.thought || m.isStreaming)) {
        const isThExcl = Z.tokens?.isThoughtExcluded
          ? Z.tokens.isThoughtExcluded(m)
          : (typeof m.thoughtHidden === 'boolean' ? m.thoughtHidden : Boolean(Z.db?.store?.prefs?.hideThoughtsCtx && !m.shielded));
        const isExp = !isThExcl && Z.uiState.expandedThoughts.has(m.id);
        const thCard = h('div', {
          className: 'zs-thought-card' + (isExp ? ' expanded' : '') + (isThExcl ? ' is-ctx-excluded' : ''),
          style: m.thought ? '' : 'display:none',
        });
        const thEyeBtn = h('button', {
          type: 'button',
          className: 'zs-th-eye-btn' + (isThExcl ? ' is-excluded' : ''),
          'data-act': 'th-eye',
          title: isThExcl ? 'Include thoughts in AI context' : 'Exclude thoughts from AI context',
          onClick: (e) => {
            e.stopPropagation();
            const curExcl = Z.tokens?.isThoughtExcluded
              ? Z.tokens.isThoughtExcluded(m)
              : (typeof m.thoughtHidden === 'boolean' ? m.thoughtHidden : Boolean(Z.db?.store?.prefs?.hideThoughtsCtx && !m.shielded));
            m.thoughtHidden = !curExcl;
            if (m.thoughtHidden) Z.uiState.expandedThoughts.delete(m.id);
            Z.db.markChatDirty(chat.id);
            syncTurnContextStates();
          },
        }, makeSvg(isThExcl ? ICONS.eyeOff : ICONS.eye, 14));
        const thChevron = h('span', { className: 'cli-th-chev', textContent: isExp ? '\u25be' : '\u25b8' });
        const thLabelEl = h('span', { className: 'zs-thought-label', textContent: formatThoughtHeaderLabel(m) });
        if (m.isStreaming && !m.text && m.thoughtStartAt) registerLiveThinkTimer(thLabelEl, m.thoughtStartAt);
        const thHead = h('div', {
          className: 'zs-thought-head',
          title: 'Click to expand / collapse thoughts',
          onClick: () => {
            const next = !thCard.classList.contains('expanded');
            thCard.classList.toggle('expanded', next);
            thChevron.textContent = next ? '\u25be' : '\u25b8';
            if (next) Z.uiState.expandedThoughts.add(m.id);
            else Z.uiState.expandedThoughts.delete(m.id);
            if (next && thBody) {
              const normTh = normalizeThoughtText(m.thought);
              if (thBody.dataset.zsRenderedTh !== normTh) {
                renderTurnMarkdown(thBody, normTh, `${m.id}:th`, { msg: m, isBody: false, isThought: true });
                thBody.dataset.zsRenderedTh = normTh;
              }
            }
            if (!next && Z.uiRefs?.scroller) {
              const scRect = Z.uiRefs.scroller.getBoundingClientRect();
              const cardTop = card.getBoundingClientRect().top;
              if (cardTop < scRect.top) card.scrollIntoView({ block: 'start' });
            }
            Z.minimap?.scheduleUpdate?.();
            schedulePinnedSubheads();
          },
        },
          thChevron,
          h('span', { className: 'zs-thought-spark' + (m.isStreaming && !m.text ? ' spinning' : '') }, makeSvg(ICONS.spark, 13)),
          thLabelEl,
          h('span', { className: 'zs-th-tok-badge' }),
          thEyeBtn
        );
        const thBody = h('div', { className: 'zs-thought-body zs-md' });
        const initNormTh = normalizeThoughtText(m.thought);
        renderTurnMarkdown(thBody, initNormTh, `${m.id}:th`, { msg: m, isBody: false, isThought: true, isStreaming: Boolean(m.isStreaming) });
        thBody.dataset.zsRenderedTh = initNormTh;
        thCard.append(thHead, thBody);
        const thDecos = Z.getThoughtDecorators?.();
        if (thDecos && thDecos.length) {
          const decoCtx = { msg: m, chat, card, thCard, thHead, thBody, thChevron, isStreaming: Boolean(m.isStreaming), isExcluded: isThExcl };
          for (let d = 0; d < thDecos.length; d++) {
            try { thDecos[d](decoCtx); } catch (_) {}
          }
        }
        card.appendChild(thCard);
      }

      if (!isUser && m.isStreaming && !m.text) {
        const shimmerEl = h('span', { className: 'zs-thinking-shimmer', textContent: getStreamingShimmerText(m) });
        if (m.thoughtStartAt && !m.groundingData?.liveStatus) registerLiveThinkTimer(shimmerEl, m.thoughtStartAt);
        card.appendChild(shimmerEl);
      }

      const attWrap = buildTurnAttachmentsBlock(m, chat);
      if (attWrap) {
        attWrap.dataset.zsAttSig = JSON.stringify((m.attachments || []).map(a => [a.id, a.mediaId, a.driveId, a.hidden, Boolean(a.trimmed), a.name]));
        card.appendChild(attWrap);
      }

      const mdHost = h('div', { className: 'zs-md zs-turn-body' + (isUser ? ' is-user' : '') });
      const { displayText, citeMap } = (!isUser && !isEditing)
        ? applyInlineGroundingToText(m.text || '', m.groundingData)
        : { displayText: m.text || '', citeMap: null };
      renderTurnMarkdown(mdHost, displayText, `${m.id}:body`, { msg: m, isBody: true, isThought: false, isStreaming: Boolean(m.isStreaming), citeMap });
      if (mdHost._zsMdCtrl) card._zsMdCtrl = mdHost._zsMdCtrl;
      card.appendChild(mdHost);

      if (!isUser) {
        const gndFooter = buildGroundingFooter(m);
        if (gndFooter) {
          gndFooter.dataset.zsGndSig = JSON.stringify([m.groundingData?.chunks, m.groundingData?.urls, m.groundingData?.searchSuggestions, m.groundingData?.queries]);
          card.appendChild(gndFooter);
        }
      }

      if (!isUser && m.promptFeedback && !m.promptFeedback.dismissed) {
        const noticeEl = buildBlockNoticeCard(m, chat);
        if (noticeEl) card.appendChild(noticeEl);
      } else if (!isUser && m.errorMessage && !m.isStreaming) {
        card.appendChild(buildErrorNoticeCard(m, chat, messages, getIdx));
      } else if (!isUser && !m.isStreaming && Number(m.finishReason) === 2 && !m.maxTokensDismissed) {
        card.appendChild(buildMaxTokensNoticeCard(m, chat, messages));
      }
    }

    const footerBits = [];
    if (!isUser && m.durationMs) footerBits.push(`${(m.durationMs / 1000).toFixed(2)}s`);
    if (isEditing) footerBits.push('Editing');
    else if (m.edited) footerBits.push('Edited');
    if (footerBits.length) {
      card.appendChild(h('div', { className: 'zs-turn-footer', textContent: footerBits.join(' · ') }));
    }

    if (!isEditing && !m.isStreaming) Z.ui?.reapplyActiveFindOnNode?.(card);
    return card;
  }

  function syncLiveStreamingTurn(payload) {
    const uiRefs = Z.uiRefs;
    const msg = payload?.msg || payload;
    const chatId = payload?.chatId || null;
    if (!uiRefs || !msg) return;
    if (chatId && chatId !== Z.db?.store?.prefs?.activeChatId) return;
    const turnEl = uiRefs.chatCol.querySelector(`.zs-turn[data-msg-id="${msg.id}"]`);
    if (!turnEl) return;

    const sc = uiRefs.scroller;
    const nearBottom = sc ? (sc.scrollHeight - sc.scrollTop - sc.clientHeight < 140) : true;

    const thCard = turnEl.querySelector('.zs-thought-card');
    if (thCard) {
      const thExclLive = Z.tokens?.isThoughtExcluded
        ? Z.tokens.isThoughtExcluded(msg)
        : (typeof msg.thoughtHidden === 'boolean' ? msg.thoughtHidden : Boolean(Z.db?.store?.prefs?.hideThoughtsCtx && !msg.shielded));
      thCard.style.display = msg.thought ? '' : 'none';
      thCard.classList.toggle('is-ctx-excluded', thExclLive);
      const thEyeBtn = thCard.querySelector('.zs-th-eye-btn');
      if (thEyeBtn) {
        thEyeBtn.classList.toggle('is-excluded', thExclLive);
        thEyeBtn.title = thExclLive ? 'Include thoughts in AI context' : 'Exclude thoughts from AI context';
        const p = thEyeBtn.querySelector('path');
        if (p) p.setAttribute('d', thExclLive ? ICONS.eyeOff : ICONS.eye);
      }
      const thBody = thCard.querySelector('.zs-thought-body');
      const thSpark = thCard.querySelector('.zs-thought-spark');
      const nowT = performance.now();
      if (thBody && thCard.classList.contains('expanded') && (nowT - lastThoughtRenderTs > 60 || (msg.thought || '').length < 400)) {
        const normTh = normalizeThoughtText(msg.thought);
        if (thBody.dataset.zsRenderedTh !== normTh) {
          renderTurnMarkdown(thBody, normTh, `${msg.id}:th`, { msg, isBody: false, isThought: true });
          thBody.dataset.zsRenderedTh = normTh;
        }
        lastThoughtRenderTs = nowT;
      }
      if (thSpark) thSpark.classList.toggle('spinning', Boolean(msg.isStreaming && !msg.text));
      const thLabelEl = thCard.querySelector('.zs-thought-label');
      if (thLabelEl) {
        thLabelEl.textContent = formatThoughtHeaderLabel(msg);
        if (msg.isStreaming && !msg.text && msg.thoughtStartAt) registerLiveThinkTimer(thLabelEl, msg.thoughtStartAt);
        else unregisterLiveThinkTimer(thLabelEl);
      }
      const thDecos = Z.getThoughtDecorators?.();
      if (thDecos && thDecos.length) {
        const thHead = thCard.querySelector('.zs-thought-head');
        const thChevron = thCard.querySelector('.cli-th-chev');
        const decoCtx = { msg, chat: Z.db?.getActiveChat?.() || { id: chatId }, card: turnEl, thCard, thHead, thBody, thChevron, isStreaming: Boolean(msg.isStreaming), isExcluded: thExclLive, isLiveUpdate: true };
        for (let d = 0; d < thDecos.length; d++) {
          try { thDecos[d](decoCtx); } catch (_) {}
        }
      }
    }

    const shimmer = turnEl.querySelector('.zs-thinking-shimmer');
    if (shimmer) {
      if (msg.text || !msg.isStreaming) {
        shimmer.style.display = 'none';
        unregisterLiveThinkTimer(shimmer);
      } else {
        shimmer.style.display = '';
        shimmer.textContent = getStreamingShimmerText(msg);
        if (msg.thoughtStartAt && !msg.groundingData?.liveStatus) registerLiveThinkTimer(shimmer, msg.thoughtStartAt);
        else unregisterLiveThinkTimer(shimmer);
      }
    }

    const mdHost = turnEl.querySelector('.zs-turn-body') || turnEl.querySelector(':scope > .zs-md');
    if (Array.isArray(msg.attachments) && msg.attachments.length && mdHost) {
      const attSig = JSON.stringify(msg.attachments.map(a => [a.id, a.mediaId, a.driveId, a.hidden, Boolean(a.trimmed), a.name]));
      const oldAtt = turnEl.querySelector('.zs-att-turn-wrap');
      if (!oldAtt || oldAtt.dataset.zsAttSig !== attSig) {
        const chatObj = Z.db?.getActiveChat?.() || { id: chatId };
        const freshAtt = buildTurnAttachmentsBlock(msg, chatObj);
        if (freshAtt) {
          freshAtt.dataset.zsAttSig = attSig;
          if (oldAtt) oldAtt.replaceWith(freshAtt);
          else mdHost.insertAdjacentElement('beforebegin', freshAtt);
        }
      }
    }
    if (mdHost) {
      const now = performance.now();
      if (now - lastLiveRenderTs > 45 || (msg.text || '').length < 400) {
        const { displayText, citeMap } = applyInlineGroundingToText(msg.text || '', msg.groundingData);
        renderTurnMarkdown(mdHost, displayText, `${msg.id}:body`, { msg, isBody: true, isThought: false, isStreaming: Boolean(msg.isStreaming), citeMap });
        lastLiveRenderTs = now;
      }
    }

    if (msg.groundingData && mdHost) {
      const gndSig = JSON.stringify([msg.groundingData.chunks, msg.groundingData.urls, msg.groundingData.searchSuggestions, msg.groundingData.queries]);
      const oldGnd = turnEl.querySelector('.zs-gnd-wrap');
      if (!oldGnd || oldGnd.dataset.zsGndSig !== gndSig) {
        const freshGnd = buildGroundingFooter(msg);
        if (freshGnd) {
          freshGnd.dataset.zsGndSig = gndSig;
          if (oldGnd) oldGnd.replaceWith(freshGnd);
          else mdHost.insertAdjacentElement('afterend', freshGnd);
        } else if (oldGnd) {
          oldGnd.remove();
        }
      }
    }

    if (sc && nearBottom) sc.scrollTop = sc.scrollHeight;
    Z.minimap?.scheduleUpdate?.();
    schedulePinnedSubheads();
  }

  const settledMediaWaiters = new Set();
  function flushSettledMedia() {
    if (!settledMediaWaiters.size) return;
    const list = Array.from(settledMediaWaiters);
    settledMediaWaiters.clear();
    for (let i = 0; i < list.length; i++) {
      try { list[i](); } catch (_) {}
    }
  }

  function syncTurnBookmarkStates() {
    const chatId = Z.db?.getActiveChat?.()?.id;
    const chatCol = Z.uiRefs?.chatCol;
    if (!chatCol) return;
    for (const btn of chatCol.querySelectorAll('.zs-act-btn[data-act="bookmark"]')) {
      const card = btn.closest('.zs-turn[data-msg-id]');
      const msgId = card?.dataset?.msgId;
      const active = Boolean(chatId && msgId && Z.db?.isMsgBookmarked?.(chatId, msgId));
      btn.classList.toggle('bm-active', active);
      btn.title = active ? 'Bookmarked (click to toggle message bookmark)' : 'Bookmark this message';
      const p = btn.querySelector('path');
      if (p) p.setAttribute('d', active ? ICONS.bookmark : ICONS.bookmarkOutline);
    }
  }

  Z.on('bookmarks:changed', syncTurnBookmarkStates);
  Z.on('popovers:closeOthers', () => closeActiveTurnMoreMenu());
  Z.on('turn:stream', syncLiveStreamingTurn);
  Z.on('chat:rendered', () => { closeActiveTurnMoreMenu(); schedulePinnedSubheads(); syncTurnGeneratingStates(); });
  Z.on('rpc:generating', syncTurnGeneratingStates);
  Z.turns = {
    buildTurnCard,
    buildPlaceholderTurnCard,
    estimateTurnHeightForPlaceholder,
    hydrateTurnEl,
    patchTurnCard,
    patchTurnAttachments,
    appendTurnCard,
    isAboveLastModel,
    isPrimaryRerunTurn,
    closeActiveTurnMoreMenu,
    syncPrimaryRerunStates,
    syncTurnContextStates,
    syncTurnGeneratingStates,
    syncLiveStreamingTurn,
    branchChatFrom,
    hideAboveFrom,
    syncPinnedSubheads,
    schedulePinnedSubheads,
    flushSettledMedia,
    formatThoughtHeaderLabel,
    normalizeThoughtText,
    renderTurnMarkdown,
    getActiveThinkTimerCount: () => activeThinkEls.size,
    hasThinkTimerInterval: () => thinkTimerInterval !== null,
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 06_turn_cards.js <<<<<<<<<<<<<<<<<<<<


