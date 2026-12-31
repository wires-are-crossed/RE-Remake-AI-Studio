// >>>>>>>>>>>>>>>>>>>> MODULE: 15_ext_compact.js >>>>>>>>>>>>>>>>>>>>

/* === EXTENSION MODULE 15: CONVERSATION COMPACTION (/compact) ===
 * Default-OFF opt-in Layer 2 extension providing non-destructive conversation
 * summarization ("Apply & Hide Above" + "Open in New Clean Chat").
 * Registers via core extension hooks without coupling core modules (00..11).
 */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('15_ext_compact', { name: 'Conversation Compaction Extension' })) return;

  const { h, uid } = Z.dom;
  const EXT_KEY = 'enableCompact';
  const MAX_TRANSCRIPT_CHARS = 180000;
  const DEFAULT_KEEP_RECENT = 2;
  const MAX_KEEP_RECENT = 50;
  const COMPACT_SYSTEM_PROMPT = [
    'You are summarizing an earlier segment of a conversation so the assistant can continue seamlessly with reduced context tokens.',
    'Produce a concise, factual engineering handoff summary preserving:',
    '1. User goal, constraints, and confirmed decisions.',
    '2. Exact file paths, function/symbol names, API contracts, and data shapes mentioned.',
    '3. Key technical findings, bugs/errors encountered, and verified fixes.',
    '4. Current status and pending next steps.',
    'Avoid filler, meta-commentary, or inventing facts not present in the transcript.',
  ].join('\n');

  let activeModalClose = null;

  function injectStyles() {
    if (document.getElementById('__zero_ext_compact_css')) return true;
    const root = document.head || document.documentElement;
    if (!root) return false;
    const st = document.createElement('style');
    st.id = '__zero_ext_compact_css';
    st.textContent = `
      .zs-compact-backdrop {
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
      .zs-compact-modal {
        width: min(740px, calc(100vw - 24px));
        max-height: min(86vh, 780px);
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
      .zs-compact-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-bottom: 8px;
        border-bottom: 1px solid var(--cli-rule, #292e42);
      }
      .zs-compact-title-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .zs-compact-title {
        font-size: 13px;
        font-weight: 700;
        color: var(--cli-blue, #7aa2f7);
        white-space: nowrap;
      }
      .zs-compact-status {
        font-size: 11px;
        padding: 1px 6px;
        border-radius: 2px;
        border: 1px solid var(--cli-border, #414868);
        color: var(--cli-muted, #565f89);
        white-space: nowrap;
      }
      .zs-compact-status.is-live {
        color: var(--cli-cyan, #7dcfff);
        border-color: rgba(125, 207, 255, 0.45);
        background: rgba(125, 207, 255, 0.08);
      }
      .zs-compact-status.is-ok {
        color: var(--cli-green, #9ece6a);
        border-color: rgba(158, 206, 106, 0.45);
        background: rgba(158, 206, 106, 0.08);
      }
      .zs-compact-status.is-warn {
        color: var(--cli-yellow, #e0af68);
        border-color: rgba(224, 175, 104, 0.45);
        background: rgba(224, 175, 104, 0.08);
      }
      .zs-compact-status.is-err {
        color: var(--cli-red, #f7768e);
        border-color: rgba(247, 118, 142, 0.45);
        background: rgba(247, 118, 142, 0.08);
      }
      .zs-compact-close {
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
      .zs-compact-close:hover {
        background: var(--cli-row-sel, #292e42);
        border-color: var(--cli-border, #414868);
        color: #fff;
      }
      .zs-compact-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 12px;
      }
      .zs-compact-field {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .zs-compact-field label {
        color: var(--cli-muted, #565f89);
        white-space: nowrap;
        font-size: 11px;
      }
      .zs-compact-num {
        width: 56px;
        padding: 4px 6px;
        border: 1px solid var(--cli-border, #414868);
        border-radius: 2px;
        background: var(--cli-bg-deep, #16161e);
        color: var(--cli-fg-bright, #c0caf5);
        font: inherit;
        box-sizing: border-box;
      }
      .zs-compact-select {
        max-width: 260px;
        min-width: 150px;
        padding: 4px 8px;
        border: 1px solid var(--cli-border, #414868);
        border-radius: 2px;
        background: var(--cli-bg-deep, #16161e);
        color: var(--cli-fg-bright, #c0caf5);
        font: inherit;
        box-sizing: border-box;
      }
      .zs-compact-focus {
        width: 100%;
        padding: 6px 9px;
        border: 1px solid var(--cli-border, #414868);
        border-radius: 2px;
        background: var(--cli-bg-deep, #16161e);
        color: var(--cli-fg-bright, #c0caf5);
        font: inherit;
        box-sizing: border-box;
      }
      .zs-compact-focus:focus,
      .zs-compact-num:focus,
      .zs-compact-select:focus,
      .zs-compact-preview:focus {
        outline: none;
        border-color: var(--cli-blue, #7aa2f7);
      }
      .zs-compact-stats {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        padding: 6px 9px;
        background: var(--cli-bg-deep, #16161e);
        border: 1px solid var(--cli-rule, #292e42);
        border-radius: 2px;
        font-size: 11.5px;
      }
      .zs-compact-scope-pill {
        color: var(--cli-cyan, #7dcfff);
      }
      .zs-compact-savings {
        color: var(--cli-green, #9ece6a);
      }
      .zs-compact-banner {
        display: none;
        padding: 6px 9px;
        border-radius: 2px;
        border: 1px solid rgba(224, 175, 104, 0.45);
        background: rgba(224, 175, 104, 0.1);
        color: var(--cli-yellow, #e0af68);
        font-size: 11.5px;
        line-height: 1.4;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .zs-compact-banner.is-visible { display: block; }
      .zs-compact-banner.is-error {
        border-color: rgba(247, 118, 142, 0.45);
        background: rgba(247, 118, 142, 0.1);
        color: var(--cli-red, #f7768e);
      }
      .zs-compact-preview {
        flex: 1 1 auto;
        min-height: 190px;
        max-height: 46vh;
        width: 100%;
        padding: 10px 12px;
        box-sizing: border-box;
        resize: vertical;
        border: 1px solid var(--cli-border, #414868);
        border-radius: 2px;
        background: var(--cli-bg, #1a1b26);
        color: var(--cli-fg-bright, #c0caf5);
        font: inherit;
        font-size: 12px;
        line-height: 1.5;
      }
      .zs-compact-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding-top: 6px;
        border-top: 1px solid var(--cli-rule, #292e42);
      }
      .zs-compact-actions-left,
      .zs-compact-actions-right {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
      }
      #__zero_root .zs-compact-badge {
        display: inline-flex;
        align-items: center;
        padding: 0 6px;
        height: 18px;
        border-radius: 2px;
        border: 1px solid rgba(125, 207, 255, 0.4);
        background: rgba(125, 207, 255, 0.1);
        color: var(--cli-cyan, #7dcfff);
        font-family: var(--cli-mono, monospace);
        font-size: 10.5px;
        font-weight: 600;
        white-space: nowrap;
      }
      #__zero_root .zs-compact-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin: 4px 0 8px;
        padding: 5px 10px;
        border: 1px solid rgba(125, 207, 255, 0.28);
        border-left: 3px solid var(--cli-cyan, #7dcfff);
        border-radius: 2px;
        background: rgba(125, 207, 255, 0.06);
        color: var(--cli-fg, #a9b1d6);
        font-family: var(--cli-mono, monospace);
        font-size: 11.5px;
      }
      #__zero_root .zs-compact-bar-txt {
        color: var(--cli-cyan, #7dcfff);
        min-width: 0;
      }
      #__zero_root .zs-compact-restore-btn {
        padding: 2px 8px;
        border: 1px solid var(--cli-border-strong, #565f89);
        border-radius: 2px;
        background: var(--cli-panel, #1f2335);
        color: var(--cli-fg-bright, #c0caf5);
        font-family: var(--cli-mono, monospace);
        font-size: 11px;
        cursor: pointer;
        white-space: nowrap;
      }
      #__zero_root .zs-compact-restore-btn:hover:not(:disabled) {
        border-color: var(--cli-cyan, #7dcfff);
        color: #fff;
        background: var(--cli-row-sel, #292e42);
      }
      #__zero_root .zs-compact-restore-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      @media (max-width: 680px) {
        .zs-compact-modal { padding: 12px; }
        .zs-compact-field { width: 100%; }
        .zs-compact-select { max-width: 100%; width: 100%; min-width: 0; flex: 1 1 auto; }
      }
      @media (max-height: 620px) {
        .zs-compact-preview { min-height: 120px; max-height: 36vh; }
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

  function makeCompactIcon(size = 15) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M7.41 18.59 8.83 20 12 16.83 15.17 20l1.41-1.41L12 14l-4.59 4.59zm9.18-13.18L15.17 4 12 7.17 8.83 4 7.41 5.41 12 10l4.59-4.59zM4 11h16v2H4z');
    svg.appendChild(p);
    return svg;
  }

  function fmtTok(n) {
    const num = Math.max(0, Math.round(Number(n) || 0));
    if (Z.tokens?.formatTokCompact) return Z.tokens.formatTokCompact(num);
    if (num >= 1000) return `${(num / 1000).toFixed(1)}k`;
    return String(num);
  }

  function estimateMsgTokens(m) {
    if (!m) return 0;
    const info = Z.tokens?.getMessageTokenInfo?.(m);
    if (info && Number(info.sent) > 0) return Number(info.sent);
    if (info && Number(info.effBodyTokens) > 0) return Number(info.effBodyTokens);
    const txt = Z.tokens?.getEffectiveMessageText ? Z.tokens.getEffectiveMessageText(m) : String(m.text || '');
    const attChars = Array.isArray(m.attachments)
      ? m.attachments.reduce((sum, a) => sum + ((a && !a.hidden && a.kind === 'text') ? String(a.text || '').length : 0), 0)
      : 0;
    const totalChars = txt.length + attChars;
    return totalChars > 0 ? Math.max(1, Math.ceil(totalChars / 4)) : 0;
  }

  function estimateTextTokens(text) {
    const s = String(text || '');
    if (!s.trim()) return 0;
    const info = Z.tokens?.getTextTokenInfo?.(s, 'model');
    if (info && Number(info.tokens) > 0) return Number(info.tokens);
    return Math.max(1, Math.ceil(s.length / 4));
  }

  function isEligibleTurn(m) {
    if (!m || m.hidden || m.shielded || m.compactedIntoId || m.isStreaming) return false;
    const hasText = String(m.text || '').trim().length > 0;
    const hasAtt = Array.isArray(m.attachments) && m.attachments.some((a) => a && !a.hidden);
    return hasText || hasAtt;
  }

  function clampKeepRecent(raw) {
    const s = String(raw ?? '').trim();
    if (s === '') return DEFAULT_KEEP_RECENT;
    const n = Number(s);
    if (!Number.isFinite(n)) return DEFAULT_KEEP_RECENT;
    return Math.max(0, Math.min(MAX_KEEP_RECENT, Math.floor(n)));
  }

  function computeCompactPlan(messages, { upToIdx = null, keepRecent = DEFAULT_KEEP_RECENT } = {}) {
    const list = Array.isArray(messages) ? messages : [];
    const keep = clampKeepRecent(keepRecent);
    let targetIndices = [];
    let shieldedSkippedCount = 0;

    if (upToIdx !== null && upToIdx !== undefined) {
      const rawNum = Number(upToIdx);
      const bound = Number.isFinite(rawNum) ? Math.min(list.length - 1, Math.floor(rawNum)) : -1;
      if (bound < 0) {
        return {
          ok: false,
          reason: 'Select a valid turn to compact.',
          targetIndices: [],
          targetMessages: [],
          insertAtIdx: 0,
          estBeforeTokens: 0,
          keptCount: 0,
          shieldedSkippedCount: 0,
          keepRecent: keep,
          upToIdx: null,
        };
      }
      for (let i = 0; i <= bound; i++) {
        const m = list[i];
        if (!m || m.hidden || m.compactedIntoId || m.isStreaming) continue;
        if (m.shielded) {
          shieldedSkippedCount++;
          continue;
        }
        if (isEligibleTurn(m)) targetIndices.push(i);
      }
      if (!targetIndices.length) {
        return {
          ok: false,
          reason: 'No uncompacted active turns found up to that turn.',
          targetIndices: [],
          targetMessages: [],
          insertAtIdx: bound + 1,
          estBeforeTokens: 0,
          keptCount: 0,
          shieldedSkippedCount,
          keepRecent: keep,
          upToIdx: bound,
        };
      }
    } else {
      const eligibleIndices = [];
      for (let i = 0; i < list.length; i++) {
        if (isEligibleTurn(list[i])) eligibleIndices.push(i);
      }
      if (eligibleIndices.length <= keep) {
        return {
          ok: false,
          reason: keep > 0
            ? `Need more than ${keep} active turn${keep === 1 ? '' : 's'} to compact (found ${eligibleIndices.length}).`
            : 'No active turns available to compact.',
          targetIndices: [],
          targetMessages: [],
          insertAtIdx: list.length,
          estBeforeTokens: 0,
          keptCount: eligibleIndices.length,
          shieldedSkippedCount: 0,
          keepRecent: keep,
          upToIdx: null,
        };
      }
      targetIndices = eligibleIndices.slice(0, eligibleIndices.length - keep);
      const lastEligibleCut = targetIndices[targetIndices.length - 1];
      for (let i = 0; i <= lastEligibleCut; i++) {
        if (list[i] && !list[i].hidden && list[i].shielded) shieldedSkippedCount++;
      }
    }

    const lastTargetIdx = targetIndices[targetIndices.length - 1];
    const targetSet = new Set(targetIndices);
    let keptCount = 0;
    for (let i = 0; i < list.length; i++) {
      if (targetSet.has(i)) continue;
      const m = list[i];
      if (!m || m.hidden || m.compactedIntoId) continue;
      if (i > lastTargetIdx || m.shielded) keptCount++;
    }

    const targetMessages = targetIndices.map((i) => list[i]);
    const estBeforeTokens = targetMessages.reduce((sum, m) => sum + estimateMsgTokens(m), 0);

    return {
      ok: true,
      reason: '',
      targetIndices,
      targetMessages,
      lastTargetIdx,
      insertAtIdx: lastTargetIdx + 1,
      estBeforeTokens,
      keptCount,
      shieldedSkippedCount,
      keepRecent: keep,
      upToIdx: (upToIdx !== null && upToIdx !== undefined) ? Math.min(list.length - 1, Math.floor(Number(upToIdx))) : null,
    };
  }

  function buildCompactionTranscript(targetMessages, { maxChars = MAX_TRANSCRIPT_CHARS } = {}) {
    const blocks = [];
    for (let i = 0; i < (targetMessages || []).length; i++) {
      const m = targetMessages[i];
      if (!m) continue;
      const header = m.isCompactSummary
        ? '[Previous Summary]'
        : (m.role === 'model' ? '[Model]' : '[User]');
      const parts = [];
      if (Array.isArray(m.attachments)) {
        for (const a of m.attachments) {
          if (!a || a.hidden) continue;
          const kind = a.kind || 'file';
          const name = a.name || 'attachment';
          if (kind === 'text' && a.text) {
            parts.push(`[Attachment: ${name} (${kind})]\n${String(a.text)}`);
          } else {
            parts.push(`[Attachment: ${name} (${kind})]`);
          }
        }
      }
      const body = Z.tokens?.getEffectiveMessageText
        ? Z.tokens.getEffectiveMessageText(m)
        : String(m.text || '');
      if (body.trim()) parts.push(body.trim());
      if (parts.length) blocks.push(`${header}\n${parts.join('\n\n')}`);
    }
    const joined = blocks.join('\n\n---\n\n');
    if (joined.length <= maxChars) return joined;
    const headLen = Math.floor(maxChars * 0.45);
    const tailLen = Math.floor(maxChars * 0.45);
    const omitted = joined.length - headLen - tailLen;
    return `${joined.slice(0, headLen)}\n\n[... ${omitted} characters omitted from middle for compaction limit ...]\n\n${joined.slice(joined.length - tailLen)}`;
  }

  function buildCompactionUserPrompt(targetMessages, focusText = '') {
    const transcript = buildCompactionTranscript(targetMessages);
    const focus = String(focusText || '').trim();
    const parts = [
      'Summarize the following conversation transcript into a concise continuity summary.',
    ];
    if (focus) parts.push(`Special focus: ${focus}`);
    parts.push(`<transcript>\n${transcript}\n</transcript>`);
    return parts.join('\n\n');
  }

  function cloneTurnForNewChat(m) {
    const copy = { ...m, id: uid('msg'), isStreaming: false };
    delete copy._zsMsgTokMemo;
    if (Array.isArray(m.attachments)) copy.attachments = m.attachments.map((a) => ({ ...a }));
    if (Array.isArray(m.omittedCodeBlocks)) copy.omittedCodeBlocks = m.omittedCodeBlocks.slice();
    if (m.groundingData) copy.groundingData = JSON.parse(JSON.stringify(m.groundingData));
    if (m.promptFeedback) copy.promptFeedback = JSON.parse(JSON.stringify(m.promptFeedback));
    if (m.compactMeta && typeof m.compactMeta === 'object') {
      copy.compactMeta = JSON.parse(JSON.stringify(m.compactMeta));
    }
    return copy;
  }

  function applyHideAboveToChat(chat, messages, targetMsgs, summaryText, metaExtra = {}) {
    if (!chat || !Array.isArray(messages) || !Array.isArray(targetMsgs) || !targetMsgs.length) {
      return { ok: false, reason: 'Nothing to compact.' };
    }
    const cleanText = String(summaryText || '').trim();
    if (!cleanText) return { ok: false, reason: 'Summary text is empty.' };

    const targetIdSet = new Set(targetMsgs.map((m) => m?.id).filter(Boolean));
    const liveTargets = [];
    let lastLiveIdx = -1;
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m && targetIdSet.has(m.id) && !m.compactedIntoId && !m.shielded && !m.isStreaming && !m.hidden) {
        liveTargets.push(m);
        lastLiveIdx = i;
      }
    }
    if (!liveTargets.length || lastLiveIdx < 0) {
      return { ok: false, reason: 'Selected turns are no longer available.' };
    }

    const estBefore = liveTargets.reduce((sum, m) => sum + estimateMsgTokens(m), 0);
    const estAfter = estimateTextTokens(cleanText);
    const summaryId = uid('msg');
    const now = Date.now();
    const summaryMsg = {
      id: summaryId,
      role: 'model',
      text: cleanText,
      timestamp: now,
      isCompactSummary: true,
      modelId: metaExtra.modelId || Z.db?.store?.prefs?.modelId || undefined,
      modelName: metaExtra.modelName || undefined,
      compactMeta: {
        createdAt: now,
        compactedIds: liveTargets.map((m) => m.id),
        compactedCount: liveTargets.length,
        estBeforeTokens: estBefore,
        estAfterTokens: estAfter,
        modelId: metaExtra.modelId || Z.db?.store?.prefs?.modelId || null,
        focus: metaExtra.focus ? String(metaExtra.focus).trim() : '',
      },
    };

    for (let i = 0; i < liveTargets.length; i++) {
      const t = liveTargets[i];
      if (!Object.prototype.hasOwnProperty.call(t, 'preCompactHidden')) {
        t.preCompactHidden = Boolean(t.hidden);
      }
      t.hidden = true;
      t.compactedIntoId = summaryId;
    }

    messages.splice(lastLiveIdx + 1, 0, summaryMsg);
    chat.messageCount = messages.length;
    chat.updatedAt = now;
    Z.compactLinks?.syncSummaryCounts?.(messages);
    return { ok: true, summaryMsg, compactedCount: liveTargets.length, estBefore, estAfter };
  }

  async function openCleanChatFromSummary(origChat, origMessages, targetMsgs, summaryText, metaExtra = {}) {
    if (!origChat || !Array.isArray(origMessages) || !Array.isArray(targetMsgs) || !targetMsgs.length) {
      return { ok: false, reason: 'Nothing to compact.' };
    }
    const cleanText = String(summaryText || '').trim();
    if (!cleanText) return { ok: false, reason: 'Summary text is empty.' };

    const targetIdSet = new Set(targetMsgs.map((m) => m?.id).filter(Boolean));
    const liveTargets = [];
    const liveTargetIds = new Set();
    let lastLiveIdx = -1;
    for (let i = 0; i < origMessages.length; i++) {
      const m = origMessages[i];
      if (m && targetIdSet.has(m.id) && !m.compactedIntoId && !m.shielded && !m.isStreaming && !m.hidden) {
        liveTargets.push(m);
        liveTargetIds.add(m.id);
        lastLiveIdx = i;
      }
    }
    if (!liveTargets.length || lastLiveIdx < 0) return { ok: false, reason: 'Selected turns are no longer available.' };

    const estBefore = liveTargets.reduce((sum, m) => sum + estimateMsgTokens(m), 0);
    const estAfter = estimateTextTokens(cleanText);
    const now = Date.now();
    const summaryMsg = {
      id: uid('msg'),
      role: 'model',
      text: cleanText,
      timestamp: now,
      isCompactSummary: true,
      modelId: metaExtra.modelId || Z.db?.store?.prefs?.modelId || undefined,
      modelName: metaExtra.modelName || undefined,
      compactMeta: {
        createdAt: now,
        fromChatId: origChat.id,
        compactedIds: [],
        compactedCount: liveTargets.length,
        estBeforeTokens: estBefore,
        estAfterTokens: estAfter,
        modelId: metaExtra.modelId || Z.db?.store?.prefs?.modelId || null,
        focus: metaExtra.focus ? String(metaExtra.focus).trim() : '',
      },
    };

    const keptSource = [];
    for (let i = 0; i <= lastLiveIdx; i++) {
      const m = origMessages[i];
      if (!m || liveTargetIds.has(m.id)) continue;
      if (!m.hidden && m.shielded && !m.compactedIntoId) keptSource.push(m);
    }
    for (let i = lastLiveIdx + 1; i < origMessages.length; i++) {
      const m = origMessages[i];
      if (!m || liveTargetIds.has(m.id)) continue;
      keptSource.push(m);
    }

    const oldIds = keptSource.map((m) => m?.id || '');
    const clonedKept = keptSource.map(cloneTurnForNewChat);
    Z.compactLinks?.remapCompactionLinks?.(clonedKept, oldIds);

    const newMsgs = [summaryMsg, ...clonedKept];
    Z.ui?.flushActiveDraft?.();
    await Z.db.flushPendingSaves?.();

    if (Z.db?.store?.prefs?.activeChatId !== origChat.id) {
      return { ok: false, reason: 'Active chat changed — close and reopen /compact.' };
    }
    if (Z.rpc?.isChatGenerating?.(origChat.id)) {
      return { ok: false, reason: 'Wait for generation to finish before creating a compacted chat.' };
    }

    const newId = uid('chat');
    const baseTitle = String(origChat.title || '').trim() || 'Chat';
    const newChat = {
      id: newId,
      title: `${baseTitle} (compacted)`,
      sortOrder: now,
      updatedAt: now,
      messageCount: newMsgs.length,
      systemPromptId: origChat.systemPromptId !== undefined
        ? origChat.systemPromptId
        : (Z.db?.store?.prefs?.activeSystemId ?? null),
      folderId: origChat.folderId || null,
    };

    Z.db.store.chats.unshift(newChat);
    Z.db.store.bodies.set(newId, newMsgs);
    Z.db.store.prefs.activeChatId = newId;
    Z.db.syncActivePromptFromChat?.(newChat);
    if (Z.uiState) Z.uiState.editingTurnId = null;
    await Z.db.acquireChatLock?.(newId);
    await Z.db.markChatDirty(newId, true);
    await Z.db.markPrefsDirty(true);
    Z.emit('ui:renderAll');
    Z.ui?.switchTab?.('current');
    Z.tokens?.scheduleTokenRefresh?.(true);
    return { ok: true, chatId: newId, summaryMsg, compactedCount: liveTargets.length, estBefore, estAfter };
  }

  function populateModelOptions(selectEl, selectedId) {
    const models = Array.isArray(Z.rpc?.state?.models) ? Z.rpc.state.models : [];
    selectEl.replaceChildren();
    let found = false;
    for (let i = 0; i < models.length; i++) {
      const m = models[i];
      if (!m?.id) continue;
      if (m.id === selectedId) found = true;
      selectEl.appendChild(h('option', {
        value: m.id,
        textContent: m.name || String(m.id).replace(/^models\//, ''),
      }));
    }
    if (selectedId && !found) {
      selectEl.appendChild(h('option', {
        value: selectedId,
        textContent: String(selectedId).replace(/^models\//, ''),
      }));
    }
    if (selectedId) selectEl.value = selectedId;
  }

  function openCompactModal({ upToIdx = null, keepRecent = DEFAULT_KEEP_RECENT, autoStart = true } = {}) {
    if (!isEnabled()) {
      Z.io?.showToast?.('Enable "Conversation Compaction (/compact)" in Settings > Extensions');
      return null;
    }
    const chat = Z.db?.getActiveChat?.();
    const messages = Z.db?.getActiveMessages?.();
    if (!chat || !Array.isArray(messages)) {
      Z.io?.showToast?.('No active chat to compact');
      return null;
    }
    if (Z.rpc?.isChatGenerating?.(chat.id)) {
      Z.io?.showToast?.('Wait for generation to finish before compacting');
      return null;
    }
    const undecided = Z.getTurnPairAdapter?.()?.findFirstUndecidedAbGroup?.(messages);
    if (undecided) {
      Z.getTurnPairAdapter?.()?.notifyUndecidedDualPair?.(undecided);
      return null;
    }

    const healOnOpen = Z.compactLinks?.healOrphanedCompactedRefs?.(messages);
    if (healOnOpen?.changed) {
      Z.db?.markChatDirty?.(chat.id);
      Z.emit('compact:changed', { chatId: chat.id });
    }

    const targetChatId = chat.id;
    let curPlan = computeCompactPlan(messages, { upToIdx, keepRecent });
    if (!curPlan.ok) {
      Z.io?.showToast?.(curPlan.reason);
      return null;
    }

    if (typeof activeModalClose === 'function') {
      try { activeModalClose(); } catch (_) {}
    }

    let activeAbortCtrl = null;
    let isStreaming = false;
    let isApplying = false;
    let summaryState = 'idle'; // 'idle' | 'streaming' | 'ready' | 'cancelled' | 'blocked' | 'error' | 'edited'
    let closed = false;

    const statusEl = h('span', { className: 'zs-compact-status', textContent: 'Ready' });
    const scopePillEl = h('span', { className: 'zs-compact-scope-pill' });
    const savingsEl = h('span', { className: 'zs-compact-savings' });
    const bannerEl = h('div', { className: 'zs-compact-banner' });
    const previewTa = h('textarea', {
      className: 'zs-compact-preview',
      placeholder: 'Summary preview will stream here (editable before applying)...',
      'aria-label': 'Compaction summary preview',
    });

    const keepInput = upToIdx === null ? h('input', {
      type: 'number',
      min: '0',
      max: String(MAX_KEEP_RECENT),
      step: '1',
      className: 'zs-compact-num',
      value: String(curPlan.keepRecent),
      'aria-label': 'Keep recent turns',
    }) : null;

    const modelSel = h('select', { className: 'zs-compact-select', 'aria-label': 'Summarizer model' });
    const defaultModelId = Z.db?.store?.prefs?.modelId || Z.rpc?.state?.models?.[0]?.id || '';
    populateModelOptions(modelSel, defaultModelId);

    const focusInput = h('input', {
      type: 'text',
      className: 'zs-compact-focus',
      placeholder: 'Optional focus (e.g., keep file paths, decisions, and open bugs)',
      'aria-label': 'Optional compaction focus',
    });

    const genBtn = h('button', { type: 'button', className: 'cli-btn', textContent: 'Generate Summary' });
    const cancelBtn = h('button', { type: 'button', className: 'cli-btn danger', textContent: 'Cancel', style: 'display:none;' });
    const newChatBtn = h('button', { type: 'button', className: 'cli-btn', textContent: 'Open in New Clean Chat' });
    const applyBtn = h('button', { type: 'button', className: 'cli-btn primary', textContent: 'Apply & Hide Above' });
    const closeBtn = h('button', {
      type: 'button',
      className: 'zs-compact-close',
      title: 'Close (Esc)',
      'aria-label': 'Close compact modal',
      textContent: '\u00d7',
    });

    const setStatus = (txt, tone = '') => {
      statusEl.textContent = txt;
      statusEl.className = `zs-compact-status${tone ? ` is-${tone}` : ''}`;
    };

    const setBanner = (txt, isError = false) => {
      if (!txt) {
        bannerEl.textContent = '';
        bannerEl.className = 'zs-compact-banner';
        return;
      }
      bannerEl.textContent = txt;
      bannerEl.className = `zs-compact-banner is-visible${isError ? ' is-error' : ''}`;
    };

    const syncButtons = () => {
      const hasSummary = previewTa.value.trim().length > 0;
      const busy = isStreaming || isApplying;
      const canApply = !busy && hasSummary && curPlan.ok && (summaryState === 'ready' || summaryState === 'edited');
      genBtn.disabled = busy || !curPlan.ok;
      genBtn.textContent = hasSummary ? 'Regenerate' : 'Generate Summary';
      cancelBtn.style.display = isStreaming ? '' : 'none';
      applyBtn.disabled = !canApply;
      newChatBtn.disabled = !canApply;
      if (keepInput) keepInput.disabled = busy;
      modelSel.disabled = busy;
    };

    const updateSavingsStats = () => {
      if (!curPlan.ok) {
        scopePillEl.textContent = curPlan.reason;
        savingsEl.textContent = '';
        syncButtons();
        return;
      }
      const shieldNote = curPlan.shieldedSkippedCount > 0
        ? ` · ${curPlan.shieldedSkippedCount} shielded preserved`
        : '';
      scopePillEl.textContent = `Compact ${curPlan.targetMessages.length} turn${curPlan.targetMessages.length === 1 ? '' : 's'} (keep ${curPlan.keptCount})${shieldNote}`;
      const before = curPlan.estBeforeTokens;
      const after = estimateTextTokens(previewTa.value);
      if (after > 0 && before > 0) {
        const saved = before - after;
        const pct = Math.round((saved / before) * 100);
        savingsEl.textContent = `~${fmtTok(before)} -> ~${fmtTok(after)} tok (${saved >= 0 ? `save ~${fmtTok(saved)} / ${pct}%` : `+${fmtTok(-saved)} tok`})`;
      } else {
        savingsEl.textContent = `Before: ~${fmtTok(before)} tok`;
      }
      syncButtons();
    };

    const recomputeScope = () => {
      if (upToIdx !== null) return;
      const liveMsgs = Z.db?.getActiveMessages?.() || [];
      curPlan = computeCompactPlan(liveMsgs, { keepRecent: keepInput ? keepInput.value : DEFAULT_KEEP_RECENT });
      if (!curPlan.ok) setBanner(curPlan.reason, true);
      else setBanner('');
      updateSavingsStats();
    };

    const closeModal = () => {
      if (closed) return;
      closed = true;
      if (activeAbortCtrl) {
        try { activeAbortCtrl.abort(); } catch (_) {}
        activeAbortCtrl = null;
      }
      isStreaming = false;
      document.removeEventListener('keydown', onKeyDown, true);
      if (backdrop.parentNode) backdrop.remove();
      if (activeModalClose === closeModal) activeModalClose = null;
    };

    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.zs-confirm-backdrop, .cli-picker-backdrop, .zs-prompt-modal-backdrop, .zs-ctx-backdrop, .zs-lightbox-backdrop, .zs-opdf-backdrop')) return;
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    };

    const runPreviewSummary = async () => {
      if (closed || isStreaming || isApplying) return;
      if (Z.db?.store?.prefs?.activeChatId !== targetChatId) {
        setBanner('Active chat changed — close and reopen /compact.', true);
        return;
      }
      if (Z.rpc?.isChatGenerating?.(targetChatId)) {
        setBanner('Wait for the active response to finish before compacting.', true);
        return;
      }
      const liveMsgs = Z.db?.getActiveMessages?.() || [];
      const undecidedNow = Z.getTurnPairAdapter?.()?.findFirstUndecidedAbGroup?.(liveMsgs);
      if (undecidedNow) {
        setBanner('Resolve the undecided A|B comparison before compacting.', true);
        return;
      }
      if (upToIdx === null) {
        curPlan = computeCompactPlan(liveMsgs, { keepRecent: keepInput ? keepInput.value : DEFAULT_KEEP_RECENT });
      }
      if (!curPlan.ok) {
        setBanner(curPlan.reason, true);
        updateSavingsStats();
        return;
      }
      if (typeof Z.rpc?.streamRawGenerateContent !== 'function') {
        setBanner('RPC streaming helper is unavailable.', true);
        return;
      }

      const chosenModelId = modelSel.value || Z.db?.store?.prefs?.modelId || '';
      if (!chosenModelId) {
        setBanner('No model selected for compaction.', true);
        return;
      }

      const userPrompt = buildCompactionUserPrompt(curPlan.targetMessages, focusInput.value);
      const rawCfg = Z.rpc?.buildGenerationConfig
        ? Z.rpc.buildGenerationConfig(chosenModelId)
        : [null, [], null, null, 0.3, 0.95, 64];
      const genCfg = Z.rpc?.deepCloneJson ? Z.rpc.deepCloneJson(rawCfg) : JSON.parse(JSON.stringify(rawCfg));
      // Never allow user stopSequences to truncate compaction summaries
      genCfg[1] = [];

      const ctrl = new AbortController();
      activeAbortCtrl = ctrl;
      isStreaming = true;
      summaryState = 'streaming';
      previewTa.value = '';
      setBanner('');
      setStatus('Streaming...', 'live');
      updateSavingsStats();

      try {
        const res = await Z.rpc.streamRawGenerateContent({
          modelId: chosenModelId,
          contents: [[[[null, userPrompt]], 'user']],
          generationConfig: genCfg,
          sysPart: [[[null, COMPACT_SYSTEM_PROMPT]], 'user'],
          tools: [],
          signal: ctrl.signal,
          onChunk: (_piece, out) => {
            if (closed || !backdrop.isConnected || activeAbortCtrl !== ctrl) return;
            previewTa.value = out.text || '';
            updateSavingsStats();
          },
        });
        if (closed || !backdrop.isConnected || activeAbortCtrl !== ctrl) return;
        const finalText = String(res?.text || previewTa.value || '').trim();
        previewTa.value = res?.text || previewTa.value || '';
        if (res?.blockLabel) {
          summaryState = 'blocked';
          setStatus('Blocked', 'err');
          setBanner(`Blocked: ${res.blockLabel}${res.finishMessage ? ` — ${res.finishMessage}` : ''}`, true);
        } else if (!finalText) {
          summaryState = 'idle';
          setStatus('Empty', 'warn');
          setBanner(res?.finishMessage || 'Model returned an empty summary. Try Regenerate or adjust focus.', true);
        } else if (Number(res?.finishReason) === 2) {
          summaryState = 'ready';
          setStatus('MAX_TOKENS', 'warn');
          setBanner('Summary hit the output token limit (MAX_TOKENS). Review or edit before applying, or raise Max Output Tokens in Settings.', false);
        } else {
          summaryState = 'ready';
          setStatus('Ready to apply', 'ok');
        }
      } catch (err) {
        if (closed || !backdrop.isConnected || activeAbortCtrl !== ctrl) return;
        if (err?.name === 'AbortError' || ctrl.signal.aborted) {
          summaryState = 'cancelled';
          setStatus('Cancelled', 'warn');
          setBanner('Summary generation cancelled — click Regenerate or edit text manually to enable Apply.', false);
        } else {
          summaryState = 'error';
          setStatus('Error', 'err');
          setBanner(String(err?.details || err?.message || err), true);
        }
      } finally {
        if (activeAbortCtrl === ctrl) {
          activeAbortCtrl = null;
          isStreaming = false;
          updateSavingsStats();
        }
      }
    };

    const getChosenModelMeta = () => {
      const mId = modelSel.value || Z.db?.store?.prefs?.modelId || '';
      const meta = Z.rpc?.getModelMeta?.(mId);
      return {
        modelId: mId,
        modelName: meta?.name || (mId ? String(mId).replace(/^models\//, '') : ''),
        focus: focusInput.value,
      };
    };

    const doApplyHideAbove = async () => {
      if (isStreaming || isApplying || !curPlan.ok) return;
      if (Z.db?.store?.prefs?.activeChatId !== targetChatId) {
        setBanner('Active chat changed — close and reopen /compact.', true);
        return;
      }
      if (Z.rpc?.isChatGenerating?.(targetChatId)) {
        setBanner('Wait for generation to finish before applying.', true);
        return;
      }
      const liveChat = Z.db?.getActiveChat?.();
      const liveMsgs = Z.db?.getActiveMessages?.();
      const undecidedNow = Z.getTurnPairAdapter?.()?.findFirstUndecidedAbGroup?.(liveMsgs);
      if (undecidedNow) {
        setBanner('Resolve the undecided A|B comparison before applying.', true);
        return;
      }
      isApplying = true;
      syncButtons();
      try {
        const res = applyHideAboveToChat(liveChat, liveMsgs, curPlan.targetMessages, previewTa.value, getChosenModelMeta());
        if (!res.ok) {
          setBanner(res.reason, true);
          return;
        }
        await Z.db?.markChatDirty?.(liveChat.id, true);
        closeModal();
        Z.ui?.renderChatMessages?.();
        Z.ui?.renderChatsList?.();
        Z.tokens?.scheduleTokenRefresh?.(true);
        Z.minimap?.updateLayout?.(true);
        Z.emit('compact:changed', { chatId: liveChat.id });
        Z.io?.showToast?.(`Compacted ${res.compactedCount} turn${res.compactedCount === 1 ? '' : 's'} (~${fmtTok(res.estBefore)} -> ~${fmtTok(res.estAfter)} tok)`);
      } catch (err) {
        setBanner(String(err?.message || err || 'Failed to apply compaction'), true);
      } finally {
        isApplying = false;
        if (!closed) syncButtons();
      }
    };

    const doOpenNewCleanChat = async () => {
      if (isStreaming || isApplying || !curPlan.ok) return;
      if (Z.db?.store?.prefs?.activeChatId !== targetChatId) {
        setBanner('Active chat changed — close and reopen /compact.', true);
        return;
      }
      if (Z.rpc?.isChatGenerating?.(targetChatId)) {
        setBanner('Wait for generation to finish before applying.', true);
        return;
      }
      const liveChat = Z.db?.getActiveChat?.();
      const liveMsgs = Z.db?.getActiveMessages?.();
      const undecidedNow = Z.getTurnPairAdapter?.()?.findFirstUndecidedAbGroup?.(liveMsgs);
      if (undecidedNow) {
        setBanner('Resolve the undecided A|B comparison before creating a compacted chat.', true);
        return;
      }
      isApplying = true;
      syncButtons();
      try {
        const res = await openCleanChatFromSummary(liveChat, liveMsgs, curPlan.targetMessages, previewTa.value, getChosenModelMeta());
        if (!res.ok) {
          setBanner(res.reason, true);
          return;
        }
        closeModal();
        Z.io?.showToast?.(`Opened clean compacted chat (${res.compactedCount} turn${res.compactedCount === 1 ? '' : 's'} summarized)`);
      } catch (err) {
        setBanner(String(err?.message || err || 'Failed to open compacted chat'), true);
      } finally {
        isApplying = false;
        if (!closed) syncButtons();
      }
    };

    genBtn.addEventListener('click', () => { runPreviewSummary(); });
    cancelBtn.addEventListener('click', () => {
      if (activeAbortCtrl) {
        try { activeAbortCtrl.abort(); } catch (_) {}
      }
    });
    applyBtn.addEventListener('click', () => { doApplyHideAbove(); });
    newChatBtn.addEventListener('click', () => { doOpenNewCleanChat(); });
    closeBtn.addEventListener('click', closeModal);
    previewTa.addEventListener('input', () => {
      if (!isStreaming) {
        const hasTxt = previewTa.value.trim().length > 0;
        if (hasTxt && (summaryState === 'cancelled' || summaryState === 'idle' || summaryState === 'blocked' || summaryState === 'error')) {
          summaryState = 'edited';
          setStatus('Edited', 'ok');
          setBanner('');
        } else if (!hasTxt && summaryState === 'edited') {
          summaryState = 'idle';
          setStatus('Ready');
        }
      }
      updateSavingsStats();
    });
    if (keepInput) keepInput.addEventListener('change', recomputeScope);

    const scopeControl = keepInput
      ? h('div', { className: 'zs-compact-field' },
          h('label', { textContent: 'Keep recent:' }),
          keepInput
        )
      : h('div', { className: 'zs-compact-field' },
          h('label', { textContent: 'Scope:' }),
          h('span', { className: 'zs-compact-scope-pill', textContent: `Up to turn #${(curPlan.upToIdx ?? 0) + 1}` })
        );

    const modal = h('div', {
      className: 'zs-compact-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Compact Conversation',
      onClick: (e) => e.stopPropagation(),
    },
      h('div', { className: 'zs-compact-head' },
        h('div', { className: 'zs-compact-title-wrap' },
          h('span', { className: 'zs-compact-title', textContent: 'Compact Conversation' }),
          statusEl
        ),
        closeBtn
      ),
      h('div', { className: 'zs-compact-controls' },
        scopeControl,
        h('div', { className: 'zs-compact-field' },
          h('label', { textContent: 'Model:' }),
          modelSel
        )
      ),
      focusInput,
      h('div', { className: 'zs-compact-stats' }, scopePillEl, savingsEl),
      bannerEl,
      previewTa,
      h('div', { className: 'zs-compact-actions' },
        h('div', { className: 'zs-compact-actions-left' }, genBtn, cancelBtn),
        h('div', { className: 'zs-compact-actions-right' }, newChatBtn, applyBtn)
      )
    );

    const backdrop = h('div', {
      className: 'zs-compact-backdrop',
      onClick: () => { if (!isStreaming) closeModal(); },
    }, modal);

    const host = Z.uiRefs?.portalEl
      || document.getElementById('__zero_portal')
      || document.getElementById('__zero_root')
      || document.body;
    activeModalClose = closeModal;
    document.addEventListener('keydown', onKeyDown, true);
    host.appendChild(backdrop);
    updateSavingsStats();

    if (autoStart && Z.rpc?.state?.liveFy) {
      runPreviewSummary();
    }

    return {
      backdrop,
      modal,
      previewTa,
      bannerEl,
      statusEl,
      applyBtn,
      newChatBtn,
      genBtn,
      cancelBtn,
      close: closeModal,
      runPreviewSummary,
      applyHideAbove: doApplyHideAbove,
      openNewCleanChat: doOpenNewCleanChat,
    };
  }

  async function restoreSummaryGroup(summaryId) {
    const chat = Z.db?.getActiveChat?.();
    const messages = Z.db?.getActiveMessages?.();
    if (!chat || !Array.isArray(messages) || !summaryId) return false;
    if (Z.rpc?.isChatGenerating?.(chat.id)) {
      Z.io?.showToast?.('Stop generation before restoring compacted turns');
      return false;
    }
    const linkedCount = messages.filter((x) => x && x.id !== summaryId && x.compactedIntoId === summaryId).length;
    const ok = await Z.confirm({
      title: 'Restore compacted turns?',
      message: `Remove this summary and restore ${linkedCount} hidden compacted turn${linkedCount === 1 ? '' : 's'}?`,
      confirmLabel: 'Restore',
      cancelLabel: 'Cancel',
    });
    if (!ok) return false;
    if (Z.db?.store?.prefs?.activeChatId !== chat.id || Z.rpc?.isChatGenerating?.(chat.id)) return false;
    const res = Z.compactLinks?.restoreCompactedGroup?.(messages, summaryId);
    if (!res?.removedSummary) return false;
    chat.messageCount = messages.length;
    await Z.db?.markChatDirty?.(chat.id, true);
    Z.ui?.renderChatMessages?.();
    Z.ui?.renderChatsList?.();
    Z.tokens?.scheduleTokenRefresh?.(true);
    Z.minimap?.updateLayout?.(true);
    Z.emit('compact:changed', { chatId: chat.id });
    Z.io?.showToast?.(`Restored ${res.restoredCount} compacted turn${res.restoredCount === 1 ? '' : 's'}`);
    return true;
  }

  function syncAllCompactUi(forceCleanup = false) {
    const chatCol = Z.uiRefs?.chatCol;
    if (!chatCol) return;
    const enabled = isEnabled();
    if (!enabled) {
      if (forceCleanup) {
        for (const el of chatCol.querySelectorAll('.zs-compact-badge, .zs-compact-bar')) el.remove();
        for (const btn of chatCol.querySelectorAll('.zs-act-btn[data-act="compact-up-to"]')) btn.remove();
      }
      return;
    }

    const chat = Z.db?.getActiveChat?.();
    const messages = Z.db?.getActiveMessages?.() || [];
    const isGenerating = Boolean(chat?.id && Z.rpc?.isChatGenerating?.(chat.id));

    for (const btn of chatCol.querySelectorAll('.zs-act-btn[data-act="compact-up-to"]')) {
      btn.disabled = isGenerating;
    }

    const byId = new Map();
    const linkedCounts = new Map();
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (!m?.id) continue;
      byId.set(m.id, m);
      if (m.compactedIntoId && m.compactedIntoId !== m.id) {
        linkedCounts.set(m.compactedIntoId, (linkedCounts.get(m.compactedIntoId) || 0) + 1);
      }
    }

    for (const card of chatCol.querySelectorAll('.zs-turn[data-msg-id]')) {
      if (card.dataset?.zsPlaceholder === '1') continue;
      const msg = byId.get(card.dataset?.msgId);
      const oldBadge = card.querySelector('.zs-compact-badge');
      const oldBar = card.querySelector('.zs-compact-bar');

      if (!msg || !msg.isCompactSummary) {
        if (oldBadge) oldBadge.remove();
        if (oldBar) oldBar.remove();
        continue;
      }

      const linkedCount = linkedCounts.get(msg.id) || 0;
      const metaCount = Number(msg.compactMeta?.compactedCount) || 0;
      const displayCount = linkedCount || metaCount;
      const badgeText = displayCount > 0 ? `compacted · ${displayCount} turn${displayCount === 1 ? '' : 's'}` : 'compacted summary';

      const authRow = card.querySelector('.zs-author-row');
      if (authRow) {
        if (oldBadge) {
          oldBadge.textContent = badgeText;
        } else {
          authRow.appendChild(h('span', { className: 'zs-compact-badge is-compact', textContent: badgeText }));
        }
      }

      if (linkedCount > 0) {
        const beforeTok = Number(msg.compactMeta?.estBeforeTokens) || 0;
        const afterTok = Number(msg.compactMeta?.estAfterTokens) || estimateTextTokens(msg.text);
        const tokNote = beforeTok > 0 && afterTok > 0
          ? ` (~${fmtTok(beforeTok)} -> ~${fmtTok(afterTok)} tok)`
          : '';
        const barText = `${linkedCount} earlier turn${linkedCount === 1 ? '' : 's'} hidden above${tokNote}`;
        if (oldBar) {
          const txtEl = oldBar.querySelector('.zs-compact-bar-txt');
          const rBtn = oldBar.querySelector('.zs-compact-restore-btn');
          if (txtEl) txtEl.textContent = barText;
          if (rBtn) rBtn.disabled = isGenerating;
        } else {
          const restoreBtn = h('button', {
            type: 'button',
            className: 'zs-compact-restore-btn',
            'data-act': 'restore-compacted',
            textContent: 'Restore compacted turns',
            disabled: isGenerating,
            onClick: (e) => {
              e.stopPropagation();
              restoreSummaryGroup(msg.id);
            },
          });
          const bar = h('div', { className: 'zs-compact-bar' },
            h('span', { className: 'zs-compact-bar-txt', textContent: barText }),
            restoreBtn
          );
          if (authRow && authRow.parentNode === card) {
            if (typeof authRow.insertAdjacentElement === 'function') {
              authRow.insertAdjacentElement('afterend', bar);
            } else {
              const kids = card.children || [];
              const aIdx = typeof kids.indexOf === 'function' ? kids.indexOf(authRow) : -1;
              const nextEl = aIdx >= 0 ? (kids[aIdx + 1] || null) : null;
              card.insertBefore(bar, nextEl);
            }
          } else {
            card.appendChild(bar);
          }
        }
      } else if (oldBar) {
        oldBar.remove();
      }
    }
  }

  Z.registerSettingsExtension?.({
    key: EXT_KEY,
    label: 'Conversation Compaction (/compact)',
    desc: 'Summarize older turns via /compact or per-turn action (non-destructive Hide Above or New Clean Chat)',
    defaultVal: false,
    onChange: () => {
      if (!isEnabled() && typeof activeModalClose === 'function') activeModalClose();
      syncAllCompactUi(!isEnabled());
      Z.ui?.renderChatMessages?.();
    },
  });

  Z.registerSlashCommand?.({
    cmd: '/compact',
    arg: '[keep=2]',
    desc: 'Summarize older turns, keeping last N active turns (default 2)',
    handler: async ({ arg }) => {
      if (!isEnabled()) {
        Z.io?.showToast?.('Enable "Conversation Compaction (/compact)" in Settings > Extensions');
        return;
      }
      const trimmed = String(arg || '').trim();
      if (trimmed && !/^\d+$/.test(trimmed)) {
        Z.io?.showToast?.('Usage: /compact [keep=2]');
        return;
      }
      const keepRecent = trimmed ? clampKeepRecent(trimmed) : DEFAULT_KEEP_RECENT;
      openCompactModal({ keepRecent });
    },
  });

  Z.registerTurnAction?.(({ msg, chat }) => {
    if (!isEnabled() || !msg || msg.hidden || msg.isStreaming || msg.isCompactSummary || msg.compactedIntoId) {
      return null;
    }
    const isGenerating = Boolean(Z.rpc?.isChatGenerating?.(chat?.id));
    return h('button', {
      type: 'button',
      'data-act': 'compact-up-to',
      'data-menu-label': 'Compact up to this turn',
      className: 'zs-act-btn',
      title: 'Compact up to this turn',
      disabled: isGenerating,
      onClick: () => {
        const liveMsgs = Z.db?.getActiveMessages?.() || [];
        const liveIdx = liveMsgs.findIndex((x) => x && x.id === msg.id);
        if (liveIdx < 0) return;
        openCompactModal({ upToIdx: liveIdx });
      },
    }, makeCompactIcon(15));
  });

  Z.on('features:changed', ({ key } = {}) => {
    if (!key || key === EXT_KEY) {
      const enabledNow = isEnabled();
      if (!enabledNow && typeof activeModalClose === 'function') activeModalClose();
      if (key === EXT_KEY) Z.ui?.renderChatMessages?.();
      syncAllCompactUi(!enabledNow);
    }
  });
  Z.on('db:ready', () => syncAllCompactUi(false));
  Z.on('chat:rendered', () => syncAllCompactUi(false));
  Z.on('turn:rendered', () => { if (isEnabled()) syncAllCompactUi(false); });
  Z.on('rpc:generating', () => syncAllCompactUi(false));
  Z.on('compact:changed', () => syncAllCompactUi(false));

  Z.extCompact = {
    computeCompactPlan,
    buildCompactionTranscript,
    buildCompactionUserPrompt,
    applyHideAboveToChat,
    openCleanChatFromSummary,
    openCompactModal,
    restoreSummaryGroup,
    syncAllCompactUi,
    COMPACT_SYSTEM_PROMPT,
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 15_ext_compact.js <<<<<<<<<<<<<<<<<<<<
