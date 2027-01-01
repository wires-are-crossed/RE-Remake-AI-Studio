// >>>>>>>>>>>>>>>>>>>> MODULE: 03_rpc_engine.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 03: ZERO-SITE RPC ENGINE (Ey + AA + WAA warmup + Google DOM wipe) === */
(() => {
  'use strict';

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('03_rpc_engine', { name: 'Google AI Studio Direct RPC' })) return;

  const { uid } = Z.dom;

  const state = {
    ns: null,
    ey: null,
    aa: null,
    eyProp: 'F',
    urlProp: 'H',
    baseUrl: 'https://alkalimakersuite-pa.clients6.google.com',
    fyCls: null,
    reqCls: null,
    waaTokenFn: null,
    waaKey: '',
    zaFn: null,
    aaCls: null,
    listModelsFn: null,
    listModelsKey: '',
    lmReqCls: null,
    qmFn: null,
    modelProtoCls: null,
    modelProtos: new Map(),
    countTokensFn: null,
    ctClientProp: '',
    ctTypeKey: '',
    ctDriveKey: '',
    ctImgInlineKey: '',
    ctFileInlineKey: '',
    ctAudInlineKey: '',
    ctBytesKey: '',
    ctDriveKeySet: false,
    genAccessTokenFn: null,
    genAccessTokenReqFn: null,
    driveToken: '',
    driveTokenExpTs: 0,
    accountInfo: null,
    modelsFetched: false,
    liveFy: null,
    models: [],
    waaReady: false,
    siteWiped: false,
    warmupTimer: null,
    warmupBaseLen: 0,
    warmupDelta: 0,
    warmupHiddenPaused: false,
    warmupHiddenPauseMs: 5000,
    warmupHiddenCapMs: 25000,
    warmupVisibleTimeoutMs: 8500,
    warmupHiddenPollMs: 1500,
    warmupVisiblePollMs: 350,
    lastWaaTokenLen: 0,
    waaConfirmedWarm: false,
    seenTrustedInput: false,
    _lastRpcHttpError: null,
    dyKey: '',
    dyFn: null,
    gmDesc: null,
    capturedRpcMeta: Object.create(null),
    sniffedApiKeys: [],
    directCountTokensDisabled: false,
    directCountTokensBadKeys: new Set(),
    modelsInFlight: false,
    modelsRetryCount: 0,
    modelsNextRetryTs: 0,
    lastRawModelsPayload: null,
    probeNextRetryTs: 0,
    probeFailCount: 0,
    thinkingOffUnsupportedModels: new Set(),
    streamStallTimeoutMs: 240000,
    activeStreams: new Map(), // chatId -> { stream, modelMsg, cancelled }
    unreadReadyChats: new Set(),
    isGenerating: false,
    statusText: 'Connecting RPC...',
    statusTone: 'wait',
    errorText: '',
  };

  const STREAM_STALL_TIMEOUT_MS = 240000;
  let hookScanTimer = null;
  let modelsRetryTimer = null;
  let waaWakeCleanup = null;
  let waaMonitorRunId = 0;
  let lastNsLen = 0;

  function unwrapVal(x) {
    if (Array.isArray(x)) return x;
    if (x && typeof x === 'object') return Object.values(x).find(Array.isArray) || null;
    return null;
  }

  function escRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function sliceSwitchCase(src, label) {
    const marker = `case "${label}":`;
    const idx = src.indexOf(marker);
    if (idx < 0) return '';
    const start = idx + marker.length;
    const rest = src.slice(start);
    const nextCase = rest.search(/\bcase\s+"|\bdefault\s*:/);
    return nextCase >= 0 ? rest.slice(0, nextCase) : rest;
  }

  function findFyRpcMethod(endpointSuffix) {
    const proto = state.fyCls?.prototype || (state.liveFy && Object.getPrototypeOf(state.liveFy));
    if (!proto) return null;
    const needle = `MakerSuiteService/${endpointSuffix}`;
    for (const pm of Object.getOwnPropertyNames(proto)) {
      if (pm === 'constructor') continue;
      try {
        const fn = proto[pm];
        const orig = (typeof fn === 'function' && (fn.__zeroOrig || fn.__aisZeroOrigFn || fn)) || null;
        if (typeof orig === 'function' && Function.prototype.toString.call(orig).includes(needle)) {
          return { name: pm, fn };
        }
      } catch (_) {}
    }
    return null;
  }

  function getAaReadyPromise(aa) {
    if (!aa) return null;
    if (aa.J && typeof aa.J.then === 'function') return aa.J;
    return Object.values(aa).find(v => v && typeof v.then === 'function') || null;
  }

  function findNsKey(ns, target) {
    if (!ns || !target) return '';
    const keys = Object.keys(ns);
    for (let i = 0; i < keys.length; i++) {
      if (ns[keys[i]] === target) return keys[i];
    }
    return '';
  }

  function scanNs(ns) {
    if (!ns || typeof ns !== 'object') return;
    state.ns = ns;
    const keys = Object.keys(ns);
    if (keys.length === lastNsLen && state.ey && state.aa && state.fyCls && state.reqCls &&
        state.waaTokenFn && state.zaFn && state.listModelsFn && state.lmReqCls &&
        state.countTokensFn && state.ctClientProp && state.ctTypeKey &&
        state.ctDriveKeySet &&
        state.qmFn && state.modelProtoCls) {
      return;
    }
    lastNsLen = keys.length;

    const extractInlinePair = (seg) => {
      if (!seg) return [];
      const out = [];
      const re1 = /\([\w$]+\s*=\s*[\w$]+\.([\w$]+)\)\s*==\s*null\s*\?\s*[^:]+\s*:\s*[\w$]+\.([\w$]+)\)/g;
      const re2 = /\(([\w$]+)\s*=\s*[\w$]+\.([\w$]+)\)\s*!=\s*null\s*&&\s*\1\.([\w$]+)/g;
      for (const m of seg.matchAll(re1)) out.push([m[1], m[2]]);
      if (!out.length) {
        for (const m of seg.matchAll(re2)) out.push([m[2], m[3]]);
      }
      return out;
    };

    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const fn = ns[k];
      if (typeof fn !== 'function') continue;
      let s = '';
      try { s = Function.prototype.toString.call(fn); } catch (_) { continue; }

      if (!state.waaTokenFn && s.includes('.snapshot({') && s.length < 350) {
        state.waaTokenFn = fn;
        state.waaKey = k;
      }
      if (!state.listModelsFn && s.includes('MakerSuiteService/ListModels')) {
        state.listModelsFn = fn;
        state.listModelsKey = k;
      }
      if ((!state.countTokensFn || !state.ctClientProp || !state.ctTypeKey) && s.length < 900 && s.includes('.setModel(') && s.includes('"youtube"') && s.includes('thought')) {
        state.countTokensFn = fn;
        const mCli = s.match(/yield\s+[\w$]+\([\w$]+\.([\w$]+)\s*,/);
        if (mCli) state.ctClientProp = mCli[1];
        const mType = s.match(/\.has\([\w$]+\.([\w$]+)\)/);
        if (mType) state.ctTypeKey = mType[1];
      }
      if (!state.ctDriveKeySet && s.includes('case "image":') && s.includes('case "file":') && s.includes('.setText(')) {
        if (!state.ctTypeKey) {
          const mSwType = s.match(/switch\([\w$]+\.([\w$]+)\)\{case\s+"/);
          if (mSwType) state.ctTypeKey = mSwType[1];
        }
        const imgSeg = sliceSwitchCase(s, 'image');
        const fileSeg = sliceSwitchCase(s, 'file');
        const audSeg = sliceSwitchCase(s, 'audio');

        let gotImgInline = false;
        for (const [objK, valK] of extractInlinePair(imgSeg)) {
          if (valK === 'id') {
            state.ctDriveKey = objK;
          } else if (!gotImgInline) {
            state.ctImgInlineKey = objK;
            state.ctBytesKey = valK;
            gotImgInline = true;
          }
        }
        for (const [objK, valK] of extractInlinePair(fileSeg)) {
          if (valK === 'id') {
            state.ctDriveKey = state.ctDriveKey || objK;
          } else if (objK !== state.ctDriveKey) {
            state.ctFileInlineKey = objK;
            if (!state.ctBytesKey) state.ctBytesKey = valK;
            break;
          }
        }
        for (const [objK, valK] of extractInlinePair(audSeg)) {
          if (valK === 'id') {
            state.ctDriveKey = state.ctDriveKey || objK;
          } else if (objK !== state.ctDriveKey) {
            state.ctAudInlineKey = objK;
            if (!state.ctBytesKey) state.ctBytesKey = valK;
            break;
          }
        }
        if (state.ctDriveKey && state.ctImgInlineKey && state.ctFileInlineKey && state.ctBytesKey) {
          state.ctDriveKeySet = true;
        }
      }
      if (!state.genAccessTokenFn && s.includes('MakerSuiteService/GenerateAccessToken')) {
        state.genAccessTokenFn = fn;
      }
      if (!state.genAccessTokenReqFn && s.length < 180 && s.includes('"users/me"')) {
        state.genAccessTokenReqFn = fn;
      }
      if (state.listModelsKey && (!state.qmFn || !state.modelProtoCls) && s.includes(state.listModelsKey + '(') && fn.prototype) {
        for (const pm of Object.getOwnPropertyNames(fn.prototype)) {
          if (pm === 'constructor') continue;
          let ms = '';
          try { ms = typeof fn.prototype[pm] === 'function' ? Function.prototype.toString.call(fn.prototype[pm]) : ''; } catch (_) {}
          const mq = ms.match(/(?:_\.)?([\w$]+)\([^,]+,\s*(?:_\.)?([\w$]+),\s*1\)/);
          if (mq && typeof ns[mq[1]] === 'function' && typeof ns[mq[2]] === 'function') {
            state.qmFn = ns[mq[1]];
            state.modelProtoCls = ns[mq[2]];
            break;
          }
        }
      }
      if (!state.reqCls && fn.prototype && typeof fn.prototype.setModel === 'function' &&
          typeof fn.prototype.setApiKey === 'function' && typeof fn.prototype.getModel === 'function' &&
          typeof fn.prototype.setPrompt !== 'function') {
        state.reqCls = fn;
      }
      if (!state.fyCls && fn.prototype && typeof fn.prototype.generateContent === 'function' && typeof fn.prototype.getModel === 'function') {
        try {
          const rawGc = fn.prototype.generateContent.__zeroOrig || fn.prototype.generateContent;
          const gcSrc = String(rawGc);
          if (gcSrc.includes('/GenerateContent')) {
            state.fyCls = fn;
            const gmGc = gcSrc.match(/this\.([\w$]+)\.serverStreaming\(\s*this\.([\w$]+)\s*\+/);
            if (gmGc) {
              state.eyProp = gmGc[1];
              state.urlProp = gmGc[2];
            }
          }
        } catch (_) {}
      }
      if (fn.prototype && typeof fn.prototype.getModel === 'function' && typeof fn.prototype.generateContent === 'function') {
        let gm = '';
        try { gm = String(fn.prototype.getModel.__zeroOrig || fn.prototype.getModel); } catch (_) {}
        const m = gm.match(/return\s+_\.([\w$]+)\(this\.([\w$]+),\s*this\.([\w$]+)\s*\+/);
        if (m && typeof ns[m[1]] === 'function' && !ns[m[1]].__zeroDy) {
          const dyKey = m[1];
          const dyFn = ns[dyKey].__zeroOrig || ns[dyKey];
          state.dyKey = dyKey;
          state.dyFn = dyFn;
          ns[dyKey] = function (ey, url, req, md, desc) {
            if (ey && typeof url === 'string' && url.includes('alkalimakersuite-pa') && !state.ey) {
              state.ey = ey;
              state.eyProp = m[2];
              state.urlProp = m[3];
              state.baseUrl = url.split('/$rpc/')[0].replace(/\/+$/, '');
              onTransportCaptured();
            }
            if (typeof url === 'string' && (url.includes('/GetModel') || url.includes('/ListModels'))) {
              const endpoint = url.includes('/ListModels') ? 'ListModels' : 'GetModel';
              const codec = desc ? resolveGmDescCodec(desc) : { deserializerFn: null };
              state.capturedRpcMeta[endpoint] = {
                url,
                reqCtor: desc?.requestType || req?.constructor || null,
                respParser: codec.deserializerFn || null,
              };
              if (endpoint === 'GetModel' && desc && !state.gmDesc) {
                state.gmDesc = desc;
              }
            }
            return dyFn.apply(this, arguments);
          };
          ns[dyKey].__zeroDy = true;
          ns[dyKey].__zeroOrig = dyFn;
        }
        if (typeof fn.prototype.generateContent === 'function' && !fn.prototype.generateContent.__zeroGcWrap) {
          const origGc = fn.prototype.generateContent.__zeroOrig || fn.prototype.generateContent;
          const wrappedGc = function () {
            const eyP = state.eyProp || 'F';
            const urlP = state.urlProp || 'H';
            if (this && this[eyP] && typeof this[urlP] === 'string' && this[urlP].includes('alkalimakersuite-pa') && !state.ey) {
              state.ey = this[eyP];
              state.eyProp = eyP;
              state.urlProp = urlP;
              state.baseUrl = this[urlP].split('/$rpc/')[0];
              onTransportCaptured();
            }
            return origGc.apply(this, arguments);
          };
          wrappedGc.__zeroGcWrap = true;
          wrappedGc.__zeroOrig = origGc;
          fn.prototype.generateContent = wrappedGc;
        }
      }
      if (fn.prototype && typeof fn.prototype.getMetadata === 'function' && typeof fn.prototype.initialize === 'function') {
        let ms = '';
        try { ms = String(fn.prototype.getMetadata.__zeroAaOrig || fn.prototype.getMetadata); } catch (_) {}
        if (ms.includes('X-Goog-Api-Key')) {
          if (!state.aaCls) state.aaCls = fn;
          if (!fn.prototype.initialize.__zeroAa) {
            const origInit = fn.prototype.initialize.__zeroAaOrig || fn.prototype.initialize;
            fn.prototype.initialize = function () {
              const first = !state.aa;
              state.aa = this;
              if (first) onTransportCaptured();
              return origInit.apply(this, arguments);
            };
            fn.prototype.initialize.__zeroAa = true;
            fn.prototype.initialize.__zeroAaOrig = origInit;
          }
          if (!fn.prototype.getMetadata.__zeroAaMeta) {
            const origMeta = fn.prototype.getMetadata.__zeroAaOrig || fn.prototype.getMetadata;
            fn.prototype.getMetadata = function () {
              if (!state.aa) {
                state.aa = this;
                onTransportCaptured();
              }
              return origMeta.apply(this, arguments);
            };
            fn.prototype.getMetadata.__zeroAaMeta = true;
            fn.prototype.getMetadata.__zeroAaOrig = origMeta;
          }
        }
      }
      if (!state.lmReqCls && state.listModelsKey && fn.prototype) {
        for (const pm of Object.getOwnPropertyNames(fn.prototype)) {
          if (pm === 'constructor') continue;
          let ms = '';
          try { ms = typeof fn.prototype[pm] === 'function' ? Function.prototype.toString.call(fn.prototype[pm]) : ''; } catch (_) {}
          if (ms.includes(state.listModelsKey + '(') || (ms.includes('ListModels') && /\.resolve\(\)[\s\S]{0,80}\.entries\(\)/.test(ms))) {
            const matchLm = ms.match(/new\s+(?:_\.)?([\w$]+)/);
            if (matchLm && ns[matchLm[1]]) {
              state.lmReqCls = ns[matchLm[1]];
              break;
            }
          }
        }
      }
    }

    if (!state.lmReqCls && state.listModelsKey) {
      const callStr = state.listModelsKey + '(';
      for (let i = 0; i < keys.length; i++) {
        const fn = ns[keys[i]];
        if (typeof fn !== 'function') continue;
        const scan = (src) => {
          if (!src || !src.includes(callStr)) return false;
          const m = src.match(/new\s+(?:_\.)?([\w$]+)/);
          if (m && ns[m[1]]) { state.lmReqCls = ns[m[1]]; return true; }
          return false;
        };
        let s = '';
        try { s = Function.prototype.toString.call(fn); } catch (_) {}
        if (scan(s)) break;
        if (fn.prototype) {
          for (const pm of Object.getOwnPropertyNames(fn.prototype)) {
            if (pm === 'constructor') continue;
            let ms = '';
            try { ms = typeof fn.prototype[pm] === 'function' ? Function.prototype.toString.call(fn.prototype[pm]) : ''; } catch (_) {}
            if (scan(ms)) break;
          }
        }
        if (state.lmReqCls) break;
      }
    }

    if (!state.zaFn && state.waaKey) {
      const rx = new RegExp('yield\\s+(?:_\\.)?([\\w$]+)\\([^)]+\\)[^;]*;[\\s\\S]{0,40}yield\\s+(?:_\\.)?' + escRe(state.waaKey) + '\\(');
      for (let i = 0; i < keys.length; i++) {
        const fn = ns[keys[i]];
        if (typeof fn !== 'function') continue;
        const tryMatch = (src) => {
          if (!src || !src.includes('.generateContent(') || !src.includes(state.waaKey)) return false;
          const m = src.match(rx);
          if (m && typeof ns[m[1]] === 'function') { state.zaFn = ns[m[1]]; state.zaKey = m[1]; return true; }
          return false;
        };
        let s = '';
        try { s = Function.prototype.toString.call(fn); } catch (_) {}
        if (tryMatch(s)) break;
        if (fn.prototype) {
          for (const pm of Object.getOwnPropertyNames(fn.prototype)) {
            if (pm === 'constructor') continue;
            let ms = '';
            try { ms = typeof fn.prototype[pm] === 'function' ? Function.prototype.toString.call(fn.prototype[pm]) : ''; } catch (_) {}
            if (tryMatch(ms)) break;
          }
        }
        if (state.zaFn) break;
      }
    }
    if (!state.zaFn) {
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const fn = ns[k];
        if (typeof fn !== 'function') continue;
        let s = '';
        try { s = Function.prototype.toString.call(fn); } catch (_) { continue; }
        if (s.length < 2200 && s.includes('.join(') && s.includes('.flatMap(') && !s.includes('getInteraction(')) {
          state.zaFn = fn;
          state.zaKey = k;
          break;
        }
      }
    }
    installFastChecksumWrappers(ns);
  }

  // ---------- Fast SHA-256 via WebCrypto (>256 KB, 4M chunking) ----------
  const FAST_HASH_THRESHOLD = 262144;
  const FAST_HASH_CHUNK = 4000000;
  let activeHashCap = null;
  let fastHashInstalled = false;

  async function computeFastSha256Hex(str) {
    if (!globalThis.crypto?.subtle?.digest) return null;
    const text = String(str ?? '');
    const len = text.length;
    let buf;
    if (len <= FAST_HASH_CHUNK) {
      buf = new TextEncoder().encode(text);
    } else {
      const parts = [];
      const encoder = new TextEncoder();
      let pos = 0;
      while (pos < len) {
        let end = Math.min(len, pos + FAST_HASH_CHUNK);
        if (end < len) {
          const code = text.charCodeAt(end - 1);
          if (code >= 0xD800 && code <= 0xDBFF) end++;
        }
        parts.push(encoder.encode(text.slice(pos, end)));
        pos = end;
        if (pos < len) {
          await new Promise((res) => {
            if (typeof MessageChannel === 'function') {
              const mc = new MessageChannel();
              mc.port1.onmessage = () => res();
              mc.port2.postMessage(null);
            } else {
              setTimeout(res, 0);
            }
          });
        }
      }
      buf = new Uint8Array(await new Blob(parts).arrayBuffer());
    }
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
    const u8 = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < u8.length; i++) hex += u8[i].toString(16).padStart(2, '0');
    return hex;
  }

  function installFastChecksumWrappers(ns) {
    if (!ns || typeof ns !== 'object') return false;
    if (fastHashInstalled && (!state.zaKey || ns[state.zaKey]?.__aisZeroFastHash)) return true;

    let jbKey = null;
    const targetKeys = [];
    for (const k of Object.keys(ns)) {
      let cur;
      try { cur = ns[k]; } catch (_) { continue; }
      if (typeof cur !== 'function') continue;
      const orig = cur.__aisZeroOrigFn || cur;
      let s = '';
      try { s = Function.prototype.toString.call(orig); } catch (_) { continue; }
      if (s.length > 2200) continue;
      const isVb = s.includes('.join(') && s.includes('.flatMap(') && /\.map\((?:_\.)?[\w$]+\)/.test(s);
      const isQvb = s.includes('.join(') && s.includes('getInteraction()') && s.includes('.flatMap(');
      if (isVb || isQvb) {
        const m = s.match(/return\s+(?:_\.)?([\w$]+)\([^)]*\.join\(/);
        if (m) {
          jbKey = m[1];
          targetKeys.push(k);
        }
      }
    }
    if (!jbKey || !targetKeys.length || typeof ns[jbKey] !== 'function') return false;

    const origJb = ns[jbKey].__aisZeroOrig || ns[jbKey];
    if (!ns[jbKey].__aisZeroFastHash) {
      const hookedJb = function (inputStr) {
        if (activeHashCap && typeof inputStr === 'string' && inputStr.length > FAST_HASH_THRESHOLD) {
          activeHashCap.str = inputStr;
          return '';
        }
        return origJb.apply(this, arguments);
      };
      hookedJb.__aisZeroFastHash = true;
      hookedJb.__aisZeroOrig = origJb;
      ns[jbKey] = hookedJb;
    }

    for (const tk of targetKeys) {
      const curFn = ns[tk];
      if (typeof curFn !== 'function') continue;
      const origFn = curFn.__aisZeroOrigFn || curFn;
      const wrapped = async function () {
        const cap = { str: null };
        const prev = activeHashCap;
        activeHashCap = cap;
        let p;
        try {
          p = origFn.apply(this, arguments);
        } finally {
          activeHashCap = prev;
        }
        if (cap.str !== null) {
          const s = cap.str;
          cap.str = null;
          try {
            const hex = await computeFastSha256Hex(s);
            if (hex) return hex;
          } catch (_) {}
          return origJb(s);
        }
        return await p;
      };
      wrapped.__aisZeroFastHash = true;
      wrapped.__aisZeroOrigFn = origFn;
      ns[tk] = wrapped;
      if (state.zaKey === tk || state.zaFn === curFn || state.zaFn === origFn) {
        state.zaKey = tk;
        state.zaFn = wrapped;
      }
    }
    fastHashInstalled = true;
    state.fastHashInfo = `${jbKey}:${targetKeys.join(',')}`;
    return true;
  }

  function installNsTrap() {
    const cache = window.__aisZeroRpcCache || (window.__aisZeroRpcCache = {});
    const tryRestoreCache = () => {
      if (cache.ey && !state.ey) {
        state.ey = cache.ey;
        state.eyProp = cache.eyProp || state.eyProp;
        state.urlProp = cache.urlProp || state.urlProp;
        state.baseUrl = cache.baseUrl || state.baseUrl;
      }
      if (cache.aa && !state.aa) state.aa = cache.aa;
      if (state.ey && state.aa) onTransportCaptured();
    };
    const existing = window.default_MakerSuite || window.__ais?.getNs?.();
    if (existing) scanNs(existing);
    tryRestoreCache();
    try {
      const desc = Object.getOwnPropertyDescriptor(window, 'default_MakerSuite');
      if (!desc || desc.configurable !== false) {
        let cur = existing || undefined;
        Object.defineProperty(window, 'default_MakerSuite', {
          configurable: true,
          enumerable: true,
          get() { if (cur) scanNs(cur); return cur; },
          set(v) { cur = v; if (cur) scanNs(cur); },
        });
      }
    } catch (_) {}

    hookScanTimer = setInterval(() => {
      const ns = window.default_MakerSuite || window.__ais?.getNs?.();
      if (ns) scanNs(ns);
      tryRestoreCache();
      recoverLiveInstancesFromAngular();
      const nowMs = Date.now();
      const needFallback = !state.listModelsFn || !state.lmReqCls || !state.qmFn || !state.modelProtoCls;
      if (state.liveFy && needFallback && nowMs >= state.probeNextRetryTs) {
        if (!ensureListModelsFallback()) {
          state.probeFailCount++;
          const probeDelay = Math.min(10000, 500 * Math.pow(2, Math.min(4, state.probeFailCount - 1)));
          state.probeNextRetryTs = nowMs + probeDelay;
        } else {
          state.probeFailCount = 0;
        }
      }
      if (state.lastRawModelsPayload && state.modelProtos.size === 0 && state.qmFn && state.modelProtoCls) {
        hydrateModelProtos();
      }
      if (state.liveFy && !state.modelsFetched && !state.modelsInFlight && nowMs >= state.modelsNextRetryTs) {
        if (state.listModelsFn && state.lmReqCls) {
          fetchModels();
        }
      }
      if (state.ey && state.aa && state.fyCls && state.reqCls && state.waaTokenFn && state.zaFn &&
          state.listModelsFn && state.lmReqCls && state.modelsFetched &&
          state.countTokensFn && state.ctClientProp && state.ctTypeKey &&
          state.ctDriveKeySet &&
          state.qmFn && state.modelProtoCls &&
          (!state.lastRawModelsPayload || state.modelProtos.size > 0)) {
        clearInterval(hookScanTimer);
        hookScanTimer = null;
      }
    }, 50);
  }

  function clearModelsRetryTimer() {
    if (modelsRetryTimer) {
      clearTimeout(modelsRetryTimer);
      modelsRetryTimer = null;
    }
  }

  function cleanupWaaWarmupMonitor() {
    waaMonitorRunId++;
    if (state.warmupTimer) {
      clearTimeout(state.warmupTimer);
      state.warmupTimer = null;
    }
    if (typeof waaWakeCleanup === 'function') {
      const fn = waaWakeCleanup;
      waaWakeCleanup = null;
      try { fn(); } catch (_) {}
    }
    state.warmupHiddenPaused = false;
  }

  function stopHookScanTimer() {
    if (hookScanTimer) {
      clearInterval(hookScanTimer);
      hookScanTimer = null;
    }
    clearModelsRetryTimer();
    cleanupWaaWarmupMonitor();
  }

  let lastNgRecoverTs = 0;
  function recoverLiveInstancesFromAngular() {
    if ((state.aa && state.ey) || state.siteWiped) return false;
    if (!state.aaCls && !state.fyCls) return false;
    const now = performance.now();
    if (now - lastNgRecoverTs < 200) return false;
    lastNgRecoverTs = now;

    const queue = [];
    try {
      if (typeof window.getAllAngularTestabilities === 'function') {
        const ts = window.getAllAngularTestabilities();
        if (Array.isArray(ts)) queue.push(...ts);
      }
    } catch (_) {}
    if (!queue.length) return false;

    const seen = new WeakSet();
    let head = 0;
    let visits = 0;
    let foundNew = false;
    while (head < queue.length && visits < 8000 && (!state.aa || !state.ey)) {
      const o = queue[head++];
      if (!o || typeof o !== 'object' || seen.has(o)) continue;
      seen.add(o);
      visits++;

      if (!state.aa && state.aaCls && (o instanceof state.aaCls)) {
        state.aa = o;
        foundNew = true;
      }
      if (!state.ey && state.fyCls && (o instanceof state.fyCls)) {
        const eyP = state.eyProp || 'F';
        const urlP = state.urlProp || 'H';
        if (o[eyP] && typeof o[urlP] === 'string' && o[urlP].includes('alkalimakersuite-pa')) {
          state.ey = o[eyP];
          state.eyProp = eyP;
          state.urlProp = urlP;
          state.baseUrl = o[urlP].split('/$rpc/')[0];
          foundNew = true;
        }
      }

      if (Array.isArray(o)) {
        for (let i = 0; i < o.length; i++) {
          const v = o[i];
          if (v && typeof v === 'object' && !(v instanceof Node) && !seen.has(v)) queue.push(v);
        }
        continue;
      }
      if (o instanceof Map || o instanceof Set) {
        for (const v of o.values()) {
          if (v && typeof v === 'object' && !(v instanceof Node) && !seen.has(v)) queue.push(v);
        }
        continue;
      }
      let keys;
      try { keys = Object.keys(o); } catch (_) { continue; }
      for (let i = 0; i < keys.length && i < 140; i++) {
        const k = keys[i];
        if (k === 'window' || k === 'self' || k === 'parent' || k === 'top' || k === 'document' || k === 'ownerDocument') continue;
        let v;
        try { v = o[k]; } catch (_) { continue; }
        if (v && typeof v === 'object' && !(v instanceof Node) && !seen.has(v)) queue.push(v);
      }
    }

    if (foundNew && state.ey && state.aa) {
      onTransportCaptured();
    }
    return foundNew;
  }

  function buildLiveFy() {
    if (state.liveFy) return state.liveFy;
    if (!state.fyCls || !state.ey) return null;
    const cache = window.__aisZeroRpcCache || (window.__aisZeroRpcCache = {});
    cache.ey = state.ey;
    cache.eyProp = state.eyProp;
    cache.urlProp = state.urlProp;
    cache.baseUrl = state.baseUrl;
    if (state.aa) cache.aa = state.aa;
    const fy = Object.create(state.fyCls.prototype);
    fy[state.eyProp] = state.ey;
    fy[state.urlProp] = state.baseUrl;
    state.liveFy = fy;
    return fy;
  }

  let transportTriggered = false;
  function onTransportCaptured() {
    if (transportTriggered || !state.ey || !state.aa) return;
    const ns = window.default_MakerSuite || window.__ais?.getNs?.();
    if (ns) scanNs(ns);
    if (!state.fyCls || !state.reqCls || !state.waaTokenFn || !state.zaFn) {
      setTimeout(onTransportCaptured, 80);
      return;
    }
    transportTriggered = true;
    buildLiveFy();
    fetchModels();
    startWaaWarmupMonitor();
  }

  const THINKING_LEVEL_LABELS = {
    6: 'None',
    4: 'Minimal',
    1: 'Low',
    2: 'Medium',
    3: 'High',
    5: 'Extra High',
    7: 'Extra High (XHIGH)',
  };

  function getModelMeta(modelId) {
    const id = modelId || Z.db?.store?.prefs?.modelId;
    return state.models.find(m => m.id === id) || null;
  }

  function getModelDisplayName(modelId) {
    const meta = getModelMeta(modelId);
    if (meta && meta.name) return meta.name;
    return String(modelId || 'Model').replace(/^models\//, '');
  }

  function normalizeThinkingLevelForModel(modelId, level) {
    if (level === null || level === undefined || level === '') return level;
    const n = Number(level);
    if (!Number.isFinite(n)) return level;
    const meta = getModelMeta(modelId);
    const rawAllowed = Array.isArray(meta?.thinkingLevels)
      ? meta.thinkingLevels.map(Number).filter(Number.isFinite)
      : [];
    if (rawAllowed.length) {
      if (rawAllowed.includes(n)) return n;
      if (n === 7 && rawAllowed.includes(5)) return 5;
      if (n === 5 && rawAllowed.includes(7)) return 7;
    }
    return n;
  }

  function getEffectiveThinkingLevel(modelId) {
    const prefs = Z.db?.store?.prefs;
    const meta = getModelMeta(modelId);
    const allowed = Array.isArray(meta?.thinkingLevels)
      ? meta.thinkingLevels.map(level => normalizeThinkingLevelForModel(modelId, level)).filter(Number.isFinite)
      : [];
    const byModel = prefs?.thinkingLevelsByModel;
    const rawSaved = byModel && typeof byModel === 'object' ? byModel[modelId] : null;
    const saved = rawSaved == null ? null : normalizeThinkingLevelForModel(modelId, rawSaved);
    const preferred = prefs?.thinkingLevel == null ? null : normalizeThinkingLevelForModel(modelId, prefs.thinkingLevel);
    const defaultLevel = meta?.defaultThinkingLevel == null ? null : normalizeThinkingLevelForModel(modelId, meta.defaultThinkingLevel);
    const offBlocked = meta?.supportsThinkingOff === false || state.thinkingOffUnsupportedModels.has(modelId);
    const resolveFallback = (lvl) => {
      if (lvl === 6 && offBlocked) {
        if (allowed.includes(4)) return 4;
        const alt = allowed.find(x => x !== 6);
        return alt !== undefined ? alt : 4;
      }
      return lvl;
    };
    if (allowed.length) {
      if (saved != null && allowed.includes(saved)) return resolveFallback(saved);
      if (preferred != null && allowed.includes(preferred)) return resolveFallback(preferred);
      if (defaultLevel != null && allowed.includes(defaultLevel)) return resolveFallback(defaultLevel);
      return resolveFallback(allowed[0]);
    }
    return resolveFallback(saved ?? preferred ?? null);
  }

  function setThinkingLevelForModel(modelId, level) {
    const prefs = Z.db?.store?.prefs;
    if (!prefs) return;
    if (level === null || level === undefined || level === '') return;
    const normalized = normalizeThinkingLevelForModel(modelId, level);
    const num = Number(normalized);
    if (!Number.isFinite(num)) return;
    if (!prefs.thinkingLevelsByModel || typeof prefs.thinkingLevelsByModel !== 'object') {
      prefs.thinkingLevelsByModel = {};
    }
    prefs.thinkingLevelsByModel[modelId] = num;
    prefs.thinkingLevel = num;
    Z.db.markPrefsDirty(true);
  }

  function normalizeBaseUrl(base) {
    return String(base || state.baseUrl || 'https://alkalimakersuite-pa.clients6.google.com').replace(/\/+$/, '');
  }

  function normalizeListModelsName(rawName) {
    let name = String(rawName || '/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/GetModel').trim();
    if (!name.startsWith('/')) name = '/' + name;
    if (/\/GetModel$/i.test(name)) {
      name = name.replace(/\/GetModel$/i, '/ListModels');
    } else if (!/\/ListModels$/i.test(name)) {
      name = name.replace(/\/[^/]+$/, '') + '/ListModels';
    }
    return name;
  }

  function parseJsonWireRaw(raw) {
    if (typeof raw === 'string') {
      return JSON.parse(raw.replace(/^\)\]\}'\s*\n?/, ''));
    }
    if (raw instanceof ArrayBuffer) {
      return JSON.parse(new TextDecoder().decode(new Uint8Array(raw)).replace(/^\)\]\}'\s*\n?/, ''));
    }
    if (typeof Uint8Array !== 'undefined' && (raw instanceof Uint8Array || ArrayBuffer.isView(raw))) {
      return JSON.parse(new TextDecoder().decode(raw).replace(/^\)\]\}'\s*\n?/, ''));
    }
    return raw;
  }

  function resolveGmDescCodec(gmDesc) {
    let serializerFn = null;
    let deserializerFn = null;
    if (!gmDesc || typeof gmDesc !== 'object') {
      return { serializerFn, deserializerFn };
    }

    // 1. Inspect gmDesc.constructor source to map 4th (serializer) & 5th (deserializer) constructor args
    try {
      if (typeof gmDesc.constructor === 'function') {
        const ctorSrc = Function.prototype.toString.call(gmDesc.constructor);
        const paramMatch = ctorSrc.match(/\bconstructor\s*\(([^)]*)\)/) || ctorSrc.match(/^[^(]*\(([^)]*)\)/);
        if (paramMatch) {
          const params = paramMatch[1].split(',').map(p => p.trim()).filter(Boolean);
          if (params.length >= 5) {
            const serParam = escRe(params[3]);
            const desParam = escRe(params[4]);
            const serProp = ctorSrc.match(new RegExp('this\\.([\\w$]+)\\s*=\\s*' + serParam + '\\b'));
            const desProp = ctorSrc.match(new RegExp('this\\.([\\w$]+)\\s*=\\s*' + desParam + '\\b'));
            if (serProp && typeof gmDesc[serProp[1]] === 'function') serializerFn = gmDesc[serProp[1]];
            if (desProp && typeof gmDesc[desProp[1]] === 'function') deserializerFn = gmDesc[desProp[1]];
          }
        }
      }
    } catch (_) {}

    if (serializerFn && deserializerFn) {
      return { serializerFn, deserializerFn };
    }

    // 2. Fallback: inspect Object.values(gmDesc) excluding requestType / responseType
    const candidates = [];
    for (const v of Object.values(gmDesc)) {
      if (typeof v !== 'function') continue;
      if (v === gmDesc.requestType || v === gmDesc.responseType) continue;
      candidates.push(v);
    }

    for (const fn of candidates) {
      if (fn === serializerFn || fn === deserializerFn) continue;
      let src = '';
      try { src = Function.prototype.toString.call(fn); } catch (_) {}

      if (!serializerFn && (/\.serialize\s*\(/.test(src) || /serializeBinary|JSON\.stringify/.test(src))) {
        serializerFn = fn;
        continue;
      }
      if (!deserializerFn && (/deserialize|JSON\.parse|fromArray|fromObject/.test(src) || /\bnew\s+/.test(src))) {
        deserializerFn = fn;
      }
    }

    // 3. Behavioral probe fallback for minified wrappers without clear source keywords
    if (!serializerFn || !deserializerFn) {
      let dummyReq = { serialize: () => [] };
      try {
        if (typeof gmDesc.requestType === 'function') dummyReq = new gmDesc.requestType();
      } catch (_) {}
      for (const fn of candidates) {
        if (!serializerFn && fn !== deserializerFn) {
          try {
            const out = fn(dummyReq);
            if (Array.isArray(out) || typeof out === 'string' || (typeof Uint8Array !== 'undefined' && out instanceof Uint8Array)) {
              serializerFn = fn;
              continue;
            }
          } catch (_) {}
        }
        if (!deserializerFn && fn !== serializerFn) {
          try {
            const out = fn('[]');
            if (out && typeof out === 'object') {
              deserializerFn = fn;
            }
          } catch (_) {}
        }
      }
    }

    return { serializerFn, deserializerFn };
  }

  function ensureListModelsFallback() {
    if (state.listModelsFn && state.lmReqCls && state.modelProtoCls && state.qmFn) return true;
    const ns = state.ns || window.default_MakerSuite;
    const fy = state.liveFy;

    // 1. Check fyCls.prototype for a direct ListModels RPC method BEFORE synthesizing from GetModel
    const directLm = findFyRpcMethod('ListModels');
    if (directLm && typeof directLm.fn === 'function' && fy) {
      let directSrc = '';
      try {
        directSrc = Function.prototype.toString.call(directLm.fn.__zeroOrig || directLm.fn);
      } catch (_) {}
      if (!state.lmReqCls && ns) {
        const mReq = directSrc.match(/new\s+(?:_\.)?([\w$]+)/);
        if (mReq && typeof ns[mReq[1]] === 'function') {
          state.lmReqCls = ns[mReq[1]];
        }
      }
      if ((!state.qmFn || !state.modelProtoCls) && ns) {
        const mQm = directSrc.match(/(?:_\.)?([\w$]+)\([^,]+,\s*(?:_\.)?([\w$]+),\s*1\)/);
        if (mQm && typeof ns[mQm[1]] === 'function' && typeof ns[mQm[2]] === 'function') {
          state.qmFn = ns[mQm[1]];
          state.modelProtoCls = ns[mQm[2]];
        }
      }
      if (!state.listModelsFn) {
        state.listModelsFn = function (liveFy, req, md) {
          const target = liveFy || state.liveFy;
          const reqObj = req || (state.lmReqCls ? new state.lmReqCls() : { serialize: () => [] });
          return target[directLm.name](reqObj, md || {});
        };
      }
      if (!state.lmReqCls && state.gmDesc?.requestType) {
        state.lmReqCls = state.gmDesc.requestType;
      }
      if (state.listModelsFn && state.lmReqCls && state.modelProtoCls && state.qmFn) {
        return true;
      }
    }

    if (!ns || !fy || typeof fy.getModel !== 'function') {
      return Boolean(state.listModelsFn && state.lmReqCls);
    }
    let dyKey = state.dyKey;
    if (!dyKey) {
      try {
        const gm = String(fy.getModel.__zeroOrig || fy.getModel);
        const m = gm.match(/return\s+_\.([\w$]+)\(/);
        if (m) dyKey = m[1];
      } catch (_) {}
    }
    if (!dyKey || typeof ns[dyKey] !== 'function') {
      return Boolean(state.listModelsFn && state.lmReqCls);
    }
    const dyOrig = state.dyFn || ns[dyKey].__zeroOrig || ns[dyKey];
    state.dyKey = dyKey;
    state.dyFn = dyOrig;

    let gmDesc = state.gmDesc || null;
    if (!gmDesc) {
      const prev = ns[dyKey];
      ns[dyKey] = function (_ey, _url, _req, _md, d) {
        gmDesc = d;
        return Promise.resolve(null);
      };
      try {
        // Safe probe on transport-less dummy instance so no live RPC leaks
        const dummyFy = Object.create(Object.getPrototypeOf(fy));
        const probeRes = dummyFy.getModel(null, {});
        probeRes?.catch?.(() => {});
      } catch (_) {}
      finally {
        ns[dyKey] = prev;
      }
      if (gmDesc) state.gmDesc = gmDesc;
    }
    if (!gmDesc || typeof gmDesc.constructor !== 'function' || !gmDesc.requestType || !gmDesc.responseType) {
      return Boolean(state.listModelsFn && state.lmReqCls);
    }

    // Keep lmReqCls/modelProtoCls aligned with gmDesc without clobbering a direct ListModels method
    if (!state.modelProtoCls) state.modelProtoCls = gmDesc.responseType;

    const { serializerFn, deserializerFn } = resolveGmDescCodec(gmDesc);
    const lmName = normalizeListModelsName(gmDesc.name);
    const serFn = serializerFn || ((a) => a.serialize());

    if (!state.listModelsFn) {
      state.lmReqCls = gmDesc.requestType;
      const lmDesc = new gmDesc.constructor(
        lmName,
        gmDesc.requestType,
        Object,
        serFn,
        parseJsonWireRaw
      );
      state.listModelsFn = function (liveFy, req, md) {
        const target = liveFy || state.liveFy;
        const ey = target?.[state.eyProp] || state.ey;
        const base = normalizeBaseUrl(target?.[state.urlProp] || state.baseUrl);
        const safeReq = (req && req instanceof gmDesc.requestType) ? req : new gmDesc.requestType();
        return dyOrig(ey, base + '/$rpc' + lmName, safeReq, md || {}, lmDesc);
      };
    } else if (!state.lmReqCls) {
      state.lmReqCls = gmDesc.requestType;
    }

    if (!state.qmFn) {
      state.qmFn = function (resp, ProtoCls) {
        const root = unwrapVal(resp) || [];
        const list = unwrapVal(root[0]) || [];
        const targetCls = ProtoCls || gmDesc.responseType;
        const protos = [];
        for (const item of list) {
          if (item && targetCls && item instanceof targetCls) {
            protos.push(item);
            continue;
          }
          const a = unwrapVal(item);
          if (!Array.isArray(a)) continue;
          let p = null;
          if (typeof deserializerFn === 'function') {
            try {
              const cand = deserializerFn(JSON.stringify(a));
              if (cand && (typeof cand.getName === 'function' || (targetCls && cand instanceof targetCls))) p = cand;
            } catch (_) {}
            if (!p) {
              try {
                const cand = deserializerFn(a);
                if (cand && (typeof cand.getName === 'function' || (targetCls && cand instanceof targetCls))) p = cand;
              } catch (_) {}
            }
          }
          if (!p && targetCls) {
            try { p = new targetCls(a); } catch (_) {}
          }
          if (p) protos.push(p);
        }
        return protos;
      };
    }
    return true;
  }

  function decodeGrpcWebBase64Frames(rawText) {
    if (typeof rawText !== 'string' || !rawText.trim()) return [];
    const cleaned = rawText.replace(/\s+/g, '');
    if (!cleaned || !/^[A-Za-z0-9+/=]+$/.test(cleaned)) return [];

    // Support concatenated base64 chunks (where '=' padding appears mid-stream)
    const chunks = [];
    let start = 0;
    for (let i = 0; i < cleaned.length; i++) {
      if (cleaned[i] === '=' && i + 1 < cleaned.length && cleaned[i + 1] !== '=') {
        chunks.push(cleaned.slice(start, i + 1));
        start = i + 1;
      }
    }
    chunks.push(cleaned.slice(start));

    const byteChunks = [];
    let totalBytes = 0;
    for (const c of chunks) {
      if (!c) continue;
      let bin = '';
      try {
        bin = atob(c);
      } catch (_) {
        return [];
      }
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      byteChunks.push(arr);
      totalBytes += arr.length;
    }

    const bytes = new Uint8Array(totalBytes);
    let writeOff = 0;
    for (const bc of byteChunks) {
      bytes.set(bc, writeOff);
      writeOff += bc.length;
    }

    const frames = [];
    let offset = 0;
    const decoder = new TextDecoder();
    while (offset + 5 <= bytes.length) {
      const flag = bytes[offset];
      const len = (
        (bytes[offset + 1] << 24) |
        (bytes[offset + 2] << 16) |
        (bytes[offset + 3] << 8) |
        bytes[offset + 4]
      ) >>> 0;
      offset += 5;
      if (offset + len > bytes.length) break;
      const payload = bytes.slice(offset, offset + len);
      offset += len;
      if ((flag & 0x80) === 0) {
        const text = decoder.decode(payload).replace(/^\)\]\}'\s*\n?/, '').trim();
        if (text) {
          try {
            frames.push(JSON.parse(text));
          } catch (_) {}
        }
      }
    }
    return frames;
  }

  function decodeModelsNetworkPayload(raw) {
    let text = '';
    if (typeof raw === 'string') {
      text = raw;
    } else if (raw instanceof ArrayBuffer) {
      text = new TextDecoder().decode(new Uint8Array(raw));
    } else if (typeof Uint8Array !== 'undefined' && (raw instanceof Uint8Array || ArrayBuffer.isView(raw))) {
      text = new TextDecoder().decode(raw);
    } else if (raw && typeof raw === 'object') {
      return raw;
    }
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith(")]}'") || trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        return JSON.parse(trimmed.replace(/^\)\]\}'\s*\n?/, ''));
      } catch (_) {}
    }
    const frames = decodeGrpcWebBase64Frames(trimmed);
    if (frames.length === 1) return frames[0];
    if (frames.length > 1) return frames.find(f => Array.isArray(f) || Array.isArray(f?.models)) || frames[0];
    return null;
  }

  function filterParsedModels(rawList) {
    const outCandidates = [];
    for (const item of rawList || []) {
      const a = unwrapVal(item);
      if (!Array.isArray(a) || typeof a[0] !== 'string') continue;
      const methods = Array.isArray(a[7]) ? a[7] : [];
      if (!methods.includes('generateContent')) continue;

      const cats = Array.isArray(a[74]) ? a[74] : [];
      const thSpec = Array.isArray(a[71]) ? a[71] : null;
      const rawLevels = Array.isArray(thSpec?.[6]) ? thSpec[6].filter(x => typeof x === 'number') : [];
      const defLevel = typeof thSpec?.[5] === 'number' ? thSpec[5] : (rawLevels[0] ?? null);
      if (defLevel && rawLevels.length && !rawLevels.includes(defLevel)) rawLevels.push(defLevel);

      const isGeminiId = /^models\/gemini-/i.test(a[0]);
      const isGemmaId = /^models\/gemma-/i.test(a[0]);
      if (!isGeminiId && !isGemmaId) continue;
      if (/robotics|tts|transcribe|image|live|decision|embedding/i.test(a[0])) continue;

      const hasDisallowedCat = cats.some(c => c === 13 || c === 14 || c === 15 || c === 16 || c === 18 || c === 19);
      const strictPass = (isGemmaId || cats.includes(17)) && !hasDisallowedCat && a[27] !== 1;

      outCandidates.push({
        id: a[0],
        name: a[3] || a[0].replace(/^models\//, ''),
        defaultTemp: typeof a[8] === 'number' ? a[8] : 1,
        defaultTopP: typeof a[9] === 'number' ? a[9] : 0.95,
        inputTokenLimit: (typeof a[5] === 'number' && a[5] > 0) ? a[5] : 1048576,
        maxOutTokens: typeof a[6] === 'number' ? a[6] : 65536,
        thinkingLevels: rawLevels,
        defaultThinkingLevel: defLevel,
        supportsMediaRes: modelProtoHasCap(state.modelProtos.get(a[0]), 43) || modelProtoHasCap(a, 43),
        supportsThinkingOff: !state.thinkingOffUnsupportedModels.has(a[0]),
        _strictPass: strictPass,
      });
    }

    const strictGeminiCount = outCandidates.filter(m => m._strictPass && /^models\/gemini-/i.test(m.id)).length;
    const chosen = strictGeminiCount >= 2 ? outCandidates.filter(m => m._strictPass) : outCandidates;
    const out = chosen.map(({ _strictPass, ...rest }) => rest);
    return { out, strictGeminiCount, usedFallback: strictGeminiCount < 2 && outCandidates.length > 0 };
  }

  function hydrateModelProtos(resp = state.lastRawModelsPayload) {
    if (!resp || !state.qmFn || !state.modelProtoCls) return false;
    try {
      const protos = state.qmFn(resp, state.modelProtoCls, 1);
      if (Array.isArray(protos) && protos.length) {
        state.modelProtos.clear();
        for (const p of protos) {
          const nm = typeof p?.getName === 'function' ? p.getName() : (unwrapVal(p)?.[0] || '');
          if (typeof nm === 'string' && nm) state.modelProtos.set(nm, p);
        }
        if (state.modelProtos.size > 0 && Array.isArray(state.models) && state.models.length) {
          for (const m of state.models) {
            if (!m.supportsMediaRes) {
              const mp = state.modelProtos.get(m.id);
              if (mp && modelProtoHasCap(mp, 43)) m.supportsMediaRes = true;
            }
          }
        }
        return state.modelProtos.size > 0;
      }
    } catch (_) {}
    return false;
  }

  function ingestModelsPayload(resp) {
    if (!resp) return null;
    state.lastRawModelsPayload = resp;
    hydrateModelProtos(resp);

    let rawList = [];
    if (resp && typeof resp === 'object' && !Array.isArray(resp) && Array.isArray(resp.models)) {
      rawList = resp.models.map(m => {
        if (Array.isArray(m)) return m;
        const arr = [];
        arr[0] = m.name || m.id || '';
        arr[3] = m.displayName || '';
        arr[5] = m.inputTokenLimit;
        arr[6] = m.outputTokenLimit;
        arr[7] = m.supportedGenerationMethods || ['generateContent'];
        arr[8] = m.temperature;
        arr[9] = m.topP;
        return arr;
      });
    } else {
      const parsed = JSON.parse(JSON.stringify(resp));
      const rootArr = unwrapVal(parsed) || [];
      rawList = unwrapVal(rootArr[0]) || (Array.isArray(parsed) && Array.isArray(parsed[0]) && typeof parsed[0][0] === 'string' ? parsed : []);
    }

    const { out } = filterParsedModels(rawList);
    if (out.length) {
      state.models = out;
      state.modelsFetched = true;
      state.modelsRetryCount = 0;
      state.modelsNextRetryTs = 0;
      clearModelsRetryTimer();
      const prefs = Z.db?.store?.prefs;
      if (prefs && !out.some(m => m.id === prefs.modelId)) {
        const fallback = out.find(m => m.id === 'models/gemini-3.5-flash-lite')
          || out.find(m => /flash-lite|flash/i.test(m.id))
          || out[0];
        prefs.modelId = fallback.id;
        Z.db.markPrefsDirty(true);
      }
      Z.emit('models:loaded', out);
      Z.emit('rpc:status');
    }
    return out;
  }

  let directCountTokensProbeP = null;
  let directCountTokensProbedOk = false;

  function recordApiKeyCandidate(key) {
    const val = typeof key === 'string' ? key.trim() : '';
    if (!val || state.sniffedApiKeys.includes(val)) return;
    state.sniffedApiKeys.push(val);
    if (!state.directCountTokensBadKeys.has(val)) {
      state.directCountTokensDisabled = false;
      directCountTokensProbedOk = false;
    }
  }

  function extractApiKeyFromHeaders(headers) {
    if (!headers) return '';
    try {
      if (typeof headers.get === 'function') {
        return headers.get('x-goog-api-key') || headers.get('X-Goog-Api-Key') || '';
      }
      if (Array.isArray(headers)) {
        for (const pair of headers) {
          if (Array.isArray(pair) && String(pair[0]).toLowerCase() === 'x-goog-api-key') return String(pair[1] || '');
        }
      } else if (typeof headers === 'object') {
        for (const [k, v] of Object.entries(headers)) {
          if (k.toLowerCase() === 'x-goog-api-key') return String(v || '');
        }
      }
    } catch (_) {}
    return '';
  }

  function recordRpcHttpError(status, url, rawText) {
    try {
      const stNum = Number(status) || 0;
      if (stNum < 400) return;
      const cleanRaw = String(rawText || '').slice(0, 16000);
      const epMatch = String(url || '').match(/MakerSuiteService\/([A-Za-z0-9_]+)/);
      const endpoint = epMatch ? epMatch[1] : 'RPC';
      const prev = state._lastRpcHttpError;
      if (
        !cleanRaw.trim()
        && prev
        && prev.rawText
        && prev.rawText.trim()
        && prev.status === stNum
        && prev.endpoint === endpoint
        && (Date.now() - (Number(prev.ts) || 0)) < 3000
      ) {
        return;
      }
      if (
        prev
        && prev.endpoint === 'GenerateContent'
        && endpoint !== 'GenerateContent'
        && (Date.now() - (Number(prev.ts) || 0)) < 5000
      ) {
        return;
      }
      const parsed = parseRpcErrorPayload(cleanRaw, stNum);
      state._lastRpcHttpError = {
        ts: Date.now(),
        status: stNum,
        url: String(url || '').slice(0, 240),
        endpoint,
        rawText: cleanRaw,
        parsed,
      };
    } catch (_) {}
  }

  function handleRpcErrXhr(xhr, finalize = true) {
    if (!xhr || xhr.__aisZeroRpcErrHandled) return;
    try {
      const st = Number(xhr.status) || 0;
      if (st < 400) return;
      const rt = xhr.responseType || '';
      const u = xhr.__aisZeroRpcUrl || '';
      const prevLen = Number(xhr.__aisZeroRpcErrLen) || 0;
      const canUpdate = (raw) => {
        const s = String(raw || '');
        if (finalize) return s.length > 0 || prevLen === 0;
        return s.length > prevLen;
      };
      if (finalize) xhr.__aisZeroRpcErrHandled = true;
      if (rt === '' || rt === 'text') {
        const txt = String(xhr.responseText || '');
        if (canUpdate(txt)) {
          xhr.__aisZeroRpcErrLen = txt.length;
          recordRpcHttpError(st, u, txt);
        }
      } else if (finalize && rt === 'json') {
        const txt = xhr.response != null ? JSON.stringify(xhr.response) : '';
        xhr.__aisZeroRpcErrLen = txt.length;
        recordRpcHttpError(st, u, txt);
      } else if (finalize && rt === 'arraybuffer' && xhr.response) {
        const txt = new TextDecoder('utf-8').decode(xhr.response);
        xhr.__aisZeroRpcErrLen = txt.length;
        recordRpcHttpError(st, u, txt);
      } else if (finalize && rt === 'blob' && xhr.response && typeof xhr.response.text === 'function') {
        xhr.response.text().then((t) => {
          if (t || prevLen === 0) recordRpcHttpError(st, u, t);
        }).catch(() => {});
      } else if (finalize && prevLen === 0) {
        recordRpcHttpError(st, u, '');
      }
    } catch (_) {}
  }

  function installPassiveNetworkSniffer() {
    if (typeof window === 'undefined' || window.__aisZeroPassiveSniff) return;
    window.__aisZeroPassiveSniff = true;

    if (typeof window.fetch === 'function') {
      const origFetch = window.fetch;
      window.fetch = function (input, init) {
        try {
          const url = typeof input === 'string' ? input : (input?.url || '');
          const hdrKey = extractApiKeyFromHeaders(init?.headers) || extractApiKeyFromHeaders(input?.headers);
          if (hdrKey) recordApiKeyCandidate(hdrKey);
          const p = origFetch.apply(this, arguments);
          const isListModels = /List(?:Available)?Models\b/i.test(url);
          const isMsRpc = url.includes('MakerSuiteService/');
          if ((isListModels || isMsRpc) && p && typeof p.then === 'function') {
            p.then((res) => {
              try {
                if (res && typeof res.clone === 'function') {
                  if (isListModels && res.ok) {
                    res.clone().text().then((txt) => {
                      const decoded = decodeModelsNetworkPayload(txt);
                      if (decoded) ingestModelsPayload(decoded);
                    }).catch(() => {});
                  }
                  if (isMsRpc && !res.ok && res.status >= 400) {
                    res.clone().text().then((txt) => {
                      recordRpcHttpError(res.status, url, txt);
                    }).catch(() => {});
                  }
                }
              } catch (_) {}
              return res;
            }).catch(() => {});
          }
          return p;
        } catch (_) {
          return origFetch.apply(this, arguments);
        }
      };
    }

    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype) {
      const proto = XMLHttpRequest.prototype;
      const origOpen = proto.open;
      const origSetHeader = proto.setRequestHeader;
      const origSend = proto.send;
      const origAbort = proto.abort;

      if (typeof origOpen === 'function' && !origOpen.__aisZeroSniff) {
        proto.open = function (_method, url) {
          const u = String(url || '');
          this.__aisZeroUrl = u;
          this.__aisZeroIsMsRpc = u.includes('MakerSuiteService/');
          this.__aisZeroRpcUrl = u;
          this.__aisZeroRpcErrHandled = false;
          this.__aisZeroRpcErrLen = 0;
          return origOpen.apply(this, arguments);
        };
        proto.open.__aisZeroSniff = true;
      }
      if (typeof origSetHeader === 'function' && !origSetHeader.__aisZeroSniff) {
        proto.setRequestHeader = function (name, value) {
          if (String(name).toLowerCase() === 'x-goog-api-key') {
            recordApiKeyCandidate(value);
          }
          return origSetHeader.apply(this, arguments);
        };
        proto.setRequestHeader.__aisZeroSniff = true;
      }
      if (typeof origSend === 'function' && !origSend.__aisZeroSniff) {
        proto.send = function () {
          const url = this.__aisZeroUrl || '';
          if (/List(?:Available)?Models\b/i.test(url) && typeof this.addEventListener === 'function') {
            this.addEventListener('load', () => {
              try {
                const raw = (this.responseType === '' || this.responseType === 'text') ? this.responseText : this.response;
                const decoded = decodeModelsNetworkPayload(raw);
                if (decoded) ingestModelsPayload(decoded);
              } catch (_) {}
            }, { once: true });
          }
          if (this.__aisZeroIsMsRpc && typeof this.addEventListener === 'function') {
            if (!this.__aisZeroRpcListenersBound) {
              this.__aisZeroRpcListenersBound = true;
              this.addEventListener('readystatechange', () => {
                if (Number(this.status) < 400) return;
                if (this.readyState === 3) handleRpcErrXhr(this, false);
                else if (this.readyState === 4) handleRpcErrXhr(this, true);
              });
              this.addEventListener('progress', () => {
                if (Number(this.status) >= 400) handleRpcErrXhr(this, false);
              });
            }
            this.addEventListener('load', () => {
              if (Number(this.status) >= 400) handleRpcErrXhr(this, true);
            }, { once: true });
            this.addEventListener('loadend', () => {
              if (Number(this.status) >= 400) handleRpcErrXhr(this, true);
            }, { once: true });
          }
          return origSend.apply(this, arguments);
        };
        proto.send.__aisZeroSniff = true;
      }
      if (typeof origAbort === 'function' && !origAbort.__aisZeroSniff) {
        proto.abort = function () {
          try {
            if (this.__aisZeroIsMsRpc && Number(this.status) >= 400) {
              handleRpcErrXhr(this, true);
            }
          } catch (_) {}
          return origAbort.apply(this, arguments);
        };
        proto.abort.__aisZeroSniff = true;
      }
    }
  }

  function installTrustedInputTracker() {
    if (typeof document === 'undefined' || document.__aisZeroTrustedTrack) return;
    document.__aisZeroTrustedTrack = true;
    const onInput = (ev) => {
      if (ev && ev.isTrusted === true) state.seenTrustedInput = true;
    };
    for (const evt of ['keydown', 'pointerdown', 'mousedown', 'touchstart', 'input']) {
      try { document.addEventListener(evt, onInput, { capture: true, passive: true }); } catch (_) {}
    }
  }

  async function fetchModels() {
    if (state.modelsFetched || state.modelsInFlight) return;
    clearModelsRetryTimer();
    ensureListModelsFallback();
    if (!state.liveFy || !state.listModelsFn || !state.lmReqCls) return;
    state.modelsInFlight = true;
    state.modelsFetched = true;
    try {
      const resp = await state.listModelsFn(state.liveFy, new state.lmReqCls());
      const out = ingestModelsPayload(resp);
      if (!out || !out.length) {
        throw new Error('Empty model list');
      }
    } catch (e) {
      state.modelsFetched = false;
      state.errorText = 'ListModels: ' + String(e?.message || e);
      Z.emit('rpc:status');
      clearModelsRetryTimer();
      if (state.modelsRetryCount < 3) {
        const delay = state.modelsRetryCount === 0 ? 350 : 650;
        state.modelsRetryCount++;
        state.modelsNextRetryTs = Date.now() + delay;
        modelsRetryTimer = setTimeout(() => {
          modelsRetryTimer = null;
          if (!state.modelsFetched && !state.modelsInFlight && Date.now() >= state.modelsNextRetryTs) {
            fetchModels();
          }
        }, delay);
      } else {
        state.modelsNextRetryTs = Date.now() + 15000;
      }
    } finally {
      state.modelsInFlight = false;
    }
  }

  function readPageAccountInfo(scanDom = false) {
    const prev = state.accountInfo || {};
    let email = prev.email || '';
    let gaiaId = prev.gaiaId || '';
    let uIndex = prev.uIndex || '';
    let avatarUrl = prev.avatarUrl || '';

    const urlMatch = (typeof location !== 'undefined' && typeof location.pathname === 'string')
      ? location.pathname.match(/^\/u\/(\d+)(?:\/|$)/)
      : null;
    if (urlMatch) uIndex = urlMatch[1];

    if (!email || !uIndex || !gaiaId) {
      try {
        for (const s of document.scripts || []) {
          if (s.src) continue;
          const txt = s.textContent || '';
          if (!txt || (!txt.includes('"oPEP7c"') && !txt.includes('"CmfRSc"'))) continue;
          const parsed = JSON.parse(txt);
          if (parsed && typeof parsed === 'object') {
            if (!email && typeof parsed.oPEP7c === 'string' && parsed.oPEP7c.includes('@')) {
              email = parsed.oPEP7c.trim();
            }
            if (!uIndex && (typeof parsed.CmfRSc === 'string' || typeof parsed.HiPsbb === 'number')) {
              const rawU = String(parsed.CmfRSc ?? parsed.HiPsbb ?? '').trim();
              if (/^\d+$/.test(rawU)) uIndex = rawU;
            }
            if (!gaiaId && typeof parsed.S06Grb === 'string') {
              gaiaId = parsed.S06Grb.trim();
            }
            if (email) break;
          }
        }
      } catch (_) {}
    }

    if (scanDom && !avatarUrl) {
      try {
        const imgs = document.querySelectorAll('app-root img[src*="googleusercontent.com"], ms-app img[src*="googleusercontent.com"]');
        for (const img of imgs) {
          const src = img.getAttribute('src') || '';
          if (src && !src.includes('productlogos')) {
            avatarUrl = src;
            break;
          }
        }
      } catch (_) {}
    }

    state.accountInfo = {
      email,
      gaiaId,
      uIndex: uIndex || '0',
      avatarUrl,
    };
    return state.accountInfo;
  }

  function getAccountInfo() {
    if (!state.accountInfo || !state.accountInfo.email) return readPageAccountInfo(false);
    return state.accountInfo;
  }

  function wipeOriginalSite() {
    readPageAccountInfo(true);
    // Live Google AI Studio runs Zoneless Angular (typeof window.Zone === 'undefined'),
    // so preserving native shell DOM and stylesheets adds zero Zone.js overhead and
    // keeps /billing, /apps, /library, /docs, and API keys functional.
    state.siteWiped = true;
    Z.emit('account:updated', state.accountInfo);
    Z.emit('rpc:status');
  }

  async function startWaaWarmupMonitor(opts = null) {
    const forceRestart = Boolean(opts?.force);
    if (state.waaReady && !forceRestart) return;
    cleanupWaaWarmupMonitor();
    if (forceRestart) state.waaReady = false;
    const myRunId = waaMonitorRunId;
    state.statusTone = 'wait';
    state.statusText = 'Warming up WAA...';
    Z.emit('rpc:status');
    try {
      const aaReady = getAaReadyPromise(state.aa);
      if (aaReady) await aaReady;
    } catch (_) {}
    if (myRunId !== waaMonitorRunId || state.waaReady) return;

    const dummyHash = '00'.repeat(32);
    const t0 = performance.now();
    const hiddenPauseMs = Number(state.warmupHiddenPauseMs) > 0 ? Number(state.warmupHiddenPauseMs) : 5000;
    const hiddenCapMs = Number(state.warmupHiddenCapMs) > 0 ? Number(state.warmupHiddenCapMs) : 25000;
    const visibleTimeoutMs = Number(state.warmupVisibleTimeoutMs) > 0 ? Number(state.warmupVisibleTimeoutMs) : 8500;
    const hiddenPollMs = Number(state.warmupHiddenPollMs) > 0 ? Number(state.warmupHiddenPollMs) : 1500;
    const visiblePollMs = Number(state.warmupVisiblePollMs) > 0 ? Number(state.warmupVisiblePollMs) : 350;

    const isHiddenNow = () => {
      try {
        return typeof document !== 'undefined'
          && (document.hidden === true || (document.visibilityState && document.visibilityState !== 'visible'));
      } catch (_) {
        return false;
      }
    };

    let visibleStartTs = isHiddenNow() ? null : performance.now();
    let sawHidden = isHiddenNow() || Boolean(opts?.resumedFromBackground);

    const bindBgRecoveryWake = (capRunId) => {
      if (waaWakeCleanup || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
      const canWinFocus = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
      const onBgRecover = () => {
        if (capRunId !== waaMonitorRunId) return;
        if (isHiddenNow()) return;
        if (typeof waaWakeCleanup === 'function') {
          const fn = waaWakeCleanup;
          waaWakeCleanup = null;
          try { fn(); } catch (_) {}
        }
        if (
          state.statusTone === 'ok'
          || state.statusTone === 'err'
          || state.activeStreams.size > 0
          || state.isGenerating
        ) {
          return;
        }
        startWaaWarmupMonitor({ force: true, resumedFromBackground: true });
      };
      try {
        document.addEventListener('visibilitychange', onBgRecover);
        document.addEventListener('pointerdown', onBgRecover, { passive: true });
        document.addEventListener('keydown', onBgRecover, { passive: true });
        if (canWinFocus) window.addEventListener('focus', onBgRecover);
      } catch (_) {}
      waaWakeCleanup = () => {
        try {
          document.removeEventListener('visibilitychange', onBgRecover);
          document.removeEventListener('pointerdown', onBgRecover);
          document.removeEventListener('keydown', onBgRecover);
          if (canWinFocus && typeof window?.removeEventListener === 'function') {
            window.removeEventListener('focus', onBgRecover);
          }
        } catch (_) {}
      };
    };

    const finishWarmup = (len, warnBg = false) => {
      if (myRunId !== waaMonitorRunId) return;
      cleanupWaaWarmupMonitor();
      state.waaReady = true;
      state.errorText = '';
      wipeOriginalSite();
      state.statusTone = warnBg ? 'wait' : 'ok';
      state.statusText = warnBg
        ? `WAA ${len}b (background \u2014 focus tab if 403)`
        : `Ready \u00b7 WAA ${len}b`;
      if (warnBg) {
        const bgCapRunId = waaMonitorRunId;
        bindBgRecoveryWake(bgCapRunId);
      }
      Z.emit('rpc:status');
    };

    const onWake = (ev) => {
      if (myRunId !== waaMonitorRunId || state.waaReady) return;
      if (ev?.type === 'visibilitychange' && isHiddenNow()) return;
      if (state.warmupTimer) {
        clearTimeout(state.warmupTimer);
        state.warmupTimer = null;
      }
      if (typeof waaWakeCleanup === 'function') {
        const fn = waaWakeCleanup;
        waaWakeCleanup = null;
        try { fn(); } catch (_) {}
      }
      if (!isHiddenNow()) visibleStartTs = performance.now();
      state.warmupHiddenPaused = false;
      check();
    };

    const bindWake = () => {
      if (waaWakeCleanup || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
      try {
        document.addEventListener('visibilitychange', onWake);
        document.addEventListener('pointerdown', onWake, { passive: true });
        document.addEventListener('keydown', onWake, { passive: true });
      } catch (_) {}
      waaWakeCleanup = () => {
        try {
          document.removeEventListener('visibilitychange', onWake);
          document.removeEventListener('pointerdown', onWake);
          document.removeEventListener('keydown', onWake);
        } catch (_) {}
      };
    };

    const check = async () => {
      if (myRunId !== waaMonitorRunId || state.waaReady) return;
      const hidden = isHiddenNow();
      if (hidden) {
        sawHidden = true;
        visibleStartTs = null;
      } else if (visibleStartTs === null) {
        visibleStartTs = performance.now();
      }
      const delayMs = hidden ? hiddenPollMs : visiblePollMs;
      try {
        const tok = await state.waaTokenFn(state.aa, dummyHash);
        if (myRunId !== waaMonitorRunId || state.waaReady) return;
        const len = String(tok || '').length;
        state.lastWaaTokenLen = len;
        if (len > 0 && (!state.warmupBaseLen || len < state.warmupBaseLen)) {
          state.warmupBaseLen = len;
        }
        if (state.warmupBaseLen > 0 && len > 0) {
          state.warmupDelta = Math.max(state.warmupDelta, len - state.warmupBaseLen);
        }
        const waaWarmed = state.waaConfirmedWarm || state.warmupDelta >= 45 || len > 1530;
        if (waaWarmed) {
          state.waaConfirmedWarm = true;
          finishWarmup(len, false);
          return;
        }
        if (!hidden && sawHidden && state.seenTrustedInput && len > 0) {
          finishWarmup(len, false);
          return;
        }
        const visibleElapsed = visibleStartTs !== null ? (performance.now() - visibleStartTs) : 0;
        if (!hidden && visibleElapsed > visibleTimeoutMs) {
          finishWarmup(len, false);
          return;
        }
        const elapsed = performance.now() - t0;
        if (hidden && elapsed > hiddenPauseMs) {
          if (elapsed >= hiddenCapMs) {
            finishWarmup(len, true);
            return;
          }
          bindWake();
          state.warmupHiddenPaused = true;
          state.statusTone = 'wait';
          state.statusText = `Warmup paused (background tab \u00b7 ${len}b) \u2014 focus tab`;
          Z.emit('rpc:status');
          if (state.warmupTimer) clearTimeout(state.warmupTimer);
          state.warmupTimer = setTimeout(() => {
            if (myRunId !== waaMonitorRunId || state.waaReady) return;
            if (isHiddenNow()) finishWarmup(state.lastWaaTokenLen || len, true);
            else check();
          }, Math.max(20, hiddenCapMs - elapsed));
          return;
        }
        state.warmupHiddenPaused = false;
        state.statusTone = 'wait';
        const dispElapsed = visibleStartTs !== null ? visibleElapsed : elapsed;
        state.statusText = `Warming up WAA ${Math.round(dispElapsed / 100) / 10}s (${len}b${hidden ? ' \u00b7 bg' : ''})`;
        Z.emit('rpc:status');
      } catch (_) {
        if (myRunId !== waaMonitorRunId || state.waaReady) return;
        if (hidden) bindWake();
      }
      if (myRunId === waaMonitorRunId && !state.waaReady) {
        if (state.warmupTimer) clearTimeout(state.warmupTimer);
        state.warmupTimer = setTimeout(check, delayMs);
      }
    };
    check();
  }

  async function probeSessionReady() {
    cleanupWaaWarmupMonitor();
    const ns = state.ns || window.default_MakerSuite;
    if ((!state.liveFy || !state.waaTokenFn || !state.aa) && ns) {
      try { scanNs(ns); } catch (_) {}
    }
    if (!state.liveFy || !state.waaTokenFn || !state.aa) {
      state.statusTone = 'wait';
      state.statusText = 'Connecting AI Studio RPC...';
      Z.emit('rpc:status');
      return {
        ok: false,
        ready: false,
        tokenLen: state.lastWaaTokenLen || 0,
        delta: state.warmupDelta || 0,
        modelsCount: state.models.length,
        reason: 'rpc-not-ready',
      };
    }

    try {
      const aaReady = getAaReadyPromise(state.aa);
      if (aaReady) await aaReady;
    } catch (_) {}

    let len = 0;
    try {
      const tok = await state.waaTokenFn(state.aa, '00'.repeat(32));
      len = String(tok || '').length;
      state.lastWaaTokenLen = len;
      if (len > 0 && (!state.warmupBaseLen || len < state.warmupBaseLen)) state.warmupBaseLen = len;
      if (state.warmupBaseLen > 0 && len > 0) {
        state.warmupDelta = Math.max(state.warmupDelta, len - state.warmupBaseLen);
      }
      if (state.warmupDelta >= 45 || len > 1530) {
        state.waaConfirmedWarm = true;
      }
    } catch (err) {
      state.statusTone = 'err';
      state.statusText = 'Session check failed';
      state.errorText = String(err?.message || err || '');
      Z.emit('rpc:status');
      return {
        ok: false,
        ready: false,
        tokenLen: state.lastWaaTokenLen || 0,
        delta: state.warmupDelta || 0,
        modelsCount: state.models.length,
        reason: 'probe-error',
      };
    }

    state.waaReady = Boolean(state.waaConfirmedWarm || (state.seenTrustedInput && len > 0));
    if (state.waaReady) {
      state.errorText = '';
      if (!state.siteWiped) wipeOriginalSite();
      state.statusTone = 'ok';
      state.statusText = `Ready \u00b7 WAA ${len}b`;
    } else {
      state.statusTone = 'wait';
      state.statusText = `Warming up session (${len}b)`;
    }

    if (state.models.length === 0 && !state.modelsInFlight) {
      state.modelsNextRetryTs = 0;
      fetchModels().catch(() => {});
    }

    Z.emit('rpc:status');
    return {
      ok: true,
      ready: Boolean(state.waaReady),
      tokenLen: len,
      delta: state.warmupDelta,
      modelsCount: state.models.length,
    };
  }

  const BLOCK_FINISH_REASONS = new Set([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  const BLOCK_REASON_LABELS = new Map([
    [0, 'UNSPECIFIED'],
    [3, 'SAFETY'],
    [4, 'RECITATION'],
    [5, 'OTHER (CONTENT_FILTER)'],
    [6, 'UNSUPPORTED_LANGUAGE'],
    [7, 'BLOCKLIST'],
    [8, 'PROHIBITED_CONTENT'],
    [9, 'SPII'],
    [10, 'MALFORMED_FUNCTION_CALL'],
    [11, 'IMAGE_SAFETY'],
    [12, 'UNEXPECTED_TOOL_CALL'],
    [13, 'TOOL_LIMIT_REACHED'],
    [14, 'IMAGE_PROHIBITED_CONTENT'],
    [15, 'MODEL_ARMOR'],
    [16, 'NO_IMAGE_GENERATED'],
    [17, 'IMAGE_RECITATION'],
    [18, 'MISSING_THOUGHT_SIGNATURE'],
    [19, 'MALFORMED_RESPONSE'],
  ]);
  const PROMPT_FEEDBACK_BLOCK_MAP = new Map([
    [1, 3],  // SAFETY
    [2, 5],  // OTHER
    [3, 7],  // BLOCKLIST
    [4, 8],  // PROHIBITED_CONTENT
    [5, 11], // IMAGE_SAFETY
    [6, 15], // MODEL_ARMOR
  ]);

  function isPolicyErrorMessage(msg) {
    return typeof msg === 'string' && /safety|prohibited|blocked|policy|sensitive|copyright|model[_ ]?armor|recitation|blocklist|spii|cannot be submitted|could not be submitted/i.test(msg);
  }

  function inferFinishReasonFromText(msg) {
    const s = String(msg || '');
    if (/model[_ ]?armor/i.test(s)) return 15;
    if (/prohibited/i.test(s)) return 8;
    if (/recitation|copyright/i.test(s)) return 4;
    if (/blocklist/i.test(s)) return 7;
    if (/spii/i.test(s)) return 9;
    if (/safety/i.test(s)) return 3;
    return 8;
  }

  function extractSafetyRatingsFromContainer(container) {
    const out = [];
    if (!container) return out;
    const scanArr = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const unwrapped = unwrapVal(item);
          if (unwrapped) {
            const cat = Number(item.category ?? item.harmCategory ?? unwrapped[2] ?? unwrapped[0] ?? 0);
            const prob = Number(item.probability ?? item.prob ?? unwrapped[3] ?? unwrapped[1] ?? 0);
            if (cat > 0 && prob >= 1 && prob <= 4) {
              out.push({ category: cat, probability: prob, blocked: Boolean(item.blocked || unwrapped[0] === true) });
            }
          } else {
            const cat = Number(item.category ?? item.harmCategory ?? 0);
            const prob = Number(item.probability ?? item.prob ?? 0);
            if (cat > 0 && prob >= 1 && prob <= 4) {
              out.push({ category: cat, probability: prob, blocked: Boolean(item.blocked) });
            }
          }
          continue;
        }
        if (Array.isArray(item)) {
          const cat3 = Number(item[2]);
          const prob4 = Number(item[3]);
          if (Number.isFinite(cat3) && cat3 >= 1 && cat3 <= 20 && Number.isFinite(prob4) && prob4 >= 1 && prob4 <= 4) {
            out.push({ category: cat3, probability: prob4, blocked: item[0] === true });
          } else if (item.length <= 4) {
            const cat1 = Number(item[0]);
            const prob2 = Number(item[1]);
            if (Number.isFinite(cat1) && cat1 >= 1 && cat1 <= 20 && Number.isFinite(prob2) && prob2 >= 1 && prob2 <= 4) {
              out.push({ category: cat1, probability: prob2, blocked: item[2] === true });
            }
          }
        }
      }
    };
    if (Array.isArray(container)) {
      scanArr(container);
    } else if (typeof container === 'object') {
      scanArr(container.safetyRatings || unwrapVal(container));
    }
    return out;
  }

  function mergeSafetyRatings(targetList, incoming) {
    if (!Array.isArray(incoming) || !incoming.length) return;
    for (const r of incoming) {
      if (!r || !r.category) continue;
      const existing = targetList.find(x => x.category === r.category);
      if (existing) {
        if (r.probability > existing.probability) existing.probability = r.probability;
        if (r.blocked) existing.blocked = true;
      } else {
        targetList.push({ category: r.category, probability: r.probability, blocked: Boolean(r.blocked) });
      }
    }
  }

  function readProtoValue(rawVal) {
    const v = unwrapVal(rawVal);
    if (!Array.isArray(v)) return null;
    if (typeof v[2] === 'string') return v[2];
    if (typeof v[1] === 'number') return v[1];
    if (typeof v[3] === 'boolean') return v[3];
    if (v[4] !== undefined && v[4] !== null) return readProtoStruct(v[4]);
    if (v[5] !== undefined && v[5] !== null) {
      const lv = unwrapVal(v[5]);
      const arr = Array.isArray(lv?.[0]) ? lv[0] : lv;
      return Array.isArray(arr) ? arr.map(readProtoValue) : [];
    }
    return null;
  }

  function readProtoStruct(rawStruct) {
    const s = unwrapVal(rawStruct);
    if (!Array.isArray(s)) return {};
    const fields = Array.isArray(s[0]) ? s[0] : s;
    const obj = {};
    for (const rawEntry of fields) {
      const entry = unwrapVal(rawEntry);
      if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
      obj[entry[0]] = readProtoValue(entry[1]);
    }
    return obj;
  }

  function decodeBasicEntities(s) {
    return String(s || '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, '\'')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d) || 0))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) || 0));
  }

  function parseSearchSuggestionHtml(html) {
    const out = [];
    if (typeof html !== 'string' || !html.trim()) return out;
    const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const attrs = m[1] || '';
      const hrefM = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const href = decodeBasicEntities((hrefM?.[1] ?? hrefM?.[2] ?? '').trim());
      const query = decodeBasicEntities(String(m[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      if (href && query) out.push({ query, url: href });
    }
    return out;
  }

  function extractGroundingChunk(rawC) {
    if (!rawC) return null;
    if (typeof rawC === 'object' && !Array.isArray(rawC)) {
      const web = rawC.web || rawC.retrievedContext || rawC;
      if (typeof web?.uri === 'string') {
        return { uri: web.uri, title: String(web.title || web.domain || '').trim() };
      }
    }
    const c = unwrapVal(rawC);
    if (!Array.isArray(c)) return null;
    if (typeof c[0] === 'string' && /^https?:\/\//i.test(c[0])) {
      return { uri: c[0], title: String(c[1] || '').trim() };
    }
    for (const slotIdx of [0, 1]) {
      const sub = unwrapVal(c[slotIdx]);
      if (Array.isArray(sub) && typeof sub[0] === 'string') {
        return { uri: sub[0], title: String(sub[1] || sub[2] || '').trim() };
      }
    }
    return null;
  }

  function extractIncomingInline(parts, mimePrefix) {
    const found = [];
    if (!Array.isArray(parts)) return found;
    for (const rawPart of parts) {
      const p = unwrapVal(rawPart);
      if (!Array.isArray(p)) continue;
      const inline = unwrapVal(p[2]);
      if (Array.isArray(inline) && typeof inline[0] === 'string' && typeof inline[1] === 'string' && inline[0].startsWith(mimePrefix)) {
        found.push({ mimeType: inline[0], base64: inline[1] });
      }
    }
    return found;
  }

  function extractIncomingImages(parts) {
    return extractIncomingInline(parts, 'image/');
  }

  function parseChunkParts(resp) {
    const out = {
      text: '',
      thought: '',
      images: [],
      audios: [],
      usage: null,
      finishReason: 0,
      finishMessage: '',
      ratings: [],
      promptBlockReason: 0,
      toolCalls: [],
      urlContextMetadata: [],
      searchSuggestions: [],
      grounding: null,
    };
    const top = unwrapVal(resp);
    if (!top) return out;
    const cands = unwrapVal(top[0]);
    if (Array.isArray(cands)) {
      for (const c of cands) {
        const cand = unwrapVal(c);
        if (!cand) continue;
        const content = unwrapVal(cand[0]);
        const parts = content && unwrapVal(content[0]);
        if (Array.isArray(parts)) {
          out.images.push(...extractIncomingInline(parts, 'image/'));
          out.audios.push(...extractIncomingInline(parts, 'audio/'));
          for (const rawPart of parts) {
            const p = unwrapVal(rawPart);
            if (!Array.isArray(p)) continue;
            if (p[25] !== undefined && p[25] !== null) {
              const tc = unwrapVal(p[25]);
              if (Array.isArray(tc)) {
                const args = tc[2] ? readProtoStruct(tc[2]) : {};
                const queries = Array.isArray(args.queries) ? args.queries.filter(q => typeof q === 'string' && q.trim()) : [];
                const urls = Array.isArray(args.urls) ? args.urls.filter(u => typeof u === 'string' && u.trim()) : [];
                out.toolCalls.push({ toolType: Number(tc[0] || 0), queries, urls });
              }
            }
            if (p[26] !== undefined && p[26] !== null) {
              const tr = unwrapVal(p[26]);
              if (Array.isArray(tr) && tr[2]) {
                const res = readProtoStruct(tr[2]);
                if (Array.isArray(res.url_metadata)) {
                  for (const item of res.url_metadata) {
                    const url = typeof item?.retrieved_url === 'string' ? item.retrieved_url.trim() : '';
                    const status = typeof item?.url_retrieval_status === 'string' ? item.url_retrieval_status.trim() : '';
                    if (url) out.urlContextMetadata.push({ url, status: status || 'URL_RETRIEVAL_STATUS_UNSPECIFIED' });
                  }
                }
                if (typeof res.search_suggestions === 'string') {
                  out.searchSuggestions.push(...parseSearchSuggestionHtml(res.search_suggestions));
                }
              }
            }
            if (p[7] !== undefined && p[7] !== null) {
              const ec = unwrapVal(p[7]);
              if (Array.isArray(ec) && typeof ec[1] === 'string' && ec[1].trim()) {
                const lang = Number(ec[0]) === 1 ? 'python' : '';
                const codeBody = ec[1].trimEnd();
                const ticks = codeBody.match(/`+/g);
                const maxTicks = ticks ? ticks.reduce((m, s) => Math.max(m, s.length), 0) : 0;
                const fence = '`'.repeat(Math.max(3, maxTicks + 1));
                out.text += `\n${fence}${lang}\n${codeBody}\n${fence}\n`;
              }
            }
            if (p[8] !== undefined && p[8] !== null) {
              const cr = unwrapVal(p[8]);
              if (Array.isArray(cr)) {
                const outcome = Number(cr[0] || 0);
                const body = typeof cr[1] === 'string' ? cr[1].trimEnd() : '';
                const isOk = outcome === 0 || outcome === 1;
                const fenceLang = outcome === 3 ? 'output-timeout' : (!isOk ? 'output-error' : 'output');
                if (body.trim() || !isOk) {
                  const displayBody = body.trim()
                    ? body
                    : (outcome === 3
                        ? 'Execution timed out (OUTCOME_DEADLINE_EXCEEDED).'
                        : 'Execution failed (OUTCOME_FAILED).');
                  const ticks = displayBody.match(/`+/g);
                  const maxTicks = ticks ? ticks.reduce((m, s) => Math.max(m, s.length), 0) : 0;
                  const fence = '`'.repeat(Math.max(3, maxTicks + 1));
                  out.text += `\n${fence}${fenceLang}\n${displayBody}\n${fence}\n`;
                }
              }
            }
            if (p[0] !== null || typeof p[1] !== 'string') continue;
            if (p[12]) out.thought += p[1];
            else if (p[1]) out.text += p[1];
          }
        }
        const gm = unwrapVal(cand[7]);
        if (Array.isArray(gm)) {
          const gChunksRaw = unwrapVal(gm[1]);
          const chunks = Array.isArray(gChunksRaw) ? gChunksRaw.map(extractGroundingChunk) : [];
          const gSuppRaw = unwrapVal(gm[2]);
          const supports = [];
          if (Array.isArray(gSuppRaw)) {
            for (const rawS of gSuppRaw) {
              const s = unwrapVal(rawS);
              if (!Array.isArray(s)) continue;
              const seg = unwrapVal(s[0]);
              const idxs = unwrapVal(s[1]);
              const endByte = Number(seg?.[2]);
              const startByte = Number(seg?.[1] ?? 0);
              const segText = typeof seg?.[3] === 'string' ? seg[3] : '';
              if (Number.isFinite(endByte) && endByte > 0 && Array.isArray(idxs) && idxs.length) {
                supports.push({
                  startByte: Number.isFinite(startByte) ? startByte : 0,
                  endByte,
                  text: segText,
                  chunkIndices: idxs.map(n => Number(n)).filter(n => Number.isInteger(n) && n >= 0),
                });
              }
            }
          }
          const queries = [];
          for (const qIdx of [4, 5]) {
            const qList = unwrapVal(gm[qIdx]);
            if (Array.isArray(qList)) {
              for (const q of qList) if (typeof q === 'string' && q.trim()) queries.push(q.trim());
            }
          }
          const sep = unwrapVal(gm[0]);
          const sepHtml = typeof sep?.[0] === 'string' ? sep[0] : (typeof sep === 'string' ? sep : '');
          const sepSuggestions = sepHtml ? parseSearchSuggestionHtml(sepHtml) : [];
          if (chunks.some(Boolean) || supports.length || queries.length || sepSuggestions.length) {
            out.grounding = { chunks, supports, queries, searchSuggestions: sepSuggestions };
          }
        }
        const fr = Number(cand[1] ?? 0);
        if (Number.isFinite(fr) && fr > 0) out.finishReason = fr;
        if (typeof cand[3] === 'string' && cand[3].trim()) out.finishMessage = cand[3].trim();
        for (const srIdx of [4, 5, 6]) {
          const sr = unwrapVal(cand[srIdx]);
          if (Array.isArray(sr)) mergeSafetyRatings(out.ratings, extractSafetyRatingsFromContainer(sr));
        }
      }
    }
    const pf = unwrapVal(top[1]);
    if (Array.isArray(pf)) {
      const br = Number(pf[0] ?? 0);
      if (Number.isFinite(br) && br > 0) {
        out.promptBlockReason = br;
        if (!out.finishReason) out.finishReason = PROMPT_FEEDBACK_BLOCK_MAP.get(br) || 8;
      }
      const pfRatings = unwrapVal(pf[1]);
      if (Array.isArray(pfRatings)) mergeSafetyRatings(out.ratings, extractSafetyRatingsFromContainer(pfRatings));
      if (typeof pf[2] === 'string' && pf[2].trim() && !out.finishMessage) {
        out.finishMessage = pf[2].trim();
      }
    }
    const usageArr = unwrapVal(top[2]);
    if (Array.isArray(usageArr)) {
      const promptTok = Number(usageArr[0]);
      const candTok = Number(usageArr[1]);
      const totTok = Number(usageArr[2]);
      const thoughtTok = Number(usageArr[9]);
      out.usage = {
        promptTokens: Number.isFinite(promptTok) ? promptTok : null,
        candidatesTokens: Number.isFinite(candTok) ? candTok : null,
        totalTokens: Number.isFinite(totTok) ? totTok : null,
        thoughtTokens: Number.isFinite(thoughtTok) ? thoughtTok : null,
      };
    }
    return out;
  }

  // ---------- Keep-Alive (Web Lock + local WebRTC DataChannel) and background notifications ----------
  function installBackgroundKeepAlive() {
    if (window.__aisZeroKeepAlive) return;
    window.__aisZeroKeepAlive = true;
    try {
      navigator.locks?.request?.('ais_zero_keepalive_' + Math.random().toString(36).slice(2), () => new Promise(() => {}));
    } catch (_) {}
    if (typeof RTCPeerConnection === 'function') {
      (async () => {
        let pc1 = null;
        let pc2 = null;
        let kaTimer = null;
        try {
          pc1 = new RTCPeerConnection({ iceServers: [] });
          pc2 = new RTCPeerConnection({ iceServers: [] });
          let markReady;
          const readyP = new Promise((r) => { markReady = r; });
          pc1.onicecandidate = (e) => e.candidate && readyP.then(() => pc2?.addIceCandidate(e.candidate)).catch(() => {});
          pc2.onicecandidate = (e) => e.candidate && readyP.then(() => pc1?.addIceCandidate(e.candidate)).catch(() => {});
          pc2.ondatachannel = (e) => { e.channel.onmessage = () => {}; };
          const dc = pc1.createDataChannel('ka');
          const offer = await pc1.createOffer();
          await pc1.setLocalDescription(offer);
          await pc2.setRemoteDescription(offer);
          const answer = await pc2.createAnswer();
          await pc2.setLocalDescription(answer);
          await pc1.setRemoteDescription(answer);
          markReady();
          kaTimer = setInterval(() => {
            if (dc.readyState === 'open') {
              try { dc.send('1'); } catch (_) {}
            }
          }, 25000);
          window.addEventListener('pagehide', () => {
            clearInterval(kaTimer);
            try { pc1?.close(); pc2?.close(); } catch (_) {}
          }, { once: true });
        } catch (_) {
          if (kaTimer) clearInterval(kaTimer);
          try { pc1?.close(); pc2?.close(); } catch (_) {}
        }
      })();
    }
  }
  installBackgroundKeepAlive();

  let bgActiveNotification = null;
  let bgLastNotifyAt = 0;
  function clearBgNotification() {
    if (!bgActiveNotification) return;
    try { bgActiveNotification.close(); } catch (_) {}
    bgActiveNotification = null;
  }
  if (typeof Notification === 'function') {
    if (Notification.permission === 'default') {
      window.addEventListener('pointerdown', () => {
        try { Notification.requestPermission().catch(() => {}); } catch (_) {}
      }, { once: true, capture: true });
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) clearBgNotification(); });
    window.addEventListener('focus', clearBgNotification);
  }
  function notifyBgGenerationDone(chat, isOk) {
    if (typeof Notification !== 'function') return;
    if ((!document.hidden && document.hasFocus()) || Notification.permission !== 'granted') return;
    const now = Date.now();
    if (now - bgLastNotifyAt < 1800) return;
    bgLastNotifyAt = now;

    const chatTitle = String(chat?.title || '').trim() || 'AI Studio';
    const title = isOk ? `Response ready · ${chatTitle}` : `Error · ${chatTitle}`;
    const body = isOk ? 'Click to return to this chat' : 'Generation stopped with an error';
    clearBgNotification();
    try {
      const n = new Notification(title, { body, tag: 'ais_zero_' + (chat?.id || 'chat') });
      n.onclick = () => {
        try { window.focus(); } catch (_) {}
        if (chat?.id && Z.db?.store?.prefs?.activeChatId !== chat.id) {
          Z.db.selectChat(chat.id);
        }
        try { n.close(); } catch (_) {}
      };
      n.onclose = () => { if (bgActiveNotification === n) bgActiveNotification = null; };
      bgActiveNotification = n;
    } catch (_) {}
  }

  function isChatGenerating(chatId) {
    const id = chatId || Z.db?.getActiveChat?.()?.id;
    return Boolean(id && state.activeStreams.has(id));
  }

  function isAnyGenerating() {
    return state.activeStreams.size > 0;
  }

  function hasUnreadReady(chatId) {
    return Boolean(chatId && state.unreadReadyChats.has(chatId));
  }

  function clearUnreadReady(chatId) {
    if (!chatId || !state.unreadReadyChats.has(chatId)) return false;
    state.unreadReadyChats.delete(chatId);
    return true;
  }

  function syncGlobalGeneratingFlag() {
    state.isGenerating = state.activeStreams.size > 0;
  }

  function base64ToBlob(b64, mimeType = 'image/png') {
    const bin = atob(String(b64 || ''));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mimeType });
  }

  function extractTokenString(val) {
    if (typeof val === 'string' && val.length > 20) return val;
    if (Array.isArray(val)) {
      for (const item of val) {
        const hit = extractTokenString(item);
        if (hit) return hit;
      }
    } else if (val && typeof val === 'object') {
      for (const item of Object.values(val)) {
        const hit = extractTokenString(item);
        if (hit) return hit;
      }
    }
    return '';
  }

  async function getDriveBearerToken(force = false) {
    const ns = state.ns || window.default_MakerSuite;
    if (ns && (!state.genAccessTokenFn || !state.genAccessTokenReqFn)) scanNs(ns);
    if (!state.liveFy || !state.genAccessTokenFn || !state.genAccessTokenReqFn) {
      throw new Error('Google Drive auth unavailable in current RPC state');
    }
    if (!force && state.driveToken && Date.now() < state.driveTokenExpTs) {
      return state.driveToken;
    }
    const res = await state.genAccessTokenFn(state.liveFy, state.genAccessTokenReqFn());
    const tok = extractTokenString(res);
    if (!tok) throw new Error('Empty Google Drive OAuth token');
    state.driveToken = tok;
    state.driveTokenExpTs = Date.now() + 45 * 60 * 1000;
    return tok;
  }

  async function checkDriveFileAlive(driveId, tok) {
    if (!driveId) return false;
    try {
      const resp = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?fields=id,trashed,mimeType`, {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store',
      });
      if (!resp.ok) return false;
      const meta = await resp.json();
      return Boolean(meta?.id && !meta?.trashed);
    } catch (_) {
      return false;
    }
  }

  const driveUploadInflight = new Map();
  async function uploadBlobToDrive(opts) {
    const blob = opts?.blob;
    if (!blob) throw new Error('Empty blob for Drive upload');
    const hash = opts.sha256 || await Z.db.computeSha256Hex(blob);
    if (driveUploadInflight.has(hash)) {
      const first = await driveUploadInflight.get(hash);
      return { ...first, reused: true };
    }
    const p = uploadBlobToDriveInner({ ...opts, blob, sha256: hash }).finally(() => {
      driveUploadInflight.delete(hash);
    });
    driveUploadInflight.set(hash, p);
    return p;
  }

  function isDriveForeignToAccount(att) {
    if (!att?.driveId || !att?.driveOwner) return false;
    const curEmail = String(getAccountInfo()?.email || '').trim().toLowerCase();
    if (!curEmail) return false;
    return String(att.driveOwner).trim().toLowerCase() !== curEmail;
  }

  async function uploadBlobToDriveInner({ blob, name, mimeType, sha256 }) {
    if (!blob) throw new Error('Empty blob for Drive upload');
    const hash = sha256 || await Z.db.computeSha256Hex(blob);
    let tok = await getDriveBearerToken(false);
    const curEmail = String(getAccountInfo()?.email || '').trim();

    const existing = Z.db.getDriveEntry(hash);
    const sameOwner = !existing?.owner || !curEmail || existing.owner.toLowerCase() === curEmail.toLowerCase();
    if (existing?.driveId && sameOwner) {
      let alive = await checkDriveFileAlive(existing.driveId, tok);
      if (!alive) {
        tok = await getDriveBearerToken(true);
        alive = await checkDriveFileAlive(existing.driveId, tok);
      }
      if (alive) {
        return { driveId: existing.driveId, driveOwner: curEmail || existing.owner || '', sha256: hash, reused: true };
      }
      await Z.db.setDriveEntry(hash, null);
    }

    const cleanMime = String(mimeType || blob.type || 'application/octet-stream');
    const cleanName = String(name || 'attachment');
    const doUpload = async (bearer) => {
      if (blob.size <= 4 * 1024 * 1024) {
        const crlf = '\r\n';
        const bnd = '===zero_drv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        const meta = JSON.stringify({ name: cleanName, mimeType: cleanMime });
        const head = `--${bnd}${crlf}Content-Type: application/json; charset=UTF-8${crlf}${crlf}${meta}${crlf}--${bnd}${crlf}Content-Type: ${cleanMime}${crlf}${crlf}`;
        const tail = `${crlf}--${bnd}--`;
        return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bearer}`,
            'Content-Type': `multipart/related; boundary="${bnd}"`,
          },
          body: new Blob([head, blob, tail]),
        });
      }
      const initResp = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': cleanMime,
          'X-Upload-Content-Length': String(blob.size),
        },
        body: JSON.stringify({ name: cleanName, mimeType: cleanMime }),
      });
      if (!initResp.ok) return initResp;
      const uploadUrl = initResp.headers.get('location');
      if (!uploadUrl) throw new Error('Missing Drive resumable upload Location');
      return fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': cleanMime },
        body: blob,
      });
    };

    let upResp = await doUpload(tok);
    if (upResp.status === 401) {
      tok = await getDriveBearerToken(true);
      upResp = await doUpload(tok);
    }
    if (!upResp.ok) {
      const errTxt = await upResp.text().catch(() => '');
      throw new Error(`Drive upload HTTP ${upResp.status}: ${errTxt.slice(0, 140)}`);
    }
    const json = await upResp.json();
    if (!json?.id) throw new Error('Drive upload returned no file ID');
    await Z.db.setDriveEntry(hash, {
      driveId: json.id,
      owner: curEmail,
      name: cleanName,
      mimeType: cleanMime,
      size: blob.size,
      updatedAt: Date.now(),
    });
    return { driveId: json.id, driveOwner: curEmail, sha256: hash, reused: false };
  }

  async function listDrivePromptFiles(maxItems = 500) {
    let tok = await getDriveBearerToken(false);
    const q = "trashed = false and mimeType = 'application/vnd.google-makersuite.prompt'";
    const out = [];
    let pageToken = '';
    while (out.length < maxItems) {
      const qs = new URLSearchParams({
        pageSize: String(Math.min(100, maxItems - out.length)),
        orderBy: 'modifiedTime desc',
        fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime)',
        q,
      });
      if (pageToken) qs.set('pageToken', pageToken);
      let resp = await fetch(`https://www.googleapis.com/drive/v3/files?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store',
      });
      if (resp.status === 401) {
        tok = await getDriveBearerToken(true);
        resp = await fetch(`https://www.googleapis.com/drive/v3/files?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${tok}` },
          cache: 'no-store',
        });
      }
      if (!resp.ok) {
        const errTxt = await resp.text().catch(() => '');
        throw new Error(`Drive list HTTP ${resp.status}: ${errTxt.slice(0, 140)}`);
      }
      const data = await resp.json();
      if (Array.isArray(data?.files)) out.push(...data.files);
      if (!data?.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return out;
  }

  async function getDriveFileMeta(driveId) {
    if (!driveId) return null;
    let tok = await getDriveBearerToken(false);
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?fields=id,name,mimeType,size,modifiedTime,trashed`;
    let resp = await fetch(url, { headers: { Authorization: `Bearer ${tok}` }, cache: 'no-store' });
    if (resp.status === 401) {
      tok = await getDriveBearerToken(true);
      resp = await fetch(url, { headers: { Authorization: `Bearer ${tok}` }, cache: 'no-store' });
    }
    if (!resp.ok) return null;
    return resp.json().catch(() => null);
  }

  async function downloadDriveBlob(driveId) {
    if (!driveId) throw new Error('Missing Drive ID');
    let tok = await getDriveBearerToken(false);
    let resp = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?alt=media`, {
      headers: { Authorization: `Bearer ${tok}` },
      cache: 'no-store',
    });
    if (resp.status === 401) {
      tok = await getDriveBearerToken(true);
      resp = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}?alt=media`, {
        headers: { Authorization: `Bearer ${tok}` },
        cache: 'no-store',
      });
    }
    if (!resp.ok) throw new Error(`Drive download HTTP ${resp.status}`);
    return await resp.blob();
  }

  async function deleteDriveFile(driveId) {
    if (!driveId) return false;
    try {
      const tok = await getDriveBearerToken(false);
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tok}` },
      });
      return r.ok;
    } catch (_) {
      return false;
    }
  }

  const SKIP_TEMPLATE_PROP_RE = /^(id|fileid|name|title|description|summary|preview|text|tokencount|updated|modified|created)/i;

  function filterStructuralDriveProps(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(obj)) {
      if (!k || SKIP_TEMPLATE_PROP_RE.test(k)) continue;
      if (v === null || v === undefined) continue;
      out[k] = String(v);
      count++;
    }
    return count > 0 ? out : null;
  }

  async function findAiStudioDriveTemplateMeta(tok = null) {
    const curEmail = String(getAccountInfo()?.email || '').trim().toLowerCase();
    const cached = state.aiStudioDriveTemplate;
    if (cached && (!curEmail || cached.email === curEmail)) {
      return {
        folderId: cached.folderId || null,
        appProperties: cached.appProperties ? { ...cached.appProperties } : null,
        properties: cached.properties ? { ...cached.properties } : null,
      };
    }
    let bearer = tok || await getDriveBearerToken(false);
    const fetchWithRetry = async (url) => {
      let resp = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` }, cache: 'no-store' });
      if (resp.status === 401) {
        bearer = await getDriveBearerToken(true);
        resp = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` }, cache: 'no-store' });
      }
      return resp;
    };
    let folderId = state.aiStudioFolderId && (!curEmail || state.aiStudioFolderEmail === curEmail)
      ? state.aiStudioFolderId
      : '';
    let appProperties = null;
    let properties = null;

    const promptQ = encodeURIComponent("trashed = false and mimeType = 'application/vnd.google-makersuite.prompt'");
    try {
      const r1 = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files?q=${promptQ}&orderBy=modifiedTime%20desc&pageSize=10&fields=files(id,name,parents,appProperties,properties)`);
      if (r1.ok) {
        const d1 = await r1.json().catch(() => null);
        const files = Array.isArray(d1?.files) ? d1.files : [];
        for (const f of files) {
          if (!folderId && f?.parents?.[0]) folderId = String(f.parents[0]);
          if (!appProperties && f?.appProperties) {
            appProperties = filterStructuralDriveProps(f.appProperties);
          }
          if (!properties && f?.properties) {
            properties = filterStructuralDriveProps(f.properties);
          }
          if (folderId && appProperties && properties) break;
        }
      }
    } catch (_) {}

    if (!folderId) {
      const folderQ = encodeURIComponent("trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = 'Google AI Studio'");
      try {
        const r2 = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files?q=${folderQ}&pageSize=1&fields=files(id)`);
        if (r2.ok) {
          const d2 = await r2.json().catch(() => null);
          const fId = d2?.files?.[0]?.id || '';
          if (fId) folderId = String(fId);
        }
      } catch (_) {}
    }

    state.aiStudioFolderId = folderId || '';
    state.aiStudioFolderEmail = curEmail;
    state.aiStudioDriveTemplate = {
      folderId: folderId || null,
      appProperties,
      properties,
      email: curEmail,
    };
    return {
      folderId: folderId || null,
      appProperties: appProperties ? { ...appProperties } : null,
      properties: properties ? { ...properties } : null,
    };
  }

  async function findAiStudioDriveFolderId(tok = null) {
    const tmpl = await findAiStudioDriveTemplateMeta(tok);
    return tmpl?.folderId || null;
  }

  async function saveDrivePromptFile({ driveId = null, name = 'Untitled', jsonObj } = {}) {
    if (!jsonObj || typeof jsonObj !== 'object') {
      throw new Error('Invalid prompt payload for Drive save');
    }
    const cleanName = String(name || 'Untitled').trim() || 'Untitled';
    let tok = await getDriveBearerToken(false);
    let isUpdate = false;
    if (driveId) {
      let alive = await checkDriveFileAlive(driveId, tok);
      if (!alive) {
        tok = await getDriveBearerToken(true);
        alive = await checkDriveFileAlive(driveId, tok);
      }
      isUpdate = Boolean(alive);
    }
    const tmpl = await findAiStudioDriveTemplateMeta(tok).catch(() => ({ folderId: null, appProperties: null, properties: null }));
    const jsonBody = JSON.stringify(jsonObj, null, 2);
    const doSave = async (bearer) => {
      const crlf = '\r\n';
      const bnd = '===zero_prompt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const metaObj = {
        name: cleanName,
        mimeType: 'application/vnd.google-makersuite.prompt',
        ...(!isUpdate && tmpl?.folderId ? { parents: [tmpl.folderId] } : {}),
      };
      if (tmpl?.appProperties && Object.keys(tmpl.appProperties).length) {
        const appProps = { ...tmpl.appProperties };
        if (Object.prototype.hasOwnProperty.call(appProps, 'model') && jsonObj?.runSettings?.model) {
          appProps.model = String(jsonObj.runSettings.model);
        }
        metaObj.appProperties = appProps;
      }
      if (tmpl?.properties && Object.keys(tmpl.properties).length) {
        metaObj.properties = { ...tmpl.properties };
      }
      const meta = JSON.stringify(metaObj);
      const head = `--${bnd}${crlf}Content-Type: application/json; charset=UTF-8${crlf}${crlf}${meta}${crlf}--${bnd}${crlf}Content-Type: application/vnd.google-makersuite.prompt${crlf}${crlf}`;
      const tail = `${crlf}--${bnd}--`;
      const url = isUpdate
        ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(driveId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime`
        : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime';
      return fetch(url, {
        method: isUpdate ? 'PATCH' : 'POST',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': `multipart/related; boundary="${bnd}"`,
        },
        body: new Blob([head, jsonBody, tail]),
      });
    };
    let resp = await doSave(tok);
    if (resp.status === 401) {
      tok = await getDriveBearerToken(true);
      resp = await doSave(tok);
    }
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      throw new Error(`Drive save HTTP ${resp.status}: ${errTxt.slice(0, 160)}`);
    }
    const json = await resp.json();
    if (!json?.id) throw new Error('Drive save returned no file ID');
    return {
      id: json.id,
      name: json.name || cleanName,
      mimeType: json.mimeType || 'application/vnd.google-makersuite.prompt',
      modifiedTime: json.modifiedTime || '',
      updated: isUpdate,
      url: 'https://aistudio.google.com/prompts/' + encodeURIComponent(json.id),
    };
  }

  function formatTextAttachmentForModel(att, forceFull = false) {
    const nm = String(att?.name || 'file.txt').trim();
    let body = String(att?.text ?? '');
    if (!forceFull && att?.trimmed && Z.tokens?.formatOmittedBody && Z.tokens?.isTextTrimmable?.(body)) {
      body = Z.tokens.formatOmittedBody(body, 'text');
    }
    return body ? `Attachment: ${nm}\n\n${body}` : `Attachment: ${nm} (empty file)`;
  }

  function modelProtoHasCap(mProto, capId) {
    try {
      let found = false;
      const walk = (x) => {
        if (found || !Array.isArray(x)) return;
        if (x.includes(capId) && x.includes(1)) { found = true; return; }
        for (const item of x) if (Array.isArray(item)) walk(item);
      };
      const arr = unwrapVal(mProto);
      walk(arr || Object.values(mProto || {}));
      return found;
    } catch (_) {
      return false;
    }
  }

  function getDefaultMediaResolutionForModel(modelId) {
    const meta = getModelMeta(modelId);
    if (meta && typeof meta.supportsMediaRes === 'boolean') {
      return meta.supportsMediaRes ? 3 : null;
    }
    const mProto = state.modelProtos?.get?.(modelId);
    if (mProto) return modelProtoHasCap(mProto, 43) ? 3 : null;
    return null;
  }

  function isThinkingOffError(err) {
    if (!err) return false;
    if (err.status === 400 || err.code === 3) return true;
    const msg = String(err.details || err.message || err || '');
    return /\b400\b|INVALID_ARGUMENT|invalid.*thinking|thinking.*(invalid|not.?support|unsupported|disabled)|budget.*0/i.test(msg);
  }

  function classifyWaa403(err, snapshot = state) {
    if (!err) return { is403: false, isColdWaa: false, isRetryable: false };
    const msg = String(err.details || err.message || err || '');
    const is403 = err.status === 403 || err.code === 7 || /\b403\b|permission/i.test(msg);
    if (!is403) return { is403: false, isColdWaa: false, isRetryable: false };
    const warmupDelta = Number(snapshot?.warmupDelta || 0);
    const tokenLen = Number(snapshot?.lastWaaTokenLen || 0);
    const seenTrustedInput = Boolean(snapshot?.seenTrustedInput);
    const waaWarmed = Boolean(snapshot?.waaConfirmedWarm) || warmupDelta >= 45 || tokenLen > 1530;
    const isColdWaa = !seenTrustedInput && !waaWarmed;
    return { is403: true, isColdWaa, isRetryable: !isColdWaa };
  }

  const SAFETY_CATEGORIES = [7, 8, 9, 10];

  function normalizeSafetyThreshold(val) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n) || n < 1 || n > 5) return 5;
    return n;
  }

  function buildSafetySettings(overrideMap = null) {
    const map = overrideMap || Z.db?.store?.prefs?.safetySettings || {};
    return SAFETY_CATEGORIES.map((cat) => [
      null,
      null,
      cat,
      normalizeSafetyThreshold(map[cat] ?? map[String(cat)] ?? 5),
    ]);
  }

  function getEffectiveMediaResolution(modelId = null) {
    const prefs = Z.db?.store?.prefs || {};
    const targetModelId = modelId || prefs.modelId;
    const defMr = getDefaultMediaResolutionForModel(targetModelId);
    if (!defMr) return null;
    const prefMr = Number(prefs.mediaResolution);
    if (prefMr === 1 || prefMr === 2 || prefMr === 3) return prefMr;
    return null;
  }

  function normalizeStopSequences(raw) {
    let items = [];
    if (Array.isArray(raw)) items = raw;
    else if (typeof raw === 'string') items = raw.split(/\r?\n|,/);
    const out = [];
    const seen = new Set();
    for (let i = 0; i < items.length && out.length < 5; i++) {
      const s = String(items[i] ?? '').trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  function buildGenerationConfig(modelId = null) {
    const prefs = Z.db?.store?.prefs || {};
    const targetModelId = modelId || prefs.modelId;
    const meta = getModelMeta(targetModelId);
    const modelCap = (typeof meta?.maxOutTokens === 'number' && Number.isFinite(meta.maxOutTokens) && meta.maxOutTokens > 0)
      ? Math.round(meta.maxOutTokens)
      : 65536;
    let maxTok = modelCap;
    if (prefs.maxOutputTokens !== null && prefs.maxOutputTokens !== undefined && prefs.maxOutputTokens !== '') {
      const rawMax = Number(prefs.maxOutputTokens);
      if (Number.isFinite(rawMax)) {
        maxTok = Math.max(1, Math.min(modelCap, Math.round(rawMax)));
      }
    }
    const defTemp = (typeof meta?.defaultTemp === 'number' && Number.isFinite(meta.defaultTemp)) ? meta.defaultTemp : 1;
    let temp = defTemp;
    if (prefs.temperature !== null && prefs.temperature !== undefined && prefs.temperature !== '') {
      const rawTemp = Number(prefs.temperature);
      if (Number.isFinite(rawTemp)) {
        temp = Math.max(0, Math.min(2, Math.round(rawTemp * 1000) / 1000));
      }
    }
    const defTopP = (typeof meta?.defaultTopP === 'number' && Number.isFinite(meta.defaultTopP)) ? meta.defaultTopP : 0.95;
    let topP = defTopP;
    if (prefs.topP !== null && prefs.topP !== undefined && prefs.topP !== '') {
      const rawTopP = Number(prefs.topP);
      if (Number.isFinite(rawTopP)) {
        topP = Math.max(0, Math.min(1, Math.round(rawTopP * 1000) / 1000));
      }
    }
    const lvl = getEffectiveThinkingLevel(targetModelId);
    const mr = getEffectiveMediaResolution(targetModelId);
    const stops = normalizeStopSequences(prefs.stopSequences);
    const cfg = [null, stops, null, maxTok, temp, topP, 64];
    if (lvl && lvl !== 6) {
      while (cfg.length < 16) cfg.push(null);
      const wireLvl = (lvl === 5 || lvl === 7) ? 'XHIGH' : lvl;
      cfg[16] = [true, null, null, wireLvl];
    } else if (lvl === 6) {
      while (cfg.length < 16) cfg.push(null);
      cfg[16] = [false, null, null, 6];
    }
    if (mr) {
      while (cfg.length < 17) cfg.push(null);
      cfg[17] = mr;
    }
    return cfg;
  }

  function isActivePayloadTurn(m) {
    return Boolean(m && !m.hidden && (
      (m.text || '').trim().length > 0
      || (Array.isArray(m.attachments) && m.attachments.some(a => a && !a.hidden))
    ));
  }

  function validateSliceForGeneration(rawSlice, { isComposerSubmit = false, checkLastNonHidden = isComposerSubmit } = {}) {
    const slice = Array.isArray(rawSlice) ? rawSlice : [];
    let lastActiveTurn = null;
    let lastNonHiddenTurn = null;
    for (let i = slice.length - 1; i >= 0; i--) {
      const m = slice[i];
      if (!m || m.hidden) continue;
      if (!lastNonHiddenTurn) lastNonHiddenTurn = m;
      if (!lastActiveTurn && isActivePayloadTurn(m)) {
        lastActiveTurn = m;
        break;
      }
    }
    if (!lastActiveTurn) {
      return { ok: false, reason: 'empty', toast: 'Enter a message or attach a file first' };
    }
    if (lastActiveTurn.role !== 'user' || (checkLastNonHidden && lastNonHiddenTurn && lastNonHiddenTurn.role !== 'user')) {
      return {
        ok: false,
        reason: 'model-end',
        toast: isComposerSubmit
          ? 'Type a prompt or attach a file before running'
          : 'Cannot generate: last active turn must be a User message',
      };
    }
    return { ok: true, reason: '', toast: '' };
  }

  async function runGeneration(sliceEndIdx = null, opts = null) {
    return runGenerationCore({
      sliceEndIdx,
      dual: false,
      allowWhenUndecided: Boolean(opts?.allowWhenUndecided),
    });
  }

  async function runGenerationCore({ sliceEndIdx = null, dual = false, replaceMsgId = null, allowWhenUndecided = false, createTargets = null } = {}) {
    if (!Z.db?.store?.ready) await Z.db.initDb();
    const chat = Z.db.getActiveChat();
    if (!chat) return;
    const targetChatId = chat.id;
    if (state.activeStreams.has(targetChatId)) return;

    if (!state.liveFy || !state.reqCls || !state.zaFn || !state.waaTokenFn || !state.aa) {
      state.errorText = 'RPC transport is still initializing (please wait a moment).';
      Z.emit('rpc:status');
      return;
    }

    // Acquire lock immediately before any await (draft/Drive loading) so double-clicks cannot spawn duplicates
    const prevStatusTone = state.statusTone;
    const prevStatusText = state.statusText;
    const prevErrorText = state.errorText;
    const masterJob = {
      isDual: Boolean(dual),
      subJobs: [],
      stream: null,
      modelMsg: null,
      cancelled: false,
      chatId: targetChatId,
      abortCtrl: typeof AbortController === 'function' ? new AbortController() : null,
    };
    state.activeStreams.set(targetChatId, masterJob);
    syncGlobalGeneratingFlag();
    state.errorText = '';
    state.statusTone = 'wait';
    state.statusText = dual ? 'Preparing parallel request...' : 'Preparing request...';
    Z.emit('rpc:generating', { chatId: targetChatId, generating: true, dual: Boolean(dual) });
    Z.emit('rpc:status');

    let isDualEvent = Boolean(dual);
    let isMulti = Boolean(dual);
    let anyErr = false;
    let allErr = false;
    let abortEarlyUnlock = false;

    try {
      const cachedMsgs = Z.db.store?.bodies?.get?.(targetChatId);
      const messages = Array.isArray(cachedMsgs) ? cachedMsgs : await Z.db.loadChatBody(targetChatId);
      if (masterJob.cancelled) return;

      const pairAdapter = Z.getTurnPairAdapter?.() || null;
      if (!allowWhenUndecided && pairAdapter?.findUndecidedGroup) {
        const undecidedGrp = pairAdapter.findUndecidedGroup(messages);
        if (undecidedGrp) {
          abortEarlyUnlock = true;
          state.activeStreams.delete(targetChatId);
          syncGlobalGeneratingFlag();
          state.statusTone = 'ok';
          state.statusText = 'Pick a variant first';
          Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: isDualEvent });
          Z.emit('rpc:status');
          if (Z.db.store.prefs.activeChatId === targetChatId) {
            pairAdapter.notifyUndecided?.(undecidedGrp);
          }
          return;
        }
      }

      const composerTa = Z.uiRefs?.composerTa;
      const draft = composerTa ? composerTa.value : '';
      const draftAtts = Z.db.getDraftAttachments?.(targetChatId) || [];
      let draftAppendedFast = false;
      if (sliceEndIdx === null && !replaceMsgId && (draft.trim() || draftAtts.length > 0)) {
        let draftText = draft;
        let workingDraftAtts = [...draftAtts];
        const beforeSendHooks = Z.getBeforeSendHooks?.() || [];
        if (beforeSendHooks.length) {
          const hookCtx = {
            chatId: targetChatId,
            chat,
            messages,
            draft: draftText,
            attachments: workingDraftAtts,
            dual: Boolean(dual),
            signal: masterJob.abortCtrl?.signal || null,
            masterJob,
            setStatus: (txt) => {
              if (state.activeStreams.get(targetChatId) === masterJob) {
                state.statusText = String(txt || '');
                Z.emit('rpc:status');
              }
            },
          };
          for (const hook of beforeSendHooks) {
            let res;
            try {
              const maybeRes = hook(hookCtx);
              res = (maybeRes && typeof maybeRes.then === 'function') ? await maybeRes : maybeRes;
            } catch (hookErr) {
              res = { abort: true, toast: String(hookErr?.message || hookErr || 'Send cancelled') };
            }
            if (masterJob.cancelled || res === false || (res && res.abort)) {
              abortEarlyUnlock = true;
              const stillOwned = state.activeStreams.get(targetChatId) === masterJob;
              if (stillOwned) {
                state.activeStreams.delete(targetChatId);
                syncGlobalGeneratingFlag();
              }
              if (state.statusTone === 'wait') {
                state.statusTone = prevStatusTone;
                state.statusText = prevStatusText;
                state.errorText = prevErrorText;
              }
              if (stillOwned) {
                Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: isDualEvent });
              }
              Z.emit('rpc:status');
              if (!masterJob.cancelled && Z.db.store.prefs.activeChatId === targetChatId) {
                if (res && typeof res === 'object' && res.toast) Z.io?.showToast?.(String(res.toast));
                Z.uiRefs?.composerTa?.focus?.();
              }
              return;
            }
            if (res && typeof res === 'object') {
              if (typeof res.draft === 'string') hookCtx.draft = res.draft;
              if (Array.isArray(res.attachments)) hookCtx.attachments = res.attachments;
              if (Array.isArray(res.extraAttachments) && res.extraAttachments.length) {
                hookCtx.attachments = [...hookCtx.attachments, ...res.extraAttachments];
              }
            }
          }
          draftText = hookCtx.draft;
          workingDraftAtts = hookCtx.attachments;
        }
        for (const a of workingDraftAtts) {
          if (a?._uploadPromise) {
            state.statusText = `Uploading ${a.name || 'file'} to Drive...`;
            Z.emit('rpc:status');
            try { await a._uploadPromise; } catch (_) {}
            if (masterJob.cancelled) return;
          }
        }
        const finalAtts = workingDraftAtts.map(a => Z.db.serializeAttachment(a)).filter(Boolean);
        const hasDraftPayload = draftText.trim().length > 0 || finalAtts.some(a => a && !a.hidden);
        if (!hasDraftPayload) {
          abortEarlyUnlock = true;
          state.activeStreams.delete(targetChatId);
          syncGlobalGeneratingFlag();
          if (state.statusTone === 'wait' && /Preparing|Uploading/.test(state.statusText || '')) {
            state.statusTone = prevStatusTone;
            state.statusText = prevStatusText;
            state.errorText = prevErrorText;
          }
          Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: isDualEvent });
          Z.emit('rpc:status');
          if (Z.db.store.prefs.activeChatId === targetChatId) {
            Z.io?.showToast?.('Enter a message or attach a file first');
            Z.uiRefs?.composerTa?.focus?.();
          }
          return;
        }
        const userMsg = {
          id: uid('msg'),
          role: 'user',
          text: draftText,
          timestamp: Date.now(),
        };
        if (finalAtts.length) userMsg.attachments = finalAtts;
        messages.push(userMsg);
        chat.updatedAt = Date.now();
        chat.messageCount = messages.length;
        Z.db.markChatDirty(targetChatId);
        if (composerTa) {
          composerTa.value = '';
          if (composerTa.dataset?.zsVcActive === '1' && Z.perf?.setTextareaValue) {
            Z.perf.setTextareaValue(composerTa, '');
          } else {
            Z.dom.autoResize(composerTa, 18, 210);
          }
        }
        Z.db.setChatDraft?.(targetChatId, '', false);
        Z.db.setDraftAttachments?.(targetChatId, [], true);
        Z.ui?.renderComposerAttachments?.();
        Z.tokens?.scheduleDraftTokenRefresh?.();
        if (Z.turns?.appendTurnCard && Z.uiRefs?.chatCol?.querySelector('.zs-turn, .zs-turn-pair') && Z.db.store.prefs.activeChatId === targetChatId) {
          Z.turns.appendTurnCard(userMsg);
          draftAppendedFast = true;
        } else if (Z.db.store.prefs.activeChatId === targetChatId) {
          Z.emit('chat:render');
        }
      }

      let repMsg = null;
      let repIdx = -1;
      let rawSlice;
      if (replaceMsgId) {
        repIdx = messages.findIndex(m => m && m.id === replaceMsgId);
        if (repIdx < 0) return;
        repMsg = messages[repIdx];
        const skipIds = pairAdapter?.getSkipIdsForReplace?.(messages, repMsg) || null;
        if (skipIds && skipIds.size > 0) isDualEvent = true;
        rawSlice = messages.slice(0, repIdx).filter(m => m && (!skipIds || !skipIds.has(m.id)));
      } else {
        rawSlice = sliceEndIdx !== null ? messages.slice(0, sliceEndIdx + 1) : messages.slice();
      }

      const usedModelId = Z.db.store.prefs.modelId;
      const usedModelName = getModelDisplayName(usedModelId);
      const isComposerSubmit = sliceEndIdx === null && !replaceMsgId;
      const sliceCheck = validateSliceForGeneration(rawSlice, {
        isComposerSubmit,
        checkLastNonHidden: !replaceMsgId,
      });
      if (!sliceCheck.ok) {
        if (draftAppendedFast && Z.db.store.prefs.activeChatId === targetChatId) Z.emit('chat:render');
        abortEarlyUnlock = true;
        state.activeStreams.delete(targetChatId);
        syncGlobalGeneratingFlag();
        if (state.statusTone === 'wait' && /Preparing/.test(state.statusText || '')) {
          state.statusTone = prevStatusTone;
          state.statusText = prevStatusText;
          state.errorText = prevErrorText;
        }
        Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: isDualEvent });
        Z.emit('rpc:status');
        if (Z.db.store.prefs.activeChatId === targetChatId) {
          Z.io?.showToast?.(sliceCheck.toast);
          if (isComposerSubmit) Z.uiRefs?.composerTa?.focus?.();
        }
        return;
      }

      // Disarm any pending background-warmup recovery wake listener once a real request starts
      if (state.waaReady && state.statusTone !== 'ok') cleanupWaaWarmupMonitor();

      // Create target model cards with pending status indicator first
      Z.uiState.editingTurnId = null;
      state.unreadReadyChats.delete(targetChatId);

      const makeFreshModelMsg = (extra = null) => ({
        id: uid('msg'),
        role: 'model',
        text: '',
        thought: '',
        modelId: usedModelId,
        modelName: usedModelName,
        timestamp: Date.now(),
        isStreaming: true,
        ...(extra || {}),
      });

      const subJobs = [];
      if (repMsg) {
        repMsg.text = '';
        repMsg.thought = '';
        repMsg.modelId = usedModelId;
        repMsg.modelName = usedModelName;
        repMsg.timestamp = Date.now();
        repMsg.isStreaming = true;
        delete repMsg.attachments;
        delete repMsg.groundingData;
        delete repMsg.promptFeedback;
        delete repMsg.errorMessage;
        delete repMsg.durationMs;
        delete repMsg.thoughtTokenCount;
        delete repMsg.candidatesTokenCount;
        delete repMsg.thoughtStartAt;
        delete repMsg.firstTextAt;
        delete repMsg.thoughtEndAt;
        delete repMsg.finishReason;
        delete repMsg.maxTokensDismissed;
        const sj = { stream: null, modelMsg: repMsg, sideLabel: repMsg.abSide || '', cancelled: false, incomingImgPromises: [], hadErr: false, done: false };
        subJobs.push(sj);
        masterJob.subJobs = subJobs;
        masterJob.modelMsg = repMsg;
        Z.db.markChatDirty(targetChatId);
        if (Z.db.store.prefs.activeChatId === targetChatId) {
          if (!Z.turns?.patchTurnCard?.(repMsg.id)) Z.emit('chat:render');
        }
      } else if (typeof createTargets === 'function') {
        const custom = createTargets({ makeFreshModelMsg, messages, chat, sliceEndIdx, targetChatId });
        if (custom && Array.isArray(custom.subJobs) && custom.subJobs.length) {
          subJobs.push(...custom.subJobs);
          if (custom.isMulti || custom.subJobs.length > 1) {
            isDualEvent = true;
            masterJob.isDual = true;
          }
          masterJob.subJobs = subJobs;
          masterJob.modelMsg = subJobs[0].modelMsg;
        }
      } else {
        const modelMsg = makeFreshModelMsg();
        const sj = { stream: null, modelMsg, sideLabel: '', cancelled: false, incomingImgPromises: [], hadErr: false, done: false };
        subJobs.push(sj);
        masterJob.subJobs = subJobs;
        masterJob.modelMsg = modelMsg;
        if (sliceEndIdx !== null) {
          messages.splice(sliceEndIdx + 1, 0, modelMsg);
          chat.updatedAt = Date.now();
          chat.messageCount = messages.length;
          Z.db.markChatDirty(targetChatId);
          if (Z.db.store.prefs.activeChatId === targetChatId) Z.emit('chat:render');
        } else {
          messages.push(modelMsg);
          chat.updatedAt = Date.now();
          chat.messageCount = messages.length;
          Z.db.markChatDirty(targetChatId);
          if (Z.turns?.appendTurnCard && Z.uiRefs?.chatCol?.querySelector('.zs-turn, .zs-turn-pair') && Z.db.store.prefs.activeChatId === targetChatId) {
            Z.turns.appendTurnCard(modelMsg);
          } else if (Z.db.store.prefs.activeChatId === targetChatId) {
            Z.emit('chat:render');
          }
        }
      }

      const hideTh = Boolean(Z.db.store.prefs?.hideThoughtsCtx);
      const preparedContents = [];
      let firstActiveMsg = null;
      for (const m of rawSlice) {
        if (masterJob.cancelled) return;
        if (m.hidden) continue;
        const parts = [];
        if (Array.isArray(m.attachments) && m.attachments.length) {
          for (const a of m.attachments) {
            if (masterJob.cancelled) return;
            if (!a || a.hidden) continue;
            if (a.kind === 'text') {
              parts.push([null, formatTextAttachmentForModel(a)]);
            } else if (a.kind === 'image' || a.kind === 'pdf' || a.kind === 'video' || a.kind === 'audio') {
              const curAcctEmail = String(getAccountInfo()?.email || '').trim();
              const foreignDrive = isDriveForeignToAccount(a);
              let activeDriveId = foreignDrive ? '' : (a.driveId || '');
              const overInline = Number(a.size) > 25 * 1024 * 1024;
              if (!activeDriveId && a.mediaId && (shouldUploadAttachmentToDrive(a) || overInline)) {
                try {
                  const rec = await Z.db.getMediaRecord(a.mediaId);
                  if (rec?.blob) {
                    state.statusText = `Uploading ${a.name || 'media'} to Drive...`;
                    Z.emit('rpc:status');
                    const up = await uploadBlobToDrive({ blob: rec.blob, name: a.name, mimeType: a.mimeType, sha256: a.sha256 || rec.sha256 });
                    if (up?.driveId) {
                      a.driveId = up.driveId;
                      if (up.driveOwner || curAcctEmail) a.driveOwner = up.driveOwner || curAcctEmail;
                      activeDriveId = up.driveId;
                      Z.db.markChatDirty(targetChatId);
                    }
                  }
                } catch (errUp) {
                  if (overInline) throw new Error(`File "${a.name || 'file'}" (>25 MB) needs Google Drive upload on current account: ${errUp?.message || errUp}`);
                }
                if (masterJob.cancelled) return;
              } else if (activeDriveId && !a.driveOwner && curAcctEmail) {
                a.driveOwner = curAcctEmail;
              }
              if (!activeDriveId && !a.mediaId && foreignDrive) {
                throw new Error(`"${a.name || 'file'}" belongs to ${a.driveOwner} on Google Drive and has no local copy in IndexedDB.`);
              }
              if (activeDriveId) {
                parts.push([null, null, null, null, null, [activeDriveId]]);
              } else if (a.mediaId) {
                if (overInline) throw new Error(`File "${a.name || 'file'}" exceeds 25 MB inline limit and failed Drive upload.`);
                const b64 = await Z.db.getMediaBase64(a.mediaId);
                if (b64) {
                  parts.push([null, null, [a.mimeType || 'application/octet-stream', b64]]);
                }
                if (masterJob.cancelled) return;
              }
            }
          }
        }
        const thExcl = Z.tokens?.isThoughtExcluded
          ? Z.tokens.isThoughtExcluded(m)
          : (typeof m.thoughtHidden === 'boolean' ? m.thoughtHidden : Boolean(hideTh && !m.shielded));
        const skipText = Boolean(thExcl && m.thought && !(m.text || '').trim());
        const effText = skipText ? '' : (Z.tokens?.getEffectiveMessageText ? Z.tokens.getEffectiveMessageText(m) : (m.text || ''));
        if (effText.length) parts.push([null, effText]);
        if (parts.length) {
          if (!firstActiveMsg) firstActiveMsg = m;
          preparedContents.push([parts, m.role]);
        }
      }
      if (!preparedContents.length) {
        for (const sj of subJobs) sj.modelMsg.errorMessage = 'No non-empty active messages or attachments to send.';
        allErr = true;
        return;
      }
      if (preparedContents[0]?.[1] === 'model' && firstActiveMsg?.isCompactSummary) {
        preparedContents.unshift([[[null, '[Compacted conversation history]']], 'user']);
      }

      const prefs = Z.db.store.prefs;
      const safety = buildSafetySettings();
      const genCfg = buildGenerationConfig();
      const sysPrompt = Z.db.getActiveSystemPrompt(chat);
      const sysPart = sysPrompt && sysPrompt.text.trim() ? [[[null, sysPrompt.text]], 'user'] : null;

      const isGemma = /^models\/gemma/i.test(String(usedModelId || ''));
      const runPrefs = Z.db.store.prefs;
      const tools = [];
      if (!isGemma && runPrefs.useCodeExecution) tools.push([[]]);
      if (!isGemma && runPrefs.useGoogleSearch) tools.push([null, null, null, []]);
      if (runPrefs.useUrlContext) tools.push([null, null, null, null, null, null, null, []]);
      let reqCtx = null;
      if (tools.length > 0) {
        let tz = 'UTC';
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (_) {}
        reqCtx = [[null, null, tz], null, true];
      }

      isMulti = subJobs.length > 1 || Boolean(masterJob.isDual);
      state.statusText = isMulti ? 'Streaming parallel...' : 'Streaming...';
      Z.emit('rpc:status');

      const cloneContentsForSubJob = () => (
        subJobs.length > 1
          ? preparedContents.map(([ps, r]) => [ps.map(p => (Array.isArray(p) ? p.slice() : p)), r])
          : preparedContents
      );

      const syncDualProgressStatus = () => {
        if (!isMulti || masterJob.cancelled) return;
        const left = subJobs.filter(x => !x.done).map(x => x.sideLabel || '#');
        if (left.length > 0) {
          state.statusTone = 'wait';
          state.statusText = `Streaming (${left.join('+')} left)...`;
          Z.emit('rpc:status');
        }
      };

      const executeSubJob = async (sj) => {
        const modelMsg = sj.modelMsg;
        const jobContents = cloneContentsForSubJob();
        const streamFeedback = { finishReason: 0, finishMessage: '', ratings: [] };
        const tStart = performance.now();

        const ensureGroundingData = () => {
          if (!modelMsg.groundingData) {
            modelMsg.groundingData = { chunks: [], supports: [], queries: [], searchSuggestions: [], urls: [], liveStatus: '' };
          }
          return modelMsg.groundingData;
        };
        const mergeUniqueStrings = (target, items) => {
          for (const s of items || []) {
            if (typeof s === 'string' && s.trim() && !target.includes(s.trim())) target.push(s.trim());
          }
        };
        const upsertUrlStatus = (target, url, status) => {
          if (!url) return;
          const existing = target.find(x => x.url === url);
          if (existing) {
            if (status && (status !== 'PENDING' || !existing.status)) existing.status = status;
          } else {
            target.push({ url, status: status || 'PENDING' });
          }
        };
        const mergeSuggestions = (target, items) => {
          for (const it of items || []) {
            if (!it?.query || !it?.url) continue;
            if (!target.some(x => x.query === it.query && x.url === it.url)) target.push({ query: it.query, url: it.url });
          }
        };
        const mergeSupports = (target, items) => {
          for (const s of items || []) {
            if (!s || !Number.isFinite(s.endByte) || !s.chunkIndices?.length) continue;
            const key = `${s.endByte}:${s.chunkIndices.join(',')}`;
            if (!target.some(x => `${x.endByte}:${x.chunkIndices.join(',')}` === key)) {
              target.push({ startByte: s.startByte || 0, endByte: s.endByte, text: s.text || '', chunkIndices: s.chunkIndices.slice() });
            }
          }
        };

        const finalizeBlockedTurn = (reason, extraMessage = '') => {
          const hasAns = (modelMsg.text || '').trim().length > 0;
          const hasThought = (modelMsg.thought || '').trim().length > 0;
          let stage = 'zero';
          if (hasAns) {
            stage = 'answer';
            if (!modelMsg.text.trimEnd().endsWith('...')) {
              modelMsg.text = modelMsg.text.replace(/\s+$/, '') + '\n...';
            }
          } else if (hasThought) {
            stage = 'thought';
            modelMsg.text = '...';
          } else {
            stage = 'zero';
            modelMsg.text = '...';
          }
          const codeLabel = BLOCK_REASON_LABELS.get(reason) || `BLOCKED (${reason})`;
          modelMsg.promptFeedback = {
            finishReason: reason,
            codeLabel,
            rescueStage: stage,
            finishMessage: extraMessage || streamFeedback.finishMessage || '',
            ratings: streamFeedback.ratings.slice(),
            isLowRisk: !streamFeedback.ratings.some(r => r.probability >= 3),
            dismissed: false,
          };
          delete modelMsg.errorMessage;
          if (!isMulti) {
            state.errorText = '';
            state.statusTone = 'err';
            state.statusText = `Blocked · ${codeLabel}`;
          }
        };

        let activeGenCfg = Array.isArray(genCfg) ? genCfg.slice() : buildGenerationConfig(usedModelId);
        let activeThinkingLevel = getEffectiveThinkingLevel(usedModelId);
        let thinkingFallbackUsed = false;

        const attemptRpc = async () => {
          const aaReady = getAaReadyPromise(state.aa);
          if (aaReady) await aaReady;
          const buildReq = (tok) => new state.reqCls(
            tools.length > 0
              ? [usedModelId, deepCloneJson(jobContents), deepCloneJson(safety), deepCloneJson(activeGenCfg), tok, deepCloneJson(sysPart), deepCloneJson(tools), null, null, null, true, null, null, deepCloneJson(reqCtx)]
              : [usedModelId, deepCloneJson(jobContents), deepCloneJson(safety), deepCloneJson(activeGenCfg), tok, deepCloneJson(sysPart), [], null, null, null, true]
          );
          const req1 = buildReq(null);
          const hash = await state.zaFn(req1);
          const tok = await state.waaTokenFn(state.aa, hash);
          state.lastWaaTokenLen = String(tok || '').length;
          if (state.warmupBaseLen > 0 && state.lastWaaTokenLen > 0) {
            state.warmupDelta = Math.max(state.warmupDelta, state.lastWaaTokenLen - state.warmupBaseLen);
          }
          if (state.warmupDelta >= 45 || state.lastWaaTokenLen > 1530) state.waaConfirmedWarm = true;
          const req2 = buildReq(tok);

          let lastSaveTs = performance.now();
          const stallMs = Number(state.streamStallTimeoutMs) > 0 ? Number(state.streamStallTimeoutMs) : STREAM_STALL_TIMEOUT_MS;
          return new Promise((resolve, reject) => {
            if (masterJob.cancelled || sj.cancelled) { resolve(); return; }
            const st = state.liveFy.generateContent(req2, {});
            sj.stream = st;
            if (!isMulti) masterJob.stream = st;

            let settled = false;
            let stallTimer = null;
            const clearStall = () => {
              if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
            };
            const armStall = () => {
              clearStall();
              stallTimer = setTimeout(() => {
                if (settled) return;
                settled = true;
                try { st?.cancel?.(); } catch (_) {}
                const stallErr = new Error(`Stream stalled (no data for ${Math.round(stallMs / 1000)}s)`);
                stallErr.noRetry = true;
                stallErr.isStreamStall = true;
                reject(stallErr);
              }, stallMs);
            };
            armStall();

            st.on('data', (resp) => {
              if (settled || masterJob.cancelled || sj.cancelled) return;
              armStall();
              const piece = parseChunkParts(resp);
              if (piece.toolCalls?.length) {
                const gnd = ensureGroundingData();
                for (const tc of piece.toolCalls) {
                  if (tc.urls?.length) {
                    for (const u of tc.urls) upsertUrlStatus(gnd.urls, u, 'PENDING');
                    gnd.liveStatus = tc.urls.length > 1 ? 'Reading URLs...' : 'Reading URL...';
                  }
                  if (tc.queries?.length) {
                    mergeUniqueStrings(gnd.queries, tc.queries);
                    gnd.liveStatus = 'Searching Google...';
                  }
                }
              }
              if (piece.urlContextMetadata?.length) {
                const gnd = ensureGroundingData();
                for (const um of piece.urlContextMetadata) upsertUrlStatus(gnd.urls, um.url, um.status);
              }
              if (piece.searchSuggestions?.length) {
                const gnd = ensureGroundingData();
                mergeSuggestions(gnd.searchSuggestions, piece.searchSuggestions);
              }
              if (piece.grounding) {
                const gnd = ensureGroundingData();
                if (piece.grounding.chunks?.length) gnd.chunks = piece.grounding.chunks;
                if (piece.grounding.supports?.length) mergeSupports(gnd.supports, piece.grounding.supports);
                if (piece.grounding.queries?.length) mergeUniqueStrings(gnd.queries, piece.grounding.queries);
                if (piece.grounding.searchSuggestions?.length) mergeSuggestions(gnd.searchSuggestions, piece.grounding.searchSuggestions);
              }
              if (piece.thought) {
                if (!modelMsg.thoughtStartAt) modelMsg.thoughtStartAt = Date.now();
                modelMsg.thought = (modelMsg.thought || '') + piece.thought;
              }
              if (piece.images?.length) {
                for (const im of piece.images) {
                  const imgIdx = (modelMsg.attachments?.length || 0) + sj.incomingImgPromises.length + 1;
                  const pSave = (async () => {
                    try {
                      const blob = base64ToBlob(im.base64, im.mimeType);
                      const rec = await Z.db.saveMediaBlob({
                        blob,
                        mimeType: im.mimeType,
                        name: `generated_${imgIdx}.${(im.mimeType.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'png'}`,
                        kind: 'image',
                      });
                      if (rec) {
                        if (!Array.isArray(modelMsg.attachments)) modelMsg.attachments = [];
                        modelMsg.attachments.push({
                          id: uid('att'),
                          kind: 'image',
                          name: rec.name,
                          mimeType: rec.mimeType,
                          size: rec.size,
                          sha256: rec.sha256,
                          mediaId: rec.id,
                        });
                        if (Z.db.store.prefs.activeChatId === targetChatId) {
                          Z.emit('turn:stream', { chatId: targetChatId, msg: modelMsg });
                        }
                      }
                    } catch (_) {}
                  })();
                  sj.incomingImgPromises.push(pSave);
                }
              }
              if (piece.text) {
                if (!modelMsg.firstTextAt) modelMsg.firstTextAt = Date.now();
                modelMsg.text += piece.text;
                if (modelMsg.groundingData?.liveStatus) modelMsg.groundingData.liveStatus = '';
              }
              if (piece.finishReason > 0) streamFeedback.finishReason = piece.finishReason;
              if (piece.promptBlockReason > 0 && !streamFeedback.finishReason) {
                streamFeedback.finishReason = PROMPT_FEEDBACK_BLOCK_MAP.get(piece.promptBlockReason) || 8;
              }
              if (piece.finishMessage) streamFeedback.finishMessage = piece.finishMessage;
              if (piece.ratings?.length) mergeSafetyRatings(streamFeedback.ratings, piece.ratings);
              if (piece.usage) {
                if (Number.isFinite(piece.usage.thoughtTokens) && piece.usage.thoughtTokens > 0) {
                  modelMsg.thoughtTokenCount = piece.usage.thoughtTokens;
                }
                if (Number.isFinite(piece.usage.candidatesTokens) && piece.usage.candidatesTokens > 0) {
                  modelMsg.candidatesTokenCount = piece.usage.candidatesTokens;
                }
              }
              if (Z.db.store.prefs.activeChatId === targetChatId) {
                Z.emit('turn:stream', { chatId: targetChatId, msg: modelMsg });
              }
              const now = performance.now();
              if (now - lastSaveTs > 500) {
                Z.db.markChatDirty(targetChatId);
                lastSaveTs = now;
              }
            });
            st.on('error', (err) => {
              clearStall();
              if (settled) return;
              settled = true;
              reject(err);
            });
            st.on('end', () => {
              clearStall();
              if (settled) return;
              settled = true;
              resolve();
            });
          });
        };

        try {
          for (let attempt = 0; attempt < 4; attempt++) {
            try {
              await attemptRpc();
              break;
            } catch (err1) {
              if (masterJob.cancelled || sj.cancelled) break;
              if (err1?.noRetry) throw err1;

              const rlCls = classifyRateLimitErr(err1);
              if (rlCls && rlCls.retryable === false) {
                if (err1 && typeof err1 === 'object' && !Object.isFrozen(err1)) {
                  err1.noRetry = true;
                  err1.rateLimitInfo = rlCls;
                  throw err1;
                }
                const wrapped = new Error(String(err1?.message || err1));
                wrapped.noRetry = true;
                wrapped.rateLimitInfo = rlCls;
                throw wrapped;
              }

              const hasPartial = Boolean(modelMsg.text || modelMsg.thought || modelMsg.attachments?.length);
              if (!thinkingFallbackUsed && activeThinkingLevel === 6 && !hasPartial && isThinkingOffError(err1)) {
                thinkingFallbackUsed = true;
                const meta = getModelMeta(usedModelId);
                if (meta) meta.supportsThinkingOff = false;
                state.thinkingOffUnsupportedModels.add(usedModelId);
                activeThinkingLevel = 4;
                if (!Array.isArray(activeGenCfg)) activeGenCfg = buildGenerationConfig(usedModelId);
                while (activeGenCfg.length < 16) activeGenCfg.push(null);
                activeGenCfg[16] = [true, null, null, 4];
                state.statusTone = 'wait';
                state.statusText = 'Thinking OFF unsupported — retrying as Minimal...';
                Z.emit('rpc:status');
                continue;
              }

              const waaCls = classifyWaa403(err1);
              if (waaCls.is403 && waaCls.isColdWaa) {
                err1.isColdWaa = true;
                err1.noRetry = true;
                state.statusTone = 'err';
                state.statusText = 'Cold WAA (403) — interact with page and retry';
                Z.emit('rpc:status');
                throw err1;
              }

              if (waaCls.is403 && waaCls.isRetryable && attempt < 2) {
                state.statusTone = 'wait';
                state.statusText = `Warming up WAA — retrying (${attempt + 1}/2)...`;
                Z.emit('rpc:status');
                await new Promise(r => setTimeout(r, attempt === 0 ? 1200 : 2200));
                if (masterJob.cancelled || sj.cancelled) break;
                modelMsg.text = '';
                modelMsg.thought = '';
                delete modelMsg.attachments;
                delete modelMsg.groundingData;
                streamFeedback.finishReason = 0;
                streamFeedback.finishMessage = '';
                streamFeedback.ratings = [];
                delete modelMsg.thoughtTokenCount;
                delete modelMsg.thoughtStartAt;
                delete modelMsg.firstTextAt;
                delete modelMsg.thoughtEndAt;
                delete modelMsg.finishReason;
                delete modelMsg.maxTokensDismissed;
              } else {
                throw err1;
              }
            }
          }
          if (!state.siteWiped) wipeOriginalSite();
          if (!state.waaReady || state.statusTone !== 'ok') cleanupWaaWarmupMonitor();
          state.waaReady = true;
          modelMsg.durationMs = Math.round(performance.now() - tStart);
          if (!masterJob.cancelled && !sj.cancelled) {
            const fr = streamFeedback.finishReason;
            const isZeroBlock = fr === 0 && (
              isPolicyErrorMessage(streamFeedback.finishMessage)
              || streamFeedback.ratings.some(r => r.probability >= 2)
            );
            const isBlocked = BLOCK_FINISH_REASONS.has(fr) || isZeroBlock;
            if (isBlocked) {
              finalizeBlockedTurn(fr || (isZeroBlock ? inferFinishReasonFromText(streamFeedback.finishMessage) : 8));
            } else {
              if (fr > 0) modelMsg.finishReason = fr;
              if (!isMulti) {
                if (fr === 2) {
                  state.statusTone = 'wait';
                  state.statusText = `Max tokens (${(modelMsg.durationMs / 1000).toFixed(2)}s)`;
                } else {
                  state.statusTone = 'ok';
                  state.statusText = `OK (${(modelMsg.durationMs / 1000).toFixed(2)}s)`;
                }
              }
            }
          }
        } catch (e) {
          if (!masterJob.cancelled && !sj.cancelled) {
            const errStr = extractErrBlob(e) || String(e?.details || e?.message || e);
            const rlCls = e?.rateLimitInfo || classifyRateLimitErr(e);
            const fr = streamFeedback.finishReason;
            modelMsg.durationMs = Math.round(performance.now() - tStart);
            if (BLOCK_FINISH_REASONS.has(fr) || (!rlCls && isPolicyErrorMessage(errStr))) {
              const reason = BLOCK_FINISH_REASONS.has(fr) ? fr : inferFinishReasonFromText(errStr);
              finalizeBlockedTurn(reason, errStr);
            } else {
              sj.hadErr = true;
              anyErr = true;
              const displayErr = rlCls ? `${rlCls.title}\n${errStr}\n${rlCls.detail}` : errStr;
              modelMsg.errorMessage = displayErr;
              if (!isMulti) {
                state.errorText = displayErr;
                state.statusTone = 'err';
                state.statusText = rlCls ? rlCls.title : 'RPC error';
              }
            }
          }
        } finally {
          sj.done = true;
          if (sj.incomingImgPromises.length) {
            try { await Promise.all(sj.incomingImgPromises); } catch (_) {}
          }
          if (modelMsg.thoughtStartAt && !modelMsg.firstTextAt && !modelMsg.thoughtEndAt) {
            modelMsg.thoughtEndAt = Date.now();
          }
          modelMsg.isStreaming = false;
          if (modelMsg.groundingData?.liveStatus) modelMsg.groundingData.liveStatus = '';
          if (isMulti) {
            if (Z.db.store.prefs.activeChatId === targetChatId) {
              Z.turns?.patchTurnCard?.(modelMsg.id);
            }
            syncDualProgressStatus();
          }
        }
      };

      await Promise.all(subJobs.map(sj => executeSubJob(sj)));
      allErr = subJobs.length > 0 && subJobs.every(x => x.hadErr);
      if (isMulti && !masterJob.cancelled) {
        if (allErr) {
          state.statusTone = 'err';
          state.statusText = 'RPC error';
        } else {
          const durs = subJobs.map(s => `${((s.modelMsg.durationMs || 0) / 1000).toFixed(2)}s`).join(' / ');
          state.statusTone = 'ok';
          state.statusText = `OK (${durs})`;
        }
      }
    } catch (e) {
      if (!masterJob.cancelled) {
        const errStr = extractErrBlob(e) || String(e?.details || e?.message || e);
        const rlCls = e?.rateLimitInfo || classifyRateLimitErr(e);
        const displayErr = rlCls ? `${rlCls.title}\n${errStr}\n${rlCls.detail}` : errStr;
        anyErr = true;
        allErr = true;
        state.errorText = displayErr;
        state.statusTone = 'err';
        state.statusText = rlCls ? rlCls.title : 'RPC error';
      }
    } finally {
      if (abortEarlyUnlock) return;
      for (const sj of masterJob.subJobs) {
        if (sj.incomingImgPromises?.length) {
          try { await Promise.all(sj.incomingImgPromises); } catch (_) {}
        }
        if (sj.modelMsg) {
          sj.modelMsg.isStreaming = false;
          if (sj.modelMsg.groundingData?.liveStatus) sj.modelMsg.groundingData.liveStatus = '';
        }
      }
      const stillOwnsLock = state.activeStreams.get(targetChatId) === masterJob;
      if (stillOwnsLock) {
        state.activeStreams.delete(targetChatId);
        syncGlobalGeneratingFlag();
      }
      const chatStillExists = Z.db.store.chats.some(c => c.id === targetChatId);
      if (chatStillExists) {
        Z.db.markChatDirty(targetChatId, true);
        if (masterJob.subJobs.length && !masterJob.cancelled && (Z.db.store.prefs.activeChatId !== targetChatId || document.hidden)) {
          if (Z.db.store.prefs.activeChatId !== targetChatId) {
            state.unreadReadyChats.add(targetChatId);
          }
          notifyBgGenerationDone(chat, !allErr);
        }
        if (Z.db.store.prefs.activeChatId === targetChatId) {
          let allPatched = masterJob.subJobs.length > 0;
          for (const sj of masterJob.subJobs) {
            if (!sj.modelMsg || !Z.turns?.patchTurnCard?.(sj.modelMsg.id)) {
              allPatched = false;
            }
          }
          if (!allPatched) Z.emit('chat:render');
        }
      }
      if (stillOwnsLock || !state.activeStreams.has(targetChatId)) {
        Z.emit('rpc:generating', { chatId: targetChatId, generating: false, ok: !allErr && (!anyErr || isMulti), cancelled: masterJob.cancelled, dual: isDualEvent });
        Z.emit('rpc:status');
      }
    }
  }

  function stopGeneration(chatId = null) {
    const targetChatId = chatId || Z.db.getActiveChat()?.id;
    const job = targetChatId ? state.activeStreams.get(targetChatId) : null;
    if (!job) return;
    job.cancelled = true;
    try { job.abortCtrl?.abort(); } catch (_) {}
    const list = Array.isArray(job.subJobs) && job.subJobs.length ? job.subJobs : [job];
    for (const sj of list) {
      sj.cancelled = true;
      if (sj.stream && typeof sj.stream.cancel === 'function') {
        try { sj.stream.cancel(); } catch (_) {}
      }
      if (sj.modelMsg) {
        if (sj.modelMsg.thoughtStartAt && !sj.modelMsg.firstTextAt && !sj.modelMsg.thoughtEndAt) {
          sj.modelMsg.thoughtEndAt = Date.now();
        }
        sj.modelMsg.isStreaming = false;
      }
    }
    state.activeStreams.delete(targetChatId);
    syncGlobalGeneratingFlag();
    Z.db.markChatDirty(targetChatId, true);
    Z.emit('rpc:generating', { chatId: targetChatId, generating: false, cancelled: true, dual: Boolean(job.isDual) });
    if (Z.db.store.prefs.activeChatId === targetChatId) {
      let ok = list.length > 0;
      for (const sj of list) {
        if (!sj.modelMsg?.id || !Z.turns?.patchTurnCard?.(sj.modelMsg.id)) ok = false;
      }
      if (!ok) Z.emit('chat:render');
    }
  }

  function rerunTurn(idx) {
    const chat = Z.db.getActiveChat();
    const messages = Z.db.getActiveMessages();
    const m = messages[idx];
    if (!m || !chat || state.activeStreams.has(chat.id)) return;
    if (m.isCompactSummary) {
      Z.io?.showToast?.('Cannot rerun a compaction summary turn');
      return;
    }
    if (m.compactedIntoId) {
      Z.io?.showToast?.('Cannot rerun a compacted turn — restore compacted turns first');
      return;
    }
    if (m.hidden) {
      Z.io?.showToast?.('Cannot rerun a hidden turn — unhide it first');
      return;
    }
    const pairAdapter = Z.getTurnPairAdapter?.() || null;
    if (m.role === 'model') {
      const span = pairAdapter?.findSpanAt?.(messages, idx) || { start: idx, count: 1, paired: false };
      if (span.paired) {
        runGenerationCore({ replaceMsgId: m.id, allowWhenUndecided: true });
      } else if (idx > 0) {
        const check = validateSliceForGeneration(messages.slice(0, idx), { isComposerSubmit: false, checkLastNonHidden: true });
        if (!check.ok) {
          Z.io?.showToast?.(check.toast);
          return;
        }
        messages.splice(idx, 1);
        Z.db.markChatDirty(chat.id);
        runGenerationCore({ sliceEndIdx: idx - 1, allowWhenUndecided: false });
      }
    } else {
      const check = validateSliceForGeneration(messages.slice(0, idx + 1), { isComposerSubmit: false, checkLastNonHidden: true });
      if (!check.ok) {
        Z.io?.showToast?.(check.toast);
        return;
      }
      if (idx + 1 < messages.length && messages[idx + 1].role === 'model') {
        const span = pairAdapter?.findSpanAt?.(messages, idx + 1) || { start: idx + 1, count: 1, paired: false };
        const spanSlice = messages.slice(span.start, span.start + span.count);
        const touchesCompact = spanSlice.some((x) => Boolean(x?.isCompactSummary || x?.compactedIntoId));
        if (!touchesCompact) {
          messages.splice(idx + 1, span.count);
          Z.db.markChatDirty(chat.id);
        }
      }
      runGenerationCore({ sliceEndIdx: idx });
    }
  }

  function continueMaxTokensTurn(msgId) {
    const chat = Z.db.getActiveChat();
    const messages = Z.db.getActiveMessages();
    if (!chat || !Array.isArray(messages) || !msgId || state.activeStreams.has(chat.id)) return false;
    const undecidedGroup = Z.getTurnPairAdapter?.()?.findFirstUndecidedAbGroup?.(messages);
    if (undecidedGroup) {
      Z.getTurnPairAdapter?.()?.notifyUndecidedDualPair?.(undecidedGroup);
      return false;
    }
    const idx = messages.findIndex((x) => x && x.id === msgId);
    if (idx < 0) return false;
    const m = messages[idx];
    if (!m || m.isStreaming || m.hidden || Number(m.finishReason) !== 2) return false;
    let lastNonHiddenIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i] && !messages[i].hidden) {
        lastNonHiddenIdx = i;
        break;
      }
    }
    if (idx !== lastNonHiddenIdx) {
      Z.io?.showToast?.('Continue is only available on the latest response');
      return false;
    }
    m.maxTokensDismissed = true;
    const contMsg = {
      id: uid('msg'),
      role: 'user',
      text: 'Continue seamlessly from where you left off without repeating previous text.',
      timestamp: Date.now(),
    };
    messages.push(contMsg);
    chat.messageCount = messages.length;
    Z.db.markChatDirty(chat.id);
    if (Z.turns?.patchTurnCard) Z.turns.patchTurnCard(msgId);
    if (Z.turns?.appendTurnCard) Z.turns.appendTurnCard(contMsg);
    else Z.emit('chat:render');
    runGenerationCore({ sliceEndIdx: messages.length - 1 });
    return true;
  }

  // Defensive JSON deep-clone pattern adapted from cinkoxid/Remake-For-Ai-Studio-V2
  // to prevent Closure JSPB ownership collisions (Error: L inside zaFn) on reused arrays.
  function deepCloneJson(val) {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    try {
      return JSON.parse(JSON.stringify(val));
    } catch (_) {
      const cloneFallback = (v, seen) => {
        if (v === null || v === undefined || typeof v !== 'object') return v;
        if (seen.has(v)) return null;
        seen.add(v);
        if (Array.isArray(v)) return v.map((x) => cloneFallback(x, seen));
        const o = {};
        for (const k of Object.keys(v)) o[k] = cloneFallback(v[k], seen);
        return o;
      };
      return cloneFallback(val, new WeakSet());
    }
  }

  // Normalize legacy/shorthand sysPart shapes into MakerSuite Content proto [[[null, text]], 'user'].
  function normalizeSysPart(sysPart) {
    if (!sysPart) return null;
    if (typeof sysPart === 'string') return sysPart.trim() ? [[[null, sysPart]], 'user'] : null;
    if (!Array.isArray(sysPart)) return null;
    if (sysPart.length === 2 && Array.isArray(sysPart[0]) && typeof sysPart[1] === 'string') {
      const cloned = deepCloneJson(sysPart);
      const hasNonEmpty = cloned[0].some((p) => {
        if (typeof p === 'string') return p.trim().length > 0;
        if (Array.isArray(p) && typeof p[1] === 'string') return p[1].trim().length > 0;
        return Boolean(p);
      });
      return hasNonEmpty ? cloned : null;
    }
    if (sysPart.length === 2 && sysPart[0] === null && typeof sysPart[1] === 'string') {
      return sysPart[1].trim() ? [[[null, sysPart[1]]], 'user'] : null;
    }
    if (
      sysPart.length === 1
      && Array.isArray(sysPart[0])
      && sysPart[0].length === 2
      && sysPart[0][0] === null
      && typeof sysPart[0][1] === 'string'
    ) {
      return sysPart[0][1].trim() ? [[[null, sysPart[0][1]]], 'user'] : null;
    }
    return deepCloneJson(sysPart);
  }

  function sleepAbortable(ms, signal) {
    if (!signal) return new Promise((r) => setTimeout(r, ms));
    if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function extractInlineMediaDeep(rootVal, mimePrefix = 'image/', minLen = 64, dedupe = true) {
    const found = [];
    const seen = dedupe ? new Set() : null;
    const walk = (node, depth = 0) => {
      if (!node || depth > 14 || typeof node !== 'object') return;
      const arr = unwrapVal(node);
      if (Array.isArray(arr)) {
        if (
          typeof arr[0] === 'string'
          && arr[0].startsWith(mimePrefix)
          && typeof arr[1] === 'string'
          && arr[1].length > minLen
        ) {
          if (seen) {
            const sig = arr[0] + ':' + arr[1].length + ':' + arr[1].slice(0, 48);
            if (!seen.has(sig)) {
              seen.add(sig);
              found.push({ mimeType: arr[0], base64: arr[1] });
            }
          } else {
            found.push({ mimeType: arr[0], base64: arr[1] });
          }
          return;
        }
        for (let i = 0; i < arr.length; i++) walk(arr[i], depth + 1);
      }
    };
    walk(rootVal, 0);
    return found;
  }

  async function streamRawGenerateContent({
    modelId,
    contents,
    safetySettings = null,
    generationConfig = null,
    sysPart = null,
    tools = null,
    preserveStopSequences = false,
    signal = null,
    onChunk = null,
  } = {}) {
    if (!state.liveFy || !state.reqCls || !state.waaTokenFn || !state.zaFn || !state.aa) {
      throw new Error('RPC engine not ready');
    }
    if (!modelId) throw new Error('Model ID missing');
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const safety = Array.isArray(safetySettings) ? deepCloneJson(safetySettings) : buildSafetySettings();
    const genCfg = Array.isArray(generationConfig) ? deepCloneJson(generationConfig) : [null, [], null, null, 1, 0.95, 64];
    if (!preserveStopSequences) genCfg[1] = [];
    const normSysPart = normalizeSysPart(sysPart);
    const toolList = Array.isArray(tools) ? deepCloneJson(tools) : [];

    const out = {
      text: '',
      thought: '',
      images: [],
      audios: [],
      finishReason: 0,
      finishMessage: '',
      ratings: [],
      promptBlockReason: 0,
      blockLabel: '',
    };
    const seenImgSigs = new Set();
    let thinkingFallbackUsed = false;

    const attemptOnce = async () => {
      const aaReady = getAaReadyPromise(state.aa);
      if (aaReady) await aaReady;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

      const buildReq = (tok) => new state.reqCls(
        toolList.length > 0
          ? [modelId, deepCloneJson(contents), deepCloneJson(safety), deepCloneJson(genCfg), tok, deepCloneJson(normSysPart), deepCloneJson(toolList), null, null, null, true]
          : [modelId, deepCloneJson(contents), deepCloneJson(safety), deepCloneJson(genCfg), tok, deepCloneJson(normSysPart), [], null, null, null, true]
      );
      const req1 = buildReq(null);
      const hash = await state.zaFn(req1);
      const tok = await state.waaTokenFn(state.aa, hash);
      state.lastWaaTokenLen = String(tok || '').length;
      if (state.warmupBaseLen > 0 && state.lastWaaTokenLen > 0) {
        state.warmupDelta = Math.max(state.warmupDelta, state.lastWaaTokenLen - state.warmupBaseLen);
      }
      if (state.warmupDelta >= 45 || state.lastWaaTokenLen > 1530) state.waaConfirmedWarm = true;
      const req2 = buildReq(tok);

      const stallMs = Number(state.streamStallTimeoutMs) > 0 ? Number(state.streamStallTimeoutMs) : STREAM_STALL_TIMEOUT_MS;
      return new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const st = state.liveFy.generateContent(req2, {});
        let settled = false;
        let lastStatusErr = null;
        let stallTimer = null;
        const clearStall = () => {
          if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
        };
        const onAbort = () => {
          clearStall();
          if (settled) return;
          settled = true;
          try { st?.cancel?.(); } catch (_) {}
          reject(new DOMException('Aborted', 'AbortError'));
        };
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
        const cleanup = () => {
          clearStall();
          if (signal) signal.removeEventListener('abort', onAbort);
        };
        const armStall = () => {
          clearStall();
          stallTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            try { st?.cancel?.(); } catch (_) {}
            const stallErr = new Error(`Stream stalled (no data for ${Math.round(stallMs / 1000)}s)`);
            stallErr.noRetry = true;
            stallErr.isStreamStall = true;
            reject(stallErr);
          }, stallMs);
        };
        armStall();

        st.on('data', (resp) => {
          if (settled || signal?.aborted) return;
          armStall();
          const piece = parseChunkParts(resp);
          if (piece.thought) out.thought += piece.thought;
          if (piece.text) out.text += piece.text;

          const imgs = piece.images?.length ? piece.images : extractInlineMediaDeep(resp, 'image/', 64, true);
          for (const im of imgs) {
            if (!im?.base64 || !im?.mimeType) continue;
            const sig = im.mimeType + ':' + im.base64.length + ':' + im.base64.slice(0, 48);
            if (!seenImgSigs.has(sig)) {
              seenImgSigs.add(sig);
              out.images.push(im);
            }
          }
          const auds = piece.audios?.length ? piece.audios : extractInlineMediaDeep(resp, 'audio/', 8, false);
          if (auds.length) out.audios.push(...auds);
          piece.newAudios = auds;
          if (piece.finishReason > 0) out.finishReason = piece.finishReason;
          if (piece.promptBlockReason > 0 && !out.finishReason) {
            out.promptBlockReason = piece.promptBlockReason;
            out.finishReason = PROMPT_FEEDBACK_BLOCK_MAP.get(piece.promptBlockReason) || 8;
          }
          if (piece.finishMessage) out.finishMessage = piece.finishMessage;
          if (piece.ratings?.length) mergeSafetyRatings(out.ratings, piece.ratings);
          if (typeof onChunk === 'function') {
            try { onChunk(piece, out); } catch (_) {}
          }
        });
        st.on('status', (stObj) => {
          const code = Number(stObj?.code ?? 0);
          if (Number.isFinite(code) && code > 0) {
            const msg = String(stObj?.details || stObj?.message || `gRPC status ${code}`);
            const stErr = new Error(msg);
            stErr.code = code;
            stErr.details = stObj?.details || msg;
            lastStatusErr = stErr;
          }
        });
        st.on('error', (err) => { cleanup(); if (!settled) { settled = true; reject(err); } });
        st.on('end', () => {
          cleanup();
          if (!settled) {
            settled = true;
            if (lastStatusErr) reject(lastStatusErr);
            else resolve();
          }
        });
      });
    };

    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await attemptOnce();
        break;
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) throw err;
        if (err?.noRetry) throw err;
        const rlCls = classifyRateLimitErr(err);
        if (rlCls && rlCls.retryable === false) {
          if (err && typeof err === 'object' && !Object.isFrozen(err)) {
            err.noRetry = true;
            err.rateLimitInfo = rlCls;
            throw err;
          }
          const wrapped = new Error(String(err?.message || err));
          wrapped.noRetry = true;
          wrapped.rateLimitInfo = rlCls;
          throw wrapped;
        }
        const hasPartial = out.images.length > 0 || out.audios.length > 0 || out.text.length > 0;
        if (!thinkingFallbackUsed && genCfg[16]?.[3] === 6 && !hasPartial && isThinkingOffError(err)) {
          thinkingFallbackUsed = true;
          const meta = getModelMeta(modelId);
          if (meta) meta.supportsThinkingOff = false;
          state.thinkingOffUnsupportedModels.add(modelId);
          genCfg[16] = [true, null, null, 4];
          continue;
        }
        const waaCls = classifyWaa403(err);
        if (waaCls.is403 && waaCls.isColdWaa) {
          err.isColdWaa = true;
          err.noRetry = true;
          throw err;
        }
        if (waaCls.is403 && waaCls.isRetryable && !hasPartial && attempt < 2) {
          await sleepAbortable(attempt === 0 ? 1200 : 2200, signal);
          out.text = '';
          out.thought = '';
          out.images = [];
          out.audios = [];
          seenImgSigs.clear();
          out.finishReason = 0;
          out.finishMessage = '';
          out.ratings = [];
          out.promptBlockReason = 0;
          continue;
        }
        throw err;
      }
    }

    if (out.finishReason > 0 && BLOCK_FINISH_REASONS.has(out.finishReason)) {
      out.blockLabel = BLOCK_REASON_LABELS.get(out.finishReason) || `BLOCKED (${out.finishReason})`;
    } else if (out.finishReason === 0 && (isPolicyErrorMessage(out.finishMessage) || out.ratings.some(r => r.probability >= 2))) {
      const rsn = inferFinishReasonFromText(out.finishMessage);
      out.finishReason = rsn;
      out.blockLabel = BLOCK_REASON_LABELS.get(rsn) || 'BLOCKED';
    }
    return out;
  }

  function parseRpcErrorPayload(rawText, httpStatus = 0) {
    const st = Number(httpStatus) || 0;
    const prefix = st >= 400 ? `HTTP ${st}` : 'RPC error';
    const raw = String(rawText || '').trim();
    if (!raw) return { summary: prefix, violations: [], formatted: prefix, grpcCode: null };
    const clean = raw.replace(/^\)\]\}'\s*/, '').trim();
    const violations = [];
    const seenV = new Set();
    const addViolation = (field, desc) => {
      const f = field != null && String(field).trim() ? String(field).trim() : '';
      const d = desc != null && String(desc).trim() ? String(desc).trim() : '';
      if (!d && !f) return;
      const line = (f && d && !d.includes(f)) ? `${f}: ${d}` : (d || f);
      if (seenV.has(line)) return;
      seenV.add(line);
      violations.push(line);
    };
    const GRPC_NAMES = {
      3: 'INVALID_ARGUMENT',
      4: 'DEADLINE_EXCEEDED',
      5: 'NOT_FOUND',
      7: 'PERMISSION_DENIED',
      8: 'RESOURCE_EXHAUSTED',
      9: 'FAILED_PRECONDITION',
      13: 'INTERNAL',
      14: 'UNAVAILABLE',
      16: 'UNAUTHENTICATED',
    };
    const parseJspbJson = (src) => {
      try {
        return JSON.parse(src);
      } catch (origErr) {
        if (!src || (src[0] !== '[' && src[0] !== '{')) throw origErr;
        let out = '';
        let inStr = false;
        let esc = false;
        let prevSig = '';
        for (let i = 0; i < src.length; i++) {
          const ch = src[i];
          if (inStr) {
            out += ch;
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') { inStr = false; prevSig = '"'; }
            continue;
          }
          if (ch === '"') {
            inStr = true;
            out += ch;
            continue;
          }
          if (ch === ',' && (prevSig === '[' || prevSig === ',')) {
            out += 'null,';
            prevSig = ',';
            continue;
          }
          if (ch === ']' && prevSig === ',') {
            out += 'null]';
            prevSig = ']';
            continue;
          }
          out += ch;
          if (ch !== ' ' && ch !== '\t' && ch !== '\r' && ch !== '\n') prevSig = ch;
        }
        return JSON.parse(out);
      }
    };
    try {
      const parsed = parseJspbJson(clean);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const eo = (parsed.error && typeof parsed.error === 'object') ? parsed.error : parsed;
        const eStatus = eo.status ? String(eo.status) : '';
        const eMsg = eo.message ? String(eo.message).trim() : '';
        const details = Array.isArray(eo.details) ? eo.details : [];
        let quotaMetric = '';
        for (const d of details) {
          if (!d || typeof d !== 'object') continue;
          if (Array.isArray(d.fieldViolations)) {
            for (const fv of d.fieldViolations) addViolation(fv?.field, fv?.description);
          }
          if (Array.isArray(d.violations)) {
            for (const v of d.violations) {
              if (!quotaMetric && v?.quotaMetric) quotaMetric = String(v.quotaMetric).trim();
              addViolation(v?.subject || v?.quotaMetric || v?.type, v?.description);
            }
          }
          if (d.reason) addViolation(d.domain || '', `${d.reason}${d.metadata ? ' ' + JSON.stringify(d.metadata) : ''}`);
        }
        const head = `${prefix}${eStatus ? ` (${eStatus})` : ''}${eMsg ? `: ${eMsg}` : ''}`;
        const shown = violations.slice(0, 10).map(v => `\u2022 ${v}`);
        if (violations.length > 10) shown.push(`\u2022 ... (+${violations.length - 10} more)`);
        const resObj = {
          summary: head,
          violations,
          formatted: shown.length ? `${head}\n${shown.join('\n')}` : head,
          grpcCode: Number.isFinite(Number(eo.code)) ? Number(eo.code) : null,
        };
        if (quotaMetric) resObj.quotaMetric = quotaMetric;
        return resObj;
      }
      if (Array.isArray(parsed)) {
        let grpcCode = null;
        let topMsg = '';
        let resetAtMs = 0;
        let quotaMetric = '';
        const innerEnv = (parsed[0] == null && Array.isArray(parsed[1]) && typeof parsed[1][0] === 'number' && parsed[1][0] > 0 && parsed[1][0] < 20)
          ? parsed[1]
          : null;
        const rootEnv = innerEnv || parsed;
        if (typeof rootEnv[0] === 'number' && rootEnv[0] > 0 && rootEnv[0] < 20) grpcCode = rootEnv[0];
        if (typeof rootEnv[1] === 'string' && rootEnv[1].trim()) topMsg = rootEnv[1].trim();
        if (innerEnv && typeof innerEnv[2] === 'string' && innerEnv[2].trim()) {
          const reasonOrMetric = innerEnv[2].trim();
          if (reasonOrMetric !== topMsg && !reasonOrMetric.startsWith('type.googleapis.com/')) {
            const isMetric = /TokensPer|RequestsPer|ImagesPer|PerDay|PerMinute|quota|token_count|request_count/i.test(reasonOrMetric);
            if (isMetric) quotaMetric = reasonOrMetric;
            addViolation(isMetric ? 'quotaMetric' : 'reason', reasonOrMetric);
          }
        }
        const walkJspb = (node, depth = 0) => {
          if (!Array.isArray(node) || depth > 10 || violations.length >= 40) return;
          if (grpcCode === 8 && !resetAtMs && node.length === 1 && typeof node[0] === 'string' && /^1[7-9]\d{8}$/.test(node[0])) {
            const sec = Number(node[0]);
            if (sec >= 1700000000 && sec <= 2200000000) {
              resetAtMs = sec * 1000;
              addViolation('resetAt', new Date(resetAtMs).toISOString());
              return;
            }
          }
          if (
            node.length === 2
            && (node[0] === null || (typeof node[0] === 'string' && !node[0].startsWith('type.googleapis.com/')))
            && typeof node[1] === 'string'
          ) {
            const left = node[0];
            const right = node[1].trim();
            if (!quotaMetric && typeof left === 'string' && /^quota[_]?metric$/i.test(left.trim()) && right) {
              quotaMetric = right;
            }
            const rightOk = right.length >= 4 || (typeof left === 'string' && left.trim().length >= 1 && right.length >= 1);
            if (rightOk && right !== topMsg && !right.startsWith('type.googleapis.com/')) {
              addViolation(left, right);
              return;
            }
          }
          for (const child of node) {
            if (Array.isArray(child)) walkJspb(child, depth + 1);
          }
        };
        walkJspb(parsed, 0);
        const codeTag = grpcCode && GRPC_NAMES[grpcCode] ? GRPC_NAMES[grpcCode] : (grpcCode != null ? `code ${grpcCode}` : '');
        const head = `${prefix}${codeTag ? ` (${codeTag})` : ''}${topMsg ? `: ${topMsg}` : ''}`;
        const shown = violations.slice(0, 10).map(v => `\u2022 ${v}`);
        if (violations.length > 10) shown.push(`\u2022 ... (+${violations.length - 10} more)`);
        const resObj = {
          summary: head,
          violations,
          formatted: shown.length ? `${head}\n${shown.join('\n')}` : head,
          grpcCode,
        };
        if (quotaMetric) resObj.quotaMetric = quotaMetric;
        if (resetAtMs > 0) resObj.resetAtMs = resetAtMs;
        return resObj;
      }
    } catch (_) {}
    const stripped = /<html|<!doctype/i.test(clean)
      ? clean.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      : clean.replace(/\s+/g, ' ').trim();
    const snippet = stripped.slice(0, 500);
    const head = snippet ? `${prefix}: ${snippet}` : prefix;
    return { summary: head, violations: [], formatted: head, grpcCode: null };
  }

  function getRecentRpcHttpErrorDetail(err, maxAgeMs = 15000) {
    try {
      const rec = state._lastRpcHttpError;
      if (!rec || !rec.parsed || !rec.parsed.formatted) return '';
      if ((Date.now() - (Number(rec.ts) || 0)) > maxAgeMs) return '';
      let errSt = Number(err?.status || 0);
      if (!(errSt >= 400)) {
        const rawErrStr = String(err?.message || err?.details || '');
        const mSt = rawErrStr.match(/(?:http status code:\s*|\bHTTP\s+)([45]\d{2})\b/i);
        if (mSt) errSt = Number(mSt[1]) || 0;
      }
      if (errSt >= 400 && rec.status && errSt !== rec.status) return '';
      return rec.parsed.formatted;
    } catch (_) {
      return '';
    }
  }

  function extractErrBlob(err) {
    if (!err) return '';
    if (typeof err === 'string') return err;
    const parts = [];
    if (err.details != null) parts.push(typeof err.details === 'string' ? err.details : JSON.stringify(err.details));
    if (err.message != null) {
      const msgStr = String(err.message);
      if (!parts.includes(msgStr)) parts.push(msgStr);
    }
    if (!parts.length) {
      try { parts.push(JSON.stringify(err)); } catch (_) { parts.push(String(err)); }
    }
    const base = parts.join(' ').trim();
    const explicitGeneric = !base
      || /Http response at 400 or 500 level|RPC stream error|Service unavailable|^RPC error \d+:?\s*$/i.test(base);
    let errSt = Number(err?.status || 0);
    if (!(errSt >= 400)) {
      const mSt = base.match(/(?:http status code:\s*|\bHTTP\s+)([45]\d{2})\b/i);
      if (mSt) errSt = Number(mSt[1]) || 0;
    }
    const shortHttpErr = errSt >= 400
      && base.length < 48
      && !/TokensPer|RequestsPer|ImagesPer|PerDay|PerMinute|INVALID_ARGUMENT|NOT_FOUND/i.test(base);
    if (explicitGeneric || shortHttpErr) {
      const rich = getRecentRpcHttpErrorDetail(err);
      if (rich && !base.includes(rich.slice(0, 40))) {
        return base ? `${rich}\n(${base})` : rich;
      }
    }
    return base;
  }

  function classifyRateLimitErr(err) {
    if (!err) return null;
    const msg = extractErrBlob(err);
    const isRl = Boolean(
      err.isRateLimit || err.status === 429 || err.code === 8
      || /\b429\b|RESOURCE_EXHAUSTED|resource has been exhausted|quota|rate.?limit|too many/i.test(msg)
    );
    if (!isRl) return null;
    if (
      /TokensPer.*PerDay|TokensPerDay|tokens?\s+per\s+(?:user\s+per\s+)?day|per_day.*token|token.*per_day|\bTPD\b/i.test(msg)
      || (/(?:usage|daily)\s+limit\s+for\s+this\s+model|reached\s+your\s+usage\s+limit/i.test(msg) && /resets?\s+in\s+(?:[1-9]\d*)\s*hour/i.test(msg))
    ) {
      return {
        kind: 'TPD',
        retryable: false,
        title: 'Daily Token Limit Exceeded (TPD)',
        detail: 'Daily token quota per user/project/model exceeded. Auto-retry is disabled for daily limits (resets at midnight Pacific Time).',
      };
    }
    if (/RequestsPer.*PerDay|RequestsPerDay|requests?\s+per\s+(?:user\s+per\s+)?day|PerDay|\bRPD\b/i.test(msg)) {
      return {
        kind: 'RPD',
        retryable: false,
        title: 'Daily Request Limit Exceeded (RPD)',
        detail: 'Daily request quota exceeded. Auto-retry is disabled for daily limits (resets at midnight Pacific Time).',
      };
    }
    if (/spend.*(?:limit|rate|quota)|10[- ]minute/i.test(msg)) {
      return {
        kind: 'SPEND',
        retryable: true,
        title: 'Spend-Based Rate Limit (429)',
        detail: 'Rolling 10-minute spend-based rate limit reached. Wait briefly or reduce context/output size.',
      };
    }
    if (/ImagesPerMinute|images?\s+per\s+minute|\bIPM\b/i.test(msg)) {
      return {
        kind: 'IPM',
        retryable: true,
        title: 'Images Per Minute Limit (IPM)',
        detail: 'Image generation per-minute rate limit exceeded (rolling 60s window).',
      };
    }
    if (/TokensPer.*Minute|TokensPerMinute|tokens?\s+per\s+minute|input_token_count|\bTPM\b/i.test(msg)) {
      return {
        kind: 'TPM',
        retryable: true,
        title: 'Tokens Per Minute Limit (TPM)',
        detail: 'Input tokens per-minute rate limit exceeded (rolling 60s window). Wait briefly or shorten prompt/context.',
      };
    }
    if (/RequestsPer.*Minute|RequestsPerMinute|requests?\s+per\s+minute|\bRPM\b/i.test(msg)) {
      return {
        kind: 'RPM',
        retryable: true,
        title: 'Requests Per Minute Limit (RPM)',
        detail: 'Requests per-minute rate limit exceeded (rolling 60s window). Wait briefly before retrying.',
      };
    }
    return {
      kind: 'RATE_LIMIT',
      retryable: true,
      title: 'Rate Limit / Quota Exceeded (429)',
      detail: 'API rate limit or quota exceeded (429 RESOURCE_EXHAUSTED).',
    };
  }

  function isRateLimitErr(err) {
    return Boolean(classifyRateLimitErr(err));
  }

  function parseSapisidCookies(cookieStr) {
    const raw = typeof cookieStr === 'string'
      ? cookieStr
      : (typeof document !== 'undefined' ? String(document.cookie || '') : '');
    const map = Object.create(null);
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k && v) map[k] = v;
    }
    return map;
  }

  async function sha1Hex(text) {
    if (!globalThis.crypto?.subtle?.digest) return '';
    const buf = new TextEncoder().encode(String(text));
    const digest = await globalThis.crypto.subtle.digest('SHA-1', buf);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return hex;
  }

  // Fallback-only exact token counter: used strictly when minified internal countTokensFn
  // symbols are unavailable or fail. Targets only same-origin MakerSuiteService/CountTokens.
  async function computeSapisidHash(cookieStr = null, origin = null, tsSec = Math.floor(Date.now() / 1000)) {
    const cookies = parseSapisidCookies(cookieStr);
    const targetOrigin = origin || (typeof window !== 'undefined' && window.location?.origin) || 'https://aistudio.google.com';
    const primary = cookies.SAPISID || cookies['__Secure-3PAPISID'] || cookies['__Secure-1PAPISID'] || '';
    if (!primary) return null;
    const primaryHex = await sha1Hex(`${tsSec} ${primary} ${targetOrigin}`);
    if (!primaryHex) return null;
    const parts = [`SAPISIDHASH ${tsSec}_${primaryHex}`];
    if (cookies['__Secure-1PAPISID']) {
      const h1 = await sha1Hex(`${tsSec} ${cookies['__Secure-1PAPISID']} ${targetOrigin}`);
      if (h1) parts.push(`SAPISID1PHASH ${tsSec}_${h1}`);
    }
    if (cookies['__Secure-3PAPISID']) {
      const h3 = await sha1Hex(`${tsSec} ${cookies['__Secure-3PAPISID']} ${targetOrigin}`);
      if (h3) parts.push(`SAPISID3PHASH ${tsSec}_${h3}`);
    }
    return parts.join(' ');
  }

  function getApiKeyCandidates() {
    const out = [];
    const pushKey = (k) => {
      const s = typeof k === 'string' ? k.trim() : '';
      if (s && !out.includes(s)) out.push(s);
    };
    try { pushKey(globalThis.WIZ_global_data?.WIu0Nc); } catch (_) {}
    try { pushKey(typeof window !== 'undefined' ? window.WIZ_global_data?.WIu0Nc : ''); } catch (_) {}
    for (const k of state.sniffedApiKeys || []) pushKey(k);
    try {
      const md = state.aa?.getMetadata?.();
      if (md && typeof md === 'object') {
        pushKey(md['X-Goog-Api-Key'] || md['x-goog-api-key']);
      }
    } catch (_) {}
    return out;
  }

  async function countTokensDirectRest(chunkStr, role, modelId) {
    if (state.directCountTokensDisabled) return null;
    if (!directCountTokensProbedOk && directCountTokensProbeP) {
      const probeRes = await directCountTokensProbeP;
      if (probeRes?.err) throw probeRes.err;
      if (state.directCountTokensDisabled) return null;
      if (!probeRes?.ok) return null;
    }

    const runOnce = async () => {
      if (state.directCountTokensDisabled) return null;
      const fetchFn = (typeof window !== 'undefined' && typeof window.fetch === 'function')
        ? window.fetch
        : (typeof globalThis.fetch === 'function' ? globalThis.fetch : null);
      if (!fetchFn) return null;
      const authHeader = await computeSapisidHash();
      const allApiKeys = getApiKeyCandidates();
      if (!authHeader || !allApiKeys.length) return null;
      const apiKeys = allApiKeys.filter((k) => !state.directCountTokensBadKeys.has(k));
      if (!apiKeys.length) {
        state.directCountTokensDisabled = true;
        return null;
      }

      const url = normalizeBaseUrl(state.baseUrl) + '/$rpc/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/CountTokens';
      const body = JSON.stringify([modelId, [[[[null, chunkStr]], role === 'model' ? 'model' : 'user']]]);
      let attempted = 0;
      let authFailures = 0;

      for (const apiKey of apiKeys) {
        attempted++;
        let res;
        try {
          res = await fetchFn(url, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json+protobuf',
              'X-Goog-Api-Key': apiKey,
              'Authorization': authHeader,
            },
            body,
          });
        } catch (_) {
          continue;
        }
        if (!res) continue;
        if (res.status === 401 || res.status === 403) {
          authFailures++;
          state.directCountTokensBadKeys.add(apiKey);
          continue;
        }
        if (res.status === 429) {
          const e = new Error('RATE_LIMIT_429');
          e.isRateLimit = true;
          throw e;
        }
        if (!res.ok) continue;
        try {
          const rawText = await res.text();
          const parsed = parseJsonWireRaw(rawText);
          const val = Array.isArray(parsed) ? parsed[0] : parsed?.totalTokens;
          if (val !== null && val !== undefined && val !== '' && typeof val !== 'boolean' && !Array.isArray(val)) {
            const num = Number(val);
            if (Number.isFinite(num) && num > 0) return Math.round(num);
          }
        } catch (_) {}
      }
      if (attempted > 0 && authFailures === attempted) {
        const remaining = getApiKeyCandidates().filter((k) => !state.directCountTokensBadKeys.has(k));
        if (!remaining.length) state.directCountTokensDisabled = true;
      }
      return null;
    };

    if (!directCountTokensProbedOk && !directCountTokensProbeP) {
      const p = runOnce().then(
        (val) => ({ ok: val !== null, val, err: null }),
        (err) => ({ ok: false, val: null, err })
      );
      directCountTokensProbeP = p;
      let probeRes;
      try {
        probeRes = await p;
      } finally {
        if (directCountTokensProbeP === p) directCountTokensProbeP = null;
      }
      if (probeRes.err) throw probeRes.err;
      if (probeRes.val !== null) directCountTokensProbedOk = true;
      return probeRes.val;
    }
    const res = await runOnce();
    if (res !== null) directCountTokensProbedOk = true;
    return res;
  }

  async function countTokensExact(text, role = 'user', modelId = null) {
    const ns = state.ns || window.default_MakerSuite;
    if (ns && (!state.countTokensFn || !state.qmFn || !state.modelProtoCls || !state.ctClientProp || !state.ctTypeKey)) scanNs(ns);
    if (state.modelProtos.size === 0 && state.lastRawModelsPayload) {
      if (!state.qmFn || !state.modelProtoCls) ensureListModelsFallback();
      hydrateModelProtos();
    }
    const str = String(text ?? '');
    if (!str.trim()) return 0;
    const mid = modelId || Z.db?.store?.prefs?.modelId || 'models/gemini-2.5-flash';
    let mProto = state.modelProtos.get(mid);
    if (!mProto && state.modelProtos.size > 0) mProto = state.modelProtos.values().next().value;

    const countChunk = async (chunkStr) => {
      if (state.liveFy && state.countTokensFn && state.ctClientProp && state.ctTypeKey && mProto) {
        const chunk = {
          id: 'ct_' + Math.random().toString(36).slice(2, 8),
          role: role === 'model' ? 'model' : 'user',
          text: chunkStr,
          thought: false,
          [state.ctTypeKey || 'Bb']: 'text',
        };
        const caller = { [state.ctClientProp || 'Ra']: state.liveFy };
        try {
          const val = await state.countTokensFn(caller, chunk, mProto, {});
          if (val !== null && val !== undefined && val !== '' && typeof val !== 'boolean' && !Array.isArray(val)) {
            const num = Number(val);
            if (Number.isFinite(num) && num > 0) return Math.round(num);
          }
        } catch (err) {
          if (isRateLimitErr(err)) {
            const e = new Error('RATE_LIMIT_429');
            e.isRateLimit = true;
            throw e;
          }
        }
      }

      // Fallback to same-origin Direct REST CountTokens only if internal countTokensFn is unavailable or returns null.
      return await countTokensDirectRest(chunkStr, role, mid);
    };

    const MAX_CT_CHUNK = 2900000;
    if (str.length <= MAX_CT_CHUNK) {
      return await countChunk(str);
    }
    let sum = 0;
    for (let pos = 0; pos < str.length; pos += MAX_CT_CHUNK) {
      const part = str.slice(pos, pos + MAX_CT_CHUNK);
      if (!part.trim()) continue;
      const c = await countChunk(part);
      if (c === null) return null;
      sum += c;
    }
    return sum;
  }

  function shouldUploadAttachmentToDrive(att) {
    const prefs = Z.db?.store?.prefs;
    if (!prefs?.uploadMediaToDrive || !att) return false;
    const k = String(att.kind || '');
    if (k === 'pdf') return prefs.driveUploadPdf !== false;
    if (k === 'video') return prefs.driveUploadVideo === true;
    if (k === 'image') return prefs.driveUploadImage === true;
    if (k === 'audio') return prefs.driveUploadAudio === true;
    return false;
  }

  async function countMediaTokensExact(att, modelId = null) {
    const ns = state.ns || window.default_MakerSuite;
    if (ns && (!state.countTokensFn || !state.qmFn || !state.modelProtoCls || !state.ctClientProp || !state.ctTypeKey || !state.ctDriveKeySet)) scanNs(ns);
    if (state.modelProtos.size === 0 && state.lastRawModelsPayload) {
      if (!state.qmFn || !state.modelProtoCls) ensureListModelsFallback();
      hydrateModelProtos();
    }
    if (!state.liveFy || !state.countTokensFn || !state.ctClientProp || !state.ctTypeKey) return null;
    const k = String(att?.kind || '');
    if (!att || (k !== 'image' && k !== 'pdf' && k !== 'video' && k !== 'audio')) return null;
    const mid = modelId || Z.db?.store?.prefs?.modelId;
    let mProto = state.modelProtos.get(mid);
    if (!mProto && state.modelProtos.size > 0) mProto = state.modelProtos.values().next().value;
    if (!mProto) return null;

    const typeKey = state.ctTypeKey || 'Bb';
    const chunk = {
      id: 'ct_m_' + Math.random().toString(36).slice(2, 8),
      role: 'user',
    };
    if (att.driveId && !isDriveForeignToAccount(att)) {
      chunk[typeKey] = k === 'image' ? 'image' : (k === 'video' ? 'video' : (k === 'audio' ? 'audio' : 'file'));
      chunk[state.ctDriveKey || 'xb'] = { id: att.driveId };
    } else {
      if (Number(att.size) > 25 * 1024 * 1024) {
        att._countErr = isDriveForeignToAccount(att)
          ? 'File >25 MB is linked to another account Drive; click Re-upload to current Drive'
          : 'File >25 MB inline limit; upload to Drive or enable in Drive Settings';
        return null;
      }
      const b64 = att.base64 || (att.mediaId ? await Z.db.getMediaBase64(att.mediaId) : '');
      if (!b64) return null;
      chunk[typeKey] = k === 'image' ? 'image' : (k === 'audio' ? 'audio' : 'file');
      const inlineKey = k === 'image'
        ? (state.ctImgInlineKey || 'Xe')
        : (k === 'audio' ? (state.ctAudInlineKey || 'Jk') : (state.ctFileInlineKey || 'Ed'));
      const defMime = k === 'image' ? 'image/png' : (k === 'video' ? 'video/mp4' : (k === 'audio' ? 'audio/mpeg' : 'application/pdf'));
      chunk[inlineKey] = { [state.ctBytesKey || 'rc']: b64, mimeType: att.mimeType || defMime };
    }
    try {
      const caller = { [state.ctClientProp || 'Ra']: state.liveFy };
      const prefMr = Number(Z.db?.store?.prefs?.mediaResolution);
      const resolvedMr = (prefMr === 1 || prefMr === 2 || prefMr === 3)
        ? prefMr
        : (getDefaultMediaResolutionForModel(mid) || 3);
      const val = await state.countTokensFn(caller, chunk, mProto, { mediaResolution: () => resolvedMr });
      delete att._countErr;
      if (val === null || val === undefined || val === '' || typeof val === 'boolean' || Array.isArray(val)) return null;
      const num = Number(val);
      if (!Number.isFinite(num) || num <= 0) return null;
      return Math.round(num);
    } catch (err) {
      if (isRateLimitErr(err)) {
        const e = new Error('RATE_LIMIT_429');
        e.isRateLimit = true;
        throw e;
      }
      const msg = String(err?.details || err?.message || err || '');
      if (msg) att._countErr = msg;
      return null;
    }
  }

  function diagnoseGoogleDeps() {
    const requiredFns = [
      ['ns', state.ns],
      ['ey', state.ey],
      ['aa', state.aa],
      ['fyCls', state.fyCls],
      ['liveFy', state.liveFy],
      ['reqCls', state.reqCls],
      ['waaTokenFn', state.waaTokenFn],
      ['zaFn', state.zaFn],
      ['listModelsFn', state.listModelsFn],
      ['lmReqCls', state.lmReqCls],
      ['qmFn', state.qmFn],
      ['modelProtoCls', state.modelProtoCls],
      ['countTokensFn', state.countTokensFn],
      ['genAccessTokenFn', state.genAccessTokenFn],
      ['genAccessTokenReqFn', state.genAccessTokenReqFn],
    ];
    const requiredProps = [
      ['eyProp', state.eyProp],
      ['urlProp', state.urlProp],
      ['ctClientProp', state.ctClientProp],
      ['ctTypeKey', state.ctTypeKey],
      ['ctDriveKey', state.ctDriveKey],
      ['ctImgInlineKey', state.ctImgInlineKey],
      ['ctFileInlineKey', state.ctFileInlineKey],
      ['ctAudInlineKey', state.ctAudInlineKey],
      ['ctBytesKey', state.ctBytesKey],
    ];
    const missing = [];
    const resolved = {};
    for (const [k, v] of requiredFns) {
      resolved[k] = Boolean(v);
      if (!v) missing.push(k);
    }
    for (const [k, v] of requiredProps) {
      resolved[k] = v || null;
      if (!v) missing.push(k);
    }
    const rpcEndpoints = {};
    for (const ep of ['GenerateContent', 'ListModels', 'CountTokens']) {
      const m = findFyRpcMethod(ep);
      rpcEndpoints[ep] = m ? m.name : null;
    }
    return {
      ok: missing.length === 0,
      missing,
      resolved,
      rpcEndpoints,
      modelsCount: state.models.length,
      modelProtosCount: state.modelProtos.size,
      fastHashInfo: state.fastHashInfo || null,
    };
  }

  Z.on('rpc:error', (msg) => {
    state.errorText = String(msg || '');
    Z.emit('rpc:status');
  });

  Z.rpc = {
    state,
    THINKING_LEVEL_LABELS,
    BLOCK_FINISH_REASONS,
    BLOCK_REASON_LABELS,
    parseChunkParts,
    getModelMeta,
    getModelDisplayName,
    getEffectiveThinkingLevel,
    setThinkingLevelForModel,
    normalizeThinkingLevelForModel,
    parseRpcErrorPayload,
    getRecentRpcHttpErrorDetail,
    extractErrBlob,
    classifyRateLimitErr,
    startWaaWarmupMonitor,
    getDefaultMediaResolutionForModel,
    getEffectiveMediaResolution,
    buildSafetySettings,
    normalizeStopSequences,
    buildGenerationConfig,
    isChatGenerating,
    isAnyGenerating,
    hasUnreadReady,
    clearUnreadReady,
    computeFastSha256Hex,
    installFastChecksumWrappers,
    countTokensExact,
    countMediaTokensExact,
    shouldUploadAttachmentToDrive,
    isDriveForeignToAccount,
    formatTextAttachmentForModel,
    getDriveBearerToken,
    uploadBlobToDrive,
    downloadDriveBlob,
    deleteDriveFile,
    listDrivePromptFiles,
    getDriveFileMeta,
    findAiStudioDriveTemplateMeta,
    findAiStudioDriveFolderId,
    saveDrivePromptFile,
    validateSliceForGeneration,
    runGeneration,
    runGenerationCore,
    stopGeneration,
    rerunTurn,
    continueMaxTokensTurn,
    deepCloneJson,
    normalizeSysPart,
    probeSessionReady,
    streamRawGenerateContent,
    base64ToBlob,
    wipeOriginalSite,
    getAccountInfo,
    fetchModels,
    ensureListModelsFallback,
    resolveGmDescCodec,
    decodeGrpcWebBase64Frames,
    decodeModelsNetworkPayload,
    filterParsedModels,
    hydrateModelProtos,
    ingestModelsPayload,
    computeSapisidHash,
    getApiKeyCandidates,
    countTokensDirectRest,
    classifyWaa403,
    isThinkingOffError,
    scanNs,
    stopHookScanTimer,
    findFyRpcMethod,
    diagnoseGoogleDeps,
  };
  installPassiveNetworkSniffer();
  installTrustedInputTracker();
  installNsTrap();
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 03_rpc_engine.js <<<<<<<<<<<<<<<<<<<<


