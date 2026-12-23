// >>>>>>>>>>>>>>>>>>>> MODULE: 01_css_themes.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 01: BASE CSS & LORE DARK/LIGHT THEMES === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('01_css_themes', { name: 'Base CSS & Theme Presets' })) return;

  const { hexToRgb, hexToRgba } = Z.dom;

  const TOKYO_NIGHT_PRESET = {
    name: 'Tokyo Night Storm (Default)',
    isDark: true,
    bg: '#1a1b26',
    bgDeep: '#16161e',
    surface: '#1f2335',
    surfaceHigh: '#24283b',
    surfaceHighest: '#292e42',
    sidebar: '#1f2335',
    composerBg: '#16161e',
    userBubble: '#24283b',
    text: '#c0caf5',
    textBody: '#a9b1d6',
    muted: '#828bb8',
    dim: '#737aa2',
    accent: '#7aa2f7',
    tabActive: '#2e6fe8',
    rule: '#3b4261',
    border: '#414868',
    borderSoft: '#3b4261',
    borderStrong: '#565f89',
    inlineBg: '#292e42',
    cyan: '#7dcfff',
    cyanSoft: '#7dcfff',
    cyanVivid: '#2ac3de',
    green: '#9ece6a',
    magenta: '#bb9af7',
    purple: '#bb9af7',
    yellow: '#e0af68',
    orange: '#ff9e64',
    red: '#f7768e',
    teal: '#73daca',
    runBg: '#2e6fe8',
    runFg: '#ffffff',
    builtin: true,
  };

  const TM_PRESETS = {
    'tokyo-night': TOKYO_NIGHT_PRESET,
    auto: TOKYO_NIGHT_PRESET,
    default: TOKYO_NIGHT_PRESET,
  };

  function detectNativeLightMode() {
    try {
      const htmlEl = document.documentElement;
      const bodyEl = document.body;
      const appEl = document.querySelector?.('ms-app') || bodyEl || htmlEl;
      if (htmlEl?.classList?.contains('light-theme') || bodyEl?.classList?.contains('light-theme')) return true;
      if (htmlEl?.classList?.contains('dark-theme') || bodyEl?.classList?.contains('dark-theme')) return false;
      if (typeof getComputedStyle === 'function' && appEl) {
        const cs = getComputedStyle(appEl);
        const scheme = String(cs?.colorScheme || '').trim().toLowerCase();
        if (scheme === 'light') return true;
        if (scheme === 'dark') return false;
        const bg = String(cs?.backgroundColor || '');
        const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        if (m) {
          const alpha = m[4] === undefined ? 1 : Number(m[4]);
          if (alpha > 0.2) {
            const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
            return lum > 0.55;
          }
        }
      }
      if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function hasNativeCssTokens() {
    try {
      if (typeof getComputedStyle !== 'function' || !document.documentElement) return false;
      const val = getComputedStyle(document.documentElement).getPropertyValue('--color-v3-surface');
      return Boolean(val && val.trim());
    } catch (_) {
      return false;
    }
  }

  const BOOT_PREFS_KEY = '__ais_reremake_boot_v1';

  function loadBootPrefsSync() {
    try {
      const raw = localStorage.getItem(BOOT_PREFS_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj === 'object' ? obj : null;
    } catch (_) {
      return null;
    }
  }

  function saveBootPrefsSync(prefs) {
    if (!prefs) return;
    try {
      const snap = {
        autoOpenWorkspace: Boolean(prefs.autoOpenWorkspace),
        themeId: 'tokyo-night',
        chatMaxWidthPx: prefs.chatMaxWidthPx,
        userFontSizePx: prefs.userFontSizePx,
        modelFontSizePx: prefs.modelFontSizePx,
        codeFontSizePx: prefs.codeFontSizePx,
        thoughtFontSizePx: prefs.thoughtFontSizePx,
        previewFontSizePx: prefs.previewFontSizePx,
        composerFontSizePx: prefs.composerFontSizePx,
        turnGapPx: prefs.turnGapPx,
        scrollbarWidthPx: prefs.scrollbarWidthPx,
        codeWrapLines: prefs.codeWrapLines !== false,
        monospaceProse: Boolean(prefs.monospaceProse),
        leftCollapsed: Boolean(prefs.leftCollapsed),
        rightCollapsed: Boolean(prefs.rightCollapsed),
      };
      localStorage.setItem(BOOT_PREFS_KEY, JSON.stringify(snap));
    } catch (_) {}
  }

  function ensureZeroFontPreloadLinks(headRoot) {
    if (!headRoot) return;
    try {
      if (!document.getElementById('__zero_fonts_pre1')) {
        const l1 = document.createElement('link');
        l1.id = '__zero_fonts_pre1';
        l1.rel = 'preconnect';
        l1.href = 'https://fonts.gstatic.com';
        l1.crossOrigin = 'anonymous';
        headRoot.appendChild(l1);
      }
      if (!document.getElementById('__zero_fonts_css')) {
        const lf = document.createElement('link');
        lf.id = '__zero_fonts_css';
        lf.rel = 'stylesheet';
        lf.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap';
        headRoot.appendChild(lf);
      }
    } catch (_) {}
  }

  function injectBaseStyles() {
    if (document.getElementById('__zero_css')) return true;
    const root = document.head || document.documentElement;
    if (!root) return false;
    ensureZeroFontPreloadLinks(root);
    const bootSnap = loadBootPrefsSync();
    const bootTheme = getEffectiveTheme(bootSnap?.themeId || 'auto');
    const st = document.createElement('style');
    st.id = '__zero_css';
    st.textContent = `
      #__zero_root {
        position: fixed;
        inset: 0;
        z-index: 2147483640;
        display: flex;
        flex-direction: row;
        overflow: hidden;
        background: var(--ais-bg, ${bootTheme.bg});
        color: var(--ais-text, ${bootTheme.text});
        color-scheme: var(--ais-scheme, ${bootTheme.isDark ? 'dark' : 'light'});
        scrollbar-color: auto;
        scrollbar-width: auto;
        font-family: Inter, "Google Sans", system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        font-size: 14px;
        --ais-user-fs: ${Number(bootSnap?.userFontSizePx) || 14}px;
        --ais-model-fs: ${Number(bootSnap?.modelFontSizePx) || 14}px;
        --ais-code-fs: ${Number(bootSnap?.codeFontSizePx) || 13}px;
        --ais-thought-fs: ${Number(bootSnap?.thoughtFontSizePx) || 12.5}px;
        --ais-preview-fs: ${Number(bootSnap?.previewFontSizePx) || 12}px;
        --ais-composer-fs: ${Number(bootSnap?.composerFontSizePx) || 14}px;
        --ais-turn-gap: ${Math.max(6, Number(bootSnap?.turnGapPx) || 6)}px;
        --ais-scroll-w: ${Math.max(4, Math.min(24, Number(bootSnap?.scrollbarWidthPx) || 6))}px;
        --ais-scroll-ed-w: ${Math.max(5, Math.min(25, (Number(bootSnap?.scrollbarWidthPx) || 6) + 1))}px;
        --ais-chat-max-w: ${(Number(bootSnap?.chatMaxWidthPx) || 1000) >= 1800 ? '100%' : `${Number(bootSnap?.chatMaxWidthPx) || 1000}px`};
      }
      #__zero_root.ais-re-hidden { display: none !important; }
      #__zero_right_host {
        flex: 0 0 auto;
        min-width: 0;
        min-height: 0;
        height: 100%;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        background: var(--ais-bg, ${bootTheme.bg});
        color: var(--ais-text, ${bootTheme.text});
        color-scheme: var(--ais-scheme, ${bootTheme.isDark ? 'dark' : 'light'});
        font-family: Inter, "Google Sans", system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        font-size: 14px;
      }
      #__zero_right_host.collapsed { display: none; }
      #__zero_portal {
        position: fixed;
        inset: 0;
        z-index: 2147483645;
        pointer-events: none;
        font-family: Inter, "Google Sans", system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        font-size: 14px;
        color: var(--ais-text, ${bootTheme.text});
        color-scheme: var(--ais-scheme, ${bootTheme.isDark ? 'dark' : 'light'});
      }
      #__zero_portal.ais-re-hidden { display: none !important; }
      #__zero_portal > * {
        pointer-events: auto;
      }
      #__zero_portal > .zs-toast {
        pointer-events: none;
      }
      #__zero_left_rail, .ais-re-left-rail {
        width: 244px;
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        min-height: 0;
        background: var(--ais-sidebar, #191919);
        color: var(--ais-text, #d4d4d4);
        border-right: 1px solid var(--ais-border-soft, #262626);
        overflow: hidden;
      }
      #__zero_left_rail.collapsed, .ais-re-left-rail.collapsed { display: none; }
      .ais-re-exit-bar {
        height: 48px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 0 8px 0 10px;
        border-bottom: 1px solid var(--ais-border-soft, #262626);
      }
      .ais-re-exit-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        padding: 0 10px;
        border: 1px solid transparent;
        border-radius: 999px;
        background: transparent;
        color: var(--ais-text, #d4d4d4);
        font: inherit;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 0.14s, border-color 0.14s;
      }
      .ais-re-exit-btn:hover {
        background: var(--ais-hover, rgba(212,212,212,0.08));
        border-color: var(--ais-border-soft, #262626);
      }
      #__zero_launcher.ais-re-launcher-nav {
        display: flex;
        align-items: center;
        justify-content: flex-start;
        gap: 8px;
        width: 100%;
        height: 34px;
        margin: 2px 0 6px;
        padding: 0 10px;
        border-radius: 10px;
        background: var(--color-v3-surface-container-high, #252525);
        border: 1px solid var(--color-v3-outline, #333333);
        color: var(--color-v3-text, #d4d4d4);
        font-family: Inter, "Google Sans", system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
        flex-shrink: 0;
        white-space: nowrap;
        transition: background-color 0.14s, border-color 0.14s;
      }
      #__zero_launcher.ais-re-launcher-float {
        position: fixed;
        top: 10px;
        left: 52px;
        z-index: 1030;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 12px;
        border-radius: 999px;
        background: var(--color-v3-surface-container-high, #252525);
        border: 1px solid var(--color-v3-outline, #333333);
        color: var(--color-v3-text, #d4d4d4);
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.24);
        font-family: Inter, "Google Sans", system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 0.14s, border-color 0.14s;
      }
      #__zero_launcher:hover {
        background: var(--color-v3-surface-container-highest, #2a2a2a);
      }
      #__zero_launcher.ais-re-hidden { display: none !important; }
      .ais-re-left-actions-row {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 10px 8px;
        flex-shrink: 0;
      }
      .ais-re-left-new-btn {
        flex: 1 1 auto;
        justify-content: center;
        height: 32px;
        padding: 0 10px;
        font-size: 12.5px;
      }
      .ais-re-center-col {
        flex: 1 1 auto;
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .ais-re-header {
        height: 48px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 14px;
        background: var(--ais-bg, #191919);
        border-bottom: 1px solid var(--ais-border-soft, #262626);
        min-width: 0;
      }
      .ais-re-header .zs-title-wrap {
        flex: 0 1 260px;
        width: auto;
        min-width: 110px;
        max-width: 320px;
      }
      .ais-re-toolbar-group {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
        font-family: Inter, "Google Sans", system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      }
      .ais-re-tb-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        padding: 0;
        border: none;
        border-radius: 999px;
        background: transparent;
        color: var(--ais-muted, #8c8c8c);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 0.14s, color 0.14s;
      }
      .ais-re-tb-btn:hover:not(:disabled) {
        background: var(--ais-hover, rgba(212,212,212,0.08));
        color: var(--ais-text, #d4d4d4);
      }
      .ais-re-tb-btn.is-active {
        background: var(--ais-surface-highest, #2a2a2a);
        color: var(--ais-text, #d4d4d4);
      }
      .ais-re-tb-btn.is-linked {
        color: var(--ais-accent, #8ab4f8);
      }
      #__zero_root.zs-boot-pending > * { opacity: 0 !important; pointer-events: none !important; }
      #__zero_root *, #__zero_root *::before, #__zero_root *::after,
      #__zero_right_host *, #__zero_right_host *::before, #__zero_right_host *::after,
      #__zero_portal *, #__zero_portal *::before, #__zero_portal *::after,
      #__zero_launcher, #__zero_launcher *, #__zero_launcher *::before, #__zero_launcher *::after {
        box-sizing: border-box;
      }
      .zs-topbar {
        position: relative;
        z-index: 20;
        height: 50px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 0 12px;
        background: var(--ais-sidebar, #191919);
        border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.09));
        min-width: 0;
        overflow-x: hidden;
      }
      .zs-icon-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        padding: 0;
        border: 1px solid transparent;
        border-radius: 999px;
        background: transparent;
        color: var(--ais-muted, #8c8c8c);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 0.14s, color 0.14s, border-color 0.14s;
      }
      .zs-icon-btn:hover:not(:disabled) { background: var(--ais-hover, rgba(255,255,255,0.08)); color: var(--ais-text, #d4d4d4); }
      .zs-icon-btn.is-active { background: var(--ais-accent-dim, rgba(138,180,248,0.16)); color: var(--ais-accent, #8ab4f8); border-color: var(--ais-accent-border, rgba(138,180,248,0.4)); }
      .zs-icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }
      .zs-brand { font-size: 14px; font-weight: 600; letter-spacing: -0.01em; color: var(--ais-text, #d4d4d4); white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
      .zs-brand-badge { font-size: 10.5px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: var(--ais-accent-dim, rgba(138,180,248,0.16)); color: var(--ais-accent, #8ab4f8); }
      .zs-title-wrap { flex: 0 0 184px; width: 184px; min-width: 184px; max-width: 184px; display: flex; align-items: center; gap: 4px; border: 1px solid transparent; border-radius: 8px; padding: 2px 4px 2px 0; transition: background-color 0.12s, border-color 0.12s; }
      .zs-title-wrap:hover { background: var(--ais-hover, rgba(255,255,255,0.05)); }
      .zs-title-wrap:focus-within { background: var(--ais-surface, #1f1f1f); border-color: var(--ais-accent, #8ab4f8); }
      .zs-title-input { flex: 1 1 auto; min-width: 0; background: transparent; border: none; border-radius: 6px; padding: 3px 6px; color: var(--ais-text, #d4d4d4); font: inherit; font-size: 13.5px; font-weight: 500; outline: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-acct-wrap { position: relative; display: inline-flex; align-items: center; flex-shrink: 0; }
      .zs-acct-btn { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 8px 0 5px; border-radius: 999px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; max-width: 162px; white-space: nowrap; transition: background-color 0.14s, border-color 0.14s; }
      .zs-acct-btn:hover, .zs-acct-btn.open { background: var(--ais-hover, rgba(255,255,255,0.09)); border-color: var(--ais-muted, #8c8c8c); }
      .zs-acct-ring { width: 20px; height: 20px; border-radius: 999px; padding: 2px; background: conic-gradient(#ea4335 0 90deg, #fbbc04 90deg 180deg, #34a853 180deg 270deg, #4285f4 270deg 360deg); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .zs-acct-ava { width: 100%; height: 100%; border-radius: 999px; background: #e86c1c; color: #fff; font-size: 10px; font-weight: 700; display: flex; align-items: center; justify-content: center; overflow: hidden; line-height: 1; }
      .zs-acct-ava img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 999px; }
      .zs-acct-lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; color: var(--ais-text, #d4d4d4); }
      .zs-acct-caret { color: var(--ais-muted, #8c8c8c); flex-shrink: 0; transform: rotate(90deg); opacity: 0.85; }
      .zs-acct-pop { position: fixed; top: 52px; left: 16px; width: min(304px, calc(100vw - 24px)); z-index: 2147483647; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 16px 40px rgba(0,0,0,0.52); padding: 12px; display: none; flex-direction: column; gap: 10px; }
      .zs-acct-pop.open { display: flex; }
      .zs-acct-card { display: flex; align-items: center; gap: 10px; padding: 4px 2px; }
      .zs-acct-ring.lg { width: 38px; height: 38px; padding: 2.5px; }
      .zs-acct-ring.lg .zs-acct-ava { font-size: 16px; }
      .zs-acct-meta { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; }
      .zs-acct-email { font-size: 12.5px; font-weight: 600; color: var(--ais-text, #d4d4d4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-acct-sub { font-size: 11px; color: var(--ais-muted, #8c8c8c); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .zs-acct-slot-pill { font-size: 10.5px; font-weight: 600; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--ais-accent-border, rgba(138,180,248,0.38)); background: var(--ais-accent-dim, rgba(138,180,248,0.14)); color: var(--ais-accent, #8ab4f8); }
      .zs-acct-note { font-size: 11px; line-height: 1.35; color: var(--ais-muted, #8c8c8c); padding: 7px 10px; border-radius: 10px; background: color-mix(in srgb, var(--ais-bg, #191919) 55%, transparent); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); }
      .zs-acct-actions { display: flex; flex-direction: column; gap: 6px; }
      .zs-acct-act-btn { width: 100%; justify-content: center; height: 34px; }
      .zs-title-save { display: none; width: 24px; height: 24px; border-radius: 6px; border: none; background: transparent; color: var(--ais-muted, #8c8c8c); cursor: pointer; align-items: center; justify-content: center; flex-shrink: 0; transition: background-color 0.12s, color 0.12s; }
      .zs-title-wrap.is-dirty .zs-title-save, .zs-title-wrap:focus-within .zs-title-save { display: inline-flex; }
      .zs-title-wrap.is-dirty .zs-title-save { color: #81c995; background: rgba(129,201,149,0.14); }
      .zs-title-save:hover { background: rgba(129,201,149,0.24) !important; color: #81c995 !important; }
      .zs-status-pill { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; padding: 4px 10px; border-radius: 999px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.09)); color: var(--ais-muted, #8c8c8c); white-space: nowrap; max-width: 340px; overflow: hidden; text-overflow: ellipsis; }
      .zs-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; background: #fdd663; }
      .zs-status-pill.ok .zs-dot { background: #81c995; }
      .zs-status-pill.err .zs-dot { background: #f28b82; }
      .zs-status-pill.ok { color: var(--ais-text, #d4d4d4); }
      .zs-status-pill.err { color: #f28b82; border-color: rgba(242,139,130,0.4); }
      .zs-grow { flex: 1 1 auto; min-width: 0; }
      .zs-workspace { position: relative; z-index: 1; flex: 1 1 auto; width: 100%; min-width: 0; min-height: 0; display: flex; flex-direction: row; overflow: hidden; background: transparent; }
      .zs-side { position: relative; z-index: 25; flex-shrink: 0; display: flex; flex-direction: column; min-height: 0; background: var(--ais-sidebar, #191919); overflow: hidden; }
      .zs-side .zs-settings-card, .zs-side .zs-input, .zs-side .zs-select, .zs-side .zs-icon-sm-btn, .zs-side .zs-pill-btn { background: var(--ais-surface, #1f1f1f); }
      .zs-side .zs-pill-btn.primary { background: var(--ais-run-bg, #f1f3f5); border-color: var(--ais-run-bg, #f1f3f5); color: var(--ais-run-fg, #141416); }
      .zs-side-left { width: 276px; border-right: 1px solid var(--ais-border-soft, rgba(255,255,255,0.09)); }
      .zs-side-right { width: 310px; border-left: 1px solid var(--ais-border-soft, rgba(255,255,255,0.09)); }
      .zs-side.collapsed { display: none; }
      .zs-side-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 12px 10px 8px 12px; flex-shrink: 0; }
      .zs-side-left .zs-side-head { padding: 10px 9px 8px 10px; gap: 4px; }
      .zs-side-title { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ais-muted, #8c8c8c); white-space: nowrap; }
      .zs-side-left .zs-side-title { font-size: 11px; letter-spacing: 0.02em; }
      .zs-side-head-acts { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .zs-side-left .zs-side-head-acts { gap: 3px; }
      .zs-icon-sm-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border-radius: 999px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-surface, #1f1f1f); color: var(--ais-muted, #8c8c8c); cursor: pointer; flex-shrink: 0; transition: background-color 0.14s, color 0.14s, border-color 0.14s; }
      .zs-side-left .zs-icon-sm-btn { width: 25px; height: 25px; }
      .zs-side-left .zs-pill-btn { padding: 4px 9px; font-size: 12px; gap: 3px; }
      .zs-icon-sm-btn:hover:not(:disabled) { background: var(--ais-hover, rgba(255,255,255,0.08)); border-color: var(--ais-muted, #8c8c8c); color: var(--ais-text, #d4d4d4); }
      .zs-icon-sm-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .zs-pill-btn { display: inline-flex; align-items: center; gap: 5px; padding: 5px 11px; border-radius: 999px; border: 1px solid var(--ais-border, #333333); background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; transition: background-color 0.14s, border-color 0.14s; }
      .zs-pill-btn:hover:not(:disabled) { background: var(--ais-hover, rgba(255,255,255,0.08)); border-color: var(--ais-muted, #8c8c8c); }
      .zs-pill-btn.primary { background: var(--ais-run-bg, #f1f3f5); border-color: var(--ais-run-bg, #f1f3f5); color: var(--ais-run-fg, #141416); font-weight: 600; }
      .zs-pill-btn.primary:hover:not(:disabled) { opacity: 0.9; filter: none; }
      .zs-pill-btn.danger-solid { background: #e05d53; border-color: #e05d53; color: #fff; font-weight: 600; }
      .zs-pill-btn.danger-solid:hover:not(:disabled) { filter: brightness(1.08); }
      .zs-pill-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .zs-search-wrap { padding: 0 10px 8px; flex-shrink: 0; }
      .zs-input, .zs-select { width: 100%; background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); border-radius: 10px; padding: 7px 10px; font: inherit; font-size: 13px; outline: none; }
      .zs-select-wrap { position: relative; display: block; width: 100%; }
      .zs-select { appearance: none; -webkit-appearance: none; padding-right: 36px; cursor: pointer; }
      .zs-select-arrow { position: absolute; right: 14px; top: 50%; transform: translateY(-50%) rotate(90deg); display: inline-flex; align-items: center; justify-content: center; color: var(--ais-muted, #8c8c8c); pointer-events: none; transition: color 0.14s; }
      .zs-select-wrap:hover .zs-select-arrow, .zs-select-wrap:focus-within .zs-select-arrow { color: var(--ais-text, #d4d4d4); }
      .zs-input:focus, .zs-select:focus { border-color: var(--ais-accent, #8ab4f8); }
      .zs-side-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 4px 8px 12px; display: flex; flex-direction: column; gap: 4px; scrollbar-width: auto; }
      .zs-side-scroll::-webkit-scrollbar { width: var(--ais-scroll-w, 6px); }
      .zs-side-scroll::-webkit-scrollbar-track { background: rgba(128,128,128,0.08); border-radius: 999px; }
      .zs-side-scroll::-webkit-scrollbar-thumb { background: rgba(155,160,170,0.36); border-radius: 999px; }
      .zs-side-scroll::-webkit-scrollbar-thumb:hover { background: rgba(155,160,170,0.62); }
      .zs-side-scroll::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
      .zs-chat-nav-item { flex-shrink: 0; display: flex; align-items: center; gap: 6px; padding: 7px 7px 7px 9px; border-radius: 10px; cursor: pointer; border: 1px solid transparent; color: var(--ais-text, #d4d4d4); transition: background-color 0.12s, border-color 0.12s; }
      .zs-chat-nav-item:hover { background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-chat-nav-item.active { background: var(--ais-accent-dim, rgba(138,180,248,0.15)); border-color: var(--ais-accent-border, rgba(138,180,248,0.32)); }
      .zs-chat-nav-main { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .zs-chat-nav-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .zs-chat-nav-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 500; flex: 1 1 auto; min-width: 0; }
      .zs-chat-state-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; display: inline-block; }
      .zs-chat-state-dot.is-gen { background: var(--ais-accent, #8ab4f8); box-shadow: 0 0 0 2px var(--ais-accent-dim, rgba(138,180,248,0.28)); animation: zsDotPulse 1.1s ease-in-out infinite; }
      .zs-chat-state-dot.is-ready { background: #81c995; box-shadow: 0 0 6px rgba(129,201,149,0.55); }
      .zs-chat-state-dot.is-locked { background: #fdd663; opacity: 0.85; }
      @keyframes zsDotPulse { 0%,100% { transform: scale(0.85); opacity: 0.55; } 50% { transform: scale(1.2); opacity: 1; } }
      .zs-chat-state-tag { font-size: 10px; font-weight: 600; padding: 1px 5px; border-radius: 999px; white-space: nowrap; }
      .zs-chat-state-tag.is-gen { background: var(--ais-accent-dim, rgba(138,180,248,0.16)); color: var(--ais-accent, #8ab4f8); }
      .zs-chat-state-tag.is-ready { background: rgba(129,201,149,0.16); color: #81c995; }
      .zs-chat-state-tag.is-locked { background: rgba(253,214,99,0.14); color: #fdd663; }
      .zs-chat-nav-item.is-other-tab { opacity: 0.65; }
      .zs-chat-nav-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--ais-muted, #8c8c8c); }
      .zs-chat-nav-sub mark { background: rgba(250, 189, 47, 0.34); color: inherit; border-radius: 3px; padding: 0 2px; }
      .zs-nav-trail { width: auto; min-height: 28px; height: auto; flex-shrink: 0; display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
      .zs-nav-trail.is-prompt { width: auto; min-height: 28px; height: auto; }
      .zs-chat-nav-item.editing .zs-nav-trail { width: auto; height: auto; }
      .zs-chat-nav-cnt { display: inline-grid; grid-template-columns: 25px 7px 41px; align-items: center; font-size: 11px; line-height: 24px; color: var(--ais-muted, #8c8c8c); white-space: nowrap; font-variant-numeric: tabular-nums; }
      .zs-cnt-msgs { text-align: right; overflow: hidden; text-overflow: ellipsis; }
      .zs-cnt-sep { text-align: center; opacity: 0.7; }
      .zs-cnt-toks { text-align: left; overflow: hidden; text-overflow: ellipsis; }
      .zs-nav-actions { display: none; align-items: center; justify-content: flex-end; gap: 4px; width: auto; height: auto; }
      .zs-chat-nav-item:hover .zs-nav-actions, .zs-chat-nav-item:focus-within .zs-nav-actions, .zs-chat-nav-item.confirming-del .zs-nav-actions { display: flex; }
      .zs-chat-nav-item:hover .zs-chat-nav-cnt, .zs-chat-nav-item:focus-within .zs-chat-nav-cnt, .zs-chat-nav-item.editing .zs-chat-nav-cnt, .zs-chat-nav-item.confirming-del .zs-chat-nav-cnt { display: none; }
      .zs-prompt-item:hover .zs-nav-trail.is-prompt .zs-nav-actions, .zs-prompt-item:focus-within .zs-nav-trail.is-prompt .zs-nav-actions, .zs-prompt-item.editing .zs-nav-trail.is-prompt .zs-nav-actions, .zs-prompt-item.confirming-del .zs-nav-trail.is-prompt .zs-nav-actions { display: flex; }
      .zs-chat-rename-in { width: 100%; background: var(--ais-bg, #191919); border: 1px solid var(--ais-accent, #8ab4f8); border-radius: 6px; padding: 2px 6px; color: var(--ais-text, #d4d4d4); font: inherit; font-size: 13px; font-weight: 500; outline: none; }
      .zs-nav-act { width: 28px; height: 28px; border-radius: 7px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: color-mix(in srgb, var(--ais-bg, #191919) 48%, transparent); color: var(--ais-muted, #8c8c8c); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; padding: 0; transition: background-color 0.12s, border-color 0.12s, color 0.12s; }
      .zs-nav-act:hover { background: var(--ais-hover, rgba(255,255,255,0.12)); border-color: var(--ais-muted, #8c8c8c); color: var(--ais-text, #d4d4d4); }
      .zs-nav-act.save { width: 30px; height: 30px; color: #81c995; border-color: rgba(129,201,149,0.4); background: rgba(129,201,149,0.14); }
      .zs-nav-act.save:hover { background: rgba(129,201,149,0.24); border-color: #81c995; color: #81c995; }
      .zs-nav-act.danger:hover { background: rgba(242,139,130,0.18); border-color: rgba(242,139,130,0.52); color: #f28b82; }
      .zs-nav-act.confirm-del { color: #ffffff; background: #d93025; border-color: #f28b82; box-shadow: 0 2px 8px rgba(217,48,37,0.38); }
      .zs-nav-act.confirm-del:hover { background: #ea4335; border-color: #ffffff; color: #ffffff; }
      .zs-nav-act.cancel-del { color: var(--ais-text, #d4d4d4); border-color: var(--ais-border, rgba(255,255,255,0.22)); }
      .zs-nav-act.cancel-del:hover { background: var(--ais-hover, rgba(255,255,255,0.16)); }
      .zs-toast { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%) translateY(10px); z-index: 2147483647; padding: 8px 14px; border-radius: 999px; background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); border: 1px solid var(--ais-border, #333333); box-shadow: 0 10px 28px rgba(0,0,0,0.45); font-size: 12.5px; font-weight: 500; opacity: 0; pointer-events: none; transition: opacity 0.16s, transform 0.16s; max-width: min(520px, calc(100vw - 32px)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-toast.visible { opacity: 1; transform: translateX(-50%) translateY(0); }
      .zs-settings-card { margin: 0 8px 10px; padding: 10px; border-radius: 12px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); display: flex; flex-direction: column; gap: 9px; flex-shrink: 0; }
      .zs-settings-card.is-collapsed { padding: 7px 8px; margin-bottom: 6px; gap: 0; }
      .zs-settings-card.is-collapsed .zs-rs-model-lbl,
      .zs-settings-card.is-collapsed .zs-rs-extra { display: none; }
      .zs-rs-extra { display: flex; flex-direction: column; gap: 9px; }
      .zs-side-head.is-collapsible { cursor: pointer; user-select: none; border-radius: 8px; transition: background-color 0.12s; }
      .zs-side-head.is-collapsible:hover { background: var(--ais-hover, rgba(255,255,255,0.05)); }
      .zs-rs-title-row { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
      .zs-rs-arrow { font-size: 10px; width: 10px; text-align: center; color: var(--ais-muted, #8c8c8c); flex-shrink: 0; }
      .zs-rs-badges { display: inline-flex; align-items: center; gap: 4px; flex-wrap: nowrap; justify-content: flex-end; min-width: 0; overflow: hidden; }
      .zs-rs-badge { font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: var(--ais-accent-dim, rgba(138,180,248,0.16)); color: var(--ais-accent, #8ab4f8); border: 1px solid var(--ais-accent-border, rgba(138,180,248,0.34)); line-height: 1.35; white-space: nowrap; }
      .zs-field-label { font-size: 11.5px; font-weight: 500; color: var(--ais-muted, #8c8c8c); display: flex; align-items: center; justify-content: space-between; margin-bottom: 3px; }
      .zs-prompt-item { flex-shrink: 0; border-radius: 10px; border: 1px solid transparent; padding: 7px 9px; display: flex; flex-direction: column; gap: 6px; cursor: pointer; transition: background-color 0.12s, border-color 0.12s; }
      .zs-prompt-item:hover { background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-prompt-item.active { background: var(--ais-accent-dim, rgba(138,180,248,0.15)); border-color: var(--ais-accent-border, rgba(138,180,248,0.36)); }
      .zs-prompt-item.editing { background: var(--ais-surface, #1f1f1f); border-color: var(--ais-accent, #8ab4f8); cursor: default; }
      .zs-prompt-row { display: flex; align-items: center; gap: 7px; min-width: 0; }
      .zs-prompt-row input[type="radio"] { flex-shrink: 0; accent-color: var(--ais-accent, #8ab4f8); cursor: pointer; }
      .zs-prompt-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
      .zs-prompt-name { font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ais-text, #d4d4d4); }
      .zs-prompt-first { font-size: 11.5px; color: var(--ais-muted, #8c8c8c); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-prompt-name mark, .zs-prompt-first mark { background: rgba(250, 189, 47, 0.34); color: inherit; border-radius: 3px; padding: 0 2px; }
      .zs-prompt-title { width: 100%; background: var(--ais-bg, #191919); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); border-radius: 7px; padding: 4px 8px; color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12.5px; font-weight: 600; outline: none; }
      .zs-prompt-title:focus { border-color: var(--ais-accent, #8ab4f8); }
      .zs-prompt-ta { width: 100%; min-height: 96px; max-height: 260px; resize: vertical; background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); border-radius: 8px; padding: 7px 9px; font: inherit; font-size: 12px; line-height: 1.45; outline: none; }
      .zs-prompt-ta:focus { border-color: var(--ais-accent, #8ab4f8); }
      .zs-prompt-modal-backdrop { position: fixed; inset: 0; z-index: 2147483646; background: rgba(0,0,0,0.62); backdrop-filter: blur(3px); display: flex; align-items: center; justify-content: center; padding: 24px; }
      .zs-prompt-modal { width: min(1100px, calc(100vw - 48px)); height: min(88vh, calc(100vh - 48px)); background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 24px 60px rgba(0,0,0,0.6); padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
      .zs-prompt-modal-head { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
      .zs-prompt-modal-title { flex: 1 1 auto; min-width: 0; background: var(--ais-bg, #191919); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); border-radius: 10px; padding: 8px 12px; color: var(--ais-text, #d4d4d4); font: inherit; font-size: 15px; font-weight: 600; outline: none; }
      .zs-prompt-modal-title:focus { border-color: var(--ais-accent, #8ab4f8); }
      #__zero_root .zs-prompt-modal-ta, #__zero_portal .zs-prompt-modal-ta { flex: 1 1 auto; min-height: 160px; width: 100%; resize: none; background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); border-radius: 12px; padding: 12px 14px; font: inherit; font-size: 13.5px !important; line-height: 1.55 !important; outline: none; }
      .zs-prompt-modal-ta:focus { border-color: var(--ais-accent, #8ab4f8); }
      .zs-prompt-modal-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-shrink: 0; font-size: 11.5px; color: var(--ais-muted, #8c8c8c); }
      .zs-small-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); background: transparent; color: var(--ais-text, #d4d4d4); border-radius: 6px; padding: 3px 8px; font: inherit; font-size: 11px; line-height: 1.2; cursor: pointer; transition: background-color 0.12s, border-color 0.12s, color 0.12s; }
      .zs-role-add-stack { display: inline-flex; flex-direction: column; align-items: stretch; gap: 3px; flex-shrink: 0; }
      .zs-role-add-stack .zs-small-btn { width: 100%; padding: 2px 7px; font-size: 10.5px; line-height: 1.15; min-height: 16px; border-radius: 5px; }
      .zs-small-btn:hover { background: var(--ais-hover, rgba(255,255,255,0.08)); }
      .zs-small-btn.active { background: var(--ais-accent-dim, rgba(138,180,248,0.16)); border-color: var(--ais-accent, #8ab4f8); color: var(--ais-accent, #8ab4f8); }
      .zs-small-btn.is-danger-active { background: rgba(242,139,130,0.16); border-color: rgba(242,139,130,0.52); color: #f28b82; }
      .zs-small-btn.danger:hover { color: #f28b82; border-color: rgba(242,139,130,0.4); }
      .zs-hdr-tok-pill { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-surface, #1f1f1f); color: var(--ais-muted, #8c8c8c); font: inherit; font-size: 11.5px; cursor: pointer; flex-shrink: 0; white-space: nowrap; transition: background-color 0.12s, border-color 0.12s; }
      .zs-hdr-tok-pill:hover { background: var(--ais-hover, rgba(255,255,255,0.08)); border-color: var(--ais-muted, #8c8c8c); }
      .zs-hdr-tok-cur { font-weight: 600; color: var(--ais-text, #d4d4d4); }
      .zs-hdr-tok-pill.is-warn .zs-hdr-tok-cur { color: #fdd663; }
      .zs-hdr-tok-pill.is-danger .zs-hdr-tok-cur { color: #f28b82; }
      .zs-hdr-tok-saved { font-size: 10.5px; font-weight: 600; padding: 0 5px; border-radius: 999px; background: rgba(129,201,149,0.15); color: #81c995; }
      .zs-turn-tok-badge { font-weight: 500; font-size: 11px; padding: 1px 6px; border-radius: 999px; background: var(--ais-hover, rgba(128,128,128,0.12)); color: var(--ais-muted, #8c8c8c); }
      .zs-turn-tok-badge.is-compressed { background: rgba(138,180,248,0.14); color: var(--ais-accent, #8ab4f8); border: 1px solid rgba(138,180,248,0.34); }
      .zs-turn-tok-badge.is-excluded { opacity: 0.68; }
      .zs-composer-circle-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border-radius: 999px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); background: var(--ais-surface, #1f1f1f); color: var(--ais-muted, #8c8c8c); cursor: pointer; flex-shrink: 0; font: inherit; transition: background-color 0.14s, border-color 0.14s, color 0.14s, box-shadow 0.14s; }
      .zs-composer-circle-btn:hover:not(:disabled) { background: var(--ais-hover, rgba(255,255,255,0.08)); color: var(--ais-text, #d4d4d4); border-color: var(--ais-muted, #8c8c8c); }
      .zs-composer-circle-btn.is-active { background: var(--ais-accent-dim, rgba(138,180,248,0.16)); color: var(--ais-accent, #8ab4f8); border-color: var(--ais-accent-border, rgba(138,180,248,0.45)); }
      .zs-composer-circle-btn.is-danger-active { background: rgba(242,139,130,0.16); color: #f28b82; border-color: rgba(242,139,130,0.52); }
      .zs-paste-mode-btn { font-size: 9px; font-weight: 700; letter-spacing: -0.04em; line-height: 1; }
      .zs-code-col-btn { width: 62px; flex-shrink: 0; }
      .zs-main { flex: 1 1 auto; min-width: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; position: relative; z-index: 1; background: var(--ais-bg, #191919); }
      .zs-chat-stage { flex: 1 1 auto; width: 100%; min-width: 0; min-height: 0; overflow: hidden; position: relative; display: flex; justify-content: center; }
      .zs-scroller {
        flex: 1 1 auto; width: 100%; max-width: 100%; min-width: 0; min-height: 0; position: relative; z-index: 1;
        overflow-y: auto; overflow-x: clip;
        padding: 20px 38px 0 20px;
        display: flex; flex-direction: column; align-items: center;
        scrollbar-width: none; -ms-overflow-style: none; overflow-anchor: none;
        --ais-scroll-mask: linear-gradient(to bottom, #000 0px, #000 calc(100% - var(--ais-composer-h, 112px) - 22px), transparent calc(100% - var(--ais-composer-h, 112px) + 4px));
        -webkit-mask-image: var(--ais-scroll-mask);
        mask-image: var(--ais-scroll-mask);
      }
      .zs-scroller::-webkit-scrollbar { display: none; }
      .zs-chat-column { flex: 0 0 auto; width: 100%; min-width: 0; max-width: min(var(--ais-chat-max-w, 1000px), 100%); display: flex; flex-direction: column; gap: var(--ais-turn-gap, 6px); padding-bottom: calc(var(--ais-composer-h, 112px) + 18px); }
      .zs-empty-state { margin: 60px auto; text-align: center; max-width: 620px; padding: 0 16px; color: var(--ais-muted, #8c8c8c); }
      .zs-empty-state h2 { margin: 0 0 10px; font-size: 22px; font-weight: 600; letter-spacing: -0.01em; color: var(--ais-text, #d4d4d4); }
      .zs-empty-links { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; margin: 0 0 12px; font-size: 13.5px; font-weight: 500; }
      .zs-empty-sep { color: var(--ais-muted, #8c8c8c); user-select: none; }
      .zs-empty-link { text-decoration: none; color: var(--ais-accent, #8ab4f8); transition: opacity 0.14s; }
      .zs-empty-link:hover { text-decoration: underline; text-underline-offset: 3px; opacity: 0.9; }
      .zs-empty-state p { margin: 0; font-size: 13.5px; color: var(--ais-muted, #8c8c8c); }
      .zs-turn { position: relative; width: 100%; min-width: 0; max-width: 100%; border-radius: 14px; border: 1px solid transparent; padding: 10px 14px 18px 14px; contain: style; transition: border-color 0.12s, background-color 0.12s, box-shadow 0.12s, opacity 0.15s; }
      .zs-turn.role-user { background: var(--ais-user-bubble, #252525); border-color: var(--ais-border-soft, rgba(255,255,255,0.06)); }
      .zs-turn.role-model:hover, .zs-turn.is-editing { border-color: var(--ais-border-soft, rgba(255,255,255,0.12)); }
      .zs-turn.is-shielded { border-color: rgba(129, 201, 149, 0.58) !important; box-shadow: inset 3px 0 0 #81c995, 0 0 0 1px rgba(129, 201, 149, 0.16); background: color-mix(in srgb, var(--ais-bg, #191919) 93%, #81c995 7%); }
      .zs-turn.role-user.is-shielded { background: color-mix(in srgb, var(--ais-user-bubble, #252525) 91%, #81c995 9%); }
      .zs-turn.is-editing { border-color: var(--ais-accent, #8ab4f8) !important; background: var(--ais-surface, #1f1f1f); box-shadow: none; }
      .zs-turn.is-hidden-ctx { opacity: 0.42; }
      .zs-turn.is-placeholder { opacity: 0.72; color: var(--ais-muted, #8c8c8c); font-size: 12px; }
      .zs-turn.is-nav-highlight { outline: 2px solid var(--ais-accent, #8ab4f8); outline-offset: -2px; box-shadow: 0 0 14px rgba(138,180,248,0.28); }
      .zs-turn-pair { position: relative; width: 100%; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; align-items: stretch; contain: style; }
      .zs-turn-pair.is-placeholder { min-height: 76px; }
      .zs-turn-pair.is-undecided { padding: 5px; border-radius: 16px; border: 1px dashed rgba(129, 201, 149, 0.55); background: rgba(129, 201, 149, 0.035); }
      .zs-turn-pair.is-nav-highlight { outline: 2px solid #81c995; outline-offset: 2px; box-shadow: 0 0 18px rgba(129, 201, 149, 0.34); border-radius: 16px; }
      .zs-turn-pair > .zs-turn { height: 100%; margin: 0; border-color: var(--ais-border-soft, rgba(255,255,255,0.1)); background: var(--ais-surface, #1f1f1f); }
      .zs-turn-pair > .zs-turn.is-ab-winner { border-color: rgba(129, 201, 149, 0.58) !important; box-shadow: inset 0 2px 0 rgba(129, 201, 149, 0.68); }
      .zs-turn-pair > .zs-turn > .zs-author-row { padding-right: 40px; }
      .zs-ab-pill { display: inline-flex; align-items: center; gap: 3px; font-size: 10.5px; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: rgba(138, 180, 248, 0.14); color: var(--ais-accent, #8ab4f8); border: 1px solid rgba(138, 180, 248, 0.32); }
      .zs-ab-pill.is-b { background: rgba(197, 138, 249, 0.14); color: #dfb3ff; border-color: rgba(197, 138, 249, 0.34); }
      .zs-ab-pick-btn { display: inline-flex; align-items: center; gap: 4px; font: inherit; font-size: 11px; font-weight: 600; padding: 1px 9px; border-radius: 999px; border: 1px solid rgba(129, 201, 149, 0.52); background: rgba(129, 201, 149, 0.14); color: #9de2b0; cursor: pointer; transition: background 0.13s, border-color 0.13s, color 0.13s; }
      .zs-ab-pick-btn:hover:not(:disabled) { background: rgba(129, 201, 149, 0.28); border-color: rgba(129, 201, 149, 0.85); color: #e6faec; }
      .zs-ab-pick-btn.is-chosen { background: rgba(129, 201, 149, 0.24); border-color: #81c995; color: #bdf4cb; }
      .zs-ab-pick-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .zs-dual-run-btn { border-color: rgba(129, 201, 149, 0.52) !important; background: rgba(129, 201, 149, 0.16) !important; color: #a8e6b8 !important; font-weight: 600; }
      .zs-dual-run-btn:hover:not(:disabled) { background: rgba(129, 201, 149, 0.28) !important; border-color: rgba(129, 201, 149, 0.78) !important; color: #d6f7df !important; }
      .zs-pill-btn.is-ab-locked, .zs-dual-run-btn.is-ab-locked { opacity: 0.52 !important; border-color: rgba(253, 214, 99, 0.58) !important; color: #fdd663 !important; cursor: not-allowed !important; }
      @media (max-width: 960px) { .zs-turn-pair { grid-template-columns: minmax(0, 1fr); } }
      .zs-author-row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-height: 22px; margin: 0 0 5px 0; padding-right: 215px; font-size: 12px; font-weight: 600; color: var(--ais-muted, #8c8c8c); user-select: none; }
      .zs-turn.role-model .zs-author-name { color: var(--ais-accent, #8ab4f8); }
      .zs-turn.role-user .zs-author-name { color: var(--ais-text, #d4d4d4); }
      .zs-author-name { cursor: pointer; border-radius: 5px; padding: 1px 4px; margin-left: -4px; }
      .zs-author-name:hover { background: var(--ais-hover, rgba(255,255,255,0.08)); }
      .zs-turn-model-tag { font-weight: 500; font-size: 11.5px; color: var(--ais-muted, #8c8c8c); opacity: 0.9; }
      .zs-turn-time { font-weight: 400; font-size: 11px; opacity: 0.78; }
      .zs-ctx-badge { font-size: 10.5px; padding: 1px 7px; border-radius: 999px; background: var(--ais-hover, rgba(128,128,128,0.12)); color: var(--ais-muted, #8c8c8c); display: inline-flex; align-items: center; gap: 4px; }
      .zs-ctx-badge.is-shield { background: rgba(129, 201, 149, 0.16); color: #81c995; border: 1px solid rgba(129, 201, 149, 0.35); }
      .zs-turn-actions-sticky { position: sticky; top: 6px; z-index: 20; height: 0; overflow: visible; display: flex; justify-content: flex-end; pointer-events: none; transition: top 0.12s ease; }
      .zs-turn.has-pinned-subhead > .zs-turn-actions-sticky { top: 15px; }
      .zs-turn-actions { position: relative; top: -4px; right: -4px; height: 33px; display: inline-flex; align-items: center; gap: 2px; padding: 2px 4px; border-radius: 14px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); box-shadow: 0 4px 14px rgba(0,0,0,0.38); opacity: 0; pointer-events: none; transition: opacity 0.1s; }
      .zs-turn:hover .zs-turn-actions, .zs-turn.is-editing .zs-turn-actions, .zs-turn:focus-within .zs-turn-actions { opacity: 1; pointer-events: auto; }
      .zs-act-btn { display: inline-flex; align-items: center; justify-content: center; width: 27px; height: 27px; padding: 0; border: none; border-radius: 999px; background: transparent; color: var(--ais-muted, #8c8c8c); cursor: pointer; }
      .zs-act-btn:hover:not(:disabled) { background: var(--ais-hover, rgba(255,255,255,0.1)); color: var(--ais-text, #d4d4d4); }
      .zs-act-btn.active { color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.16)); }
      .zs-act-btn.shield-active { color: #81c995; background: rgba(129, 201, 149, 0.18); }
      .zs-act-btn.danger:hover:not(:disabled) { color: #f28b82; background: rgba(242,139,130,0.14); }
      .zs-act-btn:disabled { opacity: 0.35; cursor: not-allowed; }
      .zs-turn-footer { position: absolute; left: 14px; bottom: -9px; height: 19px; padding: 0 8px; border-radius: 999px; display: inline-flex; align-items: center; gap: 6px; font-size: 11px; background: var(--ais-bg, #191919); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); color: var(--ais-muted, #8c8c8c); opacity: 0; pointer-events: none; z-index: 3; }
      .zs-turn:hover .zs-turn-footer, .zs-turn.is-editing .zs-turn-footer { opacity: 1; }
      .zs-turn.is-editing .zs-turn-footer { color: var(--ais-accent, #8ab4f8); border-color: var(--ais-accent, #8ab4f8); }
      #__zero_root .zs-md { --ais-md-fs: var(--ais-model-fs, 14px); width: 100%; min-width: 0; max-width: 100%; font-size: var(--ais-md-fs); line-height: calc(var(--ais-md-fs) * 1.52); color: var(--ais-text, #d4d4d4); word-break: break-word; overflow-wrap: anywhere; user-select: text; }
      #__zero_root .zs-md.is-user { --ais-md-fs: var(--ais-user-fs, 14px); }
      #__zero_root .zs-md > *:first-child { margin-top: 0 !important; }
      #__zero_root .zs-md > *:last-child { margin-bottom: 0 !important; }
      #__zero_root .zs-md p { margin: 0 0 calc(var(--ais-md-fs) * 0.72); font-size: inherit; line-height: inherit; }
      #__zero_root .zs-md h1 { font-size: calc(var(--ais-md-fs) * 1.45); line-height: 1.3; margin: 14px 0 8px; }
      #__zero_root .zs-md h2 { font-size: calc(var(--ais-md-fs) * 1.28); line-height: 1.35; margin: 12px 0 7px; }
      #__zero_root .zs-md h3 { font-size: calc(var(--ais-md-fs) * 1.14); line-height: 1.4; margin: 10px 0 6px; }
      #__zero_root .zs-md h4 { font-size: var(--ais-md-fs); font-weight: 700; line-height: 1.4; margin: 8px 0 5px; }
      #__zero_root .zs-md ul, #__zero_root .zs-md ol { margin: 6px 0 10px; padding-left: 24px; font-size: inherit; line-height: inherit; }
      #__zero_root .zs-md li { margin: 3px 0; font-size: inherit; line-height: inherit; }
      .zs-md blockquote { margin: 8px 0; padding: 8px 12px; border-left: 3px solid var(--ais-accent, #8ab4f8); background: var(--ais-surface, #1f1f1f); border-radius: 0 8px 8px 0; }
      .zs-turn.role-user .zs-md blockquote { background: var(--ais-bg, #191919); }
      .zs-turn.role-user .zs-code-card { background: var(--ais-bg, #191919); }
      .zs-turn.role-user .zs-code-head { background: var(--ais-bg, #191919); }
      .zs-md hr { border: none; border-top: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); margin: 14px 0; }
      .zs-md a { color: var(--ais-accent, #8ab4f8); text-decoration: none; }
      .zs-md a:hover { text-decoration: underline; }
      .zs-md .inline-code { font-family: "Google Sans Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; padding: 1px 5px; border-radius: 5px; background: var(--ais-hover, rgba(255,255,255,0.09)); }
      .zs-md math { font-family: "Cambria Math", "Latin Modern Math", "STIX Two Math", "Segoe UI Symbol", math, serif; font-size: 1.08em; line-height: 1.32; color: var(--ais-text, #d4d4d4); }
      .zs-math-inline { display: inline; max-width: 100%; }
      .zs-math-block { display: block; margin: 10px 0; padding: 10px 14px; border-radius: 10px; background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 58%, transparent); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); overflow-x: auto; overflow-y: hidden; text-align: center; scrollbar-width: thin; }
      .zs-math-block math { font-size: 1.18em; }
      .zs-math-boxed { border: 1px solid currentColor; padding: 2px 6px; border-radius: 4px; }
      .zs-math-overline { border-top: 1.2px solid currentColor; padding-top: 1px; }
      .zs-math-underline { border-bottom: 1.2px solid currentColor; padding-bottom: 1px; }
      .zs-math-bf, .zs-math-bf * { font-weight: 700 !important; font-style: normal !important; }
      .zs-math-bm, .zs-math-bm * { font-weight: 700 !important; }
      .zs-math-rm, .zs-math-rm * { font-style: normal !important; }
      .zs-math-sf, .zs-math-sf * { font-family: "Segoe UI", system-ui, sans-serif !important; font-style: normal !important; }
      .zs-math-tt, .zs-math-tt * { font-family: "Google Sans Mono", Consolas, monospace !important; font-style: normal !important; }
      .zs-turn.role-user .zs-math-block { background: color-mix(in srgb, var(--ais-bg, #191919) 55%, transparent); }
      .zs-md mark { background: rgba(250, 189, 47, 0.25); color: inherit; padding: 0 3px; border-radius: 3px; }
      .zs-md-table-wrap { overflow-x: auto; margin: 10px 0; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); border-radius: 8px; }
      .zs-md table { width: 100%; border-collapse: collapse; font-size: 0.94em; }
      .zs-md tr.is-head td { font-weight: 600; background: var(--ais-surface, #1f1f1f); }
      .zs-md td { padding: 6px 10px; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); border-right: 1px solid var(--ais-border-soft, rgba(255,255,255,0.06)); }
      .zs-md tr:last-child td { border-bottom: none; }
      .zs-md td:last-child { border-right: none; }
      .zs-alert { margin: 10px 0; padding: 10px 12px; border-radius: 10px; border-left: 3px solid var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.12)); }
      .zs-alert.tip { border-left-color: #81c995; background: rgba(129,201,149,0.11); }
      .zs-alert.warning { border-left-color: #fdd663; background: rgba(253,214,99,0.11); }
      .zs-alert.caution { border-left-color: #f28b82; background: rgba(242,139,130,0.11); }
      .zs-alert-title { font-weight: 700; font-size: 12px; text-transform: uppercase; margin-bottom: 4px; }
      .zs-code-card { margin: 8px 0; width: 100%; min-width: 0; max-width: 100%; border-radius: 12px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-surface, #1f1f1f); overflow: clip; }
      .zs-code-head { position: sticky; top: -20px; z-index: 15; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 4px 10px; min-height: 27px; cursor: pointer; user-select: none; background: var(--ais-surface, #1f1f1f); border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); border-radius: 12px 12px 0 0; line-height: 1.3; color: var(--ais-muted, #8c8c8c); }
      .zs-code-head:hover { background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 92%, var(--ais-text, #d4d4d4) 8%); }
      .zs-code-meta { display: flex; align-items: baseline; gap: 6px; flex: 1 1 auto; min-width: 0; overflow: hidden; font-size: calc(var(--ais-code-fs, 13px) * 0.88); line-height: 1.35; }
      .zs-code-lang { font-weight: 600; color: var(--ais-text, #d4d4d4); flex-shrink: 0; letter-spacing: 0.01em; }
      .zs-code-sep { color: var(--ais-muted, #8c8c8c); opacity: 0.6; flex-shrink: 0; }
      .zs-code-preview { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: "Google Sans Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--ais-muted, #8c8c8c); }
      .zs-code-actions { display: flex; align-items: center; gap: 5px; flex-shrink: 0; }
      .zs-cb-tok-badge { font-size: 10.5px; padding: 1px 6px; border-radius: 999px; background: var(--ais-hover, rgba(128,128,128,0.14)); color: var(--ais-muted, #8c8c8c); white-space: nowrap; }
      .zs-code-card.zs-cb-compressed .zs-cb-tok-badge { background: rgba(138,180,248,0.14); color: var(--ais-accent, #8ab4f8); border: 1px solid rgba(138,180,248,0.4); }
      .zs-cb-eye-btn { width: 22px; height: 20px; border-radius: 5px; border: 1px solid transparent; background: transparent; color: var(--ais-muted, #8c8c8c); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; transition: background-color 0.12s, color 0.12s; }
      .zs-cb-eye-btn:hover { background: var(--ais-hover, rgba(255,255,255,0.1)); color: var(--ais-text, #d4d4d4); }
      .zs-code-card.zs-cb-compressed .zs-cb-eye-btn { color: #f2b8b5; background: rgba(242,139,130,0.18); border-color: rgba(242,139,130,0.4); }
      .zs-code-card.zs-cb-compressed .zs-code-pre:not(.zs-cb-zoned) { opacity: 0.44; box-shadow: inset 3px 0 0 rgba(242,139,130,0.65); background: rgba(242,139,130,0.05); }
      .zs-cb-zone-keep, .zs-cb-zone-omit { display: block; }
      .zs-code-card.zs-cb-compressed .zs-cb-zone-keep,
      .zs-code-card.zs-cb-compressed .zs-code-slice.zs-cb-zone-keep { opacity: 1; box-shadow: inset 3px 0 0 rgba(129,201,149,0.85); background: rgba(129,201,149,0.05); padding-left: 14px; margin-left: -14px; padding-right: 14px; margin-right: -14px; }
      .zs-code-card.zs-cb-compressed .zs-cb-zone-omit,
      .zs-code-card.zs-cb-compressed .zs-code-slice.zs-cb-zone-omit { opacity: 0.4; box-shadow: inset 3px 0 0 rgba(242,139,130,0.68); background: rgba(242,139,130,0.055); padding-left: 14px; margin-left: -14px; padding-right: 14px; margin-right: -14px; }
      .zs-win-spacer { display: block; width: 100%; pointer-events: none; contain: strict; }
      .zs-md-slice { display: flow-root; width: 100%; min-width: 0; }
      .zs-md-slice > *:first-child { margin-top: 0 !important; }
      .zs-md-slice > *:last-child { margin-bottom: 0 !important; }
      .zs-code-slice { display: block; width: 100%; white-space: inherit; }
      .zs-code-head .zs-small-btn { height: 20px; padding: 0 8px; border-radius: 5px; font-size: 11px; }
      .zs-code-card.collapsed .zs-code-head { border-bottom: none; border-radius: 12px; }
      .zs-code-card.collapsed .zs-code-pre { display: none; }
      .zs-code-pre { margin: 0; padding: 10px 14px; width: 100%; max-width: 100%; overflow-x: auto; font-family: "Google Sans Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: var(--ais-code-fs, 13px); line-height: 1.5; color: var(--ais-text, #d4d4d4); tab-size: 2; white-space: pre; }
      #__zero_root.zs-code-wrap .zs-code-pre { white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; overflow-x: hidden; }
      .tok-kw { color: #c586c0; }
      .tok-str { color: #ce9178; }
      .tok-num { color: #b5cea8; }
      .tok-com { color: #6a9955; font-style: italic; }
      #__zero_root.is-light .tok-kw { color: #7c3aed; }
      #__zero_root.is-light .tok-str { color: #b45309; }
      #__zero_root.is-light .tok-num { color: #047857; }
      #__zero_root.is-light .tok-com { color: #64748b; }
      .zs-thought-card { margin: 4px 0 10px; width: 100%; min-width: 0; max-width: 100%; border-radius: 12px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.11)); background: var(--ais-surface, #1f1f1f); overflow: clip; transition: opacity 0.14s, border-color 0.14s; }
      .zs-thought-card.is-ctx-excluded { opacity: 0.45; border-color: rgba(242,139,130,0.38); }
      .zs-thought-head { position: sticky; top: -20px; z-index: 16; display: flex; align-items: center; gap: 8px; padding: 7px 14px; cursor: pointer; user-select: none; font-size: 12.5px; line-height: 1.3; font-weight: 500; color: var(--ais-text, #d4d4d4); background: var(--ais-surface, #1f1f1f); border-radius: 12px; }
      .zs-th-tok-badge { margin-left: auto; font-size: 10.5px; font-weight: 500; padding: 1px 7px; border-radius: 999px; background: var(--ais-hover, rgba(128,128,128,0.12)); color: var(--ais-muted, #8c8c8c); white-space: nowrap; }
      .zs-th-tok-badge.is-excluded { opacity: 0.68; }
      .zs-th-eye-btn { border: 1px solid transparent; background: transparent; color: var(--ais-muted, #8c8c8c); border-radius: 6px; padding: 2px 5px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; line-height: 1; }
      .zs-th-eye-btn:hover { background: var(--ais-hover, rgba(255,255,255,0.12)); color: var(--ais-text, #d4d4d4); }
      .zs-th-eye-btn.is-excluded { color: #f28b82; border-color: rgba(242,139,130,0.45); background: rgba(242,139,130,0.12); }
      .zs-thought-card.expanded .zs-thought-head { border-radius: 12px 12px 0 0; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); }
      .zs-thought-head:hover { background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 92%, var(--ais-text, #d4d4d4) 8%); }
      .zs-thought-spark { color: var(--ais-accent, #8ab4f8); display: inline-flex; flex-shrink: 0; }
      .zs-thought-spark.spinning { animation: zsSpin 2.6s linear infinite; }
      @keyframes zsSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      .zs-thought-body { display: none; --ais-md-fs: var(--ais-thought-fs, 12.5px); width: 100%; min-width: 0; max-width: 100%; padding: 8px 14px 12px 14px; font-size: var(--ais-md-fs); line-height: calc(var(--ais-md-fs) * 1.48); color: var(--ais-text, #d4d4d4); }
      .zs-thought-body p { margin: 0 0 calc(var(--ais-md-fs) * 0.65); }
      .zs-thought-card.expanded .zs-thought-body { display: block; }
      .zs-thinking-shimmer { display: inline-block; font-size: 13.5px; color: var(--ais-accent, #8ab4f8); animation: zsPulse 1.4s ease-in-out infinite; }
      @keyframes zsPulse { 0%,100% { opacity: 0.45; } 50% { opacity: 1; } }
      .zs-block-notice { display: flex; align-items: flex-start; gap: 10px; margin: 10px 0 2px; padding: 10px 12px; border-radius: 12px; background: rgba(242, 139, 130, 0.09); border: 1px solid rgba(242, 139, 130, 0.36); color: var(--ais-text, #d4d4d4); font-size: 12.5px; line-height: 1.45; user-select: text; }
      #__zero_root.is-light .zs-block-notice { background: rgba(179, 38, 30, 0.06); border-color: rgba(179, 38, 30, 0.32); }
      .zs-block-notice-icon { flex-shrink: 0; font-size: 15px; line-height: 1.3; }
      .zs-block-notice-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
      .zs-block-notice-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .zs-block-notice-title { font-weight: 600; color: #f2b8b5; word-break: break-word; }
      #__zero_root.is-light .zs-block-notice-title { color: #b3261e; }
      .zs-block-notice-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; padding: 1px 6px; border-radius: 999px; background: rgba(242, 139, 130, 0.16); color: #f2b8b5; border: 1px solid rgba(242, 139, 130, 0.32); }
      #__zero_root.is-light .zs-block-notice-code { background: rgba(179, 38, 30, 0.10); color: #b3261e; border-color: rgba(179, 38, 30, 0.25); }
      .zs-block-notice-ratings { display: flex; flex-wrap: wrap; gap: 4px; }
      .zs-safety-chip { font-size: 11px; padding: 1px 7px; border-radius: 999px; background: var(--ais-hover, rgba(255,255,255,0.07)); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); color: var(--ais-muted, #8c8c8c); white-space: nowrap; }
      .zs-safety-chip.is-med { color: #fdd663; border-color: rgba(253, 214, 99, 0.42); background: rgba(253, 214, 99, 0.10); }
      .zs-safety-chip.is-high { color: #f28b82; border-color: rgba(242, 139, 130, 0.45); background: rgba(242, 139, 130, 0.14); font-weight: 600; }
      .zs-block-notice-sub { font-size: 12px; color: var(--ais-text, #d4d4d4); opacity: 0.88; word-break: break-word; }
      .zs-block-notice-close { flex-shrink: 0; border: none; background: transparent; color: var(--ais-muted, #8c8c8c); font-size: 16px; line-height: 1; cursor: pointer; padding: 2px 5px; border-radius: 6px; }
      .zs-block-notice-close:hover { background: rgba(242, 139, 130, 0.16); color: var(--ais-text, #d4d4d4); }
      .zs-turn-editor { width: 100%; min-height: 52px; border: none; outline: none; resize: none; background: transparent; color: var(--ais-text, #d4d4d4); font: inherit; font-size: var(--ais-user-fs, 14px) !important; line-height: calc(var(--ais-user-fs, 14px) * 1.5) !important; padding: 4px 0; overflow-y: auto; }
      #__zero_root .zs-turn.role-model .zs-turn-editor { font-size: var(--ais-model-fs, 14px) !important; line-height: calc(var(--ais-model-fs, 14px) * 1.5) !important; }
      .zs-edit-hint-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px; flex-wrap: wrap; }
      .zs-edit-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
      .zs-turn-modal-ta-wrap { flex: 1 1 auto; min-height: 160px; display: flex; flex-direction: row; align-items: stretch; position: relative; min-width: 0; overflow: hidden; background: var(--ais-bg, #191919); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); border-radius: 12px; }
      .zs-turn-modal-ta-wrap:focus-within { border-color: var(--ais-accent, #8ab4f8); }
      .zs-ed-gutter { position: relative; width: 54px; min-width: 54px; flex-shrink: 0; overflow: hidden; background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 42%, var(--ais-bg, #191919)); border-right: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; line-height: 21px; font-variant-numeric: tabular-nums; color: var(--ais-muted, #8c8c8c); user-select: none; pointer-events: none; box-sizing: border-box; }
      .zs-ed-gutter-inner { position: absolute; top: 0; left: 0; right: 0; padding: 12px 0 28px 0; will-change: transform; }
      .zs-ed-gnum { padding: 0 8px 0 6px; text-align: right; line-height: 21px; font-variant-numeric: tabular-nums; box-sizing: border-box; opacity: 0.78; white-space: nowrap; }
      .zs-ed-gnum.active { color: var(--ais-accent, #8ab4f8); background: rgba(138,180,248,0.10); font-weight: 600; opacity: 1; }
      .zs-turn-modal-ed-pane { flex: 1 1 auto; min-width: 0; height: 100%; display: flex; flex-direction: column; position: relative; }
      #__zero_root .zs-turn-modal-ta-wrap .zs-prompt-modal-ta { flex: 1 1 auto; min-height: 100% !important; height: 100% !important; overflow-y: auto !important; border: none !important; border-radius: 0 !important; padding: 12px 14px !important; line-height: 21px !important; }
      #__zero_root .zs-turn-modal-ta-wrap .zs-vc-host { flex: 1 1 auto; min-height: 100% !important; height: 100% !important; background: transparent; border: none !important; border-radius: 0 !important; padding: 12px 14px !important; font-size: 13.5px !important; line-height: 21px !important; --ais-vc-lh: 21px; }
      .zs-edit-hint { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 11px; color: var(--ais-muted, #8c8c8c); }
      .zs-minimap { position: absolute; top: 6px; bottom: calc(var(--ais-composer-h, 112px) + 4px); right: 8px; width: 22px; z-index: 25; display: flex; justify-content: center; border-radius: 10px; user-select: none; touch-action: none; cursor: pointer; transition: background-color 0.14s; }
      .zs-minimap:hover, .zs-minimap.dragging { background: var(--ais-hover, rgba(255,255,255,0.08)); }
      .zs-minimap canvas { width: 14px; height: 100%; display: block; pointer-events: none; border-radius: 6px; }
      .zs-mm-visor { position: absolute; top: 0; left: 2px; right: 2px; height: 28px; border-radius: 6px; border: 1.5px solid var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.16)); pointer-events: none; will-change: transform, height; }
      .zs-mm-tip { position: fixed; z-index: 2147483647; pointer-events: none; max-width: 320px; padding: 7px 10px; border-radius: 10px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); box-shadow: 0 8px 24px rgba(0,0,0,0.45); color: var(--ais-text, #d4d4d4); font-size: var(--ais-preview-fs, 12px); line-height: 1.38; display: none; }
      .zs-mm-tip.visible { display: block; }
      .zs-mm-tip-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-weight: 600; font-size: calc(var(--ais-preview-fs, 12px) * 0.92); margin-bottom: 3px; color: var(--ais-accent, #8ab4f8); }
      .zs-mm-tip-body { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow-wrap: anywhere; word-break: break-word; }
      .zs-mm-tip-files { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 2px 0 4px; font-size: 11px; }
      .zs-mm-tip-fbadge { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 999px; background: rgba(251,188,4,0.14); border: 1px solid rgba(251,188,4,0.42); color: #fbbc04; font-weight: 600; flex-shrink: 0; }
      .zs-mm-tip-fnames { color: var(--ais-muted, #8c8c8c); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px; }
      .zs-mm-lens { display: flex; align-items: stretch; gap: 2px; height: 14px; margin: 4px 0 6px; padding: 2px 3px; border-radius: 6px; background: var(--ais-bg, #191919); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); }
      .zs-mm-lens-bar { flex: 1 1 0; min-width: 3px; border-radius: 2px; opacity: 0.48; align-self: center; height: 55%; }
      .zs-mm-lens-bar.is-model { background: var(--ais-accent, #8ab4f8); }
      .zs-mm-lens-bar.is-user { background: var(--ais-text, #d4d4d4); }
      .zs-mm-lens-bar.is-hidden { opacity: 0.16; }
      .zs-mm-lens-bar.is-shield { box-shadow: inset 0 -2px 0 #81c995; }
      .zs-mm-lens-bar.is-files { box-shadow: inset 0 2px 0 #fbbc04; }
      .zs-mm-lens-bar.is-shield.is-files { box-shadow: inset 0 -2px 0 #81c995, inset 0 2px 0 #fbbc04; }
      .zs-mm-lens-bar.is-cur { opacity: 1; height: 100%; box-shadow: 0 0 0 1px var(--ais-accent, #8ab4f8); }
      .zs-side-preview { position: fixed; z-index: 2147483500; pointer-events: none; width: min(380px, 42vw); max-width: calc(100vw - 24px); max-height: calc(100vh - 68px); overflow: hidden; padding: 10px 12px; border-radius: 12px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); box-shadow: 0 12px 32px rgba(0,0,0,0.52); color: var(--ais-text, #d4d4d4); font-size: var(--ais-preview-fs, 12px); line-height: 1.45; display: none; flex-direction: column; gap: 7px; }
      .zs-side-preview.is-chat-full { width: min(440px, 46vw); }
      .zs-side-preview.visible { display: flex; }
      .zs-side-preview-title { font-weight: 600; font-size: calc(var(--ais-preview-fs, 12px) * 1.08); color: var(--ais-text, #d4d4d4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex-shrink: 0; }
      .zs-side-preview-label { font-size: calc(var(--ais-preview-fs, 12px) * 0.92); font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; color: var(--ais-accent, #8ab4f8); flex-shrink: 0; }
      .zs-side-preview-list { display: flex; flex-direction: column; gap: 7px; overflow: hidden; flex: 1 1 auto; min-height: 0; }
      .zs-sp-msg { display: flex; flex-direction: column; gap: 2px; border-top: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); padding-top: 6px; }
      .zs-sp-msg:first-child { border-top: none; padding-top: 0; }
      .zs-sp-msg-role { font-size: calc(var(--ais-preview-fs, 12px) * 0.92); font-weight: 600; color: var(--ais-muted, #8c8c8c); }
      .zs-sp-msg-role.is-model { color: var(--ais-accent, #8ab4f8); }
      .zs-sp-msg-role.is-user { color: var(--ais-text, #d4d4d4); }
      .zs-sp-msg-body { font-size: var(--ais-preview-fs, 12px); line-height: calc(var(--ais-preview-fs, 12px) * 1.4); color: var(--ais-muted, #8c8c8c); white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
      .zs-sp-msg-body mark, .zs-side-preview-body mark { background: rgba(250, 189, 47, 0.34); color: var(--ais-text, #d4d4d4); border-radius: 3px; padding: 0 2px; }
      .zs-side-preview-body { font-size: var(--ais-preview-fs, 12px); line-height: calc(var(--ais-preview-fs, 12px) * 1.45); color: var(--ais-text, #d4d4d4); white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 18; -webkit-box-orient: vertical; }
      .zs-side-preview-match { border-top: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); padding-top: 6px; display: flex; flex-direction: column; gap: 3px; }
      .zs-composer-wrap { position: absolute; left: 0; right: 0; bottom: 0; z-index: 20; width: 100%; min-width: 0; padding: 6px 38px 14px 20px; display: flex; justify-content: center; background: transparent; pointer-events: none; }
      .zs-jump-bottom-btn { position: absolute; left: 50%; bottom: calc(var(--ais-composer-h, 112px) + 8px); z-index: 30; width: 34px; height: 34px; border-radius: 999px; border: 1px solid var(--ais-border, #333333); background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); box-shadow: 0 6px 18px rgba(0,0,0,0.42); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; opacity: 0; pointer-events: none; transform: translateX(-50%) translateY(8px); transition: opacity 0.16s, transform 0.16s, background-color 0.14s, border-color 0.14s; }
      .zs-jump-bottom-btn.visible { opacity: 0.94; pointer-events: auto; transform: translateX(-50%) translateY(0); }
      .zs-jump-bottom-btn:hover { opacity: 1; background: var(--ais-hover, rgba(255,255,255,0.12)); border-color: var(--ais-accent, #8ab4f8); color: var(--ais-accent, #8ab4f8); }
      .zs-composer-box { position: relative; width: 100%; min-width: 0; max-width: min(var(--ais-chat-max-w, 1000px), 100%); border-radius: 24px; background: var(--ais-composer-bg, #282828); pointer-events: auto; border: 1px solid var(--ais-border, #333333); padding: 10px 14px 8px; display: flex; flex-direction: column; gap: 6px; transition: border-color 0.14s; }
      .zs-composer-box:focus-within { border-color: var(--ais-muted, #8c8c8c); }
      #__zero_root .zs-composer-ta { width: 100%; min-height: calc(var(--ais-composer-fs, 14px) * 1.5 + 2px); height: calc(var(--ais-composer-fs, 14px) * 1.5 + 2px); max-height: 210px; padding: 0; resize: none; border: none; outline: none; overflow-y: hidden; background: transparent; color: var(--ais-text, #d4d4d4); font: inherit; font-size: var(--ais-composer-fs, 14px) !important; line-height: 1.5 !important; scrollbar-width: auto !important; scrollbar-color: auto !important; }
      #__zero_root .zs-turn-editor, #__zero_root .zs-vc-scroll, #__zero_root .zs-prompt-modal-ta { scrollbar-width: auto !important; scrollbar-color: auto !important; }
      #__zero_root .zs-composer-ta::-webkit-scrollbar, #__zero_root .zs-turn-editor::-webkit-scrollbar, #__zero_root .zs-vc-scroll::-webkit-scrollbar, #__zero_root .zs-prompt-modal-ta::-webkit-scrollbar { width: var(--ais-scroll-ed-w, 7px); }
      #__zero_root .zs-composer-ta::-webkit-scrollbar-track, #__zero_root .zs-turn-editor::-webkit-scrollbar-track, #__zero_root .zs-vc-scroll::-webkit-scrollbar-track, #__zero_root .zs-prompt-modal-ta::-webkit-scrollbar-track { background: rgba(128,128,128,0.10); border-radius: 999px; }
      #__zero_root .zs-composer-ta::-webkit-scrollbar-thumb, #__zero_root .zs-turn-editor::-webkit-scrollbar-thumb, #__zero_root .zs-vc-scroll::-webkit-scrollbar-thumb, #__zero_root .zs-prompt-modal-ta::-webkit-scrollbar-thumb { background: rgba(155,160,170,0.55); border-radius: 999px; }
      #__zero_root .zs-composer-ta::-webkit-scrollbar-thumb:hover, #__zero_root .zs-turn-editor::-webkit-scrollbar-thumb:hover, #__zero_root .zs-vc-scroll::-webkit-scrollbar-thumb:hover, #__zero_root .zs-prompt-modal-ta::-webkit-scrollbar-thumb:hover { background: rgba(155,160,170,0.78); }
      #__zero_root .zs-composer-ta::-webkit-scrollbar-button, #__zero_root .zs-turn-editor::-webkit-scrollbar-button, #__zero_root .zs-vc-scroll::-webkit-scrollbar-button, #__zero_root .zs-prompt-modal-ta::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
      .zs-composer-ta::placeholder { color: var(--ais-muted, #8c8c8c); }
      .zs-fast-huge-ta { font-kerning: none !important; font-variant-ligatures: none !important; text-rendering: optimizeSpeed !important; overflow-wrap: anywhere !important; word-break: normal !important; }
      .zs-vc-hidden-ta { position: absolute !important; width: 1px !important; height: 1px !important; min-height: 1px !important; max-height: 1px !important; opacity: 0 !important; pointer-events: none !important; overflow: hidden !important; }
      #__zero_root .zs-vc-host { display: none; position: relative; width: 100%; font: inherit; font-size: var(--ais-composer-fs, 14px) !important; line-height: 1.5 !important; color: var(--ais-text, #d4d4d4); cursor: text; }
      #__zero_root .zs-vc-host.is-turn-ed { font-size: var(--ais-user-fs, 14px) !important; }
      #__zero_root .zs-turn.role-model .zs-vc-host.is-turn-ed { font-size: var(--ais-model-fs, 14px) !important; }
      #__zero_root .zs-vc-host.active { display: block; }
      .zs-vc-scroll { width: 100%; height: 100%; overflow-y: auto; overflow-x: hidden; position: relative; outline: none; }
      .zs-vc-spacer { width: 1px; opacity: 0; pointer-events: none; }
      .zs-vc-layer { position: sticky; top: 0; left: 0; width: 100%; height: 0; overflow: visible; }
      .zs-vc-lines { will-change: transform; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-all; font: inherit; line-height: var(--ais-vc-lh, calc(var(--ais-composer-fs, 14px) * 1.5)); }
      .zs-vc-line { min-height: var(--ais-vc-lh, calc(var(--ais-composer-fs, 14px) * 1.5)); }
      .zs-vc-sel { background: var(--ais-accent-dim, rgba(138,180,248,0.28)); color: inherit; border-radius: 2px; }
      .zs-vc-caret { display: inline-block; width: 1.5px; height: 1.12em; vertical-align: text-bottom; background: var(--ais-accent, #8ab4f8); margin-right: -1.5px; animation: zsCaretBlink 1.05s steps(1) infinite; }
      @keyframes zsCaretBlink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
      .zs-vc-kbd { position: fixed; left: -9999px; top: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none; border: 0; padding: 0; }
      .zs-turn-editor-wrap { position: relative; width: 100%; min-width: 0; }
      .zs-composer-bar { display: flex; align-items: center; gap: 8px; }
      .zs-err-line { font-size: 12px; color: #f28b82; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-studio-pop { position: fixed; top: 52px; right: 14px; width: min(410px, calc(100vw - 24px)); max-height: calc(100vh - 58px); overflow: hidden; z-index: 2147483647; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 16px 40px rgba(0,0,0,0.52); padding: 12px; display: none; flex-direction: column; gap: 9px; transition: border-color 0.14s, box-shadow 0.14s; }
      .zs-studio-pop.open { display: flex; }
      .zs-studio-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; margin-right: -8px; padding-right: 10px; scrollbar-width: auto; }
      .zs-studio-body::-webkit-scrollbar, #__zero_root .zs-prompt-ta::-webkit-scrollbar, .zs-dbm-list::-webkit-scrollbar, .zs-ctx-list::-webkit-scrollbar, .zs-opdf-picker-list::-webkit-scrollbar, .zs-opdf-list::-webkit-scrollbar, .zs-opdf-canvas-wrap::-webkit-scrollbar { width: var(--ais-scroll-w, 6px); height: var(--ais-scroll-w, 6px); }
      .zs-studio-body::-webkit-scrollbar-track, #__zero_root .zs-prompt-ta::-webkit-scrollbar-track, .zs-dbm-list::-webkit-scrollbar-track, .zs-ctx-list::-webkit-scrollbar-track, .zs-opdf-picker-list::-webkit-scrollbar-track, .zs-opdf-list::-webkit-scrollbar-track, .zs-opdf-canvas-wrap::-webkit-scrollbar-track { background: rgba(128,128,128,0.08); border-radius: 999px; }
      .zs-studio-body::-webkit-scrollbar-thumb, #__zero_root .zs-prompt-ta::-webkit-scrollbar-thumb, .zs-dbm-list::-webkit-scrollbar-thumb, .zs-ctx-list::-webkit-scrollbar-thumb, .zs-opdf-picker-list::-webkit-scrollbar-thumb, .zs-opdf-list::-webkit-scrollbar-thumb, .zs-opdf-canvas-wrap::-webkit-scrollbar-thumb { background: rgba(155,160,170,0.40); border-radius: 999px; }
      .zs-studio-body::-webkit-scrollbar-thumb:hover, #__zero_root .zs-prompt-ta::-webkit-scrollbar-thumb:hover, .zs-dbm-list::-webkit-scrollbar-thumb:hover, .zs-ctx-list::-webkit-scrollbar-thumb:hover, .zs-opdf-picker-list::-webkit-scrollbar-thumb:hover, .zs-opdf-list::-webkit-scrollbar-thumb:hover, .zs-opdf-canvas-wrap::-webkit-scrollbar-thumb:hover { background: rgba(155,160,170,0.68); }
      .zs-studio-body::-webkit-scrollbar-button, #__zero_root .zs-prompt-ta::-webkit-scrollbar-button, .zs-dbm-list::-webkit-scrollbar-button, .zs-ctx-list::-webkit-scrollbar-button, .zs-opdf-picker-list::-webkit-scrollbar-button, .zs-opdf-list::-webkit-scrollbar-button, .zs-opdf-canvas-wrap::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
      .zs-studio-tabs { flex-shrink: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; border-radius: 10px; background: var(--ais-bg, #191919); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); }
      .zs-studio-tab { border: none; border-radius: 7px; padding: 5px 8px; background: transparent; color: var(--ais-muted, #8c8c8c); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; transition: background-color 0.12s, color 0.12s; }
      .zs-studio-tab:hover { color: var(--ais-text, #d4d4d4); background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-studio-tab.active { background: var(--ais-accent-dim, rgba(138,180,248,0.18)); color: var(--ais-accent, #8ab4f8); font-weight: 600; }
      .zs-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; font-weight: 600; color: var(--ais-muted, #8c8c8c); margin-bottom: 1px; }
      .zs-theme-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
      .zs-theme-card { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 7px 9px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); cursor: pointer; font: inherit; font-size: 12px; font-weight: 500; text-align: left; min-width: 0; }
      .zs-theme-card-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; min-width: 0; }
      .zs-theme-card.active { border-color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.15)); }
      .zs-swatch { width: 14px; height: 14px; border-radius: 50%; border: 1px solid rgba(128,128,128,0.45); flex-shrink: 0; }
      .zs-width-presets { display: flex; flex-wrap: wrap; justify-content: center; gap: 5px; }
      .zs-width-chip { border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); background: var(--ais-bg, #191919); color: var(--ais-muted, #8c8c8c); border-radius: 8px; padding: 3px 8px; font: inherit; font-size: 11px; cursor: pointer; }
      .zs-width-chip:hover { color: var(--ais-text, #d4d4d4); }
      .zs-width-chip.active { border-color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.16)); color: var(--ais-accent, #8ab4f8); font-weight: 600; }
      .zs-slider-row { display: grid; grid-template-columns: 104px 1fr 48px; align-items: center; gap: 8px; font-size: 12px; }
      .zs-slider-row input[type="range"] { width: 100%; accent-color: var(--ais-accent, #8ab4f8); }
      .zs-seg { display: inline-flex; border: 1px solid var(--ais-border, #333333); border-radius: 8px; overflow: hidden; }
      .zs-seg button { border: none; background: transparent; color: var(--ais-muted, #8c8c8c); padding: 4px 10px; font: inherit; font-size: 11.5px; cursor: pointer; }
      .zs-seg button.active { background: var(--ais-accent-dim, rgba(138,180,248,0.18)); color: var(--ais-accent, #8ab4f8); font-weight: 600; }
      .zs-confirm-backdrop { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,0.56); backdrop-filter: blur(2px); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .zs-confirm-box { width: min(390px, 100%); background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; padding: 16px 18px; box-shadow: 0 20px 48px rgba(0,0,0,0.58); display: flex; flex-direction: column; gap: 10px; }
      .zs-confirm-title { font-size: 15px; font-weight: 600; color: var(--ais-text, #d4d4d4); }
      .zs-confirm-msg { font-size: 13px; line-height: 1.45; color: var(--ais-muted, #8c8c8c); white-space: pre-wrap; }
      .zs-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
      .zs-settings-divider { height: 1px; background: var(--ais-border-soft, rgba(255,255,255,0.1)); margin: 2px 0; }
      .zs-tool-list { display: flex; flex-direction: column; gap: 6px; }
      .zs-tool-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: color-mix(in srgb, var(--ais-bg, #191919) 55%, transparent); cursor: pointer; user-select: none; transition: border-color 0.14s, background-color 0.14s, opacity 0.14s; }
      .zs-tool-row:not(.is-disabled):hover { border-color: var(--ais-border, rgba(255,255,255,0.22)); background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-tool-row.is-on:not(.is-disabled) { border-color: var(--ais-accent-border, rgba(138,180,248,0.4)); background: var(--ais-accent-dim, rgba(138,180,248,0.12)); }
      .zs-tool-row.is-disabled { opacity: 0.48; cursor: not-allowed; }
      .zs-tool-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; }
      .zs-tool-ic { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; color: var(--ais-muted, #8c8c8c); flex-shrink: 0; }
      .zs-tool-row.is-on:not(.is-disabled) .zs-tool-ic { color: var(--ais-accent, #8ab4f8); }
      .zs-tool-meta { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
      .zs-tool-name { font-size: 12.5px; font-weight: 500; color: var(--ais-text, #d4d4d4); line-height: 1.25; }
      .zs-tool-sub { font-size: 10.5px; color: var(--ais-muted, #8c8c8c); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-tool-gear { width: 24px; height: 24px; border-radius: 7px; border: 1px solid transparent; background: transparent; color: var(--ais-muted, #8c8c8c); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; padding: 0; transition: background-color 0.14s, color 0.14s, border-color 0.14s; }
      .zs-tool-gear:hover { background: var(--ais-hover, rgba(255,255,255,0.1)); color: var(--ais-text, #d4d4d4); border-color: var(--ais-border-soft, rgba(255,255,255,0.16)); }
      .zs-dsplit-list { display: flex; flex-direction: column; gap: 8px; margin: 2px 0; }
      .zs-dsplit-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-bg, #191919); }
      .zs-dsplit-chk { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; min-width: 0; flex: 1 1 auto; }
      .zs-dsplit-chk input { margin-top: 2px; width: 15px; height: 15px; accent-color: var(--ais-accent, #8ab4f8); flex-shrink: 0; cursor: pointer; }
      .zs-dsplit-inp { width: 96px; padding: 5px 8px; border-radius: 8px; border: 1px solid var(--ais-border, #333333); background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12.5px; text-align: right; outline: none; flex-shrink: 0; }
      .zs-dsplit-inp:focus { border-color: var(--ais-accent, #8ab4f8); }
      .zs-dsplit-inp:disabled { opacity: 0.42; }
      .zs-dsplit-eff { padding: 7px 10px; border-radius: 8px; background: var(--ais-accent-dim, rgba(138,180,248,0.12)); border: 1px solid var(--ais-accent-border, rgba(138,180,248,0.32)); color: var(--ais-text, #d4d4d4); font-size: 11.5px; }
      .zs-switch { position: relative; display: inline-flex; align-items: center; width: 34px; height: 19px; flex-shrink: 0; }
      .zs-switch input { position: absolute; opacity: 0; width: 0; height: 0; pointer-events: none; }
      .zs-switch-track { width: 100%; height: 100%; border-radius: 999px; background: var(--ais-border, rgba(255,255,255,0.22)); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); transition: background-color 0.16s, border-color 0.16s; position: relative; }
      .zs-switch-track::after { content: ''; position: absolute; top: 2px; left: 2px; width: 13px; height: 13px; border-radius: 50%; background: var(--ais-text, #d4d4d4); transition: transform 0.16s, background-color 0.16s; box-shadow: 0 1px 2px rgba(0,0,0,0.35); }
      .zs-switch input:checked + .zs-switch-track { background: var(--ais-accent, #8ab4f8); border-color: var(--ais-accent, #8ab4f8); }
      .zs-switch input:checked + .zs-switch-track::after { transform: translateX(15px); background: var(--ais-ink, #111318); }
      #__zero_root .zs-md a.zs-cite-badge { display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; margin: -1px 1px 0 3px; min-width: 17px; height: 17px; padding: 0 5px; border-radius: 999px; font-size: 10.5px; font-weight: 600; line-height: 1; text-decoration: none !important; color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.16)); border: 1px solid var(--ais-accent-border, rgba(138,180,248,0.34)); transition: background-color 0.12s, color 0.12s, border-color 0.12s; }
      #__zero_root .zs-md a.zs-cite-badge:hover { background: var(--ais-accent, #8ab4f8); color: var(--ais-ink, #111318); border-color: var(--ais-accent, #8ab4f8); }
      .zs-gnd-wrap { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); display: flex; flex-direction: column; gap: 6px; }
      .zs-gnd-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
      .zs-gnd-label { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; color: var(--ais-muted, #8c8c8c); white-space: nowrap; flex-shrink: 0; margin-right: 2px; }
      .zs-gnd-info { display: inline-flex; align-items: center; color: var(--ais-muted, #8c8c8c); opacity: 0.72; cursor: help; }
      .zs-gnd-info:hover { opacity: 1; color: var(--ais-text, #d4d4d4); }
      .zs-gnd-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 240px; padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 500; line-height: 1.35; text-decoration: none !important; color: var(--ais-text, #d4d4d4); background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 76%, transparent); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); backdrop-filter: blur(4px); transition: border-color 0.14s, background-color 0.14s, color 0.14s; }
      a.zs-gnd-chip:hover { border-color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.16)); color: var(--ais-text, #d4d4d4); }
      .zs-gnd-chip-idx { display: inline-flex; align-items: center; justify-content: center; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 999px; font-size: 10px; font-weight: 700; color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.18)); flex-shrink: 0; }
      .zs-gnd-chip-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-gnd-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; background: var(--ais-muted, #8c8c8c); }
      .zs-gnd-chip.is-url-ok { border-color: rgba(129,201,149,0.4); }
      .zs-gnd-chip.is-url-ok .zs-gnd-dot { background: #81c995; }
      .zs-gnd-chip.is-url-err { border-color: rgba(242,139,130,0.48); color: #f28b82; }
      .zs-gnd-chip.is-url-err .zs-gnd-dot { background: #f28b82; }
      .zs-gnd-chip.is-url-pending { border-color: rgba(253,214,99,0.42); }
      .zs-gnd-chip.is-url-pending .zs-gnd-dot { background: #fdd663; }
      .zs-gnd-chip.is-search-pill { border-color: var(--ais-border, rgba(255,255,255,0.18)); }

      .zs-brand-btn { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; margin-left: -4px; border-radius: 9px; border: 1px solid transparent; background: transparent; color: inherit; font: inherit; cursor: pointer; transition: background-color 0.14s, border-color 0.14s; }
      .zs-brand-btn:hover { background: var(--ais-hover, rgba(255,255,255,0.08)); border-color: var(--ais-border-soft, rgba(255,255,255,0.12)); }

      .zs-composer-box.is-file-drag-over { border-color: var(--ais-accent, #8ab4f8); box-shadow: 0 0 0 2px var(--ais-accent-dim, rgba(138,180,248,0.28)); }
      .zs-att-tray { display: flex; flex-direction: row; flex-wrap: nowrap; align-items: stretch; gap: 8px; overflow-x: auto; overflow-y: hidden; padding: 2px 2px 4px; scrollbar-width: auto; contain: layout style; }
      .zs-att-tray::-webkit-scrollbar, .zs-media-strip::-webkit-scrollbar, .zs-file-strip::-webkit-scrollbar { height: var(--ais-scroll-w, 6px); }
      .zs-att-tray::-webkit-scrollbar-thumb, .zs-media-strip::-webkit-scrollbar-thumb, .zs-file-strip::-webkit-scrollbar-thumb { background: rgba(155,160,170,0.40); border-radius: 999px; }
      .zs-att-clear-all { position: sticky; left: 0; z-index: 4; flex: 0 0 auto; width: 32px; height: 32px; align-self: center; border-radius: 9px; border: 1px solid rgba(242,139,130,0.34); background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 94%, transparent); color: #f28b82; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; box-shadow: 6px 0 12px rgba(0,0,0,0.30); transition: background-color 0.14s, border-color 0.14s; }
      .zs-att-clear-all:hover { background: rgba(242,139,130,0.20); border-color: #f28b82; }
      .zs-att-img-card { position: relative; flex: 0 0 auto; width: 176px; height: 102px; border-radius: 12px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.16)); background: var(--ais-bg, #191919); overflow: hidden; display: flex; align-items: center; justify-content: center; cursor: pointer; }
      .zs-att-img-card img, .zs-att-img-card video.zs-att-vid-preview { width: 100%; height: 100%; object-fit: cover; display: block; background: #0b0c0e; }
      .zs-att-img-overlay { position: absolute; inset: auto 0 0 0; display: flex; align-items: center; justify-content: space-between; gap: 5px; padding: 5px 6px; background: linear-gradient(transparent, rgba(0,0,0,0.45)); color: #fff; font-size: 10px; pointer-events: none; z-index: 2; }
      .zs-att-img-card.is-txt-card .zs-att-img-overlay { padding: 3px 5px; height: 24px; background: none; }
      .zs-att-img-card.is-txt-card .zs-pdf-cover-pill, .zs-att-img-card.is-txt-card .zs-src-pill-corner { top: 4px; }
      .zs-att-img-card.is-txt-card .zs-att-img-topbtns { top: 3px; right: 4px; }
      .zs-att-img-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; min-width: 0; padding: 1px 7px; border-radius: 999px; background: rgba(18,19,22,0.88); border: 1px solid rgba(255,255,255,0.24); color: #f1f3f4; font-weight: 500; }
      .zs-att-img-card .zs-att-tok-badge { white-space: nowrap; flex-shrink: 0; padding: 1px 6px; border-radius: 999px; background: rgba(18,19,22,0.88); border: 1px solid rgba(255,255,255,0.22); color: #e8eaed; font-weight: 600; }
      .zs-att-img-card.is-txt-trimmed .zs-att-tok-badge { color: var(--ais-accent, #8ab4f8); border-color: rgba(138,180,248,0.48); background: rgba(16,24,38,0.92); }
      .zs-media-card-bar .zs-att-tok-badge { white-space: nowrap; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
      .zs-att-img-topbtns { position: absolute; top: 4px; right: 4px; display: inline-flex; gap: 3px; opacity: 0; transition: opacity 0.14s; z-index: 3; }
      .zs-att-img-card:hover .zs-att-img-topbtns { opacity: 1; }
      .zs-att-img-card:hover .zs-src-pill-corner, .zs-att-img-card.is-ctx-excluded .zs-src-pill-corner { opacity: 0; }
      .zs-att-mini-btn { width: 22px; height: 22px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.18); background: rgba(14,15,18,0.78); color: #d4d4d4; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; font-size: 12px; padding: 0; }
      .zs-att-mini-btn:hover { background: var(--ais-accent, #8ab4f8); color: var(--ais-ink, #111318); border-color: transparent; }
      .zs-att-mini-btn.danger:hover { background: #f28b82; color: #111318; }
      .zs-att-mini-btn.is-excluded, .zs-att-mini-btn.is-trimmed { background: rgba(68,20,20,0.88); color: #f2b8b5; border-color: rgba(242,139,130,0.58); }
      .zs-att-img-card.is-ctx-excluded { border-color: rgba(242,139,130,0.62); }
      .zs-att-img-card.is-txt-trimmed { border-color: rgba(138,180,248,0.52); }
      .zs-att-img-card.is-ctx-excluded img, .zs-att-img-card.is-ctx-excluded .zs-att-pdf-fallback, .zs-att-img-card.is-ctx-excluded .zs-att-txt-preview { opacity: 0.36; filter: saturate(0.4); }
      .zs-att-txt-preview { width: 100%; height: 100%; background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); padding: 26px 6px 25px 0; box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; justify-content: center; position: relative; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 8.5px; line-height: 14px; }
      .zs-att-txt-preview::before { content: ''; position: absolute; left: 6px; right: 6px; top: 25px; height: 1px; background: var(--ais-border-soft, rgba(255,255,255,0.12)); pointer-events: none; z-index: 1; }
      .zs-att-txt-preview::after { content: ''; position: absolute; left: 6px; right: 6px; bottom: 24px; height: 1px; background: var(--ais-border-soft, rgba(255,255,255,0.12)); pointer-events: none; z-index: 1; }
      .zs-att-txt-pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 8.5px; line-height: 14px; color: var(--ais-text, #d4d4d4); white-space: pre; overflow: hidden; user-select: none; padding-left: 7px; }
      .zs-txt-lines { display: flex; flex-direction: column; width: 100%; min-width: 0; overflow: hidden; user-select: none; }
      .zs-txt-line { display: flex; align-items: baseline; min-width: 0; }
      .zs-att-txt-preview .zs-txt-line { height: 14px; line-height: 14px; align-items: center; overflow: hidden; }
      .zs-txt-lnum { width: 28px; min-width: 28px; padding: 0 6px 0 4px; text-align: right; font-variant-numeric: tabular-nums; color: var(--ais-muted, #8c8c8c); opacity: 0.56; background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 38%, var(--ais-bg, #191919)); border-right: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); flex-shrink: 0; box-sizing: border-box; }
      .zs-att-txt-preview .zs-txt-lnum { width: 20px; min-width: 20px; height: 14px; line-height: 14px; padding: 0 4px 0 2px; font-size: 7.5px; }
      .zs-txt-ltxt { padding: 0 6px; min-width: 0; flex: 1 1 auto; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
      .zs-att-txt-preview .zs-txt-ltxt { padding: 0 5px; font-size: 8.5px; line-height: 14px; white-space: pre; word-break: normal; overflow-wrap: normal; overflow: hidden; text-overflow: ellipsis; }
      .zs-txt-line.is-zone-keep { box-shadow: inset 3px 0 0 rgba(129,201,149,0.88); background: rgba(129,201,149,0.055); }
      .zs-txt-line.is-zone-omit { opacity: 0.44; box-shadow: inset 3px 0 0 rgba(242,139,130,0.68); background: rgba(242,139,130,0.055); }
      .zs-txt-empty { padding: 14px 10px; color: var(--ais-muted, #8c8c8c); font-style: italic; font-size: 11px; }
      .zs-att-img-card.is-ctx-excluded .zs-att-img-topbtns { opacity: 1; }
      .zs-att-file-chip { flex: 0 0 auto; display: flex; flex-direction: row; align-items: center; height: 52px; min-width: 175px; max-width: 265px; gap: 8px; padding: 6px 8px 6px 10px; border-radius: 12px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.15)); background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); cursor: pointer; transition: border-color 0.14s, background-color 0.14s; }
      .zs-att-file-chip:hover { border-color: var(--ais-accent, #8ab4f8); background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-att-file-chip.is-ctx-excluded { opacity: 0.56; border-color: rgba(242,139,130,0.52); }
      .zs-att-file-chip.is-uploading { border-color: rgba(253,214,99,0.55); }
      .zs-att-file-chip.is-err { border-color: rgba(242,139,130,0.6); }
      .zs-att-chip-ic { width: 34px; height: 34px; border-radius: 9px; background: var(--ais-accent-dim, rgba(138,180,248,0.15)); color: var(--ais-accent, #8ab4f8); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .zs-att-chip-ic.is-pdf { background: rgba(242,139,130,0.16); color: #f28b82; }
      .zs-att-chip-meta { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; gap: 1px; }
      .zs-att-chip-name { font-size: 12.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-att-chip-sub { font-size: 11px; color: var(--ais-muted, #8c8c8c); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-att-chip-rm { width: 24px; height: 24px; border: none; border-radius: 7px; background: transparent; color: var(--ais-muted, #8c8c8c); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .zs-att-chip-rm:hover { background: rgba(242,139,130,0.18); color: #f28b82; }
      .zs-att-chip-rm.is-excluded { color: #f28b82; background: rgba(242,139,130,0.16); }

      .zs-media-strip { display: flex; flex-direction: row; flex-wrap: nowrap; align-items: stretch; gap: 10px; width: 100%; overflow-x: auto; overscroll-behavior-x: contain; overflow-anchor: none; padding: 2px 0 4px; margin-bottom: 6px; scrollbar-width: auto; }
      .zs-media-card { position: relative; flex: 1 1 220px; min-width: 196px; max-width: 350px; border-radius: 12px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); background: color-mix(in srgb, var(--ais-bg, #191919) 72%, transparent); overflow: hidden; display: flex; flex-direction: column; contain: layout paint style; }
      .zs-media-card.is-aud-card { flex: 1 1 260px; min-width: 230px; max-width: 360px; }
      .zs-media-card.is-single-card.is-aud-card { flex: 0 1 360px; max-width: 380px; }
      .zs-media-card.is-aud-card .zs-media-card-body { min-height: 82px; padding: 14px 10px 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 55%, var(--ais-bg, #191919)); }
      .zs-att-aud-stage { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: #78d9ec; background: radial-gradient(circle at 50% 42%, rgba(120,217,236,0.16), transparent 70%); }
      .zs-att-vid-play { position: absolute; inset: 0; margin: auto; width: 36px; height: 26px; border-radius: 7px; background: rgba(18,19,22,0.82); border: 1px solid rgba(255,255,255,0.22); color: #ffffff; display: inline-flex; align-items: center; justify-content: center; pointer-events: none; z-index: 2; box-shadow: 0 2px 10px rgba(0,0,0,0.45); }
      .zs-media-audio { width: 100%; height: 36px; display: block; outline: none; }
      .zs-lightbox-audio { width: min(92vw, 520px); outline: none; }
      .zs-media-card.is-vid-card { flex: 1 1 285px; min-width: 240px; max-width: 410px; }
      .zs-media-card.is-single-card { flex: 0 1 380px; max-width: 380px; }
      .zs-media-card.is-single-card.is-vid-card { flex: 0 1 430px; min-width: 270px; max-width: 450px; }
      .zs-media-card.is-single-card.is-pdf-card, .zs-media-card.is-single-card.is-txt-card { flex: 0 1 258px; min-width: 230px; max-width: 268px; }
      .zs-media-card.is-ctx-excluded { border-color: rgba(242,139,130,0.58); }
      .zs-media-card.is-txt-trimmed { border-color: rgba(138,180,248,0.52); }
      .zs-media-card.is-txt-trimmed .zs-media-card-bar .zs-att-tok-badge { color: var(--ais-accent, #8ab4f8); font-weight: 600; }
      .zs-media-card.is-ctx-excluded img, .zs-media-card.is-ctx-excluded video, .zs-media-card.is-ctx-excluded iframe, .zs-media-card.is-ctx-excluded .zs-txt-page-sheet { opacity: 0.35; filter: saturate(0.4); transition: opacity 0.15s, filter 0.15s; }
      .zs-txt-page-sheet { position: relative; width: 100%; height: 225px; background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); padding: 34px 6px 8px 0; box-sizing: border-box; overflow: hidden; cursor: pointer; display: flex; flex-direction: column; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 9.5px; line-height: 1.44; }
      .zs-txt-page-sheet::before { content: ''; position: absolute; left: 8px; right: 8px; top: 29px; height: 1px; background: var(--ais-border-soft, rgba(255,255,255,0.1)); pointer-events: none; z-index: 1; }
      .zs-media-card.is-txt-card .zs-media-card-body > .zs-pdf-cover-pill,
      .zs-media-card.is-txt-card .zs-media-card-body > .zs-src-pill-corner { top: 5px; }
      .zs-media-card.is-single-card .zs-txt-page-sheet { height: 310px; }
      .zs-txt-page-pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 9.5px; line-height: 1.42; color: var(--ais-text, #d4d4d4); white-space: pre-wrap; word-break: break-word; overflow: hidden; flex: 1 1 auto; user-select: none; padding-left: 10px; }
      .zs-media-card-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: nowrap; white-space: nowrap; gap: 4px; padding: 4px 6px; font-size: 11px; font-weight: 500; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: rgba(128,128,128,0.12); color: var(--ais-text, #d4d4d4); }
      .zs-media-card-lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; min-width: 0; }
      .zs-media-card-tools { display: inline-flex; align-items: center; gap: 1px; flex-shrink: 0; }
      .zs-media-card-btn { border: 1px solid transparent; background: transparent; color: var(--ais-muted, #8c8c8c); border-radius: 6px; padding: 2px 3.5px; font-size: 11px; cursor: pointer; display: inline-flex; align-items: center; gap: 3px; line-height: 1.2; }
      .zs-media-card-btn:hover { background: var(--ais-hover, rgba(255,255,255,0.12)); color: var(--ais-text, #d4d4d4); }
      .zs-media-card-btn.is-excluded, .zs-media-card-btn.is-trimmed { color: #f2b8b5; border-color: rgba(242,139,130,0.45); background: rgba(242,139,130,0.14); }
      .zs-media-card-btn.is-warn { color: #fdd663; border-color: rgba(253,214,99,0.45); background: rgba(253,214,99,0.14); }
      .zs-media-card-btn.is-warn:hover { background: rgba(253,214,99,0.24); color: #ffe58f; }
      .zs-media-card-body { position: relative; flex: 1 1 auto; min-height: 170px; display: flex; align-items: stretch; justify-content: center; width: 100%; overflow: hidden; background: rgba(0,0,0,0.16); }
      .zs-media-card:not(.is-aud-card):not(.is-vid-card):not(.is-single-card) .zs-media-card-body { min-height: 225px; }
      .zs-media-card.is-vid-card .zs-media-card-body { min-height: 0; background: #000; }
      .zs-media-card img.zs-media-img { width: 100%; height: 225px; object-fit: cover; object-position: top center; display: block; cursor: zoom-in; background: transparent; }
      video.zs-media-video { width: 100%; aspect-ratio: 16 / 9; height: auto; max-height: 280px; border: 0; display: block; background: #000; }
      .zs-media-card.is-single-card .zs-media-card-body { min-height: 0; height: auto; }
      .zs-media-card.is-single-card img.zs-media-img { height: auto; max-height: 360px; object-fit: contain; }
      .zs-media-card.is-vid-card:hover .zs-src-pill-corner { opacity: 0; }
      .zs-media-card-foot { padding: 5px 8px; border-top: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: rgba(128,128,128,0.1); color: var(--ais-text, #d4d4d4); }
      .zs-media-foot-txt { display: block; font-size: 11px; font-weight: 500; line-height: 14px; max-height: 28px; overflow: hidden; word-break: break-word; overflow-wrap: anywhere; }
      .zs-media-cleared { min-height: 96px; padding: 12px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; text-align: center; color: var(--ais-muted, #8c8c8c); font-size: 11.5px; }

      .zs-file-strip { display: flex; flex-direction: row; flex-wrap: nowrap; align-items: stretch; gap: 8px; width: 100%; overflow-x: auto; padding: 2px 0 4px; margin-bottom: 6px; scrollbar-width: auto; }
      .zs-file-card { flex: 0 0 auto; min-width: 210px; max-width: 320px; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 11px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); background: color-mix(in srgb, var(--ais-bg, #191919) 70%, transparent); color: var(--ais-text, #d4d4d4); }
      .zs-file-card.is-ctx-excluded { opacity: 0.56; border-color: rgba(242,139,130,0.52); }
      .zs-file-card-main { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; cursor: pointer; }
      .zs-file-card-tools { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }

      .zs-lightbox-backdrop { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,0.82); backdrop-filter: blur(4px); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 20px; gap: 10px; }
      .zs-lightbox-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: min(92vw, 1100px); color: #e8eaed; font-size: 13px; }
      .zs-lightbox-img { max-width: 92vw; max-height: calc(100vh - 110px); border-radius: 10px; object-fit: contain; box-shadow: 0 18px 48px rgba(0,0,0,0.65); }

      .zs-dbm-modal { width: min(1040px, calc(100vw - 24px)); height: calc(100dvh - 24px); max-height: calc(100dvh - 24px); background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 22px 54px rgba(0,0,0,0.62); display: flex; flex-direction: column; overflow: hidden; color: var(--ais-text, #d4d4d4); }
      .zs-dbm-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 13px 16px; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); }
      .zs-dbm-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(125px, 1fr)); gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); background: color-mix(in srgb, var(--ais-bg, #191919) 52%, transparent); }
      .zs-dbm-stat { padding: 7px 10px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: var(--ais-surface, #1f1f1f); display: flex; flex-direction: column; gap: 2px; }
      .zs-dbm-stat-val { font-size: 15px; font-weight: 600; color: var(--ais-text, #d4d4d4); }
      .zs-dbm-stat-lbl { font-size: 11px; color: var(--ais-muted, #8c8c8c); }
      .zs-dbm-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 10px 16px; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); }
      .zs-dbm-list { flex: 1 1 auto; min-height: 160px; overflow-y: auto; padding: 10px 16px 14px; display: flex; flex-direction: column; gap: 7px; contain: strict; }
      .zs-dbm-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 11px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: var(--ais-bg, #191919); content-visibility: auto; contain-intrinsic-size: 0 64px; contain: layout style; }
      .zs-dbm-thumb { width: 46px; height: 46px; border-radius: 8px; object-fit: cover; flex-shrink: 0; background: var(--ais-surface, #1f1f1f); display: flex; align-items: center; justify-content: center; overflow: hidden; }
      .zs-dbm-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .zs-dbm-meta { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .zs-dbm-name { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-dbm-sub { font-size: 11.5px; color: var(--ais-muted, #8c8c8c); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-dbm-row-acts { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }
      .zs-zip-checks { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 6px; }
      .zs-zip-chk-row { display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-bg, #191919); cursor: pointer; font-size: 13px; }
      .zs-zip-chk-row input { width: 15px; height: 15px; accent-color: var(--ais-accent, #8ab4f8); cursor: pointer; }

      .zs-src-badge { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 600; letter-spacing: 0.02em; flex-shrink: 0; line-height: 1.45; border: 1px solid transparent; }
      .zs-src-badge.is-drive { color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.16)); border-color: color-mix(in srgb, var(--ais-accent, #8ab4f8) 38%, transparent); }
      .zs-src-badge.is-local { color: var(--ais-muted, #8c8c8c); background: rgba(128,128,128,0.16); border-color: var(--ais-border-soft, rgba(255,255,255,0.14)); }
      .zs-src-badge.is-cleared { color: #f28b82; background: rgba(242,139,130,0.12); border-color: rgba(242,139,130,0.34); }
      .zs-att-img-card .zs-src-badge { font-size: 9.5px; padding: 0 5px; }
      .zs-pdf-cover-pill { position: absolute; top: 5px; left: 5px; padding: 1px 6px; border-radius: 6px; font-size: 10px; font-weight: 700; line-height: 1.45; background: rgba(18,19,22,0.88); color: #f28b82; border: 1px solid rgba(242,139,130,0.48); pointer-events: none; z-index: 2; }
      .zs-pdf-cover-pill.is-txt-pill { color: #81c995; border-color: rgba(129,201,149,0.52); }
      .zs-pdf-cover-pill.is-vid-pill { color: #a8c7fa; border-color: rgba(138,180,248,0.56); }
      .zs-pdf-cover-pill.is-aud-pill { color: #78d9ec; border-color: rgba(120,217,236,0.56); }
      .zs-src-pill-corner { position: absolute; top: 5px; right: 5px; padding: 1px 6px; border-radius: 6px; font-size: 10px; font-weight: 700; line-height: 1.45; background: rgba(18,19,22,0.88); pointer-events: none; z-index: 2; letter-spacing: 0.02em; transition: opacity 0.14s; }
      .zs-src-pill-corner.is-local { color: #e2e5e9; background: rgba(18,19,22,0.88); border: 1px solid rgba(196,199,197,0.52); }
      .zs-src-pill-corner.is-drive { color: #8ab4f8; background: rgba(14,22,36,0.9); border: 1px solid rgba(138,180,248,0.58); }
      .zs-src-pill-corner.is-yt { color: #ff8a80; background: rgba(36,12,14,0.9); border: 1px solid rgba(255,82,82,0.58); }
      .zs-src-pill-corner.is-cleared { color: #f28b82; background: rgba(28,16,16,0.9); border: 1px solid rgba(242,139,130,0.55); }
      .zs-src-pill-corner.is-uploading { color: #fdd663; background: rgba(28,24,14,0.9); border: 1px solid rgba(253,214,99,0.58); }
      .zs-src-pill-corner.is-warn { color: #fdd663; background: rgba(34,26,10,0.92); border: 1px solid rgba(253,214,99,0.68); }
      .zs-confirm-box.is-wide { width: min(560px, 100%); max-height: calc(100vh - 36px); overflow: hidden; }
      .zs-imp-drop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; padding: 14px 12px; border-radius: 12px; border: 1.5px dashed var(--ais-border, rgba(255,255,255,0.24)); background: var(--ais-bg, #191919); color: var(--ais-muted, #8c8c8c); cursor: pointer; text-align: center; font-size: 12.5px; transition: border-color 0.14s, background-color 0.14s, color 0.14s; }
      .zs-imp-drop:hover, .zs-imp-drop.is-drag-over { border-color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.12)); color: var(--ais-text, #d4d4d4); }
      .zs-imp-drop strong { color: var(--ais-text, #d4d4d4); font-size: 13px; }
      .zs-imp-sep { display: flex; align-items: center; gap: 8px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ais-muted, #8c8c8c); margin: 2px 0; }
      .zs-imp-sep::before, .zs-imp-sep::after { content: ''; flex: 1 1 auto; height: 1px; background: var(--ais-border-soft, rgba(255,255,255,0.12)); }
      .zs-imp-drv-panel { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: color-mix(in srgb, var(--ais-bg, #191919) 72%, transparent); }
      .zs-imp-drv-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
      .zs-imp-drv-list { max-height: 210px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; padding-right: 2px; }
      .zs-imp-drv-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; border: 1px solid transparent; background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 68%, transparent); cursor: pointer; font-size: 12.5px; }
      .zs-imp-drv-row:hover { border-color: var(--ais-border, rgba(255,255,255,0.2)); }
      .zs-imp-drv-row input { width: 15px; height: 15px; accent-color: var(--ais-accent, #8ab4f8); flex-shrink: 0; }
      .zs-imp-drv-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ais-text, #d4d4d4); }
      .zs-imp-drv-meta { flex-shrink: 0; font-size: 11px; color: var(--ais-muted, #8c8c8c); }
      .zs-imp-drv-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .zs-imp-status { font-size: 11.5px; color: var(--ais-accent, #8ab4f8); min-height: 16px; }
      .zs-dsplit-subhead { font-size: 11.5px; font-weight: 600; color: var(--ais-text, #d4d4d4); margin-top: 4px; }
      .zs-dsplit-types-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
      .zs-dsplit-type-chk { display: flex; align-items: center; gap: 7px; padding: 6px 9px; border-radius: 9px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-bg, #191919); font-size: 12px; color: var(--ais-text, #d4d4d4); cursor: pointer; }
      .zs-dsplit-type-chk input { width: 14px; height: 14px; accent-color: var(--ais-accent, #8ab4f8); cursor: pointer; flex-shrink: 0; }
      .zs-att-pdf-fallback { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 8px; color: var(--ais-muted, #8c8c8c); background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 80%, transparent); text-align: center; font-size: 11px; }

      .zs-dbm-tabs { display: flex; flex-wrap: wrap; gap: 4px; background: var(--ais-bg, #191919); padding: 3px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); }
      .zs-dbm-tabs .zs-studio-tab { padding: 5px 9px; font-size: 11.5px; white-space: nowrap; }
      .zs-dbm-quota-wrap { padding: 10px 16px 12px; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.08)); background: color-mix(in srgb, var(--ais-bg, #191919) 40%, transparent); display: flex; flex-direction: column; gap: 7px; }
      .zs-dbm-quota-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 12px; }
      .zs-dbm-bar { width: 100%; height: 10px; border-radius: 999px; background: rgba(128,128,128,0.18); overflow: hidden; display: flex; }
      .zs-dbm-seg { height: 100%; min-width: 2px; transition: width 0.2s ease; }
      .zs-dbm-legend { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 11px; color: var(--ais-muted, #8c8c8c); }
      .zs-dbm-leg-item { display: inline-flex; align-items: center; gap: 5px; }
      .zs-dbm-leg-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
      .zs-dbm-sort-grp { display: inline-flex; align-items: center; gap: 4px; }
      .zs-dbm-sort-btn { font-weight: 500; }
      @media (max-width: 640px) { .zs-dbm-modal { width: calc(100vw - 12px); height: calc(100dvh - 12px); max-height: calc(100dvh - 12px); border-radius: 12px; } }

      .zs-opdf-nav-btn { display: inline-flex; align-items: center; gap: 3px; height: 25px; padding: 0 6px; border-radius: 999px; border: 1px solid rgba(242,139,130,0.42); background: rgba(242,139,130,0.12); color: #f28b82; font: inherit; font-size: 10.5px; font-weight: 700; cursor: pointer; letter-spacing: 0.02em; flex-shrink: 0; transition: background-color 0.14s, border-color 0.14s, transform 0.1s; }
      .zs-opdf-nav-btn:hover { background: rgba(242,139,130,0.22); border-color: #f28b82; }
      #__zero_root.is-light .zs-opdf-nav-btn { color: #b3261e; border-color: rgba(179,38,30,0.38); background: rgba(179,38,30,0.08); }
      .zs-opdf-backdrop { position: fixed; inset: 0; z-index: 2147483647; background: rgba(7,9,14,0.78); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; padding: 12px; }
      .zs-opdf-modal { width: min(1180px, 97vw); height: min(93dvh, 900px); display: flex; flex-direction: column; gap: 9px; padding: 12px; border-radius: 16px; background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); border: 1px solid var(--ais-border, #333333); box-shadow: 0 24px 64px rgba(0,0,0,0.65); overflow: hidden; }
      .zs-opdf-topbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 8px 12px; border-radius: 12px; background: color-mix(in srgb, var(--ais-bg, #191919) 72%, var(--ais-surface, #1f1f1f)); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); flex-shrink: 0; }
      .zs-opdf-title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; }
      .zs-opdf-title { font-weight: 700; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-opdf-acts { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex-shrink: 0; }
      .zs-opdf-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(300px, 0.88fr); gap: 10px; }
      @media (max-width: 900px) { .zs-opdf-body { grid-template-columns: 1fr; } .zs-opdf-preview-pane { display: none; } }
      .zs-opdf-pane { min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 12px; background: color-mix(in srgb, var(--ais-bg, #191919) 68%, var(--ais-surface, #1f1f1f)); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); }
      .zs-opdf-picker-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 2px; }
      .zs-opdf-chat-card { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 10px 13px; border-radius: 11px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); text-align: left; cursor: pointer; font: inherit; transition: border-color 0.14s, background-color 0.14s; }
      .zs-opdf-chat-card:hover { border-color: var(--ais-accent, #8ab4f8); background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-opdf-chat-card.is-active { border-color: var(--ais-accent-border, rgba(138,180,248,0.48)); background: var(--ais-accent-dim, rgba(138,180,248,0.12)); }
      .zs-opdf-chat-meta { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; }
      .zs-opdf-chat-name { font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-opdf-chat-prev { font-size: 11.5px; color: var(--ais-muted, #8c8c8c); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-opdf-chat-stats { font-size: 11px; font-weight: 600; color: var(--ais-accent, #8ab4f8); white-space: nowrap; flex-shrink: 0; display: flex; align-items: center; gap: 6px; }
      .zs-opdf-toolbar { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
      .zs-opdf-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--ais-border, rgba(255,255,255,0.16)); background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: border-color 0.12s, background-color 0.12s; }
      .zs-opdf-btn:hover:not(:disabled) { border-color: var(--ais-accent, #8ab4f8); background: var(--ais-hover, rgba(255,255,255,0.08)); }
      .zs-opdf-btn:disabled { opacity: 0.44; cursor: not-allowed; }
      .zs-opdf-btn.is-sm { padding: 4px 9px; font-size: 11.5px; }
      .zs-opdf-btn.is-active { background: var(--ais-accent-dim, rgba(138,180,248,0.18)); border-color: var(--ais-accent, #8ab4f8); color: var(--ais-accent, #8ab4f8); }
      .zs-opdf-btn.is-primary { background: var(--ais-accent, #8ab4f8); border-color: var(--ais-accent, #8ab4f8); color: var(--ais-ink, #111318); font-weight: 700; }
      .zs-opdf-btn.is-primary:hover:not(:disabled) { filter: brightness(1.07); }
      .zs-opdf-btn.is-good { background: rgba(129,201,149,0.14); border-color: rgba(129,201,149,0.45); color: #81c995; }
      .zs-opdf-hk { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; font-size: 11.5px; color: var(--ais-muted, #8c8c8c); }
      .zs-opdf-hk label { display: inline-flex; align-items: center; gap: 4px; }
      .zs-opdf-hk input { width: 42px; padding: 3px 4px; border-radius: 6px; border: 1px solid var(--ais-border, #333333); background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 11.5px; text-align: center; outline: none; }
      .zs-opdf-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; padding-right: 2px; }
      .zs-opdf-row { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; align-items: center; padding: 6px 9px; border-radius: 9px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); }
      .zs-opdf-row.state-shield { border-color: rgba(129,201,149,0.45); background: rgba(129,201,149,0.08); }
      .zs-opdf-row.state-skip { opacity: 0.45; }
      .zs-opdf-role { font-size: 10.5px; font-weight: 700; padding: 2px 6px; border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: nowrap; }
      .zs-opdf-role.is-user { background: var(--ais-accent-dim, rgba(138,180,248,0.18)); color: var(--ais-accent, #8ab4f8); }
      .zs-opdf-role.is-model { background: rgba(148,163,184,0.16); color: var(--ais-text, #d4d4d4); }
      .zs-opdf-role.is-doc { background: rgba(251,188,4,0.16); color: #fbbc04; }
      .zs-opdf-snip { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12px; color: var(--ais-text, #d4d4d4); }
      .zs-opdf-snip small { margin-left: 5px; color: var(--ais-muted, #8c8c8c); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; }
      .zs-opdf-modes { display: inline-flex; gap: 3px; }
      .zs-opdf-mode-btn { border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-bg, #191919); color: var(--ais-muted, #8c8c8c); border-radius: 6px; padding: 3px 7px; font: inherit; font-size: 11px; font-weight: 600; cursor: pointer; }
      .zs-opdf-mode-btn.m-pdf.active { background: var(--ais-accent-dim, rgba(138,180,248,0.2)); border-color: var(--ais-accent, #8ab4f8); color: var(--ais-accent, #8ab4f8); }
      .zs-opdf-mode-btn.m-shield.active { background: rgba(129,201,149,0.2); border-color: #81c995; color: #81c995; }
      .zs-opdf-mode-btn.m-skip.active { background: rgba(242,139,130,0.18); border-color: #f28b82; color: #f28b82; }
      .zs-opdf-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--ais-muted, #8c8c8c); flex-shrink: 0; }
      .zs-opdf-canvas-wrap { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 8px; border-radius: 10px; background: var(--ais-bg, #191919); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); overflow: auto; }
      .zs-opdf-canvas-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); display: block; }
      .zs-opdf-footer { display: flex; flex-direction: column; gap: 8px; padding: 9px 12px; border-radius: 12px; background: color-mix(in srgb, var(--ais-bg, #191919) 72%, var(--ais-surface, #1f1f1f)); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); flex-shrink: 0; }
      .zs-opdf-stats { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--ais-muted, #8c8c8c); }
      .zs-opdf-stats b { color: var(--ais-text, #d4d4d4); }
      .zs-opdf-stats .hl-accent { color: var(--ais-accent, #8ab4f8); }
      .zs-opdf-stats .hl-good { color: #81c995; }
      .zs-opdf-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .zs-opdf-spacer { flex: 1 1 auto; min-width: 4px; }

      .zs-ctx-backdrop { position: fixed; inset: 0; z-index: 2147483645; background: rgba(0,0,0,0.68); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; padding: 14px; }
      .zs-ctx-dialog { width: min(960px, calc(100vw - 24px)); height: min(88dvh, 880px); display: flex; flex-direction: column; background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 22px 64px rgba(0,0,0,0.62); overflow: hidden; }
      .zs-ctx-hdr { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); flex-shrink: 0; }
      .zs-ctx-hdr-actions { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; flex-wrap: wrap; }
      .zs-ctx-pill-btn { height: 31px; padding: 0 11px; border-radius: 999px; border: 1px solid var(--ais-border, #444746); background: color-mix(in srgb, var(--ais-bg, #191919) 55%, var(--ais-surface, #1f1f1f)); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px; white-space: nowrap; transition: background-color 0.12s, border-color 0.12s, color 0.12s; }
      .zs-ctx-pill-btn:hover { border-color: var(--ais-accent, #8ab4f8); color: var(--ais-accent, #8ab4f8); }
      .zs-ctx-pill-btn.is-active { background: var(--ais-accent-dim, rgba(138,180,248,0.16)); border-color: var(--ais-accent, #8ab4f8); color: var(--ais-accent, #8ab4f8); }
      .zs-ctx-pill-btn.is-danger { color: #f28b82; border-color: rgba(242,139,130,0.35); }
      .zs-ctx-pill-btn.is-danger:hover { background: rgba(242,139,130,0.12); border-color: rgba(242,139,130,0.62); color: #f28b82; }
      .zs-ctx-pill-btn.is-danger.is-active { background: rgba(242,139,130,0.2); border-color: #f28b82; color: #fce8e6; }
      .zs-ctx-close { width: 34px; height: 34px; flex-shrink: 0; border-radius: 50%; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
      .zs-ctx-close:hover { background: var(--ais-hover, rgba(255,255,255,0.08)); }
      .zs-ctx-budget { padding: 10px 14px; background: color-mix(in srgb, var(--ais-bg, #191919) 78%, transparent); border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); flex-shrink: 0; }
      .zs-ctx-bar-track { height: 8px; border-radius: 999px; background: rgba(128,128,128,0.18); overflow: hidden; margin-bottom: 8px; }
      .zs-ctx-bar-fill { height: 100%; border-radius: 999px; background: var(--ais-accent, #8ab4f8); transition: width 0.2s ease, background-color 0.2s ease; }
      .zs-ctx-bar-fill.is-warn { background: #fdd663; }
      .zs-ctx-bar-fill.is-danger { background: #f28b82; }
      .zs-ctx-stats-row { display: flex; flex-direction: row; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 12px; font-size: 12px; color: var(--ais-muted, #8c8c8c); }
      .zs-ctx-stats-row strong { color: var(--ais-text, #d4d4d4); font-weight: 600; }
      .zs-ctx-stats-breakdown { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 12px; }
      .zs-ctx-stat-sep { opacity: 0.35; }
      .zs-ctx-search-bar { position: relative; display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; padding: 8px 14px; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); flex-shrink: 0; }
      .zs-ctx-search-box { flex: 1 1 0; min-width: 0; position: relative; display: flex; align-items: center; }
      .zs-ctx-search-ico { position: absolute; left: 10px; color: var(--ais-muted, #8c8c8c); pointer-events: none; display: inline-flex; align-items: center; }
      .zs-ctx-search-inp { width: 100%; height: 34px; padding: 0 28px 0 32px; border-radius: 10px; border: 1px solid var(--ais-border, #444746); background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 13px; outline: none; }
      .zs-ctx-search-inp:focus { border-color: var(--ais-accent, #8ab4f8); }
      .zs-ctx-search-clear { position: absolute; right: 6px; border: 0; background: transparent; color: var(--ais-muted, #8c8c8c); font-size: 16px; cursor: pointer; padding: 2px 5px; line-height: 1; }
      .zs-ctx-filter-wrap { position: relative; flex-shrink: 0; }
      .zs-ctx-filter-pop { position: absolute; top: calc(100% + 6px); right: 0; z-index: 20; width: min(320px, calc(100vw - 44px)); padding: 10px; border-radius: 12px; border: 1px solid var(--ais-border, #444746); background: var(--ais-surface, #28292a); box-shadow: 0 12px 32px rgba(0,0,0,0.55); display: flex; flex-direction: column; gap: 8px; }
      .zs-ctx-filter-pop[hidden] { display: none !important; }
      .zs-ctx-filter-tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .zs-ctx-filter-opt-row { display: flex; align-items: center; gap: 6px; padding-top: 6px; border-top: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); }
      .zs-ctx-del-bar { display: none; align-items: center; justify-content: space-between; gap: 8px 10px; flex-wrap: wrap; padding: 8px 14px; background: rgba(242,139,130,0.08); border-bottom: 1px solid rgba(242,139,130,0.28); flex-shrink: 0; }
      .zs-ctx-del-bar.is-open { display: flex; }
      .zs-ctx-del-info { font-size: 12px; font-weight: 500; color: var(--ais-text, #e8eaed); display: inline-flex; align-items: center; gap: 6px; }
      .zs-ctx-del-info .is-sub { font-size: 11px; font-weight: 400; color: var(--ais-muted, #8c8c8c); }
      .zs-ctx-del-confirm-msg { color: #f6aea9; font-weight: 600; }
      .zs-ctx-del-actions { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto; }
      .zs-ctx-del-btn { height: 28px; padding: 0 11px; border-radius: 999px; border: 1px solid var(--ais-border, #4a4d52); background: var(--ais-bg, #26272b); color: var(--ais-text, #e8eaed); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
      .zs-ctx-del-btn:hover:not(:disabled) { background: var(--ais-hover, rgba(255,255,255,0.08)); }
      .zs-ctx-del-btn:disabled { opacity: 0.42; cursor: not-allowed; }
      .zs-ctx-del-btn.is-exec { background: rgba(234,67,53,0.16); border-color: rgba(242,139,130,0.58); color: #f6aea9; font-weight: 600; }
      .zs-ctx-del-btn.is-confirm-yes { background: #d93025; border-color: #d93025; color: #ffffff; font-weight: 600; }
      .zs-ctx-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 14px 14px; display: flex; flex-direction: column; gap: 7px; }
      .zs-ctx-item { border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); border-radius: 12px; background: var(--ais-bg, #161718); padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; }
      .zs-ctx-item.is-excluded { opacity: 0.62; border-color: rgba(242,139,130,0.45); }
      .zs-ctx-item.is-protected { border-color: rgba(129,201,149,0.48); }
      .zs-ctx-item.is-del-selected { border-color: rgba(242,139,130,0.72) !important; background: rgba(242,139,130,0.11) !important; }
      .zs-ctx-item-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; width: 100%; cursor: pointer; }
      .zs-ctx-item-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; width: 100%; }
      .zs-ctx-item-meta { display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
      .zs-ctx-role { font-weight: 600; padding: 2px 7px; border-radius: 6px; font-size: 11.5px; line-height: 1.25; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; flex-shrink: 0; }
      .zs-ctx-role.user { background: rgba(138,180,248,0.16); color: var(--ais-accent, #8ab4f8); }
      .zs-ctx-role.model { background: rgba(129,201,149,0.15); color: #81c995; }
      .zs-ctx-role.thought { background: rgba(197,138,249,0.16); color: #c58af9; }
      .zs-ctx-role.file { background: rgba(253,214,99,0.18); color: #fdd663; border: 1px solid rgba(253,214,99,0.35); max-width: min(190px, 44vw); overflow: hidden; text-overflow: ellipsis; }
      .zs-ctx-tok-pill { font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 999px; background: var(--ais-hover, rgba(255,255,255,0.08)); color: var(--ais-muted, #8c8c8c); white-space: nowrap; flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; }
      .zs-ctx-tok-pill.is-filtered { color: #f28b82; background: rgba(242,139,130,0.14); }
      .zs-ctx-tok-pill.is-compressed { color: var(--ais-accent, #8ab4f8); background: rgba(138,180,248,0.14); }
      .zs-ctx-snippet { font-size: 12.5px; line-height: 1.45; color: var(--ais-text, #d8dbdf); word-break: break-word; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .zs-ctx-snippet mark { background: rgba(253,214,99,0.34); color: inherit; border-radius: 3px; padding: 0 2px; }
      .zs-ctx-item-ctrls { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .zs-ctx-icon-btn { width: 28px; height: 28px; padding: 0; border-radius: 8px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.12)); background: var(--ais-surface, #1f1f1f); color: var(--ais-muted, #8c8c8c); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
      .zs-ctx-icon-btn:hover { border-color: var(--ais-accent, #8ab4f8); color: var(--ais-text, #d4d4d4); }
      .zs-ctx-icon-btn.is-shield.is-active { border-color: rgba(129,201,149,0.65); background: rgba(129,201,149,0.16); color: #81c995; }
      .zs-ctx-icon-btn.is-eye.is-active, .zs-ctx-icon-btn.is-eyeup.is-active, .zs-ctx-icon-btn.is-trim.is-active { border-color: rgba(242,139,130,0.6); background: rgba(242,139,130,0.16); color: #f2b8b5; }
      .zs-ctx-del-chk { width: 26px; height: 26px; padding: 0; border-radius: 8px; border: 1.5px solid var(--ais-border, #5f6368); background: rgba(255,255,255,0.03); color: transparent; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
      .zs-ctx-del-chk.is-checked { background: #d93025; border-color: #d93025; color: #ffffff; }
      .zs-ctx-att-list, .zs-ctx-cb-list { display: flex; flex-direction: column; gap: 3px; margin-top: 1px; padding-left: 8px; border-left: 2px solid var(--ais-border-soft, rgba(255,255,255,0.12)); }
      .zs-ctx-att-row, .zs-ctx-cb-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 3px 6px; min-height: 26px; border-radius: 7px; background: rgba(255,255,255,0.03); font-size: 12px; }
      .zs-ctx-att-row.is-excluded { opacity: 0.62; border: 1px solid rgba(242,139,130,0.34); }
      .zs-ctx-att-row.is-compressed, .zs-ctx-cb-row.is-compressed { border: 1px solid rgba(138,180,248,0.35); background: rgba(138,180,248,0.07); }
      .zs-ctx-cb-row .zs-ctx-icon-btn, .zs-ctx-att-row .zs-ctx-icon-btn { width: 22px; height: 22px; min-width: 22px; border-radius: 6px; }
      .zs-ctx-cb-info { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
      .zs-ctx-cb-info > strong { flex-shrink: 0; white-space: nowrap; }
      .zs-ctx-cb-prev { flex: 1 1 auto; min-width: 0; color: var(--ais-muted, #8c8c8c); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      @media (max-width: 640px) { .zs-ctx-backdrop { padding: 8px; } .zs-ctx-dialog { width: calc(100vw - 12px); height: calc(100dvh - 12px); border-radius: 12px; } .zs-ctx-filter-wrap { position: static; } .zs-ctx-filter-pop { left: 10px; right: 10px; width: auto; } }
      /* Bookmarks & Enhanced Chat Search */
      .zs-search-input-wrap { position: relative; display: flex; align-items: center; }
      .zs-search-input-wrap .zs-input { padding-right: 26px; }
      .zs-search-clear { position: absolute; right: 6px; width: 18px; height: 18px; border-radius: 999px; border: none; background: transparent; color: var(--ais-muted, #8c8c8c); cursor: pointer; display: none; align-items: center; justify-content: center; padding: 0; font-size: 14px; line-height: 1; }
      .zs-search-clear.visible { display: inline-flex; }
      .zs-search-clear:hover { background: var(--ais-hover, rgba(255,255,255,0.1)); color: var(--ais-text, #d4d4d4); }
      .zs-search-opts { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 5px; padding: 0 2px; font-size: 11px; color: var(--ais-muted, #8c8c8c); user-select: none; }
      .zs-search-exact-lbl { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; min-width: 0; }
      .zs-search-exact-lbl input { margin: 0; accent-color: var(--ais-accent, #8ab4f8); cursor: pointer; }
      .zs-search-exact-lbl span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .zs-search-case-btn { border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); background: transparent; color: var(--ais-muted, #8c8c8c); border-radius: 6px; padding: 1px 6px; font: inherit; font-size: 10.5px; font-weight: 700; cursor: pointer; line-height: 1.35; flex-shrink: 0; }
      .zs-search-case-btn:hover { background: var(--ais-hover, rgba(255,255,255,0.08)); color: var(--ais-text, #d4d4d4); }
      .zs-search-case-btn.active { border-color: var(--ais-accent-border, rgba(138,180,248,0.5)); background: var(--ais-accent-dim, rgba(138,180,248,0.18)); color: var(--ais-accent, #8ab4f8); }
      .zs-search-min-hint { font-size: 10.5px; color: #fdd663; opacity: 0.9; white-space: nowrap; display: none; }
      .zs-search-min-hint.visible { display: inline; }
      .zs-chat-nav-item.has-search-sub { flex-direction: column; align-items: stretch; gap: 3px; }
      .zs-chat-nav-top { display: flex; align-items: center; gap: 6px; min-width: 0; width: 100%; }
      .zs-chat-nav-item.has-search-sub .zs-chat-nav-title-row { flex: 1 1 0; min-width: 0; }
      .zs-chat-nav-sub-row { display: flex; align-items: center; gap: 6px; min-width: 0; width: 100%; }
      .zs-chat-nav-sub-row .zs-chat-nav-sub { flex: 1 1 auto; min-width: 0; }
      .zs-chat-hits-btn { flex-shrink: 0; border: 1px solid var(--ais-accent-border, rgba(138,180,248,0.34)); background: var(--ais-accent-dim, rgba(138,180,248,0.14)); color: var(--ais-accent, #8ab4f8); border-radius: 999px; padding: 0 6px; font: inherit; font-size: 10px; font-weight: 600; line-height: 16px; cursor: pointer; white-space: nowrap; }
      .zs-chat-hits-btn:hover { filter: brightness(1.12); }
      .zs-chat-hits-list { flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; margin: 2px 2px 4px 10px; padding: 4px 5px; border-left: 2px solid var(--ais-accent-border, rgba(138,180,248,0.45)); background: color-mix(in srgb, var(--ais-bg, #191919) 55%, transparent); border-radius: 0 8px 8px 0; max-height: 210px; overflow-y: auto; scrollbar-width: thin; }
      .zs-chat-hit-item { flex-shrink: 0; display: flex; align-items: baseline; gap: 5px; width: 100%; text-align: left; border: none; background: transparent; color: var(--ais-text, #d4d4d4); border-radius: 6px; padding: 3px 5px; font: inherit; font-size: 11px; cursor: pointer; min-width: 0; }
      .zs-chat-hit-item:hover { background: var(--ais-hover, rgba(255,255,255,0.08)); }
      .zs-chat-hit-role { flex-shrink: 0; font-size: 10px; font-weight: 700; color: var(--ais-accent, #8ab4f8); }
      .zs-chat-hit-role.is-user { color: #81c995; }
      .zs-chat-hit-txt { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ais-muted, #8c8c8c); }
      .zs-chat-hit-txt mark, .zs-chat-nav-title mark, .zs-bm-quote mark { background: rgba(250, 189, 47, 0.34); color: inherit; border-radius: 3px; padding: 0 2px; }
      .zs-chat-hit-cnt { flex-shrink: 0; font-size: 9.5px; color: var(--ais-muted, #8c8c8c); opacity: 0.8; }
      .zs-chat-find-bar { position: absolute; top: 10px; right: 24px; z-index: 35; display: none; align-items: center; gap: 6px; padding: 5px 8px 5px 10px; border-radius: 999px; background: color-mix(in srgb, var(--ais-surface, #1f1f1f) 94%, transparent); border: 1px solid var(--ais-border, #333333); box-shadow: 0 8px 24px rgba(0,0,0,0.42); backdrop-filter: blur(8px); font-size: 12px; color: var(--ais-text, #d4d4d4); max-width: calc(100% - 48px); }
      .zs-chat-find-bar.visible { display: inline-flex; }
      .zs-chat-find-q { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--ais-accent, #8ab4f8); }
      .zs-chat-find-cnt { font-size: 11px; color: var(--ais-muted, #8c8c8c); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .zs-chat-find-btn { width: 22px; height: 22px; border-radius: 999px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); background: transparent; color: var(--ais-text, #d4d4d4); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; font-size: 11px; line-height: 1; }
      .zs-chat-find-btn:hover:not(:disabled) { background: var(--ais-hover, rgba(255,255,255,0.1)); border-color: var(--ais-accent, #8ab4f8); }
      .zs-chat-find-btn:disabled { opacity: 0.35; cursor: not-allowed; }
      mark.zs-find-mark { background: rgba(250, 189, 47, 0.36); color: inherit; border-radius: 3px; padding: 0 1px; box-shadow: 0 0 0 1px rgba(250, 189, 47, 0.32); }
      mark.zs-find-mark.is-current { background: rgba(255, 167, 38, 0.85); color: #111318; box-shadow: 0 0 0 2px rgba(255, 204, 102, 0.95); font-weight: 600; }
      mark.zs-bm-mark { background: rgba(129, 201, 149, 0.42); color: inherit; border-radius: 4px; padding: 0 2px; box-shadow: 0 0 0 2px rgba(129, 201, 149, 0.78); animation: zsBmFlash 1.4s ease-out; }
      @keyframes zsBmFlash { 0% { background: rgba(129, 201, 149, 0.88); color: #111318; } 100% { background: rgba(129, 201, 149, 0.42); color: inherit; } }
      .zs-bm-btn { position: relative; }
      .zs-bm-badge { position: absolute; top: 2px; right: 1px; min-width: 14px; height: 14px; padding: 0 3px; border-radius: 999px; background: var(--ais-accent, #8ab4f8); color: #111318; font-size: 9px; font-weight: 800; line-height: 14px; text-align: center; pointer-events: none; display: none; }
      .zs-bm-badge.visible { display: inline-block; }
      .zs-bm-pop { position: fixed; top: 52px; right: 54px; width: min(392px, calc(100vw - 24px)); max-height: calc(100vh - 68px); overflow: hidden; z-index: 2147483647; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 16px 40px rgba(0,0,0,0.52); padding: 12px; display: none; flex-direction: column; gap: 8px; }
      .zs-bm-pop.open { display: flex; }
      .zs-bm-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .zs-bm-head-title { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; color: var(--ais-text, #d4d4d4); }
      .zs-bm-scope-tabs { display: inline-flex; gap: 3px; padding: 2px; border-radius: 8px; background: var(--ais-bg, #191919); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); }
      .zs-bm-scope-btn { border: none; background: transparent; color: var(--ais-muted, #8c8c8c); border-radius: 6px; padding: 3px 8px; font: inherit; font-size: 11px; font-weight: 600; cursor: pointer; }
      .zs-bm-scope-btn.active { background: var(--ais-accent-dim, rgba(138,180,248,0.18)); color: var(--ais-accent, #8ab4f8); }
      .zs-bm-list { flex: 1 1 auto; min-height: 0; max-height: calc(100vh - 190px); overflow-y: auto; display: flex; flex-direction: column; gap: 6px; margin-right: -6px; padding-right: 6px; scrollbar-width: thin; }
      .zs-bm-empty { padding: 18px 10px; text-align: center; font-size: 12px; line-height: 1.45; color: var(--ais-muted, #8c8c8c); }
      .zs-bm-card { position: relative; display: flex; flex-direction: column; gap: 5px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: color-mix(in srgb, var(--ais-bg, #191919) 58%, transparent); cursor: pointer; transition: border-color 0.12s, background-color 0.12s; text-align: left; }
      .zs-bm-card:hover { border-color: var(--ais-accent-border, rgba(138,180,248,0.45)); background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-bm-card-top { display: flex; align-items: center; gap: 5px; min-width: 0; }
      .zs-bm-chat-tag { font-size: 10.5px; font-weight: 600; color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.14)); border: 1px solid var(--ais-accent-border, rgba(138,180,248,0.28)); border-radius: 999px; padding: 1px 7px; max-width: 175px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-bm-role { font-size: 10.5px; font-weight: 600; color: var(--ais-muted, #8c8c8c); flex-shrink: 0; }
      .zs-bm-time { font-size: 10px; color: var(--ais-muted, #8c8c8c); opacity: 0.75; margin-left: auto; flex-shrink: 0; }
      .zs-bm-del { width: 20px; height: 20px; border-radius: 999px; border: none; background: transparent; color: var(--ais-muted, #8c8c8c); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; font-size: 14px; line-height: 1; flex-shrink: 0; }
      .zs-bm-del:hover { background: rgba(242,139,130,0.18); color: #f28b82; }
      .zs-bm-quote { font-size: 12px; line-height: 1.4; color: var(--ais-text, #d4d4d4); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
      .zs-bm-sel-pop { position: fixed; z-index: 2147483647; display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 999px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); box-shadow: 0 10px 28px rgba(0,0,0,0.48); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
      .zs-bm-sel-pop:hover { border-color: var(--ais-accent, #8ab4f8); color: var(--ais-accent, #8ab4f8); }
      .zs-act-btn.bm-active { color: #fdd663; background: rgba(253,214,99,0.14); }
      /* Quick Snippets / Composer Inserts */
      .zs-snip-badge { position: absolute; top: -3px; right: -3px; min-width: 14px; height: 14px; padding: 0 3px; border-radius: 999px; background: var(--ais-accent, #8ab4f8); color: #111318; font-size: 9px; font-weight: 800; line-height: 14px; text-align: center; pointer-events: none; display: none; box-shadow: 0 1px 4px rgba(0,0,0,0.45); }
      .zs-snip-badge.visible { display: inline-block; }
      .zs-snip-pop { position: fixed; z-index: 2147483647; width: min(404px, calc(100vw - 24px)); max-height: min(470px, calc(100vh - 110px)); overflow: hidden; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 16px 40px rgba(0,0,0,0.56); padding: 12px; display: none; flex-direction: column; gap: 8px; }
      .zs-snip-pop.open { display: flex; }
      .zs-snip-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-shrink: 0; }
      .zs-snip-head-acts { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }
      .zs-snip-list { flex: 1 1 auto; min-height: 0; max-height: min(320px, calc(100vh - 230px)); overflow-y: auto; display: flex; flex-direction: column; gap: 5px; margin-right: -6px; padding-right: 6px; scrollbar-width: thin; }
      .zs-snip-card { flex-shrink: 0; position: relative; display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: color-mix(in srgb, var(--ais-bg, #191919) 58%, transparent); cursor: pointer; transition: border-color 0.12s, background-color 0.12s; text-align: left; }
      .zs-snip-card:hover { border-color: var(--ais-accent-border, rgba(138,180,248,0.45)); background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-snip-card-top { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 22px; }
      .zs-snip-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 600; color: var(--ais-text, #d4d4d4); }
      .zs-snip-title mark, .zs-snip-preview mark { background: rgba(250, 189, 47, 0.34); color: inherit; border-radius: 3px; padding: 0 2px; }
      .zs-snip-trail { flex-shrink: 0; display: inline-flex; align-items: center; gap: 4px; }
      .zs-snip-len { font-size: 10px; color: var(--ais-muted, #8c8c8c); opacity: 0.85; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .zs-snip-len.is-huge { color: #fdd663; font-weight: 600; }
      .zs-snip-card .zs-nav-actions { display: none; }
      .zs-snip-card:hover .zs-nav-actions, .zs-snip-card:focus-within .zs-nav-actions, .zs-snip-card.confirming-del .zs-nav-actions { display: flex; }
      .zs-snip-card:hover .zs-snip-len, .zs-snip-card:focus-within .zs-snip-len, .zs-snip-card.confirming-del .zs-snip-len { display: none; }
      .zs-snip-card .zs-nav-act { width: 24px; height: 24px; border-radius: 6px; }
      .zs-snip-preview { font-size: 11.5px; line-height: 1.38; color: var(--ais-muted, #8c8c8c); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
      .zs-snip-foot { font-size: 10.5px; color: var(--ais-muted, #8c8c8c); opacity: 0.78; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      /* Folders, Stars, Drag&Drop & Move Menu */
      .zs-side-left .zs-side-title { overflow: hidden; text-overflow: ellipsis; }
      .zs-side-left .zs-nav-actions { gap: 2px; }
      .zs-side-left .zs-nav-act { width: 24px; height: 24px; border-radius: 6px; }
      .zs-side-right .zs-nav-actions { gap: 3px; }
      .zs-side-right .zs-nav-act { width: 25px; height: 26px; border-radius: 6px; }
      .zs-folder-wrap { flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; border-radius: 10px; padding: 1px 0; transition: background-color 0.12s, box-shadow 0.12s; }
      .zs-folder-wrap.is-drop-target { background: var(--ais-accent-dim, rgba(138,180,248,0.16)); box-shadow: inset 0 0 0 1.5px var(--ais-accent, #8ab4f8); }
      .zs-folder-head { flex-shrink: 0; display: flex; align-items: center; gap: 5px; padding: 5px 6px 5px 7px; border-radius: 9px; cursor: pointer; border: 1px solid transparent; color: var(--ais-text, #d4d4d4); user-select: none; min-width: 0; transition: background-color 0.12s, border-color 0.12s; }
      .zs-folder-head:hover { background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-folder-head.is-starred { border-color: rgba(253,214,99,0.25); background: rgba(253,214,99,0.06); }
      .zs-folder-arrow { width: 11px; font-size: 10px; color: var(--ais-muted, #8c8c8c); flex-shrink: 0; text-align: center; }
      .zs-folder-ic { display: inline-flex; align-items: center; color: var(--ais-muted, #8c8c8c); flex-shrink: 0; }
      .zs-folder-head.is-starred .zs-folder-ic { color: #fdd663; }
      .zs-folder-name { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; color: var(--ais-text, #d4d4d4); }
      .zs-folder-name mark { background: rgba(250, 189, 47, 0.34); color: inherit; border-radius: 3px; padding: 0 2px; }
      .zs-folder-cnt { font-size: 10.5px; color: var(--ais-muted, #8c8c8c); padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--ais-bg, #191919) 55%, transparent); flex-shrink: 0; font-variant-numeric: tabular-nums; line-height: 18px; }
      .zs-folder-trail { flex-shrink: 0; display: inline-flex; align-items: center; gap: 3px; }
      .zs-folder-head .zs-nav-actions { display: none; }
      .zs-folder-head:hover .zs-nav-actions, .zs-folder-head:focus-within .zs-nav-actions, .zs-folder-head.confirming-del .zs-nav-actions { display: flex; }
      .zs-folder-head:hover .zs-folder-cnt, .zs-folder-head:focus-within .zs-folder-cnt, .zs-folder-head.editing .zs-folder-cnt, .zs-folder-head.confirming-del .zs-folder-cnt { display: none; }
      .zs-folder-body { flex-shrink: 0; display: flex; flex-direction: column; gap: 3px; margin-left: 9px; padding-left: 5px; border-left: 1.5px solid var(--ais-border-soft, rgba(255,255,255,0.12)); }
      .zs-folder-empty { font-size: 11px; color: var(--ais-muted, #8c8c8c); opacity: 0.72; padding: 5px 8px; font-style: italic; }
      .zs-item-star-mark { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px; padding: 0; border: none; background: transparent; color: #fdd663; cursor: pointer; opacity: 0.94; transition: transform 0.12s; }
      .zs-item-drive-mark { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; color: var(--ais-accent, #8ab4f8); opacity: 0.85; }
      .zs-item-star-mark:hover { transform: scale(1.16); }
      .zs-nav-act.is-starred { color: #fdd663 !important; border-color: rgba(253,214,99,0.45) !important; background: rgba(253,214,99,0.14) !important; }
      .zs-chat-nav-item.is-dragging, .zs-prompt-item.is-dragging { opacity: 0.44; }
      .zs-root-drop-zone { flex-shrink: 0; display: none; align-items: center; justify-content: center; gap: 5px; padding: 6px 8px; margin-bottom: 2px; border-radius: 9px; border: 1.5px dashed var(--ais-border-soft, rgba(255,255,255,0.22)); background: color-mix(in srgb, var(--ais-bg, #191919) 62%, transparent); color: var(--ais-muted, #8c8c8c); font-size: 11px; font-weight: 600; text-align: center; transition: border-color 0.12s, background-color 0.12s, color 0.12s; }
      .zs-side-scroll.is-dnd-active.has-source-folder .zs-root-drop-zone { display: flex; }
      .zs-root-drop-zone.is-drop-target { border-color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.16)); color: var(--ais-accent, #8ab4f8); }
      .zs-side-scroll.is-root-drop-target { box-shadow: inset 0 0 0 1.5px var(--ais-accent-border, rgba(138,180,248,0.5)); border-radius: 8px; }
      .zs-move-menu { position: fixed; z-index: 2147483647; min-width: 216px; max-width: 276px; max-height: min(360px, calc(100vh - 20px)); overflow-y: auto; display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 12px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); box-shadow: 0 14px 36px rgba(0,0,0,0.58); scrollbar-width: thin; }
      .zs-move-lbl { font-size: 10px; font-weight: 700; color: var(--ais-muted, #8c8c8c); padding: 3px 8px 2px; text-transform: uppercase; letter-spacing: 0.04em; }
      .zs-move-sep { height: 1px; background: var(--ais-border-soft, rgba(255,255,255,0.1)); margin: 3px 4px; flex-shrink: 0; }
      .zs-move-item { display: flex; align-items: center; gap: 7px; width: 100%; text-align: left; padding: 6px 8px; border: none; border-radius: 8px; background: transparent; color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12px; cursor: pointer; min-width: 0; }
      .zs-move-item:hover { background: var(--ais-hover, rgba(255,255,255,0.08)); }
      .zs-move-item.is-current { color: var(--ais-accent, #8ab4f8); background: var(--ais-accent-dim, rgba(138,180,248,0.13)); font-weight: 600; }
      .zs-move-item-txt { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-move-inline-new { display: flex; align-items: center; gap: 4px; padding: 4px 2px 2px; }
      .zs-move-inline-new .zs-chat-rename-in { font-size: 12px; padding: 4px 7px; }
      .zs-sys-bar { flex-shrink: 0; width: 100%; min-width: 0; padding: 7px 20px; border-bottom: 1px solid var(--ais-border-soft, rgba(255,255,255,0.09)); background: var(--ais-sidebar, #191919); display: flex; justify-content: center; }
      .zs-sys-bar-inner { width: 100%; max-width: min(var(--ais-chat-max-w, 1000px), 100%); min-width: 0; display: flex; flex-direction: column; gap: 7px; }
      .zs-sys-bar-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
      .zs-sys-bar-toggle { display: inline-flex; align-items: center; gap: 7px; min-width: 0; flex: 1 1 auto; border: none; background: transparent; color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; padding: 3px 4px; border-radius: 8px; text-align: left; }
      .zs-sys-bar-toggle:hover { background: var(--ais-hover, rgba(255,255,255,0.06)); }
      .zs-sys-bar-toggle > span:not(.zs-sys-bar-preview), .zs-sys-bar-head .zs-small-btn { white-space: nowrap; flex-shrink: 0; }
      .zs-sys-bar-preview { font-weight: 400; font-size: 12px; color: var(--ais-muted, #8c8c8c); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1 1 auto; }
      .zs-sys-bar.is-collapsed .zs-sys-bar-body { display: none; }
      .zs-sys-bar-body { display: flex; flex-direction: column; gap: 7px; padding-top: 2px; }
      .zs-sys-bar-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
      .zs-sys-bar-sel-wrap { flex: 1 1 220px; min-width: 0; }
      .zs-sys-bar-ta { width: 100%; min-height: 62px; max-height: 180px; resize: vertical; background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 12.5px; line-height: 1.45; outline: none; }
      .zs-sys-bar-ta:focus { border-color: var(--ais-accent, #8ab4f8); }
      .zs-sys-bar-ta:disabled { opacity: 0.65; cursor: not-allowed; }
      .zs-rs-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 0 8px 12px; display: flex; flex-direction: column; gap: 8px; scrollbar-width: auto; }
      .zs-rs-scroll .zs-settings-card { margin: 0; }
      .zs-rs-scroll::-webkit-scrollbar { width: var(--ais-scroll-w, 6px); }
      .zs-rs-scroll::-webkit-scrollbar-track { background: rgba(128,128,128,0.08); border-radius: 999px; }
      .zs-rs-scroll::-webkit-scrollbar-thumb { background: rgba(155,160,170,0.36); border-radius: 999px; }
      .zs-rs-param-row { display: flex; flex-direction: column; gap: 4px; }
      .zs-rs-param-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11.5px; font-weight: 500; color: var(--ais-muted, #8c8c8c); }
      .zs-rs-val-pill { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--ais-text, #d4d4d4); font-weight: 600; }
      .zs-rs-range-row { display: flex; align-items: center; gap: 8px; }
      .zs-rs-range-row input[type="range"] { flex: 1 1 auto; min-width: 0; accent-color: var(--ais-accent, #8ab4f8); cursor: pointer; }
      .zs-rs-num-in { width: 68px; flex-shrink: 0; padding: 4px 6px; border-radius: 7px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.14)); background: var(--ais-bg, #191919); color: var(--ais-text, #d4d4d4); font: inherit; font-size: 11.5px; text-align: right; font-variant-numeric: tabular-nums; outline: none; }
      .zs-rs-num-in:focus { border-color: var(--ais-accent, #8ab4f8); }
      .zs-rs-reset-btn { border: none; background: transparent; color: var(--ais-accent, #8ab4f8); font: inherit; font-size: 10.5px; font-weight: 600; cursor: pointer; padding: 0 3px; }
      .zs-rs-reset-btn:hover { text-decoration: underline; }
      .zs-rs-adv-card { border-radius: 12px; background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); display: flex; flex-direction: column; overflow: hidden; flex-shrink: 0; }
      .zs-rs-adv-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 9px 10px; border: none; background: transparent; color: var(--ais-text, #d4d4d4); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; text-align: left; width: 100%; }
      .zs-rs-adv-head:hover { background: var(--ais-hover, rgba(255,255,255,0.05)); }
      .zs-rs-adv-card.is-collapsed .zs-rs-adv-body { display: none; }
      .zs-rs-adv-body { padding: 0 10px 10px; display: flex; flex-direction: column; gap: 10px; }
      .zs-rs-safety-list { display: flex; flex-direction: column; gap: 6px; }
      .zs-rs-safety-row { display: grid; grid-template-columns: minmax(0, 1fr) 128px; align-items: center; gap: 6px; }
      .zs-rs-safety-lbl { font-size: 11.5px; color: var(--ais-text, #d4d4d4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .zs-rs-safety-sel { padding: 4px 22px 4px 7px; font-size: 11.5px; }
      .zs-prompt-lib-modal { width: min(760px, calc(100vw - 32px)); height: min(82vh, calc(100vh - 36px)); background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 24px 60px rgba(0,0,0,0.6); padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
      .zs-settings-modal { width: min(540px, calc(100vw - 24px)); max-height: min(86vh, calc(100vh - 32px)); background: var(--ais-surface, #1f1f1f); border: 1px solid var(--ais-border, #333333); border-radius: 16px; box-shadow: 0 24px 60px rgba(0,0,0,0.58); padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; overflow: hidden; }
      .zs-settings-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-shrink: 0; }
      .zs-studio-tabs.is-3col { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .zs-settings-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding-right: 4px; scrollbar-width: auto; }
      .zs-settings-body::-webkit-scrollbar { width: var(--ais-scroll-w, 6px); }
      .zs-settings-body::-webkit-scrollbar-track { background: rgba(128,128,128,0.08); border-radius: 999px; }
      .zs-settings-body::-webkit-scrollbar-thumb { background: rgba(155,160,170,0.36); border-radius: 999px; }
      .zs-feat-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 9px 10px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: var(--ais-bg, #191919); cursor: pointer; user-select: none; }
      .zs-feat-item.is-sub { margin-left: 18px; }
      .zs-feat-item.is-disabled { opacity: 0.5; cursor: not-allowed; }
      .zs-feat-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
      .zs-feat-name { font-size: 12.5px; font-weight: 600; color: var(--ais-text, #d4d4d4); }
      .zs-feat-desc { font-size: 11px; line-height: 1.35; color: var(--ais-muted, #8c8c8c); }
      .zs-shortcut-box { display: flex; flex-direction: column; gap: 5px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: var(--ais-bg, #191919); }
      .zs-shortcut-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; color: var(--ais-muted, #8c8c8c); }
      .zs-kbd { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; padding: 1px 6px; border-radius: 5px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.18)); background: var(--ais-surface, #1f1f1f); color: var(--ais-text, #d4d4d4); }
      .zs-data-card { display: flex; flex-direction: column; gap: 6px; padding: 10px; border-radius: 10px; border: 1px solid var(--ais-border-soft, rgba(255,255,255,0.1)); background: var(--ais-bg, #191919); }
      .zs-data-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
      /* Phase 4: Official AIS 1:1 Run settings & System instructions drawer */
      #__zero_right_host.zs-side-right {
        width: 300px;
        background: var(--ais-bg, #191919);
        color: var(--ais-text, #d4d4d4);
        border-left: 1px solid var(--ais-border-soft, #262626);
      }
      #__zero_right_host .zs-rs-scroll {
        padding: 4px 14px 20px;
        gap: 12px;
      }
      .ais-re-rs-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        height: 48px;
        padding: 0 10px 0 16px;
        flex-shrink: 0;
      }
      .ais-re-rs-title {
        font-size: 13.5px;
        font-weight: 500;
        color: var(--ais-text, #d4d4d4);
        white-space: nowrap;
      }
      .ais-re-rs-hdr-acts {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        flex-shrink: 0;
      }
      .ais-re-rs-text-btn {
        border: none;
        background: transparent;
        color: var(--ais-muted, #8c8c8c);
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        padding: 4px 8px;
        border-radius: 999px;
        cursor: pointer;
        transition: background-color 0.12s, color 0.12s;
      }
      .ais-re-rs-text-btn:hover {
        background: var(--ais-hover, rgba(212,212,212,0.08));
        color: var(--ais-text, #d4d4d4);
      }
      .ais-re-model-card, .ais-re-sys-card {
        width: 100%;
        padding: 12px;
        border-radius: 12px;
        border: 1px solid var(--ais-border-soft, #262626);
        background: var(--ais-surface, #1f1f1f);
        color: var(--ais-text, #d4d4d4);
        display: flex;
        flex-direction: column;
        gap: 6px;
        flex-shrink: 0;
        text-align: left;
        font: inherit;
      }
      .ais-re-model-title {
        font-size: 13.5px;
        font-weight: 500;
        color: var(--ais-text, #d4d4d4);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ais-re-model-sub {
        font-size: 11px;
        color: var(--ais-muted, #8c8c8c);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        margin-bottom: 2px;
      }
      .ais-re-sys-card {
        cursor: pointer;
        transition: border-color 0.14s, background-color 0.14s;
      }
      .ais-re-sys-card:hover {
        background: var(--ais-surface-high, #252525);
        border-color: var(--ais-border, #333333);
      }
      .ais-re-sys-card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        min-width: 0;
      }
      .ais-re-sys-card-lbl {
        font-size: 12.5px;
        font-weight: 500;
        color: var(--ais-text, #d4d4d4);
        white-space: nowrap;
      }
      .ais-re-sys-card-chip {
        font-size: 10.5px;
        color: var(--ais-muted, #8c8c8c);
        background: var(--ais-surface-highest, #2a2a2a);
        padding: 1px 7px;
        border-radius: 999px;
        max-width: 120px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ais-re-sys-card-preview {
        font-size: 11.5px;
        line-height: 1.4;
        color: var(--ais-muted, #8c8c8c);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        word-break: break-word;
      }
      .ais-re-rs-section {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding-top: 12px;
        border-top: 1px solid var(--ais-border-soft, #262626);
        flex-shrink: 0;
      }
      .ais-re-rs-sec-head {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 2px 0;
        border: none;
        background: transparent;
        color: var(--ais-text, #d4d4d4);
        font: inherit;
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
        text-align: left;
      }
      .ais-re-rs-sec-head:hover { opacity: 0.9; }
      .ais-re-rs-sec-head:focus-visible { outline: 1px solid var(--ais-muted, #8c8c8c); outline-offset: 2px; border-radius: 4px; }
      .ais-re-rs-sec-body {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .ais-re-rs-section.is-collapsed .ais-re-rs-sec-body { display: none; }
      .ais-re-safety-row-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ais-re-safety-edit-btn {
        border: none;
        background: transparent;
        color: var(--ais-text, #d4d4d4);
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        padding: 2px 6px;
        border-radius: 6px;
        cursor: pointer;
      }
      .ais-re-safety-edit-btn:hover { background: var(--ais-hover, rgba(212,212,212,0.08)); }
      .ais-re-safety-panel.is-collapsed { display: none; }
      .ais-re-cap-note {
        font-size: 11px;
        line-height: 1.35;
        color: var(--ais-muted, #8c8c8c);
      }
      .ais-re-opts-subhead {
        font-size: 10.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--ais-muted, #8c8c8c);
        margin-top: 2px;
      }
      .ais-re-opt-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        color: var(--ais-text, #d4d4d4);
        cursor: pointer;
        user-select: none;
      }
      .ais-re-opt-row.is-sub { padding-left: 14px; }
      .ais-re-opt-row.is-disabled { opacity: 0.45; cursor: not-allowed; }
      .ais-re-opt-row-meta {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .ais-re-opt-row-desc {
        font-size: 10.5px;
        line-height: 1.3;
        color: var(--ais-muted, #8c8c8c);
      }
      .ais-re-opts-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
      }
      .ais-re-opts-grid .zs-pill-btn {
        justify-content: center;
        padding: 5px 7px;
        font-size: 11px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ais-re-fonts-group.is-collapsed .ais-re-fonts-body { display: none; }
      .ais-re-fonts-body { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
      .ais-re-sys-backdrop {
        position: fixed;
        inset: 0;
        z-index: 2147483645;
        background: rgba(0, 0, 0, 0.52);
        backdrop-filter: blur(6px);
        display: none;
        justify-content: flex-end;
      }
      .ais-re-sys-backdrop.open { display: flex; }
      .ais-re-sys-drawer {
        width: min(520px, calc(100vw - 24px));
        height: 100%;
        background: var(--ais-surface, #1f1f1f);
        color: var(--ais-text, #d4d4d4);
        border-left: 1px solid var(--ais-border, #333333);
        box-shadow: -12px 0 40px rgba(0, 0, 0, 0.42);
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        overflow: hidden;
      }
      .ais-re-sys-drawer-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-shrink: 0;
      }
      .ais-re-sys-drawer-title {
        font-size: 16px;
        font-weight: 500;
        color: var(--ais-text, #d4d4d4);
      }
      .ais-re-sys-preset-row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .ais-re-sys-preset-row .zs-select-wrap { flex: 1 1 auto; min-width: 0; }
      .ais-re-sys-preset-row .zs-small-btn { white-space: nowrap; flex-shrink: 0; }
      .ais-re-sys-editor {
        flex: 1 1 auto;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .ais-re-sys-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      .ais-re-sys-drawer-ta {
        flex: 1 1 auto;
        min-height: 160px;
        width: 100%;
        resize: none;
        background: var(--ais-bg, #191919);
        color: var(--ais-text, #d4d4d4);
        border: 1px solid var(--ais-border, #333333);
        border-radius: 10px;
        padding: 12px 14px;
        font: inherit;
        font-size: 13.5px;
        line-height: 1.55;
        outline: none;
      }
      .ais-re-sys-drawer-ta:focus { border-color: var(--ais-muted, #8c8c8c); }
      .ais-re-sys-drawer-ta:disabled { opacity: 0.55; cursor: not-allowed; }
      .ais-re-sys-lib {
        flex: 1 1 auto;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
        overflow: hidden;
      }
      .ais-re-sys-drawer-foot {
        font-size: 11px;
        color: var(--ais-muted, #8c8c8c);
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      @media (max-width: 1120px) {
        #__zero_left_rail, .ais-re-left-rail, .zs-side-left { width: 216px; }
        .zs-side-right { width: 268px; }
        #__zero_right_host.zs-side-right { width: 268px; }
        .ais-re-header .zs-title-wrap { flex: 0 1 160px; min-width: 80px; }
        .zs-acct-btn { max-width: 128px; }
      }
    `;
    root.appendChild(st);
    injectCliOverlayStyles(root);
    return true;
  }

  function injectCliOverlayStyles(parentRoot) {
    const root = parentRoot || document.head || document.documentElement;
    if (!root || document.getElementById('__zero_cli_css')) return;
    const cs = document.createElement('style');
    cs.id = '__zero_cli_css';
    cs.textContent = `
      /* === Option 4: Copilot CLI-Style 4-Tab TUI (Tokyo Night Storm + #1a1b26 Canvas) === */
      #__zero_root, #__zero_portal {
        --cli-bg: #1a1b26;
        --cli-bg-deep: #16161e;
        --cli-panel: #1f2335;
        --cli-band: #24283b;
        --cli-row-sel: #292e42;
        --cli-rule: #3b4261;
        --cli-border: #414868;
        --cli-border-strong: #565f89;
        --cli-tab-active: #2e6fe8;
        --cli-inline-bg: #292e42;
        --cli-fg-bright: #c0caf5;
        --cli-fg: #a9b1d6;
        --cli-muted: #828bb8;
        --cli-dim: #737aa2;
        --cli-blue: #7aa2f7;
        --cli-cyan: #7dcfff;
        --cli-cyan-soft: #7dcfff;
        --cli-cyan-vivid: #2ac3de;
        --cli-green: #9ece6a;
        --cli-magenta: #bb9af7;
        --cli-purple: #bb9af7;
        --cli-yellow: #e0af68;
        --cli-orange: #ff9e64;
        --cli-red: #f7768e;
        --cli-teal: #73daca;
        --cli-mono: "Cascadia Code", "JetBrains Mono", "Consolas", ui-monospace, SFMono-Regular, Menlo, monospace;
        --cli-sans: "Segoe UI", "Inter", system-ui, -apple-system, Roboto, sans-serif;
      }

      #__zero_portal > .zs-side-preview { pointer-events: none !important; }

      #__zero_root {
        display: grid;
        grid-template-rows: auto 1fr;
        grid-template-columns: minmax(0, 1fr);
        background: var(--cli-bg);
        color: var(--cli-fg);
        color-scheme: dark;
        font-family: var(--cli-mono);
        font-size: 13px;
        line-height: 1.5;
        -webkit-font-smoothing: antialiased;
      }
      #__zero_root.ais-re-hidden { display: none !important; }
      #__zero_portal {
        font-family: var(--cli-mono);
        font-size: 13px;
        color: var(--cli-fg);
        color-scheme: dark;
      }

      /* ── Top Tab Bar ── */
      .cli-tabs-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 22px 9px;
        border-bottom: 1px solid var(--cli-rule);
        background: var(--cli-bg);
        min-width: 0;
        flex-shrink: 0;
      }
      .cli-tabs-left {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .cli-tabs-left::-webkit-scrollbar { display: none; }
      .cli-tabs-right {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      .cli-tab {
        border: 1px solid transparent;
        background: transparent;
        color: var(--cli-muted);
        font-family: var(--cli-mono);
        font-size: 13px;
        font-weight: 500;
        padding: 3px 11px;
        border-radius: 2px;
        cursor: pointer;
        white-space: nowrap;
        transition: color 0.12s, background-color 0.12s, border-color 0.12s;
      }
      .cli-tab:hover {
        color: var(--cli-fg-bright);
        border-color: var(--cli-border);
      }
      .cli-tab.is-active {
        background: var(--cli-tab-active);
        border-color: var(--cli-tab-active);
        color: #ffffff;
        font-weight: 700;
      }
      .cli-tab:focus-visible { outline: 1px solid var(--cli-blue); outline-offset: 2px; }
      .cli-acct-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 26px;
        padding: 0 9px;
        border: 1px solid var(--cli-border);
        border-radius: 2px;
        background: var(--cli-panel);
        color: var(--cli-cyan-soft);
        font-family: var(--cli-mono);
        font-size: 11.5px;
        cursor: pointer;
        white-space: nowrap;
        max-width: 190px;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .cli-acct-pill:hover { border-color: var(--cli-border-strong); color: #fff; }
      #__zero_root .ais-re-exit-btn {
        height: 26px;
        padding: 0 10px;
        border-radius: 2px;
        border: 1px solid var(--cli-border);
        background: var(--cli-panel);
        color: var(--cli-muted);
        font-family: var(--cli-mono);
        font-size: 12px;
        font-weight: 500;
      }
      #__zero_root .ais-re-exit-btn:hover {
        color: var(--cli-fg-bright);
        border-color: var(--cli-border-strong);
        background: var(--cli-band);
      }

      /* ── Tab Panels ── */
      .cli-tab-panels {
        min-height: 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .cli-tab-panel {
        display: none;
        flex: 1 1 auto;
        min-height: 0;
        min-width: 0;
        overflow: hidden;
      }
      .cli-tab-panel.is-active { display: flex; }

      /* ── Tab 1: Current ── */
      .cli-view-current {
        flex-direction: column;
        position: relative;
      }

      .cli-current-main {
        flex: 1 1 auto;
        min-width: 0;
        min-height: 0;
        display: grid;
        grid-template-rows: auto 1fr auto;
        background: var(--cli-bg);
        position: relative;
      }
      /* Fixed Slim Session Sub-bar (outside scroller so it stays pinned) */
      .cli-session-subbar {
        height: 34px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 0 22px;
        background: var(--cli-panel);
        border-bottom: 1px solid var(--cli-border);
        font-size: 12px;
        min-width: 0;
        flex-shrink: 0;
        z-index: 8;
      }
      .cli-ssb-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .cli-ssb-right {
        display: flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
        flex-shrink: 0;
        font-size: 11.5px;
        color: var(--cli-dim);
      }
      .cli-session-subbar .zs-title-wrap {
        flex: 0 1 300px;
        width: auto;
        min-width: 110px;
        max-width: 380px;
        padding: 0 2px;
        border-radius: 2px;
      }
      .cli-session-subbar .zs-title-input {
        font-family: var(--cli-mono);
        font-size: 12.5px;
        font-weight: 600;
        color: var(--cli-fg-bright);
        padding: 2px 6px;
      }
      .cli-current-main .zs-chat-stage {
        position: relative;
        min-height: 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      #__zero_root .zs-scroller {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        overflow-x: hidden;
        padding: 16px 22px 24px;
        background: var(--cli-bg);
        align-items: stretch;
        -webkit-mask-image: none;
        mask-image: none;
      }
      #__zero_root.has-minimap .zs-scroller {
        padding-right: 26px;
      }
      .cli-sync-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--cli-muted);
        font-family: var(--cli-mono);
        font-size: 11.5px;
        padding: 1px 6px;
        border-radius: 2px;
        cursor: pointer;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .cli-sync-chip:hover { border-color: var(--cli-border); background: var(--cli-band); color: var(--cli-fg-bright); }
      .cli-sync-chip.is-linked { color: var(--cli-green); }
      .cli-dot-g { width: 7px; height: 7px; border-radius: 50%; background: var(--cli-green); display: inline-block; flex-shrink: 0; }
      .cli-dot-l { width: 7px; height: 7px; border-radius: 50%; border: 1.5px solid var(--cli-muted); display: inline-block; flex-shrink: 0; }
      .cli-cmd-link {
        border: none;
        background: transparent;
        color: var(--cli-cyan-soft);
        font-family: var(--cli-mono);
        font-size: 11.5px;
        font-weight: 600;
        padding: 1px 4px;
        border-radius: 2px;
        cursor: pointer;
      }
      .cli-cmd-link:hover { background: var(--cli-inline-bg); color: var(--cli-fg-bright); }

      /* Left-aligned full-width stream & turn cards */
      #__zero_root .zs-chat-column {
        width: 100%;
        max-width: min(var(--ais-chat-max-w, 100%), 100%);
        margin: 0;
        padding: 0 0 36px 0;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      #__zero_root .zs-empty-state {
        align-items: flex-start;
        text-align: left;
        margin: 22px 0;
        padding: 18px 20px;
        max-width: 720px;
        background: var(--cli-panel);
        border: 1px solid var(--cli-border);
        border-left: 3px solid var(--cli-blue);
        border-radius: 3px;
        gap: 8px;
      }
      #__zero_root .zs-empty-state.cli-neofetch {
        background: transparent;
        border: none;
        border-radius: 0;
        padding: 18px 8px;
        margin: 14px 0;
        max-width: 100%;
        display: flex;
        flex-direction: row;
        gap: 40px;
        align-items: flex-start;
        flex-wrap: wrap;
      }
      .cli-neo-art-wrap {
        display: flex;
        flex-direction: column;
        gap: 6px;
        flex-shrink: 0;
        padding-top: 2px;
        user-select: none;
      }
      .cli-neo-ascii {
        margin: 0;
        font-family: var(--cli-mono);
        font-size: 12px;
        line-height: 1.12;
        white-space: pre;
        letter-spacing: 0;
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
      }
      .cli-neo-ascii-top {
        background-image: linear-gradient(90deg, #7aa2f7 0%, #7dcfff 100%);
      }
      .cli-neo-ascii-bot {
        background-image: linear-gradient(90deg, #bb9af7 0%, #73daca 100%);
      }
      .cli-neo-info {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-family: var(--cli-mono);
        font-size: 12.5px;
        line-height: 1.48;
        min-width: 260px;
        max-width: 560px;
      }
      .cli-neo-host {
        font-weight: 700;
        font-size: 13px;
        color: var(--cli-blue);
      }
      .cli-neo-host .cli-neo-at { color: var(--cli-muted); font-weight: 400; }
      .cli-neo-host .cli-neo-dom { color: var(--cli-teal); }
      .cli-neo-rule {
        color: var(--cli-border-strong);
        font-size: 11px;
        line-height: 1.1;
        margin: 1px 0 4px;
        user-select: none;
        letter-spacing: 0;
      }
      .cli-neo-row {
        display: grid;
        grid-template-columns: 92px minmax(0, 1fr);
        gap: 8px;
        align-items: baseline;
      }
      .cli-neo-key {
        color: var(--cli-yellow);
        font-weight: 600;
        white-space: nowrap;
      }
      .cli-neo-val {
        color: var(--cli-fg-bright);
        word-break: break-word;
      }
      .cli-neo-val.is-muted { color: var(--cli-muted); }
      .cli-neo-val.is-ok { color: var(--cli-green); }
      .cli-neo-val.is-cyan { color: var(--cli-cyan); }
      .cli-neo-val[data-think-tier="high"] { color: var(--cli-orange); font-weight: 600; }
      .cli-neo-val[data-think-tier="med"] { color: var(--cli-purple); font-weight: 600; }
      .cli-neo-val[data-think-tier="low"] { color: var(--cli-cyan); font-weight: 600; }
      .cli-neo-val[data-think-tier="off"] { color: var(--cli-muted); }
      .cli-neo-cmds {
        display: flex;
        flex-direction: column;
        gap: 2px;
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px solid var(--cli-rule);
      }
      .cli-neo-cmds-lbl {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--cli-muted);
        margin-bottom: 2px;
      }
      .cli-neo-cmd-row {
        display: grid;
        grid-template-columns: 84px minmax(0, 1fr);
        gap: 10px;
        align-items: center;
        border: none;
        background: transparent;
        padding: 2px 6px 2px 4px;
        margin: 0 -6px 0 -4px;
        border-radius: 2px;
        text-align: left;
        font-family: var(--cli-mono);
        font-size: 12px;
        cursor: pointer;
      }
      .cli-neo-cmd-row:hover { background: var(--cli-band); }
      .cli-neo-cmd-name { color: var(--cli-cyan); font-weight: 600; }
      .cli-neo-cmd-desc { color: var(--cli-muted); }
      .cli-neo-cmd-row:hover .cli-neo-cmd-desc { color: var(--cli-fg-bright); }
      .cli-neo-swatches {
        display: grid;
        grid-template-columns: repeat(8, 20px);
        grid-template-rows: repeat(2, 12px);
        gap: 0;
        margin-top: 10px;
        width: fit-content;
        border: 1px solid rgba(0, 0, 0, 0.35);
      }
      .cli-neo-sw { width: 20px; height: 12px; display: block; }
      #__zero_root .zs-empty-state h2 {
        margin: 0;
        font-family: var(--cli-mono);
        font-size: 16px;
        color: var(--cli-fg-bright);
      }
      #__zero_root .zs-empty-state p {
        margin: 0;
        font-family: var(--cli-mono);
        font-size: 12.5px;
        color: var(--cli-muted);
      }

      #__zero_root .zs-turn {
        width: 100%;
        max-width: 100%;
        margin: 0;
        border-radius: 2px;
      }
      #__zero_root .zs-turn.role-user {
        background: var(--cli-band);
        border: 1px solid var(--cli-rule);
        border-left: 3px solid var(--cli-blue);
        padding: 11px 16px;
      }
      #__zero_root .zs-turn.role-model {
        background: transparent;
        border: none;
        border-bottom: 1px solid var(--cli-rule);
        border-radius: 0;
        padding: 6px 4px 16px;
      }
      #__zero_root .zs-author-row {
        font-family: var(--cli-mono);
        font-size: 11.5px;
        color: var(--cli-muted);
        margin-bottom: 5px;
        gap: 6px;
      }
      .cli-turn-glyph { font-weight: 700; line-height: 1; }
      .cli-turn-glyph.is-user { color: var(--cli-blue); font-size: 14px; }
      .cli-turn-glyph.is-model { color: var(--cli-magenta); font-size: 10px; }
      #__zero_root .zs-turn.role-user .zs-author-name { color: var(--cli-blue); }
      #__zero_root .zs-turn.role-model .zs-author-name { color: var(--cli-magenta); }
      #__zero_root .zs-turn-actions {
        border-radius: 3px;
        background: var(--cli-panel);
        border: 1px solid var(--cli-border);
      }
      #__zero_root .zs-turn-footer {
        border-radius: 2px;
        background: var(--cli-panel);
        border: 1px solid var(--cli-border);
        color: var(--cli-muted);
        font-family: var(--cli-mono);
      }
      #__zero_root .zs-md {
        font-family: var(--cli-sans);
        color: var(--cli-fg);
        max-width: 98ch;
      }
      #__zero_root .zs-md.is-user { color: var(--cli-fg-bright); }
      #__zero_root.cli-mono-prose .zs-md { font-family: var(--cli-mono); }
      #__zero_root .zs-md .inline-code {
        font-family: var(--cli-mono);
        font-size: 0.89em;
        color: var(--cli-cyan-soft);
        background: var(--cli-inline-bg);
        padding: 1px 5px;
        border-radius: 2px;
      }
      #__zero_root .zs-code-card {
        background: var(--cli-bg-deep);
        border: 1px solid var(--cli-border);
        border-radius: 3px;
        max-width: min(1040px, 100%);
      }
      #__zero_root .zs-code-head {
        background: var(--cli-panel);
        border-bottom: 1px solid var(--cli-rule);
        border-radius: 3px 3px 0 0;
        font-family: var(--cli-mono);
        top: -16px;
      }
      #__zero_root .zs-code-card.collapsed .zs-code-head { border-radius: 3px; }
      #__zero_root .zs-code-lang { color: var(--cli-blue); font-weight: 700; }
      #__zero_root .zs-code-pre {
        font-family: var(--cli-mono);
        color: var(--cli-fg-bright);
        background: var(--cli-bg-deep);
      }
      #__zero_root .tok-kw { color: var(--cli-magenta); }
      #__zero_root .tok-str { color: var(--cli-green); }
      #__zero_root .tok-num { color: var(--cli-orange); }
      #__zero_root .tok-com { color: var(--cli-muted); font-style: italic; }

      #__zero_root .zs-thought-card {
        background: transparent;
        border: 1px solid transparent;
        border-radius: 3px;
        margin: 2px 0 8px;
      }
      #__zero_root .zs-thought-card.expanded {
        background: var(--cli-panel);
        border-color: var(--cli-border);
      }
      #__zero_root .zs-thought-head {
        background: transparent;
        color: var(--cli-muted);
        padding: 3px 8px;
        font-family: var(--cli-mono);
        font-size: 12px;
        border-radius: 3px;
        top: -16px;
      }
      #__zero_root .zs-thought-card.expanded .zs-thought-head {
        background: var(--cli-panel);
        border-bottom: 1px solid var(--cli-rule);
        border-radius: 3px 3px 0 0;
      }
      .cli-th-chev { color: var(--cli-magenta); font-weight: 700; width: 10px; display: inline-block; }
      #__zero_root .zs-thought-spark { color: var(--cli-magenta); }
      #__zero_root .zs-thought-body {
        font-family: var(--cli-sans);
        color: var(--cli-fg);
      }
      #__zero_root.cli-mono-prose .zs-thought-body { font-family: var(--cli-mono); }

      /* Keep jump-to-bottom floating inside stage above dock */
      #__zero_root .zs-jump-bottom-btn {
        bottom: 12px;
        border-radius: 3px;
        background: var(--cli-panel);
        border: 1px solid var(--cli-border-strong);
        color: var(--cli-blue);
      }
      /* Slim GitHub/GitKraken-style overview ruler minimap */
      #__zero_root .zs-minimap {
        top: 8px;
        bottom: 8px;
        right: 4px;
        width: 12px;
        border-radius: 2px;
        background: transparent;
      }
      #__zero_root .zs-minimap:hover,
      #__zero_root .zs-minimap.dragging {
        background: rgba(65, 72, 104, 0.28);
      }
      #__zero_root .zs-minimap canvas {
        width: 4px;
        border-radius: 1px;
        opacity: 0.72;
      }
      #__zero_root .zs-mm-visor {
        left: 1px;
        right: 1px;
        border-radius: 2px;
        border: 1px solid rgba(122, 162, 247, 0.72);
        background: rgba(122, 162, 247, 0.14);
      }

      /* ── Bottom 3-Tier Prompt Dock ── */
      .cli-bottom-dock {
        padding: 9px 22px 11px;
        border-top: 1px solid var(--cli-rule);
        background: var(--cli-bg);
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
        position: relative;
      }
      .cli-prompt-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        font-size: 12px;
        min-width: 0;
      }
      .cli-pm-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
        overflow: hidden;
      }
      .cli-pm-path {
        color: var(--cli-fg);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 340px;
      }
      .cli-pm-right {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--cli-muted);
        flex-shrink: 0;
        white-space: nowrap;
      }
      .cli-pm-model-btn {
        border: none;
        background: transparent;
        color: var(--cli-fg-bright);
        font-family: var(--cli-mono);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        padding: 1px 4px;
        border-radius: 2px;
      }
      .cli-pm-model-btn:hover { background: var(--cli-band); color: #fff; }
      .cli-hk { color: var(--cli-blue); font-weight: 700; }

      #__zero_root .cli-prompt-box {
        position: relative;
        width: 100%;
        max-width: 100%;
        background: var(--cli-bg-deep);
        border: 1px solid var(--cli-border-strong);
        border-left: 3px solid var(--cli-blue);
        border-radius: 3px;
        padding: 8px 12px 6px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      #__zero_root .cli-prompt-box:focus-within {
        border-color: var(--cli-blue);
        box-shadow: 0 0 0 1px rgba(125, 166, 255, 0.25);
      }
      #__zero_root .cli-prompt-box .zs-composer-ta {
        font-family: var(--cli-mono) !important;
        color: var(--cli-fg-bright);
        min-height: 24px;
        height: 24px;
      }
      #__zero_root .cli-prompt-box .zs-composer-ta::placeholder { color: var(--cli-dim); }
      .cli-prompt-bar {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .cli-prompt-hint {
        font-size: 11px;
        color: var(--cli-dim);
        white-space: nowrap;
        margin-right: 4px;
      }
      #__zero_root .cli-prompt-box .zs-composer-circle-btn {
        width: 26px;
        height: 26px;
        border-radius: 2px;
        border: 1px solid transparent;
        color: var(--cli-muted);
      }
      #__zero_root .cli-prompt-box .zs-composer-circle-btn:hover {
        border-color: var(--cli-border);
        background: var(--cli-band);
        color: var(--cli-fg-bright);
      }
      #__zero_root .cli-prompt-box .zs-pill-btn.primary {
        border-radius: 2px;
        background: var(--cli-tab-active);
        border-color: var(--cli-tab-active);
        color: #fff;
        height: 26px;
        padding: 0 10px;
        font-family: var(--cli-mono);
        font-size: 12px;
      }
      #__zero_root .cli-prompt-box .zs-pill-btn {
        border-radius: 2px;
        height: 26px;
        font-family: var(--cli-mono);
        font-size: 12px;
      }

      /* Slash Command Autocomplete Popup */
      .cli-slash-pop {
        position: absolute;
        left: 0;
        right: 0;
        bottom: calc(100% + 6px);
        z-index: 60;
        max-height: 260px;
        overflow-y: auto;
        background: var(--cli-panel);
        border: 1px solid var(--cli-border-strong);
        border-radius: 3px;
        box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.45);
        display: none;
        flex-direction: column;
        padding: 4px;
        gap: 1px;
      }
      .cli-slash-pop.open { display: flex; }
      .cli-slash-item {
        display: grid;
        grid-template-columns: 110px 1fr auto;
        align-items: center;
        gap: 12px;
        padding: 5px 10px;
        border: 1px solid transparent;
        border-radius: 2px;
        background: transparent;
        color: var(--cli-fg);
        font-family: var(--cli-mono);
        font-size: 12px;
        text-align: left;
        cursor: pointer;
      }
      .cli-slash-item:hover, .cli-slash-item.is-active {
        background: var(--cli-row-sel);
        border-color: var(--cli-border);
        color: #fff;
      }
      .cli-slash-cmd { color: var(--cli-cyan-soft); font-weight: 700; }
      .cli-slash-desc { color: var(--cli-fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cli-slash-arg { color: var(--cli-dim); font-size: 11px; white-space: nowrap; }

      /* Bottom Footer Status Bar */
      .cli-footer-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        font-size: 11.5px;
        color: var(--cli-muted);
        min-width: 0;
      }
      .cli-fb-left, .cli-fb-right {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        flex-wrap: wrap;
      }
      .cli-fb-right { flex-shrink: 0; flex-wrap: nowrap; }
      .cli-fb-chip {
        border: none;
        background: transparent;
        color: var(--cli-muted);
        font-family: var(--cli-mono);
        font-size: 11.5px;
        padding: 1px 4px;
        border-radius: 2px;
        cursor: pointer;
        white-space: nowrap;
      }
      .cli-fb-chip:hover { background: var(--cli-band); color: var(--cli-fg-bright); }
      .cli-fb-chip.is-strong { color: var(--cli-fg-bright); font-weight: 600; }
      .cli-fb-think {
        border: 1px solid var(--cli-border);
        padding: 1px 6px;
        border-radius: 2px;
        font-weight: 600;
      }
      .cli-fb-think[data-think-tier="high"] {
        color: var(--cli-orange);
        border-color: rgba(255, 158, 100, 0.42);
        background: rgba(255, 158, 100, 0.12);
      }
      .cli-fb-think[data-think-tier="med"] {
        color: var(--cli-purple);
        border-color: rgba(187, 154, 247, 0.42);
        background: rgba(187, 154, 247, 0.12);
      }
      .cli-fb-think[data-think-tier="low"] {
        color: var(--cli-cyan);
        border-color: rgba(125, 207, 255, 0.42);
        background: rgba(125, 207, 255, 0.12);
      }
      .cli-fb-think[data-think-tier="off"] {
        color: var(--cli-muted);
        border-color: var(--cli-rule);
        background: rgba(130, 139, 184, 0.08);
      }
      .cli-fb-sys-val { color: var(--cli-cyan); font-weight: 600; }
      .cli-fb-sep { color: var(--cli-border); user-select: none; }
      #__zero_root .cli-footer-bar .zs-hdr-tok-pill {
        border: none;
        background: transparent;
        padding: 1px 4px;
        height: auto;
        border-radius: 2px;
        font-family: var(--cli-mono);
        font-size: 11.5px;
        font-weight: 700;
        color: var(--cli-cyan);
        cursor: pointer;
        white-space: nowrap;
      }
      #__zero_root .cli-footer-bar .zs-hdr-tok-pill:hover { background: var(--cli-band); }
      #__zero_root .cli-footer-bar .zs-hdr-tok-pill.is-warn { color: var(--cli-yellow); }
      #__zero_root .cli-footer-bar .zs-hdr-tok-pill.is-danger { color: var(--cli-red); }

      /* ── Tab 2: Sessions ── */
      .cli-view-sessions {
        flex-direction: column;
        background: var(--cli-bg);
      }
      .cli-filter-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 22px 10px;
        flex-shrink: 0;
        flex-wrap: wrap;
      }
      .cli-filter-left {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .cli-filter-lbl { color: var(--cli-muted); font-size: 12.5px; margin-right: 2px; }
      .cli-src-chip {
        border: 1px solid transparent;
        background: transparent;
        color: var(--cli-fg);
        font-family: var(--cli-mono);
        font-size: 12.5px;
        padding: 2px 9px;
        border-radius: 2px;
        cursor: pointer;
        white-space: nowrap;
      }
      .cli-src-chip:hover { border-color: var(--cli-border); background: var(--cli-panel); }
      .cli-src-chip.is-active {
        background: var(--cli-tab-active);
        border-color: var(--cli-tab-active);
        color: #ffffff;
        font-weight: 700;
      }
      .cli-filter-right {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 12px;
        color: var(--cli-muted);
      }
      .cli-filter-right strong { color: var(--cli-green); font-weight: 600; }
      .cli-inline-search-row {
        display: none;
        align-items: center;
        gap: 8px;
        padding: 0 22px 10px;
        flex-shrink: 0;
      }
      .cli-inline-search-row.open { display: flex; }
      .cli-inline-search-row .zs-input {
        max-width: 460px;
        border-radius: 2px;
        background: var(--cli-bg-deep);
        border-color: var(--cli-border-strong);
        font-family: var(--cli-mono);
        font-size: 12.5px;
        padding: 5px 10px;
      }
      .cli-sessions-table-wrap {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        padding: 0 22px 12px;
      }
      .cli-s-head, .cli-s-row {
        display: grid;
        grid-template-columns: 18px 20px minmax(0, 1fr) 170px 72px 86px 126px 96px;
        align-items: center;
        gap: 12px;
        padding: 0 10px;
      }
      .cli-s-head {
        position: sticky;
        top: 0;
        z-index: 4;
        height: 30px;
        background: var(--cli-bg);
        color: var(--cli-muted);
        font-size: 12px;
        font-weight: 700;
        border-bottom: 1px solid var(--cli-border);
        margin-bottom: 4px;
      }
      .cli-s-head .is-sort { color: var(--cli-blue); }
      .cli-s-num { text-align: right; font-variant-numeric: tabular-nums; }
      .cli-s-body { display: flex; flex-direction: column; gap: 1px; }
      .cli-s-row {
        height: 36px;
        font-size: 12.5px;
        color: var(--cli-fg);
        border: 1px solid transparent;
        border-radius: 2px;
        cursor: pointer;
        user-select: none;
      }
      .cli-s-row:hover { background: var(--cli-panel); border-color: var(--cli-rule); }
      .cli-s-row.is-active {
        background: var(--cli-row-sel);
        border-color: var(--cli-border);
        color: #ffffff;
        font-weight: 700;
      }
      .cli-s-cur { color: var(--cli-blue); font-weight: 700; }
      .cli-s-pin { color: var(--cli-yellow); text-align: center; font-size: 12px; }
      .cli-s-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .cli-s-model { color: var(--cli-muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .cli-s-row.is-active .cli-s-model { color: var(--cli-magenta); font-weight: 600; }
      .cli-s-row .cli-s-num { color: var(--cli-muted); font-size: 12px; }
      .cli-s-row.is-active .cli-s-num { color: var(--cli-cyan-soft); font-weight: 600; }
      .cli-s-upd { color: var(--cli-muted); font-size: 12px; white-space: nowrap; }
      .cli-s-row.is-active .cli-s-upd { color: var(--cli-fg-bright); font-weight: 600; }
      .cli-s-sync { font-size: 12px; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; color: var(--cli-dim); }
      .cli-s-sync.is-drive { color: var(--cli-green); }
      .cli-s-sync.is-remote { color: var(--cli-cyan-soft); }
      .cli-s-empty {
        padding: 36px 16px;
        text-align: center;
        color: var(--cli-muted);
        border: 1px dashed var(--cli-border);
        border-radius: 3px;
        margin-top: 12px;
        font-size: 12.5px;
      }

      /* ── Bottom Keybar (Sessions / Prompts / Settings) ── */
      .cli-keybar {
        padding: 9px 22px 11px;
        border-top: 1px solid var(--cli-rule);
        background: var(--cli-bg);
        font-size: 12px;
        color: var(--cli-muted);
        display: flex;
        align-items: center;
        gap: 9px;
        flex-wrap: wrap;
        flex-shrink: 0;
      }
      .cli-keybar b { color: var(--cli-fg-bright); font-weight: 700; }
      .cli-kb-btn {
        border: none;
        background: transparent;
        color: var(--cli-muted);
        font-family: var(--cli-mono);
        font-size: 12px;
        padding: 1px 3px;
        border-radius: 2px;
        cursor: pointer;
        white-space: nowrap;
      }
      .cli-kb-btn:hover { background: var(--cli-band); color: #fff; }
      .cli-kb-btn b { color: var(--cli-fg-bright); }

      /* ── Tab 3: Prompts (2-Pane Split) ── */
      .cli-view-prompts {
        flex-direction: column;
        background: var(--cli-bg);
      }
      .cli-prompts-split {
        flex: 1 1 auto;
        min-height: 0;
        display: grid;
        grid-template-columns: 320px minmax(0, 1fr);
        overflow: hidden;
      }
      .cli-prompts-list-pane {
        border-right: 1px solid var(--cli-border);
        background: var(--cli-panel);
        display: flex;
        flex-direction: column;
        min-height: 0;
        min-width: 0;
      }
      .cli-prompts-tools {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 10px 10px 6px;
        flex-wrap: wrap;
        flex-shrink: 0;
      }
      .cli-prompts-search { padding: 0 10px 8px; flex-shrink: 0; }
      .cli-prompts-search .zs-input {
        border-radius: 2px;
        background: var(--cli-bg-deep);
        font-family: var(--cli-mono);
        font-size: 12px;
      }
      .cli-prompts-list-pane .zs-side-scroll {
        padding: 4px 6px 10px;
        gap: 2px;
      }
      .cli-prompts-list-pane .zs-prompt-item {
        border-radius: 2px;
        border: 1px solid transparent;
        border-left: 2px solid transparent;
        padding: 6px 8px;
        gap: 3px;
      }
      .cli-prompts-list-pane .zs-prompt-item:hover {
        background: var(--cli-band);
        border-color: var(--cli-rule);
        border-left-color: var(--cli-border-strong);
      }
      .cli-prompts-list-pane .zs-prompt-item.active {
        background: var(--cli-row-sel);
        border-color: var(--cli-rule);
        border-left: 2px solid var(--cli-blue);
      }
      .cli-prompts-list-pane .zs-prompt-row input[type="radio"] {
        width: 12px;
        height: 12px;
        accent-color: var(--cli-blue);
      }
      .cli-prompts-list-pane .zs-prompt-name {
        font-family: var(--cli-mono);
        font-size: 12px;
        color: var(--cli-fg-bright);
      }
      .cli-prompts-list-pane .zs-prompt-first {
        font-family: var(--cli-mono);
        font-size: 11px;
        color: var(--cli-muted);
      }
      .cli-prompts-editor-pane {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px 22px;
        min-height: 0;
        min-width: 0;
        background: var(--cli-bg);
      }
      .cli-pr-ed-head {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: nowrap;
        min-width: 0;
        flex-shrink: 0;
      }
      .cli-pr-ed-head .zs-input {
        flex: 1 1 0;
        min-width: 0;
        border-radius: 2px;
        background: var(--cli-bg-deep);
        border-color: var(--cli-border-strong);
        font-family: var(--cli-mono);
        font-size: 13px;
        font-weight: 600;
        color: var(--cli-fg-bright);
      }
      .cli-pr-ed-head .cli-btn {
        flex-shrink: 0;
      }
      .cli-pr-ed-ta {
        flex: 1 1 auto;
        min-height: 180px;
        width: 100%;
        resize: none;
        padding: 12px 14px;
        background: var(--cli-bg-deep);
        color: var(--cli-fg-bright);
        border: 1px solid var(--cli-border);
        border-radius: 3px;
        font-family: var(--cli-mono);
        font-size: 13px;
        line-height: 1.55;
        outline: none;
      }
      .cli-pr-ed-ta:focus { border-color: var(--cli-blue); }
      .cli-pr-ed-ta:disabled { opacity: 0.5; cursor: not-allowed; }
      .cli-pr-ed-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11.5px;
        color: var(--cli-muted);
        flex-shrink: 0;
      }

      /* ── Tab 4: Settings ── */
      .cli-view-settings {
        flex-direction: column;
        background: var(--cli-bg);
      }
      .cli-settings-nav {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 22px;
        border-bottom: 1px solid var(--cli-rule);
        background: var(--cli-panel);
        flex-shrink: 0;
        flex-wrap: wrap;
      }
      .cli-settings-scroll {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        padding: 18px 22px 28px;
      }
      .cli-settings-grid {
        max-width: 960px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .cli-set-card {
        background: var(--cli-panel);
        border: 1px solid var(--cli-border);
        border-radius: 3px;
        padding: 14px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .cli-set-card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-bottom: 8px;
        border-bottom: 1px solid var(--cli-rule);
      }
      .cli-set-card-title {
        font-size: 13px;
        font-weight: 700;
        color: var(--cli-blue);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      .cli-set-two-col {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px 20px;
      }
      .cli-stop-wrap {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .cli-stop-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .cli-stop-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 8px;
        background: var(--cli-inline-bg);
        border: 1px solid var(--cli-border);
        border-radius: 2px;
        color: var(--cli-cyan-soft);
        font-size: 12px;
      }
      .cli-stop-chip button {
        border: none;
        background: transparent;
        color: var(--cli-muted);
        cursor: pointer;
        font-size: 13px;
        line-height: 1;
        padding: 0 2px;
      }
      .cli-stop-chip button:hover { color: var(--cli-red); }
      .cli-stop-add-row { display: flex; gap: 6px; max-width: 420px; }
      .cli-set-card .zs-select,
      .cli-set-card .zs-input,
      .cli-set-card .zs-rs-num-in {
        border-radius: 2px;
        background: var(--cli-bg-deep);
        border-color: var(--cli-border);
        font-family: var(--cli-mono);
      }
      .cli-set-card .zs-pill-btn,
      .cli-set-card .zs-small-btn {
        border-radius: 2px;
        font-family: var(--cli-mono);
      }
      .cli-set-card .zs-tool-row {
        border-radius: 2px;
        background: var(--cli-bg-deep);
        border-color: var(--cli-border);
      }
      .cli-set-card .zs-tool-row.is-on:not(.is-disabled) {
        border-color: var(--cli-blue);
        background: rgba(125, 166, 255, 0.12);
      }
      .cli-set-card .zs-rs-safety-row .zs-select-wrap {
        width: 170px;
        min-width: 156px;
        flex: 0 0 auto;
      }
      .cli-set-card .zs-rs-safety-row .zs-select {
        padding-right: 32px;
      }
      .cli-ext-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .cli-shortcuts-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px 24px;
        font-size: 12px;
      }
      .cli-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        height: 26px;
        padding: 0 10px;
        border: 1px solid var(--cli-border);
        border-radius: 2px;
        background: var(--cli-bg-deep);
        color: var(--cli-fg);
        font-family: var(--cli-mono);
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
      }
      .cli-btn:hover:not(:disabled) { border-color: var(--cli-border-strong); color: #fff; background: var(--cli-band); }
      .cli-btn.primary { background: var(--cli-tab-active); border-color: var(--cli-tab-active); color: #fff; font-weight: 700; }
      .cli-btn.danger { color: var(--cli-red); border-color: rgba(255, 122, 147, 0.45); }
      .cli-btn:disabled { opacity: 0.45; cursor: not-allowed; }

      /* ── Pickers (Model / Command Palette / Help / Account) ── */
      .cli-picker-backdrop {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        background: rgba(10, 11, 16, 0.68);
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding-top: 10vh;
        padding-left: 16px;
        padding-right: 16px;
      }
      .cli-picker-box {
        width: min(560px, 100%);
        max-height: 76vh;
        display: flex;
        flex-direction: column;
        background: var(--cli-panel);
        border: 1px solid var(--cli-border-strong);
        border-radius: 3px;
        box-shadow: 0 18px 50px rgba(0, 0, 0, 0.62);
        overflow: hidden;
      }
      .cli-picker-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 14px;
        border-bottom: 1px solid var(--cli-rule);
        font-size: 12.5px;
        font-weight: 700;
        color: var(--cli-blue);
      }
      .cli-picker-input {
        width: 100%;
        padding: 9px 14px;
        border: none;
        border-bottom: 1px solid var(--cli-border);
        background: var(--cli-bg-deep);
        color: var(--cli-fg-bright);
        font-family: var(--cli-mono);
        font-size: 13px;
        outline: none;
      }
      .cli-picker-list {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .cli-picker-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 7px 10px;
        border: 1px solid transparent;
        border-radius: 2px;
        background: transparent;
        color: var(--cli-fg);
        font-family: var(--cli-mono);
        font-size: 12.5px;
        text-align: left;
        cursor: pointer;
      }
      .cli-picker-item:hover, .cli-picker-item.is-active {
        background: var(--cli-row-sel);
        border-color: var(--cli-border);
        color: #fff;
      }
      .cli-picker-item-sub { color: var(--cli-muted); font-size: 11px; white-space: nowrap; }
      .cli-picker-note {
        padding: 10px 14px;
        font-size: 12px;
        line-height: 1.45;
        color: var(--cli-yellow);
        background: rgba(224, 175, 104, 0.08);
        border-bottom: 1px solid var(--cli-rule);
      }

      #__zero_portal > .zs-toast, #__zero_root .zs-toast {
        top: 90px;
        bottom: auto;
        border-radius: 3px;
        border-color: var(--cli-border-strong);
        background: var(--cli-panel);
        color: var(--cli-fg-bright);
        font-family: var(--cli-mono);
        font-size: 12px;
      }

      /* ── Responsive <= 960px & <= 760px ── */
      @media (max-width: 960px) {
        .cli-tabs-bar { padding: 9px 14px 8px; }
        .cli-session-subbar { padding: 0 14px; }
        .cli-ssb-right { display: none; }
        .cli-bottom-dock { padding: 8px 14px 10px; }
        #__zero_root .zs-scroller { padding: 12px 14px 20px; }
        #__zero_root.has-minimap .zs-scroller { padding-right: 24px; }
        .cli-filter-bar, .cli-inline-search-row, .cli-sessions-table-wrap, .cli-keybar { padding-left: 14px; padding-right: 14px; }
        #__zero_root .zs-empty-state.cli-neofetch { flex-direction: column; gap: 18px; }
        .cli-neo-ascii { font-size: 9.5px; }
        .cli-s-head, .cli-s-row {
          grid-template-columns: 16px 18px minmax(0, 1fr) 76px 108px 80px;
          gap: 8px;
        }
        .cli-col-model, .cli-col-turns { display: none; }
        .cli-prompts-split { grid-template-columns: 240px minmax(0, 1fr); }
        .cli-set-two-col, .cli-shortcuts-grid { grid-template-columns: minmax(0, 1fr); }
      }
      @media (max-width: 760px) {
        .cli-prompts-split { grid-template-columns: minmax(0, 1fr); grid-template-rows: 200px minmax(0, 1fr); }
        .cli-prompts-list-pane { border-right: none; border-bottom: 1px solid var(--cli-border); }
        .cli-prompts-editor-pane { padding: 12px 14px; }
        .cli-col-tokens { display: none; }
        .cli-s-head, .cli-s-row {
          grid-template-columns: 16px 18px minmax(0, 1fr) 92px 72px;
        }
      }
    `;
    root.appendChild(cs);
  }

  if (!injectBaseStyles()) {
    const cssMo = new MutationObserver(() => {
      if (injectBaseStyles()) cssMo.disconnect();
    });
    cssMo.observe(document, { childList: true, subtree: true });
  }

  function getAllThemes() {
    return { ...TM_PRESETS };
  }

  function getEffectiveTheme(_themeId) {
    return TOKYO_NIGHT_PRESET;
  }

  let lastLayoutSig = '';

  function applyVarsToHost(el, vars, isLight) {
    if (!el) return;
    el.classList.toggle('is-light', isLight);
    for (const [k, v] of Object.entries(vars)) {
      el.style.setProperty(k, v);
    }
  }

  function applyThemeAndLayout(opts = {}) {
    const rootEl = document.getElementById('__zero_root');
    const prefs = Z.db?.store?.prefs;
    if (!rootEl || !prefs) return;
    const colorsOnly = Boolean(opts && opts.colorsOnly);

    const st = !colorsOnly ? document.getElementById('__zero_css') : null;
    if (st && document.documentElement && st.parentNode !== document.documentElement && document.body) {
      document.documentElement.appendChild(st);
    }
    const cliSt = !colorsOnly ? document.getElementById('__zero_cli_css') : null;
    if (cliSt && document.documentElement && cliSt.parentNode !== document.documentElement && document.body) {
      document.documentElement.appendChild(cliSt);
    }

    const t = TOKYO_NIGHT_PRESET;
    const colorVars = {
      '--ais-scheme': 'dark',
      '--ais-bg': t.bg,
      '--ais-surface': t.surface,
      '--ais-surface-high': t.surfaceHigh,
      '--ais-surface-highest': t.surfaceHighest,
      '--ais-sidebar': t.sidebar,
      '--ais-composer-bg': t.composerBg,
      '--ais-user-bubble': t.userBubble,
      '--ais-text': t.text,
      '--ais-muted': t.muted,
      '--ais-accent': t.accent,
      '--ais-ink': '#16161e',
      '--ais-run-bg': t.tabActive,
      '--ais-run-fg': '#ffffff',
      '--ais-accent-dim': hexToRgba(t.accent, 0.16),
      '--ais-accent-border': hexToRgba(t.accent, 0.42),
      '--ais-border': t.border,
      '--ais-border-soft': t.rule,
      '--ais-hover': 'rgba(192, 202, 245, 0.08)',
    };

    const hosts = [
      rootEl,
      document.getElementById('__zero_right_host'),
      document.getElementById('__zero_portal'),
    ];
    for (const host of hosts) applyVarsToHost(host, colorVars, false);

    if (colorsOnly) return;

    const maxW = Number(prefs.chatMaxWidthPx) || 1280;
    const uFs = Number(prefs.userFontSizePx) || 14;
    const mFs = Number(prefs.modelFontSizePx) || 14;
    const cFs = Number(prefs.codeFontSizePx) || 12.6;
    const tFs = Number(prefs.thoughtFontSizePx) || 12;
    const pFs = Number(prefs.previewFontSizePx) || 12;
    const compFs = Number(prefs.composerFontSizePx) || 13;
    const tGap = Math.max(6, Number(prefs.turnGapPx) || 10);
    const scrollW = Math.max(4, Math.min(24, Number(prefs.scrollbarWidthPx) || 6));
    const wrapLines = prefs.codeWrapLines !== false;
    const monoProse = Boolean(prefs.monospaceProse);

    const layoutVars = {
      '--ais-chat-max-w': maxW >= 1800 ? '100%' : `${maxW}px`,
      '--ais-user-fs': `${uFs}px`,
      '--ais-model-fs': `${mFs}px`,
      '--ais-code-fs': `${cFs}px`,
      '--ais-thought-fs': `${tFs}px`,
      '--ais-preview-fs': `${pFs}px`,
      '--ais-composer-fs': `${compFs}px`,
      '--ais-turn-gap': `${tGap}px`,
      '--ais-scroll-w': `${scrollW}px`,
      '--ais-scroll-ed-w': `${scrollW + 1}px`,
    };
    for (const host of hosts) {
      if (!host) continue;
      for (const [k, v] of Object.entries(layoutVars)) host.style.setProperty(k, v);
      host.classList.toggle('zs-code-wrap', wrapLines);
      host.classList.toggle('cli-mono-prose', monoProse);
    }

    const ta = document.getElementById('__zero_composer_ta');
    if (ta) Z.dom.autoResize?.(ta, 18, 210);

    const nextLayoutSig = `${maxW}|${uFs}|${mFs}|${cFs}|${tFs}|${pFs}|${compFs}|${tGap}|${scrollW}|${wrapLines ? 1 : 0}|${monoProse ? 1 : 0}`;
    const layoutChanged = !lastLayoutSig || lastLayoutSig !== nextLayoutSig;
    lastLayoutSig = nextLayoutSig;
    if (Z.db?.store?.ready) saveBootPrefsSync(prefs);
    Z.emit('theme:changed', { ...prefs, _layoutChanged: layoutChanged });
  }

  Z.themes = { presets: TM_PRESETS, getAllThemes, getEffectiveTheme, detectNativeLightMode, injectBaseStyles, applyThemeAndLayout, loadBootPrefsSync, saveBootPrefsSync };
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 01_css_themes.js <<<<<<<<<<<<<<<<<<<<


