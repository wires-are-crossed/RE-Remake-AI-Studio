// >>>>>>>>>>>>>>>>>>>> MODULE: 13_ext_dual_gen.js >>>>>>>>>>>>>>>>>>>>

/* === EXTENSION MODULE 13: A|B DUAL GENERATION ===
 * Default-OFF opt-in standalone extension. Registers via core extension hooks
 * and Z.turnPairAdapter without modifying core/modules/00..11 or core/build.mjs.
 */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('13_ext_dual_gen', { name: 'A|B Dual Generation Extension' })) return;

  const { h, makeSvg, ICONS, uid } = Z.dom;
  const EXT_KEY = 'enableDualGen';

  function injectStyles() {
    if (document.getElementById('__zero_ext_dual_css')) return true;
    const root = document.head || document.documentElement;
    if (!root) return false;
    const st = document.createElement('style');
    st.id = '__zero_ext_dual_css';
    st.textContent = `
      .zs-turn-pair {
        position: relative;
        width: 100%;
        min-width: 0;
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 10px;
        align-items: stretch;
        contain: style;
      }
      .zs-turn-pair.is-placeholder { min-height: 76px; }
      .zs-turn-pair.is-undecided {
        padding: 5px;
        border-radius: 6px;
        border: 1px dashed rgba(158, 206, 106, 0.55);
        background: rgba(158, 206, 106, 0.035);
      }
      .zs-turn-pair.is-decided:not(.is-ab-expanded) {
        grid-template-columns: minmax(0, 1fr);
      }
      #__zero_root .zs-turn-pair.is-decided:not(.is-ab-expanded) > .zs-turn.is-hidden-ctx {
        display: none !important;
      }
      #__zero_root .zs-turn-pair.is-decided:not(.is-ab-expanded) > .zs-turn.is-ab-winner {
        border-color: rgba(158, 206, 106, 0.36) !important;
        box-shadow: inset 2px 0 0 rgba(158, 206, 106, 0.62);
      }
      #__zero_root .zs-turn-pair.is-decided:not(.is-ab-expanded) > .zs-turn.is-ab-winner.is-shielded {
        box-shadow: inset 3px 0 0 #81c995;
      }
      #__zero_root .zs-turn-pair.is-undecided > .zs-turn > .zs-author-row,
      #__zero_root .zs-turn-pair.is-ab-expanded > .zs-turn > .zs-author-row {
        position: sticky;
        top: 0;
        z-index: 17;
        background: var(--cli-panel, var(--ais-surface, #1f2335));
        padding: 8px 10px 6px;
        margin: -8px -10px 6px;
        border-bottom: 1px solid var(--cli-rule, rgba(255, 255, 255, 0.06));
      }
      .zs-turn-pair.is-nav-highlight {
        outline: 2px solid #9ece6a;
        outline-offset: 2px;
        box-shadow: 0 0 18px rgba(158, 206, 106, 0.34);
        border-radius: 6px;
      }
      #__zero_root .zs-turn-pair > .zs-turn {
        display: flex;
        flex-direction: column;
        height: 100%;
        margin: 0;
        padding: 8px 10px 10px;
        border: 1px solid var(--cli-border, var(--ais-border-soft, #3b4261));
        border-radius: 4px;
      }
      #__zero_root .zs-turn-pair > .zs-turn:not(.is-shielded):not(.is-editing) {
        background: var(--cli-panel, var(--ais-surface, #1f2335));
      }
      #__zero_root .zs-turn-pair > .zs-turn.is-ab-winner {
        border-color: rgba(158, 206, 106, 0.58) !important;
        box-shadow: inset 0 2px 0 rgba(158, 206, 106, 0.68);
      }
      #__zero_root .zs-turn-pair > .zs-turn.is-ab-winner.is-shielded {
        box-shadow: inset 3px 0 0 #81c995, inset 0 2px 0 rgba(158, 206, 106, 0.68);
      }
      #__zero_root .zs-turn-pair > .zs-turn > .zs-author-row {
        padding-right: 4px;
        align-items: center;
      }
      .zs-turn-pair .zs-ab-pick-btn {
        margin-left: auto;
        flex-shrink: 0;
      }
      .zs-ab-compare-btn {
        display: none;
        align-items: center;
        gap: 4px;
        margin-left: auto;
        flex-shrink: 0;
        font: inherit;
        font-size: 10.5px;
        font-weight: 600;
        padding: 1px 8px;
        border-radius: 999px;
        border: 1px solid var(--cli-border, rgba(122, 162, 247, 0.28));
        background: transparent;
        color: var(--ais-muted, #8c95b4);
        cursor: pointer;
        transition: background 0.13s, border-color 0.13s, color 0.13s;
      }
      .zs-ab-compare-btn:hover {
        background: var(--ais-hover, rgba(255, 255, 255, 0.08));
        border-color: var(--ais-accent, #7aa2f7);
        color: var(--ais-text, #c0caf5);
      }
      .zs-turn-pair.is-decided > .zs-turn.is-ab-winner .zs-ab-compare-btn {
        display: inline-flex;
      }
      .zs-turn-pair.is-decided > .zs-turn.is-ab-winner .zs-ab-compare-btn + .zs-ab-pick-btn {
        margin-left: 6px;
      }
      #__zero_root .zs-turn-pair > .zs-turn > .zs-turn-actions-sticky {
        order: 99;
        position: static;
        top: auto;
        z-index: 2;
        height: auto;
        min-height: 28px;
        margin-top: auto;
        padding: 8px 0 0 54px;
        display: flex;
        justify-content: flex-end;
        align-items: center;
        pointer-events: none;
      }
      #__zero_root .zs-turn-pair > .zs-turn > .zs-turn-actions-sticky > .zs-turn-actions {
        position: static;
        top: auto;
        right: auto;
        height: auto;
        max-width: 100%;
        flex-wrap: wrap;
        justify-content: flex-end;
        box-shadow: none;
        padding: 2px 3px;
      }
      #__zero_root .zs-turn-pair > .zs-turn > .zs-turn-footer {
        left: 10px;
        bottom: 12px;
      }
      #__zero_root .zs-turn-pair > .zs-turn .zs-act-btn {
        width: 24px;
        height: 24px;
      }
      .zs-ab-pill {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        font-size: 10.5px;
        font-weight: 700;
        padding: 1px 7px;
        border-radius: 999px;
        background: rgba(122, 162, 247, 0.14);
        color: var(--ais-accent, #7aa2f7);
        border: 1px solid rgba(122, 162, 247, 0.32);
      }
      .zs-ab-pill.is-b {
        background: rgba(187, 154, 247, 0.14);
        color: #bb9af7;
        border-color: rgba(187, 154, 247, 0.34);
      }
      .zs-ab-pick-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font: inherit;
        font-size: 11px;
        font-weight: 600;
        padding: 1px 9px;
        border-radius: 999px;
        border: 1px solid rgba(158, 206, 106, 0.52);
        background: rgba(158, 206, 106, 0.14);
        color: #9ece6a;
        cursor: pointer;
        transition: background 0.13s, border-color 0.13s, color 0.13s;
      }
      .zs-ab-pick-btn:hover:not(:disabled) {
        background: rgba(158, 206, 106, 0.28);
        border-color: rgba(158, 206, 106, 0.85);
        color: #e6faec;
      }
      .zs-ab-pick-btn.is-chosen {
        background: rgba(158, 206, 106, 0.24);
        border-color: #9ece6a;
        color: #bdf4cb;
      }
      .zs-ab-pick-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .zs-dual-run-btn {
        border-color: rgba(158, 206, 106, 0.52) !important;
        background: rgba(158, 206, 106, 0.16) !important;
        color: #9ece6a !important;
        font-family: var(--cli-mono, monospace);
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      .zs-dual-run-btn:hover:not(:disabled) {
        background: rgba(158, 206, 106, 0.28) !important;
        border-color: rgba(158, 206, 106, 0.78) !important;
        color: #d6f7df !important;
      }
      .zs-pill-btn.is-ab-locked, .zs-dual-run-btn.is-ab-locked {
        opacity: 0.52 !important;
        border-color: rgba(224, 175, 104, 0.58) !important;
        color: #e0af68 !important;
        cursor: not-allowed !important;
      }
      @media (max-width: 960px) {
        .zs-turn-pair { grid-template-columns: minmax(0, 1fr); }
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

  function findFirstUndecidedAbGroup(messages) {
    if (!Array.isArray(messages)) return null;
    for (let i = 0; i < messages.length - 1; i++) {
      const a = messages[i];
      const b = messages[i + 1];
      if (a && b && a.abGroupId && b.abGroupId === a.abGroupId && !a.hidden && !b.hidden) {
        return a.abGroupId;
      }
    }
    return null;
  }

  function findPairPartnerInMessages(m, idxHint, messages) {
    if (!m?.abGroupId || !Array.isArray(messages)) return null;
    if (idxHint + 1 < messages.length && messages[idxHint + 1]?.abGroupId === m.abGroupId && messages[idxHint + 1] !== m) {
      return messages[idxHint + 1];
    }
    if (idxHint - 1 >= 0 && messages[idxHint - 1]?.abGroupId === m.abGroupId && messages[idxHint - 1] !== m) {
      return messages[idxHint - 1];
    }
    return messages.find((x) => x && x.abGroupId === m.abGroupId && x.id !== m.id) || null;
  }

  function findPairSpanAt(messages, idx) {
    const m = messages?.[idx];
    if (!m || !m.abGroupId) return { start: idx, count: 1, paired: false };
    if (idx > 0 && messages[idx - 1]?.abGroupId === m.abGroupId) return { start: idx - 1, count: 2, paired: true };
    if (idx + 1 < messages.length && messages[idx + 1]?.abGroupId === m.abGroupId) return { start: idx, count: 2, paired: true };
    return { start: idx, count: 1, paired: false };
  }

  function isPairDecided(mA, mB) {
    if (!mA || !mB || mA.isStreaming || mB.isStreaming) return false;
    if (Boolean(mA.hidden) === Boolean(mB.hidden)) return false;
    const edId = Z.uiState?.editingTurnId;
    if (edId && (edId === mA.id || edId === mB.id)) return false;
    return true;
  }

  function syncPairLayoutAfterModeChange(pairEl) {
    const chat = Z.db?.getActiveChat?.();
    if (chat?.id && pairEl?.dataset?.msgId) {
      Z.perf?.invalidateTurnHeight?.(chat.id, pairEl.dataset.msgId);
    }
    Z.perf?.syncAllMdWidths?.(true);
    Z.perf?.syncBidirectionalTurnWindow?.();
    Z.minimap?.updateLayout?.(true);
    Z.turns?.schedulePinnedSubheads?.();
  }

  function toggleDualPairCompare(pairEl) {
    if (!pairEl || !pairEl.classList.contains('is-decided')) return false;
    const expanded = pairEl.classList.toggle('is-ab-expanded');
    pairEl.querySelectorAll('.zs-ab-compare-btn').forEach((b) => {
      b.textContent = expanded ? 'Hide other' : 'Compare A|B';
      b.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    });
    syncPairLayoutAfterModeChange(pairEl);
    return expanded;
  }

  function syncPairWrapperState(pairEl, msgs, msgById = null) {
    if (!pairEl) return;
    const idA = pairEl.dataset?.msgId;
    const idB = pairEl.dataset?.pairBId;
    const mA = msgById ? msgById.get(idA)?.m : msgs.find((x) => x && x.id === idA);
    const mB = msgById ? msgById.get(idB)?.m : msgs.find((x) => x && x.id === idB);
    const undecided = Boolean(mA && mB && !mA.hidden && !mB.hidden);
    const decided = isPairDecided(mA, mB);
    const prevDecided = pairEl.dataset.zsDecided === '1';
    pairEl.dataset.zsDecided = decided ? '1' : '0';
    pairEl.classList.toggle('is-undecided', undecided);
    pairEl.classList.toggle('is-decided', decided);
    if (!decided) pairEl.classList.remove('is-ab-expanded');
    const isExpanded = pairEl.classList.contains('is-ab-expanded');
    const pairStreaming = Boolean(mA?.isStreaming || mB?.isStreaming);
    const cards = pairEl.querySelectorAll(':scope > .zs-turn[data-msg-id]');
    for (let k = 0; k < cards.length; k++) {
      const card = cards[k];
      const cid = card.dataset.msgId;
      const self = cid === idA ? mA : (cid === idB ? mB : null);
      const sib = cid === idA ? mB : (cid === idB ? mA : null);
      const isWinner = Boolean(self && sib && !self.hidden && sib.hidden);
      card.classList.toggle('is-ab-winner', isWinner);
      const cmpBtn = card.querySelector('.zs-ab-compare-btn');
      if (cmpBtn) {
        cmpBtn.textContent = isExpanded ? 'Hide other' : 'Compare A|B';
        cmpBtn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
      }
      const pickBtn = card.querySelector('.zs-ab-pick-btn');
      if (pickBtn) {
        pickBtn.classList.toggle('is-chosen', isWinner);
        pickBtn.disabled = pairStreaming;
        pickBtn.textContent = isWinner ? 'Chosen \u2713' : 'Choose';
        pickBtn.title = isWinner
          ? 'Selected variant (included in model context)'
          : 'Choose this variant and hide the other from context';
      }
    }
    if (prevDecided !== decided) {
      syncPairLayoutAfterModeChange(pairEl);
    }
  }

  function chooseDualVariant(msgId) {
    const chat = Z.db?.getActiveChat?.();
    const msgs = Z.db?.getActiveMessages?.() || [];
    if (!chat || !msgId) return false;
    const m = msgs.find((x) => x && x.id === msgId);
    if (!m || !m.abGroupId) return false;
    const sib = msgs.find((x) => x && x.abGroupId === m.abGroupId && x.id !== m.id);
    if (!sib || m.isStreaming || sib.isStreaming) return false;
    m.hidden = false;
    sib.hidden = true;
    let pairEl = null;
    const pairs = Z.uiRefs?.chatCol?.querySelectorAll?.('.zs-turn-pair') || [];
    for (let i = 0; i < pairs.length; i++) {
      if (pairs[i]?.dataset?.abGroup === m.abGroupId) { pairEl = pairs[i]; break; }
    }
    const wasExpanded = Boolean(pairEl?.classList?.contains('is-ab-expanded'));
    if (pairEl) pairEl.classList.remove('is-ab-expanded');
    Z.db.markChatDirty(chat.id);
    Z.turns?.syncTurnContextStates?.();
    if (pairEl && (wasExpanded || !pairEl.classList.contains('is-decided'))) {
      pairEl.classList.remove('is-undecided');
      pairEl.classList.add('is-decided');
      pairEl.dataset.zsDecided = '1';
      syncPairLayoutAfterModeChange(pairEl);
    }
    Z.emit('rpc:status');
    return true;
  }

  function buildPlaceholderTurnPair(mA, mB, exactH = null) {
    const chatId = Z.db?.getActiveChat?.()?.id;
    const cachedH = exactH || Z.perf?.getMeasuredTurnHeight?.(chatId, mA.id) || 0;
    const undecided = !mA.hidden && !mB.hidden;
    const decided = isPairDecided(mA, mB);
    let styleAttr;
    if (cachedH > 0) {
      styleAttr = `height:${cachedH}px; min-height:${cachedH}px; overflow:hidden;`;
    } else {
      const est = Z.turns?.estimateTurnHeightForPlaceholder || (() => 76);
      const estH = decided
        ? est(mA.hidden ? mB : mA, 110)
        : Math.max(est(mA, 58), est(mB, 58));
      styleAttr = `min-height:${estH}px;`;
    }
    const makePhCol = (m, label) => h('div', {
      className: `zs-turn role-${m.role} is-placeholder${m.hidden ? ' is-hidden-ctx' : ''}`,
      'data-msg-id': m.id,
    },
      h('div', { className: 'zs-author-row' },
        h('span', { className: `zs-ab-pill${label === 'B' ? ' is-b' : ''}`, textContent: label }),
        h('span', { className: 'zs-author-name', textContent: 'Model' }),
        h('span', { className: 'zs-turn-time', textContent: `${(m.text || '').length.toLocaleString('en-US')} ch` })
      )
    );
    return h('div', {
      className: `zs-turn-pair is-placeholder${undecided ? ' is-undecided' : ''}${decided ? ' is-decided' : ''}`,
      'data-ab-group': mA.abGroupId || '',
      'data-msg-id': mA.id,
      'data-pair-b-id': mB.id,
      'data-zs-decided': decided ? '1' : '0',
      'data-zs-placeholder': '1',
      style: styleAttr,
    }, makePhCol(mA, mA.abSide || 'A'), makePhCol(mB, mB.abSide || 'B'));
  }

  function buildTurnPair(mA, mB, idxA, chat, messages) {
    const idxB = (idxA + 1 < messages.length && messages[idxA + 1] === mB) ? idxA + 1 : messages.indexOf(mB);
    const cardA = Z.turns.buildTurnCard(mA, idxA, chat, messages);
    const cardB = Z.turns.buildTurnCard(mB, idxB, chat, messages);
    const undecided = !mA.hidden && !mB.hidden;
    const decided = isPairDecided(mA, mB);
    return h('div', {
      className: `zs-turn-pair${undecided ? ' is-undecided' : ''}${decided ? ' is-decided' : ''}`,
      'data-ab-group': mA.abGroupId || '',
      'data-msg-id': mA.id,
      'data-pair-b-id': mB.id,
      'data-zs-decided': decided ? '1' : '0',
    }, cardA, cardB);
  }

  function appendTurnPair(mA, mB) {
    const chat = Z.db?.getActiveChat?.();
    const msgs = Z.db?.getActiveMessages?.() || [];
    const chatCol = Z.uiRefs?.chatCol;
    if (!chat || !chatCol || !mA || !mB) return null;
    const empty = chatCol.querySelector('.zs-empty-state');
    if (empty) empty.remove();
    const idxA = msgs.indexOf(mA);
    const pairNode = buildTurnPair(mA, mB, idxA >= 0 ? idxA : Math.max(0, msgs.length - 2), chat, msgs);
    chatCol.appendChild(pairNode);
    const sc = Z.uiRefs?.scroller;
    if (sc) sc.scrollTop = sc.scrollHeight;
    Z.perf?.scheduleSyncWindows?.();
    Z.minimap?.scheduleUpdate?.();
    Z.turns?.schedulePinnedSubheads?.();
    Z.tokens?.scheduleVisualSync?.();
    return pairNode;
  }

  function notifyUndecidedDualPair(grpId) {
    const sc = Z.uiRefs?.scroller;
    const col = Z.uiRefs?.chatCol;
    if (!sc || !col || !grpId) return false;
    let pairEl = col.querySelector(`.zs-turn-pair[data-ab-group="${grpId}"]`);
    if (pairEl) {
      sc.scrollTop = Math.max(0, pairEl.offsetTop - 22);
      Z.perf?.syncBidirectionalTurnWindow?.();
      pairEl = col.querySelector(`.zs-turn-pair[data-ab-group="${grpId}"]`) || pairEl;
      if (pairEl.dataset?.zsPlaceholder === '1' && Z.turns?.hydrateTurnEl) {
        pairEl = Z.turns.hydrateTurnEl(pairEl) || pairEl;
      }
      sc.scrollTop = Math.max(0, pairEl.offsetTop - 22);
      Z.perf?.syncBidirectionalTurnWindow?.();
      Z.minimap?.updateLayout?.(false);
      Z.turns?.syncPinnedSubheads?.();
      Z.ui?.syncJumpBottomBtn?.();
      pairEl.classList.remove('is-nav-highlight');
      void pairEl.offsetWidth;
      pairEl.classList.add('is-nav-highlight');
      setTimeout(() => pairEl.classList?.remove('is-nav-highlight'), 1350);
    }
    Z.io?.showToast?.('Choose variant A or B before sending the next message');
    return Boolean(pairEl);
  }

  async function runDualGeneration(sliceEndIdx = null, opts = null) {
    if (!Z.rpc?.runGenerationCore) return null;
    return Z.rpc.runGenerationCore({
      sliceEndIdx,
      dual: true,
      allowWhenUndecided: Boolean(opts?.allowWhenUndecided),
      createTargets: ({ makeFreshModelMsg, messages, chat, sliceEndIdx: sIdx, targetChatId }) => {
        const abGroupId = uid('ab');
        const mA = makeFreshModelMsg({ abGroupId, abSide: 'A', isDualGen: true });
        const mB = makeFreshModelMsg({ abGroupId, abSide: 'B', isDualGen: true });
        const subJobs = [
          { stream: null, modelMsg: mA, sideLabel: 'A', cancelled: false, incomingImgPromises: [], hadErr: false, done: false },
          { stream: null, modelMsg: mB, sideLabel: 'B', cancelled: false, incomingImgPromises: [], hadErr: false, done: false },
        ];
        if (sIdx !== null) {
          messages.splice(sIdx + 1, 0, mA, mB);
          chat.updatedAt = Date.now();
          chat.messageCount = messages.length;
          Z.db.markChatDirty(targetChatId);
          if (Z.db.store.prefs.activeChatId === targetChatId) Z.emit('chat:render');
        } else {
          messages.push(mA, mB);
          chat.updatedAt = Date.now();
          chat.messageCount = messages.length;
          Z.db.markChatDirty(targetChatId);
          if (Z.uiRefs?.chatCol?.querySelector('.zs-turn, .zs-turn-pair') && Z.db.store.prefs.activeChatId === targetChatId) {
            appendTurnPair(mA, mB);
          } else if (Z.db.store.prefs.activeChatId === targetChatId) {
            Z.emit('chat:render');
          }
        }
        return { subJobs, isMulti: true };
      },
    });
  }

  function rerunDualTurn(idx) {
    const chat = Z.db?.getActiveChat?.();
    const messages = Z.db?.getActiveMessages?.() || [];
    const m = messages[idx];
    if (!m || !chat || Z.rpc?.isChatGenerating?.(chat.id)) return;
    if (m.role === 'model') {
      const span = findPairSpanAt(messages, idx);
      if (span.start <= 0) return;
      if (Z.rpc?.validateSliceForGeneration) {
        const check = Z.rpc.validateSliceForGeneration(messages.slice(0, span.start), { isComposerSubmit: false, checkLastNonHidden: true });
        if (!check.ok) { Z.io?.showToast?.(check.toast); return; }
      }
      messages.splice(span.start, span.count);
      Z.db.markChatDirty(chat.id);
      runDualGeneration(span.start - 1, { allowWhenUndecided: true });
    } else {
      if (Z.rpc?.validateSliceForGeneration) {
        const check = Z.rpc.validateSliceForGeneration(messages.slice(0, idx + 1), { isComposerSubmit: false, checkLastNonHidden: true });
        if (!check.ok) { Z.io?.showToast?.(check.toast); return; }
      }
      if (idx + 1 < messages.length && messages[idx + 1].role === 'model') {
        const span = findPairSpanAt(messages, idx + 1);
        messages.splice(idx + 1, span.count);
        Z.db.markChatDirty(chat.id);
      }
      runDualGeneration(idx, { allowWhenUndecided: true });
    }
  }

  async function requestRerunDualTurn(idx, messages) {
    const activeChat = Z.db?.getActiveChat?.();
    if (Z.rpc?.isChatGenerating?.(activeChat?.id)) return;
    const m = messages[idx];
    const span = m?.abGroupId ? findPairSpanAt(messages, idx) : { start: idx, count: 1 };
    const checkIdx = (m?.role !== 'user') ? (span.start + span.count - 1) : idx;
    if (m?.role !== 'user' && Z.turns?.isAboveLastModel?.(messages, checkIdx)) {
      const ok = await Z.confirm({
        title: 'Regenerate dual A|B?',
        message: 'This model response is above the last model turn. Regenerate both A and B variants?',
        confirmLabel: 'Regenerate A|B',
        danger: true,
      });
      if (!ok) return;
    }
    rerunDualTurn(idx);
  }

  const adapter = {
    groupMessages(messages) {
      const out = [];
      for (let i = 0; i < messages.length; i++) {
        const m = messages[i];
        if (!m) continue;
        const next = (i + 1 < messages.length) ? messages[i + 1] : null;
        if (m.abGroupId && next && next.abGroupId === m.abGroupId) {
          out.push({ type: 'pair', mA: m, mB: next, idxA: i });
          i++;
        } else {
          out.push({ type: 'single', m, idx: i });
        }
      }
      return out;
    },
    buildPair: buildTurnPair,
    buildPlaceholderPair: buildPlaceholderTurnPair,
    hydratePair(el, idx, chat, msgs) {
      const pairBId = el.dataset?.pairBId;
      if (!pairBId) return null;
      const mB = msgs.find((x) => x && x.id === pairBId);
      if (!mB) return null;
      const freshPair = buildTurnPair(msgs[idx], mB, idx, chat, msgs);
      el.replaceWith(freshPair);
      Z.ui?.reapplyActiveFindOnNode?.(freshPair);
      return freshPair;
    },
    decorateCard(card, { msg: m, idx, messages, authorRow, roleNameEl }) {
      if (!m?.abGroupId || !authorRow) return;
      const abPartner = findPairPartnerInMessages(m, idx, messages);
      const isAbWinner = Boolean(abPartner && !m.hidden && abPartner.hidden);
      card.classList.toggle('is-ab-winner', isAbWinner);
      card.dataset.roleSwapLocked = '1';
      if (roleNameEl) roleNameEl.title = 'Dual comparison variant';
      const abPillEl = h('span', { className: `zs-ab-pill${m.abSide === 'B' ? ' is-b' : ''}`, textContent: m.abSide || 'A' });
      authorRow.insertBefore(abPillEl, authorRow.firstChild || null);
      if (abPartner) {
        const cmpBtnEl = h('button', {
          type: 'button',
          className: 'zs-ab-compare-btn',
          'aria-expanded': 'false',
          title: 'Show or hide the other A|B variant side-by-side',
          textContent: 'Compare A|B',
          onClick: (e) => {
            e.stopPropagation();
            toggleDualPairCompare(card.closest?.('.zs-turn-pair'));
          },
        });
        authorRow.appendChild(cmpBtnEl);
        const abPickBtnEl = h('button', {
          type: 'button',
          className: 'zs-ab-pick-btn' + (isAbWinner ? ' is-chosen' : ''),
          disabled: Boolean(m.isStreaming || abPartner.isStreaming),
          title: isAbWinner
            ? 'Selected variant (included in model context)'
            : 'Choose this variant and hide the other from context',
          textContent: isAbWinner ? 'Chosen \u2713' : 'Choose',
          onClick: () => chooseDualVariant(m.id),
        });
        authorRow.appendChild(abPickBtnEl);
      }
    },
    syncGenerating(chatCol, streamingSet, isGenerating) {
      for (const el of chatCol.querySelectorAll('.zs-turn[data-msg-id]')) {
        el.querySelectorAll('.zs-act-btn[data-act="rerunAb"]').forEach((b) => {
          b.disabled = isGenerating;
        });
      }
      for (const pairEl of chatCol.querySelectorAll('.zs-turn-pair[data-msg-id]')) {
        const idA = pairEl.dataset.msgId || '';
        const idB = pairEl.dataset.pairBId || '';
        const pairStreaming = streamingSet.has(idA) || streamingSet.has(idB);
        pairEl.querySelectorAll('.zs-ab-pick-btn').forEach((b) => {
          b.disabled = pairStreaming;
        });
      }
    },
    syncPairWrapper: syncPairWrapperState,
    onDeleteTurn(m, _card, chat, messages, pairHost) {
      const oldGrp = m.abGroupId || '';
      const liveIdx = messages.indexOf(m);
      if (liveIdx >= 0) messages.splice(liveIdx, 1);
      const sib = oldGrp ? messages.find((x) => x && x.abGroupId === oldGrp) : null;
      if (sib) {
        delete sib.abGroupId;
        delete sib.abSide;
        delete sib.isDualGen;
      }
      chat.messageCount = messages.length;
      Z.db.markChatDirty(chat.id);
      if (pairHost && sib) {
        Z.perf?.invalidateTurnHeight?.(chat.id, pairHost.dataset?.msgId || m.id);
        const sibIdx = messages.indexOf(sib);
        const singleCard = Z.turns.buildTurnCard(sib, sibIdx >= 0 ? sibIdx : 0, chat, messages);
        pairHost.replaceWith(singleCard);
      } else if (pairHost) {
        pairHost.remove();
      }
      return true;
    },
    findUndecidedGroup: findFirstUndecidedAbGroup,
    notifyUndecided: notifyUndecidedDualPair,
    getSkipIdsForReplace(messages, repMsg) {
      if (!repMsg?.abGroupId) return null;
      const set = new Set();
      for (const x of messages) {
        if (x && x.abGroupId === repMsg.abGroupId) set.add(x.id);
      }
      return set;
    },
    findSpanAt: findPairSpanAt,
    isSameGroup(a, b) {
      return Boolean(a?.abGroupId && b?.abGroupId === a.abGroupId);
    },
    collectMinimapPair(m, next, el, items) {
      if (!m?.abGroupId || !next || next.abGroupId !== m.abGroupId) return false;
      const mA = m;
      const mB = next;
      const lenA = (mA.text || '').length;
      const lenB = (mB.text || '').length;
      const primary = (mA.hidden && !mB.hidden) ? mB : ((mB.hidden && !mA.hidden) ? mA : (lenB > lenA ? mB : mA));
      const maxEst = Math.max(40, Math.max(lenA, lenB) * 0.6);
      const rStart = el ? el.offsetTop : (items.length ? items[items.length - 1].rEnd + 6 : 0);
      const rSpan = el ? Math.max(40, el.offsetHeight) : maxEst;
      const attsA = Array.isArray(mA.attachments) ? mA.attachments.filter(Boolean) : [];
      const attsB = Array.isArray(mB.attachments) ? mB.attachments.filter(Boolean) : [];
      const atts = (attsA.length || attsB.length) ? [...attsA, ...attsB] : [];
      items.push({
        id: mA.id,
        role: 'model',
        text: primary.text || '',
        hidden: Boolean(mA.hidden && mB.hidden),
        shielded: Boolean((mA.shielded && !mA.hidden) || (mB.shielded && !mB.hidden)),
        hasFiles: atts.length > 0,
        atts,
        isDual: true,
        undecided: Boolean(!mA.hidden && !mB.hidden),
        winnerSide: (mB.hidden && !mA.hidden) ? 'A' : ((mA.hidden && !mB.hidden) ? 'B' : ''),
        rStart,
        rEnd: rStart + rSpan,
        span: rSpan,
      });
      return true;
    },
    formatMinimapRole(s) {
      if (!s?.isDual) return null;
      return s.winnerSide ? `Model A|B (${s.winnerSide}\u2713)` : 'Model A|B (Pick)';
    },
  };

  let dualSendBtn = null;
  let compCtx = null;

  function syncDualButtons(generating = false, msgs = null) {
    const activeMsgs = Array.isArray(msgs) ? msgs : (Z.db?.getActiveMessages?.() || []);
    const undecidedGrp = !generating ? findFirstUndecidedAbGroup(activeMsgs) : null;
    const lockedAb = Boolean(undecidedGrp);

    const sendBtn = compCtx?.sendBtn || Z.uiRefs?.sendBtn;
    if (sendBtn && !generating) {
      sendBtn.classList.toggle('is-ab-locked', lockedAb);
      sendBtn.dataset.abLocked = lockedAb ? '1' : '0';
      sendBtn.setAttribute('aria-disabled', lockedAb ? 'true' : 'false');
      sendBtn.title = lockedAb
        ? 'Choose variant A or B first (click to scroll to undecided pair)'
        : 'Run single response (Enter)';
    }

    if (!dualSendBtn || !compCtx?.composerBarEl) return;
    if (isEnabled()) {
      if (!dualSendBtn.isConnected && sendBtn) {
        compCtx.composerBarEl.insertBefore(dualSendBtn, sendBtn);
      }
      dualSendBtn.style.display = generating ? 'none' : '';
      dualSendBtn.classList.toggle('is-ab-locked', lockedAb);
      dualSendBtn.dataset.abLocked = lockedAb ? '1' : '0';
      dualSendBtn.setAttribute('aria-disabled', lockedAb ? 'true' : 'false');
      dualSendBtn.title = lockedAb
        ? 'Choose variant A or B first (click to scroll to undecided pair)'
        : 'Generate 2 parallel responses side-by-side (A | B)';
    } else if (dualSendBtn.isConnected) {
      dualSendBtn.remove();
    }
  }

  Z.registerTurnPairAdapter?.(adapter);

  Z.registerSettingsExtension?.({
    key: EXT_KEY,
    label: 'A|B Dual Generation',
    desc: 'Side-by-side parallel response comparison (A|B button)',
    defaultVal: false,
    onChange: () => {
      syncDualButtons();
      Z.ui?.renderChatMessages?.();
    },
  });

  Z.registerComposerAction?.((ctx) => {
    compCtx = ctx;
    if (!dualSendBtn) {
      dualSendBtn = h('button', {
        type: 'button',
        className: 'zs-pill-btn zs-dual-run-btn',
        title: 'Generate 2 parallel responses side-by-side (A | B)',
        onClick: () => runDualGeneration(null),
      }, 'A|B');
    }
    if (Z.uiRefs) Z.uiRefs.dualSendBtn = dualSendBtn;
    return isEnabled() ? dualSendBtn : null;
  }, { slot: 'beforeSend' });

  Z.registerTurnAction?.(({ msg, chat, messages }) => {
    if (!isEnabled()) return null;
    const isGenerating = Boolean(Z.rpc?.isChatGenerating?.(chat?.id));
    const menuLabel = msg?.abGroupId ? 'Regenerate both A|B variants' : 'Regenerate dual A|B split';
    return h('button', {
      type: 'button',
      'data-act': 'rerunAb',
      'data-menu-label': menuLabel,
      className: 'zs-act-btn',
      title: menuLabel,
      disabled: isGenerating,
      onClick: () => {
        const liveMsgs = Z.db?.getActiveMessages?.() || messages;
        const liveIdx = Array.isArray(liveMsgs) ? liveMsgs.indexOf(msg) : -1;
        if (liveIdx >= 0) requestRerunDualTurn(liveIdx, liveMsgs);
      },
    }, 'A|B');
  });

  Z.on('composer:buttonsUpdated', ({ generating, msgs } = {}) => {
    syncDualButtons(Boolean(generating), msgs);
  });
  Z.on('features:changed', ({ key } = {}) => {
    if (!key || key === EXT_KEY) {
      syncDualButtons();
      if (key === EXT_KEY) Z.ui?.renderChatMessages?.();
    }
  });
  Z.on('db:ready', () => syncDualButtons());

  if (Z.uiRefs?.composerBarEl && Z.uiRefs?.sendBtn) {
    compCtx = { composerBarEl: Z.uiRefs.composerBarEl, sendBtn: Z.uiRefs.sendBtn };
    if (!dualSendBtn) {
      dualSendBtn = h('button', {
        type: 'button',
        className: 'zs-pill-btn zs-dual-run-btn',
        title: 'Generate 2 parallel responses side-by-side (A | B)',
        onClick: () => runDualGeneration(null),
      }, 'A|B');
    }
    Z.uiRefs.dualSendBtn = dualSendBtn;
    syncDualButtons();
  }

  if (Z.rpc) {
    Z.rpc.runDualGeneration = runDualGeneration;
    Z.rpc.rerunDualTurn = rerunDualTurn;
    Z.rpc.findFirstUndecidedAbGroup = findFirstUndecidedAbGroup;
  }

  Z.extDualGen = {
    findFirstUndecidedAbGroup,
    chooseDualVariant,
    toggleDualPairCompare,
    runDualGeneration,
    rerunDualTurn,
    buildTurnPair,
    buildPlaceholderTurnPair,
    appendTurnPair,
    notifyUndecidedDualPair,
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 13_ext_dual_gen.js <<<<<<<<<<<<<<<<<<<<
