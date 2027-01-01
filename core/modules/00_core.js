// >>>>>>>>>>>>>>>>>>>> MODULE: 00_core.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 00: UNIFIED CORE AND ZERO-SITE BUS ===
 * Provides window.__aisZero (events, module/toggle registry, TrustedHTML-safe DOM helpers via h(), SVG icons).
 */
(() => {
  'use strict';

  try { if (window.top !== window.self) return; } catch (_) { return; }
  const MODULE_ID = '00_core';
  if (window.__aisZero && window.__aisZero.__coreReady) return;

  const TOGGLES_KEY = 'ais_reremake_v1_toggles';
  const FEATURE_TOGGLE_DEFAULTS = {
    enableManualTurns: false,
    enableMinimap: false,
    enableBookmarks: false,
    enableBookmarkSelectionPopup: false,
    enableSnippets: false,
    enableCommandPalette: false,
  };

  function loadToggles() {
    try {
      const raw = localStorage.getItem(TOGGLES_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && typeof p === 'object') return p;
      }
    } catch (_) {}
    return {};
  }

  function saveToggles(map) {
    try { localStorage.setItem(TOGGLES_KEY, JSON.stringify(map)); } catch (_) {}
  }

  const toggles = loadToggles();
  const modules = new Map();
  const listeners = new Map();
  const turnActionProviders = [];
  const composerActionProviders = [];
  const topbarActionProviders = [];
  const selectionProviders = [];
  const settingsExtensions = [];
  const slashCommands = [];
  const thoughtDecorators = [];
  const beforeSendHooks = [];
  const composerKeydownHooks = [];
  const composerInputHooks = [];
  let turnPairAdapter = null;

  const ICONS = {
    menu: 'M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z',
    add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
    tune: 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
    settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
    shield: 'M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z',
    lock: 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z',
    lockOpen: 'M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm0 12H6V10h12v10z',
    moreHoriz: 'M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
    eye: 'M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z',
    eyeOff: 'M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.804 11.804 0 001 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z',
    eyeUp: 'M12 4l-5 5h3.5v4h3V9H17l-5-5zm0 11c-2.76 0-5.17 1.38-6.6 3.5h2.2C8.76 17.57 10.29 17 12 17s3.24.57 4.4 1.5h2.2C17.17 16.38 14.76 15 12 15z',
    edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 000-1.41l-2.34-2.34a.996.996 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
    check: 'M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
    rerun: 'M17.65 6.35A7.958 7.958 0 0012 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0112 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
    copy: 'M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z',
    branch: 'M6 3a3 3 0 100 6 3 3 0 000-6zm0 4a1 1 0 110-2 1 1 0 010 2zm0 8a3 3 0 100 6 3 3 0 000-6zm0 4a1 1 0 110-2 1 1 0 010 2zm12-10a3 3 0 10-2.83-2H14a4 4 0 00-4 4v2H7v-4H5v8h2v-2h3a2 2 0 002-2v-2a2 2 0 012-2h1.17A3 3 0 0018 9zm0 2a1 1 0 110-2 1 1 0 010 2z',
    trash: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    chevron: 'M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
    arrowDown: 'M12 16l-6-6 1.4-1.4 3.6 3.58V4h2v8.18l3.6-3.58L18 10l-6 6zm-6 4v-2h12v2H6z',
    spark: 'M12 2L14.4 9.6 22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z',
    send: 'M2.01 21L23 12 2.01 3 2 10l15 2-15 2z',
    stop: 'M6 6h12v12H6z',
    close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    download: 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
    upload: 'M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z',
    warn: 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z',
    codeCollapse: 'M7.41 18.59L8.83 20 12 16.83 15.17 20l1.41-1.41L12 14l-4.59 4.59zm9.18-13.18L15.17 4 12 7.17 8.83 4 7.41 5.41 12 10l4.59-4.59zM4 11h16v2H4v-2z',
    codeExpand: 'M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z',
    globe: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z',
    link: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z',
    search: 'M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
    info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
    image: 'M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z',
    file: 'M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
    pdf: 'M20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8.5 7.5c0 .83-.67 1.5-1.5 1.5H9v2H7.5V7H10c.83 0 1.5.67 1.5 1.5v1zm5 2c0 .83-.67 1.5-1.5 1.5h-2.5V7H15c.83 0 1.5.67 1.5 1.5v3zm4-3H19v1h1.5V11H19v2h-1.5V7h3v1.5zM9 9.5h1v-1H9v1zM4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm10 5.5h1v-3h-1v3z',
    drive: 'M7.71 3.5L1.15 15l3.43 6 6.55-11.5L7.71 3.5zM9.73 15L6.3 21h13.12l3.43-6H9.73zm11.1-1.5L14.28 2H7.43l6.55 11.5h6.85z',
    db: 'M12 3C7.58 3 4 4.79 4 7s3.58 4 8 4 8-1.79 8-4-3.58-4-8-4zm0 10c-4.42 0-8-1.79-8-4v3c0 2.21 3.58 4 8 4s8-1.79 8-4V9c0 2.21-3.58 4-8 4zm0 5c-4.42 0-8-1.79-8-4v3c0 2.21 3.58 4 8 4s8-1.79 8-4v-3c0 2.21-3.58 4-8 4z',
    trimCut: 'M9.64 7.64c.23-.5.36-1.05.36-1.64 0-2.21-1.79-4-4-4S2 3.79 2 6s1.79 4 4 4c.59 0 1.14-.13 1.64-.36L10 12l-2.36 2.36C7.14 14.13 6.59 14 6 14c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4c0-.59-.13-1.14-.36-1.64L12 14l7 7h3v-1L9.64 7.64zM6 8c-1.1 0-2-.89-2-2s.9-2 2-2 2 .89 2 2-.9 2-2 2zm0 12c-1.1 0-2-.89-2-2s.9-2 2-2 2 .89 2 2-.9 2-2 2zm6-7.5c-.28 0-.5-.22-.5-.5s.22-.5.5-.5.5.22.5.5-.22.5-.5.5zM19 3l-6 6 2 2 7-7V3z',
    video: 'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
    audio: 'M12 3v9.28c-.47-.17-.97-.28-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z',
    timer: 'M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61l1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42C16.07 4.74 14.12 4 12 4c-4.97 0-9 4.03-9 9s4.02 9 9 9 9-4.03 9-9c0-2.12-.74-4.07-1.97-5.61zM12 20c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z',
    openExt: 'M14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7zM5 5c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-6h-2v6H5V7h6V5H5z',
    star: 'M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
    starOutline: 'M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z',
    folder: 'M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z',
    folderOpen: 'M20 6h-8l-2-2H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V8h16v10z',
    folderPlus: 'M20 6h-8l-2-2H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-1 8h-3v3h-2v-3h-3v-2h3V9h2v3h3v2z',
    moveFolder: 'M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-6 12v-3h-4v-4h4V8l5 5-5 5z',
    speaker: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
    play: 'M8 5v14l11-7z',
    pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
    split: 'M4 5h7v14H4V5zm9 0h7v14h-7V5z',
    bookmark: 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z',
    bookmarkOutline: 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2zm0 15l-5-2.18L7 18V5h10v13z',
    bolt: 'M11 21h-1l1-7H7.5c-.88 0-.33-.75-.31-.78C8.48 10.94 10.42 7.54 13.01 3h1l-1 7h3.51c.4 0 .62.19.4.66C12.97 17.55 11 21 11 21z',
    moreVert: 'M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
    terminal: 'M20 4H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V6a2 2 0 00-2-2zm0 14H4V6h16v12zM6.4 15.6L10 12 6.4 8.4 7.8 7l5 5-5 5-1.4-1.4zm5.6.4h6v-2h-6v2z',
  };

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'download';
    a.style.display = 'none';
    a.addEventListener('click', (ev) => ev.stopPropagation());
    (document.body || document.documentElement).appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 60000);
  }

  function buildTextPreviewSnippet(text, maxLines = 28, maxChars = 2200) {
    const raw = String(text ?? '');
    if (!raw.trim()) return '(Empty text file)';
    return raw.slice(0, maxChars).replace(/\r\n?/g, '\n').split('\n').slice(0, maxLines).join('\n');
  }

  function getTextFilePillLabel(att) {
    const name = String(att?.name || '').trim();
    const dot = name.lastIndexOf('.');
    let ext = (dot > 0 && dot < name.length - 1) ? name.slice(dot + 1).toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
    if (!ext || ext.length > 5) ext = 'TXT';
    const raw = String(att?.text || '');
    if (!raw) return ext;
    let nl = 1;
    for (let i = 0; i < raw.length && nl < 9999; i++) {
      if (raw.charCodeAt(i) === 10) nl++;
    }
    return `${ext} · ${nl}L`;
  }

  function buildTextPreviewBody(text, maxLines = 24, maxChars = 2200, withLineNums = true, maxCharsPerLine = 0, keepLines = 0) {
    const raw = String(text ?? '');
    if (!raw.trim()) {
      return h('div', { className: 'zs-txt-empty', textContent: '(Empty text file)' });
    }
    const lines = raw.slice(0, maxChars).replace(/\r\n?/g, '\n').split('\n').slice(0, maxLines);
    const clipLine = (ln) => (maxCharsPerLine > 0 && ln.length > maxCharsPerLine ? ln.slice(0, maxCharsPerLine) : ln);
    if (!withLineNums) {
      return h('pre', { className: 'zs-att-txt-pre', textContent: lines.map(clipLine).join('\n') });
    }
    return h('div', { className: 'zs-txt-lines' },
      ...lines.map((ln, idx) => {
        const zoneCls = keepLines > 0 ? (idx < keepLines ? ' is-zone-keep' : ' is-zone-omit') : '';
        return h('div', { className: `zs-txt-line${zoneCls}` },
          h('span', { className: 'zs-txt-lnum', textContent: String(idx + 1) }),
          h('span', { className: 'zs-txt-ltxt', textContent: clipLine(ln) || ' ' })
        );
      })
    );
  }

  function applyTextPreviewZones(containerEl, keepLines = 0) {
    if (!containerEl) return;
    const lines = containerEl.querySelectorAll('.zs-txt-line');
    for (let i = 0; i < lines.length; i++) {
      const lineEl = lines[i];
      if (keepLines > 0) {
        lineEl.classList.toggle('is-zone-keep', i < keepLines);
        lineEl.classList.toggle('is-zone-omit', i >= keepLines);
      } else {
        lineEl.classList.remove('is-zone-keep', 'is-zone-omit');
      }
    }
  }

  function formatMiddleTruncatedFilename(fullName, keepStemLen) {
    const s = String(fullName || '');
    const m = s.match(/^(.*)\.([A-Za-z0-9]{1,8})( · .+)?$/);
    if (m && m[1].length > 0) {
      return `${m[1].slice(0, Math.max(1, keepStemLen))}...${m[2]}${m[3] || ''}`;
    }
    const tail = s.length > 6 ? s.slice(-4) : '';
    return `${s.slice(0, Math.max(1, keepStemLen))}...${tail}`;
  }

  let fitTextCanvasCtx = null;
  function getFitTextCanvasCtx() {
    if (!fitTextCanvasCtx) {
      try {
        const c = document.createElement('canvas');
        fitTextCanvasCtx = c.getContext('2d');
      } catch (_) {}
    }
    return fitTextCanvasCtx;
  }

  function fitMiddleFilenameWithMetrics(el, name, availW, fontStr, maxHeightPx = 29) {
    const ctx = getFitTextCanvasCtx();
    if (ctx && availW > 12) {
      if (fontStr) ctx.font = fontStr;
      // 2 lines minus slight wrapping slack across arbitrary break points
      const budgetPx = availW * 1.84;
      if (ctx.measureText(name).width <= budgetPx) {
        if (el.textContent !== name) el.textContent = name;
        return;
      }
      const m = name.match(/^(.*)\.([A-Za-z0-9]{1,8})( · .+)?$/);
      const stemLen = m && m[1].length > 0 ? m[1].length : Math.max(1, name.length - 5);
      let lo = 1;
      let hi = Math.max(1, stemLen - 1);
      let best = formatMiddleTruncatedFilename(name, 1);
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const candidate = formatMiddleTruncatedFilename(name, mid);
        if (ctx.measureText(candidate).width <= budgetPx) {
          best = candidate;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (el.textContent !== best) el.textContent = best;
      return;
    }
    // Fallback if canvas context unavailable
    el.textContent = name;
    if (el.scrollHeight <= maxHeightPx) return;
    const m = name.match(/^(.*)\.([A-Za-z0-9]{1,8})( · .+)?$/);
    const stemLen = m && m[1].length > 0 ? m[1].length : Math.max(1, name.length - 5);
    let lo = 1;
    let hi = Math.max(1, stemLen - 1);
    let best = formatMiddleTruncatedFilename(name, 1);
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const candidate = formatMiddleTruncatedFilename(name, mid);
      el.textContent = candidate;
      if (el.scrollHeight <= maxHeightPx) {
        best = candidate;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    el.textContent = best;
  }

  function fitMiddleFilename(el, fullName, maxHeightPx = 29) {
    if (!el) return;
    const name = String(fullName || '');
    el.dataset.zsFullName = name;
    if (!el.isConnected) {
      if (el.textContent !== name) el.textContent = name;
      return;
    }
    const availW = el.clientWidth;
    if (availW <= 0) {
      if (el.textContent !== name) el.textContent = name;
      return;
    }
    let fontStr = '500 11px Inter, "Google Sans", system-ui, sans-serif';
    try {
      const cs = getComputedStyle(el);
      if (cs?.font) fontStr = cs.font;
    } catch (_) {}
    fitMiddleFilenameWithMetrics(el, name, availW, fontStr, maxHeightPx);
  }

  function refitAllMediaFootnames(rootEl) {
    const host = rootEl || document.getElementById('__zero_root');
    if (!host) return;
    const els = Array.from(host.querySelectorAll('.zs-media-foot-txt[data-zs-full-name]'));
    if (!els.length) return;
    // Batch all layout reads before any writes to avoid N*layout thrashing
    let sharedFont = '';
    const items = [];
    for (const el of els) {
      const w = el.clientWidth;
      if (w <= 0) continue;
      if (!sharedFont) {
        try { sharedFont = getComputedStyle(el).font || ''; } catch (_) {}
      }
      items.push({ el, name: el.dataset.zsFullName || '', w });
    }
    for (const it of items) {
      fitMiddleFilenameWithMetrics(it.el, it.name, it.w, sharedFont || '500 11px Inter, "Google Sans", system-ui, sans-serif', 29);
    }
  }

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null) continue;
        if (k === 'className') el.className = v;
        else if (k === 'textContent') el.textContent = v;
        else if (k === 'value') el.value = v;
        else if (k === 'disabled') el.disabled = Boolean(v);
        else if (k === 'checked') el.checked = Boolean(v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, String(v));
      }
    }
    for (const c of children) {
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return el;
  }

  function makeSvg(pathD, size = 18, cls = '') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', pathD);
    svg.appendChild(p);
    return svg;
  }

  function makeGoogleGIcon(size = 13, cls = '') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);
    const slices = [
      ['#4285F4', 'M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z'],
      ['#34A853', 'M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z'],
      ['#FBBC05', 'M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z'],
      ['#EA4335', 'M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z'],
    ];
    for (const [fill, d] of slices) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('fill', fill);
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  }

  function getOneLineHeight(ta, minFloor = 18, preCs = null) {
    try {
      const fs = parseFloat((preCs || getComputedStyle(ta)).fontSize) || 14;
      return Math.max(minFloor, Math.ceil(fs * 1.5) + 2);
    } catch (_) {
      return Math.max(minFloor, 23);
    }
  }

  function autoResize(ta, minH = 18, maxH = 380) {
    if (!ta || ta.dataset?.zsVcActive === '1') return;
    if (ta.rows !== 1) ta.rows = 1;
    const cs = getComputedStyle(ta);
    const oneLineH = getOneLineHeight(ta, minH, cs);
    const len = ta.value ? ta.value.length : 0;
    if (len > 4000) {
      if (ta.spellcheck !== false) ta.spellcheck = false;
      ta.classList.add('zs-fast-huge-ta');
      ta.style.height = `${maxH}px`;
      ta.style.overflowY = 'auto';
      return;
    }
    ta.classList.remove('zs-fast-huge-ta');
    if (len === 0) {
      ta.style.height = `${oneLineH}px`;
      ta.style.overflowY = 'hidden';
      return;
    }
    ta.style.height = 'auto';
    const borderV = cs.boxSizing === 'border-box'
      ? ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0))
      : 0;
    const needed = ta.scrollHeight + Math.ceil(borderV);
    const clamped = Math.max(oneLineH, Math.min(maxH, needed));
    ta.style.height = `${clamped}px`;
    ta.style.overflowY = needed > maxH ? 'auto' : 'hidden';
  }

  const uid = (p) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const fmtTime = (ts) => {
    if (!ts) return '';
    try { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; }
  };

  function formatDurationSec(sec) {
    if (sec === null || sec === undefined || sec === '') return '';
    const n = Math.floor(Number(sec));
    if (!Number.isFinite(n) || n < 0) return '';
    const h = Math.floor(n / 3600);
    const m = Math.floor((n % 3600) / 60);
    const s = n % 60;
    const pad = (x) => String(x).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }

  function hexToRgb(hex) {
    const clean = String(hex || '#131314').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean.padEnd(6, '0');
    return [parseInt(full.slice(0, 2), 16) || 0, parseInt(full.slice(2, 4), 16) || 0, parseInt(full.slice(4, 6), 16) || 0];
  }

  function hexToRgba(hex, a) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  }

  const Z = {
    __coreReady: true,
    version: '0.4.0-personal.3',
    uiRefs: null,
    uiState: {
      workspaceOpen: false,
      activeTab: 'current',
      sessionsSource: 'all',
      editingTurnId: null,
      editingPromptId: null,
      editingSnippetId: null,
      expandedThoughts: new Set(),
      collapsedCodeBlocks: new Set(),
      expandedCodeBlocks: new Set(),
      chatFilter: '',
      promptFilter: '',
      snippetFilter: '',
      chatSearchExpandedChats: new Set(),
      activeFind: null,
      bookmarksOpen: false,
      snippetsOpen: false,
    },
    dom: { h, makeSvg, makeGoogleGIcon, ICONS, getOneLineHeight, autoResize, triggerBlobDownload, buildTextPreviewSnippet, getTextFilePillLabel, buildTextPreviewBody, applyTextPreviewZones, fitMiddleFilename, refitAllMediaFootnames, uid, fmtTime, formatDurationSec, hexToRgb, hexToRgba },

    isEnabled(id) {
      if (id === '05_minimap') {
        const prefs = Z.db?.store?.prefs;
        if (prefs && Object.prototype.hasOwnProperty.call(prefs, 'enableMinimap')) {
          return Boolean(prefs.enableMinimap);
        }
        return toggles[id] === true;
      }
      return toggles[id] !== false;
    },
    isFeatureEnabled(key) {
      const prefs = Z.db?.store?.prefs;
      if (key === 'enableBookmarkSelectionPopup') {
        if (!prefs) return false;
        return Boolean(prefs.enableBookmarks && prefs.enableBookmarkSelectionPopup);
      }
      if (prefs && Object.prototype.hasOwnProperty.call(prefs, key)) {
        return Boolean(prefs[key]);
      }
      if (key === 'enableMinimap') return toggles['05_minimap'] === true;
      return Boolean(FEATURE_TOGGLE_DEFAULTS[key]);
    },
    setFeatureEnabled(key, flag) {
      const next = Boolean(flag);
      const prefs = Z.db?.store?.prefs;
      if (prefs) {
        prefs[key] = next;
        Z.db.markPrefsDirty?.(true);
      }
      if (key === 'enableMinimap') {
        toggles['05_minimap'] = next;
        saveToggles(toggles);
        const m = modules.get('05_minimap');
        if (m) {
          m.enabled = next;
          try { m.setEnabled?.(next); } catch (_) {}
        }
      }
      Z.emit('features:changed', { key, enabled: Z.isFeatureEnabled(key) });
      return Z.isFeatureEnabled(key);
    },
    registerModule(id, meta = {}) {
      if (modules.has(id)) return false;
      const on = Z.isEnabled(id);
      modules.set(id, { id, name: meta.name || id, enabled: on, setEnabled: meta.setEnabled || null });
      return meta.alwaysInit ? true : on;
    },
    setEnabled(id, flag) {
      const next = Boolean(flag);
      toggles[id] = next;
      saveToggles(toggles);
      if (id === '05_minimap' && Z.db?.store?.prefs) {
        Z.db.store.prefs.enableMinimap = next;
        Z.db.markPrefsDirty?.(true);
      }
      const m = modules.get(id);
      if (m) {
        m.enabled = next;
        try { m.setEnabled?.(next); } catch (_) {}
      }
      if (id === '05_minimap') {
        Z.emit('features:changed', { key: 'enableMinimap', enabled: next });
      }
      return next;
    },
    toggle(id) {
      return Z.setEnabled(id, !Z.isEnabled(id));
    },
    list() {
      return Array.from(modules.values()).map(({ id, name }) => ({ id, name, enabled: Z.isEnabled(id) }));
    },

    on(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
      return () => listeners.get(ev)?.delete(fn);
    },
    emit(ev, payload) {
      const set = listeners.get(ev);
      if (!set) return;
      for (const fn of set) {
        try { fn(payload); } catch (err) { console.error(`[AISZero:${ev}]`, err); }
      }
    },

    registerTurnAction(provider) {
      if (typeof provider === 'function') turnActionProviders.push(provider);
    },
    getTurnActionProviders() {
      return turnActionProviders;
    },
    registerComposerAction(provider, opts = null) {
      if (typeof provider === 'function') {
        const entry = (opts && typeof opts === 'object')
          ? { fn: provider, slot: opts.slot || 'beforeAttach' }
          : provider;
        composerActionProviders.push(entry);
        Z.emit('composerActions:added', entry);
      }
    },
    getComposerActionProviders() {
      return composerActionProviders;
    },
    registerTopbarAction(provider) {
      if (typeof provider === 'function') {
        topbarActionProviders.push(provider);
        Z.emit('topbarActions:added', provider);
      }
    },
    getTopbarActionProviders() {
      return topbarActionProviders;
    },
    registerSelectionProvider(provider) {
      if (typeof provider === 'function') selectionProviders.push(provider);
    },
    getSelectionProviders() {
      return selectionProviders;
    },
    registerSettingsExtension(ext) {
      if (!ext || typeof ext !== 'object' || !ext.key || !ext.label) return false;
      const key = String(ext.key);
      if (!Object.prototype.hasOwnProperty.call(FEATURE_TOGGLE_DEFAULTS, key)) {
        FEATURE_TOGGLE_DEFAULTS[key] = Boolean(ext.defaultVal);
      }
      const existingIdx = settingsExtensions.findIndex((x) => x.key === key);
      const entry = {
        key,
        label: String(ext.label),
        desc: ext.desc ? String(ext.desc) : '',
        defaultVal: Boolean(ext.defaultVal),
        indent: Boolean(ext.indent),
        isDisabled: typeof ext.isDisabled === 'function' ? ext.isDisabled : null,
        onChange: typeof ext.onChange === 'function' ? ext.onChange : null,
      };
      if (existingIdx >= 0) settingsExtensions[existingIdx] = entry;
      else settingsExtensions.push(entry);
      Z.emit('settingsExtensions:added', entry);
      return true;
    },
    getSettingsExtensions() {
      return settingsExtensions;
    },
    isExtensionRegistered(key) {
      return settingsExtensions.some((x) => x.key === key);
    },
    registerSlashCommand(def) {
      if (!def || typeof def !== 'object' || !def.cmd || typeof def.handler !== 'function') return false;
      const cmd = String(def.cmd).trim().toLowerCase();
      if (!cmd.startsWith('/')) return false;
      const entry = {
        cmd,
        arg: def.arg ? String(def.arg) : '',
        desc: def.desc ? String(def.desc) : '',
        aliases: Array.isArray(def.aliases) ? def.aliases.map((a) => String(a).trim().toLowerCase()).filter(Boolean) : [],
        handler: def.handler,
      };
      const existingIdx = slashCommands.findIndex((x) => x.cmd === cmd);
      if (existingIdx >= 0) slashCommands[existingIdx] = entry;
      else slashCommands.push(entry);
      Z.emit('slashCommands:added', entry);
      return true;
    },
    getSlashCommands() {
      return slashCommands;
    },
    registerThoughtDecorator(fn) {
      if (typeof fn !== 'function') return false;
      if (!thoughtDecorators.includes(fn)) thoughtDecorators.push(fn);
      return true;
    },
    getThoughtDecorators() {
      return thoughtDecorators;
    },
    registerBeforeSendHook(hook) {
      if (typeof hook !== 'function') return false;
      if (!beforeSendHooks.includes(hook)) beforeSendHooks.push(hook);
      return true;
    },
    getBeforeSendHooks() {
      return beforeSendHooks;
    },
    registerComposerKeydownHook(hook) {
      if (typeof hook !== 'function') return false;
      if (!composerKeydownHooks.includes(hook)) composerKeydownHooks.push(hook);
      return true;
    },
    getComposerKeydownHooks() {
      return composerKeydownHooks;
    },
    registerComposerInputHook(hook) {
      if (typeof hook !== 'function') return false;
      if (!composerInputHooks.includes(hook)) composerInputHooks.push(hook);
      return true;
    },
    getComposerInputHooks() {
      return composerInputHooks;
    },
    registerTurnPairAdapter(adapter) {
      turnPairAdapter = (adapter && typeof adapter === 'object') ? adapter : null;
      Z.turnPairAdapter = turnPairAdapter;
      Z.emit('turnPairAdapter:changed', turnPairAdapter);
      return turnPairAdapter;
    },
    getTurnPairAdapter() {
      return turnPairAdapter;
    },
    turnPairAdapter: null,

    getDiagnostics() {
      const sanitizeDiagError = (raw) => String(raw || '')
        .replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]')
        .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
        .replace(/SAPISIDHASH\s+\S+/gi, 'SAPISIDHASH [REDACTED]')
        .replace(/ya29\.[0-9A-Za-z._-]+/g, '[REDACTED]')
        .replace(/((?:X-Goog-Api-Key|Authorization|Cookie|Set-Cookie)\s*:\s*)[^\r\n,;]+/gi, '$1[REDACTED]')
        .replace(/((?:^|[\s?&;,])(?:api_?key|access_token|id_token|refresh_token|key|token|auth|SAPISID|HSID|SSID|SID|APISID|__Secure-\w+)=)[^\s&;,"']+/gi, '$1[REDACTED]')
        .replace(/https?:\/\/drive\.google\.com\/[^\s"']+/gi, '[DRIVE_URL]')
        .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]')
        .replace(/[A-Za-z]:\\[^\s"']+/g, '[PATH]')
        .replace(/\/(?:Users|home)\/[^\s"']+/g, '[PATH]')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 240);

      const sanitizeStatusText = (raw) => String(raw || '')
        .replace(/^Uploading .+ to Drive\.\.\.$/i, 'Uploading attachment to Drive...')
        .slice(0, 120);

      const rs = Z.rpc?.state || null;
      const store = Z.db?.store || null;
      const prefs = store?.prefs || null;
      let accountSlot = '/u/0/';
      try {
        const p = typeof location !== 'undefined' ? String(location.pathname || '') : '';
        const m = p.match(/^\/u\/(\d+)\b/);
        if (m) accountSlot = `/u/${m[1]}/`;
        else {
          const u = String(rs?.accountInfo?.uIndex || '0').replace(/\D/g, '') || '0';
          accountSlot = `/u/${u}/`;
        }
      } catch (_) {}

      let chromeMajor = null;
      try {
        const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
        const m = ua.match(/Chrom(?:e|ium)\/(\d+)/i);
        if (m) chromeMajor = Number(m[1]);
      } catch (_) {}

      const extKeySet = new Set([
        ...Object.keys(FEATURE_TOGGLE_DEFAULTS),
        ...settingsExtensions.map((e) => e.key),
      ]);
      const enabledExtensions = Array.from(extKeySet).filter((k) => {
        try { return Z.isFeatureEnabled(k) === true; } catch (_) { return false; }
      });

      const msgs = Z.db?.getActiveMessages?.() || [];
      let activeTurns = 0;
      let hiddenTurns = 0;
      let lockedTurns = 0;
      let summaryTurns = 0;
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (!m) continue;
        if (m.hidden) hiddenTurns++;
        else activeTurns++;
        if (m.shielded) lockedTurns++;
        if (m.isCompactSummary) summaryTurns++;
      }

      let currentTokens = null;
      let currentTokensExact = false;
      try {
        if (typeof Z.tokens?.computeHeaderSummary === 'function') {
          const hs = Z.tokens.computeHeaderSummary();
          if (hs && typeof hs.totalSent === 'number') {
            currentTokens = hs.totalSent;
            currentTokensExact = Boolean(hs.exactAll);
          }
        } else if (typeof Z.tokens?.getChatListTokenInfo === 'function') {
          const ti = Z.tokens.getChatListTokenInfo(Z.db?.getActiveChat?.());
          if (ti && typeof ti.tokens === 'number') {
            currentTokens = ti.tokens;
            currentTokensExact = Boolean(ti.exact);
          }
        }
      } catch (_) {}

      const lastHttp = rs?._lastRpcHttpError || null;
      const httpErrSummary = lastHttp
        ? [lastHttp.status, lastHttp.endpoint, lastHttp.parsed?.message].filter(Boolean).join(' ')
        : '';
      const rawErr = rs?.errorText || httpErrSummary || '';
      return {
        meta: {
          version: Z.version,
          modules: Z.list().map((m) => m.id),
          enabledExtensions,
          accountSlot,
          chromeMajor,
          viewport: {
            width: typeof window !== 'undefined' ? (Number(window.innerWidth) || 0) : 0,
            height: typeof window !== 'undefined' ? (Number(window.innerHeight) || 0) : 0,
          },
        },
        rpcHooks: {
          ey: Boolean(rs?.ey),
          aa: Boolean(rs?.aa),
          fy: Boolean(rs?.fyCls),
          liveFy: Boolean(rs?.liveFy),
          reqCls: Boolean(rs?.reqCls),
          waaTokenFn: Boolean(rs?.waaTokenFn),
          zaFn: Boolean(rs?.zaFn),
          listModelsFn: Boolean(rs?.listModelsFn),
          gmDescFallback: Boolean(rs?.gmDesc),
          countTokensFn: Boolean(rs?.countTokensFn),
          genAccessTokenFn: Boolean(rs?.genAccessTokenFn),
        },
        rpcState: {
          modelsCount: Array.isArray(rs?.models) ? rs.models.length : 0,
          modelsFetched: Boolean(rs?.modelsFetched),
          waaReady: Boolean(rs?.waaReady),
          waaConfirmedWarm: Boolean(rs?.waaConfirmedWarm),
          lastWaaTokenLen: Number(rs?.lastWaaTokenLen) || 0,
          directCountTokensDisabled: Boolean(rs?.directCountTokensDisabled),
          statusTone: String(rs?.statusTone || ''),
          statusText: sanitizeStatusText(rs?.statusText || ''),
          lastError: sanitizeDiagError(rawErr),
        },
        runConfig: {
          modelId: String(prefs?.modelId || ''),
          modelMetaFound: Boolean(prefs?.modelId && Z.rpc?.getModelMeta?.(prefs.modelId)),
          thinkingLevel: prefs?.modelId ? (Z.rpc?.getEffectiveThinkingLevel?.(prefs.modelId) ?? null) : null,
          temp: prefs?.temperature ?? null,
          topP: prefs?.topP ?? null,
          maxOut: prefs?.maxOutputTokens ?? null,
          tools: {
            search: Boolean(prefs?.useGoogleSearch),
            url: Boolean(prefs?.useUrlContext),
            code: Boolean(prefs?.useCodeExecution),
          },
        },
        sessionStats: {
          activeTurns,
          hiddenTurns,
          lockedTurns,
          summaryTurns,
          currentTokens,
          currentTokensExact,
          localChatsCount: Array.isArray(store?.chats) ? store.chats.length : 0,
          promptsCount: Array.isArray(store?.prompts) ? store.prompts.length : 0,
        },
      };
    },

    confirm(opts = {}) {
      const {
        title = 'Confirmation',
        message = 'Are you sure?',
        confirmLabel = 'Confirm',
        cancelLabel = 'Cancel',
        danger = false,
      } = opts;
      return new Promise((resolve) => {
        const host = document.getElementById('__zero_portal') || document.getElementById('__zero_root') || document.body;
        if (!host) {
          resolve(false);
          return;
        }
        let settled = false;
        const finish = (val) => {
          if (settled) return;
          settled = true;
          document.removeEventListener('keydown', onKey, true);
          backdrop.remove();
          resolve(val);
        };
        const onKey = (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            finish(false);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            finish(true);
          }
        };
        const okBtn = h('button', {
          type: 'button',
          className: 'zs-pill-btn ' + (danger ? 'danger-solid' : 'primary'),
          textContent: confirmLabel,
          onClick: () => finish(true),
        });
        const cancelBtn = h('button', {
          type: 'button',
          className: 'zs-pill-btn',
          textContent: cancelLabel,
          onClick: () => finish(false),
        });
        const box = h('div', {
          className: 'zs-confirm-box',
          onClick: (e) => e.stopPropagation(),
        },
          h('div', { className: 'zs-confirm-title', textContent: title }),
          h('div', { className: 'zs-confirm-msg', textContent: message }),
          h('div', { className: 'zs-confirm-actions' }, cancelBtn, okBtn)
        );
        const backdrop = h('div', {
          className: 'zs-confirm-backdrop',
          onClick: () => finish(false),
        }, box);
        document.addEventListener('keydown', onKey, true);
        host.appendChild(backdrop);
        requestAnimationFrame(() => okBtn.focus());
      });
    },
  };

  const compactLinks = {
    getLiveSummaryIds(msgs) {
      const live = new Set();
      if (!Array.isArray(msgs)) return live;
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (m && m.isCompactSummary && m.id) live.add(m.id);
      }
      return live;
    },
    isCompactedIntoLiveSummary(m, liveSummaryIds) {
      if (!m || !m.compactedIntoId || m.compactedIntoId === m.id) return false;
      return Boolean(liveSummaryIds && liveSummaryIds.has(m.compactedIntoId));
    },
    syncSummaryCounts(msgs) {
      if (!Array.isArray(msgs)) return;
      const linkedBySummary = new Map();
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (!m || !m.compactedIntoId || m.compactedIntoId === m.id || !m.id) continue;
        let arr = linkedBySummary.get(m.compactedIntoId);
        if (!arr) {
          arr = [];
          linkedBySummary.set(m.compactedIntoId, arr);
        }
        arr.push(m.id);
      }
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (!m || !m.isCompactSummary || !m.id) continue;
        if (!m.compactMeta || typeof m.compactMeta !== 'object' || Array.isArray(m.compactMeta)) continue;
        const linked = linkedBySummary.get(m.id) || [];
        if (m.compactMeta.fromChatId && linked.length === 0) continue;
        if (Array.isArray(m.compactMeta.compactedIds) || linked.length > 0) {
          m.compactMeta.compactedIds = linked;
          m.compactMeta.compactedCount = linked.length;
        }
      }
    },
    healOrphanedCompactedRefs(msgs) {
      if (!Array.isArray(msgs)) return { changed: false, healedCount: 0 };
      const liveSummaryIds = compactLinks.getLiveSummaryIds(msgs);
      let healedCount = 0;
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (!m || !m.compactedIntoId) continue;
        if (m.compactedIntoId !== m.id && liveSummaryIds.has(m.compactedIntoId)) continue;
        if (m.preCompactHidden === true) m.hidden = true;
        else delete m.hidden;
        delete m.compactedIntoId;
        delete m.preCompactHidden;
        healedCount++;
      }
      compactLinks.syncSummaryCounts(msgs);
      return { changed: healedCount > 0, healedCount };
    },
    detachCompactedSource(m, msgs) {
      if (!m || !m.compactedIntoId) return false;
      delete m.compactedIntoId;
      delete m.preCompactHidden;
      if (Array.isArray(msgs)) compactLinks.syncSummaryCounts(msgs);
      return true;
    },
    restoreCompactedGroup(msgs, summaryId) {
      if (!Array.isArray(msgs) || !summaryId) return { restoredCount: 0, removedSummary: false };
      const sIdx = msgs.findIndex((x) => x && x.id === summaryId && x.isCompactSummary);
      if (sIdx < 0) return { restoredCount: 0, removedSummary: false };
      msgs.splice(sIdx, 1);
      const { healedCount } = compactLinks.healOrphanedCompactedRefs(msgs);
      return { restoredCount: healedCount, removedSummary: true };
    },
    remapCompactionLinks(clonedMsgs, oldIds) {
      if (!Array.isArray(clonedMsgs)) return clonedMsgs;
      const idMap = new Map();
      const presentIds = new Set();
      for (let i = 0; i < clonedMsgs.length; i++) {
        const m = clonedMsgs[i];
        if (!m) continue;
        if (m.id) presentIds.add(m.id);
        const oldId = Array.isArray(oldIds) ? oldIds[i] : '';
        if (oldId && m.id) idMap.set(oldId, m.id);
      }
      for (let i = 0; i < clonedMsgs.length; i++) {
        const m = clonedMsgs[i];
        if (!m) continue;
        if (m.compactedIntoId) {
          const mapped = idMap.get(m.compactedIntoId);
          if (mapped && mapped !== m.id && presentIds.has(mapped)) {
            m.compactedIntoId = mapped;
          } else {
            if (m.preCompactHidden === true) m.hidden = true;
            else delete m.hidden;
            delete m.compactedIntoId;
            delete m.preCompactHidden;
          }
        }
        if (m.isCompactSummary && m.compactMeta && typeof m.compactMeta === 'object' && !Array.isArray(m.compactMeta)) {
          m.compactMeta = JSON.parse(JSON.stringify(m.compactMeta));
          if (Array.isArray(m.compactMeta.compactedIds) && m.compactMeta.compactedIds.length) {
            const remappedIds = [];
            for (let k = 0; k < m.compactMeta.compactedIds.length; k++) {
              const nm = idMap.get(m.compactMeta.compactedIds[k]);
              if (nm && presentIds.has(nm) && !remappedIds.includes(nm)) remappedIds.push(nm);
            }
            m.compactMeta.compactedIds = remappedIds;
            m.compactMeta.compactedCount = remappedIds.length;
          }
        }
      }
      compactLinks.healOrphanedCompactedRefs(clonedMsgs);
      return clonedMsgs;
    },
  };
  Z.compactLinks = compactLinks;

  Z.registerModule(MODULE_ID, { name: 'Core Event Bus & DOM Utils' });
  window.__aisZero = Z;
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 00_core.js <<<<<<<<<<<<<<<<<<<<


