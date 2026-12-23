// >>>>>>>>>>>>>>>>>>>> MODULE: 07a_workspace_controller.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 07A: WORKSPACE CONTROLLER, MODALS & TREE LOGIC === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('07a_workspace_controller', { name: 'Workspace Controller & Modals' })) return;

  const { h, makeSvg, ICONS, autoResize, uid, fmtTime } = Z.dom;
  let renamingFolderKey = null;
  let confirmingDeletePromptId = null;
  let confirmingDeleteSnippetId = null;
  let confirmingDeleteFolderKey = null;
  let draggingTreeItem = null;
  let activeMoveMenuEl = null;
  let moveMenuTriggerEl = null;
  let loadedDraftChatId = null;
  let navHighlightTimer = 0;
  const PLAYGROUND_ROUTE_RE = /^(\/u\/\d+)?(\/app)?\/prompts\/new_chat\/?$/;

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
    if (Z.uiRefs?.chatCol) unwrapMarksByClass(Z.uiRefs.chatCol, 'zs-bm-mark');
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
    const chatCol = Z.uiRefs?.chatCol;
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
        if (cc._zsCodeCtrl && Z.uiRefs?.scroller) {
          const sc = Z.uiRefs.scroller;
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
    const col = Z.uiRefs?.chatCol;
    const sc = Z.uiRefs?.scroller;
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
    if (Z.uiRefs?.chatCol) unwrapMarksByClass(Z.uiRefs.chatCol, 'zs-find-mark');
    if (hideBar && Z.uiRefs?.findBarEl) Z.uiRefs.findBarEl.classList.remove('visible');
  }

  function syncFindBarUi() {
    const bar = Z.uiRefs?.findBarEl;
    if (!bar) return;
    const af = Z.uiState.activeFind;
    const activeId = Z.db?.getActiveChat?.()?.id;
    if (!af?.query || !activeId || af.chatId !== activeId) {
      bar.classList.remove('visible');
      return;
    }
    const total = af.flatHits?.length || 0;
    bar.classList.add('visible');
    if (Z.uiRefs.findBarQueryEl) {
      Z.uiRefs.findBarQueryEl.textContent = `"${af.query}"`;
      Z.uiRefs.findBarQueryEl.title = `${af.query}${af.exact ? ' (exact match)' : ''}`;
    }
    if (Z.uiRefs.findBarCntEl) {
      Z.uiRefs.findBarCntEl.textContent = total > 0 ? `${af.currentIdx + 1} / ${total}` : '0 / 0';
    }
    if (Z.uiRefs.findBarPrevBtn) Z.uiRefs.findBarPrevBtn.disabled = total <= 1;
    if (Z.uiRefs.findBarNextBtn) Z.uiRefs.findBarNextBtn.disabled = total <= 1;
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
    const col = Z.uiRefs?.chatCol;
    const sc = Z.uiRefs?.scroller;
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


  function renderStatus() {
    if (!Z.uiRefs) return;
    const rpc = Z.rpc?.state;
    Z.uiRefs.errLine.textContent = rpc?.errorText ? `Error: ${rpc.errorText}` : '';
    Z.uiRefs?.syncDriveSyncBtn?.();
    Z.uiRefs?.syncCliFooter?.();
    Z.uiRefs?.syncReadyChip?.();
  }

  function updateComposerButtons() {
    if (!Z.uiRefs) return;
    const activeId = Z.db?.getActiveChat?.()?.id;
    const gen = Boolean(activeId && Z.rpc?.isChatGenerating?.(activeId));
    const msgs = Z.db?.getActiveMessages?.() || [];
    Z.uiRefs.sendBtn.style.display = gen ? 'none' : '';
    Z.uiRefs.sendBtn.classList.remove('is-ab-locked');
    Z.uiRefs.sendBtn.dataset.abLocked = '0';
    Z.uiRefs.sendBtn.setAttribute('aria-disabled', 'false');
    Z.uiRefs.sendBtn.title = 'Run single response (Enter)';
    Z.uiRefs.stopBtn.style.display = gen ? '' : 'none';
    Z.emit('composer:buttonsUpdated', { generating: gen, activeId, msgs });
  }

  function renderThinkingLevelSelect() {
    if (!Z.uiRefs?.thinkLevelSelect) return;
    const sel = Z.uiRefs.thinkLevelSelect;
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
    if (!Z.uiRefs?.searchToolCtrl || !Z.uiRefs?.urlToolCtrl) return;
    const prefs = Z.db.store.prefs;
    const isGemma = /^models\/gemma/i.test(String(prefs.modelId || ''));
    const searchOn = !isGemma && Boolean(prefs.useGoogleSearch);
    const urlOn = Boolean(prefs.useUrlContext);
    const drvOn = Boolean(prefs.uploadMediaToDrive);

    Z.uiRefs.searchToolCtrl.input.disabled = isGemma;
    Z.uiRefs.searchToolCtrl.input.checked = searchOn;
    Z.uiRefs.searchToolCtrl.row.classList.toggle('is-disabled', isGemma);
    Z.uiRefs.searchToolCtrl.row.classList.toggle('is-on', searchOn);
    Z.uiRefs.searchToolCtrl.subEl.textContent = isGemma ? 'Unavailable on Gemma' : 'Web grounding & citations';

    Z.uiRefs.urlToolCtrl.input.checked = urlOn;
    Z.uiRefs.urlToolCtrl.row.classList.toggle('is-on', urlOn);

    if (Z.uiRefs.driveToolCtrl) {
      Z.uiRefs.driveToolCtrl.input.checked = drvOn;
      Z.uiRefs.driveToolCtrl.row.classList.toggle('is-on', drvOn);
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
        Z.uiRefs.driveToolCtrl.subEl.textContent = parts.length
          ? `On (${typeStr}) · ${parts.join(' · ')}`
          : `On (${typeStr}) · Drive sync`;
        Z.uiRefs.driveToolCtrl.subEl.title = `Allowed Drive uploads: ${allowed.length ? allowed.join(', ') : 'none (all local)'}`
          + (cfg ? `\nPDF split: <= ${cfg.maxPages}p (~${((cfg.maxPages * cfg.perPage) + 1).toLocaleString('en-US')} tok @ ${cfg.perPage} tok/p) · <= ${Math.round(cfg.maxBytes / 1048576)}MB` : '');
      } else {
        Z.uiRefs.driveToolCtrl.subEl.textContent = 'Off · all media stays local';
        Z.uiRefs.driveToolCtrl.subEl.title = 'Images, videos, PDFs, and generated media remain strictly in Local IndexedDB';
      }
    }
    if (Z.uiRefs.runSettingsBadges) {
      const chips = [];
      if (searchOn) chips.push(h('span', { className: 'zs-rs-badge', textContent: 'Search' }));
      if (urlOn) chips.push(h('span', { className: 'zs-rs-badge', textContent: 'URL' }));
      if (drvOn) chips.push(h('span', { className: 'zs-rs-badge', textContent: 'Drive' }));
      Z.uiRefs.runSettingsBadges.replaceChildren(...chips);
    }
  }

  function syncRunSettingsUi() {
    Z.uiRefs?.syncRunSettingsParams?.();
  }

  function renderModelSelect() {
    if (!Z.uiRefs) return;
    const prefs = Z.db.store.prefs;
    const models = Z.rpc?.state?.models || [];
    const sel = Z.uiRefs.modelSelect;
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
    if (Z.uiRefs.modelCardTitleEl) Z.uiRefs.modelCardTitleEl.textContent = displayModelName;
    if (Z.uiRefs.modelCardSubEl) Z.uiRefs.modelCardSubEl.textContent = activeMeta?.id || prefs.modelId;
    const emptyHeading = Z.uiRefs.chatCol?.querySelector?.('.zs-empty-state h2');
    if (emptyHeading && emptyHeading.textContent !== displayModelName && emptyHeading.textContent !== 'Loading studio...') {
      emptyHeading.textContent = displayModelName;
    }
    renderThinkingLevelSelect();
    syncToolsUi();
    syncRunSettingsUi();
    Z.uiRefs?.syncCliFooter?.();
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
    Z.uiCtrl?.openPromptEditorModal?.(newPrompt);
    return newId;
  }

  function clearTreeDndVisuals() {
    draggingTreeItem = null;
    for (const box of [Z.uiRefs?.promptsListBox]) {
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
    closeMoveMenu();
    Z.emit('popovers:closeOthers', 'moveMenu');

    const host = Z.uiRefs?.portalEl || document.getElementById('__zero_portal') || document.getElementById('__zero_root') || document.body;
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
          createNewPromptHelper(folder.id);
        },
      }, makeSvg(ICONS.add, 14), h('span', { className: 'zs-move-item-txt', textContent: 'New prompt in folder' })));
      menu.appendChild(h('button', {
        type: 'button',
        className: 'zs-move-item',
        onClick: () => {
          closeMoveMenu();
          renamingFolderKey = `${kind}:${folder.id}`;
          confirmingDeleteFolderKey = null;
          renderPromptsList();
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
            renderPromptsList();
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
          renderPromptsList();
          return;
        }
        Z.db?.toggleFolderCollapsed?.(kind, folder.id);
      },
      onDblclick: (e) => {
        if (e.target?.closest?.('button, input')) return;
        e.stopPropagation();
        renamingFolderKey = fKey;
        confirmingDeleteFolderKey = null;
        renderPromptsList();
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
                      renderPromptsList();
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
                    title: 'New prompt in this folder',
                    onClick: (e) => {
                      e.stopPropagation();
                      createNewPromptHelper(folder.id);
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
                      renderPromptsList();
                    },
                  }, makeSvg(ICONS.edit, 13)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act danger',
                    title: 'Delete folder (items remain in root)',
                    onClick: (e) => {
                      e.stopPropagation();
                      confirmingDeleteFolderKey = fKey;
                      renderPromptsList();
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
    if (!Z.uiRefs) return;
    Z.uiRefs.syncDriveSyncBtn?.();
    if (Z.uiState.activeTab === 'sessions') Z.uiRefs.syncSessionsTab?.();
  }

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
    if (!Z.uiRefs) return;
    const store = Z.db.store;
    const activeChat = Z.db.getActiveChat?.();
    const activeSysId = Z.db.getChatSystemPromptId ? Z.db.getChatSystemPromptId(activeChat) : (store.prefs.activeSystemId ?? null);
    if (store.prefs.activeSystemId !== activeSysId) store.prefs.activeSystemId = activeSysId;
    const q = (Z.uiState.promptFilter || '').trim();
    const qLow = q.toLowerCase();
    const keepScroll = q === prevRenderedPromptsFilterKey;
    const prevScrollTop = keepScroll ? (Z.uiRefs.promptsListBox?.scrollTop || 0) : 0;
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
      const firstLine = Z.uiCtrl?.getFirstLinePreview?.(p.text) || '';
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
        confirmingDeleteFolderKey = null;
        Z.uiCtrl?.openPromptEditorModal?.(p);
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

                      Z.io?.exportPromptMarkdown?.(p.id);
                    },
                  }, makeSvg(ICONS.download, 14)),
                  h('button', {
                    type: 'button',
                    className: 'zs-nav-act danger',
                    title: 'Delete prompt',
                    onClick: (e) => {
                      e.stopPropagation();

                      confirmingDeletePromptId = p.id;
                      confirmingDeleteFolderKey = null;
                      renderPromptsList();
                    },
                  }, makeSvg(ICONS.trash, 14))
                )
          )
        )
      );
      setupTreeItemDrag(row, 'prompt', p, () => Z.uiRefs?.promptsListBox);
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

    Z.uiRefs?.syncSystemBar?.();
    Z.uiRefs?.syncCliFooter?.();
    Z.uiRefs?.syncPromptsEditor?.();
    if (!noneRow && !hasTreeContent) {
      Z.uiRefs.promptsListBox?.replaceChildren(
        h('div', { style: 'padding:12px 10px; font-size:12px; color:var(--ais-muted, #9aa0a6);', textContent: 'No prompts match search' })
      );
    } else if (Z.uiRefs.promptsListBox) {
      Z.uiRefs.promptsListBox.replaceChildren(...listNodes);
      if (keepScroll && Z.uiRefs.promptsListBox.scrollTop !== prevScrollTop) {
        Z.uiRefs.promptsListBox.scrollTop = prevScrollTop;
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

  const NEO_ASCII_TOP = [
    '  ___                   _      ',
    ' / __| ___  ___  __ _  | | ___ ',
    '| (_ |/ _ \\/ _ \\/ _` | | |/ -_)',
    ' \\___|\\___/\\___/\\__, | |_|\\___|',
    '                |___/          ',
  ].join('\n');

  const NEO_ASCII_BOT = [
    '   _    ___    ___  _              _  _      ',
    '  /_\\  |_ _|  / __|| |_  _  _   __| |(_) ___ ',
    ' / _ \\  | |   \\__ \\|  _|| || | / _` || |/ _ \\',
    '/_/ \\_\\|___|  |___/ \\__| \\_,_| \\__,_||_|\\___/',
  ].join('\n');

  const NEO_STORM_SWATCHES = [
    '#16161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6',
    '#414868', '#ff899d', '#b9f27c', '#ffc777', '#89b4fa', '#c099ff', '#2ac3de', '#c0caf5',
  ];

  const NEO_BOOT_CMDS = [
    ['/model', 'Switch active Gemini model (Ctrl+M)'],
    ['/think', 'Adjust reasoning / thinking tier'],
    ['/drive', 'Browse & sync Google AI Studio Drive'],
    ['/exit', 'Return to native Google AI Studio'],
    ['/help', 'All slash commands & shortcuts'],
  ];


  function getThinkTierKey(lvl) {
    const n = Number(lvl);
    if (n === 3 || n === 5) return 'high';
    if (n === 2) return 'med';
    if (n === 1 || n === 4) return 'low';
    if (n === 6) return 'off';
    return 'med';
  }

  function buildNeofetchBootNode() {
    const prefs = Z.db?.store?.prefs || {};
    const activeModelId = prefs.modelId || '';
    const activeModelName = Z.rpc?.getModelMeta?.(activeModelId)?.name
      || String(activeModelId || '').replace(/^models\//, '')
      || 'Playground';
    const lvl = Z.rpc?.getEffectiveThinkingLevel?.(activeModelId);
    const labels = Z.rpc?.THINKING_LEVEL_LABELS || { 6: 'None', 4: 'Minimal', 1: 'Low', 2: 'Medium', 3: 'High', 5: 'Extra High' };
    const thinkLabel = (lvl !== null && lvl !== undefined) ? (labels[lvl] || `L${lvl}`) : 'Default';
    const thinkTier = getThinkTierKey(lvl);
    const activeSys = Z.db?.getActiveSystemPrompt?.();
    const activeChat = Z.db?.getActiveChat?.();
    const linked = Boolean(activeChat?.linkedDriveId);

    const specRow = (key, val, cls = '', extra = null) => h('div', { className: 'cli-neo-row' },
      h('span', { className: 'cli-neo-key', textContent: `${key}:` }),
      h('span', { className: `cli-neo-val${cls ? ' ' + cls : ''}`, textContent: val, ...(extra || {}) })
    );

    return h('div', { className: 'zs-empty-state cli-neofetch' },
      h('div', { className: 'cli-neo-art-wrap', 'aria-label': 'Google AI Studio' },
        h('pre', { className: 'cli-neo-ascii cli-neo-ascii-top', textContent: NEO_ASCII_TOP }),
        h('pre', { className: 'cli-neo-ascii cli-neo-ascii-bot', textContent: NEO_ASCII_BOT })
      ),
      h('div', { className: 'cli-neo-info' },
        h('div', { className: 'cli-neo-host' },
          h('span', { textContent: 'remake' }),
          h('span', { className: 'cli-neo-at', textContent: '@' }),
          h('span', { className: 'cli-neo-dom', textContent: 'google-ai-studio' })
        ),
        h('div', { className: 'cli-neo-rule', textContent: '------------------------' }),
        specRow('App', 'RE-Remake v0.7.0', 'is-cyan'),
        specRow('Model', activeModelName),
        specRow('Thinking', thinkLabel, '', { 'data-think-tier': thinkTier }),
        specRow('System', activeSys?.title || 'None', activeSys?.title ? 'is-cyan' : 'is-muted'),
        specRow('Storage', 'IndexedDB (ais_reremake_db_v1)', 'is-muted'),
        specRow('Drive', linked ? 'Linked & ready' : 'Local-only session', linked ? 'is-ok' : 'is-muted'),
        h('div', { className: 'cli-neo-cmds' },
          h('div', { className: 'cli-neo-cmds-lbl', textContent: 'Commands' }),
          ...NEO_BOOT_CMDS.map(([cmd, desc]) =>
            h('button', {
              type: 'button',
              className: 'cli-neo-cmd-row',
              onClick: () => Z.uiRefs?.runSlashCommand?.(cmd),
            },
              h('span', { className: 'cli-neo-cmd-name', textContent: cmd }),
              h('span', { className: 'cli-neo-cmd-desc', textContent: desc })
            )
          )
        ),
        h('div', { className: 'cli-neo-swatches', 'aria-hidden': 'true' },
          ...NEO_STORM_SWATCHES.map((hex) => h('span', { className: 'cli-neo-sw', style: `background:${hex};` }))
        )
      )
    );
  }


  function renderChatMessages() {
    if (!Z.uiRefs) return;
    Z.perf?.cancelHydration?.();
    if (!Z.db?.store?.ready) {
      Z.uiRefs.titleInput.value = '';
      Z.uiRefs.syncTopTitleUi?.();
      Z.uiRefs.chatCol.replaceChildren(
        h('div', { className: 'zs-empty-state' },
          h('h2', { textContent: 'Loading studio...' }),
          h('p', { textContent: 'Opening local IndexedDB workspace.' })
        )
      );
      return;
    }
    const chat = Z.db.getActiveChat();
    if (!chat) {
      Z.uiRefs.titleInput.value = '';
      Z.uiRefs.syncTopTitleUi?.();
      Z.uiRefs.chatCol.replaceChildren();
      renderChatsList();
      return;
    }
    Z.uiRefs.titleInput.value = chat.title || '';
    Z.uiRefs.syncTopTitleUi?.();
    if (!Z.db.store.bodies.has(chat.id)) {
      if ((chat.messageCount || 0) > 0) {
        Z.uiRefs.chatCol.replaceChildren(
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
      Z.uiRefs.chatCol.replaceChildren(buildNeofetchBootNode());
      renderChatsList();
      Z.emit('chat:rendered', { chatId: chat.id, count: 0 });
      Z.minimap?.scheduleUpdate?.();
      return;
    }

    const pairAdapter = Z.getTurnPairAdapter?.() || null;
    const logicalEntries = pairAdapter?.groupMessages
      ? pairAdapter.groupMessages(messages)
      : (() => {
          const out = [];
          for (let i = 0; i < messages.length; i++) {
            if (messages[i]) out.push({ type: 'single', m: messages[i], idx: i });
          }
          return out;
        })();

    const total = logicalEntries.length;
    const minVirtTurns = Z.perf?.TURN_VIRT_MIN_TURNS || 36;
    const keptSlots = Z.perf?.MAX_KEPT_SLOTS || 28;
    const useProgressive = total > minVirtTurns && Boolean(Z.turns?.buildPlaceholderTurnCard) && Boolean(Z.perf?.scheduleHydration);
    const immediateStart = useProgressive ? Math.max(0, total - keptSlots) : 0;

    const turnNodes = logicalEntries.map((entry, k) => {
      if (entry.type === 'pair' && pairAdapter) {
        const { mA, mB, idxA } = entry;
        const editingAny = Z.uiState.editingTurnId === mA.id || Z.uiState.editingTurnId === mB.id;
        if (useProgressive && k < immediateStart && !editingAny && !mA.isStreaming && !mB.isStreaming && pairAdapter.buildPlaceholderPair) {
          return pairAdapter.buildPlaceholderPair(mA, mB);
        }
        if (pairAdapter.buildPair) return pairAdapter.buildPair(mA, mB, idxA, chat, messages);
      }
      const m = entry.m || entry.mA;
      const idx = entry.idx ?? entry.idxA ?? 0;
      if (useProgressive && k < immediateStart && Z.uiState.editingTurnId !== m.id && !m.isStreaming) {
        return Z.turns.buildPlaceholderTurnCard(m);
      }
      if (Z.turns?.buildTurnCard) return Z.turns.buildTurnCard(m, idx, chat, messages);
      return h('div', { className: `zs-turn role-${m.role}`, 'data-msg-id': m.id },
        h('div', { className: 'zs-author-row' }, h('span', { className: 'zs-author-name', textContent: m.role === 'user' ? 'User' : 'Model' })),
        h('div', { className: 'zs-md zs-turn-body', textContent: m.text || '' })
      );
    });

    Z.uiRefs.chatCol.replaceChildren(...turnNodes);
    renderChatsList();
    updateComposerButtons();
    if (Z.uiState.activeFind?.chatId === chat.id && Z.uiState.activeFind?.query) {
      reapplyActiveFindOnNode(Z.uiRefs.chatCol);
      syncFindBarUi();
    } else if (Z.uiState.activeFind?.chatId && Z.uiState.activeFind.chatId !== chat.id) {
      clearActiveFind(true);
    } else {
      syncFindBarUi();
    }
    Z.perf?.scheduleHydration?.(Z.uiRefs.scroller, Z.uiRefs.chatCol);
    Z.emit('chat:rendered', { chatId: chat.id, count: messages.length });
    syncJumpBottomBtn();
    requestAnimationFrame(() => {
      Z.minimap?.updateLayout?.(true);
      Z.turns?.syncPinnedSubheads?.();
      syncJumpBottomBtn();
    });
  }

  function jumpToTurnById(msgId, expandThought = false) {
    const sc = Z.uiRefs?.scroller;
    const col = Z.uiRefs?.chatCol;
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


  const WIDTH_PRESETS = [
    [560, 'Narrow'],
    [760, 'Compact'],
    [1000, 'Standard'],
    [1320, 'Wide'],
    [1800, '100%'],
  ];

  function closeSettingsModal() {
    Z.uiState.settingsOpen = false;
    if (Z.uiState.activeTab === 'settings') Z.uiRefs?.switchTab?.('current');
    return true;
  }

  function renderStudioPopover() {
    Z.uiRefs?.syncSettingsTab?.();
  }

  function openSettingsModal(_initialTab = null) {
    if (!Z.uiRefs?.switchTab) return;
    Z.uiState.settingsOpen = true;
    Z.uiRefs.switchTab('settings');
  }

  function syncBottomToggles() {
    if (!Z.uiRefs) return;
    const prefs = Z.db?.store?.prefs || {};
    if (Z.uiRefs.collapseCodeBtn) {
      const col = Boolean(prefs.collapseAllCode);
      Z.uiRefs.collapseCodeBtn.classList.toggle('is-active', col);
      Z.uiRefs.collapseCodeBtn.classList.toggle('active', col);
      Z.uiRefs.collapseCodeBtn.title = col ? 'Expand all code blocks in this chat' : 'Collapse all code blocks in this chat';
      const p = Z.uiRefs.collapseCodeBtn.querySelector('path');
      if (p) p.setAttribute('d', col ? ICONS.codeExpand : ICONS.codeCollapse);
    }
    if (Z.uiRefs.hideThoughtsBtn) {
      const hid = Boolean(prefs.hideThoughtsCtx);
      Z.uiRefs.hideThoughtsBtn.classList.toggle('is-danger-active', hid);
      Z.uiRefs.hideThoughtsBtn.title = hid
        ? 'Unprotected thoughts are excluded from context (click to include)'
        : 'Exclude all unprotected model thoughts from AI context';
      const p = Z.uiRefs.hideThoughtsBtn.querySelector('path');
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
    if (!Z.uiRefs?.composerTa || !Z.db?.store?.ready) return;
    const cid = Z.db.store.prefs.activeChatId;
    if (cid) Z.db.setChatDraft?.(cid, Z.uiRefs.composerTa.value || '', true);
  }

  function syncComposerDraftForActiveChat(forceRestore = false) {
    if (!Z.uiRefs?.composerTa || !Z.db?.store?.ready) return;
    const cid = Z.db.store.prefs.activeChatId || null;
    if (!forceRestore && cid === loadedDraftChatId) return;
    loadedDraftChatId = cid;
    const saved = cid ? (Z.db.getChatDraft?.(cid) || '') : '';
    if (Z.uiRefs.composerTa.value !== saved) {
      Z.uiRefs.composerTa.value = saved;
      if (Z.uiRefs.composerTa.dataset?.zsVcActive !== '1') {
        autoResize(Z.uiRefs.composerTa, 18, 210);
      }
    }
    Z.uiCtrl?.renderComposerAttachments?.();
    Z.tokens?.scheduleDraftTokenRefresh?.();
  }

  function syncJumpBottomBtn() {
    const btn = Z.uiRefs?.jumpBottomBtn;
    const sc = Z.uiRefs?.scroller;
    const col = Z.uiRefs?.chatCol;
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
    const sc = Z.uiRefs?.scroller;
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
    const sc = Z.uiRefs?.scroller;
    const col = Z.uiRefs?.chatCol;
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
    if (!Z.uiRefs) return;
    renderChatsList();
    renderChatMessages();
    if (Z.db?.store?.ready) syncComposerDraftForActiveChat();
    Z.uiRefs.syncRunSettingsParams?.();
    Z.uiRefs.syncLargePasteBtn?.();
    renderPromptsList();
    Z.uiRefs.syncSystemBar?.();
    renderModelSelect();
    renderStatus();
    renderStudioPopover();
    updateComposerButtons();
    syncBottomToggles();
    Z.themes?.applyThemeAndLayout?.();
  }

  const ctrlState = {
    get renamingFolderKey() { return renamingFolderKey; },
    set renamingFolderKey(v) { renamingFolderKey = v; },
    get confirmingDeletePromptId() { return confirmingDeletePromptId; },
    set confirmingDeletePromptId(v) { confirmingDeletePromptId = v; },
    get confirmingDeleteSnippetId() { return confirmingDeleteSnippetId; },
    set confirmingDeleteSnippetId(v) { confirmingDeleteSnippetId = v; },
    get confirmingDeleteFolderKey() { return confirmingDeleteFolderKey; },
    set confirmingDeleteFolderKey(v) { confirmingDeleteFolderKey = v; },
    get activeMoveMenuEl() { return activeMoveMenuEl; },
    set activeMoveMenuEl(v) { activeMoveMenuEl = v; },
    get moveMenuTriggerEl() { return moveMenuTriggerEl; },
    set moveMenuTriggerEl(v) { moveMenuTriggerEl = v; },
  };

  function clearConfirmStates() {
    const hadPr = confirmingDeletePromptId !== null || Boolean(confirmingDeleteFolderKey?.startsWith('prompt:'));
    const hadSn = confirmingDeleteSnippetId !== null;
    confirmingDeletePromptId = null;
    confirmingDeleteSnippetId = null;
    confirmingDeleteFolderKey = null;
    return { hadPr, hadSn };
  }

  Z.uiCtrl = {
    state: ctrlState,
    clearConfirmStates,
    WIDTH_PRESETS,
    isPlaygroundRoute,
    hasNativeShellContainer,
    appendMarkedSnippet,
    appendMarkedRegex,
    appendMarkedMultiline,
    appendMarkedInline,
    findPromptMatch,
    captureSelectionBookmarkMeta,
    jumpToBookmark,
    toggleTurnBookmark,
    reapplyActiveFindOnNode,
    clearActiveFind,
    syncFindBarUi,
    stepToActiveFindHit,
    openSearchResult,
    buildNeofetchBootNode,
    getThinkTierKey,
    renderStatus,
    updateComposerButtons,
    renderThinkingLevelSelect,
    syncToolsUi,
    syncRunSettingsUi,
    renderModelSelect,
    closeMoveMenu,
    createNewChatHelper,
    createNewPromptHelper,
    deleteChatInteractive,
    deletePromptInteractive,
    bindListRootDropHandlers,
    openTreeActionMenu,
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
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 07a_workspace_controller.js <<<<<<<<<<<<<<<<<<<<
