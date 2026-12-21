// >>>>>>>>>>>>>>>>>>>> MODULE: 07_workspace_ui.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07: WORKSPACE UI, SETTINGS MODAL & PROMPT LIBRARY === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('07_workspace_ui', { name: 'Workspace UI & Settings' })) return;

  const { h, makeSvg, ICONS, autoResize, uid, fmtTime } = Z.dom;
  let uiRefs = null;
  let previewHideTimer = null;
  let hoveredChatId = null;
  let renamingChatId = null;
  let renamingFolderKey = null;
  let confirmingDeleteChatId = null;
  let confirmingDeletePromptId = null;
  let confirmingDeleteSnippetId = null;
  let confirmingDeleteFolderKey = null;
  let draggingTreeItem = null;
  let activeMoveMenuEl = null;
  let moveMenuTriggerEl = null;
  let loadedDraftChatId = null;
  let navKeyBound = false;
  let navHighlightTimer = 0;
  const PLAYGROUND_ROUTE_RE = /^(\/u\/\d+)?(\/app)?\/prompts\/new_chat\/?$/;
  let uiBuilt = false;
  let uiMountedEmitted = false;
  let cachedRootEl = null;
  let cachedPortalEl = null;
  let cachedLauncherEl = null;
  let launcherSyncScheduled = false;
  let userToggledWorkspace = false;
  let launcherObserverInstalled = false;

  function isPlaygroundRoute(pathname) {
    const raw = typeof pathname === 'string'
      ? pathname
      : (typeof location !== 'undefined' && typeof location.pathname === 'string' ? location.pathname : '');
    return PLAYGROUND_ROUTE_RE.test(raw);
  }

  function hasNativeShellContainer() {
    return Boolean(document.querySelector('app-root, ms-app, ms-chunk-editor'));
  }

  function appendMarkedSnippet(container, fullText, start, len, radius = 90) {
    const raw = String(fullText || '');
    if (!raw) return;
    if (start < 0 || len <= 0) {
      const compact = raw.replace(/\s+/g, ' ').trim();
      container.textContent = compact.slice(0, 220) + (compact.length > 220 ? '...' : '');
      return;
    }
    const leftEdge = Math.max(0, start - radius);
    const rightEdge = Math.min(raw.length, start + len + radius * 2);
    const slice = raw.slice(leftEdge, rightEdge);
    const relStart = start - leftEdge;
    const prefix = leftEdge > 0 ? '...' : '';
    const suffix = rightEdge < raw.length ? '...' : '';
    const before = (prefix + slice.slice(0, relStart)).replace(/\s+/g, ' ');
    const hit = slice.slice(relStart, relStart + len);
    const after = (slice.slice(relStart + len) + suffix).replace(/\s+/g, ' ');
    container.replaceChildren(
      document.createTextNode(before),
      h('mark', { textContent: hit }),
      document.createTextNode(after)
    );
  }

  function appendMarkedRegex(container, fullText, query, exact = false, caseSensitive = false) {
    const raw = String(fullText || '');
    const rx = Z.db?.buildSearchRegex?.(query, exact, caseSensitive) || null;
    if (!raw || !rx) {
      container.textContent = raw;
      return;
    }
    const occs = Z.db?.collectRegexHitsInText?.(raw, rx) || [];
    if (!occs.length) {
      container.textContent = raw;
      return;
    }
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (let i = 0; i < occs.length; i++) {
      const { start, len } = occs[i];
      if (start < pos) continue;
      if (start > pos) frag.appendChild(document.createTextNode(raw.slice(pos, start)));
      frag.appendChild(h('mark', { textContent: raw.slice(start, start + len) }));
      pos = start + len;
    }
    if (pos < raw.length) frag.appendChild(document.createTextNode(raw.slice(pos)));
    container.replaceChildren(frag);
  }

  function appendMarkedMultiline(container, fullText, query) {
    const raw = String(fullText || '').replace(/\r\n/g, '\n').trim();
    const q = String(query || '').trim();
    if (!raw) {
      container.textContent = '(empty)';
      return;
    }
    if (!q) {
      container.textContent = raw.length > 2800 ? raw.slice(0, 2800) + '...' : raw;
      return;
    }
    const exact = Z.db?.store?.prefs?.chatSearchExact !== false;
    const caseSensitive = Boolean(Z.db?.store?.prefs?.chatSearchCase);
    const rx = Z.db?.buildSearchRegex?.(q, exact, caseSensitive) || null;
    const allOccs = rx ? (Z.db?.collectRegexHitsInText?.(raw, rx) || []) : [];
    const first = allOccs.length ? allOccs[0].start : -1;
    if (first === -1) {
      container.textContent = raw.length > 2800 ? raw.slice(0, 2800) + '...' : raw;
      return;
    }
    // If match sits deep inside the text (> 220 chars), shift start so the hit line fits in 3 visible lines
    let startOffset = 0;
    if (first > 180) {
      const prevNl = raw.lastIndexOf('\n', first - 1);
      startOffset = prevNl >= 0 && first - prevNl < 140 ? prevNl + 1 : Math.max(0, first - 60);
    }
    const endOffset = Math.min(raw.length, startOffset + 2400);
    const windowStr = raw.slice(startOffset, endOffset);
    const winOccs = rx ? (Z.db?.collectRegexHitsInText?.(windowStr, rx) || []) : [];
    const frag = document.createDocumentFragment();
    if (startOffset > 0) frag.appendChild(document.createTextNode('...'));
    let pos = 0;
    for (let i = 0; i < winOccs.length; i++) {
      const { start, len } = winOccs[i];
      if (start < pos) continue;
      if (start > pos) frag.appendChild(document.createTextNode(windowStr.slice(pos, start)));
      frag.appendChild(h('mark', { textContent: windowStr.slice(start, start + len) }));
      pos = start + len;
    }
    if (pos < windowStr.length) frag.appendChild(document.createTextNode(windowStr.slice(pos)));
    container.replaceChildren(frag);
  }

  function unwrapMarksByClass(root, cls) {
    if (!root) return;
    const marks = root.querySelectorAll(`mark.${cls}`);
    if (!marks.length) return;
    const touchedParents = new Set();
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      const p = m.parentNode;
      if (!p) continue;
      touchedParents.add(p);
      p.replaceChild(document.createTextNode(m.textContent || ''), m);
    }
    for (const p of touchedParents) {
      try { p.normalize(); } catch (_) {}
    }
  }

  function collectBodyTextMap(bodyEl) {
    if (!bodyEl) return { text: '', segs: [] };
    const walker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('math, .zs-win-spacer, button, script, style, .zs-code-head, .zs-code-actions, .zs-cb-tok-badge, .zs-block-notice-close, .zs-gnd-wrap')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const parts = [];
    const segs = [];
    let offset = 0;
    let cur;
    while ((cur = walker.nextNode())) {
      const s = cur.nodeValue;
      const len = s.length;
      if (!len) continue;
      parts.push(s);
      segs.push({ node: cur, start: offset, end: offset + len });
      offset += len;
    }
    return { text: parts.join(''), segs };
  }

  function highlightRangesInBody(bodyEl, ranges, markCls, activeRangeIdx = -1) {
    if (!bodyEl || !Array.isArray(ranges) || !ranges.length) return [];
    const { segs } = collectBodyTextMap(bodyEl);
    if (!segs.length) return [];
    const createdByRange = new Array(ranges.length);

    // Split text nodes strictly from back to front so right-hand splitText never shifts left offsets
    for (let r = ranges.length - 1; r >= 0; r--) {
      const rg = ranges[r];
      if (!rg || rg.len <= 0) continue;
      const rStart = rg.start;
      const rEnd = rg.start + rg.len;
      const marksForRange = [];

      // Binary search for the last segment with seg.start < rEnd
      let lo = 0, hi = segs.length - 1, si = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (segs[mid].start < rEnd) { si = mid; lo = mid + 1; }
        else hi = mid - 1;
      }
      for (; si >= 0 && segs[si].end > rStart; si--) {
        const seg = segs[si];
        const tNode = seg.node;
        if (!tNode || !tNode.parentNode) continue;
        const localStart = Math.max(0, rStart - seg.start);
        const localEnd = Math.min(tNode.nodeValue.length, rEnd - seg.start);
        if (localEnd <= localStart) continue;
        if (localEnd < tNode.nodeValue.length) tNode.splitText(localEnd);
        const midNode = localStart > 0 ? tNode.splitText(localStart) : tNode;
        const mark = document.createElement('mark');
        mark.className = markCls + (r === activeRangeIdx ? ' is-current' : '');
        midNode.parentNode.replaceChild(mark, midNode);
        mark.appendChild(midNode);
        marksForRange.push(mark);
      }
      if (marksForRange.length) {
        marksForRange.reverse();
        createdByRange[r] = marksForRange;
      }
    }
    return createdByRange;
  }

  let bmClearTimer = 0;
  function clearBookmarkMarks() {
    if (bmClearTimer) {
      clearTimeout(bmClearTimer);
      bmClearTimer = 0;
    }
    if (uiRefs?.chatCol) unwrapMarksByClass(uiRefs.chatCol, 'zs-bm-mark');
  }

  function captureSelectionBookmarkMeta() {
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const rawQuote = String(sel.toString() || '').trim();
    if (!rawQuote) return null;
    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const el = common?.nodeType === 1 ? common : common?.parentElement;
    const bodyEl = el?.closest?.('.zs-turn-body, .zs-thought-body');
    const chatCol = uiRefs?.chatCol;
    if (!bodyEl || (chatCol && !chatCol.contains(bodyEl))) return null;
    const turnEl = bodyEl.closest('.zs-turn[data-msg-id]');
    const msgId = turnEl?.dataset?.msgId || null;
    if (!msgId) return null;
    const inThought = bodyEl.classList.contains('zs-thought-body');

    let occurrenceIdx = 0;
    try {
      const preRange = range.cloneRange();
      preRange.selectNodeContents(bodyEl);
      preRange.setEnd(range.startContainer, range.startOffset);
      const beforeTxt = preRange.toString();
      const shortNeedle = rawQuote.slice(0, 120);
      if (shortNeedle) {
        let p = beforeTxt.indexOf(shortNeedle);
        while (p !== -1) {
          occurrenceIdx++;
          p = beforeTxt.indexOf(shortNeedle, p + Math.max(1, shortNeedle.length));
        }
      }
    } catch (_) {}

    const chat = Z.db?.getActiveChat?.();
    const msgs = Z.db?.getActiveMessages?.() || [];
    const m = msgs.find(x => x && x.id === msgId) || null;
    return {
      chatId: chat?.id || null,
      chatTitle: chat?.title || 'Untitled',
      msgId,
      turnRole: m?.role || (turnEl.classList.contains('role-user') ? 'user' : 'model'),
      abSide: m?.abSide || '',
      inThought,
      quote: rawQuote,
      occurrenceIdx,
    };
  }

  function findQuoteRangeInText(fullText, quote, occurrenceIdx = 0) {
    if (!fullText || !quote) return null;
    let found = -1;
    let pos = -1;
    let seen = 0;
    while ((pos = fullText.indexOf(quote, pos + 1)) !== -1) {
      if (seen === occurrenceIdx) { found = pos; break; }
      if (found === -1) found = pos;
      seen++;
    }
    if (found >= 0) return { start: found, len: quote.length };

    // Fallback if selection crossed line breaks or extra whitespace
    const trimmedShort = quote.slice(0, Math.min(80, quote.length)).trim();
    if (trimmedShort.length >= 4) {
      const p2 = fullText.indexOf(trimmedShort);
      if (p2 >= 0) return { start: p2, len: trimmedShort.length };
      const wsEsc = trimmedShort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      try {
        const m = new RegExp(wsEsc, 'u').exec(fullText);
        if (m) return { start: m.index, len: m[0].length };
      } catch (_) {}
    }
    return null;
  }

  function ensureCodeCardExpanded(codeCard, msgId = null) {
    if (!codeCard || !codeCard.classList?.contains('collapsed')) return false;
    codeCard.classList.remove('collapsed');
    const stateKey = codeCard.dataset?.stateKey;
    if (stateKey) {
      Z.uiState?.collapsedCodeBlocks?.delete?.(stateKey);
      Z.uiState?.expandedCodeBlocks?.add?.(stateKey);
    }
    const wasPendingHl = Boolean(codeCard._zsPendingHl);
    Z.perf?.unobserveCodeCard?.(codeCard);
    if (wasPendingHl && codeCard._zsCodeEl) {
      const raw = codeCard._zsRawCode || '';
      const isComp = Boolean(codeCard._zsIsCompressed);
      if (Z.md?.renderCodeCardBody) {
        Z.md.renderCodeCardBody(codeCard, raw, isComp);
      } else {
        codeCard._zsCodeEl.textContent = raw;
      }
    }
    if (codeCard._zsCodeCtrl) {
      codeCard._zsCodeCtrl.syncWidth?.(false);
    }
    const mdBody = codeCard.closest?.('.zs-turn-body');
    mdBody?._zsMdCtrl?.syncWidth?.(true);
    const chatId = Z.db?.getActiveChat?.()?.id;
    const tid = msgId || codeCard.closest?.('.zs-turn[data-msg-id]')?.dataset?.msgId;
    if (chatId && tid) Z.perf?.invalidateTurnHeight?.(chatId, tid);
    Z.perf?.syncBidirectionalTurnWindow?.();
    Z.minimap?.scheduleUpdate?.();
    Z.turns?.syncPinnedSubheads?.();
    return true;
  }

  function revealTargetMarksInCard(cardEl, markSelector, rxOrQuote, occurrenceIdx = 0) {
    if (!cardEl) return null;
    let marks = Array.from(cardEl.querySelectorAll(markSelector));
    let target = marks[0] || null;
    if (target) {
      const colCode = target.closest('.zs-code-card.collapsed');
      if (colCode) {
        ensureCodeCardExpanded(colCode, cardEl.dataset?.msgId);
        // Refresh slice/marks if block was lazily highlighted or windowed
        reapplyActiveFindOnNode(cardEl);
        marks = Array.from(cardEl.querySelectorAll(markSelector));
        target = marks[0] || target;
      }
      return target;
    }

    // Check collapsed code blocks by raw code if large (_zsPendingHl) or windowed
    const collapsedCards = Array.from(cardEl.querySelectorAll('.zs-code-card.collapsed'));
    let expandedAny = false;
    for (const cc of collapsedCards) {
      const raw = cc._zsRawCode || cc.querySelector('.zs-code-pre')?.textContent || '';
      if (!raw) continue;
      let hitHere = false;
      if (rxOrQuote instanceof RegExp) {
        hitHere = (Z.db?.collectRegexHitsInText?.(raw, rxOrQuote)?.length || 0) > 0;
      } else if (typeof rxOrQuote === 'string' && rxOrQuote) {
        hitHere = Boolean(findQuoteRangeInText(raw, rxOrQuote, 0));
      }
      if (hitHere) {
        ensureCodeCardExpanded(cc, cardEl.dataset?.msgId);
        expandedAny = true;
        if (cc._zsCodeCtrl && uiRefs?.scroller) {
          const sc = uiRefs.scroller;
          let offPos = -1;
          if (rxOrQuote instanceof RegExp) {
            const occs = Z.db?.collectRegexHitsInText?.(raw, rxOrQuote) || [];
            if (occs[occurrenceIdx]) offPos = occs[occurrenceIdx].start;
            else if (occs[0]) offPos = occs[0].start;
          } else if (typeof rxOrQuote === 'string') {
            offPos = raw.indexOf(rxOrQuote.slice(0, 60));
          }
          if (offPos >= 0 && raw.length > 0 && cc.offsetHeight > 0) {
            const frac = offPos / raw.length;
            sc.scrollTop = Math.max(0, cc.offsetTop + Math.round(cc.offsetHeight * frac) - ((sc.clientHeight || 600) * 0.4));
            Z.perf?.syncVisibleMdQuick?.();
          }
        }
      }
    }
    if (expandedAny) {
      reapplyActiveFindOnNode(cardEl);
      target = cardEl.querySelector(markSelector);
    }
    return target;
  }

  async function jumpToBookmark(bm) {
    if (!bm || !bm.chatId || !bm.msgId) return false;
    const chat = Z.db.store.chats.find(c => c.id === bm.chatId);
    if (!chat) {
      Z.io?.showToast?.('Chat for this bookmark was deleted');
      return false;
    }
    clearBookmarkMarks();
    if (Z.db.store.prefs.activeChatId !== bm.chatId) {
      const ok = await Z.db.selectChat(bm.chatId);
      if (!ok) return false;
      await Promise.resolve();
    }
    const jumped = jumpToTurnById(bm.msgId, Boolean(bm.inThought));
    if (!jumped) {
      Z.io?.showToast?.('Bookmarked message not found in chat');
      return false;
    }
    const col = uiRefs?.chatCol;
    const sc = uiRefs?.scroller;
    const card = col?.querySelector(`.zs-turn[data-msg-id="${bm.msgId}"]`);
    if (!card || !bm.quote) return true;

    const getTargetBody = () => card.querySelector(bm.inThought ? '.zs-thought-body' : '.zs-turn-body');
    let bodyEl = getTargetBody();
    if (!bodyEl) return true;

    if (!bm.inThought) {
      for (const cc of Array.from(bodyEl.querySelectorAll('.zs-code-card.collapsed'))) {
        if (!cc._zsPendingHl) continue;
        const raw = cc._zsRawCode || '';
        if (raw && findQuoteRangeInText(raw, bm.quote, 0)) {
          ensureCodeCardExpanded(cc, bm.msgId);
        }
      }
    }

    let { text } = collectBodyTextMap(bodyEl);
    let rg = findQuoteRangeInText(text, bm.quote, bm.occurrenceIdx || 0);
    if (!rg && card._zsMdCtrl && !bm.inThought && sc) {
      const msgs = Z.db.getActiveMessages() || [];
      const rec = msgs.find(x => x && x.id === bm.msgId);
      const fullTxt = String(rec?.text || '');
      const rawIdx = fullTxt.indexOf(bm.quote.slice(0, 60));
      if (rawIdx >= 0 && fullTxt.length > 0) {
        const frac = rawIdx / fullTxt.length;
        sc.scrollTop = Math.max(0, card.offsetTop + Math.round(card.offsetHeight * frac) - (sc.clientHeight * 0.4));
        Z.perf?.syncVisibleMdQuick?.();
        bodyEl = getTargetBody();
        if (bodyEl) {
          text = collectBodyTextMap(bodyEl).text;
          rg = findQuoteRangeInText(text, bm.quote, 0);
        }
      }
    }
    if (rg && bodyEl) {
      const created = highlightRangesInBody(bodyEl, [rg], 'zs-bm-mark', -1);
      const firstMark = created?.[0]?.[0];
      if (firstMark?.isConnected) {
        const colCode = firstMark.closest('.zs-code-card.collapsed');
        if (colCode) ensureCodeCardExpanded(colCode, bm.msgId);
        try { firstMark.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { firstMark.scrollIntoView({ block: 'center' }); }
      }
      bmClearTimer = setTimeout(clearBookmarkMarks, 4500);
    }
    return true;
  }

  function toggleTurnBookmark(m, chat, _idx) {
    if (!m || !chat) return;
    const list = Z.db?.getBookmarks?.() || [];
    const existingWhole = list.find(b => b.chatId === chat.id && b.msgId === m.id && !b.quote);
    if (existingWhole) {
      Z.db.removeBookmark(existingWhole.id);
      Z.io?.showToast?.('Bookmark removed');
      return;
    }
    const raw = String(m.text || m.thought || '').replace(/\s+/g, ' ').trim();
    Z.db.addBookmark({
      chatId: chat.id,
      chatTitle: chat.title || 'Untitled',
      msgId: m.id,
      turnRole: m.role || 'user',
      abSide: m.abSide || '',
      inThought: Boolean(!m.text && m.thought),
      quote: '',
      snippet: raw ? raw.slice(0, 200) : '(empty message)',
      occurrenceIdx: 0,
    });
    Z.io?.showToast?.('Message bookmarked');
  }

  function reapplyActiveFindOnNode(node) {
    const af = Z.uiState?.activeFind;
    const chatId = Z.db?.getActiveChat?.()?.id;
    if (!af?.query || !chatId || af.chatId !== chatId || !node) return;
    const rx = Z.db?.buildSearchRegex?.(af.query, af.exact, af.caseSensitive);
    if (!rx) return;
    const curHit = (af.flatHits && af.flatHits[af.currentIdx]) || null;
    const turns = [];
    if (node.classList?.contains('zs-turn') && node.dataset?.msgId) turns.push(node);
    if (node.querySelectorAll) {
      for (const t of node.querySelectorAll('.zs-turn[data-msg-id]')) turns.push(t);
    }
    for (let i = 0; i < turns.length; i++) {
      const turnEl = turns[i];
      if (turnEl.dataset?.zsPlaceholder === '1') continue;
      const msgId = turnEl.dataset.msgId;
      for (const isTh of [false, true]) {
        const bodyEl = turnEl.querySelector(isTh ? '.zs-thought-body' : '.zs-turn-body');
        if (!bodyEl) continue;
        unwrapMarksByClass(bodyEl, 'zs-find-mark');
        const { text } = collectBodyTextMap(bodyEl);
        if (!text) continue;
        const occs = Z.db.collectRegexHitsInText(text, rx);
        if (!occs.length) continue;
        let activeLocalIdx = -1;
        if (curHit && curHit.msgId === msgId && Boolean(curHit.inThought) === isTh) {
          activeLocalIdx = Math.min(occs.length - 1, Math.max(0, curHit.occIdxInSource || 0));
        }
        highlightRangesInBody(bodyEl, occs, 'zs-find-mark', activeLocalIdx);
      }
    }
  }

  function clearActiveFind(hideBar = true) {
    Z.uiState.activeFind = null;
    if (uiRefs?.chatCol) unwrapMarksByClass(uiRefs.chatCol, 'zs-find-mark');
    if (hideBar && uiRefs?.findBarEl) uiRefs.findBarEl.classList.remove('visible');
  }

  function syncFindBarUi() {
    const bar = uiRefs?.findBarEl;
    if (!bar) return;
    const af = Z.uiState.activeFind;
    const activeId = Z.db?.getActiveChat?.()?.id;
    if (!af?.query || !activeId || af.chatId !== activeId) {
      bar.classList.remove('visible');
      return;
    }
    const total = af.flatHits?.length || 0;
    bar.classList.add('visible');
    if (uiRefs.findBarQueryEl) {
      uiRefs.findBarQueryEl.textContent = `"${af.query}"`;
      uiRefs.findBarQueryEl.title = `${af.query}${af.exact ? ' (exact match)' : ''}`;
    }
    if (uiRefs.findBarCntEl) {
      uiRefs.findBarCntEl.textContent = total > 0 ? `${af.currentIdx + 1} / ${total}` : '0 / 0';
    }
    if (uiRefs.findBarPrevBtn) uiRefs.findBarPrevBtn.disabled = total <= 1;
    if (uiRefs.findBarNextBtn) uiRefs.findBarNextBtn.disabled = total <= 1;
  }

  function buildFlatFindHitsForChat(chat, query, exact, caseSensitive) {
    const match = Z.db?.findChatMatch?.(chat, query, { exact, caseSensitive });
    const flatHits = [];
    if (!match?.hits?.length) return flatHits;
    for (const hItem of match.hits) {
      const occs = Array.isArray(hItem.occPositions) ? hItem.occPositions : [{ start: hItem.matchStart, len: hItem.matchLen }];
      for (let oi = 0; oi < occs.length; oi++) {
        flatHits.push({
          msgIdx: hItem.msgIdx,
          msgId: hItem.msgId,
          role: hItem.role,
          abSide: hItem.abSide || '',
          inThought: Boolean(hItem.inThought),
          occIdxInSource: oi,
          start: occs[oi].start,
          len: occs[oi].len,
          textLen: (hItem.text || '').length,
        });
      }
    }
    return flatHits;
  }

  function stepToActiveFindHit(targetIdx) {
    const af = Z.uiState.activeFind;
    const col = uiRefs?.chatCol;
    const sc = uiRefs?.scroller;
    if (!af?.flatHits?.length || !col || !sc) {
      if (col) unwrapMarksByClass(col, 'zs-find-mark');
      syncFindBarUi();
      return false;
    }
    const n = af.flatHits.length;
    af.currentIdx = ((targetIdx % n) + n) % n;
    const hit = af.flatHits[af.currentIdx];

    jumpToTurnById(hit.msgId, Boolean(hit.inThought));
    const card = col.querySelector(`.zs-turn[data-msg-id="${hit.msgId}"]`);
    const rx = Z.db?.buildSearchRegex?.(af.query, af.exact, af.caseSensitive);
    if (card && !hit.inThought && rx) {
      for (const cc of Array.from(card.querySelectorAll('.zs-code-card.collapsed'))) {
        if (!cc._zsPendingHl) continue;
        const raw = cc._zsRawCode || '';
        if (raw && (Z.db?.collectRegexHitsInText?.(raw, rx)?.length || 0) > 0) {
          ensureCodeCardExpanded(cc, hit.msgId);
        }
      }
    }
    if (card && card._zsMdCtrl && !hit.inThought && hit.textLen > 0) {
      const frac = Math.max(0, Math.min(1, hit.start / hit.textLen));
      if (card.offsetHeight > (sc.clientHeight || 600) * 1.2) {
        sc.scrollTop = Math.max(0, card.offsetTop + Math.round(card.offsetHeight * frac) - (sc.clientHeight * 0.4));
        Z.perf?.syncVisibleMdQuick?.();
      }
    }
    reapplyActiveFindOnNode(col);
    const curMark = card
      ? (revealTargetMarksInCard(card, 'mark.zs-find-mark.is-current', rx || af.query, hit.occIdxInSource || 0) || col.querySelector('mark.zs-find-mark.is-current'))
      : col.querySelector('mark.zs-find-mark.is-current');
    if (curMark?.isConnected) {
      try { curMark.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { curMark.scrollIntoView({ block: 'center' }); }
    }
    syncFindBarUi();
    return true;
  }

  async function openSearchResult(chatId, hitMsgId = null, occIdxInSource = 0, inThought = false) {
    const q = Z.uiState.chatFilter.trim();
    if (!chatId) return false;
    const chat = Z.db.store.chats.find(c => c.id === chatId);
    if (!chat) return false;
    if (Z.db.store.prefs.activeChatId !== chatId) {
      const ok = await Z.db.selectChat(chatId);
      if (!ok) return false;
      await Promise.resolve();
    }
    if (q.length < 2) {
      clearActiveFind(true);
      if (hitMsgId) jumpToTurnById(hitMsgId, inThought);
      return true;
    }
    const exact = Z.db.store.prefs?.chatSearchExact !== false;
    const caseSensitive = Boolean(Z.db.store.prefs?.chatSearchCase);
    const flatHits = buildFlatFindHitsForChat(chat, q, exact, caseSensitive);
    if (!flatHits.length) {
      clearActiveFind(false);
      Z.uiState.activeFind = { query: q, exact, caseSensitive, chatId, flatHits: [], currentIdx: 0 };
      syncFindBarUi();
      return true;
    }
    let startIdx = 0;
    if (hitMsgId) {
      const found = flatHits.findIndex(x =>
        x.msgId === hitMsgId
        && Boolean(x.inThought) === Boolean(inThought)
        && x.occIdxInSource === occIdxInSource
      );
      if (found >= 0) startIdx = found;
      else {
        const byMsg = flatHits.findIndex(x => x.msgId === hitMsgId);
        if (byMsg >= 0) startIdx = byMsg;
      }
    }
    Z.uiState.activeFind = { query: q, exact, caseSensitive, chatId, flatHits, currentIdx: startIdx };
    return stepToActiveFindHit(startIdx);
  }

  function showSidePreview(anchorEl, side, builderFn, opts = {}) {
    if (Z.uiState.settingsOpen) return;
    const box = uiRefs?.sidePreview;
    if (!box || !anchorEl) return;
    if (previewHideTimer) {
      clearTimeout(previewHideTimer);
      previewHideTimer = null;
    }
    const nodes = builderFn();
    if (!nodes || !nodes.length) {
      box.classList.remove('visible');
      return;
    }
    box.classList.toggle('is-chat-full', Boolean(opts.fullHeight));
    box.replaceChildren(...nodes);
    box.classList.add('visible');

    // Clamp dynamically to header height, line-height, and viewport so overflow ends cleanly with "..."
    const singleBody = box.querySelector('.zs-side-preview-body');
    if (singleBody) {
      singleBody.style.webkitLineClamp = 'unset';
      const titleH = box.querySelector('.zs-side-preview-title')?.offsetHeight || 20;
      const labelH = box.querySelector('.zs-side-preview-label')?.offsetHeight || 16;
      const maxBoxH = Math.max(120, window.innerHeight - 68);
      const availBodyH = Math.max(40, maxBoxH - titleH - labelH - 42);
      const cs = getComputedStyle(singleBody);
      const lh = parseFloat(cs.lineHeight) || ((Number(Z.db?.store?.prefs?.previewFontSizePx) || 12) * 1.45);
      let maxLines = Math.max(2, Math.floor(availBodyH / lh));
      singleBody.style.webkitLineClamp = String(maxLines);
      while (box.scrollHeight > box.clientHeight + 1 && maxLines > 2) {
        maxLines--;
        singleBody.style.webkitLineClamp = String(maxLines);
      }
    }

    const rect = anchorEl.getBoundingClientRect();
    const boxW = box.offsetWidth || (opts.fullHeight ? Math.min(440, window.innerWidth * 0.46) : Math.min(380, window.innerWidth * 0.42));
    const boxH = box.offsetHeight || 160;
    const top = opts.fullHeight
      ? 56
      : Math.max(56, Math.min(window.innerHeight - boxH - 12, rect.top));
    box.style.top = `${Math.round(top)}px`;
    if (side === 'right') {
      const sideRect = uiRefs.leftSide.getBoundingClientRect();
      const left = Math.max(12, Math.min(window.innerWidth - boxW - 12, sideRect.right + 10));
      box.style.left = `${Math.round(left)}px`;
      box.style.right = 'auto';
    } else {
      const sideRect = uiRefs.rightSide.getBoundingClientRect();
      const right = Math.max(12, Math.min(window.innerWidth - boxW - 12, window.innerWidth - sideRect.left + 10));
      box.style.right = `${Math.round(right)}px`;
      box.style.left = 'auto';
    }
  }

  function scheduleHidePreview() {
    if (previewHideTimer) clearTimeout(previewHideTimer);
    previewHideTimer = setTimeout(() => {
      hoveredChatId = null;
      uiRefs?.sidePreview?.classList.remove('visible');
    }, 60);
  }

  function hidePreviewNow() {
    if (previewHideTimer) clearTimeout(previewHideTimer);
    previewHideTimer = null;
    hoveredChatId = null;
    uiRefs?.sidePreview?.classList.remove('visible');
  }

  function renderStatus() {
    if (!uiRefs) return;
    const rpc = Z.rpc?.state;
    uiRefs.errLine.textContent = rpc?.errorText ? `Error: ${rpc.errorText}` : '';
    uiRefs?.syncDriveSyncBtn?.();
  }

  function updateComposerButtons() {
    if (!uiRefs) return;
    const activeId = Z.db?.getActiveChat?.()?.id;
    const gen = Boolean(activeId && Z.rpc?.isChatGenerating?.(activeId));
    const msgs = Z.db?.getActiveMessages?.() || [];
    const undecidedGrp = !gen ? (Z.rpc?.findFirstUndecidedAbGroup?.(msgs) || null) : null;
    const lockedAb = Boolean(undecidedGrp);
    uiRefs.sendBtn.style.display = gen ? 'none' : '';
    uiRefs.sendBtn.classList.toggle('is-ab-locked', lockedAb);
    uiRefs.sendBtn.dataset.abLocked = lockedAb ? '1' : '0';
    uiRefs.sendBtn.setAttribute('aria-disabled', lockedAb ? 'true' : 'false');
    uiRefs.sendBtn.title = lockedAb
      ? 'Choose variant A or B first (click to scroll to undecided pair)'
      : 'Run single response (Enter)';
    const dualEnabled = typeof Z.isFeatureEnabled === 'function'
      ? Z.isFeatureEnabled('enableDualGen')
      : Boolean(Z.db?.store?.prefs?.enableDualGen);
    if (uiRefs.dualSendBtn) {
      uiRefs.dualSendBtn.style.display = (!dualEnabled || gen) ? 'none' : '';
      uiRefs.dualSendBtn.classList.toggle('is-ab-locked', lockedAb);
      uiRefs.dualSendBtn.dataset.abLocked = lockedAb ? '1' : '0';
      uiRefs.dualSendBtn.setAttribute('aria-disabled', lockedAb ? 'true' : 'false');
      uiRefs.dualSendBtn.title = lockedAb
        ? 'Choose variant A or B first (click to scroll to undecided pair)'
        : 'Generate 2 parallel responses side-by-side (A | B)';
    }
    uiRefs.stopBtn.style.display = gen ? '' : 'none';
  }

  function renderThinkingLevelSelect() {
    if (!uiRefs?.thinkLevelSelect) return;
    const sel = uiRefs.thinkLevelSelect;
    const prefs = Z.db.store.prefs;
    const meta = Z.rpc?.getModelMeta?.(prefs.modelId);
    const labels = Z.rpc?.THINKING_LEVEL_LABELS || { 6: 'None', 4: 'Minimal', 1: 'Low', 2: 'Medium', 3: 'High', 5: 'Extra High' };
    const levels = Array.isArray(meta?.thinkingLevels) ? meta.thinkingLevels : [];

    if (!levels.length) {
      sel.disabled = true;
      sel.replaceChildren(h('option', { value: '', textContent: 'Default (fixed)' }));
      return;
    }

    sel.disabled = false;
    const ordered = [...levels].sort((a, b) => {
      const order = { 6: 0, 4: 1, 1: 2, 2: 3, 3: 4, 5: 5 };
      return (order[a] ?? 99) - (order[b] ?? 99);
    });

    sel.replaceChildren(...ordered.map((lvl) => {
      const isDef = meta.defaultThinkingLevel === lvl;
      return h('option', {
        value: String(lvl),
        textContent: (labels[lvl] || `Level ${lvl}`) + (isDef ? ' (default)' : ''),
      });
    }));

    const effective = Z.rpc?.getEffectiveThinkingLevel?.(prefs.modelId);
    if (effective !== null && effective !== undefined) {
      sel.value = String(effective);
    }
  }

  function syncToolsUi() {
    if (!uiRefs?.searchToolCtrl || !uiRefs?.urlToolCtrl) return;
    const prefs = Z.db.store.prefs;
    const isGemma = /^models\/gemma/i.test(String(prefs.modelId || ''));
    const searchOn = !isGemma && Boolean(prefs.useGoogleSearch);
    const urlOn = Boolean(prefs.useUrlContext);
    const drvOn = Boolean(prefs.uploadMediaToDrive);

    uiRefs.searchToolCtrl.input.disabled = isGemma;
    uiRefs.searchToolCtrl.input.checked = searchOn;
    uiRefs.searchToolCtrl.row.classList.toggle('is-disabled', isGemma);
    uiRefs.searchToolCtrl.row.classList.toggle('is-on', searchOn);
    uiRefs.searchToolCtrl.subEl.textContent = isGemma ? 'Unavailable on Gemma' : 'Web grounding & citations';

    uiRefs.urlToolCtrl.input.checked = urlOn;
    uiRefs.urlToolCtrl.row.classList.toggle('is-on', urlOn);

    if (uiRefs.driveToolCtrl) {
      uiRefs.driveToolCtrl.input.checked = drvOn;
      uiRefs.driveToolCtrl.row.classList.toggle('is-on', drvOn);
      if (drvOn) {
        const cfg = Z.pdf?.getDriveSplitConfig?.();
        const useTok = Boolean(prefs.driveSplitUseTok);
        const usePages = prefs.driveSplitUsePages !== false;
        const useMb = prefs.driveSplitUseMb !== false;
        const parts = [];
        if (useTok) {
          const tVal = Math.max(1000, Math.round(Number(prefs.driveSplitMaxTok) || 100000));
          const tFmt = tVal >= 1000
            ? `${(tVal / 1000).toFixed(tVal % 1000 === 0 ? 0 : 1)}k`
            : String(tVal);
          parts.push(`<= ${tFmt} tok`);
        }
        if (usePages) {
          const pCap = Z.pdf?.PDF_MAX_PAGES_PER_PART || 900;
          const pVal = Math.max(1, Math.min(pCap, Math.round(Number(prefs.driveSplitMaxPages) || cfg?.maxPages || pCap)));
          parts.push(`<= ${pVal}p`);
        }
        if (useMb) {
          const mbVal = Math.max(1, Math.min(48, Math.round(Number(prefs.driveSplitMaxMb) || 48)));
          parts.push(`<= ${mbVal}MB`);
        }
        const allowed = [];
        if (prefs.driveUploadPdf !== false) allowed.push('PDF');
        if (prefs.driveUploadVideo === true) allowed.push('Vid');
        if (prefs.driveUploadImage === true) allowed.push('Img');
        if (prefs.driveUploadAudio === true) allowed.push('Aud');
        const typeStr = allowed.length ? allowed.join('/') : 'none';
        uiRefs.driveToolCtrl.subEl.textContent = parts.length
          ? `On (${typeStr}) · ${parts.join(' · ')}`
          : `On (${typeStr}) · Drive sync`;
        uiRefs.driveToolCtrl.subEl.title = `Allowed Drive uploads: ${allowed.length ? allowed.join(', ') : 'none (all local)'}`
          + (cfg ? `\nPDF split: <= ${cfg.maxPages}p (~${((cfg.maxPages * cfg.perPage) + 1).toLocaleString('en-US')} tok @ ${cfg.perPage} tok/p) · <= ${Math.round(cfg.maxBytes / 1048576)}MB` : '');
      } else {
        uiRefs.driveToolCtrl.subEl.textContent = 'Off · all media stays local';
        uiRefs.driveToolCtrl.subEl.title = 'Images, videos, PDFs, and generated media remain strictly in Local IndexedDB';
      }
    }
    if (uiRefs.runSettingsBadges) {
      const chips = [];
      if (searchOn) chips.push(h('span', { className: 'zs-rs-badge', textContent: 'Search' }));
      if (urlOn) chips.push(h('span', { className: 'zs-rs-badge', textContent: 'URL' }));
      if (drvOn) chips.push(h('span', { className: 'zs-rs-badge', textContent: 'Drive' }));
      uiRefs.runSettingsBadges.replaceChildren(...chips);
    }
  }

  function syncRunSettingsUi() {
    uiRefs?.syncRunSettingsParams?.();
  }

  function renderModelSelect() {
    if (!uiRefs) return;
    const prefs = Z.db.store.prefs;
    const models = Z.rpc?.state?.models || [];
    const sel = uiRefs.modelSelect;
    const list = models.length
      ? models
      : [{ id: prefs.modelId, name: prefs.modelId.replace(/^models\//, '') }];
    sel.replaceChildren(...list.map(m => h('option', {
      value: m.id,
      textContent: `${m.name}`,
      title: m.id,
    })));
    sel.value = prefs.modelId;
    const activeMeta = list.find(m => m.id === prefs.modelId) || list[0];
    const displayModelName = activeMeta?.name || prefs.modelId.replace(/^models\//, '');
    if (uiRefs.modelCardTitleEl) uiRefs.modelCardTitleEl.textContent = displayModelName;
    if (uiRefs.modelCardSubEl) uiRefs.modelCardSubEl.textContent = activeMeta?.id || prefs.modelId;
    const emptyHeading = uiRefs.chatCol?.querySelector?.('.zs-empty-state h2');
    if (emptyHeading && emptyHeading.textContent !== displayModelName && emptyHeading.textContent !== 'Loading studio...') {
      emptyHeading.textContent = displayModelName;
    }
    renderThinkingLevelSelect();
    syncToolsUi();
    syncRunSettingsUi();
  }

  function buildChatPreviewNodes(c, cnt, q, match) {
    const msgs = Z.db.store.bodies.get(c.id);
    const parts = [
      h('div', { className: 'zs-side-preview-title', textContent: `${c.title || 'Untitled'} (${cnt})` }),
    ];
    if (!msgs) {
      const firstPv = Z.db.getChatFirstPreview(c);
      parts.push(
        h('div', { className: 'zs-side-preview-body', textContent: firstPv.previewText || 'Loading preview...' })
      );
      return parts;
    }
    if (!msgs.length) {
      parts.push(h('div', { className: 'zs-sp-msg-body', textContent: 'Chat is empty' }));
      return parts;
    }

    // Show messages sequentially down the viewport, up to 3 lines each
    const listWrap = h('div', { className: 'zs-side-preview-list' });
    let startIdx = 0;
    if (q && match?.matchMsgIdx >= 20) {
      startIdx = Math.max(0, match.matchMsgIdx - 1);
    }
    const maxRender = Math.min(msgs.length, startIdx + 14);
    if (startIdx > 0) {
      listWrap.appendChild(h('div', { className: 'zs-side-preview-label', textContent: `... earlier ${startIdx} turns omitted ...` }));
    }
    for (let i = startIdx; i < maxRender; i++) {
      const m = msgs[i];
      const isUser = m.role === 'user';
      const bodyEl = h('div', { className: 'zs-sp-msg-body' });
      appendMarkedMultiline(bodyEl, m.text || '', q);
      const roleTitle = isUser ? `User #${i + 1}` : `Model #${i + 1}${m.modelName ? ` (${m.modelName})` : ''}`;
      listWrap.appendChild(
        h('div', { className: 'zs-sp-msg' },
          h('div', { className: 'zs-sp-msg-role ' + (isUser ? 'is-user' : 'is-model'), textContent: roleTitle }),
          bodyEl
        )
      );
    }
    parts.push(listWrap);
    return parts;
  }

  function closeMoveMenu() {
    if (activeMoveMenuEl) {
      activeMoveMenuEl.remove();
      activeMoveMenuEl = null;
    }
    moveMenuTriggerEl = null;
  }

  function sortFoldersForRender(list) {
    return (list || []).slice().sort((a, b) => {
      const sa = Boolean(a?.starred);
      const sb = Boolean(b?.starred);
      if (sa !== sb) return sa ? -1 : 1;
      return (Number(b?.sortOrder) || Number(b?.updatedAt) || 0) - (Number(a?.sortOrder) || Number(a?.updatedAt) || 0);
    });
  }

  function sortEntriesStarFirst(entries, getItem) {
    const starred = [];
    const normal = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (getItem(e)?.starred) starred.push(e);
      else normal.push(e);
    }
    return starred.concat(normal);
  }

  function buildFolderTreeBuckets(kind, wrappedEntries, getItem) {
    const folders = sortFoldersForRender(Z.db?.getFolders?.(kind) || []);
    const folderIds = new Set(folders.map(f => f.id));
    const byFolder = new Map();
    for (const f of folders) byFolder.set(f.id, []);
    const rootRaw = [];
    for (let i = 0; i < wrappedEntries.length; i++) {
      const entry = wrappedEntries[i];
      const it = getItem(entry);
      const fid = it?.folderId || null;
      if (fid && folderIds.has(fid)) byFolder.get(fid).push(entry);
      else rootRaw.push(entry);
    }
    for (const f of folders) {
      byFolder.set(f.id, sortEntriesStarFirst(byFolder.get(f.id), getItem));
    }
    const sortedRoot = sortEntriesStarFirst(rootRaw, getItem);
    const starredRoot = [];
    const normalRoot = [];
    for (const entry of sortedRoot) {
      if (getItem(entry)?.starred) starredRoot.push(entry);
      else normalRoot.push(entry);
    }
    const starredFolders = [];
    const normalFolders = [];
    for (const f of folders) {
      if (f.starred) starredFolders.push(f);
      else normalFolders.push(f);
    }
    return { starredFolders, normalFolders, starredRoot, normalRoot, byFolder };
  }

  async function createNewChatHelper(folderId = null) {
    await Z.db.initDb();
    flushActiveDraft();
    await Z.db.flushPendingSaves();
    const store = Z.db.store;
    const now = Date.now();
    const newId = uid('chat');
    const inheritedPromptId = typeof Z.db.getInheritedSystemPromptId === 'function'
      ? Z.db.getInheritedSystemPromptId()
      : ((store.prefs.persistLastSystemPrompt !== false && store.prefs.lastSystemPromptId && store.prompts.some(p => p && p.id === store.prefs.lastSystemPromptId))
        ? store.prefs.lastSystemPromptId
        : null);
    const chatObj = {
      id: newId,
      title: `Chat ${store.chats.length + 1}`,
      sortOrder: now,
      updatedAt: now,
      messageCount: 0,
      previewText: '',
      previewRole: '',
      systemPromptId: inheritedPromptId,
      folderId: folderId || null,
    };
    store.chats.unshift(chatObj);
    store.bodies.set(newId, []);
    store.prefs.activeChatId = newId;
    if (folderId) {
      const f = Z.db.getFolders?.('chat')?.find(x => x.id === folderId);
      if (f && f.collapsed) {
        f.collapsed = false;
        Z.db.markFoldersDirty?.(false);
      }
    }
    Z.db.syncActivePromptFromChat?.(chatObj);
    Z.uiState.editingTurnId = null;
    await Z.db.acquireChatLock?.(newId);
    await Z.db.markChatDirty(newId, true);
    await Z.db.markPrefsDirty(true);
    renderAll();
    return newId;
  }

  async function createNewPromptHelper(folderId = null) {
    await Z.db.initDb();
    const store = Z.db.store;
    const now = Date.now();
    const newId = uid('pr');
    const newPrompt = {
      id: newId,
      title: `Prompt ${store.prompts.length + 1}`,
      text: '',
      sortOrder: now,
      updatedAt: now,
      folderId: folderId || null,
    };
    store.prompts.unshift(newPrompt);
    if (folderId) {
      const f = Z.db.getFolders?.('prompt')?.find(x => x.id === folderId);
      if (f && f.collapsed) {
        f.collapsed = false;
        Z.db.markFoldersDirty?.(false);
      }
    }
    await Z.db.markPromptDirty(newId, true);
    renderPromptsList();
    openPromptEditorModal(newPrompt);
    return newId;
  }

  function clearTreeDndVisuals() {
    draggingTreeItem = null;
    for (const box of [uiRefs?.chatsListBox, uiRefs?.promptsListBox]) {
      if (!box) continue;
      box.classList.remove('is-dnd-active', 'has-source-folder', 'is-root-drop-target');
      box.querySelectorAll('.is-drop-target, .is-dragging').forEach((n) => {
        n.classList.remove('is-drop-target', 'is-dragging');
      });
    }
  }

  function setupTreeItemDrag(rowEl, kind, item, getListBox, disableCheck = null) {
    rowEl.draggable = !(disableCheck && disableCheck());
    rowEl.addEventListener('dragstart', (e) => {
      if (disableCheck && disableCheck()) {
        e.preventDefault();
        return;
      }
      hidePreviewNow();
      closeMoveMenu();
      draggingTreeItem = { kind, id: item.id, fromFolderId: item.folderId || null };
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', `${kind}:${item.id}`); } catch (_) {}
      }
      const box = getListBox?.();
      if (box) {
        box.classList.add('is-dnd-active');
        if (item.folderId) box.classList.add('has-source-folder');
      }
      requestAnimationFrame(() => rowEl.classList.add('is-dragging'));
    });
    rowEl.addEventListener('dragend', () => {
      rowEl.classList.remove('is-dragging');
      clearTreeDndVisuals();
    });
  }

  function bindListRootDropHandlers(listBox, kind) {
    if (!listBox || listBox._zsRootDropBound) return;
    listBox._zsRootDropBound = true;
    listBox.addEventListener('dragover', (e) => {
      if (!draggingTreeItem || draggingTreeItem.kind !== kind) return;
      if (e.target?.closest?.('.zs-folder-wrap, .zs-root-drop-zone')) {
        listBox.classList.remove('is-root-drop-target');
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      if (draggingTreeItem.fromFolderId) listBox.classList.add('is-root-drop-target');
    });
    listBox.addEventListener('dragleave', (e) => {
      if (!listBox.contains(e.relatedTarget)) listBox.classList.remove('is-root-drop-target');
    });
    listBox.addEventListener('drop', (e) => {
      if (!draggingTreeItem || draggingTreeItem.kind !== kind) return;
      if (e.target?.closest?.('.zs-folder-wrap, .zs-root-drop-zone')) return;
      e.preventDefault();
      const dragged = draggingTreeItem;
      clearTreeDndVisuals();
      if (dragged.fromFolderId) {
        Z.db?.moveItemToFolder?.(kind, dragged.id, null);
      }
    });
  }

  function makeRootDropStrip(kind) {
    const strip = h('div', {
      className: 'zs-root-drop-zone',
      textContent: '↑ Drop here to move out to root (no folder)',
    });
    strip.addEventListener('dragover', (e) => {
      if (!draggingTreeItem || draggingTreeItem.kind !== kind) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      strip.classList.add('is-drop-target');
    });
    strip.addEventListener('dragleave', () => strip.classList.remove('is-drop-target'));
    strip.addEventListener('drop', (e) => {
      if (!draggingTreeItem || draggingTreeItem.kind !== kind) return;
      e.preventDefault();
      e.stopPropagation();
      const dragged = draggingTreeItem;
      clearTreeDndVisuals();
      Z.db?.moveItemToFolder?.(kind, dragged.id, null);
    });
    return strip;
  }

  function openTreeActionMenu({ kind, item = null, folder = null, anchorEl = null, x = null, y = null, isContext = false, hideRowQuickInMenu = false, onEdit = null }) {
    if (anchorEl && moveMenuTriggerEl === anchorEl && activeMoveMenuEl?.isConnected) {
      closeMoveMenu();
      return;
    }
    hidePreviewNow();
    closeMoveMenu();
    Z.emit('popovers:closeOthers', 'moveMenu');

    const host = cachedPortalEl || document.getElementById('__zero_root') || document.body;
    const menu = h('div', { className: 'zs-move-menu', onClick: (e) => e.stopPropagation() });

    if (folder) {
      menu.appendChild(h('div', { className: 'zs-move-lbl', textContent: folder.title || 'Folder' }));
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item' + (folder.starred ? ' is-current' : ''),
        onClick: () => {
          closeMoveMenu();
          Z.db?.toggleFolderStar?.(kind, folder.id);
        },
      }, makeSvg(folder.starred ? ICONS.star : ICONS.starOutline, 14), h('span', { className: 'zs-move-item-txt', textContent: folder.starred ? 'Remove star from folder' : 'Star folder (pin to top)' })));
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item',
        onClick: () => {
          closeMoveMenu();
          if (kind === 'chat') createNewChatHelper(folder.id);
          else createNewPromptHelper(folder.id);
        },
      }, makeSvg(ICONS.add, 14), h('span', { className: 'zs-move-item-txt', textContent: kind === 'chat' ? 'New chat in folder' : 'New prompt in folder' })));
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item',
        onClick: () => {
          closeMoveMenu();
          renamingFolderKey = `${kind}:${folder.id}`;
          confirmingDeleteFolderKey = null;
          if (kind === 'chat') renderChatsList();
          else renderPromptsList();
        },
      }, makeSvg(ICONS.edit, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Rename folder' })));
      menu.appendChild(h('div', { className: 'zs-move-sep' }));
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item',
        style: 'color:#f28b82;',
        onClick: () => {
          closeMoveMenu();
          Z.db?.deleteFolder?.(kind, folder.id);
          Z.io?.showToast?.('Folder deleted (items moved to root)');
        },
      }, makeSvg(ICONS.trash, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Delete folder (keep items)' })));
    } else if (item && kind === 'chat' && isContext) {
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item' + (item.starred ? ' is-current' : ''),
        onClick: () => {
          closeMoveMenu();
          Z.db?.toggleItemStar?.('chat', item.id);
        },
      }, makeSvg(item.starred ? ICONS.star : ICONS.starOutline, 14), h('span', { className: 'zs-move-item-txt', textContent: item.starred ? 'Remove from Favorites' : 'Pin to Favorites (★)' })));
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item',
        onClick: () => {
          closeMoveMenu();
          Z.io?.duplicateChat?.(item.id);
        },
      }, makeSvg(ICONS.copy, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Duplicate chat' })));
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item',
        onClick: () => {
          closeMoveMenu();
          if (Z.io?.exportSingleChat) Z.io.exportSingleChat(item.id);
          else Z.io?.exportChatMarkdown?.(item.id);
        },
      }, makeSvg(ICONS.download, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Export chat' })));

      menu.appendChild(h('div', { className: 'zs-move-sep' }));
      menu.appendChild(h('div', { className: 'zs-move-lbl', textContent: 'AI Studio Drive' }));
      if (item.linkedDriveId) {
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item',
          onClick: () => {
            closeMoveMenu();
            Z.io?.pushChatToDrive?.(item.id);
          },
        }, makeSvg(ICONS.upload, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Update on AI Studio Drive' })));
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item',
          onClick: () => {
            closeMoveMenu();
            Z.io?.pullDrivePromptById?.(item.linkedDriveId, { targetChatId: item.id });
          },
        }, makeSvg(ICONS.download, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Pull from AI Studio Drive' })));
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item',
          onClick: () => {
            closeMoveMenu();
            Z.io?.openLinkedInNativeAiStudio?.(item.linkedDriveId);
          },
        }, makeSvg(ICONS.openExt, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Open in AI Studio' })));
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item',
          style: 'color:var(--ais-muted,#8c8c8c);',
          onClick: () => {
            closeMoveMenu();
            Z.io?.unlinkChatDrive?.(item.id);
          },
        }, makeSvg(ICONS.close, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Unlink Drive ID' })));
      } else {
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item',
          onClick: () => {
            closeMoveMenu();
            Z.io?.pushChatToDrive?.(item.id);
          },
        }, makeSvg(ICONS.drive, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Save to AI Studio Drive' })));
      }

      menu.appendChild(h('div', { className: 'zs-move-sep' }));
      menu.appendChild(h('div', { className: 'zs-move-lbl', textContent: 'Move to folder' }));

      const curFid = item.folderId || null;
      const folders = sortFoldersForRender(Z.db?.getFolders?.('chat') || []);

      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item' + (!curFid ? ' is-current' : ''),
        onClick: () => {
          closeMoveMenu();
          Z.db?.moveItemToFolder?.('chat', item.id, null);
        },
      }, makeSvg(ICONS.close, 13), h('span', { className: 'zs-move-item-txt', textContent: 'No folder (Root)' }), !curFid ? makeSvg(ICONS.check, 13) : null));

      for (const f of folders) {
        const isCur = curFid === f.id;
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item' + (isCur ? ' is-current' : ''),
          onClick: () => {
            closeMoveMenu();
            Z.db?.moveItemToFolder?.('chat', item.id, f.id);
          },
        }, makeSvg(f.starred ? ICONS.star : ICONS.folder, 14), h('span', { className: 'zs-move-item-txt', textContent: f.title || 'Untitled' }), isCur ? makeSvg(ICONS.check, 13) : null));
      }

      const newFldIn = h('input', {
        type: 'text',
        className: 'zs-chat-rename-in',
        placeholder: 'New folder name...',
        onKeydown: (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            const nm = newFldIn.value.trim();
            if (!nm) return;
            const created = Z.db?.addFolder?.('chat', nm);
            closeMoveMenu();
            if (created) Z.db?.moveItemToFolder?.('chat', item.id, created.id);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeMoveMenu();
          }
        },
      });
      menu.appendChild(h('div', { className: 'zs-move-inline-new' },
        newFldIn,
        h('button', {
          type: 'button',
          className: 'zs-nav-act save',
          title: 'Create folder & move here',
          onClick: () => {
            const nm = newFldIn.value.trim() || `Folder ${folders.length + 1}`;
            const created = Z.db?.addFolder?.('chat', nm);
            closeMoveMenu();
            if (created) Z.db?.moveItemToFolder?.('chat', item.id, created.id);
          },
        }, makeSvg(ICONS.check, 13))
      ));

      if (!hideRowQuickInMenu) {
        menu.appendChild(h('div', { className: 'zs-move-sep' }));
        if (onEdit) {
          menu.appendChild(h('button', {
            type: 'button',
            className: 'zs-move-item',
            onClick: () => {
              closeMoveMenu();
              onEdit();
            },
          }, makeSvg(ICONS.edit, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Rename chat' })));
        }
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item',
          style: 'color:#f28b82;',
          onClick: () => {
            closeMoveMenu();
            deleteChatInteractive(item);
          },
        }, makeSvg(ICONS.trash, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Delete chat' })));
      }
    } else if (item) {
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item' + (item.starred ? ' is-current' : ''),
        onClick: () => {
          closeMoveMenu();
          Z.db?.toggleItemStar?.(kind, item.id);
        },
      }, makeSvg(item.starred ? ICONS.star : ICONS.starOutline, 14), h('span', { className: 'zs-move-item-txt', textContent: item.starred ? 'Remove from Favorites' : 'Add to Favorites (★)' })));

      menu.appendChild(h('div', { className: 'zs-move-sep' }));
      menu.appendChild(h('div', { className: 'zs-move-lbl', textContent: 'Move to folder' }));

      const curFid = item.folderId || null;
      const folders = sortFoldersForRender(Z.db?.getFolders?.(kind) || []);

      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item' + (!curFid ? ' is-current' : ''),
        onClick: () => {
          closeMoveMenu();
          Z.db?.moveItemToFolder?.(kind, item.id, null);
        },
      }, makeSvg(ICONS.close, 13), h('span', { className: 'zs-move-item-txt', textContent: 'No folder (Root)' }), !curFid ? makeSvg(ICONS.check, 13) : null));

      for (const f of folders) {
        const isCur = curFid === f.id;
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item' + (isCur ? ' is-current' : ''),
          onClick: () => {
            closeMoveMenu();
            Z.db?.moveItemToFolder?.(kind, item.id, f.id);
          },
        }, makeSvg(f.starred ? ICONS.star : ICONS.folder, 14), h('span', { className: 'zs-move-item-txt', textContent: f.title || 'Untitled' }), isCur ? makeSvg(ICONS.check, 13) : null));
      }

      const newFldIn = h('input', {
        type: 'text',
        className: 'zs-chat-rename-in',
        placeholder: 'New folder name...',
        onKeydown: (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            const nm = newFldIn.value.trim();
            if (!nm) return;
            const created = Z.db?.addFolder?.(kind, nm);
            closeMoveMenu();
            if (created) Z.db?.moveItemToFolder?.(kind, item.id, created.id);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeMoveMenu();
          }
        },
      });
      menu.appendChild(h('div', { className: 'zs-move-inline-new' },
        newFldIn,
        h('button', {
          type: 'button',
          className: 'zs-nav-act save',
          title: 'Create folder & move here',
          onClick: () => {
            const nm = newFldIn.value.trim() || `Folder ${folders.length + 1}`;
            const created = Z.db?.addFolder?.(kind, nm);
            closeMoveMenu();
            if (created) Z.db?.moveItemToFolder?.(kind, item.id, created.id);
          },
        }, makeSvg(ICONS.check, 13))
      ));

      if (isContext) {
        menu.appendChild(h('div', { className: 'zs-move-sep' }));
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item',
          onClick: () => {
            closeMoveMenu();
            Z.io?.duplicatePrompt?.(item.id);
          },
        }, makeSvg(ICONS.copy, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Duplicate prompt' })));
        if (onEdit) {
          menu.appendChild(h('button', {
            type: 'button',
            className: 'zs-move-item',
            onClick: () => {
              closeMoveMenu();
              onEdit();
            },
          }, makeSvg(ICONS.edit, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Edit prompt' })));
        }
        menu.appendChild(h('button', {
          type: 'button',
          className: 'zs-move-item',
          onClick: () => {
            closeMoveMenu();
            Z.io?.exportPromptMarkdown?.(item.id);
          },
        }, makeSvg(ICONS.download, 14), h('span', { className: 'zs-move-item-txt', textContent: 'Export prompt (.md)' })));
      }
    }

    host.appendChild(menu);
    activeMoveMenuEl = menu;
    moveMenuTriggerEl = anchorEl || null;

    const r = anchorEl ? anchorEl.getBoundingClientRect() : { left: Number(x) || 120, right: (Number(x) || 120) + 10, top: Number(y) || 120, bottom: (Number(y) || 120) + 10 };
    const mRect = menu.getBoundingClientRect();
    const mw = mRect.width || 228;
    const mh = mRect.height || 240;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, anchorEl ? r.left : (Number(x) || r.left)));
    const top = (r.bottom + mh + 10 <= window.innerHeight)
      ? Math.max(8, r.bottom + 4)
      : Math.max(8, (anchorEl ? r.top : (Number(y) || r.top)) - mh - 4);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function makeStarIndicatorBtn(kind, item) {
    if (!item?.starred) return null;
    return h('button', {
      type: 'button',
      className: 'zs-item-star-mark',
      title: 'Starred favorite (click to unstar)',
      onClick: (e) => {
        e.stopPropagation();
        Z.db?.toggleItemStar?.(kind, item.id);
      },
    }, makeSvg(ICONS.star, 12));
  }

  function buildFolderBlock({ kind, folder, childNodes, totalCount, isForcedOpen, queryText, exactSearch = false, caseSearch = false, onRenameFocus }) {
    const fKey = `${kind}:${folder.id}`;
    const isRenaming = renamingFolderKey === fKey;
    const isConfirmDel = !isRenaming && confirmingDeleteFolderKey === fKey;
    const isOpen = Boolean(!folder.collapsed || isForcedOpen || isRenaming);

    let titleNode;
    let commitFn = null;
    if (isRenaming) {
      let settled = false;
      const inp = h('input', {
        type: 'text',
        className: 'zs-chat-rename-in',
        value: folder.title || '',
        onClick: (e) => e.stopPropagation(),
        onDblclick: (e) => e.stopPropagation(),
        onKeydown: (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            commitFn?.();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (settled) return;
            settled = true;
            renamingFolderKey = null;
            if (kind === 'chat') renderChatsList();
            else renderPromptsList();
          }
        },
        onBlur: () => commitFn?.(),
      });
      commitFn = () => {
        if (settled) return;
        settled = true;
        const nextTitle = inp.value.trim() || folder.title || 'Untitled folder';
        renamingFolderKey = null;
        Z.db?.renameFolder?.(kind, folder.id, nextTitle);
      };
      onRenameFocus?.(inp);
      titleNode = inp;
    } else {
      const nmEl = h('span', { className: 'zs-folder-name' });
      if (queryText) appendMarkedRegex(nmEl, folder.title || 'Untitled folder', queryText, exactSearch, caseSearch);
      else nmEl.textContent = folder.title || 'Untitled folder';
      titleNode = nmEl;
    }

    const headEl = h('div', {
      className: 'zs-folder-head' + (folder.starred ? ' is-starred' : '') + (isRenaming ? ' editing' : '') + (isConfirmDel ? ' confirming-del' : ''),
      onClick: () => {
        if (renamingFolderKey === fKey) return;
        if (confirmingDeleteFolderKey === fKey) {
          confirmingDeleteFolderKey = null;
          if (kind === 'chat') renderChatsList();
          else renderPromptsList();
          return;
        }
        Z.db?.toggleFolderCollapsed?.(kind, folder.id);
      },
      onDblclick: (e) => {
        if (e.target?.closest?.('button, input')) return;
        e.stopPropagation();
        renamingFolderKey = fKey;
        confirmingDeleteFolderKey = null;
        if (kind === 'chat') renderChatsList();
        else renderPromptsList();
      },
      onContextmenu: (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTreeActionMenu({ kind, folder, x: e.clientX, y: e.clientY, isContext: true });
      },
    },
      h('span', { className: 'zs-folder-arrow', textContent: isOpen ? '▾' : '▸' }),
      h('span', { className: 'zs-folder-ic' }, makeSvg(folder.starred ? ICONS.star : (isOpen ? ICONS.folderOpen : ICONS.folder), 14)),
      titleNode,
      isRenaming
        ? h('button', {
            type: 'button',
            className: 'zs-nav-act save',
            title: 'Save folder name',
            onMousedown: (e) => { e.preventDefault(); e.stopPropagation(); },
            onClick: (e) => { e.stopPropagation(); commitFn?.(); },
          }, makeSvg(ICONS.check, 13))
        : h('div', { className: 'zs-folder-trail' },
            h('span', { className: 'zs-folder-cnt', textContent: String(totalCount) }),
            isConfirmDel
              ? h('div', { className: 'zs-nav-actions is-confirming' },
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act confirm-del',
                    title: 'Confirm delete folder (items move to root)',
                    onClick: (e) => {
                      e.stopPropagation();
                      confirmingDeleteFolderKey = null;
                      Z.db?.deleteFolder?.(kind, folder.id);
                    },
                  }, makeSvg(ICONS.trash, 13)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act cancel-del',
                    title: 'Cancel',
                    onClick: (e) => {
                      e.stopPropagation();
                      confirmingDeleteFolderKey = null;
                      if (kind === 'chat') renderChatsList();
                      else renderPromptsList();
                    },
                  }, makeSvg(ICONS.close, 13))
                )
              : h('div', { className: 'zs-nav-actions' },
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act' + (folder.starred ? ' is-starred' : ''),
                    title: folder.starred ? 'Unstar folder' : 'Star folder (pin above all)',
                    onClick: (e) => {
                      e.stopPropagation();
                      Z.db?.toggleFolderStar?.(kind, folder.id);
                    },
                  }, makeSvg(folder.starred ? ICONS.star : ICONS.starOutline, 13)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act',
                    title: kind === 'chat' ? 'New chat in this folder' : 'New prompt in this folder',
                    onClick: (e) => {
                      e.stopPropagation();
                      if (kind === 'chat') createNewChatHelper(folder.id);
                      else createNewPromptHelper(folder.id);
                    },
                  }, makeSvg(ICONS.add, 13)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act',
                    title: 'Rename folder',
                    onClick: (e) => {
                      e.stopPropagation();
                      renamingFolderKey = fKey;
                      confirmingDeleteFolderKey = null;
                      if (kind === 'chat') renderChatsList();
                      else renderPromptsList();
                    },
                  }, makeSvg(ICONS.edit, 13)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act danger',
                    title: 'Delete folder (items remain in root)',
                    onClick: (e) => {
                      e.stopPropagation();
                      confirmingDeleteFolderKey = fKey;
                      if (kind === 'chat') renderChatsList();
                      else renderPromptsList();
                    },
                  }, makeSvg(ICONS.trash, 13))
                )
          )
    );

    const wrapEl = h('div', { className: 'zs-folder-wrap', 'data-folder-id': folder.id }, headEl);
    if (isOpen) {
      const bodyEl = childNodes.length
        ? h('div', { className: 'zs-folder-body' }, ...childNodes)
        : h('div', { className: 'zs-folder-body' }, h('div', { className: 'zs-folder-empty', textContent: 'Empty folder — drag items here' }));
      wrapEl.appendChild(bodyEl);
    }

    wrapEl.addEventListener('dragover', (e) => {
      if (!draggingTreeItem || draggingTreeItem.kind !== kind) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      wrapEl.classList.add('is-drop-target');
    });
    wrapEl.addEventListener('dragleave', (e) => {
      if (!wrapEl.contains(e.relatedTarget)) wrapEl.classList.remove('is-drop-target');
    });
    wrapEl.addEventListener('drop', (e) => {
      if (!draggingTreeItem || draggingTreeItem.kind !== kind) return;
      e.preventDefault();
      e.stopPropagation();
      const dragged = draggingTreeItem;
      clearTreeDndVisuals();
      Z.db?.moveItemToFolder?.(kind, dragged.id, folder.id);
    });

    return wrapEl;
  }

  let prevRenderedChatsFilterKey = '';
  let pendingRevealHitsChatId = null;
  function renderChatsList() {
    if (!uiRefs) return;
    const store = Z.db.store;
    const qRaw = Z.uiState.chatFilter.trim();
    const q = qRaw.length >= 2 ? qRaw : '';

    if (q && Z.db.store.db && store.bodies.size < store.chats.length) {
      Z.db.warmAllChatBodies();
    }

    const exactSearch = store.prefs?.chatSearchExact !== false;
    const caseSearch = Boolean(store.prefs?.chatSearchCase);
    const filterKey = `${q}\x00${exactSearch ? 1 : 0}\x00${caseSearch ? 1 : 0}`;
    const keepScroll = filterKey === prevRenderedChatsFilterKey;
    const prevScrollTop = keepScroll ? (uiRefs.chatsListBox?.scrollTop || 0) : 0;
    prevRenderedChatsFilterKey = filterKey;

    const entries = [];
    for (const c of store.chats) {
      const m = Z.db.findChatMatch(c, q, { exact: exactSearch, caseSensitive: caseSearch });
      if (m.matched) entries.push({ chat: c, match: m });
    }

    const expandedSet = Z.uiState.chatSearchExpandedChats || (Z.uiState.chatSearchExpandedChats = new Set());
    let renameFocusTarget = null;
    let revealHitListEl = null;
    const revealTargetId = pendingRevealHitsChatId;
    pendingRevealHitsChatId = null;

    const buildChatItemNodes = ({ chat: c, match }) => {
      const out = [];
      const active = c.id === store.prefs.activeChatId;
      const isRenaming = renamingChatId === c.id;
      const isConfirmDel = !isRenaming && confirmingDeleteChatId === c.id;
      const loaded = store.bodies.get(c.id);
      const cnt = Array.isArray(loaded) ? loaded.length : (c.messageCount || 0);
      const isGen = Boolean(Z.rpc?.isChatGenerating?.(c.id));
      const isReady = !isGen && Boolean(Z.rpc?.hasUnreadReady?.(c.id));
      const isOtherTab = Boolean(!active && Z.db?.hasRemoteClaimSync?.(c.id));

      const flatOccs = [];
      if (!isRenaming && q && Array.isArray(match.hits)) {
        for (const hItem of match.hits) {
          const occList = Array.isArray(hItem.occPositions) && hItem.occPositions.length
            ? hItem.occPositions
            : [{ start: hItem.matchStart, len: hItem.matchLen }];
          for (let oi = 0; oi < occList.length; oi++) {
            flatOccs.push({
              msgIdx: hItem.msgIdx,
              msgId: hItem.msgId,
              role: hItem.role,
              abSide: hItem.abSide || '',
              inThought: Boolean(hItem.inThought),
              text: hItem.text,
              start: occList[oi].start,
              len: occList[oi].len,
              occIdxInSource: oi,
            });
          }
        }
      }
      const isExpandedHits = Boolean(!isRenaming && q && flatOccs.length > 1 && expandedSet.has(c.id));

      let subNode = null;
      if (!isRenaming && q && match.matchMsgIdx >= 0) {
        const subLine = h('div', { className: 'zs-chat-nav-sub' });
        appendMarkedSnippet(subLine, match.matchText, match.matchStart, match.matchLen, 12);
        if (flatOccs.length > 1) {
          const expandBtn = h('button', {
            type: 'button',
            className: 'zs-chat-hits-btn',
            title: isExpandedHits ? 'Hide all matches' : `Show all ${flatOccs.length} matches in this chat`,
            textContent: isExpandedHits ? `${flatOccs.length} ▴` : `all ${flatOccs.length} ▾`,
            onClick: (e) => {
              e.stopPropagation();
              if (expandedSet.has(c.id)) expandedSet.delete(c.id);
              else {
                expandedSet.add(c.id);
                pendingRevealHitsChatId = c.id;
              }
              renderChatsList();
            },
          });
          subNode = h('div', { className: 'zs-chat-nav-sub-row' }, subLine, expandBtn);
        } else {
          subNode = subLine;
        }
      }

      let titleNode;
      let commitRenameFn = null;
      if (isRenaming) {
        let settled = false;
        const inp = h('input', {
          type: 'text',
          className: 'zs-chat-rename-in',
          value: c.title || '',
          onClick: (e) => e.stopPropagation(),
          onDblclick: (e) => e.stopPropagation(),
          onKeydown: async (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              await commitRenameFn?.();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              if (settled) return;
              settled = true;
              renamingChatId = null;
              renderChatsList();
            }
          },
          onBlur: async () => {
            await commitRenameFn?.();
          },
        });
        commitRenameFn = async () => {
          if (settled) return;
          settled = true;
          const nextTitle = inp.value.trim() || c.title || 'Untitled';
          const changed = nextTitle !== c.title;
          c.title = nextTitle;
          c.updatedAt = Date.now();
          renamingChatId = null;
          if (c.id === store.prefs.activeChatId && uiRefs?.titleInput) {
            uiRefs.titleInput.value = nextTitle;
            uiRefs.syncTopTitleUi?.();
          }
          if (changed) await Z.db.markChatDirty(c.id, true);
          renderChatsList();
        };
        renameFocusTarget = inp;
        titleNode = inp;
      } else {
        const dotCls = isGen ? 'is-gen' : (isReady ? 'is-ready' : (isOtherTab ? 'is-locked' : ''));
        const dotTitle = isGen ? 'Generating response...' : (isReady ? 'Response ready' : (isOtherTab ? 'Open in another tab' : ''));
        const titleSpan = h('span', { className: 'zs-chat-nav-title' });
        if (q && match.inTitle) {
          appendMarkedRegex(titleSpan, c.title || 'Untitled', q, exactSearch, caseSearch);
        } else {
          titleSpan.textContent = c.title || 'Untitled';
        }
        titleNode = h('div', { className: 'zs-chat-nav-title-row' },
          dotCls ? h('span', { className: `zs-chat-state-dot ${dotCls}`, title: dotTitle }) : null,
          makeStarIndicatorBtn('chat', c),
          c.linkedDriveId
            ? h('span', { className: 'zs-item-drive-mark', title: 'Linked to Google AI Studio Drive' }, makeSvg(ICONS.drive, 11))
            : null,
          titleSpan
        );
      }

      const tokInfo = Z.tokens?.getChatListTokenInfo?.(c);
      const tokStr = tokInfo
        ? (tokInfo.tokens === null ? '...' : `${tokInfo.exact ? '' : '~'}${Z.tokens.formatTokCompact(tokInfo.tokens)}`)
        : '...';
      const cntStr = Z.tokens?.formatTokCompact ? Z.tokens.formatTokCompact(cnt) : String(cnt);
      let cntBadge;
      if (isGen) {
        cntBadge = h('span', { className: 'zs-chat-state-tag is-gen', textContent: 'Thinking' });
      } else if (isReady) {
        cntBadge = h('span', { className: 'zs-chat-state-tag is-ready', textContent: 'Ready' });
      } else if (isOtherTab) {
        cntBadge = h('span', { className: 'zs-chat-state-tag is-locked', title: 'Open in another browser tab', textContent: 'In tab' });
      } else {
        cntBadge = h('span', {
          className: 'zs-chat-nav-cnt',
          'data-chat-id': c.id,
          title: tokInfo && tokInfo.tokens !== null
            ? `${cnt.toLocaleString('en-US')} messages | ${tokInfo.exact ? '' : '~'}${tokInfo.tokens.toLocaleString('en-US')} tokens`
            : `${cnt.toLocaleString('en-US')} messages (loading token count...)`,
        },
          h('span', { className: 'zs-cnt-msgs', textContent: cntStr }),
          h('span', { className: 'zs-cnt-sep', textContent: '|' }),
          h('span', { className: 'zs-cnt-toks', textContent: tokStr })
        );
      }

      const startRenameChat = () => {
        hidePreviewNow();
        confirmingDeleteChatId = null;
        confirmingDeletePromptId = null;
        confirmingDeleteFolderKey = null;
        renamingChatId = c.id;
        renderChatsList();
      };

      const trailNode = isRenaming
        ? h('div', { className: 'zs-nav-trail' },
            h('button', {
              type: 'button',
              className: 'zs-nav-act save',
              title: 'Save chat name',
              onMousedown: (e) => { e.preventDefault(); e.stopPropagation(); },
              onClick: async (e) => {
                e.stopPropagation();
                await commitRenameFn?.();
              },
            }, makeSvg(ICONS.check, 14))
          )
        : h('div', { className: 'zs-nav-trail' },
            cntBadge,
            isConfirmDel
              ? h('div', { className: 'zs-nav-actions is-confirming' },
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act confirm-del',
                    title: store.chats.length <= 1 ? 'Confirm clear chat' : 'Confirm delete chat',
                    onClick: async (e) => {
                      e.stopPropagation();
                      confirmingDeleteChatId = null;
                      await deleteChatInteractive(c, true);
                    },
                  }, makeSvg(ICONS.trash, 13)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act cancel-del',
                    title: 'Cancel',
                    onClick: (e) => {
                      e.stopPropagation();
                      confirmingDeleteChatId = null;
                      renderChatsList();
                    },
                  }, makeSvg(ICONS.close, 13))
                )
              : h('div', { className: 'zs-nav-actions' },
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act',
                    title: 'Rename chat',
                    'aria-label': 'Rename chat',
                    onClick: (e) => {
                      e.stopPropagation();
                      startRenameChat();
                    },
                  }, makeSvg(ICONS.edit, 13)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act danger',
                    title: 'Delete chat',
                    'aria-label': 'Delete chat',
                    onClick: (e) => {
                      e.stopPropagation();
                      hidePreviewNow();
                      confirmingDeleteChatId = c.id;
                      const hadPr = confirmingDeletePromptId !== null;
                      confirmingDeletePromptId = null;
                      confirmingDeleteFolderKey = null;
                      renderChatsList();
                      if (hadPr) renderPromptsList();
                    },
                  }, makeSvg(ICONS.trash, 13)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act',
                    title: 'More actions',
                    'aria-label': 'Chat actions',
                    onClick: (e) => {
                      e.stopPropagation();
                      openTreeActionMenu({ kind: 'chat', item: c, anchorEl: e.currentTarget, isContext: true, hideRowQuickInMenu: true, onEdit: startRenameChat });
                    },
                  }, makeSvg(ICONS.moreVert, 14))
                )
          );

      const onRowClick = () => {
        if (renamingChatId === c.id) return;
        if (confirmingDeleteChatId === c.id) {
          confirmingDeleteChatId = null;
          renderChatsList();
          return;
        }
        hidePreviewNow();
        if (q) {
          const firstHit = match.hits?.[0] || null;
          openSearchResult(c.id, firstHit?.msgId || null, 0, Boolean(firstHit?.inThought));
        } else {
          Z.db.selectChat(c.id, null);
        }
      };
      const onRowEnter = (e) => {
        if (renamingChatId === c.id) return;
        const targetEl = e.currentTarget;
        hoveredChatId = c.id;
        showSidePreview(targetEl, 'right', () => buildChatPreviewNodes(c, cnt, q, match));
        if (!store.bodies.has(c.id)) {
          Z.db.loadChatBody(c.id).then((msgs) => {
            if (hoveredChatId === c.id && targetEl.isConnected) {
              showSidePreview(targetEl, 'right', () => buildChatPreviewNodes(c, msgs.length, q, Z.db.findChatMatch(c, q, { exact: exactSearch, caseSensitive: caseSearch })));
            }
          }).catch(() => {});
        }
      };
      const onRowContext = (e) => {
        if (renamingChatId === c.id) return;
        e.preventDefault();
        e.stopPropagation();
        openTreeActionMenu({ kind: 'chat', item: c, x: e.clientX, y: e.clientY, isContext: true, onEdit: startRenameChat });
      };
      const baseCls = (subNode ? 'zs-chat-nav-item has-search-sub' : 'zs-chat-nav-item')
        + (active ? ' active' : '')
        + (isRenaming ? ' editing' : '')
        + (isConfirmDel ? ' confirming-del' : '')
        + (isOtherTab ? ' is-other-tab' : '');

      const row = subNode
        ? h('div', {
            className: baseCls,
            'data-chat-id': c.id,
            onClick: onRowClick,
            onPointerenter: onRowEnter,
            onPointerleave: scheduleHidePreview,
            onContextmenu: onRowContext,
          },
            h('div', { className: 'zs-chat-nav-top' }, titleNode, trailNode),
            subNode
          )
        : h('div', {
            className: baseCls,
            'data-chat-id': c.id,
            onClick: onRowClick,
            onPointerenter: onRowEnter,
            onPointerleave: scheduleHidePreview,
            onContextmenu: onRowContext,
          },
            h('div', { className: 'zs-chat-nav-main' }, titleNode),
            trailNode
          );
      setupTreeItemDrag(row, 'chat', c, () => uiRefs?.chatsListBox, () => renamingChatId === c.id);
      out.push(row);

      if (isExpandedHits) {
        const hitListEl = h('div', { className: 'zs-chat-hits-list' });
        const maxShow = Math.min(flatOccs.length, 150);
        for (let hi = 0; hi < maxShow; hi++) {
          const occ = flatOccs[hi];
          const txtEl = h('span', { className: 'zs-chat-hit-txt' });
          appendMarkedSnippet(txtEl, occ.text, occ.start, occ.len, 10);
          const roleTag = `${occ.role === 'user' ? 'User' : `Model${occ.abSide ? ' ' + occ.abSide : ''}`} #${occ.msgIdx + 1}${occ.inThought ? ' · Th' : ''}`;
          hitListEl.appendChild(h('button', {
            type: 'button',
            className: 'zs-chat-hit-item',
            title: `Jump to ${roleTag}`,
            onClick: (e) => {
              e.stopPropagation();
              hidePreviewNow();
              openSearchResult(c.id, occ.msgId, occ.occIdxInSource, occ.inThought);
            },
          },
            h('span', { className: 'zs-chat-hit-role' + (occ.role === 'user' ? ' is-user' : ''), textContent: roleTag }),
            txtEl
          ));
        }
        if (flatOccs.length > maxShow) {
          hitListEl.appendChild(h('div', {
            className: 'zs-chat-nav-sub',
            textContent: `... +${flatOccs.length - maxShow} more (use ▲ / ▼ inside chat)`,
          }));
        }
        out.push(hitListEl);
        if (revealTargetId && revealTargetId === c.id) revealHitListEl = hitListEl;
      }
      return out;
    };

    const buckets = buildFolderTreeBuckets('chat', entries, e => e.chat);
    const qRx = q && Z.db?.buildSearchRegex ? Z.db.buildSearchRegex(q, exactSearch, caseSearch) : null;
    const renderFolderItem = (f) => {
      const fEntries = buckets.byFolder.get(f.id) || [];
      const titleHit = Boolean(q && qRx && (Z.db.collectRegexHitsInText?.(f.title || '', qRx)?.length || 0) > 0);
      if (q && fEntries.length === 0 && !titleHit) return null;
      const childNodes = [];
      for (const e of fEntries) childNodes.push(...buildChatItemNodes(e));
      const allCount = store.chats.filter(x => x && x.folderId === f.id).length;
      return buildFolderBlock({
        kind: 'chat',
        folder: f,
        childNodes,
        totalCount: q ? fEntries.length : allCount,
        isForcedOpen: Boolean(q && fEntries.length > 0),
        queryText: q,
        exactSearch,
        caseSearch,
        onRenameFocus: (inp) => { renameFocusTarget = inp; },
      });
    };

    const nodes = [makeRootDropStrip('chat')];
    for (const f of buckets.starredFolders) { const fn = renderFolderItem(f); if (fn) nodes.push(fn); }
    for (const e of buckets.starredRoot) nodes.push(...buildChatItemNodes(e));
    for (const f of buckets.normalFolders) { const fn = renderFolderItem(f); if (fn) nodes.push(fn); }
    for (const e of buckets.normalRoot) nodes.push(...buildChatItemNodes(e));

    uiRefs.chatsListBox.replaceChildren(...nodes);
    if (keepScroll && uiRefs.chatsListBox.scrollTop !== prevScrollTop) {
      uiRefs.chatsListBox.scrollTop = prevScrollTop;
    }
    if (revealHitListEl?.isConnected) {
      try { revealHitListEl.scrollIntoView({ block: 'nearest' }); } catch (_) {}
    }
    uiRefs?.syncDriveSyncBtn?.();
    if (renameFocusTarget) {
      requestAnimationFrame(() => {
        if (!renameFocusTarget.isConnected) return;
        try { renameFocusTarget.focus({ preventScroll: true }); } catch (_) { renameFocusTarget.focus(); }
        renameFocusTarget.select();
      });
    }
  }

  function getFirstLinePreview(text) {
    const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    return lines[0] || '';
  }

  function openNamedTextEditorModal(item, opts = {}) {
    const isSnip = opts.kind === 'snippet';
    const isNewSnip = Boolean(isSnip && opts.isNew);
    if (!item && !isNewSnip) return;
    hidePreviewNow();
    const store = Z.db.store;
    const host = document.getElementById('__zero_portal') || document.getElementById('__zero_root') || document.body;
    const existing = document.querySelector('.zs-prompt-modal-backdrop');
    if (existing) existing.remove();

    let settled = false;
    const closeModal = () => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      Z.uiState.editingPromptId = null;
      Z.uiState.editingSnippetId = null;
    };

    const draftItem = item || {
      id: uid('sn'),
      title: `Snippet ${(Z.db.getSnippets?.().length || 0) + 1}`,
      text: '',
    };

    const titleIn = h('input', {
      className: 'zs-prompt-modal-title',
      value: draftItem.title || '',
      placeholder: isSnip ? 'Snippet / idea name...' : 'Prompt name...',
    });
    const footMetaEl = h('span', {
      textContent: isSnip
        ? `Quick snippet · ${(draftItem.text || '').length} chars`
        : 'Full-screen prompt editor',
    });
    const syncBodyCount = () => {
      if (!isSnip) return;
      const len = (bodyTa.value || '').length;
      footMetaEl.textContent = len >= 10000
        ? `Quick snippet · ${(len / 1000).toFixed(1)}K chars`
        : `Quick snippet · ${len} chars`;
    };
    const bodyTa = h('textarea', {
      className: 'zs-prompt-modal-ta',
      value: draftItem.text || '',
      placeholder: isSnip ? 'Text, idea, or template to insert at cursor...' : 'System instruction text...',
      onInput: syncBodyCount,
    });

    const saveAndClose = async () => {
      const nextTitle = titleIn.value.trim() || 'Untitled';
      const nextText = bodyTa.value;
      if (isSnip) {
        if (isNewSnip || !Z.db.getSnippets?.().some(s => s.id === draftItem.id)) {
          Z.db.addSnippet({ id: draftItem.id, title: nextTitle, text: nextText });
        } else {
          Z.db.updateSnippet(draftItem.id, { title: nextTitle, text: nextText });
        }
        closeModal();
        return;
      }
      draftItem.title = nextTitle;
      draftItem.text = nextText;
      draftItem.updatedAt = Date.now();
      await Z.db.markPromptDirty(draftItem.id, true);
      closeModal();
      renderPromptsList();
    };

    const delBtn = isNewSnip ? null : h('button', {
      type: 'button',
      className: 'zs-pill-btn',
      style: 'color:#f28b82; border-color:rgba(242,139,130,0.4);',
      onClick: async () => {
        const label = isSnip ? 'snippet' : 'prompt';
        const ok = await Z.confirm({
          title: `Delete ${label}?`,
          message: `Are you sure you want to delete "${titleIn.value.trim() || draftItem.title || 'Untitled'}"?`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        if (isSnip) {
          Z.db.deleteSnippet(draftItem.id);
          closeModal();
          return;
        }
        const idx = store.prompts.findIndex(x => x.id === draftItem.id);
        if (idx >= 0) store.prompts.splice(idx, 1);
        await Z.db.deletePromptRecord(draftItem.id);
        for (const ch of store.chats) {
          if (ch.systemPromptId === draftItem.id) {
            ch.systemPromptId = null;
            Z.db.markChatDirty(ch.id);
          }
        }
        if (store.prefs.activeSystemId === draftItem.id || store.prefs.lastSystemPromptId === draftItem.id) {
          if (store.prefs.activeSystemId === draftItem.id) store.prefs.activeSystemId = null;
          if (store.prefs.lastSystemPromptId === draftItem.id) store.prefs.lastSystemPromptId = null;
          Z.db.markPrefsDirty(true);
        }
        closeModal();
        renderPromptsList();
        Z.tokens?.scheduleTokenRefresh?.(true);
      },
    }, makeSvg(ICONS.trash, 15), 'Delete');

    const cancelBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn',
      textContent: 'Cancel',
      onClick: closeModal,
    });

    const saveBtn = h('button', {
      type: 'button',
      className: 'zs-pill-btn primary',
      textContent: 'Save',
      onClick: saveAndClose,
    });

    const onKey = (e) => {
      if (document.querySelector('.zs-confirm-backdrop')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        saveAndClose();
      }
    };

    const expModalBtn = isNewSnip ? null : h('button', {
      type: 'button',
      className: 'zs-pill-btn',
      title: isSnip ? 'Export snippet (.md)' : 'Export prompt (.md)',
      onClick: () => (isSnip ? Z.io?.exportSnippetMarkdown?.(draftItem.id) : Z.io?.exportPromptMarkdown?.(draftItem.id)),
    }, makeSvg(ICONS.download, 15), 'Export');

    const modal = h('div', {
      className: 'zs-prompt-modal',
      onClick: (e) => e.stopPropagation(),
    },
      h('div', { className: 'zs-prompt-modal-head' }, titleIn, expModalBtn, delBtn, cancelBtn, saveBtn),
      bodyTa,
      h('div', { className: 'zs-prompt-modal-foot' },
        footMetaEl,
        h('span', { textContent: 'Ctrl+Enter — save · Esc — cancel' })
      )
    );

    const backdrop = h('div', {
      className: 'zs-prompt-modal-backdrop',
      onClick: closeModal,
    }, modal);

    if (isSnip) Z.uiState.editingSnippetId = draftItem.id;
    else Z.uiState.editingPromptId = draftItem.id;
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
    requestAnimationFrame(() => (isNewSnip ? titleIn : bodyTa).focus());
  }

  function openPromptEditorModal(p) {
    openNamedTextEditorModal(p, { kind: 'prompt' });
  }

  function openSnippetEditorModal(sn, isNew = false) {
    openNamedTextEditorModal(sn, { kind: 'snippet', isNew });
  }

  const TEXT_EXT_RE = /\.(?:txt|md|markdown|json|jsonc|jsonl|js|mjs|cjs|jsx|ts|tsx|py|pyw|java|kt|kts|scala|groovy|gradle|c|h|cc|cpp|cxx|hpp|hh|cs|go|rs|rb|php|swift|lua|r|sql|sh|bash|zsh|ps1|bat|cmd|html|htm|css|scss|sass|less|svg|xml|yaml|yml|toml|ini|cfg|conf|env|properties|log|csv|tsv|gitignore|dockerfile|makefile|user\.js)$/i;
  const TEXT_MIME_SET = new Set([
    'application/json', 'application/ld+json', 'application/javascript', 'application/x-javascript',
    'application/typescript', 'application/xml', 'application/yaml', 'application/x-yaml',
    'application/x-sh', 'application/sql', 'application/toml', 'application/csv',
    'application/vnd.google-apps.script',
  ]);

  async function deleteChatInteractive(c, skipConfirm = false) {
    const store = Z.db?.store;
    if (!c || !store) return false;
    const isOnly = store.chats.length <= 1;
    if (!skipConfirm) {
      const ok = await Z.confirm({
        title: isOnly ? 'Clear chat?' : 'Delete chat?',
        message: isOnly
          ? `"${c.title || 'Untitled'}" is the only chat. Clear all messages in it?`
          : `Permanently delete chat "${c.title || 'Untitled'}"?`,
        confirmLabel: isOnly ? 'Clear' : 'Delete',
        danger: true,
      });
      if (!ok) return false;
    }

    if (Z.rpc?.isChatGenerating?.(c.id)) Z.rpc.stopGeneration(c.id);
    if (isOnly) {
      c.title = 'New chat';
      c.updatedAt = Date.now();
      c.messageCount = 0;
      c.previewText = '';
      c.previewRole = '';
      store.bodies.set(c.id, []);
      await Z.db.setChatDraft?.(c.id, '', true);
      await Z.db.setDraftAttachments?.(c.id, [], true);
      loadedDraftChatId = null;
      await Z.db.markChatDirty(c.id, true);
      renderAll();
    } else {
      const idx = store.chats.findIndex(x => x.id === c.id);
      if (idx >= 0) store.chats.splice(idx, 1);
      await Z.db.deleteChatRecord(c.id);
      if (store.prefs.activeChatId === c.id) {
        let nextId = store.chats[0]?.id;
        for (const alt of store.chats) {
          if (!Z.db.hasRemoteClaimSync?.(alt.id) && await Z.db.acquireChatLock?.(alt.id)) {
            nextId = alt.id;
            break;
          }
        }
        if (nextId) {
          store.prefs.activeChatId = nextId;
          Z.db.syncActivePromptFromChat?.(store.chats.find(x => x.id === nextId));
          Z.db.markPrefsDirty(true);
          await Z.db.loadChatBody(nextId);
        }
      }
      renderAll();
    }
    return true;
  }

  async function deletePromptInteractive(p, skipConfirm = false) {
    const store = Z.db?.store;
    if (!p || !store) return false;
    if (!skipConfirm) {
      const ok = await Z.confirm({
        title: 'Delete prompt?',
        message: `Are you sure you want to delete "${p.title || 'Untitled'}"?`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return false;
    }
    const idx = store.prompts.findIndex(x => x.id === p.id);
    if (idx >= 0) store.prompts.splice(idx, 1);
    await Z.db.deletePromptRecord(p.id);
    for (const ch of store.chats) {
      if (ch.systemPromptId === p.id) {
        ch.systemPromptId = null;
        Z.db.markChatDirty(ch.id);
      }
    }
    if (store.prefs.activeSystemId === p.id || store.prefs.lastSystemPromptId === p.id) {
      if (store.prefs.activeSystemId === p.id) store.prefs.activeSystemId = null;
      if (store.prefs.lastSystemPromptId === p.id) store.prefs.lastSystemPromptId = null;
      Z.db.markPrefsDirty(true);
    }
    renderPromptsList();
    Z.tokens?.scheduleTokenRefresh?.(true);
    return true;
  }

  const AUDIO_EXT_MIME_MAP = {
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    weba: 'audio/webm',
    webm: 'audio/webm',
    aiff: 'audio/aiff',
    aif: 'audio/aiff',
    wma: 'audio/x-ms-wma',
  };

  function resolveAudioMimeType(name, rawMime) {
    const clean = String(rawMime || '').toLowerCase().split(';')[0].trim();
    if (clean === 'audio/mp3' || clean === 'audio/x-mp3') return 'audio/mpeg';
    if (clean === 'audio/x-flac') return 'audio/flac';
    if (clean === 'audio/x-wav' || clean === 'audio/wave') return 'audio/wav';
    if (clean && clean !== 'application/octet-stream') return clean;
    const m = String(name || '').trim().match(/\.([a-z0-9]{2,5})$/i);
    if (m && AUDIO_EXT_MIME_MAP[m[1].toLowerCase()]) return AUDIO_EXT_MIME_MAP[m[1].toLowerCase()];
    return 'audio/mpeg';
  }

  function isTextFileObj(file) {
    if (!file) return false;
    const mime = String(file.type || '').toLowerCase().split(';')[0].trim();
    if (mime.startsWith('image/') || mime.startsWith('video/') || mime.startsWith('audio/') || mime === 'application/pdf') return false;
    if (mime.startsWith('text/') || TEXT_MIME_SET.has(mime)) return true;
    return TEXT_EXT_RE.test(String(file.name || ''));
  }

  function formatStorageBytes(bytes) {
    const n = Math.max(0, Number(bytes) || 0);
    if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }

  async function resolveAttachmentBlob(att) {
    if (!att) return null;
    if (att.blob) return att.blob;
    if (att.kind === 'text') {
      return new Blob([String(att.text ?? '')], { type: att.mimeType || 'text/plain;charset=utf-8' });
    }
    if (att.mediaId) {
      const rec = await Z.db?.getMediaRecord?.(att.mediaId);
      if (rec?.blob) return rec.blob;
    }
    if (att.driveId && Z.rpc?.downloadDriveBlob) {
      Z.io?.showToast?.(`Downloading "${att.name || 'file'}" (${formatStorageBytes(att.size)}) from Google Drive...`, 4500);
      try {
        const blob = await Z.rpc.downloadDriveBlob(att.driveId);
        if (blob) return blob;
      } catch (_) {}
    }
    return null;
  }

  async function downloadAttachmentObj(att) {
    if (!att) return;
    if (att.mediaId && Number(att.size) > 5 * 1024 * 1024) {
      Z.io?.showToast?.(`Preparing download (${formatStorageBytes(att.size)})...`, 1800);
    }
    const blob = await resolveAttachmentBlob(att);
    if (!blob) {
      Z.io?.showToast?.('File data is no longer stored locally or on Drive');
      return;
    }
    Z.dom.triggerBlobDownload?.(blob, att.name || 'attachment');
  }

  async function openImageLightbox(att) {
    if (!att) return;

    const host = document.getElementById('__zero_root') || document.body;
    if (!host) return;
    document.querySelector('.zs-lightbox-backdrop')?.remove();

    const isPdf = att.kind === 'pdf';
    const isVideo = att.kind === 'video';
    const isAudio = att.kind === 'audio';
    let src = '';
    if (isPdf) {
      src = att.coverUrl || (await Z.pdf?.ensurePdfCoverUrl?.(att)) || '';
    } else {
      src = att.previewUrl || (att.mediaId ? Z.db?.getCachedMediaUrl?.(att.mediaId) : '');
      if (!src && att.mediaId) src = await Z.db?.ensureMediaUrl?.(att.mediaId);
      if (!src && att.driveId && Z.rpc?.downloadDriveBlob) {
        const noun = isVideo ? 'video' : (isAudio ? 'audio' : 'image');
        Z.io?.showToast?.(`Loading ${noun} from Drive...`);
        try {
          const blob = await Z.rpc.downloadDriveBlob(att.driveId);
          if (blob) {
            const rec = await Z.db.saveMediaBlob({ sha256: att.sha256, blob, mimeType: blob.type || att.mimeType, name: att.name, kind: isVideo ? 'video' : (isAudio ? 'audio' : 'image') });
            if (rec) {
              att.mediaId = rec.id;
              src = await Z.db.ensureMediaUrl(rec.id);
            }
          }
        } catch (_) {}
      }
    }
    if (!src) {
      if (isPdf) downloadAttachmentObj(att);
      else Z.io?.showToast?.(`${isVideo ? 'Video' : (isAudio ? 'Audio' : 'Image')} preview unavailable`);
      return;
    }

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    const rightBtns = [
      h('button', { type: 'button', className: 'zs-pill-btn', onClick: () => downloadAttachmentObj(att) }, makeSvg(ICONS.download, 14), 'Download'),
      h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Close', onClick: close }),
    ];
    const bar = h('div', { className: 'zs-lightbox-bar', onClick: (e) => e.stopPropagation() },
      h('div', { style: 'display:flex; align-items:center; gap:8px; min-width:0;' },
        h('span', { style: 'overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:500;', textContent: `${att.name || (isPdf ? 'PDF' : (isVideo ? 'Video' : (isAudio ? 'Audio' : 'Image')))}${isPdf && att.pageCount ? ` (${att.pageCount} pages · Page 1 preview)` : ''}` }),
        h('span', { className: 'zs-src-badge ' + (att.driveId ? 'is-drive' : 'is-local'), textContent: att.driveId ? 'Drive' : 'Local' })
      ),
      h('div', { style: 'display:inline-flex; gap:6px; flex-shrink:0;' }, ...rightBtns)
    );
    let mediaEl;
    if (isAudio) {
      mediaEl = h('audio', {
        className: 'zs-lightbox-audio',
        src,
        controls: true,
        autoplay: true,
        onClick: (e) => e.stopPropagation(),
      });
    } else if (isVideo) {
      mediaEl = h('video', {
        className: 'zs-lightbox-img',
        src,
        controls: true,
        autoplay: true,
        playsinline: true,
        onClick: (e) => e.stopPropagation(),
      });
    } else {
      mediaEl = h('img', { className: 'zs-lightbox-img', src, alt: att.name || 'Preview', onClick: (e) => e.stopPropagation() });
    }
    const backdrop = h('div', { className: 'zs-lightbox-backdrop', onClick: close }, bar, mediaEl);
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
  }

  function openTextAttachmentModal(att, opts = {}) {
    if (!att || att.kind !== 'text') return;
    const host = document.getElementById('__zero_root') || document.body;
    if (!host) return;
    document.querySelector('.zs-prompt-modal-backdrop')?.remove();

    const nameIn = h('input', {
      className: 'zs-prompt-modal-title-in',
      value: att.name || 'file.txt',
      placeholder: 'File name...',
    });
    const bodyTa = h('textarea', {
      className: 'zs-prompt-modal-ta',
      value: att.text || '',
      placeholder: 'File text content...',
    });

    const closeModal = () => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const saveAndClose = async () => {
      att.name = nameIn.value.trim() || att.name || 'file.txt';
      att.text = bodyTa.value;
      att.size = new Blob([att.text]).size;
      delete att.tokenExact;
      delete att.tokenCount;
      await opts.onSave?.(att);
      Z.tokens?.scheduleTokenRefresh?.(true);
      closeModal();
    };
    const onKey = (e) => {
      if (document.querySelector('.zs-confirm-backdrop')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        saveAndClose();
      }
    };

    const modal = h('div', { className: 'zs-prompt-modal', onClick: (e) => e.stopPropagation() },
      h('div', { className: 'zs-prompt-modal-head' },
        nameIn,
        h('button', { type: 'button', className: 'zs-pill-btn', onClick: () => downloadAttachmentObj({ ...att, name: nameIn.value.trim() || att.name, text: bodyTa.value }) }, makeSvg(ICONS.download, 14), 'Download'),
        h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Cancel', onClick: closeModal }),
        h('button', { type: 'button', className: 'zs-pill-btn primary', textContent: 'Save', onClick: saveAndClose })
      ),
      bodyTa,
      h('div', { className: 'zs-prompt-modal-foot' },
        h('span', { textContent: `${(att.text || '').length.toLocaleString('en-US')} chars` }),
        h('span', { textContent: 'Ctrl+Enter — save · Esc — cancel' })
      )
    );
    const backdrop = h('div', { className: 'zs-prompt-modal-backdrop', onClick: closeModal }, modal);
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
    requestAnimationFrame(() => bodyTa.focus());
  }

  async function openStorageManagerModal() {
    const host = document.getElementById('__zero_root') || document.body;
    if (!host) return;
    document.querySelector('.zs-dbm-backdrop')?.remove();

    let activeFilter = 'all';
    let sortBy = 'size'; // 'size' | 'date'
    let sortDir = 'desc'; // 'desc' | 'asc'
    let overview = null;

    const fmtDateShort = (ts) => {
      if (!ts) return '';
      const d = new Date(Number(ts) || ts);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    };

    const sortRows = (rows, getTs) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      return [...(rows || [])].sort((a, b) => {
        if (sortBy === 'date') {
          const dt = ((Number(getTs(a)) || 0) - (Number(getTs(b)) || 0)) * dir;
          if (dt !== 0) return dt;
          return ((a.size || 0) - (b.size || 0)) * dir;
        }
        const ds = ((a.size || 0) - (b.size || 0)) * dir;
        if (ds !== 0) return ds;
        return ((Number(getTs(a)) || 0) - (Number(getTs(b)) || 0)) * dir;
      });
    };

    let activeThumbObserver = null;
    const disposeThumbObserver = () => {
      if (activeThumbObserver) {
        try { activeThumbObserver.disconnect(); } catch (_) {}
        activeThumbObserver = null;
      }
    };

    const closeModal = () => {
      disposeThumbObserver();
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const onKey = (e) => {
      if (document.querySelector('.zs-confirm-backdrop:not(.zs-dbm-backdrop)') || document.querySelector('.zs-prompt-modal-backdrop')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
      }
    };

    const fmtPct = (part, total) => {
      if (!total || total <= 0) return '0%';
      const pct = Math.max(0, Math.min(100, (part / total) * 100));
      if (pct === 0) return '0%';
      if (pct < 0.01) return '<0.01%';
      if (pct < 1) return `${pct.toFixed(2)}%`;
      return `${pct.toFixed(1)}%`;
    };

    const modal = h('div', { className: 'zs-dbm-modal', onClick: (e) => e.stopPropagation() });
    const backdrop = h('div', { className: 'zs-confirm-backdrop zs-dbm-backdrop', onClick: closeModal }, modal);

    const renderFromOverview = () => {
      const store = Z.db?.store;
      if (!overview || !store || !backdrop.isConnected) return;

      const orphanRows = overview.rows.filter(r => r.usedBy.length === 0);
      const orphanBytes = orphanRows.reduce((s, r) => s + (r.size || 0), 0);
      const filteredMedia = sortRows(overview.rows.filter((r) => {
        if (activeFilter === 'images') return r.kind === 'image';
        if (activeFilter === 'videos') return r.kind === 'video' || r.kind === 'audio';
        if (activeFilter === 'pdfs') return r.kind === 'pdf';
        if (activeFilter === 'unused') return r.usedBy.length === 0;
        return true;
      }), r => r.createdAt);

      const confirmDeleteIds = async (ids, label) => {
        if (!ids.length) return;
        const ok = await Z.confirm({
          title: `Delete ${ids.length} local file(s)?`,
          message: `Remove ${label} from local IndexedDB? Chat messages stay intact (cleared media shows a placeholder unless backed up on Drive).`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        await Z.db.deleteMediaRecords(ids);
        renderChatMessages();
        Z.tokens?.scheduleTokenRefresh?.(true);
        await refreshView(true);
      };

      const makeFilterTab = (id, text) => h('button', {
        type: 'button',
        className: 'zs-studio-tab' + (activeFilter === id ? ' active' : ''),
        textContent: text,
        onClick: () => { activeFilter = id; renderFromOverview(); },
      });

      const diskUsageBytes = overview.browserUsageBytes || overview.zeroTotalBytes;
      const quotaBytes = overview.quotaBytes || 0;
      const usedQuotaPct = quotaBytes > 0 ? fmtPct(diskUsageBytes, quotaBytes) : '—';
      const freeQuotaPct = quotaBytes > 0 ? `${Math.max(0, 100 - (diskUsageBytes / quotaBytes) * 100).toFixed(2)}%` : '—';

      const segDefs = [
        { label: 'Chats', bytes: overview.chatTextBytes, color: '#8ab4f8' },
        { label: 'Images', bytes: overview.imagesBytes, color: '#81c995' },
        { label: 'Videos/Audio', bytes: (overview.videosBytes || 0) + (overview.audiosBytes || 0), color: '#78d9ec' },
        { label: 'PDFs', bytes: overview.pdfsBytes, color: '#f28b82' },
        { label: 'Prompts', bytes: overview.promptsBytes, color: '#fdd663' },
        { label: 'Token cache & prefs', bytes: overview.tokCacheBytes + overview.otherKvBytes, color: '#a8c7fa' },
        { label: 'AI Studio site & IDB overhead', bytes: overview.originOtherBytes, color: '#5f6368' },
      ];
      const breakdownTotal = Math.max(1, segDefs.reduce((s, x) => s + Math.max(0, Number(x.bytes) || 0), 0));
      const totalRef = breakdownTotal;

      disposeThumbObserver();
      const listEl = h('div', { className: 'zs-dbm-list' });
      const pendingThumbs = [];
      if (typeof IntersectionObserver === 'function') {
        activeThumbObserver = new IntersectionObserver((entries) => {
          for (const ent of entries) {
            if (!ent.isIntersecting) continue;
            const loadFn = ent.target.__zsLoadThumb;
            activeThumbObserver?.unobserve(ent.target);
            if (loadFn) {
              ent.target.__zsLoadThumb = null;
              loadFn();
            }
          }
        }, { root: listEl, rootMargin: '220px 0px' });
      }
      const makeLazyThumbBox = ({ initialSrc = '', ensureSrc = null, fallbackIcon, onClick = null }) => {
        const box = h('div', {
          className: 'zs-dbm-thumb',
          ...(onClick ? { style: 'cursor:pointer;', onClick } : {}),
        });
        const setImgSrc = (url) => {
          if (!url || !box.isConnected) return;
          const im = h('img', {
            src: url,
            alt: '',
            width: '46',
            height: '46',
            decoding: 'async',
            loading: 'lazy',
            onError: (e) => { try { e.currentTarget.replaceWith(fallbackIcon()); } catch (_) {} },
          });
          box.replaceChildren(im);
        };
        if (initialSrc) {
          box.appendChild(h('img', {
            src: initialSrc,
            alt: '',
            width: '46',
            height: '46',
            decoding: 'async',
            loading: 'lazy',
            onError: (e) => { try { e.currentTarget.replaceWith(fallbackIcon()); } catch (_) {} },
          }));
        } else {
          box.appendChild(fallbackIcon());
          if (typeof ensureSrc === 'function') {
            let started = false;
            const triggerLoad = () => {
              if (started || !box.isConnected) return;
              started = true;
              ensureSrc().then((url) => {
                if (url) setImgSrc(url);
              }).catch(() => {});
            };
            box.__zsLoadThumb = triggerLoad;
            pendingThumbs.push(box);
          }
        }
        return box;
      };
      const addEmpty = (msg) => {
        listEl.appendChild(h('div', {
          style: 'padding:28px; text-align:center; color:var(--ais-muted, #9aa0a6); font-size:13px;',
          textContent: msg,
        }));
      };

      if (activeFilter === 'chats') {
        const chatRows = sortRows(overview.chatRows || [], c => c.updatedAt);
        if (!chatRows.length) addEmpty('No local chats found.');
        for (const c of chatRows) {
          const chatObj = store.chats.find(x => x.id === c.id);
          const pctStr = fmtPct(c.size, totalRef);
          const metaParts = [`${formatStorageBytes(c.size)} (${pctStr})`, `${c.messageCount} msgs`];
          if (c.attachmentCount > 0) metaParts.push(`${c.attachmentCount} attachment(s)`);
          const dtStr = fmtDateShort(c.updatedAt);
          if (dtStr) metaParts.push(dtStr);
          if (c.active) metaParts.push('Active');
          listEl.appendChild(h('div', { className: 'zs-dbm-row' },
            h('div', { className: 'zs-dbm-thumb' }, makeSvg(ICONS.spark, 18)),
            h('div', { className: 'zs-dbm-meta' },
              h('div', { className: 'zs-dbm-name', textContent: c.title }),
              h('div', { className: 'zs-dbm-sub', textContent: metaParts.join(' · ') })
            ),
            h('div', { className: 'zs-dbm-row-acts' },
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                onClick: async () => { await Z.db.selectChat(c.id); closeModal(); },
                textContent: 'Open',
              }),
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                style: 'color:#f28b82; border-color:rgba(242,139,130,0.35);',
                title: 'Delete chat',
                onClick: async () => {
                  if (chatObj && await deleteChatInteractive(chatObj)) await refreshView(true);
                },
              }, makeSvg(ICONS.trash, 14))
            )
          ));
        }
      } else if (activeFilter === 'prompts') {
        const promptRows = sortRows(overview.promptRows || [], p => p.updatedAt);
        if (!promptRows.length) addEmpty('No local system prompts found.');
        for (const pr of promptRows) {
          const pObj = store.prompts.find(x => x.id === pr.id);
          const pctStr = fmtPct(pr.size, totalRef);
          const dtStr = fmtDateShort(pr.updatedAt);
          listEl.appendChild(h('div', { className: 'zs-dbm-row' },
            h('div', { className: 'zs-dbm-thumb' }, makeSvg(ICONS.tune, 18)),
            h('div', { className: 'zs-dbm-meta' },
              h('div', { className: 'zs-dbm-name', textContent: `${pr.title}${pr.active ? ' · Active' : ''} · ${formatStorageBytes(pr.size)} (${pctStr})` }),
              h('div', { className: 'zs-dbm-sub', textContent: `${pr.charCount.toLocaleString('en-US')} chars${dtStr ? ` · ${dtStr}` : ''}${pr.snippet ? ` — ${pr.snippet}` : ''}` })
            ),
            h('div', { className: 'zs-dbm-row-acts' },
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                onClick: () => {
                  Z.db.setChatSystemPrompt?.(pr.active ? null : pr.id);
                  renderPromptsList();
                  Z.tokens?.scheduleTokenRefresh?.(true);
                  refreshView(true);
                },
                textContent: pr.active ? 'Unuse' : 'Use',
              }),
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                title: 'Edit prompt',
                onClick: () => { if (pObj) { closeModal(); openPromptEditorModal(pObj); } },
              }, makeSvg(ICONS.edit, 14)),
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                style: 'color:#f28b82; border-color:rgba(242,139,130,0.35);',
                title: 'Delete prompt',
                onClick: async () => {
                  if (pObj && await deletePromptInteractive(pObj)) await refreshView(true);
                },
              }, makeSvg(ICONS.trash, 14))
            )
          ));
        }
      } else {
        if (!filteredMedia.length) {
          addEmpty('No cached media files in this category.');
        } else {
          for (const r of filteredMedia) {
            const openMedia = () => openImageLightbox({ kind: r.kind, mediaId: r.id, sha256: r.sha256, name: r.name, mimeType: r.mimeType, size: r.size, coverUrl: r.kind === 'pdf' ? (r.thumbUrl || r.objectUrl || '') : '', pageCount: r.pageCount, driveId: r.inDrive ? (Z.db.getDriveEntry(r.sha256)?.driveId || '') : '' });
            const thumbEl = (r.kind === 'video' || r.kind === 'audio')
              ? h('div', { className: 'zs-dbm-thumb', style: 'cursor:pointer;', onClick: openMedia }, makeSvg(r.kind === 'audio' ? ICONS.audio : ICONS.video, 22))
              : makeLazyThumbBox({
                  initialSrc: r.thumbUrl || (r.kind === 'pdf' ? r.objectUrl : ''),
                  ensureSrc: (r.kind === 'image' && Z.db.ensureMediaThumbUrl) ? () => Z.db.ensureMediaThumbUrl(r.id) : null,
                  fallbackIcon: () => makeSvg(r.kind === 'pdf' ? ICONS.pdf : ICONS.image, 22),
                  onClick: openMedia,
                });
            const usedStr = r.usedBy.length
              ? `Used in ${r.usedBy.length} chat(s): ${r.usedBy.slice(0, 3).map(u => u.title).join(', ')}`
              : 'Unused (not referenced in any chat)';
            const dtStr = fmtDateShort(r.createdAt);
            const subLine = dtStr ? `${usedStr} · ${dtStr}` : usedStr;
            const pctStr = fmtPct(r.size, totalRef);
            const acts = [
              h('button', {
                type: 'button',
                className: 'zs-small-btn',
                title: 'Download file',
                onClick: () => downloadAttachmentObj({ kind: r.kind, mediaId: r.id, sha256: r.sha256, name: r.name, mimeType: r.mimeType, size: r.size }),
              }, makeSvg(ICONS.download, 14)),
            ];
            acts.push(h('button', {
              type: 'button',
              className: 'zs-small-btn',
              style: 'color:#f28b82; border-color:rgba(242,139,130,0.35);',
              title: 'Delete local media blob (keeps chat text)',
              onClick: () => confirmDeleteIds([r.id], `"${r.name}" (${formatStorageBytes(r.size)})`),
            }, makeSvg(ICONS.trash, 14)));

            listEl.appendChild(h('div', { className: 'zs-dbm-row' },
              thumbEl,
              h('div', { className: 'zs-dbm-meta' },
                h('div', { style: 'display:flex; align-items:center; gap:6px; min-width:0;' },
                  h('span', { className: 'zs-dbm-name', textContent: `${r.name} · ${formatStorageBytes(r.size)} (${pctStr})${r.pageCount ? ` · ${r.pageCount}p` : ''}` }),
                  h('span', { className: 'zs-src-badge ' + (r.inDrive ? 'is-drive' : 'is-local'), textContent: r.inDrive ? 'Local + Drive' : 'Local' })
                ),
                h('div', { className: 'zs-dbm-sub', style: r.usedBy.length ? '' : 'color:#fdd663;', textContent: subLine })
              ),
              h('div', { className: 'zs-dbm-row-acts' }, ...acts)
            ));
          }
        }
      }

      const makeSortBtn = (field, label) => {
        const isAct = sortBy === field;
        const arrow = isAct ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '';
        return h('button', {
          type: 'button',
          className: 'zs-small-btn zs-dbm-sort-btn' + (isAct ? ' active' : ''),
          title: `Sort by ${label.toLowerCase()} (click to reverse)`,
          textContent: `${label}${arrow}`,
          onClick: () => {
            if (sortBy === field) sortDir = sortDir === 'desc' ? 'asc' : 'desc';
            else {
              sortBy = field;
              sortDir = 'desc';
            }
            renderFromOverview();
          },
        });
      };

      const barSegs = segDefs.filter(s => s.bytes > 0).map(s => h('div', {
        className: 'zs-dbm-seg',
        style: `width:${((s.bytes / totalRef) * 100).toFixed(2)}%; background:${s.color};`,
        title: `${s.label}: ${formatStorageBytes(s.bytes)} (${fmtPct(s.bytes, totalRef)})`,
      }));
      const legItems = segDefs.filter(s => s.bytes > 0).map(s => h('span', { className: 'zs-dbm-leg-item' },
        h('span', { className: 'zs-dbm-leg-dot', style: `background:${s.color};` }),
        h('span', { textContent: `${s.label}: ${formatStorageBytes(s.bytes)} (${fmtPct(s.bytes, totalRef)})` })
      ));

      modal.replaceChildren(
        h('div', { className: 'zs-dbm-head' },
          h('div', { style: 'display:flex; align-items:center; gap:8px;' },
            makeSvg(ICONS.db, 18),
            h('strong', { textContent: 'IndexedDB Storage Manager', style: 'font-size:15px;' })
          ),
          h('button', { type: 'button', className: 'zs-icon-btn', onClick: closeModal }, makeSvg(ICONS.close, 16))
        ),
        h('div', { className: 'zs-dbm-summary' },
          h('div', { className: 'zs-dbm-stat' },
            h('span', { className: 'zs-dbm-stat-val', textContent: `${overview.chatCount} (${formatStorageBytes(overview.chatTextBytes)})` }),
            h('span', { className: 'zs-dbm-stat-lbl', textContent: `Chats (${fmtPct(overview.chatTextBytes, totalRef)})` })
          ),
          h('div', { className: 'zs-dbm-stat' },
            h('span', { className: 'zs-dbm-stat-val', textContent: `${overview.imagesCount} (${formatStorageBytes(overview.imagesBytes)})` }),
            h('span', { className: 'zs-dbm-stat-lbl', textContent: `Local images (${fmtPct(overview.imagesBytes, totalRef)})` })
          ),
          h('div', { className: 'zs-dbm-stat' },
            h('span', { className: 'zs-dbm-stat-val', textContent: `${(overview.videosCount || 0) + (overview.audiosCount || 0)} (${formatStorageBytes((overview.videosBytes || 0) + (overview.audiosBytes || 0))})` }),
            h('span', { className: 'zs-dbm-stat-lbl', textContent: `Videos / Audio (${fmtPct((overview.videosBytes || 0) + (overview.audiosBytes || 0), totalRef)})` })
          ),
          h('div', { className: 'zs-dbm-stat' },
            h('span', { className: 'zs-dbm-stat-val', textContent: `${overview.pdfsCount} (${formatStorageBytes(overview.pdfsBytes)})` }),
            h('span', { className: 'zs-dbm-stat-lbl', textContent: `Local PDFs (${fmtPct(overview.pdfsBytes, totalRef)})` })
          )
        ),
        h('div', { className: 'zs-dbm-quota-wrap' },
          h('div', { className: 'zs-dbm-quota-head' },
            h('span', {
              style: 'font-weight:500;',
              textContent: quotaBytes > 0
                ? `Quota: ${formatStorageBytes(diskUsageBytes)} / ${formatStorageBytes(quotaBytes)} (${usedQuotaPct} used · ${freeQuotaPct} free)`
                : `Origin usage: ${formatStorageBytes(diskUsageBytes)}`,
            }),
            h('span', {
              style: 'color:var(--ais-muted, #9aa0a6); font-size:11px;',
              textContent: overview.originOtherBytes > 0
                ? `Remake Studio: ${formatStorageBytes(overview.zeroTotalBytes)} · AI Studio / IDB overhead: ${formatStorageBytes(overview.originOtherBytes)}`
                : `Remake data: ${formatStorageBytes(overview.zeroTotalBytes)} · Browser disk (compressed): ${formatStorageBytes(diskUsageBytes)}`,
            })
          ),
          h('div', { className: 'zs-dbm-bar' }, ...barSegs),
          h('div', { className: 'zs-dbm-legend' }, ...legItems)
        ),
        h('div', { className: 'zs-dbm-actions' },
          h('div', { className: 'zs-dbm-tabs' },
            makeFilterTab('all', `Media (${overview.rows.length})`),
            makeFilterTab('images', `Images (${overview.imagesCount})`),
            makeFilterTab('videos', `Vid/Aud (${(overview.videosCount || 0) + (overview.audiosCount || 0)})`),
            makeFilterTab('pdfs', `PDFs (${overview.pdfsCount})`),
            makeFilterTab('unused', `Unused (${orphanRows.length})`),
            makeFilterTab('chats', `Chats (${overview.chatCount})`),
            makeFilterTab('prompts', `Prompts (${overview.promptsCount})`)
          ),
          h('div', { style: 'display:flex; gap:6px; flex-wrap:wrap; align-items:center;' },
            h('div', { className: 'zs-dbm-sort-grp' },
              makeSortBtn('size', 'Weight'),
              makeSortBtn('date', 'Date')
            ),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: overview.pdfsCount === 0,
              onClick: () => confirmDeleteIds(overview.rows.filter(r => r.kind === 'pdf').map(r => r.id), `all ${overview.pdfsCount} PDF(s) (${formatStorageBytes(overview.pdfsBytes)})`),
              textContent: 'Clear PDFs',
            }),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: overview.imagesCount === 0,
              onClick: () => confirmDeleteIds(overview.rows.filter(r => r.kind === 'image').map(r => r.id), `all ${overview.imagesCount} image(s) (${formatStorageBytes(overview.imagesBytes)})`),
              textContent: 'Clear images',
            }),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: ((overview.videosCount || 0) + (overview.audiosCount || 0)) === 0,
              onClick: () => confirmDeleteIds(overview.rows.filter(r => r.kind === 'video' || r.kind === 'audio').map(r => r.id), `all ${(overview.videosCount || 0) + (overview.audiosCount || 0)} video/audio file(s) (${formatStorageBytes((overview.videosBytes || 0) + (overview.audiosBytes || 0))})`),
              textContent: 'Clear vid/aud',
            }),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: orphanRows.length === 0,
              onClick: () => confirmDeleteIds(orphanRows.map(r => r.id), `${orphanRows.length} unused file(s) (${formatStorageBytes(orphanBytes)})`),
              textContent: 'Clean unused',
            }),
            h('button', {
              type: 'button',
              className: 'zs-small-btn',
              disabled: overview.tokCacheBytes === 0,
              title: 'Clear cached exact token entries (recalculated on demand)',
              onClick: async () => {
                await Z.db.clearTokenCache?.();
                Z.io?.showToast?.('Token cache cleared');
                await refreshView(true);
              },
              textContent: 'Clear cache',
            })
          )
        ),
        listEl
      );
      if (activeThumbObserver && pendingThumbs.length) {
        for (const boxEl of pendingThumbs) activeThumbObserver.observe(boxEl);
      } else if (pendingThumbs.length) {
        for (const boxEl of pendingThumbs.slice(0, 12)) boxEl.__zsLoadThumb?.();
      }
    };

    const refreshView = async (force = false) => {
      if (force || !overview) {
        overview = await Z.db?.getStorageOverview?.();
      }
      renderFromOverview();
    };

    modal.replaceChildren(
      h('div', { className: 'zs-dbm-head' },
        h('div', { style: 'display:flex; align-items:center; gap:8px;' },
          makeSvg(ICONS.db, 18),
          h('strong', { textContent: 'IndexedDB Storage Manager', style: 'font-size:15px;' })
        ),
        h('button', { type: 'button', className: 'zs-icon-btn', onClick: closeModal }, makeSvg(ICONS.close, 16))
      ),
      h('div', {
        style: 'padding:36px 18px; text-align:center; color:var(--ais-muted, #9aa0a6); font-size:13px;',
        textContent: 'Loading local storage breakdown...',
      })
    );
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
    await refreshView();
  }

  function openDriveSplitSettingsModal() {
    const host = document.getElementById('__zero_root') || document.body;
    const prefs = Z.db?.store?.prefs;
    if (!host || !prefs) return;
    document.querySelector('.zs-dsplit-backdrop')?.remove();

    const maxPagesCap = Z.pdf?.PDF_MAX_PAGES_PER_PART || 900;
    const closeModal = () => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const clampInt = (v, min, max, fallback) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    };

    const tokChk = h('input', { type: 'checkbox', checked: Boolean(prefs.driveSplitUseTok) });
    const tokInp = h('input', {
      type: 'number',
      className: 'zs-dsplit-inp',
      min: 2000,
      max: 1000000,
      step: 1000,
      value: String(clampInt(prefs.driveSplitMaxTok, 2000, 1000000, 100000)),
    });
    const pagesChk = h('input', { type: 'checkbox', checked: prefs.driveSplitUsePages !== false });
    const pagesInp = h('input', {
      type: 'number',
      className: 'zs-dsplit-inp',
      min: 1,
      max: maxPagesCap,
      step: 10,
      value: String(clampInt(prefs.driveSplitMaxPages, 1, maxPagesCap, maxPagesCap)),
    });
    const mbChk = h('input', { type: 'checkbox', checked: prefs.driveSplitUseMb !== false });
    const mbInp = h('input', {
      type: 'number',
      className: 'zs-dsplit-inp',
      min: 1,
      max: 48,
      step: 1,
      value: String(clampInt(prefs.driveSplitMaxMb, 1, 48, 48)),
    });
    const effBox = h('div', { className: 'zs-dsplit-eff' });

    const refreshPreview = () => {
      tokInp.disabled = !tokChk.checked;
      pagesInp.disabled = !pagesChk.checked;
      mbInp.disabled = !mbChk.checked;
      const mid = prefs.modelId || '';
      const mr = Z.rpc?.getDefaultMediaResolutionForModel?.(mid) || 3;
      const perPage = mr === 3 ? 1120 : 560;
      let effPages = maxPagesCap;
      let effMb = 48;
      if (pagesChk.checked) {
        effPages = Math.min(effPages, clampInt(pagesInp.value, 1, maxPagesCap, maxPagesCap));
      }
      if (tokChk.checked) {
        const t = clampInt(tokInp.value, perPage + 1, 1000000, 100000);
        effPages = Math.min(effPages, Math.max(1, Math.floor((t - 1) / perPage)));
      }
      if (mbChk.checked) {
        effMb = Math.min(effMb, clampInt(mbInp.value, 1, 48, 48));
      }
      const maxTokReal = (effPages * perPage) + 1;
      effBox.textContent = `Effective Drive split: <= ${effPages}p (~${maxTokReal.toLocaleString('en-US')} tok @ ${perPage} tok/p) · <= ${effMb} MB per part`;
    };

      const drivePdfChk = h('input', { type: 'checkbox', checked: prefs.driveUploadPdf !== false });
      const driveVidChk = h('input', { type: 'checkbox', checked: prefs.driveUploadVideo === true });
      const driveImgChk = h('input', { type: 'checkbox', checked: prefs.driveUploadImage === true });
      const driveAudChk = h('input', { type: 'checkbox', checked: prefs.driveUploadAudio === true });

      const saveAndClose = () => {
        prefs.driveUploadPdf = Boolean(drivePdfChk.checked);
        prefs.driveUploadVideo = Boolean(driveVidChk.checked);
        prefs.driveUploadImage = Boolean(driveImgChk.checked);
        prefs.driveUploadAudio = Boolean(driveAudChk.checked);
        prefs.driveSplitUseTok = Boolean(tokChk.checked);
        prefs.driveSplitMaxTok = clampInt(tokInp.value, 2000, 1000000, 100000);
        prefs.driveSplitUsePages = Boolean(pagesChk.checked);
        prefs.driveSplitMaxPages = clampInt(pagesInp.value, 1, maxPagesCap, maxPagesCap);
        prefs.driveSplitUseMb = Boolean(mbChk.checked);
        prefs.driveSplitMaxMb = clampInt(mbInp.value, 1, 48, 48);
        Z.db.markPrefsDirty(true);
        syncToolsUi();
        closeModal();
      };

      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeModal();
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (e.target?.tagName === 'INPUT' && e.target.type !== 'checkbox'))) {
          e.preventDefault();
          e.stopPropagation();
          saveAndClose();
        }
      };

      [tokChk, pagesChk, mbChk].forEach(c => c.addEventListener('change', refreshPreview));
      [tokInp, pagesInp, mbInp].forEach(i => i.addEventListener('input', refreshPreview));
      refreshPreview();

      const makeRow = (chk, title, hint, inp) => h('div', { className: 'zs-dsplit-row' },
        h('label', { className: 'zs-dsplit-chk' },
          chk,
          h('span', { className: 'zs-tool-meta' },
            h('span', { className: 'zs-tool-name', textContent: title }),
            h('span', { className: 'zs-tool-sub', style: 'white-space:normal;', textContent: hint })
          )
        ),
        inp
      );

      const makeTypeChk = (chk, title) => h('label', { className: 'zs-dsplit-type-chk' }, chk, h('span', { textContent: title }));

      const box = h('div', { className: 'zs-confirm-box', style: 'width: min(480px, 100%);', onClick: (e) => e.stopPropagation() },
        h('div', { className: 'zs-confirm-title', textContent: 'Google Drive sync & PDF split settings' }),
        h('div', {
          className: 'zs-confirm-msg',
          textContent: 'Unchecked types stay strictly in Local IndexedDB (up to ~25 MB inline).',
        }),
        h('div', { className: 'zs-dsplit-subhead', textContent: 'Auto-upload to Drive when "Upload to Drive" is ON:' }),
        h('div', { className: 'zs-dsplit-types-grid' },
          makeTypeChk(drivePdfChk, 'PDF documents'),
          makeTypeChk(driveVidChk, 'Uploaded videos'),
          makeTypeChk(driveImgChk, 'Uploaded images'),
          makeTypeChk(driveAudChk, 'Uploaded audio')
        ),
        h('div', { className: 'zs-dsplit-subhead', textContent: 'PDF split limits (smallest checked limit wins):' }),
        h('div', { className: 'zs-dsplit-list' },
          makeRow(tokChk, 'Max tokens per part', 'Converted to max pages via active resolution (1120 High / 560 Medium tok/p)', tokInp),
          makeRow(pagesChk, 'Max pages per part', `Pages per PDF file (1–${maxPagesCap})`, pagesInp),
          makeRow(mbChk, 'Max file size (MB)', 'Size limit per Drive part (1–48 MB)', mbInp)
        ),
        effBox,
        h('div', { className: 'zs-confirm-actions' },
          h('button', {
            type: 'button',
            className: 'zs-pill-btn',
            textContent: 'Reset',
            onClick: () => {
              drivePdfChk.checked = true;
              driveVidChk.checked = false;
              driveImgChk.checked = false;
              driveAudChk.checked = false;
              tokChk.checked = false;
              tokInp.value = '100000';
              pagesChk.checked = true;
              pagesInp.value = String(maxPagesCap);
              mbChk.checked = true;
              mbInp.value = '48';
              refreshPreview();
            },
          }),
          h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Cancel', onClick: closeModal }),
          h('button', { type: 'button', className: 'zs-pill-btn primary', textContent: 'Save', onClick: saveAndClose })
        )
      );
    const backdrop = h('div', { className: 'zs-confirm-backdrop zs-dsplit-backdrop', onClick: closeModal }, box);
    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);
  }

  async function openOpticalPdfModal(initialChatId = null) {
    const opt = Z.pdf?.optical;
    const host = document.getElementById('__zero_root') || document.body;
    if (!opt || !host) return;
    await Z.db.initDb();
    document.querySelector('.zs-opdf-backdrop')?.remove();

    const opState = {
      view: initialChatId ? 'workspace' : 'picker',
      pickerFilter: '',
      sourceChatId: initialChatId || '',
      rawSource: '',
      parsed: { title: 'Optical PDF', systemPrompt: '', turns: [] },
      fromChat: false,
      hasChatHidden: false,
      activePreset: null,
      hCount: 2,
      kCount: 2,
      canvases: [],
      pageUrls: [],
      previewPage: 0,
      pdfResult: null,
      buildSeq: 0,
      buildTimer: 0,
    };

    const backdrop = h('div', { className: 'zs-opdf-backdrop' });
    const modal = h('div', { className: 'zs-opdf-modal', role: 'dialog', 'aria-label': 'Optical Chat-to-PDF' });
    modal.addEventListener('click', (e) => e.stopPropagation());
    backdrop.appendChild(modal);

    const fileInput = h('input', {
      type: 'file',
      accept: '.md,.txt,.json,.log',
      style: 'display:none;',
    });
    modal.appendChild(fileInput);

    let subBackdrop = null;
    const closeSubModal = () => {
      if (subBackdrop) {
        subBackdrop.remove();
        subBackdrop = null;
      }
    };
    const closeModal = () => {
      clearTimeout(opState.buildTimer);
      closeSubModal();
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (subBackdrop) closeSubModal();
        else closeModal();
      }
    };
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    const openSubModal = ({ title, value, readOnly, buttons }) => {
      closeSubModal();
      const ta = h('textarea', { className: 'zs-prompt-modal-ta', readOnly: Boolean(readOnly) });
      ta.value = String(value || '');
      const actBtns = (buttons || []).map(cfg => h('button', {
        type: 'button',
        className: 'zs-opdf-btn is-sm' + (cfg.primary ? ' is-primary' : ''),
        textContent: cfg.label,
        onClick: () => cfg.onClick?.(ta.value),
      }));
      const box = h('div', { className: 'zs-prompt-modal', style: 'width: min(760px, 94vw);', onClick: (e) => e.stopPropagation() },
        h('div', { className: 'zs-prompt-modal-head' },
          h('strong', { style: 'margin-right:auto; font-size:14px;', textContent: title }),
          ...actBtns
        ),
        ta
      );
      subBackdrop = h('div', { className: 'zs-confirm-backdrop', onClick: closeSubModal }, box);
      host.appendChild(subBackdrop);
      return ta;
    };

    const copySilent = async (txt) => {
      try {
        await navigator.clipboard.writeText(String(txt || ''));
        return true;
      } catch (_) {
        try {
          const ta = h('textarea', { style: 'position:fixed;left:-9999px;top:0;opacity:0;' });
          ta.value = String(txt || '');
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand('copy');
          ta.remove();
          return ok;
        } catch (__) {
          return false;
        }
      }
    };

    const loadExternalText = (rawTxt, toastMsg = '') => {
      opState.view = 'workspace';
      opState.sourceChatId = '';
      opState.rawSource = String(rawTxt || '');
      opState.parsed = opt.parseSource(opState.rawSource);
      opState.fromChat = false;
      opState.hasChatHidden = false;
      applyStrategy(opState.parsed.turns.length >= 2 ? 'hk' : 'all_pdf');
      if (toastMsg) Z.io?.showToast?.(toastMsg);
    };

    fileInput.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (f) loadExternalText(await f.text(), `Loaded ${f.name}`);
      e.target.value = '';
    });

    const handlePasteClick = async () => {
      try {
        const txt = await navigator.clipboard.readText();
        if (!txt.trim()) {
          Z.io?.showToast?.('Clipboard is empty');
          return;
        }
        loadExternalText(txt, 'Pasted from clipboard');
      } catch (_) {
        const ta = openSubModal({
          title: 'Paste chat text',
          value: '',
          readOnly: false,
          buttons: [
            { label: 'Cancel', onClick: closeSubModal },
            { label: 'Load', primary: true, onClick: (v) => { loadExternalText(v, 'Loaded'); closeSubModal(); } },
          ],
        });
        requestAnimationFrame(() => ta?.focus());
      }
    };

    const loadChatIntoOptical = async (chatId) => {
      const data = await opt.extractChatForOptical(chatId);
      if (!data) {
        Z.io?.showToast?.('Chat not found');
        return;
      }
      opState.view = 'workspace';
      opState.sourceChatId = data.chatId;
      opState.rawSource = data.rawMd || '';
      opState.parsed = { title: data.title, systemPrompt: data.systemPrompt, turns: data.turns };
      opState.fromChat = true;
      opState.hasChatHidden = data.turns.some(t => t.chatHidden);
      applyStrategy(opState.hasChatHidden ? 'hidden' : 'hk');
    };

    // UI elements refreshed during builds
    let renderCurrentView = () => {};

    const rebuildPdf = async () => {
      const seq = ++opState.buildSeq;
      const pdfTurns = opState.parsed.turns.filter(t => t.mode === 'pdf');
      if (!pdfTurns.length) {
        opState.pdfResult = null;
        opState.canvases = [];
        opState.pageUrls = [];
        opState.previewPage = 0;
        if (opState.view === 'workspace') renderFooterAndPreview();
        return;
      }
      const { canvases } = opt.renderCanvases(pdfTurns);
      if (seq !== opState.buildSeq || !backdrop.isConnected) return;
      opState.canvases = canvases;
      opState.pageUrls = canvases.map(c => c.toDataURL('image/png'));
      opState.previewPage = Math.max(0, Math.min(canvases.length - 1, opState.previewPage));
      if (opState.view === 'workspace') renderFooterAndPreview();

      const pdfRes = await opt.buildGrayFlatePdf(canvases, 'chat_compressed.pdf');
      if (seq !== opState.buildSeq || !backdrop.isConnected || !pdfRes) return;
      opState.pdfResult = pdfRes;
      if (opState.view === 'workspace') renderFooterAndPreview();
    };

    const scheduleRebuild = (delay = 30) => {
      clearTimeout(opState.buildTimer);
      opState.buildTimer = setTimeout(() => {
        rebuildPdf().catch(err => Z.io?.showToast?.(`Optical PDF error: ${err?.message || err}`));
      }, delay);
    };

    const applyStrategy = (strategy) => {
      const turns = opState.parsed.turns;
      const hVal = Math.max(0, Math.min(turns.length, Number(opState.hCount) || 0));
      const kVal = Math.max(0, Math.min(turns.length, Number(opState.kCount) || 0));
      const tailStart = Math.max(0, turns.length - kVal);
      for (let i = 0; i < turns.length; i++) {
        if (strategy === 'all_pdf') turns[i].mode = 'pdf';
        else if (strategy === 'tail_only') turns[i].mode = i >= tailStart ? 'shield' : 'pdf';
        else if (strategy === 'hidden') turns[i].mode = turns[i].chatHidden ? 'pdf' : 'shield';
        else turns[i].mode = (i < hVal || i >= tailStart) ? 'shield' : 'pdf';
      }
      opState.activePreset = strategy;
      opState.previewPage = 0;
      renderCurrentView();
      scheduleRebuild(15);
    };

    let statsEl = null;
    let previewTitleEl = null;
    let previewImgSlot = null;
    let prevPageBtn = null;
    let nextPageBtn = null;
    let dlPdfBtn = null;
    let attachPdfBtn = null;
    let fastChatBtn = null;

    function renderFooterAndPreview() {
      const pdfTurns = opState.parsed.turns.filter(t => t.mode === 'pdf');
      const shieldTurns = opState.parsed.turns.filter(t => t.mode === 'shield');
      const pagesCount = opState.canvases.length || 0;
      const cfg = opt.CFG;
      const estTok = pagesCount ? (pagesCount * cfg.perPageTokens + cfg.overheadTokens) : 0;
      const bytes = opState.pdfResult?.bytes || 0;
      const sizeStr = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${Math.round(bytes / 1024)} KB`;

      if (statsEl) {
        statsEl.replaceChildren(
          'PDF turns: ', h('b', { textContent: String(pdfTurns.length) }),
          ' · Shield turns: ', h('b', { className: 'hl-good', textContent: String(shieldTurns.length) }),
          ' · Pages: ', h('b', { className: 'hl-accent', textContent: String(pagesCount) }),
          ' · PDF (High): ', h('b', { className: 'hl-good', textContent: `${estTok.toLocaleString('en-US')} tok` }),
          ' · Size: ', h('b', { textContent: bytes ? sizeStr : (pagesCount ? 'Building...' : '0 KB') })
        );
      }
      if (dlPdfBtn) dlPdfBtn.disabled = !opState.pdfResult;
      if (attachPdfBtn) attachPdfBtn.disabled = !opState.pdfResult;
      if (fastChatBtn) fastChatBtn.disabled = !opState.pdfResult;

      if (previewImgSlot) {
        if (opState.pageUrls.length) {
          const idx = Math.max(0, Math.min(opState.pageUrls.length - 1, opState.previewPage));
          opState.previewPage = idx;
          previewImgSlot.replaceChildren(h('img', { src: opState.pageUrls[idx], alt: `Optical PDF Page ${idx + 1}` }));
          if (previewTitleEl) previewTitleEl.textContent = `Page ${idx + 1} / ${opState.pageUrls.length} (1024×1024 Gray)`;
          if (prevPageBtn) prevPageBtn.disabled = idx <= 0;
          if (nextPageBtn) nextPageBtn.disabled = idx >= opState.pageUrls.length - 1;
        } else {
          previewImgSlot.replaceChildren(h('div', { style: 'color:var(--ais-muted, #9aa0a6); font-size:12.5px;', textContent: 'Select turns for PDF mode to render preview' }));
          if (previewTitleEl) previewTitleEl.textContent = 'Preview (0 pages)';
          if (prevPageBtn) prevPageBtn.disabled = true;
          if (nextPageBtn) nextPageBtn.disabled = true;
        }
      }
    }

    const createPdfAttachmentObj = async (pdfRes) => {
      const fname = `chat_${pdfRes.pages}p_${Math.round(pdfRes.bytes / 1024)}kb.pdf`;
      const file = new File([pdfRes.blob], fname, { type: 'application/pdf' });
      const sha256 = await Z.db.computeSha256Hex(file);
      const att = {
        id: uid('att'),
        kind: 'pdf',
        name: fname,
        mimeType: 'application/pdf',
        size: file.size,
        sha256,
        pageCount: pdfRes.pages,
      };
      if (opState.pageUrls[0]) att.coverUrl = opState.pageUrls[0];
      const useDrive = Boolean(Z.db.store.prefs.uploadMediaToDrive);
      const existingDrive = Z.db.getDriveEntry?.(sha256);
      if (useDrive && existingDrive?.driveId) {
        att.driveId = existingDrive.driveId;
      }
      if (!useDrive || !att.driveId) {
        const rec = await Z.db.saveMediaBlob({ sha256, blob: file, mimeType: 'application/pdf', name: fname, kind: 'pdf', pageCount: pdfRes.pages, coverUrl: att.coverUrl || '' });
        if (rec) att.mediaId = rec.id;
      }
      if (useDrive && !att.driveId && Z.rpc?.uploadBlobToDrive) {
        try {
          const res = await Z.rpc.uploadBlobToDrive({ blob: file, name: fname, mimeType: 'application/pdf', sha256 });
          if (res?.driveId) att.driveId = res.driveId;
        } catch (_) {}
      }
      return att;
    };

    const renderPickerView = () => {
      Z.db.warmAllChatBodies?.();
      const activeId = Z.db.store.prefs.activeChatId;
      const listBox = h('div', { className: 'zs-opdf-picker-list' });
      const searchIn = h('input', {
        className: 'zs-input',
        placeholder: 'Search local chats by title or content...',
        value: opState.pickerFilter,
      });

      const fillChats = () => {
        const q = String(opState.pickerFilter || '').trim().toLowerCase();
        const chats = (Z.db.store.chats || []).filter(c => {
          if (!q) return true;
          const t = String(c.title || '').toLowerCase();
          const p = String(c.previewText || '').toLowerCase();
          return t.includes(q) || p.includes(q);
        });
        if (!chats.length) {
          listBox.replaceChildren(h('div', { style: 'padding:28px; text-align:center; color:var(--ais-muted, #9aa0a6);', textContent: 'No matching local chats. You can still Paste or open a .md/.txt file above.' }));
          return;
        }
        listBox.replaceChildren(...chats.map(c => {
          const isAct = c.id === activeId;
          const cnt = c.messageCount ?? Z.db.store.bodies.get(c.id)?.length ?? 0;
          const dateStr = c.updatedAt ? new Date(c.updatedAt).toLocaleDateString() : '';
          return h('button', {
            type: 'button',
            className: 'zs-opdf-chat-card' + (isAct ? ' is-active' : ''),
            onClick: () => loadChatIntoOptical(c.id),
          },
            h('div', { className: 'zs-opdf-chat-meta' },
              h('div', { className: 'zs-opdf-chat-name', textContent: c.title || 'Untitled' }),
              h('div', { className: 'zs-opdf-chat-prev', textContent: c.previewText || '(Empty chat)' })
            ),
            h('div', { className: 'zs-opdf-chat-stats' },
              isAct ? h('span', { className: 'zs-badge', textContent: 'Active' }) : null,
              h('span', { textContent: `${cnt} turns` }),
              dateStr ? h('span', { style: 'opacity:0.7; font-weight:400;', textContent: dateStr }) : null
            )
          );
        }));
      };
      searchIn.addEventListener('input', (e) => {
        opState.pickerFilter = e.target.value;
        fillChats();
      });
      fillChats();

      const topbar = h('div', { className: 'zs-opdf-topbar' },
        h('div', { className: 'zs-opdf-title-wrap' },
          makeSvg(ICONS.pdf, 18),
          h('span', { className: 'zs-opdf-title', textContent: 'Optical PDF Studio — Select a chat to compress' })
        ),
        h('div', { className: 'zs-opdf-acts' },
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', textContent: '📋 Paste Text', onClick: handlePasteClick }),
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', textContent: '📂 Open File', onClick: () => fileInput.click() }),
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', onClick: closeModal }, makeSvg(ICONS.close, 14), 'Close')
        )
      );
      const pane = h('div', { className: 'zs-opdf-pane', style: 'flex:1 1 auto;' }, searchIn, listBox);
      modal.replaceChildren(topbar, pane, fileInput);
      requestAnimationFrame(() => searchIn.focus());
    };

    const renderWorkspaceView = () => {
      const topbar = h('div', { className: 'zs-opdf-topbar' },
        h('div', { className: 'zs-opdf-title-wrap' },
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn is-sm',
            textContent: '← Switch chat',
            onClick: () => {
              clearTimeout(opState.buildTimer);
              opState.view = 'picker';
              renderCurrentView();
            },
          }),
          makeSvg(ICONS.pdf, 17),
          h('span', { className: 'zs-opdf-title', textContent: `Optical PDF · ${opState.parsed.title || 'Chat'}` })
        ),
        h('div', { className: 'zs-opdf-acts' },
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', textContent: '📋 Paste', onClick: handlePasteClick }),
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', textContent: '📂 File', onClick: () => fileInput.click() }),
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn is-sm',
            textContent: '👁 Source',
            onClick: () => openSubModal({
              title: 'Source Chat Text',
              value: opState.rawSource,
              readOnly: false,
              buttons: [
                { label: 'Close', onClick: closeSubModal },
                { label: 'Apply', primary: true, onClick: (v) => { loadExternalText(v, 'Updated source'); closeSubModal(); } },
              ],
            }),
          }),
          h('button', { type: 'button', className: 'zs-opdf-btn is-sm', onClick: closeModal }, makeSvg(ICONS.close, 14))
        )
      );

      const hInp = h('input', { type: 'number', min: 0, max: 50, value: String(opState.hCount) });
      const kInp = h('input', { type: 'number', min: 0, max: 50, value: String(opState.kCount) });
      hInp.addEventListener('change', () => { opState.hCount = Number(hInp.value) || 0; applyStrategy('hk'); });
      kInp.addEventListener('change', () => { opState.kCount = Number(kInp.value) || 0; applyStrategy(opState.activePreset === 'tail_only' ? 'tail_only' : 'hk'); });

      const toolbar = h('div', { className: 'zs-opdf-toolbar' },
        h('button', { type: 'button', className: 'zs-opdf-btn is-sm' + (opState.activePreset === 'hk' ? ' is-active' : ''), textContent: '🛡 H+K', title: 'Keep first H and last K turns live under Shield, compress middle to PDF', onClick: () => applyStrategy('hk') }),
        h('button', { type: 'button', className: 'zs-opdf-btn is-sm' + (opState.activePreset === 'all_pdf' ? ' is-active' : ''), textContent: '📄 All PDF', title: 'Compress all turns into PDF', onClick: () => applyStrategy('all_pdf') }),
        h('button', { type: 'button', className: 'zs-opdf-btn is-sm' + (opState.activePreset === 'tail_only' ? ' is-active' : ''), textContent: '🛡 Tail K', title: 'Keep only last K turns live', onClick: () => applyStrategy('tail_only') }),
        h('button', {
          type: 'button',
          className: 'zs-opdf-btn is-sm' + (opState.activePreset === 'hidden' ? ' is-active' : ''),
          textContent: '👁 Hidden',
          disabled: !opState.fromChat || !opState.hasChatHidden,
          title: (!opState.fromChat || !opState.hasChatHidden) ? 'No eye-hidden turns in selected chat' : 'Put eye-hidden turns into PDF, visible turns under Shield',
          onClick: () => applyStrategy('hidden'),
        }),
        h('div', { className: 'zs-opdf-hk' },
          h('label', null, 'H:', hInp),
          h('label', null, 'K:', kInp)
        )
      );

      const turnsList = h('div', { className: 'zs-opdf-list' });
      if (!opState.parsed.turns.length) {
        turnsList.appendChild(h('div', { style: 'padding:28px; text-align:center; color:var(--ais-muted, #9aa0a6);', textContent: 'No turns found. Switch chat, paste text, or open a file.' }));
      } else {
        for (const t of opState.parsed.turns) {
          const cleanOne = String(t.text || '').replace(/\s+/g, ' ').trim();
          const roleLbl = `#${t.id} ${t.role === 'user' ? 'User' : (t.role === 'model' ? 'Model' : 'Doc')}`;
          const roleCls = t.role === 'user' ? 'is-user' : (t.role === 'model' ? 'is-model' : 'is-doc');
          const modeCtrls = h('div', { className: 'zs-opdf-modes' },
            ...[
              ['pdf', 'PDF', 'Compress into Optical PDF', 'm-pdf'],
              ['shield', 'Shield', 'Keep live under Shield in Fast Chat / .md', 'm-shield'],
              ['skip', 'Skip', 'Exclude turn completely', 'm-skip'],
            ].map(([mKey, label, tip, cls]) => h('button', {
              type: 'button',
              className: `zs-opdf-mode-btn ${cls}${t.mode === mKey ? ' active' : ''}`,
              title: tip,
              textContent: label,
              onClick: () => {
                t.mode = mKey;
                opState.activePreset = null;
                renderCurrentView();
                scheduleRebuild(15);
              },
            }))
          );
          turnsList.appendChild(h('div', { className: `zs-opdf-row state-${t.mode}` },
            h('span', { className: `zs-opdf-role ${roleCls}`, textContent: roleLbl }),
            h('div', { className: 'zs-opdf-snip', title: cleanOne.slice(0, 500) },
              cleanOne.slice(0, 84) + (cleanOne.length > 84 ? '…' : ''),
              h('small', { textContent: `(${t.text.length})` })
            ),
            modeCtrls
          ));
        }
      }

      const leftPane = h('div', { className: 'zs-opdf-pane' }, toolbar, turnsList);

      previewTitleEl = h('span', { textContent: 'Preview' });
      prevPageBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn is-sm',
        textContent: '◀',
        onClick: () => { opState.previewPage = Math.max(0, opState.previewPage - 1); renderFooterAndPreview(); },
      });
      nextPageBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn is-sm',
        textContent: '▶',
        onClick: () => { opState.previewPage = Math.min(Math.max(0, opState.pageUrls.length - 1), opState.previewPage + 1); renderFooterAndPreview(); },
      });
      previewImgSlot = h('div', { className: 'zs-opdf-canvas-wrap' });
      const rightPane = h('div', { className: 'zs-opdf-pane zs-opdf-preview-pane' },
        h('div', { className: 'zs-opdf-preview-head' },
          previewTitleEl,
          h('div', { style: 'display:inline-flex; gap:4px;' }, prevPageBtn, nextPageBtn)
        ),
        previewImgSlot
      );

      statsEl = h('div', { className: 'zs-opdf-stats' });
      dlPdfBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn is-primary',
        textContent: '⬇ Download PDF',
        title: 'Download complete Optical PDF (never split)',
        onClick: () => {
          if (!opState.pdfResult) return;
          const fname = `chat_${opState.pdfResult.pages}p_${Math.round(opState.pdfResult.bytes / 1024)}kb.pdf`;
          Z.dom.triggerBlobDownload(opState.pdfResult.blob, fname);
          Z.io?.showToast?.(`PDF saved (${opState.pdfResult.pages} p., ${(opState.pdfResult.bytes / 1024).toFixed(0)} KB)`);
        },
      });
      attachPdfBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn',
        textContent: '📎 Attach to chat',
        title: 'Save Optical PDF and append it with context hint as a User turn to the target/active chat',
        onClick: async () => {
          if (!opState.pdfResult) return;
          const pdfTurns = opState.parsed.turns.filter(t => t.mode === 'pdf');
          const targetCid = opState.sourceChatId || Z.db.store.prefs.activeChatId;
          if (!targetCid) return;
          attachPdfBtn.disabled = true;
          attachPdfBtn.textContent = 'Attaching...';
          try {
            const att = await createPdfAttachmentObj(opState.pdfResult);
            const hint = opt.buildAttachPrompt(pdfTurns, opState.pdfResult.pages);
            await copySilent(hint);
            const msgs = await Z.db.loadChatBody(targetCid);
            msgs.push({
              id: uid('msg'),
              role: 'user',
              text: hint,
              timestamp: Date.now(),
              attachments: [att],
            });
            const chatMeta = Z.db.store.chats.find(c => c.id === targetCid);
            if (chatMeta) {
              chatMeta.messageCount = msgs.length;
              chatMeta.updatedAt = Date.now();
              chatMeta.previewText = hint.slice(0, 120);
              chatMeta.previewRole = 'user';
            }
            Z.db.markChatDirty(targetCid, true);
            await Z.db.selectChat(targetCid);
            closeModal();
            Z.tokens?.scheduleTokenRefresh?.(true);
            Z.io?.showToast?.(`Attached Optical PDF (${opState.pdfResult.pages} p.) to chat`, 3600);
          } catch (err) {
            Z.io?.showToast?.(`Attach failed: ${err?.message || err}`);
            attachPdfBtn.disabled = false;
            attachPdfBtn.textContent = '📎 Attach to chat';
          }
        },
      });
      fastChatBtn = h('button', {
        type: 'button',
        className: 'zs-opdf-btn',
        textContent: '⚡ Fast Chat',
        title: 'Create a new compressed chat with the Optical PDF + Shield turns already imported',
        onClick: async () => {
          if (!opState.pdfResult) return;
          const pdfTurns = opState.parsed.turns.filter(t => t.mode === 'pdf');
          const shieldTurns = opState.parsed.turns.filter(t => t.mode === 'shield');
          fastChatBtn.disabled = true;
          fastChatBtn.textContent = 'Creating...';
          try {
            const att = await createPdfAttachmentObj(opState.pdfResult);
            const hint = opt.buildContextHint(pdfTurns, opState.pdfResult.pages);
            const now = Date.now();
            const newCid = uid('chat');
            const newTitle = `${opState.parsed.title || 'Chat'} (Optical PDF)`;
            const newMsgs = [];
            let ts = now;
            if (shieldTurns.length === 0) {
              newMsgs.push({ id: uid('msg'), role: 'user', text: hint, timestamp: ts++, attachments: [att] });
            } else {
              let attachedDone = false;
              for (const t of shieldTurns) {
                const role = t.role === 'model' ? 'model' : 'user';
                if (!attachedDone && role === 'model') {
                  newMsgs.push({ id: uid('msg'), role: 'user', text: hint, timestamp: ts++, attachments: [att] });
                  attachedDone = true;
                }
                const cloneAtts = t.origAttachments?.map(a => ({ ...a, id: uid('att') })) || [];
                let body = String(t.origText ?? t.text ?? '').trimEnd();
                const msg = { id: uid('msg'), role, text: body, timestamp: ts++ };
                if (!attachedDone && role === 'user') {
                  msg.text = body ? `${hint}\n\n${body}` : hint;
                  cloneAtts.unshift(att);
                  attachedDone = true;
                }
                if (cloneAtts.length) msg.attachments = cloneAtts;
                newMsgs.push(msg);
              }
            }
            const store = Z.db.store;
            const srcChat = opState.sourceChatId ? store.chats.find(c => c.id === opState.sourceChatId) : null;
            const lastM = newMsgs[newMsgs.length - 1];
            store.chats.unshift({
              id: newCid,
              title: newTitle,
              sortOrder: now,
              updatedAt: now,
              messageCount: newMsgs.length,
              previewText: String(lastM?.text || '').slice(0, 120),
              previewRole: lastM?.role || 'user',
              systemPromptId: srcChat?.systemPromptId ?? null,
            });
            store.bodies.set(newCid, newMsgs);
            Z.db.markChatDirty(newCid, true);
            await Z.db.selectChat(newCid);
            renderChatsList();
            closeModal();
            Z.tokens?.scheduleTokenRefresh?.(true);
            Z.io?.showToast?.(`Created Fast Chat with Optical PDF (${opState.pdfResult.pages} p.)`, 3600);
          } catch (err) {
            Z.io?.showToast?.(`Fast Chat failed: ${err?.message || err}`);
            fastChatBtn.disabled = false;
            fastChatBtn.textContent = '⚡ Fast Chat';
          }
        },
      });

      const getMdOut = () => opt.buildShieldMd(opState.parsed, opState.pdfResult ? opState.pdfResult.pages : opState.canvases.length);
      const footer = h('div', { className: 'zs-opdf-footer' },
        statsEl,
        h('div', { className: 'zs-opdf-actions' },
          dlPdfBtn,
          attachPdfBtn,
          fastChatBtn,
          h('span', { className: 'zs-opdf-spacer' }),
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn is-good',
            textContent: '📋 Copy .md',
            onClick: async () => {
              await copySilent(getMdOut());
              Z.io?.showToast?.('Copied Fast Chat .md');
            },
          }),
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn',
            textContent: '⬇ .md',
            onClick: () => {
              Z.dom.triggerBlobDownload(new Blob([getMdOut()], { type: 'text/markdown;charset=utf-8' }), 'shield_import_fastchat.md');
              Z.io?.showToast?.('Saved shield_import_fastchat.md');
            },
          }),
          h('button', {
            type: 'button',
            className: 'zs-opdf-btn',
            textContent: '👁 .md',
            onClick: () => {
              const out = getMdOut();
              openSubModal({
                title: 'Fast Chat Output (.md)',
                value: out,
                readOnly: true,
                buttons: [
                  { label: '⬇ .md', onClick: () => { Z.dom.triggerBlobDownload(new Blob([out], { type: 'text/markdown;charset=utf-8' }), 'shield_import_fastchat.md'); Z.io?.showToast?.('Saved shield_import_fastchat.md'); } },
                  { label: '📋 Copy', primary: true, onClick: async () => { await copySilent(out); Z.io?.showToast?.('Copied'); } },
                  { label: 'Close', onClick: closeSubModal },
                ],
              });
            },
          })
        )
      );

      modal.replaceChildren(
        topbar,
        h('div', { className: 'zs-opdf-body' }, leftPane, rightPane),
        footer,
        fileInput
      );
      renderFooterAndPreview();
    };

    renderCurrentView = () => {
      if (opState.view === 'picker') renderPickerView();
      else renderWorkspaceView();
    };

    document.addEventListener('keydown', onKey, true);
    host.appendChild(backdrop);

    if (initialChatId) await loadChatIntoOptical(initialChatId);
    else renderCurrentView();
  }

  function renderComposerAttachments() {
    const tray = uiRefs?.attTray;
    if (!tray || !Z.db?.store?.ready) return;
    const cid = Z.db.store.prefs.activeChatId;
    const list = cid ? (Z.db.getDraftAttachments?.(cid) || []) : [];
    if (!list.length) {
      tray.style.display = 'none';
      tray.replaceChildren();
      return;
    }
    tray.style.display = 'flex';
    const prevScrollLeft = tray.scrollLeft;
    const modelId = Z.db.store.prefs.modelId || '';
    const cards = list.map((att, idx) => {
      let cardEl = null;
      let eyeBtn = null;
      let trimBtn = null;
      let txtPreviewEl = null;
      let tokBadgeEl = null;
      const removeAtt = (e) => {
        e.stopPropagation();
        const keepScroll = tray.scrollLeft;
        const cur = [...(Z.db.getDraftAttachments?.(cid) || [])];
        cur.splice(idx, 1);
        Z.db.setDraftAttachments?.(cid, cur, true);
        renderComposerAttachments();
        if (tray.isConnected) tray.scrollLeft = keepScroll;
        Z.tokens?.scheduleDraftTokenRefresh?.();
      };
      const toggleAttHidden = (e) => {
        e.stopPropagation();
        const keepScroll = tray.scrollLeft;
        att.hidden = !att.hidden;
        if (cardEl && eyeBtn) {
          const isPdf = att.kind === 'pdf';
          const isVideo = att.kind === 'video';
          const isAudio = att.kind === 'audio';
          const isText = att.kind !== 'image' && !isPdf && !isVideo && !isAudio;
          const noun = isPdf ? 'PDF' : (isVideo ? 'video' : (isAudio ? 'audio' : (isText ? 'file' : 'image')));
          cardEl.classList.toggle('is-ctx-excluded', Boolean(att.hidden));
          cardEl.classList.toggle('is-txt-trimmed', Boolean(att.trimmed && isText && !att.hidden));
          eyeBtn.classList.toggle('is-excluded', Boolean(att.hidden));
          cardEl.title = isText
            ? `Click to view / edit ${att.name} (${formatStorageBytes(att.size)})${att.hidden ? ' · Excluded from context' : ''}`
            : `${att.name} (${formatStorageBytes(att.size)})${att.pageCount ? ` · ${att.pageCount} pages` : ''}${att.hidden ? ' · Excluded from context' : ''}${att.driveId ? ' · Drive synced' : ' · Local'}${att._uploadErr ? `\nDrive err: ${att._uploadErr}` : ''}`;
          eyeBtn.title = att.hidden
            ? `Include ${noun} in AI context`
            : `Exclude ${noun} from AI context`;
          eyeBtn.replaceChildren(makeSvg(att.hidden ? ICONS.eyeOff : ICONS.eye, 12));
          Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), true);
        } else {
          Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), true);
          renderComposerAttachments();
        }
        if (tray.isConnected) tray.scrollLeft = keepScroll;
        Z.tokens?.scheduleDraftTokenRefresh?.();
      };
      const tokInfo = Z.tokens?.getAttachmentTokenInfo?.(att, modelId) || { tokens: att.tokenCount || 0, exact: Boolean(att.tokenExact) };
      const fmtTok = (n) => (Z.tokens?.formatTokCompact ? Z.tokens.formatTokCompact(n) : n);
      const isPdf = att.kind === 'pdf';
      const isVideo = att.kind === 'video';
      const isAudio = att.kind === 'audio';
      const isImg = att.kind === 'image';
      const isText = !isImg && !isPdf && !isVideo && !isAudio;
      const canTrimText = isText && Boolean(
        Z.tokens?.isTextTrimmable
          ? Z.tokens.isTextTrimmable(att.text)
          : (String(att.text || '').replace(/\r\n?/g, '\n').split('\n').length >= 20)
      );
      const isTrimmedText = Boolean(canTrimText && att.trimmed);
      const preTok = tokInfo.exact ? '' : '~';
      const showTrimRatio = !att.hidden && tokInfo.trimmed && (tokInfo.origTokens ?? tokInfo.tokens) > tokInfo.tokens;
      const tokTxt = tokInfo.tokens > 0 ? `${preTok}${fmtTok(tokInfo.tokens)} tok` : '... tok';
      const tokTitle = showTrimRatio
        ? `Trimmed in AI context: ${preTok}${tokInfo.tokens.toLocaleString('en-US')} of ${tokInfo.origTokens.toLocaleString('en-US')} tokens`
        : '';
      const srcCornerPill = h('span', {
        className: 'zs-src-pill-corner ' + (!isText && att._uploading ? 'is-uploading' : (!isText && att.driveId ? 'is-drive' : 'is-local')),
        textContent: !isText && att._uploading ? 'Uploading' : (!isText && att.driveId ? 'Drive' : 'Local'),
      });
      const durStr = isAudio && att.duration ? (Z.dom.formatDurationSec?.(att.duration) || '') : '';
      const cardTitle = isText
        ? `Click to view / edit ${att.name} (${formatStorageBytes(att.size)})${att.hidden ? ' · Excluded from context' : (isTrimmedText ? ' · Middle trimmed in context' : '')}`
        : `${att.name} (${formatStorageBytes(att.size)})${att.pageCount ? ` · ${att.pageCount} pages` : ''}${durStr ? ` · ${durStr}` : ''}${att.hidden ? ' · Excluded from context' : ''}${att.driveId ? ' · Drive synced' : ' · Local'}${att._uploadErr ? `\nDrive err: ${att._uploadErr}` : ''}`;
      cardEl = h('div', {
        className: `zs-att-img-card${isPdf ? ' is-pdf-card' : (isVideo ? ' is-vid-card' : (isAudio ? ' is-aud-card' : (isText ? ' is-txt-card' : '')))}${att.hidden ? ' is-ctx-excluded' : ''}${isTrimmedText && !att.hidden ? ' is-txt-trimmed' : ''}`,
        title: cardTitle,
        onClick: () => {
          if (isText) {
            openTextAttachmentModal(att, {
              onSave: async () => {
                await Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), true);
                renderComposerAttachments();
              },
            });
          } else {
            openImageLightbox(att);
          }
        },
      });
      if (isVideo) {
        const cached = att.mediaId ? Z.db?.getCachedMediaUrl?.(att.mediaId) : '';
        const vidEl = h('video', {
          className: 'zs-att-vid-preview',
          muted: true,
          playsinline: true,
          preload: 'metadata',
        });
        const pillEl = h('span', {
          className: 'zs-pdf-cover-pill is-vid-pill',
          textContent: att.duration ? `VID · ${Z.dom.formatDurationSec?.(att.duration)}` : 'VID',
        });
        vidEl.addEventListener('loadedmetadata', () => {
          if (!att.duration && Number.isFinite(vidEl.duration) && vidEl.duration > 0) {
            att.duration = Math.round(vidEl.duration * 100) / 100;
            if (pillEl.isConnected) {
              pillEl.textContent = `VID · ${Z.dom.formatDurationSec?.(att.duration)}`;
            }
            Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), false);
          }
          try {
            const targetT = Math.min(0.15, (vidEl.duration || 1) * 0.1);
            if (targetT > 0) vidEl.currentTime = targetT;
          } catch (_) {}
        }, { once: true });
        if (cached) {
          vidEl.src = cached;
        } else if (att.mediaId) {
          Z.db?.ensureMediaUrl?.(att.mediaId)?.then((u) => { if (u && vidEl.isConnected) vidEl.src = u; });
        }
        cardEl.appendChild(vidEl);
        cardEl.appendChild(h('span', { className: 'zs-att-vid-play' }, makeSvg(ICONS.video, 16)));
        cardEl.appendChild(pillEl);
      } else if (isAudio) {
        const cached = att.mediaId ? Z.db?.getCachedMediaUrl?.(att.mediaId) : '';
        const audProbe = h('audio', { preload: 'metadata', style: 'display:none;' });
        const ext = String(att.name || '').match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toUpperCase() || '';
        const pillEl = h('span', {
          className: 'zs-pdf-cover-pill is-aud-pill',
          textContent: durStr ? `AUD · ${durStr}` : (ext ? `AUD · ${ext}` : 'AUD'),
        });
        audProbe.addEventListener('loadedmetadata', () => {
          if (!att.duration && Number.isFinite(audProbe.duration) && audProbe.duration > 0) {
            att.duration = Math.round(audProbe.duration * 100) / 100;
            const dLbl = Z.dom.formatDurationSec?.(att.duration) || '';
            if (pillEl.isConnected && dLbl) pillEl.textContent = `AUD · ${dLbl}`;
            Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), false);
          }
        }, { once: true });
        if (cached) {
          audProbe.src = cached;
        } else if (att.mediaId) {
          Z.db?.ensureMediaUrl?.(att.mediaId)?.then((u) => { if (u && audProbe.isConnected) audProbe.src = u; });
        }
        cardEl.appendChild(audProbe);
        cardEl.appendChild(h('div', { className: 'zs-att-aud-stage' },
          h('span', { className: 'zs-att-aud-icon' }, makeSvg(ICONS.audio, 22))
        ));
        cardEl.appendChild(pillEl);
      } else if (isText) {
        const keepLines = isTrimmedText && Z.tokens?.getOmittedLineBounds ? Z.tokens.getOmittedLineBounds(att.text).headKeep : 0;
        txtPreviewEl = h('div', { className: 'zs-att-txt-preview' },
          Z.dom.buildTextPreviewBody(att.text, 3, 600, true, 120, keepLines)
        );
        cardEl.appendChild(txtPreviewEl);
        cardEl.appendChild(h('span', {
          className: 'zs-pdf-cover-pill is-txt-pill',
          textContent: Z.dom.getTextFilePillLabel(att),
        }));
      } else if (isPdf) {
        const slot = h('div', { style: 'width:100%; height:100%; display:flex; align-items:center; justify-content:center;' });
        const renderPdfThumb = (cov) => {
          if (cov) slot.replaceChildren(h('img', { src: cov, alt: att.name }));
          else slot.replaceChildren(h('div', { className: 'zs-att-pdf-fallback' }, makeSvg(ICONS.pdf, 26)));
        };
        renderPdfThumb(att.coverUrl || '');
        if (!att.coverUrl && Z.pdf?.ensurePdfCoverUrl) {
          Z.pdf.ensurePdfCoverUrl(att).then((cov) => {
            if (cov && slot.isConnected) {
              renderPdfThumb(cov);
              Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), false);
            }
          });
        }
        cardEl.appendChild(slot);
        cardEl.appendChild(h('span', {
          className: 'zs-pdf-cover-pill',
          textContent: att.pageCount ? `PDF · ${att.pageCount}p` : 'PDF',
        }));
      } else {
        const cached = att.mediaId ? (Z.db?.getCachedMediaThumbUrl?.(att.mediaId) || Z.db?.getCachedMediaUrl?.(att.mediaId)) : '';
        const imgEl = h('img', { alt: att.name, decoding: 'async' });
        if (cached) {
          imgEl.src = cached;
        } else if (att.mediaId) {
          (Z.db?.ensureMediaThumbUrl?.(att.mediaId) || Z.db?.ensureMediaUrl?.(att.mediaId))?.then((u) => { if (u && imgEl.isConnected) imgEl.src = u; });
        }
        cardEl.appendChild(imgEl);
      }

      const noun = isPdf ? 'PDF' : (isVideo ? 'video' : (isAudio ? 'audio' : (isText ? 'file' : 'image')));
      eyeBtn = h('button', {
        type: 'button',
        className: 'zs-att-mini-btn' + (att.hidden ? ' is-excluded' : ''),
        title: att.hidden
          ? `Include ${noun} in AI context`
          : `Exclude ${noun} from AI context`,
        onClick: toggleAttHidden,
      }, makeSvg(att.hidden ? ICONS.eyeOff : ICONS.eye, 12));
      const topBtns = [eyeBtn];
      if (canTrimText) {
        trimBtn = h('button', {
          type: 'button',
          className: 'zs-att-mini-btn' + (isTrimmedText ? ' is-trimmed' : ''),
          title: isTrimmedText
            ? 'Restore full file in AI context'
            : 'Trim middle from AI context (keep head & tail lines)',
          onClick: (e) => {
            e.stopPropagation();
            att.trimmed = !att.trimmed;
            const trimmedNow = Boolean(canTrimText && att.trimmed);
            const ti = Z.tokens?.getAttachmentTokenInfo?.(att, modelId) || { tokens: att.tokenCount || 0, exact: Boolean(att.tokenExact) };
            const pre = ti.exact ? '' : '~';
            const showTip = !att.hidden && trimmedNow && (ti.origTokens ?? ti.tokens) > ti.tokens;
            cardEl?.classList.toggle('is-txt-trimmed', trimmedNow && !att.hidden);
            trimBtn.classList.toggle('is-trimmed', trimmedNow);
            trimBtn.title = trimmedNow
              ? 'Restore full file in AI context'
              : 'Trim middle from AI context (keep head & tail lines)';
            if (cardEl) {
              cardEl.title = `Click to view / edit ${att.name} (${formatStorageBytes(att.size)})${att.hidden ? ' · Excluded from context' : (trimmedNow ? ' · Middle trimmed in context' : '')}`;
            }
            if (tokBadgeEl) {
              tokBadgeEl.textContent = ti.tokens > 0 ? `${pre}${fmtTok(ti.tokens)} tok` : '... tok';
              tokBadgeEl.title = showTip
                ? `Trimmed in AI context: ${pre}${ti.tokens.toLocaleString('en-US')} of ${ti.origTokens.toLocaleString('en-US')} tokens`
                : '';
            }
            if (txtPreviewEl) {
              const keepNow = trimmedNow && Z.tokens?.getOmittedLineBounds ? Z.tokens.getOmittedLineBounds(att.text).headKeep : 0;
              Z.dom.applyTextPreviewZones?.(txtPreviewEl, keepNow);
            }
            Z.db.setDraftAttachments?.(cid, Z.db.getDraftAttachments(cid), true);
            Z.tokens?.scheduleDraftTokenRefresh?.();
            Z.tokens?.scheduleTokenRefresh?.(true);
          },
        }, makeSvg(ICONS.trimCut || ICONS.eye, 12));
        topBtns.push(trimBtn);
      }
      if (isText || isPdf || isVideo || isAudio) {
        topBtns.push(h('button', {
          type: 'button',
          className: 'zs-att-mini-btn',
          title: isText ? 'Download file' : (isPdf ? 'Download PDF' : (isAudio ? 'Download audio' : 'Download video')),
          onClick: (e) => { e.stopPropagation(); downloadAttachmentObj(att); },
        }, makeSvg(ICONS.download, 12)));
      }
      topBtns.push(h('button', {
        type: 'button',
        className: 'zs-att-mini-btn danger',
        title: 'Remove attachment',
        onClick: removeAtt,
      }, makeSvg(ICONS.close, 12)));

      cardEl.appendChild(srcCornerPill);
      tokBadgeEl = h('span', { className: 'zs-att-tok-badge', 'data-att-id': att.id, textContent: tokTxt, title: tokTitle });
      cardEl.appendChild(h('div', { className: 'zs-att-img-overlay' },
        h('span', { className: 'zs-att-img-name', textContent: !isText && att._uploading ? 'Uploading...' : att.name }),
        tokBadgeEl
      ));
      cardEl.appendChild(h('div', { className: 'zs-att-img-topbtns' }, ...topBtns));
      return cardEl;
    });
    const clearAllBtn = h('button', {
      type: 'button',
      className: 'zs-att-clear-all',
      title: `Clear all attachments (${list.length})`,
      'aria-label': 'Clear all attachments',
      onClick: async (e) => {
        e.stopPropagation();
        await Z.db.setDraftAttachments?.(cid, [], true);
        renderComposerAttachments();
        Z.tokens?.scheduleDraftTokenRefresh?.();
        Z.tokens?.scheduleTokenRefresh?.(true);
        Z.io?.showToast?.('Cleared all attachments');
      },
    }, makeSvg(ICONS.trash, 15));
    tray.replaceChildren(clearAllBtn, ...cards);
    tray.scrollLeft = prevScrollLeft;
  }

  function maybeHandleLargeComposerPaste(clipText) {
    if (typeof clipText !== 'string' || !clipText) return false;
    if (Z.db?.store?.prefs?.autoFileLargePaste === false) return false;
    if (clipText.length <= 25000) return false;
    const cid = Z.db?.store?.prefs?.activeChatId || Z.db?.getActiveChat?.()?.id;
    const existing = new Set((cid ? (Z.db?.getDraftAttachments?.(cid) || []) : []).map(a => a?.name).filter(Boolean));
    let idx = 1;
    while (existing.has(`pasted_${idx}.txt`)) idx++;
    const fname = `pasted_${idx}.txt`;
    const f = new File([clipText], fname, { type: 'text/plain;charset=utf-8' });
    handleComposerFiles([f]);
    Z.io?.showToast?.(`Pasted ${(clipText.length / 1000).toFixed(1)}K chars as ${fname}`);
    return true;
  }

  let composerFilesQueue = Promise.resolve();

  function handleComposerFiles(fileList) {
    const arr = Array.from(fileList || []);
    if (!arr.length) return Promise.resolve(0);
    const queuedCid = Z.db?.store?.prefs?.activeChatId || '';

    const next = composerFilesQueue.catch(() => {}).then(async () => {
      await Z.db.initDb();
      const cid = queuedCid || Z.db.store.prefs.activeChatId;
      if (!cid) return 0;

      const toUploadDrive = Boolean(Z.db.store.prefs.uploadMediaToDrive);
      const drvCfg = toUploadDrive && Z.pdf?.getDriveSplitConfig ? Z.pdf.getDriveSplitConfig() : null;
      const splitMaxPages = drvCfg ? drvCfg.maxPages : (Z.pdf?.PDF_MAX_PAGES_PER_PART || 900);
      const splitMaxBytes = drvCfg ? drvCfg.maxBytes : (Z.pdf?.PDF_MAX_LOCAL_BYTES || (24 * 1024 * 1024));
      const appendedItems = [];

      const preparedQueue = [];
      for (const file of arr) {
        if (!file) continue;
        const mime = String(file.type || '').toLowerCase().split(';')[0].trim();
        const name = String(file.name || '').trim() || (
          mime.startsWith('image/') ? `image_${Date.now()}.png` : (
            mime.startsWith('video/') ? `video_${Date.now()}.mp4` : (
              mime.startsWith('audio/') ? `audio_${Date.now()}.mp3` : 'file.txt'
            )
          )
        );
        const isImg = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name);
        const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(name);
        const isVideo = !mime.startsWith('audio/') && (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|ogv|3gp|mpeg|mpg|flv|wmv)$/i.test(name));
        const isAudio = !isVideo && (mime.startsWith('audio/') || /\.(mp3|flac|wav|ogg|oga|opus|m4a|aac|weba|aiff|aif|wma)$/i.test(name));

        if (isPdf && Z.pdf?.splitPdfFileIfNeedsSplit) {
          if (Number(file.size) > 8 * 1024 * 1024) {
            Z.io?.showToast?.(`Inspecting / splitting "${name}" (${formatStorageBytes(file.size)})...`, 3500);
          }
          try {
            const parts = await Z.pdf.splitPdfFileIfNeedsSplit(file, {
              maxPages: splitMaxPages,
              maxBytes: splitMaxBytes,
            });
            if (parts.some(p => p.wasSplit)) {
              const origP = parts[0]?.origTotalPages || '';
              Z.io?.showToast?.(`Split "${name}"${origP ? ` (${origP}p)` : ''} into ${parts.length} parts (<= ${splitMaxPages}p, <= ${(splitMaxBytes / 1048576).toFixed(0)}MB)`, 4000);
            }
            for (const p of parts) {
              preparedQueue.push({
                file: p.file,
                mime: 'application/pdf',
                name: p.file.name,
                isImg: false,
                isPdf: true,
                isVideo: false,
                isAudio: false,
                pageCount: p.pageCount || 0,
                coverUrl: p.coverUrl || '',
              });
            }
          } catch (err) {
            Z.io?.showToast?.(`Cannot attach "${name}": ${err?.message || 'unsupported PDF'}`, 5500);
          }
        } else {
          preparedQueue.push({ file, mime, name, isImg, isPdf, isVideo, isAudio, pageCount: 0, coverUrl: '' });
        }
      }

      for (const item of preparedQueue) {
        const { file, mime, name, isImg, isPdf, isVideo, isAudio, pageCount, coverUrl } = item;
        if (isImg || isPdf || isVideo || isAudio) {
          const kind = isImg ? 'image' : (isPdf ? 'pdf' : (isVideo ? 'video' : 'audio'));
          const finalMime = isAudio
            ? resolveAudioMimeType(name, mime)
            : (mime || (isImg ? 'image/png' : (isVideo ? 'video/mp4' : 'application/pdf')));
          const useDrive = Boolean(Z.rpc?.shouldUploadAttachmentToDrive
            ? Z.rpc.shouldUploadAttachmentToDrive({ kind })
            : (toUploadDrive && kind === 'pdf'));
          const sha256 = await Z.db.computeSha256Hex(file);
          const att = {
            id: uid('att'),
            kind,
            name,
            mimeType: finalMime,
            size: Number(file.size) || 0,
            sha256,
          };
          if (isPdf && pageCount > 0) att.pageCount = pageCount;
          if (isPdf && coverUrl) att.coverUrl = coverUrl;
          const existingDrive = useDrive ? Z.db.getDriveEntry?.(sha256) : null;
          if (useDrive && existingDrive?.driveId) {
            att.driveId = existingDrive.driveId;
          }
          if (!useDrive || !att.driveId) {
            const savedRec = await Z.db.saveMediaBlob({ sha256, blob: file, mimeType: finalMime, name, kind, pageCount, coverUrl });
            if (savedRec) att.mediaId = savedRec.id;
          }
          if (!useDrive && Number(file.size) > 25 * 1024 * 1024) {
            Z.io?.showToast?.(`"${name}" (${formatStorageBytes(file.size)}) exceeds Google's ~25 MB inline RPC limit — stored locally only.`, 4800);
          }
          if (useDrive && !att.driveId && Z.rpc?.uploadBlobToDrive) {
            att._uploading = true;
            att._uploadPromise = (async () => {
              try {
                const res = await Z.rpc.uploadBlobToDrive({ blob: file, name, mimeType: finalMime, sha256 });
                if (res?.driveId) att.driveId = res.driveId;
              } catch (err) {
                att._uploadErr = String(err?.message || err);
                if (!att.mediaId) {
                  const rec = await Z.db.saveMediaBlob({ sha256, blob: file, mimeType: finalMime, name, kind, pageCount, coverUrl });
                  if (rec) att.mediaId = rec.id;
                }
              } finally {
                delete att._uploading;
                delete att._uploadPromise;
                const liveDraft = Z.db.getDraftAttachments?.(cid) || [];
                if (liveDraft.includes(att)) {
                  await Z.db.setDraftAttachments?.(cid, liveDraft, true);
                }
                if (Z.db?.store?.prefs?.activeChatId === cid) {
                  renderComposerAttachments();
                  Z.tokens?.scheduleTokenRefresh?.(true);
                }
              }
            })();
          }
          appendedItems.push(att);
        } else if (isTextFileObj(file)) {
          const txt = await file.text();
          appendedItems.push({
            id: uid('att'),
            kind: 'text',
            name,
            mimeType: mime || 'text/plain',
            size: Number(file.size) || new Blob([txt]).size,
            text: txt,
          });
        } else {
          Z.io?.showToast?.(`Skipped unsupported file: ${name}`);
        }
      }

      if (appendedItems.length > 0) {
        const latest = [...(Z.db.getDraftAttachments?.(cid) || []), ...appendedItems];
        await Z.db.setDraftAttachments?.(cid, latest, true);
        if (Z.db?.store?.prefs?.activeChatId === cid) {
          renderComposerAttachments();
          Z.tokens?.scheduleTokenRefresh?.(true);
        }
      }
      return appendedItems.length;
    });

    composerFilesQueue = next.catch(() => 0);
    return next;
  }

  function appendMarkedInline(container, text, query) {
    const raw = String(text || '');
    const q = String(query || '').trim();
    if (!q) {
      container.textContent = raw;
      return;
    }
    const lower = raw.toLowerCase();
    const ql = q.toLowerCase();
    const frag = document.createDocumentFragment();
    let pos = 0;
    let idx = lower.indexOf(ql, pos);
    while (idx !== -1) {
      if (idx > pos) frag.appendChild(document.createTextNode(raw.slice(pos, idx)));
      frag.appendChild(h('mark', { textContent: raw.slice(idx, idx + q.length) }));
      pos = idx + q.length;
      idx = lower.indexOf(ql, pos);
    }
    if (pos < raw.length) frag.appendChild(document.createTextNode(raw.slice(pos)));
    container.replaceChildren(frag);
  }

  function findPromptMatch(p, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return { matched: true, titleMatched: true, bodyStart: -1, bodyLen: 0, rawText: '' };
    const title = String(p?.title || '');
    const titleMatched = title.toLowerCase().includes(q);
    const rawText = String(p?.text || '');
    const bodyStart = rawText.toLowerCase().indexOf(q);
    return {
      matched: titleMatched || bodyStart !== -1,
      titleMatched,
      bodyStart,
      bodyLen: bodyStart !== -1 ? q.length : 0,
      rawText,
    };
  }

  let prevRenderedPromptsFilterKey = '';
  function renderPromptsList() {
    if (!uiRefs) return;
    const store = Z.db.store;
    const activeChat = Z.db.getActiveChat?.();
    const activeSysId = Z.db.getChatSystemPromptId ? Z.db.getChatSystemPromptId(activeChat) : (store.prefs.activeSystemId ?? null);
    if (store.prefs.activeSystemId !== activeSysId) store.prefs.activeSystemId = activeSysId;
    const q = (Z.uiState.promptFilter || '').trim();
    const qLow = q.toLowerCase();
    const keepScroll = q === prevRenderedPromptsFilterKey;
    const prevScrollTop = keepScroll ? (uiRefs.promptsListBox?.scrollTop || 0) : 0;
    prevRenderedPromptsFilterKey = q;

    const applyPromptSelection = (nextId) => {
      Z.db.setChatSystemPrompt?.(nextId);
      renderPromptsList();
      renderStatus();
      Z.tokens?.scheduleTokenRefresh?.(true);
    };

    const showNone = !q || 'no system instruction'.includes(qLow);
    const noneRow = showNone ? h('label', {
      className: 'zs-prompt-item' + (!activeSysId ? ' active' : ''),
    },
      h('div', { className: 'zs-prompt-row' },
        h('input', {
          type: 'radio',
          name: '__zero_sys_prompt',
          checked: !activeSysId,
          onChange: () => applyPromptSelection(null),
        }),
        h('span', { style: 'font-size:12.5px;', textContent: '(No system instruction)' })
      )
    ) : null;

    const matchedPrompts = [];
    for (const p of store.prompts) {
      const m = findPromptMatch(p, q);
      if (m.matched) matchedPrompts.push({ p, m });
    }

    let folderRenameFocusTarget = null;

    const buildPromptItemNode = ({ p, m }) => {
      const isSys = activeSysId === p.id;
      const isConfirmDel = confirmingDeletePromptId === p.id;
      const firstLine = getFirstLinePreview(p.text);
      const nameEl = h('span', { className: 'zs-prompt-name' });
      appendMarkedInline(nameEl, p.title || 'Untitled', q);
      const firstEl = h('span', { className: 'zs-prompt-first' });
      if (q && m.bodyStart >= 0) {
        appendMarkedSnippet(firstEl, m.rawText, m.bodyStart, m.bodyLen, 22);
      } else {
        firstEl.textContent = firstLine || '(empty)';
      }

      const openEditPrompt = () => {
        confirmingDeletePromptId = null;
        confirmingDeleteChatId = null;
        confirmingDeleteFolderKey = null;
        openPromptEditorModal(p);
      };

      const row = h('div', {
        className: 'zs-prompt-item' + (isSys ? ' active' : '') + (isConfirmDel ? ' confirming-del' : ''),
        'data-prompt-id': p.id,
        onClick: () => {
          if (confirmingDeletePromptId === p.id) {
            confirmingDeletePromptId = null;
            renderPromptsList();
            return;
          }
          applyPromptSelection(p.id);
        },
        onPointerenter: (e) => {
          showSidePreview(e.currentTarget, 'left', () => {
            const bodyEl = h('div', { className: 'zs-side-preview-body' });
            appendMarkedMultiline(bodyEl, p.text || '', q);
            return [
              h('div', { className: 'zs-side-preview-title', textContent: p.title || 'Untitled' }),
              h('div', { className: 'zs-side-preview-label', textContent: isSys ? 'Active system instruction (this chat)' : 'System prompt' }),
              bodyEl,
            ];
          });
        },
        onPointerleave: scheduleHidePreview,
        onContextmenu: (e) => {
          e.preventDefault();
          e.stopPropagation();
          openTreeActionMenu({ kind: 'prompt', item: p, x: e.clientX, y: e.clientY, isContext: true, onEdit: openEditPrompt });
        },
      },
        h('div', { className: 'zs-prompt-row' },
          h('input', {
            type: 'radio',
            name: '__zero_sys_prompt',
            title: 'Bind to current chat as System Instruction',
            checked: isSys,
            onClick: (e) => e.stopPropagation(),
            onChange: () => applyPromptSelection(p.id),
          }),
          makeStarIndicatorBtn('prompt', p),
          h('div', { className: 'zs-prompt-main' }, nameEl, firstEl),
          h('div', { className: 'zs-nav-trail is-prompt' },
            isConfirmDel
              ? h('div', { className: 'zs-nav-actions is-confirming' },
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act confirm-del',
                    title: 'Confirm delete prompt',
                    onClick: async (e) => {
                      e.stopPropagation();
                      confirmingDeletePromptId = null;
                      await deletePromptInteractive(p, true);
                    },
                  }, makeSvg(ICONS.trash, 14)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act cancel-del',
                    title: 'Cancel',
                    onClick: (e) => {
                      e.stopPropagation();
                      confirmingDeletePromptId = null;
                      renderPromptsList();
                    },
                  }, makeSvg(ICONS.close, 14))
                )
              : h('div', { className: 'zs-nav-actions' },
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act' + (p.starred ? ' is-starred' : ''),
                    title: p.starred ? 'Remove from Favorites' : 'Add to Favorites (★)',
                    onClick: (e) => {
                      e.stopPropagation();
                      hidePreviewNow();
                      Z.db?.toggleItemStar?.('prompt', p.id);
                    },
                  }, makeSvg(p.starred ? ICONS.star : ICONS.starOutline, 14)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act',
                    title: 'Move to folder...',
                    onClick: (e) => {
                      e.stopPropagation();
                      openTreeActionMenu({ kind: 'prompt', item: p, anchorEl: e.currentTarget, onEdit: openEditPrompt });
                    },
                  }, makeSvg(ICONS.moveFolder, 14)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act',
                    title: 'Duplicate prompt',
                    onClick: (e) => {
                      e.stopPropagation();
                      hidePreviewNow();
                      Z.io?.duplicatePrompt?.(p.id);
                    },
                  }, makeSvg(ICONS.copy, 14)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act',
                    title: 'Edit prompt',
                    onClick: (e) => {
                      e.stopPropagation();
                      openEditPrompt();
                    },
                  }, makeSvg(ICONS.edit, 14)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act',
                    title: 'Export prompt (.md)',
                    onClick: (e) => {
                      e.stopPropagation();
                      hidePreviewNow();
                      Z.io?.exportPromptMarkdown?.(p.id);
                    },
                  }, makeSvg(ICONS.download, 14)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act danger',
                    title: 'Delete prompt',
                    onClick: (e) => {
                      e.stopPropagation();
                      hidePreviewNow();
                      confirmingDeletePromptId = p.id;
                      const hadCh = confirmingDeleteChatId !== null;
                      confirmingDeleteChatId = null;
                      confirmingDeleteFolderKey = null;
                      renderPromptsList();
                      if (hadCh) renderChatsList();
                    },
                  }, makeSvg(ICONS.trash, 14))
                )
          )
        )
      );
      setupTreeItemDrag(row, 'prompt', p, () => uiRefs?.promptsListBox);
      return row;
    };

    const buckets = buildFolderTreeBuckets('prompt', matchedPrompts, e => e.p);
    const renderFolderItem = (f) => {
      const fEntries = buckets.byFolder.get(f.id) || [];
      const titleHit = Boolean(qLow && String(f.title || '').toLowerCase().includes(qLow));
      if (q && fEntries.length === 0 && !titleHit) return null;
      const childNodes = fEntries.map(buildPromptItemNode);
      const allCount = store.prompts.filter(x => x && x.folderId === f.id).length;
      return buildFolderBlock({
        kind: 'prompt',
        folder: f,
        childNodes,
        totalCount: q ? fEntries.length : allCount,
        isForcedOpen: Boolean(q && fEntries.length > 0),
        queryText: q,
        exactSearch: false,
        caseSearch: false,
        onRenameFocus: (inp) => { folderRenameFocusTarget = inp; },
      });
    };

    const listNodes = [];
    if (noneRow) listNodes.push(noneRow);
    listNodes.push(makeRootDropStrip('prompt'));
    let hasTreeContent = false;
    for (const f of buckets.starredFolders) { const fn = renderFolderItem(f); if (fn) { listNodes.push(fn); hasTreeContent = true; } }
    for (const e of buckets.starredRoot) { listNodes.push(buildPromptItemNode(e)); hasTreeContent = true; }
    for (const f of buckets.normalFolders) { const fn = renderFolderItem(f); if (fn) { listNodes.push(fn); hasTreeContent = true; } }
    for (const e of buckets.normalRoot) { listNodes.push(buildPromptItemNode(e)); hasTreeContent = true; }

    uiRefs?.syncSystemBar?.();
    if (!noneRow && !hasTreeContent) {
      uiRefs.promptsListBox?.replaceChildren(
        h('div', { style: 'padding:12px 10px; font-size:12px; color:var(--ais-muted, #9aa0a6);', textContent: 'No prompts match search' })
      );
    } else if (uiRefs.promptsListBox) {
      uiRefs.promptsListBox.replaceChildren(...listNodes);
      if (keepScroll && uiRefs.promptsListBox.scrollTop !== prevScrollTop) {
        uiRefs.promptsListBox.scrollTop = prevScrollTop;
      }
    }
    if (folderRenameFocusTarget) {
      requestAnimationFrame(() => {
        if (!folderRenameFocusTarget.isConnected) return;
        try { folderRenameFocusTarget.focus({ preventScroll: true }); } catch (_) { folderRenameFocusTarget.focus(); }
        folderRenameFocusTarget.select();
      });
    }
  }

  function renderChatMessages() {
    if (!uiRefs) return;
    Z.perf?.cancelHydration?.();
    if (!Z.db?.store?.ready) {
      uiRefs.titleInput.value = '';
      uiRefs.syncTopTitleUi?.();
      uiRefs.chatCol.replaceChildren(
        h('div', { className: 'zs-empty-state' },
          h('h2', { textContent: 'Loading studio...' }),
          h('p', { textContent: 'Opening local IndexedDB workspace.' })
        )
      );
      return;
    }
    const chat = Z.db.getActiveChat();
    if (!chat) {
      uiRefs.titleInput.value = '';
      uiRefs.syncTopTitleUi?.();
      uiRefs.chatCol.replaceChildren();
      renderChatsList();
      return;
    }
    uiRefs.titleInput.value = chat.title || '';
    uiRefs.syncTopTitleUi?.();
    if (!Z.db.store.bodies.has(chat.id)) {
      if ((chat.messageCount || 0) > 0) {
        uiRefs.chatCol.replaceChildren(
          h('div', { className: 'zs-empty-state' },
            h('h2', { textContent: chat.title || 'Loading chat...' }),
            h('p', { textContent: 'Loading chat messages...' })
          )
        );
      }
      if (!chat._zsLoadingBody) {
        chat._zsLoadingBody = true;
        Z.db.loadChatBody(chat.id).then(() => {
          chat._zsLoadingBody = false;
          if (chat.id === Z.db.store.prefs.activeChatId) renderChatMessages();
        }).catch(() => { chat._zsLoadingBody = false; });
      }
      return;
    }
    const messages = Z.db.getActiveMessages();

    if (!messages.length) {
      const activeModelId = Z.db?.store?.prefs?.modelId || '';
      const activeModelName = Z.rpc?.getModelMeta?.(activeModelId)?.name
        || String(activeModelId || '').replace(/^models\//, '')
        || 'Playground';
      uiRefs.chatCol.replaceChildren(
        h('div', { className: 'zs-empty-state' },
          h('h2', { textContent: activeModelName }),
          h('p', { textContent: 'Start typing a prompt below.' })
        )
      );
      renderChatsList();
      Z.emit('chat:rendered', { chatId: chat.id, count: 0 });
      Z.minimap?.scheduleUpdate?.();
      return;
    }

    const logicalEntries = [];
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (!m) continue;
      const next = (i + 1 < messages.length) ? messages[i + 1] : null;
      if (m.abGroupId && next && next.abGroupId === m.abGroupId) {
        logicalEntries.push({ type: 'pair', mA: m, mB: next, idxA: i });
        i++;
      } else {
        logicalEntries.push({ type: 'single', m, idx: i });
      }
    }

    const total = logicalEntries.length;
    const minVirtTurns = Z.perf?.TURN_VIRT_MIN_TURNS || 36;
    const keptSlots = Z.perf?.MAX_KEPT_SLOTS || 28;
    const useProgressive = total > minVirtTurns && Boolean(Z.turns?.buildPlaceholderTurnCard) && Boolean(Z.perf?.scheduleHydration);
    const immediateStart = useProgressive ? Math.max(0, total - keptSlots) : 0;

    const turnNodes = logicalEntries.map((entry, k) => {
      if (entry.type === 'pair') {
        const { mA, mB, idxA } = entry;
        const editingAny = Z.uiState.editingTurnId === mA.id || Z.uiState.editingTurnId === mB.id;
        if (useProgressive && k < immediateStart && !editingAny && !mA.isStreaming && !mB.isStreaming && Z.turns?.buildPlaceholderTurnPair) {
          return Z.turns.buildPlaceholderTurnPair(mA, mB);
        }
        if (Z.turns?.buildTurnPair) return Z.turns.buildTurnPair(mA, mB, idxA, chat, messages);
        return h('div', { className: 'zs-turn-pair', 'data-ab-group': mA.abGroupId || '', 'data-msg-id': mA.id, 'data-pair-b-id': mB.id },
          Z.turns?.buildTurnCard ? Z.turns.buildTurnCard(mA, idxA, chat, messages) : h('div', { className: 'zs-turn' }),
          Z.turns?.buildTurnCard ? Z.turns.buildTurnCard(mB, idxA + 1, chat, messages) : h('div', { className: 'zs-turn' })
        );
      }
      const { m, idx } = entry;
      if (useProgressive && k < immediateStart && Z.uiState.editingTurnId !== m.id && !m.isStreaming) {
        return Z.turns.buildPlaceholderTurnCard(m);
      }
      if (Z.turns?.buildTurnCard) return Z.turns.buildTurnCard(m, idx, chat, messages);
      return h('div', { className: `zs-turn role-${m.role}`, 'data-msg-id': m.id },
        h('div', { className: 'zs-author-row' }, h('span', { className: 'zs-author-name', textContent: m.role === 'user' ? 'User' : 'Model' })),
        h('div', { className: 'zs-md zs-turn-body', textContent: m.text || '' })
      );
    });

    uiRefs.chatCol.replaceChildren(...turnNodes);
    renderChatsList();
    updateComposerButtons();
    if (Z.uiState.activeFind?.chatId === chat.id && Z.uiState.activeFind?.query) {
      reapplyActiveFindOnNode(uiRefs.chatCol);
      syncFindBarUi();
    } else if (Z.uiState.activeFind?.chatId && Z.uiState.activeFind.chatId !== chat.id) {
      clearActiveFind(true);
    } else {
      syncFindBarUi();
    }
    Z.perf?.scheduleHydration?.(uiRefs.scroller, uiRefs.chatCol);
    Z.emit('chat:rendered', { chatId: chat.id, count: messages.length });
    syncJumpBottomBtn();
    requestAnimationFrame(() => {
      Z.minimap?.updateLayout?.(true);
      Z.turns?.syncPinnedSubheads?.();
      syncJumpBottomBtn();
    });
  }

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

  function jumpToTurnById(msgId, expandThought = false) {
    const sc = uiRefs?.scroller;
    const col = uiRefs?.chatCol;
    if (!sc || !col || !msgId) return false;
    const findEl = () => col.querySelector(`.zs-turn[data-msg-id="${msgId}"]`)
      || col.querySelector(`.zs-turn-pair[data-msg-id="${msgId}"]`)
      || col.querySelector(`.zs-turn-pair[data-pair-b-id="${msgId}"]`);
    let target = findEl();
    if (!target) return false;
    const scrollTarget = target.closest('.zs-turn-pair') || target;
    sc.scrollTop = Math.max(0, scrollTarget.offsetTop - 18);
    Z.perf?.syncBidirectionalTurnWindow?.();
    target = findEl() || target;
    if (target.dataset?.zsPlaceholder === '1' && Z.turns?.hydrateTurnEl) {
      Z.turns.hydrateTurnEl(target);
      target = col.querySelector(`.zs-turn[data-msg-id="${msgId}"]`) || findEl() || target;
    }
    if (expandThought) {
      const thCard = target.querySelector('.zs-thought-card');
      if (thCard && !thCard.classList.contains('expanded')) {
        thCard.querySelector('.zs-thought-head')?.click?.();
      }
    }
    const finalHost = target.closest('.zs-turn-pair') || target;
    sc.scrollTop = Math.max(0, finalHost.offsetTop - 18);
    Z.perf?.syncBidirectionalTurnWindow?.();
    Z.minimap?.updateLayout?.(false);
    Z.turns?.syncPinnedSubheads?.();
    syncJumpBottomBtn();
    highlightTurnBrief(target);
    return true;
  }

  function notifyUndecidedDualPair(grpId) {
    const sc = uiRefs?.scroller;
    const col = uiRefs?.chatCol;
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
      syncJumpBottomBtn();
      highlightTurnBrief(pairEl);
    }
    Z.io?.showToast?.('Choose variant A or B before sending the next message');
    return Boolean(pairEl);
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
    hidePreviewNow();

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
        let changed = false;
        let touchedAttOrCode = false;
        for (const m of msgs) {
          if (!m) continue;
          if (m.hidden || m.shielded || typeof m.thoughtHidden === 'boolean') changed = true;
          delete m.hidden;
          delete m.shielded;
          delete m.thoughtHidden;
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
        ctxSearchQuery = '';
        ctxRoleFilter = 'all';
        ctxCaseSensitive = false;
        ctxRegexMode = false;
        ctxSortMode = 'order';
        searchInp.value = '';
        if (changed) {
          Z.db.markChatDirty(chat.id);
          if (touchedAttOrCode) renderChatMessages();
          else Z.turns?.syncTurnContextStates?.();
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

    const hdr = h('div', { className: 'zs-ctx-hdr' },
      h('div', { className: 'zs-ctx-hdr-actions' }, recalcBtn, resetBtn, delModeBtn),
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
          chat.messageCount = msgs.length;
          Z.db.markChatDirty(chat.id);
          renderChatMessages();
          renderChatsList();
          Z.tokens?.scheduleTokenRefresh?.(true);
          renderStatus();
          Z.io?.showToast?.(`Deleted ${removed} message${removed === 1 ? '' : 's'}`);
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

      const draftTxt = uiRefs?.composerTa ? (uiRefs.composerTa.value || '') : '';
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
            title: m.shielded ? 'Remove Shield' : 'Protect with Shield',
            onClick: (e) => {
              e.stopPropagation();
              shieldB.blur();
              m.shielded = !m.shielded;
              if (m.shielded) m.hidden = false;
              Z.db.markChatDirty(liveChat.id);
              Z.turns?.syncTurnContextStates?.();
              renderList();
            },
          }, makeSvg(ICONS.shield, 15));

          const eyeB = h('button', {
            type: 'button',
            className: `zs-ctx-icon-btn is-eye${m.hidden ? ' is-active' : ''}`,
            title: m.shielded ? 'Protected by Shield' : (m.hidden ? 'Include in AI context' : 'Exclude from AI context'),
            onClick: (e) => {
              e.stopPropagation();
              eyeB.blur();
              if (m.shielded) {
                Z.io?.showToast?.('Message is protected by Shield — remove Shield first');
                return;
              }
              m.hidden = !m.hidden;
              Z.db.markChatDirty(liveChat.id);
              Z.turns?.syncTurnContextStates?.();
              renderList();
            },
          }, makeSvg(m.hidden ? ICONS.eyeOff : ICONS.eye, 15));

          const eyeUpB = h('button', {
            type: 'button',
            className: 'zs-ctx-icon-btn is-eyeup',
            title: 'Hide this turn & all above (respects Shield)',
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
            jumpToTurnById(m.id, row.isThought);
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

  const WIDTH_PRESETS = [
    [560, 'Narrow'],
    [760, 'Compact'],
    [1000, 'Standard'],
    [1320, 'Wide'],
    [1800, '100%'],
  ];

  let wsOptsCtrl = null;

  function closeSettingsModal() {
    Z.uiState.settingsOpen = false;
    wsOptsCtrl?.setExpanded?.(false);
    return true;
  }

  function renderStudioPopover() {
    wsOptsCtrl?.sync?.();
  }

  function openSettingsModal(_initialTab = null) {
    if (!uiRefs) return;
    const store = Z.db?.store;
    if (store?.prefs?.rightCollapsed) {
      store.prefs.rightCollapsed = false;
      Z.db.markPrefsDirty(true);
      uiRefs.rightSide?.classList?.remove('collapsed');
      uiRefs.syncPanelReopenBtns?.();
    }
    Z.uiState.settingsOpen = true;
    wsOptsCtrl?.setExpanded?.(true);
    wsOptsCtrl?.sync?.();
    wsOptsCtrl?.focusAndScroll?.();
  }

  function buildWorkspaceOptionsSection() {
    const store = Z.db.store;
    const arrowEl = h('span', { className: 'zs-rs-arrow', textContent: '▸' });
    const bodyEl = h('div', { className: 'ais-re-rs-sec-body' });
    const headBtn = h('button', {
      type: 'button',
      className: 'ais-re-rs-sec-head',
      onClick: () => {
        const nextOpen = !Boolean(Z.uiState.settingsOpen);
        Z.uiState.settingsOpen = nextOpen;
        sectionEl.classList.toggle('is-collapsed', !nextOpen);
        arrowEl.textContent = nextOpen ? '▾' : '▸';
        if (nextOpen) syncBody();
      },
    },
      h('span', { className: 'zs-rs-title-row' }, arrowEl, h('span', { textContent: 'Workspace options' }))
    );
    const sectionEl = h('div', {
      className: 'ais-re-rs-section is-collapsed',
      'data-section': 'reremake-options',
    }, headBtn, bodyEl);

    let fontsExpanded = false;
    let legacyDataStatusText = 'Copies prompts and prompt folders read-only from ais_zero_db_v1.';

    const syncBody = () => {
      const p = store.prefs;
      const isFeatOn = (key) => (typeof Z.isFeatureEnabled === 'function' ? Z.isFeatureEnabled(key) : Boolean(p[key]));
      const setFeatOn = (key, val) => {
        if (typeof Z.setFeatureEnabled === 'function') Z.setFeatureEnabled(key, val);
        else {
          p[key] = Boolean(val);
          Z.db.markPrefsDirty(true);
          Z.emit('features:changed', { key, enabled: isFeatOn(key) });
        }
      };

      const makeSwitchRow = (label, checked, onChange, { desc = '', indent = false, disabled = false } = {}) => {
        const input = h('input', {
          type: 'checkbox',
          checked: disabled ? false : Boolean(checked),
          disabled,
          onChange: (e) => onChange(Boolean(e.target.checked)),
        });
        return h('label', {
          className: 'ais-re-opt-row' + (indent ? ' is-sub' : '') + (disabled ? ' is-disabled' : ''),
        },
          h('span', { className: 'ais-re-opt-row-meta' },
            h('span', { textContent: label }),
            desc ? h('span', { className: 'ais-re-opt-row-desc', textContent: desc }) : null
          ),
          h('label', { className: 'zs-switch', onClick: (e) => e.stopPropagation() },
            input,
            h('span', { className: 'zs-switch-track' })
          )
        );
      };

      const themeSelect = h('select', {
        className: 'zs-select',
        onChange: (e) => {
          p.themeId = e.target.value || 'auto';
          Z.db.markPrefsDirty(true);
          Z.themes?.applyThemeAndLayout?.();
        },
      },
        h('option', { value: 'auto', textContent: 'Auto (AI Studio)' }),
        h('option', { value: 'default', textContent: 'Dark' }),
        h('option', { value: 'light', textContent: 'Light' })
      );
      themeSelect.value = ['auto', 'default', 'light'].includes(p.themeId) ? p.themeId : 'auto';

      const curW = Number(p.chatMaxWidthPx) || 1000;
      const widthValLabel = h('span', {
        className: 'zs-rs-val-pill',
        textContent: curW >= 1800 ? '100%' : `${curW}px`,
      });
      const widthRange = h('input', {
        type: 'range',
        min: '420',
        max: '1800',
        step: '20',
        value: String(curW),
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
          onClick: () => {
            p.chatMaxWidthPx = val;
            Z.themes?.applyThemeAndLayout?.();
            Z.db.markPrefsDirty(true);
            syncBody();
          },
        }))
      );

      const makeSlider = (label, key, min, max, step, unit, fallback) => {
        const val = p[key] ?? fallback;
        const valLabel = h('span', {
          style: 'text-align:right; font-variant-numeric:tabular-nums;',
          textContent: `${val}${unit}`,
        });
        return h('div', { className: 'zs-slider-row' },
          h('span', { textContent: label }),
          h('input', {
            type: 'range',
            min: String(min),
            max: String(max),
            step: String(step),
            value: String(val),
            onInput: (e) => {
              p[key] = Number(e.target.value);
              valLabel.textContent = `${p[key]}${unit}`;
              Z.themes?.applyThemeAndLayout?.();
              Z.db.markPrefsDirty(false);
            },
            onChange: () => Z.db.markPrefsDirty(true),
          }),
          valLabel
        );
      };

      const fontsArrow = h('span', { className: 'zs-rs-arrow', textContent: fontsExpanded ? '▾' : '▸' });
      const fontsWrap = h('div', { className: 'ais-re-fonts-group' + (fontsExpanded ? '' : ' is-collapsed') },
        h('button', {
          type: 'button',
          className: 'ais-re-rs-sec-head',
          style: 'font-size:11.5px; color:var(--ais-muted, #8c8c8c);',
          onClick: () => {
            fontsExpanded = !fontsExpanded;
            fontsWrap.classList.toggle('is-collapsed', !fontsExpanded);
            fontsArrow.textContent = fontsExpanded ? '▾' : '▸';
          },
        },
          h('span', { className: 'zs-rs-title-row' }, fontsArrow, h('span', { textContent: 'Fonts & spacing' }))
        ),
        h('div', { className: 'ais-re-fonts-body' },
          makeSlider('Message gap', 'turnGapPx', 6, 48, 2, 'px', 6),
          makeSlider('User font', 'userFontSizePx', 11, 24, 0.5, 'px', 14),
          makeSlider('Model font', 'modelFontSizePx', 11, 24, 0.5, 'px', 14),
          makeSlider('Code font', 'codeFontSizePx', 10, 20, 0.5, 'px', 13),
          makeSlider('Thoughts font', 'thoughtFontSizePx', 10, 20, 0.5, 'px', 12.5),
          makeSlider('Preview font', 'previewFontSizePx', 10, 20, 0.5, 'px', 12),
          makeSlider('Input font', 'composerFontSizePx', 11, 24, 0.5, 'px', 14),
          makeSlider('Scrollbar', 'scrollbarWidthPx', 4, 20, 1, 'px', 6),
          h('button', {
            type: 'button',
            className: 'zs-small-btn',
            textContent: 'Reset defaults',
            onClick: () => {
              p.turnGapPx = 6;
              p.userFontSizePx = 14;
              p.modelFontSizePx = 14;
              p.codeFontSizePx = 13;
              p.thoughtFontSizePx = 12.5;
              p.previewFontSizePx = 12;
              p.composerFontSizePx = 14;
              p.scrollbarWidthPx = 6;
              Z.db.markPrefsDirty(true);
              Z.themes?.applyThemeAndLayout?.();
              syncBody();
            },
          })
        )
      );

      const bmOn = isFeatOn('enableBookmarks');
      const legacyStatusEl = h('div', {
        className: 'ais-re-cap-note',
        textContent: legacyDataStatusText,
      });

      if (uiRefs) {
        uiRefs.studioWidthRange = widthRange;
        uiRefs.studioWidthLabel = widthValLabel;
      }

      bodyEl.replaceChildren(
        h('div', { className: 'ais-re-opts-subhead', textContent: 'General & Display' }),
        makeSwitchRow(
          'Auto-open RE-Remake on New Chat',
          Boolean(p.autoOpenWorkspace),
          (v) => {
            p.autoOpenWorkspace = v;
            Z.db.markPrefsDirty(true);
            Z.themes?.saveBootPrefsSync?.(p);
          },
          { desc: 'Automatically enter RE-Remake on /prompts/new_chat' }
        ),
        makeSwitchRow(
          'Remember last system prompt',
          p.persistLastSystemPrompt !== false,
          (v) => { p.persistLastSystemPrompt = v; Z.db.markPrefsDirty(true); }
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-field-label' }, h('span', { textContent: 'Theme' })),
          h('div', { className: 'zs-select-wrap' },
            themeSelect,
            h('span', { className: 'zs-select-arrow' }, makeSvg(ICONS.chevron, 14))
          )
        ),
        h('div', { className: 'zs-rs-param-row' },
          h('div', { className: 'zs-rs-param-head' },
            h('span', { textContent: 'Chat width' }),
            widthValLabel
          ),
          h('div', { className: 'zs-rs-range-row' }, widthRange),
          widthChips
        ),
        makeSwitchRow(
          'Wrap code lines',
          p.codeWrapLines !== false,
          (v) => { p.codeWrapLines = v; Z.themes?.applyThemeAndLayout?.(); Z.db.markPrefsDirty(true); }
        ),
        fontsWrap,
        h('div', { className: 'zs-settings-divider' }),
        h('div', { className: 'ais-re-opts-subhead', textContent: 'Features (default off)' }),
        makeSwitchRow('Manual +User / +Model turns', isFeatOn('enableManualTurns'), (v) => setFeatOn('enableManualTurns', v)),
        makeSwitchRow('A|B Dual Generation', isFeatOn('enableDualGen'), (v) => setFeatOn('enableDualGen', v)),
        makeSwitchRow('Canvas Minimap Scrollbar', isFeatOn('enableMinimap'), (v) => setFeatOn('enableMinimap', v)),
        makeSwitchRow('Bookmarks', bmOn, (v) => { setFeatOn('enableBookmarks', v); syncBody(); }),
        makeSwitchRow('Bookmark Selection Popup', isFeatOn('enableBookmarkSelectionPopup'), (v) => setFeatOn('enableBookmarkSelectionPopup', v), { indent: true, disabled: !bmOn }),
        makeSwitchRow('Quick Snippets', isFeatOn('enableSnippets'), (v) => setFeatOn('enableSnippets', v)),
        h('div', { className: 'zs-settings-divider' }),
        h('div', { className: 'ais-re-opts-subhead', textContent: 'Data & Storage' }),
        h('div', { className: 'ais-re-opts-grid' },
          h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Storage Manager', onClick: () => openStorageManagerModal() }),
          h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Export Chats (ZIP)', onClick: () => Z.io?.exportAllChatsZip?.() }),
          h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Import Chats', onClick: () => (Z.io?.openChatImportModal ? Z.io.openChatImportModal() : Z.io?.pickChatImportFiles?.()) }),
          h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Export Prompts', onClick: () => Z.io?.exportAllPromptsZip?.() }),
          h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Import Prompts', onClick: () => (Z.io?.openPromptImportModal ? Z.io.openPromptImportModal() : Z.io?.pickPromptImportFiles?.()) }),
          h('button', { type: 'button', className: 'zs-pill-btn', textContent: 'Chat-to-PDF', onClick: () => openOpticalPdfModal(null) })
        ),
        h('button', {
          type: 'button',
          className: 'zs-pill-btn',
          style: 'justify-content:center;',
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
        h('div', { className: 'ais-re-opts-subhead', textContent: 'Shortcuts' }),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Toggle RE-Remake workspace' }), h('span', { className: 'zs-kbd', textContent: 'Alt+Shift+R' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Workspace options' }), h('span', { className: 'zs-kbd', textContent: 'Alt+Shift+S' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Toggle sidebars' }), h('span', { className: 'zs-kbd', textContent: 'Alt+Shift+F' })),
        h('div', { className: 'zs-shortcut-row' }, h('span', { textContent: 'Step turns' }), h('span', { className: 'zs-kbd', textContent: 'Ctrl/Cmd + Up/Down' }))
      );
    };

    const setExpanded = (open) => {
      const next = Boolean(open);
      Z.uiState.settingsOpen = next;
      sectionEl.classList.toggle('is-collapsed', !next);
      arrowEl.textContent = next ? '▾' : '▸';
      if (next) syncBody();
    };
    const focusAndScroll = () => {
      try { sectionEl.scrollIntoView?.({ block: 'nearest' }); } catch (_) {}
      try { headBtn.focus?.(); } catch (_) {}
    };
    wsOptsCtrl = { sectionEl, headBtn, bodyEl, sync: syncBody, setExpanded, focusAndScroll };
    syncBody();
    return sectionEl;
  }

  function syncBottomToggles() {
    if (!uiRefs) return;
    const prefs = Z.db?.store?.prefs || {};
    if (uiRefs.collapseCodeBtn) {
      const col = Boolean(prefs.collapseAllCode);
      uiRefs.collapseCodeBtn.classList.toggle('is-active', col);
      uiRefs.collapseCodeBtn.classList.toggle('active', col);
      uiRefs.collapseCodeBtn.title = col ? 'Expand all code blocks in this chat' : 'Collapse all code blocks in this chat';
      const p = uiRefs.collapseCodeBtn.querySelector('path');
      if (p) p.setAttribute('d', col ? ICONS.codeExpand : ICONS.codeCollapse);
    }
    if (uiRefs.hideThoughtsBtn) {
      const hid = Boolean(prefs.hideThoughtsCtx);
      uiRefs.hideThoughtsBtn.classList.toggle('is-danger-active', hid);
      uiRefs.hideThoughtsBtn.title = hid
        ? 'Unprotected thoughts are excluded from context (click to include)'
        : 'Exclude all unprotected model thoughts from AI context';
      const p = uiRefs.hideThoughtsBtn.querySelector('path');
      if (p) p.setAttribute('d', hid ? ICONS.eyeOff : ICONS.eye);
    }
  }

  function saveActiveDraft(val, immediate = false) {
    if (!Z.db?.store?.ready) return;
    const cid = Z.db.store.prefs.activeChatId;
    if (!cid) return;
    Z.db.setChatDraft?.(cid, val, immediate);
  }

  function flushActiveDraft() {
    if (!uiRefs?.composerTa || !Z.db?.store?.ready) return;
    const cid = Z.db.store.prefs.activeChatId;
    if (cid) Z.db.setChatDraft?.(cid, uiRefs.composerTa.value || '', true);
  }

  function syncComposerDraftForActiveChat(forceRestore = false) {
    if (!uiRefs?.composerTa || !Z.db?.store?.ready) return;
    const cid = Z.db.store.prefs.activeChatId || null;
    if (!forceRestore && cid === loadedDraftChatId) return;
    loadedDraftChatId = cid;
    const saved = cid ? (Z.db.getChatDraft?.(cid) || '') : '';
    if (uiRefs.composerTa.value !== saved) {
      uiRefs.composerTa.value = saved;
      if (uiRefs.composerTa.dataset?.zsVcActive !== '1') {
        autoResize(uiRefs.composerTa, 18, 210);
      }
    }
    renderComposerAttachments();
    Z.tokens?.scheduleDraftTokenRefresh?.();
  }

  function syncJumpBottomBtn() {
    const btn = uiRefs?.jumpBottomBtn;
    const sc = uiRefs?.scroller;
    const col = uiRefs?.chatCol;
    if (!btn || !sc || !col) return;
    const hasTurns = col.children.length > 0;
    const dist = sc.scrollHeight - sc.clientHeight - sc.scrollTop;
    btn.classList.toggle('visible', hasTurns && dist > 80);
  }

  let jumpBottomRaf = 0;

  function stopJumpBottomAnim() {
    if (jumpBottomRaf) {
      cancelAnimationFrame(jumpBottomRaf);
      jumpBottomRaf = 0;
    }
  }

  function jumpToBottom(instant = false) {
    const sc = uiRefs?.scroller;
    if (!sc) return;
    stopJumpBottomAnim();

    const finishSnap = () => {
      sc.scrollTop = Math.max(0, sc.scrollHeight - sc.clientHeight);
      Z.perf?.syncBidirectionalTurnWindow?.();
      sc.scrollTop = Math.max(0, sc.scrollHeight - sc.clientHeight);
      Z.minimap?.updateLayout?.(false);
      Z.turns?.syncPinnedSubheads?.();
      syncJumpBottomBtn();
    };

    if (instant) {
      finishSnap();
      requestAnimationFrame(finishSnap);
      setTimeout(() => {
        if (!jumpBottomRaf && sc.isConnected) finishSnap();
      }, 60);
      return;
    }

    const startMax = Math.max(0, sc.scrollHeight - sc.clientHeight);
    if (startMax - sc.scrollTop > 2600) {
      sc.scrollTop = Math.max(0, startMax - 1400);
      Z.perf?.syncBidirectionalTurnWindow?.();
    }

    const animFrom = sc.scrollTop;
    const tStart = performance.now();
    const dur = 240;

    const tick = (now) => {
      jumpBottomRaf = 0;
      if (!sc.isConnected) return;
      const p = Math.min(1, (now - tStart) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const liveMax = Math.max(0, sc.scrollHeight - sc.clientHeight);
      sc.scrollTop = Math.round(animFrom + (liveMax - animFrom) * eased);
      Z.perf?.syncBidirectionalTurnWindow?.();
      Z.minimap?.updateLayout?.(false);
      Z.turns?.syncPinnedSubheads?.();
      syncJumpBottomBtn();
      if (p < 1) {
        jumpBottomRaf = requestAnimationFrame(tick);
      } else {
        finishSnap();
        setTimeout(() => {
          if (!jumpBottomRaf && sc.isConnected) finishSnap();
        }, 60);
      }
    };

    jumpBottomRaf = requestAnimationFrame(tick);
  }

  function highlightTurnBrief(el) {
    if (!el) return;
    document.querySelectorAll('#__zero_root .zs-turn.is-nav-highlight').forEach(n => n.classList.remove('is-nav-highlight'));
    el.classList.add('is-nav-highlight');
    if (navHighlightTimer) clearTimeout(navHighlightTimer);
    navHighlightTimer = setTimeout(() => {
      navHighlightTimer = 0;
      el.classList.remove('is-nav-highlight');
    }, 1200);
  }

  function stepTurnNavigation(dir) {
    const sc = uiRefs?.scroller;
    const col = uiRefs?.chatCol;
    if (!sc || !col || !col.children.length) return false;
    const kids = Array.from(col.children);
    const st = sc.scrollTop;
    const anchorY = st + 48;

    let curIdx = 0;
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].offsetTop <= anchorY) curIdx = i;
      else break;
    }
    const curEl = kids[curIdx];
    let nextIdx;
    if (dir < 0) {
      nextIdx = (curEl && curEl.offsetTop < st - 28) ? curIdx : (curIdx - 1 + kids.length) % kids.length;
    } else {
      nextIdx = (curIdx + 1) % kids.length;
    }

    const target = kids[nextIdx];
    if (!target) return false;
    const msgId = target.dataset?.msgId;
    sc.scrollTop = Math.max(0, target.offsetTop - 16);
    Z.perf?.syncBidirectionalTurnWindow?.();
    const liveEl = (msgId && col.querySelector(`.zs-turn[data-msg-id="${msgId}"]`)) || target;
    const finalEl = (liveEl.dataset?.zsPlaceholder === '1' && Z.turns?.hydrateTurnEl)
      ? (Z.turns.hydrateTurnEl(liveEl) || liveEl)
      : liveEl;
    sc.scrollTop = Math.max(0, finalEl.offsetTop - 16);
    Z.perf?.syncBidirectionalTurnWindow?.();
    Z.minimap?.updateLayout?.(false);
    Z.turns?.syncPinnedSubheads?.();
    syncJumpBottomBtn();
    highlightTurnBrief(finalEl);
    return true;
  }

  function renderAll() {
    if (!uiRefs) return;
    const prefs = Z.db.store.prefs;
    if (!document.querySelector('ms-navbar-v2')) {
      uiRefs.leftSide?.classList?.toggle('collapsed', Boolean(prefs.leftCollapsed));
    } else {
      uiRefs.leftSide?.classList?.remove('collapsed');
    }
    uiRefs.rightSide?.classList?.toggle('collapsed', Boolean(prefs.rightCollapsed));
    uiRefs.syncPanelReopenBtns?.();

    renderChatsList();
    renderChatMessages();
    if (Z.db?.store?.ready) syncComposerDraftForActiveChat();
    uiRefs.syncRunSettingsCollapsed?.();
    uiRefs.syncRunSettingsParams?.();
    uiRefs.syncLargePasteBtn?.();
    renderPromptsList();
    uiRefs.syncSystemBar?.();
    renderModelSelect();
    renderStatus();
    renderStudioPopover();
    updateComposerButtons();
    syncBottomToggles();
    Z.themes?.applyThemeAndLayout?.();
  }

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
            renamingFolderKey = `chat:${fld.id}`;
            confirmingDeleteFolderKey = null;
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
      confirmingDeleteSnippetId = null;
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
        const isConfirmDel = confirmingDeleteSnippetId === sn.id;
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
            if (confirmingDeleteSnippetId === sn.id) {
              confirmingDeleteSnippetId = null;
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
                        confirmingDeleteSnippetId = null;
                        Z.db?.deleteSnippet?.(sn.id);
                      },
                    }, makeSvg(ICONS.trash, 14)),
                    h('button', {
                      type: 'button',
                      className: 'zs-nav-act cancel-del',
                      title: 'Cancel',
                      onClick: (e) => {
                        e.stopPropagation();
                        confirmingDeleteSnippetId = null;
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
                        confirmingDeleteSnippetId = null;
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
                        confirmingDeleteSnippetId = sn.id;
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
            renamingFolderKey = `prompt:${fld.id}`;
            confirmingDeleteFolderKey = null;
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
      if (activeMoveMenuEl && !activeMoveMenuEl.contains(e.target) && (!moveMenuTriggerEl || !moveMenuTriggerEl.contains(e.target))) {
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
      if ((confirmingDeleteChatId || confirmingDeletePromptId || confirmingDeleteFolderKey) && !e.target?.closest?.('.zs-nav-actions.is-confirming')) {
        const hadCh = confirmingDeleteChatId !== null || confirmingDeleteFolderKey?.startsWith('chat:');
        const hadPr = confirmingDeletePromptId !== null || confirmingDeleteFolderKey?.startsWith('prompt:');
        confirmingDeleteChatId = null;
        confirmingDeletePromptId = null;
        confirmingDeleteFolderKey = null;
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
          if (confirmingDeleteChatId || confirmingDeletePromptId || confirmingDeleteSnippetId || confirmingDeleteFolderKey) {
            const hadCh = confirmingDeleteChatId !== null || confirmingDeleteFolderKey?.startsWith('chat:');
            const hadPr = confirmingDeletePromptId !== null || confirmingDeleteFolderKey?.startsWith('prompt:');
            const hadSn = confirmingDeleteSnippetId !== null;
            confirmingDeleteChatId = null;
            confirmingDeletePromptId = null;
            confirmingDeleteSnippetId = null;
            confirmingDeleteFolderKey = null;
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

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07_workspace_ui.js <<<<<<<<<<<<<<<<<<<<


