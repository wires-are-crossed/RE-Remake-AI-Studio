// >>>>>>>>>>>>>>>>>>>> MODULE: 03a_rpc_hooks_waa.js >>>>>>>>>>>>>>>>>>>>

/* === MODULE 03a: RPC HOOKS, MODELS, ERROR CLASSIFIER & WAA WARMUP === */
(() => {
  'use strict';
  try { if (window.top !== window.self) return; } catch (_) { return; }

  const Z = window.__aisZero;
  if (!Z || !Z.registerModule('03a_rpc_hooks_waa', { name: 'RPC Hooks, Models & WAA Warmup' })) return;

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

  const directCountTokensProbe = { inFlight: null, probedOk: false };

  function recordApiKeyCandidate(key) {
    const val = typeof key === 'string' ? key.trim() : '';
    if (!val || state.sniffedApiKeys.includes(val)) return;
    state.sniffedApiKeys.push(val);
    if (!state.directCountTokensBadKeys.has(val)) {
      state.directCountTokensDisabled = false;
      directCountTokensProbe.probedOk = false;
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

  let started = false;
  function startEngine() {
    if (started) return;
    started = true;
    Z.on('rpc:error', (msg) => {
      state.errorText = String(msg || '');
      Z.emit('rpc:status');
    });
    installBackgroundKeepAlive();
    installPassiveNetworkSniffer();
    installTrustedInputTracker();
    installNsTrap();
  }

  Z.rpc = {
    state,
    THINKING_LEVEL_LABELS,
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
    computeFastSha256Hex,
    installFastChecksumWrappers,
    probeSessionReady,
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
    scanNs,
    stopHookScanTimer,
    findFyRpcMethod,
    diagnoseGoogleDeps,
  };

  Object.defineProperty(Z, '__rpcBoot', {
    value: {
      unwrapVal,
      getAaReadyPromise,
      cleanupWaaWarmupMonitor,
      normalizeBaseUrl,
      parseJsonWireRaw,
      isRateLimitErr,
      directCountTokensProbe,
      startEngine,
    },
    configurable: true,
    enumerable: false,
    writable: false,
  });
})();

// <<<<<<<<<<<<<<<<<<<< END MODULE: 03a_rpc_hooks_waa.js <<<<<<<<<<<<<<<<<<<<
