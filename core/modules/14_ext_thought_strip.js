// >>>>>>>>>>>>>>>>>>>> MODULE: 14_ext_thought_strip.js >>>>>>>>>>>>>>>>>>>>

/* === EXTENSION MODULE 14: SLIM THOUGHT STEP STRIP ===
 * Default-OFF opt-in extension that extracts heading/bold step markers from
 * model thoughts and renders a compact 1-line jump strip below the thought header.
 * Registers via core extension hooks (registerSettingsExtension / registerThoughtDecorator).
 */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('14_ext_thought_strip', { name: 'Thought Step Strip Extension' })) return;

  const { h } = Z.dom;
  const EXT_KEY = 'enableThoughtStrip';
  const MAX_SCAN_CHARS = 81920;
  const MAX_STEPS = 24;
  const LIVE_THROTTLE_MS = 250;
  const LIVE_MIN_DELTA = 120;

  function injectStyles() {
    if (document.getElementById('__zero_ext_thstrip_css')) return true;
    const root = document.head || document.documentElement;
    if (!root) return false;
    const st = document.createElement('style');
    st.id = '__zero_ext_thstrip_css';
    st.textContent = `
      .zs-th-strip {
        min-height: 24px;
        max-height: 28px;
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        overflow: hidden;
        border-top: 1px solid var(--ais-border-soft, rgba(255, 255, 255, 0.06));
        background: color-mix(in srgb, var(--ais-bg, #1a1b26) 40%, var(--ais-surface, #1f2335));
        font-family: var(--cli-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
        font-size: 11px;
        line-height: 1.2;
      }
      .zs-thought-card.expanded .zs-th-strip { border-top: none; }
      .zs-thought-card.is-ctx-excluded .zs-th-strip { display: none !important; }
      .zs-th-strip-meta {
        flex: 0 0 auto;
        padding: 0 5px;
        height: 18px;
        display: inline-flex;
        align-items: center;
        border-radius: 2px;
        border: 1px solid var(--cli-border, rgba(122, 162, 247, 0.18));
        color: var(--ais-muted, #7882a6);
        font-size: 10px;
        letter-spacing: 0.01em;
        user-select: none;
      }
      .zs-th-strip-meta.is-live {
        color: var(--ais-accent, #7aa2f7);
        border-color: rgba(122, 162, 247, 0.42);
        background: rgba(122, 162, 247, 0.08);
      }
      .zs-th-strip-nav {
        display: none;
        flex: 0 0 auto;
        width: 18px;
        height: 20px;
        padding: 0;
        align-items: center;
        justify-content: center;
        border: 1px solid transparent;
        border-radius: 3px;
        background: transparent;
        color: var(--ais-muted, #8c95b4);
        font: inherit;
        font-size: 13px;
        line-height: 1;
        cursor: pointer;
      }
      .zs-th-strip-nav.is-visible { display: inline-flex; }
      .zs-th-strip-nav:hover {
        background: var(--ais-hover, rgba(255, 255, 255, 0.08));
        border-color: var(--cli-border, rgba(122, 162, 247, 0.28));
        color: var(--ais-text, #c0caf5);
      }
      .zs-th-strip-track {
        flex: 1 1 auto;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 4px;
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
      }
      .zs-th-strip-track::-webkit-scrollbar { display: none; }
      .zs-th-strip-track.has-fade-right {
        -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 26px), transparent 100%);
        mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 26px), transparent 100%);
      }
      .zs-th-strip-track.has-fade-left {
        -webkit-mask-image: linear-gradient(to left, #000 0, #000 calc(100% - 26px), transparent 100%);
        mask-image: linear-gradient(to left, #000 0, #000 calc(100% - 26px), transparent 100%);
      }
      .zs-th-strip-track.has-fade-left.has-fade-right {
        -webkit-mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 calc(100% - 26px), transparent 100%);
        mask-image: linear-gradient(to right, transparent 0, #000 22px, #000 calc(100% - 26px), transparent 100%);
      }
      .zs-th-step-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex: 0 0 auto;
        height: 20px;
        padding: 0 6px;
        border: 1px solid transparent;
        border-radius: 3px;
        background: transparent;
        color: var(--ais-muted, #8c95b4);
        font: inherit;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 0.12s, color 0.12s, border-color 0.12s;
      }
      .zs-th-step-btn:hover {
        background: var(--ais-hover, rgba(255, 255, 255, 0.08));
        border-color: var(--cli-border, rgba(122, 162, 247, 0.22));
        color: var(--ais-text, #c0caf5);
      }
      .zs-th-step-btn.is-latest {
        color: var(--ais-text, #c0caf5);
        border-color: rgba(122, 162, 247, 0.24);
      }
      .zs-th-step-btn.is-active {
        color: var(--ais-accent, #7aa2f7);
        border-color: var(--ais-accent-border, rgba(122, 162, 247, 0.42));
        background: var(--ais-accent-dim, rgba(122, 162, 247, 0.14));
      }
      .zs-th-step-idx {
        color: var(--cli-muted, #565f89);
        font-size: 10px;
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
      }
      .zs-th-step-btn.is-active .zs-th-step-idx,
      .zs-th-step-btn.is-latest .zs-th-step-idx {
        color: currentColor;
        opacity: 0.78;
      }
      .zs-th-step-lbl {
        max-width: 168px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .zs-th-jump-flash {
        border-radius: 4px;
        background: rgba(122, 162, 247, 0.18);
        box-shadow: 0 0 0 2px rgba(122, 162, 247, 0.28);
        transition: background-color 0.35s ease, box-shadow 0.35s ease;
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

  function normalizeStepLabel(raw) {
    return String(raw || '')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/\s+/g, ' ')
      .replace(/:+\s*$/, '')
      .trim();
  }

  function extractThoughtSteps(rawThought) {
    const src = String(rawThought || '').replace(/\r\n?/g, '\n');
    if (!src) return [];
    const totalLen = Math.max(1, src.length);
    const bounded = src.length > MAX_SCAN_CHARS ? src.slice(0, MAX_SCAN_CHARS) : src;
    const lines = bounded.split('\n');
    const steps = [];
    let fenceCh = '';
    let fenceLen = 0;
    let charOff = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineStart = charOff;
      charOff += line.length + 1;
      const trimmed = line.trim();

      const fm = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
      if (fm) {
        const seq = fm[1];
        if (!fenceCh) {
          fenceCh = seq[0];
          fenceLen = seq.length;
        } else if (seq[0] === fenceCh && seq.length >= fenceLen && !(fm[2] || '').trim()) {
          fenceCh = '';
          fenceLen = 0;
        }
        continue;
      }
      if (fenceCh || !trimmed) continue;

      let label = '';
      let kind = '';
      const boldM = trimmed.match(/^\*\*([^*\n]{2,120}?)\*\*:?$/);
      if (boldM) {
        label = normalizeStepLabel(boldM[1]);
        kind = 'bold';
      } else {
        const headM = trimmed.match(/^#{1,6}\s+(.{2,120})$/);
        if (headM) {
          label = normalizeStepLabel(headM[1]);
          kind = 'heading';
        }
      }
      if (!label || label.length < 2) continue;
      steps.push({
        label,
        norm: label.toLowerCase(),
        kind,
        offset: lineStart,
        pct: Math.max(0, Math.min(1, lineStart / totalLen)),
      });
      if (steps.length >= MAX_STEPS) break;
    }

    return steps.length >= 2 ? steps : [];
  }

  function findStepNode(thBody, stepNorm) {
    if (!thBody || !stepNorm) return null;
    const nodes = thBody.querySelectorAll('h1, h2, h3, h4, h5, h6, p');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const tag = String(el.tagName || '').toUpperCase();
      if (/^H[1-6]$/.test(tag)) {
        if (normalizeStepLabel(el.textContent).toLowerCase() === stepNorm) return el;
      } else if (tag === 'P') {
        const kids = el.children || [];
        if (kids.length >= 1 && String(kids[0]?.tagName || '').toUpperCase() === 'STRONG') {
          const isStandalone = kids.length === 1;
          const isSoftBreakLead = kids.length >= 2 && String(kids[1]?.tagName || '').toUpperCase() === 'BR';
          if (isStandalone || isSoftBreakLead) {
            const firstNode = el.childNodes?.[0];
            const noLeadText = !firstNode || firstNode === kids[0] || !String(firstNode.textContent || '').trim();
            const sNorm = normalizeStepLabel(kids[0].textContent).toLowerCase();
            if (noLeadText && sNorm === stepNorm) return el;
          }
        }
      }
    }
    return null;
  }

  function syncMdCtrlAfterExpand(thBody) {
    const ctrl = thBody?._zsMdCtrl;
    const sc = Z.uiRefs?.scroller;
    if (!ctrl || !sc) return;
    try {
      const scRect = sc.getBoundingClientRect();
      const bRect = thBody.getBoundingClientRect();
      const mdOffset = sc.scrollTop + (bRect.top - scRect.top);
      ctrl.update?.(sc.scrollTop, sc.clientHeight || window.innerHeight || 900, mdOffset, sc);
    } catch (_) {}
  }

  const trackToStrip = new WeakMap();
  const sharedStripRo = typeof ResizeObserver === 'function'
    ? new ResizeObserver((entries) => {
        for (let i = 0; i < entries.length; i++) {
          const strip = trackToStrip.get(entries[i].target);
          if (strip?.isConnected) syncStripOverflow(strip);
        }
      })
    : null;

  function unobserveStrip(strip) {
    const oldTrack = strip?.querySelector?.('.zs-th-strip-track');
    if (oldTrack) {
      trackToStrip.delete(oldTrack);
      try { sharedStripRo?.unobserve?.(oldTrack); } catch (_) {}
    }
  }

  function syncStripOverflow(strip) {
    if (!strip) return;
    const track = strip.querySelector('.zs-th-strip-track');
    const prevBtn = strip.querySelector('.zs-th-strip-nav.is-prev');
    const nextBtn = strip.querySelector('.zs-th-strip-nav.is-next');
    if (!track) return;
    const maxScroll = Math.max(0, (Number(track.scrollWidth) || 0) - (Number(track.clientWidth) || 0));
    const curLeft = Math.max(0, Number(track.scrollLeft) || 0);
    const canLeft = maxScroll > 2 && curLeft > 2;
    const canRight = maxScroll > 2 && curLeft < maxScroll - 2;
    track.classList.toggle('has-fade-left', canLeft);
    track.classList.toggle('has-fade-right', canRight);
    if (prevBtn) prevBtn.classList.toggle('is-visible', canLeft);
    if (nextBtn) nextBtn.classList.toggle('is-visible', canRight);
  }

  function jumpToThoughtStep(ctx, step, btnEl = null, stepIdx = -1, totalSteps = 0) {
    const { msg, thCard, thBody, thChevron } = ctx || {};
    if (!msg || !thCard || !thBody || !step) return false;
    if (thCard.classList.contains('is-ctx-excluded')) return false;

    const wasExpanded = thCard.classList.contains('expanded');
    if (!wasExpanded) {
      thCard.classList.add('expanded');
      if (thChevron) thChevron.textContent = '\u25be';
      Z.uiState?.expandedThoughts?.add(msg.id);
    }

    const normTh = Z.turns?.normalizeThoughtText
      ? Z.turns.normalizeThoughtText(msg.thought)
      : String(msg.thought || '').replace(/\r\n/g, '\n').trim();
    if (thBody.dataset.zsRenderedTh !== normTh && Z.turns?.renderTurnMarkdown) {
      Z.turns.renderTurnMarkdown(thBody, normTh, `${msg.id}:th`, { msg, isBody: false, isThought: true });
      thBody.dataset.zsRenderedTh = normTh;
    }

    syncMdCtrlAfterExpand(thBody);
    let target = findStepNode(thBody, step.norm);

    if (!target && thBody._zsMdCtrl) {
      const sc = Z.uiRefs?.scroller;
      const ctrl = thBody._zsMdCtrl;
      if (sc && ctrl.totalH > 0) {
        const scRect = sc.getBoundingClientRect();
        const bRect = thBody.getBoundingClientRect();
        const mdOffset = sc.scrollTop + (bRect.top - scRect.top);
        const targetScrollTop = Math.max(0, mdOffset + (ctrl.totalH * step.pct) - 120);
        sc.scrollTop = targetScrollTop;
        ctrl.update?.(targetScrollTop, sc.clientHeight || window.innerHeight || 900, mdOffset, sc);
        target = findStepNode(thBody, step.norm);
      }
    }

    if (btnEl) {
      const strip = btnEl.closest?.('.zs-th-strip') || thCard.querySelector('.zs-th-strip');
      if (strip) {
        const allBtns = strip.querySelectorAll('.zs-th-step-btn');
        for (let i = 0; i < allBtns.length; i++) allBtns[i].classList.toggle('is-active', allBtns[i] === btnEl);
        const meta = strip.querySelector('.zs-th-strip-meta');
        const tot = totalSteps || allBtns.length;
        if (meta && stepIdx >= 0 && tot > 0) meta.textContent = `${stepIdx + 1}/${tot}`;
        strip.dataset.zsActiveKey = `${step.kind}:${step.norm}:${step.offset}`;
      }
    }

    if (target) {
      let needScroll = true;
      const sc = Z.uiRefs?.scroller;
      if (wasExpanded && sc && typeof sc.getBoundingClientRect === 'function' && typeof target.getBoundingClientRect === 'function') {
        const scRect = sc.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        if (scRect && tRect && scRect.height > 40 && tRect.height > 0 && tRect.top >= scRect.top + 28 && tRect.bottom <= scRect.bottom - 28) {
          needScroll = false;
        }
      }
      if (needScroll) target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      target.classList.add('zs-th-jump-flash');
      setTimeout(() => target.classList.remove('zs-th-jump-flash'), 1100);
    }

    Z.minimap?.scheduleUpdate?.();
    Z.turns?.schedulePinnedSubheads?.();
    return Boolean(target);
  }

  function removeStrip(thCard) {
    const old = thCard?.querySelector('.zs-th-strip');
    if (old) {
      unobserveStrip(old);
      old.remove();
    }
  }

  function decorateThoughtCard(ctx) {
    const { msg, card, thCard, thHead, thBody, isStreaming, isExcluded, isLiveUpdate } = ctx || {};
    if (!thCard || !thBody) return null;

    const isDualCard = Boolean(msg?.abGroupId || card?.closest?.('.zs-turn-pair'));
    const excluded = Boolean(isExcluded || thCard.classList.contains('is-ctx-excluded'));
    if (!isEnabled() || isDualCard || excluded || thCard.style.display === 'none' || !msg?.thought) {
      removeStrip(thCard);
      return null;
    }

    const raw = String(msg.thought || '');
    if (isLiveUpdate && isStreaming) {
      const now = Date.now();
      const lastTs = Number(thCard._zsThStripTs) || 0;
      const lastLen = Number(thCard._zsThStripLen) || 0;
      if (lastTs > 0 && (now - lastTs) < LIVE_THROTTLE_MS && Math.abs(raw.length - lastLen) < LIVE_MIN_DELTA) {
        return thCard.querySelector('.zs-th-strip');
      }
      thCard._zsThStripTs = now;
      thCard._zsThStripLen = raw.length;
    } else {
      thCard._zsThStripTs = Date.now();
      thCard._zsThStripLen = raw.length;
    }

    const steps = extractThoughtSteps(raw);
    if (!steps.length) {
      removeStrip(thCard);
      return null;
    }

    const sig = `${isStreaming ? '1' : '0'}|` + steps.map((s) => `${s.kind}:${s.norm}:${s.offset}`).join('|');
    const existing = thCard.querySelector('.zs-th-strip');
    if (existing && existing.dataset.zsSig === sig) {
      syncStripOverflow(existing);
      return existing;
    }

    const prevTrack = existing?.querySelector?.('.zs-th-strip-track') || null;
    const prevScrollLeft = Number(prevTrack?.scrollLeft) || 0;
    const prevActiveKey = existing?.dataset?.zsActiveKey || '';
    const wasAtEnd = !prevTrack || ((Number(prevTrack.scrollWidth) || 0) - (Number(prevTrack.clientWidth) || 0) - prevScrollLeft) <= 16;

    const scrollTrackSmooth = (targetLeft) => {
      const clamped = Math.max(0, targetLeft);
      if (typeof track.scrollTo === 'function') {
        try { track.scrollTo({ left: clamped, behavior: 'smooth' }); return; } catch (_) {}
      }
      track.scrollLeft = clamped;
    };

    const track = h('div', { className: 'zs-th-strip-track' });
    const metaEl = h('span', {
      className: `zs-th-strip-meta${isStreaming ? ' is-live' : ''}`,
      title: `${steps.length} reasoning step${steps.length === 1 ? '' : 's'}`,
      textContent: String(steps.length),
    });
    const prevBtn = h('button', {
      type: 'button',
      className: 'zs-th-strip-nav is-prev',
      title: 'Scroll steps left',
      'aria-label': 'Scroll thought steps left',
      textContent: '\u2039',
      onClick: (e) => {
        e.stopPropagation();
        scrollTrackSmooth((Number(track.scrollLeft) || 0) - 220);
        syncStripOverflow(strip);
      },
    });
    const nextBtn = h('button', {
      type: 'button',
      className: 'zs-th-strip-nav is-next',
      title: 'Scroll steps right',
      'aria-label': 'Scroll thought steps right',
      textContent: '\u203a',
      onClick: (e) => {
        e.stopPropagation();
        scrollTrackSmooth((Number(track.scrollLeft) || 0) + 220);
        syncStripOverflow(strip);
      },
    });

    const strip = h('div', {
      className: 'zs-th-strip',
      role: 'navigation',
      'aria-label': 'Thought steps',
      'data-zs-sig': sig,
    }, metaEl, prevBtn, track, nextBtn);

    let restoredActiveIdx = -1;
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const stepKey = `${step.kind}:${step.norm}:${step.offset}`;
      const isRestoredActive = Boolean(prevActiveKey && stepKey === prevActiveKey);
      if (isRestoredActive) restoredActiveIdx = i;
      const isLatest = Boolean(isStreaming && i === steps.length - 1);
      const btn = h('button', {
        type: 'button',
        className: `zs-th-step-btn${isLatest ? ' is-latest' : ''}${isRestoredActive ? ' is-active' : ''}`,
        title: `${i + 1}. ${step.label}`,
        onClick: (e) => {
          e.stopPropagation();
          jumpToThoughtStep(ctx, step, btn, i, steps.length);
        },
      },
        h('span', { className: 'zs-th-step-idx', 'aria-hidden': 'true', textContent: String(i + 1) }),
        h('span', { className: 'zs-th-step-lbl', textContent: step.label })
      );
      track.appendChild(btn);
    }
    if (restoredActiveIdx >= 0) {
      strip.dataset.zsActiveKey = prevActiveKey;
      metaEl.textContent = `${restoredActiveIdx + 1}/${steps.length}`;
    }

    track.addEventListener?.('scroll', () => syncStripOverflow(strip), { passive: true });
    if (existing) {
      unobserveStrip(existing);
      existing.replaceWith(strip);
    } else if (thBody.parentNode === thCard) {
      thCard.insertBefore(strip, thBody);
    } else if (thHead?.parentNode === thCard) {
      thCard.appendChild(strip);
    } else {
      thCard.appendChild(strip);
    }

    if (sharedStripRo) {
      try {
        trackToStrip.set(track, strip);
        sharedStripRo.observe(track);
      } catch (_) {}
    }

    const applyTrackScroll = () => {
      if (isStreaming && wasAtEnd) {
        track.scrollLeft = Number(track.scrollWidth) || 0;
      } else if (prevScrollLeft > 0) {
        track.scrollLeft = prevScrollLeft;
      }
      syncStripOverflow(strip);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(applyTrackScroll);
    else applyTrackScroll();

    return strip;
  }

  function syncAllMountedStrips() {
    const chatCol = Z.uiRefs?.chatCol;
    if (!chatCol) return;
    const msgs = Z.db?.getActiveMessages?.() || [];
    const byId = new Map();
    for (let i = 0; i < msgs.length; i++) {
      if (msgs[i]?.id) byId.set(msgs[i].id, msgs[i]);
    }
    const turns = chatCol.querySelectorAll('.zs-turn[data-msg-id]');
    for (let i = 0; i < turns.length; i++) {
      const card = turns[i];
      if (card.dataset?.zsPlaceholder === '1') continue;
      const msg = byId.get(card.dataset?.msgId);
      const thCard = card.querySelector('.zs-thought-card');
      if (!thCard || !msg) continue;
      const thHead = thCard.querySelector('.zs-thought-head');
      const thBody = thCard.querySelector('.zs-thought-body');
      const thChevron = thCard.querySelector('.cli-th-chev');
      decorateThoughtCard({
        msg,
        chat: Z.db?.getActiveChat?.(),
        card,
        thCard,
        thHead,
        thBody,
        thChevron,
        isStreaming: Boolean(msg.isStreaming),
        isExcluded: thCard.classList.contains('is-ctx-excluded'),
      });
    }
  }

  Z.registerSettingsExtension?.({
    key: EXT_KEY,
    label: 'Thought Step Strip',
    desc: 'Show a 1-line jump trail for heading/bold steps inside model thoughts',
    defaultVal: false,
    onChange: () => syncAllMountedStrips(),
  });

  Z.registerThoughtDecorator?.(decorateThoughtCard);

  Z.on('features:changed', ({ key } = {}) => {
    if (!key || key === EXT_KEY) syncAllMountedStrips();
  });
  Z.on('db:ready', () => syncAllMountedStrips());
  Z.on('chat:rendered', () => syncAllMountedStrips());

  Z.extThoughtStrip = {
    extractThoughtSteps,
    decorateThoughtCard,
    syncAllMountedStrips,
    jumpToThoughtStep,
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 14_ext_thought_strip.js <<<<<<<<<<<<<<<<<<<<
