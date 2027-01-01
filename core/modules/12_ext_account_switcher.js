// >>>>>>>>>>>>>>>>>>>> MODULE: 12_ext_account_switcher.js >>>>>>>>>>>>>>>>>>>>

/* === EXTENSION MODULE 12: GOOGLE MULTI-ACCOUNT SWITCHER (/u/N/) ===
 * Default-OFF opt-in standalone extension. Registers via core extension hooks
 * without modifying core/modules/00..11 or core/build.mjs.
 */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('12_ext_account_switcher', { name: 'Multi-Account Switcher Extension' })) return;

  const { h } = Z.dom;
  const EXT_KEY = 'enableAccountSwitcher';
  const ACCOUNT_REOPEN_KEY = '__ais_reremake_reopen_once_v1';
  const ACCOUNT_REOPEN_TTL_MS = 30000;

  function injectStyles() {
    if (document.getElementById('__zero_ext_acct_css')) return true;
    const root = document.head || document.documentElement;
    if (!root) return false;
    const st = document.createElement('style');
    st.id = '__zero_ext_acct_css';
    st.textContent = `
      .cli-acct-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 28px;
        max-width: 190px;
        padding: 0 9px;
        border: 1px solid var(--cli-border, #414868);
        border-radius: 3px;
        background: var(--cli-panel, #1f2335);
        color: var(--cli-fg, #a9b1d6);
        font-family: var(--cli-mono, monospace);
        font-size: 11.5px;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        flex-shrink: 0;
      }
      .cli-acct-pill:hover {
        background: var(--cli-row-sel, #292e42);
        border-color: var(--cli-border-strong, #565f89);
        color: var(--cli-fg-bright, #c0caf5);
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

  function buildAccountSlotUrl(uIndex) {
    const idx = String(uIndex ?? '').replace(/\D+/g, '') || '0';
    let origin = 'https://aistudio.google.com';
    try {
      if (typeof location !== 'undefined' && /^https:\/\/aistudio\.google\.com$/i.test(String(location.origin || ''))) {
        origin = location.origin;
      }
    } catch (_) {}
    return `${origin}/u/${idx}/prompts/new_chat`;
  }

  function buildSwitchAccountUrl() {
    const info = Z.rpc?.getAccountInfo?.() || {};
    const idx = info?.uIndex || '0';
    const origin = (typeof location !== 'undefined' && location.origin) ? location.origin : 'https://aistudio.google.com';
    const contUrl = `${origin}/u/${idx}/prompts/new_chat`;
    return `https://accounts.google.com/v3/signin/accountchooser?continue=${encodeURIComponent(contUrl)}&faa=1&flowName=GlifWebSignIn&flowEntry=AccountChooser`;
  }

  function markAccountSwitchReopen() {
    try {
      sessionStorage.setItem(ACCOUNT_REOPEN_KEY, JSON.stringify({ ts: Date.now() }));
    } catch (_) {}
  }

  function consumeAccountSwitchReopen() {
    try {
      const raw = sessionStorage.getItem(ACCOUNT_REOPEN_KEY);
      if (!raw) return false;
      sessionStorage.removeItem(ACCOUNT_REOPEN_KEY);
      const parsed = JSON.parse(raw);
      const ts = Number(parsed?.ts) || 0;
      return ts > 0 && (Date.now() - ts) <= ACCOUNT_REOPEN_TTL_MS;
    } catch (_) {
      try { sessionStorage.removeItem(ACCOUNT_REOPEN_KEY); } catch (_) {}
      return false;
    }
  }

  function openAccountSwitcherModal() {
    const info = Z.rpc?.getAccountInfo?.() || {};
    const curIdx = String(info.uIndex ?? '0');
    const acctLabel = info.email || `/u/${curIdx}`;
    const items = [0, 1, 2, 3, 4].map((idx) => {
      const sIdx = String(idx);
      const url = buildAccountSlotUrl(idx);
      return {
        label: `/u/${idx}  ${sIdx === curIdx ? '(active)' : ''}`.trim(),
        sub: sIdx === curIdx ? acctLabel : url,
        run: () => {
          if (sIdx === curIdx) {
            Z.io?.showToast?.(`Already on /u/${idx}`);
            return;
          }
          markAccountSwitchReopen();
          location.href = url;
        },
      };
    });
    items.push({
      label: 'Google Account Chooser...',
      sub: 'accounts.google.com',
      run: () => {
        const chooser = buildSwitchAccountUrl();
        if (chooser) window.open(chooser, '_blank', 'noopener');
      },
    });
    Z.ui?.openCliPicker?.({
      title: `Switch Google Account (Active: ${acctLabel})`,
      placeholder: null,
      note: 'Local IndexedDB (ais_reremake_db_v1) is shared across /u/N/ accounts. Google Drive sync and model quotas follow the active account.',
      items,
    });
  }

  let acctBtn = null;
  let hostCtx = null;

  function syncAccountBtn() {
    if (!acctBtn) return;
    const info = Z.rpc?.getAccountInfo?.() || {};
    acctBtn.textContent = info.email ? `${info.email}` : `/u/${String(info.uIndex ?? '0')}`;
  }

  function syncAccountBtnVisibility() {
    if (!hostCtx || !acctBtn) return;
    if (isEnabled()) {
      const { tabsRightEl, exitBtn, bookmarksBtn } = hostCtx;
      if (tabsRightEl && !acctBtn.isConnected) {
        const anchor = (bookmarksBtn && bookmarksBtn.isConnected) ? bookmarksBtn : exitBtn;
        tabsRightEl.insertBefore(acctBtn, anchor || null);
      }
      syncAccountBtn();
    } else if (acctBtn.isConnected) {
      acctBtn.remove();
    }
  }

  let reopenChecked = false;
  function maybeAutoReopenAfterSwitch() {
    if (reopenChecked) return;
    reopenChecked = true;
    if (consumeAccountSwitchReopen()) {
      Z.ui?.openWorkspace?.({ fromAuto: true });
    }
  }

  Z.registerSettingsExtension?.({
    key: EXT_KEY,
    label: 'Google Multi-Account Switcher (/u/N/)',
    desc: 'Add account slot pill and /u command (shares local IndexedDB)',
    defaultVal: false,
    onChange: () => syncAccountBtnVisibility(),
  });

  Z.registerSlashCommand?.({
    cmd: '/u',
    arg: '[0..4]',
    desc: 'Switch Google account slot (requires extension)',
    handler: async ({ arg }) => {
      if (!isEnabled()) {
        Z.io?.showToast?.('Enable "Google Multi-Account Switcher (/u/N/)" in Settings > Extensions');
        return;
      }
      if (/^[0-9]+$/.test(arg)) {
        markAccountSwitchReopen();
        location.href = buildAccountSlotUrl(arg);
        return;
      }
      openAccountSwitcherModal();
    },
  });

  Z.registerTopbarAction?.((ctx) => {
    hostCtx = ctx;
    if (!acctBtn) {
      acctBtn = h('button', {
        type: 'button',
        className: 'cli-acct-pill',
        title: 'Switch Google AI Studio account slot (/u/N/)',
        'aria-label': 'Switch Google account',
        onClick: (e) => {
          e.stopPropagation();
          openAccountSwitcherModal();
        },
      });
    }
    syncAccountBtn();
    return isEnabled() ? acctBtn : null;
  });

  Z.on('features:changed', ({ key } = {}) => {
    if (!key || key === EXT_KEY || key === 'enableBookmarks') syncAccountBtnVisibility();
  });
  Z.on('db:ready', () => {
    syncAccountBtnVisibility();
  });
  Z.on('account:updated', () => {
    if (isEnabled()) syncAccountBtn();
  });
  Z.on('ui:mounted', () => {
    syncAccountBtnVisibility();
    maybeAutoReopenAfterSwitch();
  });

  // Cover case where shell mounted before this extension loaded
  if (Z.uiRefs?.toolbarGroupEl) {
    hostCtx = {
      tabsRightEl: Z.uiRefs.toolbarGroupEl,
      exitBtn: Z.uiRefs.toolbarGroupEl.querySelector?.('.ais-re-exit-btn') || null,
      bookmarksBtn: Z.uiRefs.bookmarksBtn || null,
    };
    syncAccountBtnVisibility();
    maybeAutoReopenAfterSwitch();
  }

  if (Z.rpc) {
    Z.rpc.buildAccountSlotUrl = buildAccountSlotUrl;
    Z.rpc.buildSwitchAccountUrl = buildSwitchAccountUrl;
  }

  Z.extAccountSwitcher = {
    buildAccountSlotUrl,
    buildSwitchAccountUrl,
    openAccountSwitcherModal,
    markAccountSwitchReopen,
    consumeAccountSwitchReopen,
    syncAccountBtnVisibility,
  };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 12_ext_account_switcher.js <<<<<<<<<<<<<<<<<<<<
