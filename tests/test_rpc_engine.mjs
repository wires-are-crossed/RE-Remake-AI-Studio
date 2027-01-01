import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { CORE_MODULES } from '../core/build.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CORE_00_PATH = path.join(ROOT_DIR, 'core', 'modules', '00_core.js');
const RPC_MODULES = CORE_MODULES.filter((f) => /^03[a-z]?_/.test(f));

const CORE_00_SRC = fs.readFileSync(CORE_00_PATH, 'utf8');
const RPC_MODULE_SRCS = RPC_MODULES.map((name) => ({
  name,
  src: fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', name), 'utf8'),
}));

function createRpcHarness({
  cookie = '',
  wizGlobalData = {},
  fetchImpl = null,
  enableIntervals = false,
} = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const storage = new Map();
  const intervals = [];

  const mockDocument = {
    cookie,
    hidden: false,
    visibilityState: 'visible',
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchMockEvent(type, ev) {
      for (const fn of [...(docListeners.get(type) || [])]) fn(ev);
    },
    getListenerCount(type) {
      return (docListeners.get(type) || []).length;
    },
    querySelectorAll() {
      return [];
    },
    getElementById() {
      return null;
    },
  };

  class MockXMLHttpRequest {
    open(method, url) {
      this._method = method;
      this._url = url;
      this.status = 200;
      this.readyState = 1;
    }
    setRequestHeader(name, value) {
      this._headers = this._headers || {};
      this._headers[name] = value;
    }
    addEventListener(ev, fn) {
      this._listeners = this._listeners || {};
      this._listeners[ev] = this._listeners[ev] || [];
      this._listeners[ev].push(fn);
    }
    send() {}
    abort() {
      this._aborted = true;
    }
    emitEvent(ev) {
      for (const fn of [...(this._listeners?.[ev] || [])]) fn();
    }
    emitLoad(responseText, responseType = '', status = 200) {
      this.status = status;
      this.readyState = 4;
      this.responseType = responseType;
      if (responseType === '' || responseType === 'text') {
        this.responseText = responseText;
        this.response = responseText;
      } else {
        this.response = responseText;
      }
      this.emitEvent('readystatechange');
      this.emitEvent('load');
      this.emitEvent('loadend');
    }
  }

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Set,
    Map,
    WeakSet,
    RegExp,
    Error,
    DOMException: globalThis.DOMException || Error,
    Promise,
    Uint8Array,
    ArrayBuffer,
    TextEncoder,
    TextDecoder,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    crypto: globalThis.crypto || crypto.webcrypto,
    performance: { now: () => Date.now() },
    setTimeout,
    clearTimeout,
    setInterval: (fn, ms) => {
      if (!enableIntervals) return 1;
      const id = setInterval(fn, ms);
      intervals.push(id);
      return id;
    },
    clearInterval: (id) => {
      clearInterval(id);
    },
    Node: function Node() {},
    document: mockDocument,
    XMLHttpRequest: MockXMLHttpRequest,
    WIZ_global_data: wizGlobalData,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    fetch: fetchImpl || (async () => ({ ok: false, status: 404, text: async () => '' })),
    getAllAngularTestabilities: () => [],
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, new Set());
    winListeners.get(type).add(fn);
  };
  sandbox.removeEventListener = (type, fn) => {
    winListeners.get(type)?.delete(fn);
  };
  const getWinListenerCount = (type) => winListeners.get(type)?.size || 0;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(CORE_00_SRC, ctx, { filename: '00_core.js' });

  const Z = sandbox.__aisZero;
  const prefs = {
    modelId: 'models/gemini-2.5-flash',
    maxOutputTokens: 8192,
    thinkingLevel: null,
    thinkingLevelsByModel: {},
  };
  const activeChat = { id: 'chat_1', title: 'Test', systemPromptId: null };
  const activeMessages = [
    { id: 'u1', role: 'user', text: 'Hello', attachments: [] },
  ];
  Z.db = {
    store: { ready: true, prefs, chats: [activeChat] },
    async initDb() { return true; },
    getActiveChat: () => activeChat,
    async loadChatBody() { return activeMessages; },
    getActiveSystemPrompt: () => null,
    markPrefsDirty() {},
    markChatDirty() {},
    getDraftAttachments: () => [],
    setChatDraft() {},
    setDraftAttachments() {},
  };
  Z.uiRefs = {};
  Z.uiState = {};

  for (const mod of RPC_MODULE_SRCS) {
    vm.runInContext(mod.src, ctx, { filename: mod.name });
  }

  const cleanup = () => {
    Z.rpc.stopHookScanTimer();
    for (const id of intervals) clearInterval(id);
  };

  return { sandbox, ctx, Z, rpc: Z.rpc, mockDocument, MockXMLHttpRequest, prefs, activeMessages, getWinListenerCount, cleanup };
}

function makeSampleModelRow(id, {
  name = id.replace(/^models\//, ''),
  cats = [17],
  retiredFlag = 0,
  thinkingLevels = [4, 1, 2, 3],
  defaultThinking = 2,
  caps = [43],
} = {}) {
  const row = [];
  row[0] = id;
  row[3] = name;
  row[5] = 1048576;
  row[6] = 65536;
  row[7] = ['generateContent'];
  row[8] = 1;
  row[9] = 0.95;
  row[27] = retiredFlag;
  row[71] = [null, null, null, null, null, defaultThinking, thinkingLevels];
  row[74] = cats;
  if (caps.length) {
    row[50] = caps.map((c) => [c, 1]);
  }
  return row;
}

function encodeGrpcWebBase64Frame(jsonStr, flag = 0x00) {
  const payload = Buffer.from(jsonStr, 'utf8');
  const header = Buffer.alloc(5);
  header[0] = flag;
  header.writeUInt32BE(payload.length, 1);
  return Buffer.concat([header, payload]).toString('base64');
}

test('Hardening #1: resolveGmDescCodec finds obfuscated serializer/deserializer without .J/.aa and preserves Model protos', async () => {
  const { rpc, cleanup } = createRpcHarness();
  try {
    class GetModelReq {
      serialize() { return ['req-ok']; }
    }
    class ModelProto {
      constructor(arr) { this._arr = arr; }
      getName() { return this._arr[0]; }
      static deserializeCustom(str) {
        const parsed = typeof str === 'string' ? JSON.parse(str) : str;
        return new ModelProto(parsed);
      }
    }
    // Note obfuscated property names zSer / wDes (NOT .J / .aa)
    function ClosureMethodDesc(a, b, c, d, e) {
      this.name = a;
      this.requestType = b;
      this.responseType = c;
      this.zSer = d;
      this.wDes = e;
    }
    const gmDesc = new ClosureMethodDesc(
      'google.internal.alkali.applications.makersuite.v1.MakerSuiteService/GetModel',
      GetModelReq,
      ModelProto,
      (r) => r.serialize(),
      (raw) => ModelProto.deserializeCustom(raw)
    );

    const codec = rpc.resolveGmDescCodec(gmDesc);
    assert.equal(typeof codec.serializerFn, 'function');
    assert.equal(typeof codec.deserializerFn, 'function');
    assert.deepEqual(codec.serializerFn(new GetModelReq()), ['req-ok']);
    const sampleProto = codec.deserializerFn('["models/gemini-2.5-flash"]');
    assert.ok(sampleProto instanceof ModelProto);
    assert.equal(sampleProto.getName(), 'models/gemini-2.5-flash');

    // Also test ensureListModelsFallback using this obfuscated gmDesc
    const captured = [];
    const ns = {
      dy(ey, url, req, md, desc) {
        captured.push({ ey, url, req, desc });
        return Promise.resolve([
          [
            makeSampleModelRow('models/gemini-2.5-flash'),
            makeSampleModelRow('models/gemini-2.5-pro'),
          ],
        ]);
      },
    };
    function FyClient() {
      this.F = { token: 'ey1' };
      this.H = 'https://alkalimakersuite-pa.clients6.google.com/';
    }
    FyClient.prototype.getModel = function (a, b) {
      return _.dy(this.F, this.H + '/$rpc/GetModel', a, b, gmDesc);
    };
    // Make `_.dy` reachable inside vm sandbox by binding on ns/prototype via helper
    rpc.state.ns = ns;
    rpc.state.dyKey = 'dy';
    rpc.state.dyFn = ns.dy;
    rpc.state.gmDesc = gmDesc;
    rpc.state.ey = { token: 'ey1' };
    rpc.state.eyProp = 'F';
    rpc.state.urlProp = 'H';
    rpc.state.baseUrl = 'https://alkalimakersuite-pa.clients6.google.com/';
    rpc.state.liveFy = new FyClient();

    assert.equal(rpc.ensureListModelsFallback(), true);
    await rpc.fetchModels();

    assert.equal(captured.length, 1);
    assert.equal(
      captured[0].url,
      'https://alkalimakersuite-pa.clients6.google.com/$rpc/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/ListModels'
    );
    assert.equal(rpc.state.models.length, 2);
    const savedProto = rpc.state.modelProtos.get('models/gemini-2.5-flash');
    assert.ok(savedProto instanceof ModelProto);

    // Confirm countTokensExact fallback uses preserved Model proto instance
    rpc.state.countTokensFn = async (_caller, _chunk, mProto) => {
      assert.ok(mProto instanceof ModelProto);
      return 42;
    };
    rpc.state.ctClientProp = 'Ra';
    rpc.state.ctTypeKey = 'Bb';
    const tokCount = await rpc.countTokensExact('Hello world', 'user', 'models/gemini-2.5-flash');
    assert.equal(tokCount, 42);
  } finally {
    cleanup();
  }
});

test('Hardening #2 & #3 & #4 & #5: findFyRpcMethod priority, safe transport-less getModel probe, lmReqCls guard, URL norm & ArrayBuffer parseRaw', async () => {
  const { sandbox, rpc, cleanup } = createRpcHarness();
  try {
    // Hardening #4: scanNs must NOT match .resolve()...entries() when listModelsKey is empty
    class UnrelatedReq {}
    class UnrelatedHolder {
      unrelated() {
        return Promise.resolve().then(() => new UnrelatedReq()).then(() => [].entries());
      }
    }
    rpc.scanNs({ UnrelatedReq, UnrelatedHolder });
    assert.equal(rpc.state.lmReqCls, null);

    // Hardening #2: findFyRpcMethod('ListModels') takes precedence over GetModel synthesis
    let directCalled = 0;
    class DirectLmReq {}
    class DirectModelProto {
      constructor(a) { this._a = a; }
      getName() { return this._a[0]; }
    }
    function DirectFy() {
      this.F = { ey: 1 };
      this.H = 'https://alkalimakersuite-pa.clients6.google.com';
    }
    DirectFy.prototype.listModelsDirect = function (req) {
      directCalled++;
      assert.ok(req instanceof DirectLmReq);
      return Promise.resolve([[makeSampleModelRow('models/gemini-2.5-flash'), makeSampleModelRow('models/gemini-2.5-pro')]]);
    };
    DirectFy.prototype.listModelsDirect = function (req, md) {
      const marker = 'MakerSuiteService/ListModels';
      void marker;
      directCalled++;
      return Promise.resolve([[makeSampleModelRow('models/gemini-2.5-flash'), makeSampleModelRow('models/gemini-2.5-pro')]]);
    };
    rpc.state.fyCls = DirectFy;
    rpc.state.liveFy = new DirectFy();
    rpc.state.lmReqCls = DirectLmReq;
    rpc.state.modelProtoCls = DirectModelProto;
    rpc.state.qmFn = (resp, Cls) => resp[0].map((r) => new Cls(r));
    assert.equal(rpc.ensureListModelsFallback(), true);
    await rpc.fetchModels();
    assert.equal(directCalled, 1);

    // Also test direct ListModels without getModel + without clobbering direct lmReqCls when gmDesc exists
    const { rpc: rpcDir, cleanup: cleanupDir } = createRpcHarness();
    try {
      class DirectOnlyReq {}
      class GmFallbackReq {}
      class GmModelProto { constructor(a) { this._a = a; } getName() { return this._a[0]; } }
      function DirectOnlyFy() {}
      DirectOnlyFy.prototype.listModels = function () {
        const marker = 'MakerSuiteService/ListModels';
        void marker;
        return Promise.resolve([[]]);
      };
      rpcDir.state.fyCls = DirectOnlyFy;
      rpcDir.state.liveFy = new DirectOnlyFy();
      rpcDir.state.lmReqCls = DirectOnlyReq;
      assert.equal(rpcDir.ensureListModelsFallback(), true);
      assert.equal(rpcDir.state.lmReqCls, DirectOnlyReq);

      // Even if gmDesc is probed while directLm already set lmReqCls, gmDesc must NOT overwrite DirectOnlyReq
      rpcDir.state.gmDesc = {
        name: 'MakerSuiteService/GetModel',
        requestType: GmFallbackReq,
        responseType: GmModelProto,
        ser: (r) => r.serialize(),
        des: (x) => new GmModelProto(x),
        constructor: function C(a, b, c, d, e) { this.name = a; this.requestType = b; this.responseType = c; this.ser = d; this.des = e; },
      };
      DirectOnlyFy.prototype.getModel = function () {};
      assert.equal(rpcDir.ensureListModelsFallback(), true);
      assert.equal(rpcDir.state.lmReqCls, DirectOnlyReq);
    } finally {
      cleanupDir();
    }

    // Hardening #3 & #5: Safe getModel probe rejects non-_. calls and uses transport-less dummy with catch
    const { rpc: rpc2, sandbox: sb2, ctx: ctx2, cleanup: cleanup2 } = createRpcHarness();
    try {
      let unhandledCount = 0;
      const onUnhandled = () => { unhandledCount++; };
      process.on('unhandledRejection', onUnhandled);

      vm.runInContext(`
        var __probedReceiver = null;
        var __sentArgs = null;
        var _ = {
          dyFnProbe(_ey, _url, _req, _md, _d) {
            __sentArgs = { ey: _ey, url: _url, req: _req, desc: _d };
            return Promise.reject(new Error('probe rejection'));
          }
        };
        function ReqCtor() { this.serialize = () => []; }
        function RespCtor(a) { this._a = a; }
        function DescCtor(name, reqT, respT, ser, des) {
          this.name = name; this.requestType = reqT; this.responseType = respT; this.s = ser; this.d = des;
        }
        var __gmDesc2 = new DescCtor('MakerSuiteService/GetModel', ReqCtor, RespCtor, (r) => r.serialize(), (x) => new RespCtor(x));
        function FyNoUnderscore() {
          this.F = { liveEy: true };
          this.H = 'https://alkalimakersuite-pa.clients6.google.com/';
        }
        FyNoUnderscore.prototype.getModel = function () {
          return localDy(this.F);
        };
        var __fyNoUnderscore = new FyNoUnderscore();
        function FyWithUnderscore() {
          this.F = { liveEy: true };
          this.H = 'https://alkalimakersuite-pa.clients6.google.com///';
        }
        FyWithUnderscore.prototype.getModel = function (a, b) {
          __probedReceiver = this;
          return _.dyFnProbe(this.F, this.H + '/$rpc/GetModel', a, b, __gmDesc2);
        };
        var __fyWithUnderscore = new FyWithUnderscore();
      `, ctx2);

      rpc2.state.ns = sb2._;
      rpc2.state.eyProp = 'F';
      rpc2.state.urlProp = 'H';
      rpc2.state.liveFy = sb2.__fyNoUnderscore;
      assert.equal(rpc2.ensureListModelsFallback(), false);

      rpc2.state.liveFy = sb2.__fyWithUnderscore;
      rpc2.state.ey = { liveEy: true };
      rpc2.state.baseUrl = 'https://alkalimakersuite-pa.clients6.google.com///';
      assert.equal(rpc2.ensureListModelsFallback(), true);
      assert.equal(Object.prototype.hasOwnProperty.call(sb2.__probedReceiver, 'F'), false);
      assert.equal(sb2.__probedReceiver.F, undefined);
      assert.equal(sb2.__probedReceiver.H, undefined);

      await new Promise((r) => setTimeout(r, 20));
      process.off('unhandledRejection', onUnhandled);
      assert.equal(unhandledCount, 0);

      // Hardening #5: URL normalization & ArrayBuffer parseRaw
      assert.equal(rpc2.state.lmReqCls, sb2.ReqCtor);
      await rpc2.state.listModelsFn(sb2.__fyWithUnderscore).catch(() => {});
      assert.equal(
        sb2.__sentArgs.url,
        'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/ListModels'
      );

      const abPayload = new TextEncoder().encode(")]}'\n" + JSON.stringify([[makeSampleModelRow('models/gemini-2.5-flash')]])).buffer;
      const decodedAb = rpc2.decodeModelsNetworkPayload(abPayload);
      assert.ok(Array.isArray(decodedAb));
      assert.equal(decodedAb[0][0][0], 'models/gemini-2.5-flash');
    } finally {
      cleanup2();
    }
  } finally {
    cleanup();
  }
});

test('Hardening #6 & RP #1: hookScanTimer backoff, modelsRetryCount (350/650ms max 3), passive fetch/XHR gRPC-web base64 sniffer & dyFn capture', async () => {
  // 1. Test gRPC-web 5-byte base64 frame decoding (including concatenated frames)
  const { rpc, MockXMLHttpRequest, sandbox, cleanup } = createRpcHarness();
  try {
    const f1 = encodeGrpcWebBase64Frame(JSON.stringify([[
      makeSampleModelRow('models/gemini-2.5-flash'),
      makeSampleModelRow('models/gemini-2.5-pro'),
    ]]));
    const f2 = encodeGrpcWebBase64Frame(JSON.stringify({ trailer: 'grpc-status: 0' }), 0x80);
    const combinedB64 = f1 + f2;

    const frames = rpc.decodeGrpcWebBase64Frames(combinedB64);
    assert.equal(frames.length, 1); // trailer (0x80) ignored, data frame (0x00) parsed
    assert.equal(frames[0][0][0][0], 'models/gemini-2.5-flash');

    // 2. Test passive XHR sniffer on ListAvailableModels with gRPC-web base64 payload + X-Goog-Api-Key capture
    const xhr = new MockXMLHttpRequest();
    xhr.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/ListAvailableModels');
    xhr.setRequestHeader('X-Goog-Api-Key', 'AIzaSySniffedXhrKey');
    xhr.send();
    xhr.emitLoad(combinedB64);

    assert.ok(rpc.getApiKeyCandidates().includes('AIzaSySniffedXhrKey'));
    assert.equal(rpc.state.models.length, 2);
    assert.equal(rpc.state.modelsFetched, true);

    // 3. Test passive fetch sniffer with JSON + XSSI prefix
    const { rpc: rpcFetch, sandbox: sbFetch, cleanup: cleanupFetch } = createRpcHarness({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        clone() { return this; },
        async text() {
          return ")]}'\n" + JSON.stringify([[
            makeSampleModelRow('models/gemini-2.5-flash'),
            makeSampleModelRow('models/gemini-2.5-pro'),
          ]]);
        },
      }),
    });
    try {
      await sbFetch.fetch('https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/ListModels', {
        headers: { 'x-goog-api-key': 'AIzaSySniffedFetchKey' },
      });
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(rpcFetch.getApiKeyCandidates().includes('AIzaSySniffedFetchKey'));
      assert.equal(rpcFetch.state.models.length, 2);
    } finally {
      cleanupFetch();
    }

    // 4. Test dyFn capture inside getModel via scanNs()
    const { rpc: rpcDy, sandbox: sbDy, ctx: ctxDy, cleanup: cleanupDy } = createRpcHarness();
    try {
      vm.runInContext(`
        var _ = {
          dy(ey, url, req, md, desc) { return Promise.resolve(null); }
        };
        function ReqM() { this.serialize = () => []; }
        function RespM(a) { this._a = a; }
        function DescM(name, reqT, respT, ser, des) {
          this.name = name; this.requestType = reqT; this.responseType = respT; this.ser = ser; this.des = des;
        }
        var __gmDescDy = new DescM('MakerSuiteService/GetModel', ReqM, RespM, (r) => r.serialize(), (x) => new RespM(x));
        function FyDy() {
          this.F = { ey: 1 };
          this.H = 'https://alkalimakersuite-pa.clients6.google.com';
        }
        FyDy.prototype.getModel = function (a, b) {
          return _.dy(this.F, this.H + '/$rpc/MakerSuiteService/GetModel', a, b, __gmDescDy);
        };
        FyDy.prototype.generateContent = function () {
          return this.F.serverStreaming(this.H + '/$rpc/MakerSuiteService/GenerateContent');
        };
        var __nsDy = { dy: _.dy, FyDy };
        _.dy = function () { return __nsDy.dy.apply(this, arguments); };
        var __fyDyInst = new FyDy();
      `, ctxDy);

      rpcDy.scanNs(sbDy.__nsDy);
      await sbDy.__fyDyInst.getModel(null, {});
      assert.equal(rpcDy.state.dyKey, 'dy');
      assert.ok(rpcDy.state.capturedRpcMeta.GetModel);
      assert.match(rpcDy.state.capturedRpcMeta.GetModel.url, /MakerSuiteService\/GetModel$/);
      assert.equal(rpcDy.state.capturedRpcMeta.GetModel.reqCtor, sbDy.ReqM);
      assert.equal(typeof rpcDy.state.capturedRpcMeta.GetModel.respParser, 'function');
    } finally {
      cleanupDy();
    }

    // 5. Test passive XHR sniff before qmFn/modelProtoCls -> deferred state.modelProtos hydration for countTokensExact & countMediaTokensExact
    const { rpc: rpcDef, MockXMLHttpRequest: MockXhrEarly, cleanup: cleanupDef } = createRpcHarness({ enableIntervals: true });
    try {
      class DeferredModelProto {
        constructor(arr) { this._arr = arr; }
        getName() { return this._arr[0]; }
      }
      const earlyB64 = encodeGrpcWebBase64Frame(JSON.stringify([[
        makeSampleModelRow('models/gemini-2.5-flash'),
        makeSampleModelRow('models/gemini-2.5-pro'),
      ]]));
      const xhrEarly = new MockXhrEarly();
      xhrEarly.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/ListModels');
      xhrEarly.send();
      xhrEarly.emitLoad(earlyB64);

      assert.equal(rpcDef.state.modelsFetched, true);
      assert.equal(rpcDef.state.models.length, 2);
      assert.equal(rpcDef.state.modelProtos.size, 0);
      assert.ok(rpcDef.state.lastRawModelsPayload);

      // Now qmFn, modelProtoCls, and countTokensFn become available -> lazy hydration on countTokensExact & countMediaTokensExact!
      rpcDef.state.liveFy = { ok: true };
      rpcDef.state.qmFn = (resp, Cls) => resp[0].map((r) => new Cls(r));
      rpcDef.state.modelProtoCls = DeferredModelProto;
      rpcDef.state.ctClientProp = 'Ra';
      rpcDef.state.ctTypeKey = 'Bb';
      rpcDef.state.countTokensFn = async (_caller, chunk, mProto) => {
        assert.ok(mProto instanceof DeferredModelProto);
        return chunk.text ? 33 : 222;
      };

      const lazyTextTok = await rpcDef.countTokensExact('Hello deferred', 'user', 'models/gemini-2.5-flash');
      assert.equal(lazyTextTok, 33);
      assert.equal(rpcDef.state.modelProtos.size, 2);
      assert.ok(rpcDef.state.modelProtos.get('models/gemini-2.5-flash') instanceof DeferredModelProto);

      const lazyMediaTok = await rpcDef.countMediaTokensExact({
        kind: 'image',
        mimeType: 'image/png',
        size: 512,
        base64: 'AAAA',
      }, 'models/gemini-2.5-flash');
      assert.equal(lazyMediaTok, 222);

      // Also confirm hookScanTimer hydrates cleared modelProtos once qmFn & modelProtoCls exist
      rpcDef.state.modelProtos.clear();
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(rpcDef.state.modelProtos.size, 2);
    } finally {
      cleanupDef();
    }

    // 6. Test modelsRetryCount backoff (350ms / 650ms, max 3 attempts) & single timer guard
    const { rpc: rpcRetry, cleanup: cleanupRetry } = createRpcHarness();
    try {
      let attempts = 0;
      rpcRetry.state.liveFy = {};
      rpcRetry.state.lmReqCls = function () {};
      rpcRetry.state.listModelsFn = async () => {
        attempts++;
        throw new Error('Transient RPC failure');
      };
      await rpcRetry.fetchModels();
      assert.equal(attempts, 1);
      assert.equal(rpcRetry.state.modelsRetryCount, 1);
      assert.ok(rpcRetry.state.modelsNextRetryTs > Date.now() + 200);

      // Simulate retry exhaustion -> cooldown set to ~15000ms
      rpcRetry.state.modelsRetryCount = 3;
      await rpcRetry.fetchModels();
      assert.ok(rpcRetry.state.modelsNextRetryTs > Date.now() + 10000);
    } finally {
      cleanupRetry();
    }
  } finally {
    cleanup();
  }
});

test('RP #2: Internal countTokensFn runs first with zero fetch calls; falls back to Direct REST SAPISIDHASH on failure/missing & countMediaTokensExact', async () => {
  const fetchCalls = [];
  const { rpc, cleanup } = createRpcHarness({
    cookie: 'SID=abc; __Secure-3PAPISID=secret3p; SAPISID=secretSapi',
    wizGlobalData: { WIu0Nc: 'key_bad_401' },
    fetchImpl: async (url, init) => {
      fetchCalls.push({ url, init });
      const key = init.headers['X-Goog-Api-Key'];
      if (key === 'key_bad_401') return { ok: false, status: 401, text: async () => '' };
      if (key === 'key_bad_403') return { ok: false, status: 403, text: async () => '' };
      if (key === 'key_good_200') return { ok: true, status: 200, text: async () => ")]}'\n[123]" };
      return { ok: false, status: 500, text: async () => '' };
    },
  });

  try {
    // Verify SAPISIDHASH SHA-1 format explicitly
    const ts = 1700000000;
    const expectedSha1 = crypto.createHash('sha1').update(`${ts} secretSapi https://aistudio.google.com`).digest('hex');
    const auth = await rpc.computeSapisidHash('SAPISID=secretSapi', 'https://aistudio.google.com', ts);
    assert.equal(auth, `SAPISIDHASH ${ts}_${expectedSha1}`);

    // 1. Internal countTokensFn succeeds -> zero fetch calls (no cookie/SAPISIDHASH access needed)
    rpc.state.liveFy = { ok: true };
    rpc.state.ctClientProp = 'Ra';
    rpc.state.ctTypeKey = 'Bb';
    rpc.state.modelProtos.set('models/gemini-2.5-flash', { getName: () => 'models/gemini-2.5-flash' });
    rpc.state.countTokensFn = async (_caller, chunk) => (chunk.text ? 77 : 512);

    const internalCount = await rpc.countTokensExact('Internal path text', 'user', 'models/gemini-2.5-flash');
    assert.equal(internalCount, 77);
    assert.equal(fetchCalls.length, 0);

    // 2. When internal countTokensFn returns null (or is missing), fall back to Direct REST with 401 -> 403 -> 200 key rotation
    rpc.state.countTokensFn = async () => null;
    rpc.state.sniffedApiKeys.push('key_bad_403', 'key_good_200');
    const fallbackRestCount = await rpc.countTokensExact('Hello direct REST', 'user', 'models/gemini-2.5-flash');
    assert.equal(fallbackRestCount, 123);
    assert.equal(fetchCalls.length, 3);
    assert.match(fetchCalls[0].url, /MakerSuiteService\/CountTokens$/);
    assert.match(fetchCalls[0].init.headers.Authorization, /^SAPISIDHASH \d+_[0-9a-f]{40}/);

    // Media attachments remain handled by countMediaTokensExact
    rpc.state.countTokensFn = async (_caller, chunk) => (chunk.text ? 77 : 512);
    const mediaCount = await rpc.countMediaTokensExact({
      kind: 'image',
      mimeType: 'image/png',
      size: 1024,
      base64: 'AAAA',
    }, 'models/gemini-2.5-flash');
    assert.equal(mediaCount, 512);
  } finally {
    cleanup();
  }
});

test('RP #3: 240s stream stall watchdog cancels stalled stream with err.noRetry = true and skips retries', async () => {
  const { rpc, cleanup } = createRpcHarness();
  try {
    let calls = 0;
    let cancelCalls = 0;
    assert.equal(rpc.state.streamStallTimeoutMs, 240000);
    rpc.state.streamStallTimeoutMs = 40; // Fast override for unit test; default 240,000ms verified above
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async () => 'hash1';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.liveFy = {
      generateContent() {
        calls++;
        const handlers = {};
        return {
          on(ev, fn) { handlers[ev] = fn; },
          cancel() { cancelCalls++; },
        };
      },
    };

    await assert.rejects(
      () => rpc.streamRawGenerateContent({
        modelId: 'models/gemini-2.5-flash',
        contents: [[[[null, 'hi']], 'user']],
      }),
      (err) => err?.noRetry === true && err?.isStreamStall === true
    );
    assert.equal(calls, 1); // Must NOT retry on noRetry stall
    assert.equal(cancelCalls, 1);
  } finally {
    cleanup();
  }
});

test('RP #4: Thinking OFF (6) 400 fallback to Minimal (4) and field 74/27 _strictPass <2 Gemini fallback', async () => {
  const { rpc, prefs, cleanup } = createRpcHarness();
  try {
    // 1. _strictPass >= 2 Gemini keeps only strict-passing models
    const rowsMixed = [
      makeSampleModelRow('models/gemini-2.5-flash', { cats: [17], retiredFlag: 0 }),
      makeSampleModelRow('models/gemini-2.5-pro', { cats: [17], retiredFlag: 0 }),
      makeSampleModelRow('models/gemini-legacy-bad', { cats: [17], retiredFlag: 1 }),
    ];
    const resStrict = rpc.filterParsedModels(rowsMixed);
    assert.equal(resStrict.usedFallback, false);
    assert.deepEqual(Array.from(resStrict.out, (m) => m.id), ['models/gemini-2.5-flash', 'models/gemini-2.5-pro']);

    // 2. _strictPass < 2 Gemini triggers fallback so models aren't lost when Google shifts field 74/27
    const rowsShifted = [
      makeSampleModelRow('models/gemini-3.0-preview', { cats: [99], retiredFlag: 0 }),
      makeSampleModelRow('models/gemini-3.0-flash', { cats: [99], retiredFlag: 1 }),
    ];
    const resFallback = rpc.filterParsedModels(rowsShifted);
    assert.equal(resFallback.usedFallback, true);
    assert.equal(resFallback.out.length, 2);

    // 3. Thinking OFF (6) HTTP 400 triggers immediate retry as Minimal (4) & marks supportsThinkingOff = false
    rpc.ingestModelsPayload([[
      makeSampleModelRow('models/gemini-2.5-flash', { thinkingLevels: [6, 4, 1, 2, 3], defaultThinking: 6 }),
      makeSampleModelRow('models/gemini-2.5-pro', { thinkingLevels: [4, 1, 2, 3], defaultThinking: 2 }),
    ]]);
    prefs.modelId = 'models/gemini-2.5-flash';
    prefs.thinkingLevel = 6;

    const sentThinkingLevels = [];
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async () => 'hash1';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.liveFy = {
      generateContent(req) {
        const genCfg = req.args[3];
        const thLvl = genCfg?.[16]?.[3];
        sentThinkingLevels.push(thLvl);
        const handlers = {};
        setImmediate(() => {
          if (thLvl === 6) {
            handlers.error?.(Object.assign(new Error('HTTP 400 INVALID_ARGUMENT: thinking level 6 not supported'), { status: 400 }));
          } else {
            handlers.data?.([[[[[[null, 'Recovered as Minimal']]]]]]);
            handlers.end?.();
          }
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };

    const out = await rpc.streamRawGenerateContent({
      modelId: 'models/gemini-2.5-flash',
      contents: [[[[null, 'hi']], 'user']],
      generationConfig: rpc.buildGenerationConfig('models/gemini-2.5-flash'),
    });
    assert.deepEqual(Array.from(sentThinkingLevels), [6, 4]);
    assert.equal(out.text, 'Recovered as Minimal');
    assert.equal(rpc.getModelMeta('models/gemini-2.5-flash').supportsThinkingOff, false);
    assert.equal(rpc.getEffectiveThinkingLevel('models/gemini-2.5-flash'), 4);
  } finally {
    cleanup();
  }
});

test('RP #5: Cold WAA detection distinguishes cold-WAA 403s from retryable warm-WAA 403s', async () => {
  const { rpc, mockDocument, cleanup } = createRpcHarness();
  try {
    // 1. Cold state: no trusted input, warmupDelta < 45, tokenLen <= 1530 -> cold WAA (noRetry)
    const coldCls = rpc.classifyWaa403(
      { status: 403, message: '403 permission denied' },
      { seenTrustedInput: false, warmupDelta: 10, lastWaaTokenLen: 1200, waaConfirmedWarm: false }
    );
    assert.equal(coldCls.is403, true);
    assert.equal(coldCls.isColdWaa, true);
    assert.equal(coldCls.isRetryable, false);

    // 2. Warm by token growth (warmupDelta >= 45) -> retryable
    const warmDeltaCls = rpc.classifyWaa403(
      { status: 403, message: '403 permission denied' },
      { seenTrustedInput: false, warmupDelta: 50, lastWaaTokenLen: 1300, waaConfirmedWarm: false }
    );
    assert.equal(warmDeltaCls.isColdWaa, false);
    assert.equal(warmDeltaCls.isRetryable, true);

    // 3. Warm by token length > 1530 -> retryable
    const warmLenCls = rpc.classifyWaa403(
      { status: 403, message: '403 permission denied' },
      { seenTrustedInput: false, warmupDelta: 0, lastWaaTokenLen: 1600, waaConfirmedWarm: false }
    );
    assert.equal(warmLenCls.isColdWaa, false);
    assert.equal(warmLenCls.isRetryable, true);

    // 4. End-to-end: cold WAA 403 fails immediately without retrying; after trusted input, 403 retries
    let attempts = 0;
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async () => 'hash1';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1200);
    rpc.state.warmupBaseLen = 1200;
    rpc.state.liveFy = {
      generateContent() {
        attempts++;
        const handlers = {};
        setImmediate(() => {
          handlers.error?.(Object.assign(new Error('403 permission denied'), { status: 403 }));
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };

    await assert.rejects(
      () => rpc.streamRawGenerateContent({
        modelId: 'models/gemini-2.5-flash',
        contents: [[[[null, 'hi']], 'user']],
      }),
      (err) => err?.isColdWaa === true && err?.noRetry === true
    );
    assert.equal(attempts, 1);

    // Dispatch a trusted user input event -> now seenTrustedInput === true -> 403 becomes retryable!
    mockDocument.dispatchMockEvent('pointerdown', { isTrusted: true });
    assert.equal(rpc.state.seenTrustedInput, true);

    // Speed up retry test by returning success on 2nd attempt
    attempts = 0;
    rpc.state.liveFy = {
      generateContent() {
        attempts++;
        const handlers = {};
        setImmediate(() => {
          if (attempts === 1) {
            handlers.error?.(Object.assign(new Error('403 permission denied'), { status: 403 }));
          } else {
            handlers.data?.([[[[[[null, 'OK after warm retry']]]]]]);
            handlers.end?.();
          }
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };

    const res = await rpc.streamRawGenerateContent({
      modelId: 'models/gemini-2.5-flash',
      contents: [[[[null, 'hi']], 'user']],
    });
    assert.equal(attempts, 2);
    assert.equal(res.text, 'OK after warm retry');
  } finally {
    cleanup();
  }
});

test('CP 3-1: Run Settings (temp/topP/maxOutTokens/mediaResolution/safetySettings) wire into buildGenerationConfig, streamRawGenerateContent, and countMediaTokensExact', async () => {
  const { Z, cleanup } = createRpcHarness();
  try {
    const rpc = Z.rpc;
    const prefs = Z.db.store.prefs;
    const modelId = 'models/gemini-2.5-flash';
    const noCapModelId = 'models/gemini-no-media-res';

    rpc.state.models = [
      {
        id: modelId,
        name: 'Gemini 2.5 Flash',
        defaultTemp: 1,
        defaultTopP: 0.95,
        maxOutTokens: 8192,
        supportsMediaRes: true,
        thinkingLevels: [],
      },
      {
        id: noCapModelId,
        name: 'No Cap Model',
        defaultTemp: 0.7,
        defaultTopP: 0.9,
        maxOutTokens: 4096,
        supportsMediaRes: false,
        thinkingLevels: [],
      },
    ];
    rpc.state.modelProtos.set(modelId, { id: modelId });
    prefs.modelId = modelId;

    // 1. Default prefs (null / 0 / {7:5, 8:5, 9:5, 10:5})
    prefs.temperature = null;
    prefs.topP = null;
    prefs.maxOutputTokens = null;
    prefs.mediaResolution = 0;
    prefs.safetySettings = { 7: 5, 8: 5, 9: 5, 10: 5 };

    const cfgDef = Array.from(rpc.buildGenerationConfig(modelId));
    assert.equal(cfgDef[3], 8192);
    assert.equal(cfgDef[4], 1);
    assert.equal(cfgDef[5], 0.95);
    assert.equal(cfgDef[17], undefined);

    const safetyDef = Array.from(rpc.buildSafetySettings(), r => Array.from(r));
    assert.deepEqual(safetyDef, [
      [null, null, 7, 5],
      [null, null, 8, 5],
      [null, null, 9, 5],
      [null, null, 10, 5],
    ]);

    let capturedMediaResOpts = [];
    rpc.state.liveFy = {};
    rpc.state.ctClientProp = 'Ra';
    rpc.state.ctTypeKey = 'Bb';
    rpc.state.ctImgInlineKey = 'Xe';
    rpc.state.ctBytesKey = 'rc';
    rpc.state.countTokensFn = async (_caller, _chunk, _proto, opts) => {
      capturedMediaResOpts.push(opts?.mediaResolution?.());
      return 321;
    };
    const tokDef = await rpc.countMediaTokensExact({ kind: 'image', size: 100, base64: 'AAAA', mimeType: 'image/png' }, modelId);
    assert.equal(tokDef, 321);
    assert.deepEqual(capturedMediaResOpts, [3]);

    // 2. Non-default prefs
    prefs.temperature = 0.35;
    prefs.topP = 0.72;
    prefs.maxOutputTokens = 2048;
    prefs.mediaResolution = 1;
    prefs.safetySettings = { 7: 2, 8: 3, 9: 4, 10: 1 };

    const cfgLow = Array.from(rpc.buildGenerationConfig(modelId));
    assert.equal(cfgLow[3], 2048);
    assert.equal(cfgLow[4], 0.35);
    assert.equal(cfgLow[5], 0.72);
    assert.equal(cfgLow[17], 1);

    await rpc.countMediaTokensExact({ kind: 'image', size: 100, base64: 'AAAA', mimeType: 'image/png' }, modelId);
    prefs.mediaResolution = 2;
    const cfgMed = Array.from(rpc.buildGenerationConfig(modelId));
    assert.equal(cfgMed[17], 2);
    await rpc.countMediaTokensExact({ kind: 'image', size: 100, base64: 'AAAA', mimeType: 'image/png' }, modelId);
    assert.deepEqual(capturedMediaResOpts, [3, 1, 2]);

    // Capability 43 absent -> cfg[17] omitted even when mediaResolution=2
    const cfgNoCap = Array.from(rpc.buildGenerationConfig(noCapModelId));
    assert.equal(cfgNoCap[17], undefined);

    // Verify streamRawGenerateContent sends prefs.safetySettings + generationConfig
    let capturedReqArgs = null;
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { capturedReqArgs = args; this.args = args; };
    rpc.state.zaFn = async () => 'hash1';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.seenTrustedInput = true;
    rpc.state.liveFy = {
      generateContent() {
        const handlers = {};
        setImmediate(() => {
          handlers.data?.([[[[[[null, 'ok']]]]]]);
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    await rpc.streamRawGenerateContent({
      modelId,
      contents: [[[[null, 'hi']], 'user']],
      generationConfig: cfgLow,
    });
    assert.deepEqual(Array.from(capturedReqArgs[2], r => Array.from(r)), [
      [null, null, 7, 2],
      [null, null, 8, 3],
      [null, null, 9, 4],
      [null, null, 10, 1],
    ]);
    assert.equal(capturedReqArgs[3][3], 2048);
    assert.equal(capturedReqArgs[3][4], 0.35);
    assert.equal(capturedReqArgs[3][5], 0.72);
    assert.equal(capturedReqArgs[3][17], 1);

    // 3. Edge/boundary clamping (including 0, out-of-range, invalid safety values)
    prefs.temperature = 0;
    prefs.topP = 0;
    prefs.maxOutputTokens = -10;
    assert.equal(rpc.buildGenerationConfig(modelId)[4], 0);
    assert.equal(rpc.buildGenerationConfig(modelId)[5], 0);
    assert.equal(rpc.buildGenerationConfig(modelId)[3], 1);

    prefs.temperature = 5.5;
    prefs.topP = 1.9;
    prefs.maxOutputTokens = 999999;
    const cfgHighClamp = Array.from(rpc.buildGenerationConfig(modelId));
    assert.equal(cfgHighClamp[4], 2);
    assert.equal(cfgHighClamp[5], 1);
    assert.equal(cfgHighClamp[3], 8192);

    prefs.temperature = -0.5;
    prefs.topP = -0.2;
    const cfgLowClamp = Array.from(rpc.buildGenerationConfig(modelId));
    assert.equal(cfgLowClamp[4], 0);
    assert.equal(cfgLowClamp[5], 0);

    prefs.safetySettings = { 7: 0, 8: 99, 9: 'bad', 10: 3 };
    assert.deepEqual(Array.from(rpc.buildSafetySettings(), r => Array.from(r)), [
      [null, null, 7, 5],
      [null, null, 8, 5],
      [null, null, 9, 5],
      [null, null, 10, 3],
    ]);
  } finally {
    cleanup();
  }
});

test('CP 4-1: wipeOriginalSite() preserves native AI Studio DOM and stylesheets while setting siteWiped', () => {
  const { sandbox, rpc, mockDocument, cleanup } = createRpcHarness();
  try {
    sandbox.location = {
      origin: 'https://aistudio.google.com',
      pathname: '/prompts/new_chat',
      href: 'https://aistudio.google.com/prompts/new_chat',
    };
    let removedCount = 0;
    const makeNode = (tag) => ({ tag, remove() { removedCount++; } });
    const nodes = [
      makeNode('app-root'),
      makeNode('ms-app'),
      makeNode('div.cdk-overlay-container'),
      makeNode('style'),
      makeNode('link'),
    ];
    mockDocument.querySelectorAll = () => nodes;
    rpc.state.siteWiped = false;
    rpc.wipeOriginalSite();
    assert.equal(removedCount, 0);
    assert.equal(rpc.state.siteWiped, true);
  } finally {
    cleanup();
  }
});

test('v0.6.1: findAiStudioDriveTemplateMeta() and saveDrivePromptFile() preserve mimeType/media Content-Type on POST & PATCH, clone structural appProperties, use cache no-store, and retry 401', async () => {
  const requests = [];
  let tokenCounter = 0;
  let force401Once = true;
  const aliveIds = new Set(['drv_existing_1']);
  let promptListReturnsParent = true;
  let folderListReturnsId = true;

  const fetchImpl = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase();
    const auth = init.headers?.Authorization || init.headers?.authorization || '';
    const cacheMode = init.cache || '';
    let bodyText = '';
    if (init.body && typeof init.body.text === 'function') bodyText = await init.body.text();
    else if (typeof init.body === 'string') bodyText = init.body;
    requests.push({ method, url, auth, cacheMode, bodyText });

    if (url.includes('/drive/v3/files?q=') && method === 'GET') {
      if (url.includes('makersuite.prompt')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            files: promptListReturnsParent
              ? [{
                  id: 'p_any',
                  parents: ['fld_ais_99'],
                  appProperties: { promptType: 'FREEFORM', model: 'models/gemini-2.0-old', title: 'Old Per-File Title', description: 'Drop me' },
                  properties: { modality: 'chat', summary: 'Drop me too' },
                }]
              : [],
          }),
        };
      }
      if (url.includes('google-apps.folder')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ files: folderListReturnsId ? [{ id: 'fld_named_77' }] : [] }),
        };
      }
    }
    if (url.match(/\/drive\/v3\/files\/([^?]+)\?fields=id,trashed/) && method === 'GET') {
      const id = decodeURIComponent(RegExp.$1);
      const alive = aliveIds.has(id);
      return {
        ok: alive,
        status: alive ? 200 : 404,
        json: async () => (alive ? { id, trashed: false, mimeType: 'application/vnd.google-makersuite.prompt' } : {}),
      };
    }
    if (url.includes('/upload/drive/v3/files')) {
      if (force401Once && method === 'PATCH') {
        force401Once = false;
        return { ok: false, status: 401, text: async () => 'unauthorized' };
      }
      const nextId = method === 'PATCH'
        ? decodeURIComponent(url.match(/\/files\/([^?]+)/)[1])
        : 'drv_created_1';
      aliveIds.add(nextId);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: nextId,
          name: 'Saved Prompt',
          mimeType: 'application/vnd.google-makersuite.prompt',
          modifiedTime: '2026-12-22T00:00:00.000Z',
        }),
      };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };

  const { sandbox, rpc, cleanup } = createRpcHarness({ fetchImpl });
  try {
    sandbox.Blob = Blob;
    sandbox.location = {
      origin: 'https://aistudio.google.com',
      pathname: '/prompts/new_chat',
      href: 'https://aistudio.google.com/prompts/new_chat',
    };
    rpc.state.liveFy = {};
    rpc.state.genAccessTokenReqFn = () => ({ req: 'users/me' });
    rpc.state.genAccessTokenFn = async () => `ya29.mock_drive_oauth_token_1234567890_${++tokenCounter}`;

    // 1. Template metadata extracts folderId + structural appProperties/properties (stripping title/description/summary)
    const tmpl = await rpc.findAiStudioDriveTemplateMeta();
    assert.equal(tmpl.folderId, 'fld_ais_99');
    assert.deepEqual(JSON.parse(JSON.stringify(tmpl.appProperties)), { promptType: 'FREEFORM', model: 'models/gemini-2.0-old' });
    assert.deepEqual(JSON.parse(JSON.stringify(tmpl.properties)), { modality: 'chat' });
    assert.equal(await rpc.findAiStudioDriveFolderId(), 'fld_ais_99');

    // Verify cache: 'no-store' on Drive GET query
    const getReqs = requests.filter(r => r.method === 'GET');
    assert.ok(getReqs.length >= 1 && getReqs.every(r => r.cacheMode === 'no-store'));

    // Clear cache and test named folder fallback
    rpc.state.aiStudioFolderId = '';
    rpc.state.aiStudioDriveTemplate = null;
    promptListReturnsParent = false;
    assert.equal(await rpc.findAiStudioDriveFolderId(), 'fld_named_77');

    // Clear cache and test null fallback when neither exists
    rpc.state.aiStudioFolderId = '';
    rpc.state.aiStudioDriveTemplate = null;
    folderListReturnsId = false;
    assert.equal(await rpc.findAiStudioDriveFolderId(), null);

    // 2. POST create includes mimeType, parents, cloned appProperties with updated model, and media part Content-Type
    rpc.state.aiStudioFolderId = 'fld_ais_99';
    rpc.state.aiStudioDriveTemplate = {
      folderId: 'fld_ais_99',
      appProperties: { promptType: 'FREEFORM', model: 'models/gemini-2.0-old' },
      properties: { modality: 'chat' },
      email: '',
    };
    const created = await rpc.saveDrivePromptFile({
      driveId: null,
      name: 'My Local Chat',
      jsonObj: { runSettings: { model: 'models/gemini-2.5-flash' }, systemInstruction: {}, chunkedPrompt: { chunks: [] } },
    });
    assert.equal(created.id, 'drv_created_1');
    assert.equal(created.updated, false);
    assert.equal(created.mimeType, 'application/vnd.google-makersuite.prompt');
    assert.equal(created.url, 'https://aistudio.google.com/prompts/drv_created_1');
    const postReq = requests.find(r => r.method === 'POST');
    assert.ok(postReq);
    assert.ok(postReq.bodyText.includes('"mimeType":"application/vnd.google-makersuite.prompt"'));
    assert.ok(postReq.bodyText.includes('"parents":["fld_ais_99"]'));
    assert.ok(postReq.bodyText.includes('"model":"models/gemini-2.5-flash"'));
    assert.ok(postReq.bodyText.includes('Content-Type: application/vnd.google-makersuite.prompt'));

    // 3. PATCH update preserves mimeType + media Content-Type, omits parents, and retries once on 401
    const updated = await rpc.saveDrivePromptFile({
      driveId: 'drv_existing_1',
      name: 'Updated Chat',
      jsonObj: { runSettings: { model: 'models/gemini-2.5-flash' }, systemInstruction: {}, chunkedPrompt: { chunks: [] } },
    });
    assert.equal(updated.id, 'drv_existing_1');
    assert.equal(updated.updated, true);
    const patchReqs = requests.filter(r => r.method === 'PATCH');
    assert.equal(patchReqs.length, 2);
    assert.equal(patchReqs[0].bodyText.includes('"parents"'), false);
    assert.ok(patchReqs[0].bodyText.includes('"mimeType":"application/vnd.google-makersuite.prompt"'));
    assert.ok(patchReqs[0].bodyText.includes('Content-Type: application/vnd.google-makersuite.prompt'));
    assert.notEqual(patchReqs[0].auth, patchReqs[1].auth);

    // 4. Dead/trashed driveId falls back cleanly to POST create
    const postCountBefore = requests.filter(r => r.method === 'POST').length;
    const recreated = await rpc.saveDrivePromptFile({
      driveId: 'drv_deleted_404',
      name: 'Recreated Chat',
      jsonObj: { runSettings: {}, systemInstruction: {}, chunkedPrompt: { chunks: [] } },
    });
    assert.equal(recreated.id, 'drv_created_1');
    assert.equal(recreated.updated, false);
    assert.equal(requests.filter(r => r.method === 'POST').length, postCountBefore + 1);
  } finally {
    cleanup();
  }
});

test('Option 4: normalizeStopSequences trims/dedups/caps at 5 and buildGenerationConfig wires cfg[1]', () => {
  const { rpc, prefs, cleanup } = createRpcHarness();
  try {
    assert.deepEqual(Array.from(rpc.normalizeStopSequences('')), []);
    assert.deepEqual(
      Array.from(rpc.normalizeStopSequences(['END', '  STOP  ', 'END', '', 'A', 'B', 'C', 'D'])),
      ['END', 'STOP', 'A', 'B', 'C']
    );
    assert.deepEqual(
      Array.from(rpc.normalizeStopSequences('###\n---\n###\nDONE')),
      ['###', '---', 'DONE']
    );
    prefs.stopSequences = ['END', '###'];
    const cfg = rpc.buildGenerationConfig('models/gemini-2.5-flash');
    assert.deepEqual(Array.from(cfg[1]), ['END', '###']);
    assert.equal(rpc.buildAccountSlotUrl, undefined);
    assert.equal(rpc.runDualGeneration, undefined);
    assert.equal(rpc.rerunDualTurn, undefined);
  } finally {
    cleanup();
  }
});

test('probeSessionReady: reports unconnected RPC, cold WAA, warm WAA, and retries fetchModels when empty', async () => {
  const { rpc, cleanup } = createRpcHarness();
  try {
    // 1. Unconnected RPC
    const unconn = await rpc.probeSessionReady();
    assert.equal(unconn.ok, false);
    assert.equal(unconn.ready, false);
    assert.equal(unconn.reason, 'rpc-not-ready');
    assert.equal(rpc.state.statusTone, 'wait');

    // 2. Cold WAA (short token, no trusted input)
    let tokVal = 'W'.repeat(1200);
    let listCalls = 0;
    rpc.state.liveFy = { ok: true };
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.waaTokenFn = async () => tokVal;
    rpc.state.lmReqCls = function () {};
    rpc.state.listModelsFn = async () => {
      listCalls++;
      return [[makeSampleModelRow('models/gemini-2.5-flash')]];
    };
    const cold = await rpc.probeSessionReady();
    assert.equal(cold.ok, true);
    assert.equal(cold.ready, false);
    assert.equal(cold.tokenLen, 1200);
    assert.equal(rpc.state.statusTone, 'wait');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(listCalls, 1);

    // 3. Warm WAA (token length > 1530) clears errorText & marks Ready
    rpc.state.errorText = 'stale error';
    tokVal = 'W'.repeat(1620);
    const warm = await rpc.probeSessionReady();
    assert.equal(warm.ok, true);
    assert.equal(warm.ready, true);
    assert.equal(warm.tokenLen, 1620);
    assert.equal(rpc.state.waaReady, true);
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(rpc.state.errorText, '');
  } finally {
    cleanup();
  }
});

test('CP 7-1.1: XHIGH thinking level wire mapping and 5 <-> 7 normalization', () => {
  const { rpc, prefs, cleanup } = createRpcHarness();
  try {
    assert.equal(rpc.THINKING_LEVEL_LABELS[5], 'Extra High');
    assert.equal(rpc.THINKING_LEVEL_LABELS[7], 'Extra High (XHIGH)');

    rpc.ingestModelsPayload([[
      makeSampleModelRow('models/gemini-xhigh-5', { thinkingLevels: [6, 4, 1, 2, 3, 5], defaultThinking: 2 }),
      makeSampleModelRow('models/gemini-xhigh-7', { thinkingLevels: [6, 4, 1, 2, 3, 7], defaultThinking: 2 }),
      makeSampleModelRow('models/gemini-std', { thinkingLevels: [6, 4, 1, 2, 3], defaultThinking: 2 }),
    ]]);

    // Reconciliation in both directions
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-xhigh-5', 7), 5);
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-xhigh-5', 5), 5);
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-xhigh-7', 5), 7);
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-xhigh-7', 7), 7);
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-std', 3), 3);

    // Boundary guards (never coerce null/undefined/'' to 0)
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-xhigh-5', null), null);
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-xhigh-5', undefined), undefined);
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-xhigh-5', ''), '');
    assert.equal(rpc.normalizeThinkingLevelForModel('models/gemini-xhigh-5', 'not-a-num'), 'not-a-num');
    assert.equal(rpc.normalizeThinkingLevelForModel('models/unknown', 7), 7);

    // setThinkingLevelForModel stores reconciled level and buildGenerationConfig sends 'XHIGH'
    rpc.setThinkingLevelForModel('models/gemini-xhigh-5', 7);
    assert.equal(prefs.thinkingLevelsByModel['models/gemini-xhigh-5'], 5);
    assert.equal(rpc.getEffectiveThinkingLevel('models/gemini-xhigh-5'), 5);
    assert.deepEqual(Array.from(rpc.buildGenerationConfig('models/gemini-xhigh-5')[16]), [true, null, null, 'XHIGH']);

    rpc.setThinkingLevelForModel('models/gemini-xhigh-7', 5);
    assert.equal(prefs.thinkingLevelsByModel['models/gemini-xhigh-7'], 7);
    assert.equal(rpc.getEffectiveThinkingLevel('models/gemini-xhigh-7'), 7);
    assert.deepEqual(Array.from(rpc.buildGenerationConfig('models/gemini-xhigh-7')[16]), [true, null, null, 'XHIGH']);

    // Null/empty ignored by setThinkingLevelForModel
    rpc.setThinkingLevelForModel('models/gemini-xhigh-7', null);
    rpc.setThinkingLevelForModel('models/gemini-xhigh-7', '');
    assert.equal(prefs.thinkingLevelsByModel['models/gemini-xhigh-7'], 7);

    // Standard numeric tiers remain integers (and OFF stays [false, null, null, 6])
    rpc.setThinkingLevelForModel('models/gemini-std', 3);
    assert.deepEqual(Array.from(rpc.buildGenerationConfig('models/gemini-std')[16]), [true, null, null, 3]);
    rpc.setThinkingLevelForModel('models/gemini-std', 6);
    assert.deepEqual(Array.from(rpc.buildGenerationConfig('models/gemini-std')[16]), [false, null, null, 6]);
  } finally {
    cleanup();
  }
});

test('CP 7-1.2: JSPB error parser, passive fetch/XHR HTTP>=400 capture, 429 classification, and non-retryable TPD/RPD guard', async () => {
  const { rpc, sandbox, MockXMLHttpRequest, activeMessages, cleanup } = createRpcHarness({
    fetchImpl: async () => ({
      ok: false,
      status: 400,
      clone() { return this; },
      async text() {
        return ")]}'\n" + JSON.stringify({
          error: {
            code: 3,
            status: 'INVALID_ARGUMENT',
            message: 'Bad generation config',
            details: [{ fieldViolations: [{ field: 'cfg[16]', description: 'invalid thinking value' }] }],
          },
        });
      },
    }),
  });
  try {
    // 1. JSPB sparse array (including quoted commas/brackets)
    const jspbRaw = '[,[8,"Quota exceeded for metric","GenerateRequestsPerDayPerProject",[["quota_metric","TokensPerDay"],["note","a, ,, [b]"]]],,["1798444800"]]';
    const parsedJspb = rpc.parseRpcErrorPayload(jspbRaw, 429);
    assert.equal(parsedJspb.grpcCode, 8);
    assert.equal(parsedJspb.quotaMetric, 'GenerateRequestsPerDayPerProject');
    assert.equal(parsedJspb.resetAtMs, 1798444800000);
    assert.ok(parsedJspb.formatted.includes('HTTP 429 (RESOURCE_EXHAUSTED)'));
    assert.ok(parsedJspb.formatted.includes('quotaMetric: GenerateRequestsPerDayPerProject'));
    assert.ok(parsedJspb.formatted.includes('a, ,, [b]'));
    assert.ok(parsedJspb.formatted.includes('resetAt: 2026-'));

    // 2. Trailing empty slot, HTML fallback, empty fallback, malformed JSON
    const trailingSparse = rpc.parseRpcErrorPayload('[3,"Invalid input",]', 400);
    assert.equal(trailingSparse.grpcCode, 3);
    assert.ok(trailingSparse.summary.includes('INVALID_ARGUMENT'));

    const htmlErr = rpc.parseRpcErrorPayload('<!doctype html><html><head><style>.x{}</style></head><body><script>bad()</script><h1>Bad Gateway</h1></body></html>', 502);
    assert.ok(htmlErr.summary.includes('Bad Gateway'));
    assert.equal(htmlErr.summary.includes('bad()'), false);

    const emptyErr = rpc.parseRpcErrorPayload('', 503);
    assert.equal(emptyErr.formatted, 'HTTP 503');
    assert.equal(emptyErr.grpcCode, null);

    // 3. Passive fetch HTTP 400 capture + extractErrBlob enrichment + expiry/status mismatch checks
    await sandbox.fetch('https://alkalimakersuite-pa.clients6.google.com/$rpc/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/GenerateContent');
    await new Promise((r) => setTimeout(r, 20));
    const enriched = rpc.extractErrBlob({ status: 400, message: 'Http response at 400 or 500 level' });
    assert.ok(enriched.includes('Bad generation config'));
    assert.ok(enriched.includes('cfg[16]: invalid thinking value'));
    assert.equal(rpc.getRecentRpcHttpErrorDetail({ status: 500 }), '');
    assert.equal(rpc.getRecentRpcHttpErrorDetail({ status: 400 }, -1), '');

    // 4. Passive XHR HTTP 429 capture (text, json, arraybuffer, abort)
    const xhrText = new MockXMLHttpRequest();
    xhrText.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/GenerateContent');
    xhrText.send();
    xhrText.emitLoad(jspbRaw, 'text', 429);
    assert.ok(rpc.state._lastRpcHttpError.parsed.formatted.includes('RESOURCE_EXHAUSTED'));

    const xhrJson = new MockXMLHttpRequest();
    xhrJson.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/GenerateContent');
    xhrJson.send();
    xhrJson.emitLoad({ error: { code: 8, status: 'RESOURCE_EXHAUSTED', message: 'JSON 429' } }, 'json', 429);
    assert.ok(rpc.state._lastRpcHttpError.parsed.formatted.includes('JSON 429'));

    const xhrAb = new MockXMLHttpRequest();
    xhrAb.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/GenerateContent');
    xhrAb.send();
    xhrAb.emitLoad(new TextEncoder().encode('[8,"AB 429"]').buffer, 'arraybuffer', 429);
    assert.ok(rpc.state._lastRpcHttpError.parsed.formatted.includes('AB 429'));

    const xhrAbort = new MockXMLHttpRequest();
    xhrAbort.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/GenerateContent');
    xhrAbort.send();
    xhrAbort.status = 429;
    xhrAbort.responseType = 'text';
    xhrAbort.responseText = '[8,"Abort 429"]';
    xhrAbort.abort();
    assert.ok(rpc.state._lastRpcHttpError.parsed.formatted.includes('Abort 429'));

    // 5. 429 classification matrix
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'Quota TokensPerDay exceeded' }).kind, 'TPD');
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'Quota TokensPerDay exceeded' }).retryable, false);
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'RequestsPerDay exceeded' }).kind, 'RPD');
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'RequestsPerDay exceeded' }).retryable, false);
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'RequestsPerMinute exceeded' }).kind, 'RPM');
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'RequestsPerMinute exceeded' }).retryable, true);
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'TokensPerMinute exceeded' }).kind, 'TPM');
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'TokensPerMinute exceeded' }).retryable, true);
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'ImagesPerMinute exceeded' }).kind, 'IPM');
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'ImagesPerMinute exceeded' }).retryable, true);
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: '10-minute spend limit hit' }).kind, 'SPEND');
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: '10-minute spend limit hit' }).retryable, true);
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'generic 429' }).kind, 'RATE_LIMIT');
    assert.equal(rpc.classifyRateLimitErr({ status: 429, message: 'generic 429' }).retryable, true);
    assert.equal(rpc.classifyRateLimitErr({ status: 500, message: 'internal server error' }), null);

    // Status-less short error must NOT inherit stale 429; HTTP 500 text mismatch must NOT inherit 429;
    // empty abort must NOT overwrite a recent rich error of same status/endpoint
    assert.equal(rpc.classifyRateLimitErr(new Error('Model overloaded')), null);
    assert.equal(rpc.getRecentRpcHttpErrorDetail(new Error('HTTP 500 Internal Error')), '');
    rpc.state._lastRpcHttpError = null;
    const xhrRich = new MockXMLHttpRequest();
    xhrRich.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/GenerateContent');
    xhrRich.send();
    xhrRich.emitLoad('[8,"Rich quota detail"]', 'text', 429);
    const xhrEmptySame = new MockXMLHttpRequest();
    xhrEmptySame.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/GenerateContent');
    xhrEmptySame.send();
    xhrEmptySame.status = 429;
    xhrEmptySame.responseType = 'text';
    xhrEmptySame.responseText = '';
    xhrEmptySame.abort();
    assert.ok(rpc.state._lastRpcHttpError.parsed.formatted.includes('Rich quota detail'));

    // Non-GenerateContent error must NOT overwrite recent GenerateContent error
    const xhrCt = new MockXMLHttpRequest();
    xhrCt.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/CountTokens');
    xhrCt.send();
    xhrCt.emitLoad('[3,"CountTokens fail"]', 'text', 400);
    assert.equal(rpc.state._lastRpcHttpError.endpoint, 'GenerateContent');

    // 6. runGenerationCore skips auto-retry on TPD and enriches modelMsg.errorMessage from captured HTTP 429
    rpc.state._lastRpcHttpError = {
      ts: Date.now(),
      status: 429,
      url: 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/GenerateContent',
      endpoint: 'GenerateContent',
      rawText: '[8,"Daily token quota exhausted (TokensPerDay)"]',
      parsed: rpc.parseRpcErrorPayload('[8,"Daily token quota exhausted (TokensPerDay)"]', 429),
    };
    let attempts = 0;
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async () => 'h';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.liveFy = {
      generateContent() {
        attempts++;
        const handlers = {};
        setImmediate(() => {
          handlers.error?.(Object.assign(new Error('Http response at 400 or 500 level'), { status: 429 }));
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    await rpc.runGenerationCore({ sliceEndIdx: 0 });
    assert.equal(attempts, 1);
    const errModelMsg = activeMessages[activeMessages.length - 1];
    assert.ok(errModelMsg.errorMessage.includes('Daily Token Limit Exceeded (TPD)'));
    assert.ok(errModelMsg.errorMessage.includes('TokensPerDay'));

    // Also verify streamRawGenerateContent marks RPD noRetry (even if a stale TPD HTTP error is cached)
    let rawAttempts = 0;
    rpc.state.liveFy = {
      generateContent() {
        rawAttempts++;
        const handlers = {};
        setImmediate(() => {
          handlers.error?.(Object.assign(new Error('429 RequestsPerDay quota exceeded'), { status: 429 }));
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    await assert.rejects(
      () => rpc.streamRawGenerateContent({ modelId: 'models/gemini-2.5-flash', contents: [[[[null, 'hi']], 'user']] }),
      (err) => err?.noRetry === true && err?.rateLimitInfo?.kind === 'RPD'
    );
    assert.equal(rawAttempts, 1);
  } finally {
    cleanup();
  }
});

test('CP 7-1.3: Background-tab WAA warmup pauses in hidden tab, resumes on visibilitychange, caps safely, and cleans up on probeSessionReady', async () => {
  const { rpc, mockDocument, getWinListenerCount, cleanup } = createRpcHarness();
  try {
    // Assert production defaults before overriding for fast deterministic test
    assert.equal(rpc.state.warmupHiddenPauseMs, 5000);
    assert.equal(rpc.state.warmupHiddenCapMs, 25000);
    assert.equal(rpc.state.warmupVisibleTimeoutMs, 8500);
    assert.equal(rpc.state.warmupHiddenPollMs, 1500);
    assert.equal(rpc.state.warmupVisiblePollMs, 350);

    rpc.state.warmupHiddenPauseMs = 45;
    rpc.state.warmupHiddenCapMs = 400;
    rpc.state.warmupVisibleTimeoutMs = 150;
    rpc.state.warmupHiddenPollMs = 20;
    rpc.state.warmupVisiblePollMs = 20;
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.liveFy = { ok: true };

    // Case 1: Hidden tab pauses active probing and wakes on visibilitychange -> ok Ready
    let tokLen = 1200;
    let calls = 0;
    rpc.state.waaTokenFn = async () => { calls++; return 'W'.repeat(tokLen); };
    mockDocument.hidden = true;
    mockDocument.visibilityState = 'hidden';

    await rpc.startWaaWarmupMonitor();
    await new Promise((r) => setTimeout(r, 95));
    assert.equal(rpc.state.warmupHiddenPaused, true);
    assert.equal(rpc.state.waaReady, false);
    assert.equal(rpc.state.statusTone, 'wait');
    assert.ok(rpc.state.statusText.includes('Warmup paused'));
    const callsAtPause = calls;
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(calls, callsAtPause); // Zero active polling while paused

    tokLen = 1600;
    mockDocument.hidden = false;
    mockDocument.visibilityState = 'visible';
    mockDocument.dispatchMockEvent('visibilitychange', { type: 'visibilitychange' });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(rpc.state.waaReady, true);
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(rpc.state.warmupHiddenPaused, false);
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 0);

    // Case 2: Staying hidden past cap marks wait ('focus tab if 403'), arms recovery wake,
    // and wakes cleanly to ok Ready on visibilitychange + trusted input even for 1509b token
    rpc.state.waaReady = false;
    rpc.state.waaConfirmedWarm = false;
    rpc.state.warmupBaseLen = 0;
    rpc.state.warmupDelta = 0;
    rpc.state.seenTrustedInput = false;
    rpc.state.warmupHiddenCapMs = 120;
    tokLen = 1509;
    mockDocument.hidden = true;
    mockDocument.visibilityState = 'hidden';
    await rpc.startWaaWarmupMonitor();
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(rpc.state.waaReady, true);
    assert.equal(rpc.state.statusTone, 'wait');
    assert.ok(rpc.state.statusText.includes('focus tab if 403'));
    assert.equal(rpc.state.warmupTimer, null);
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 1);
    assert.equal(getWinListenerCount('focus'), 1);

    // Return to visible + trusted keydown (e.g. Alt+Shift+R) promotes 1509b token to Ready
    mockDocument.hidden = false;
    mockDocument.visibilityState = 'visible';
    mockDocument.dispatchMockEvent('visibilitychange', { type: 'visibilitychange' });
    mockDocument.dispatchMockEvent('keydown', { type: 'keydown', isTrusted: true });
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(rpc.state.waaReady, true);
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(rpc.state.statusText, 'Ready · WAA 1509b');
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 0);
    assert.equal(getWinListenerCount('focus'), 0);

    // Case 2d: onBgRecover does NOT clobber error status or active stream
    rpc.state.waaReady = false;
    rpc.state.waaConfirmedWarm = false;
    rpc.state.warmupBaseLen = 0;
    rpc.state.warmupDelta = 0;
    rpc.state.seenTrustedInput = false;
    rpc.state.warmupHiddenCapMs = 120;
    mockDocument.hidden = true;
    mockDocument.visibilityState = 'hidden';
    await rpc.startWaaWarmupMonitor();
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 1);
    assert.equal(getWinListenerCount('focus'), 1);
    rpc.state.statusTone = 'err';
    rpc.state.errorText = 'HTTP 429';
    mockDocument.hidden = false;
    mockDocument.visibilityState = 'visible';
    mockDocument.dispatchMockEvent('pointerdown', { type: 'pointerdown', isTrusted: true });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(rpc.state.statusTone, 'err');
    assert.equal(rpc.state.errorText, 'HTTP 429');
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 0);
    assert.equal(getWinListenerCount('focus'), 0);

    // Case 2b: Resuming to visible after hidden cap WITHOUT trusted input still promotes after visibleTimeoutMs
    rpc.state.waaReady = false;
    rpc.state.waaConfirmedWarm = false;
    rpc.state.warmupBaseLen = 0;
    rpc.state.warmupDelta = 0;
    rpc.state.seenTrustedInput = false;
    rpc.state.warmupHiddenCapMs = 120;
    rpc.state.warmupVisibleTimeoutMs = 90;
    tokLen = 1509;
    mockDocument.hidden = true;
    mockDocument.visibilityState = 'hidden';
    await rpc.startWaaWarmupMonitor();
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(rpc.state.statusTone, 'wait');
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 1);
    mockDocument.hidden = false;
    mockDocument.visibilityState = 'visible';
    mockDocument.dispatchMockEvent('visibilitychange', { type: 'visibilitychange' });
    await new Promise((r) => setTimeout(r, 160));
    assert.equal(rpc.state.waaReady, true);
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(rpc.state.statusText, 'Ready · WAA 1509b');
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 0);

    // Case 2c: Completing a generation while in background-cap state clears recovery wake listener
    rpc.state.waaReady = false;
    rpc.state.waaConfirmedWarm = false;
    rpc.state.warmupBaseLen = 0;
    rpc.state.warmupDelta = 0;
    rpc.state.seenTrustedInput = false;
    rpc.state.warmupHiddenCapMs = 120;
    rpc.state.warmupVisibleTimeoutMs = 150;
    mockDocument.hidden = true;
    mockDocument.visibilityState = 'hidden';
    await rpc.startWaaWarmupMonitor();
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(rpc.state.statusTone, 'wait');
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 1);
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async () => 'h';
    rpc.state.liveFy = {
      generateContent() {
        const handlers = {};
        setImmediate(() => {
          handlers.data?.([[[[[[null, 'ok']]]]]]);
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    await rpc.runGenerationCore({ sliceEndIdx: 0 });
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 0);

    // Case 3: Manual probeSessionReady clears paused monitor & wake listeners
    rpc.state.waaReady = false;
    rpc.state.warmupHiddenCapMs = 1000;
    await rpc.startWaaWarmupMonitor();
    await new Promise((r) => setTimeout(r, 85));
    assert.equal(rpc.state.warmupHiddenPaused, true);
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 1);
    const probeRes = await rpc.probeSessionReady();
    assert.equal(probeRes.ok, true);
    assert.equal(rpc.state.warmupHiddenPaused, false);
    assert.equal(mockDocument.getListenerCount('visibilitychange'), 0);

    // Case 4: startWaaWarmupMonitor does not clobber Ready status when waaReady is already true
    rpc.state.waaReady = true;
    rpc.state.statusTone = 'ok';
    rpc.state.statusText = 'Ready · WAA 1600b';
    await rpc.startWaaWarmupMonitor();
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(rpc.state.statusText, 'Ready · WAA 1600b');

    // Case 5: Waking via pointerdown resumes paused hidden warmup
    const basePointerCount = mockDocument.getListenerCount('pointerdown');
    rpc.state.waaReady = false;
    tokLen = 1200;
    mockDocument.hidden = true;
    mockDocument.visibilityState = 'hidden';
    await rpc.startWaaWarmupMonitor();
    await new Promise((r) => setTimeout(r, 85));
    assert.equal(rpc.state.warmupHiddenPaused, true);
    assert.equal(mockDocument.getListenerCount('pointerdown'), basePointerCount + 1);
    tokLen = 1600;
    mockDocument.dispatchMockEvent('pointerdown', { type: 'pointerdown' });
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(rpc.state.waaReady, true);
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(mockDocument.getListenerCount('pointerdown'), basePointerCount);
  } finally {
    cleanup();
  }
});

test('CP 7-2 & 7-3 RPC: Code Execution tools/parts (p[7]/p[8]) and thought/text timestamps', async () => {
  const { rpc, prefs, activeMessages, cleanup } = createRpcHarness();
  try {
    // 1. parseChunkParts p[7] executableCode & p[8] codeExecutionResult
    const pExecPy = new Array(9).fill(null);
    pExecPy[7] = [1, 'print(6 * 7)\n'];
    const pExecOther = new Array(9).fill(null);
    pExecOther[7] = [2, 'echo hi'];
    const pExecEmpty = new Array(9).fill(null);
    pExecEmpty[7] = [1, '   '];
    const pResOk = new Array(9).fill(null);
    pResOk[8] = [1, '42\n'];
    const pResOkEmpty = new Array(9).fill(null);
    pResOkEmpty[8] = [0, '   '];
    const pResErr = new Array(9).fill(null);
    pResErr[8] = [2, 'ZeroDivisionError'];
    const pResErrEmpty = new Array(9).fill(null);
    pResErrEmpty[8] = [2, ''];
    const pResTimeout = new Array(9).fill(null);
    pResTimeout[8] = [3, ''];
    const pExecFence = new Array(9).fill(null);
    pExecFence[7] = [1, 's = "```nested```"'];

    const parsed = rpc.parseChunkParts([[[[[pExecPy, pExecOther, pExecEmpty, pResOk, pResOkEmpty, pResErr, pResErrEmpty, pResTimeout, pExecFence]]]]]);
    assert.ok(parsed.text.includes('```python\nprint(6 * 7)\n```'));
    assert.ok(parsed.text.includes('```\necho hi\n```'));
    assert.ok(parsed.text.includes('```output\n42\n```'));
    assert.ok(parsed.text.includes('```output-error\nZeroDivisionError\n```'));
    assert.ok(parsed.text.includes('```output-error\nExecution failed (OUTCOME_FAILED).\n```'));
    assert.ok(parsed.text.includes('```output-timeout\nExecution timed out (OUTCOME_DEADLINE_EXCEEDED).\n```'));
    assert.ok(parsed.text.includes('````python\ns = "```nested```"\n````'));
    assert.equal(parsed.text.includes('```\n   \n```'), false);

    // 2. tools includes [[]] for non-Gemma when useCodeExecution: true, omitted for Gemma; stamps thoughtStartAt & firstTextAt
    const sentTools = [];
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { sentTools.push(args[6]); this.args = args; };
    rpc.state.zaFn = async () => 'h';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.liveFy = {
      generateContent() {
        const handlers = {};
        setImmediate(() => {
          const tp = new Array(13).fill(null);
          tp[1] = 'step 1';
          tp[12] = true;
          handlers.data?.([[[[[tp]]]]]);
          setTimeout(() => {
            handlers.data?.([[[[[[null, 'done']]]]]]);
            handlers.end?.();
          }, 15);
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };

    prefs.useCodeExecution = true;
    prefs.modelId = 'models/gemini-2.5-flash';
    await rpc.runGenerationCore({ sliceEndIdx: 0 });
    assert.deepEqual(JSON.parse(JSON.stringify(sentTools[sentTools.length - 1])), [[[]]]);
    const msgGemini = activeMessages[activeMessages.length - 1];
    assert.ok(msgGemini.thoughtStartAt > 0);
    assert.ok(msgGemini.firstTextAt >= msgGemini.thoughtStartAt);

    // Gemma omits Code Execution tool; thought-only stream stamps thoughtEndAt
    sentTools.length = 0;
    prefs.modelId = 'models/gemma-3-27b-it';
    rpc.state.liveFy = {
      generateContent() {
        const handlers = {};
        setImmediate(() => {
          const tp = new Array(13).fill(null);
          tp[1] = 'only thoughts';
          tp[12] = true;
          handlers.data?.([[[[[tp]]]]]);
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    await rpc.runGenerationCore({ sliceEndIdx: 0 });
    assert.deepEqual(JSON.parse(JSON.stringify(sentTools[sentTools.length - 1])), []);
    const msgGemma = activeMessages[1];
    assert.equal(msgGemma.modelId, 'models/gemma-3-27b-it');
    assert.ok(msgGemma.thoughtStartAt > 0);
    assert.equal(msgGemma.firstTextAt, undefined);
    assert.ok(msgGemma.thoughtEndAt >= msgGemma.thoughtStartAt);
  } finally {
    cleanup();
  }
});

test('CP 7-4 TC-6: runGenerationCore blocks empty composer and model-ending slices before createTargets/RPC', async () => {
  const { Z, rpc, activeMessages, cleanup } = createRpcHarness();
  try {
    let rpcCalls = 0;
    let createTargetsCalls = 0;
    const toasts = [];
    let focusCount = 0;

    Z.db.store.prefs.activeChatId = 'chat_1';
    Z.io = { showToast: (msg) => toasts.push(msg) };
    Z.uiRefs.composerTa = { value: '', focus: () => { focusCount++; } };
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async () => 'h';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.liveFy = {
      generateContent() {
        rpcCalls++;
        const handlers = {};
        setImmediate(() => {
          handlers.data?.([[[[[[null, 'ok']]]]]]);
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    const setReadyStatus = () => {
      rpc.state.statusTone = 'ok';
      rpc.state.statusText = 'Ready · WAA 1600b';
      rpc.state.errorText = '';
    };

    // 1. Empty chat + empty composer -> blocked cleanly preserving Ready status
    activeMessages.length = 0;
    setReadyStatus();
    await rpc.runGenerationCore({ sliceEndIdx: null });
    assert.equal(rpcCalls, 0);
    assert.equal(activeMessages.length, 0);
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(rpc.state.errorText, '');
    assert.equal(rpc.state.activeStreams.size, 0);
    assert.equal(focusCount, 1);

    // 2. [user, model] + whitespace composer (single AND dual) -> blocked BEFORE createTargets
    activeMessages.push(
      { id: 'u1', role: 'user', text: 'hi' },
      { id: 'm1', role: 'model', text: 'hello' }
    );
    Z.uiRefs.composerTa.value = '   \n\t  ';
    setReadyStatus();
    await rpc.runGenerationCore({ sliceEndIdx: null });
    assert.equal(rpcCalls, 0);
    assert.equal(activeMessages.length, 2);
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(rpc.state.activeStreams.size, 0);

    await rpc.runGenerationCore({
      sliceEndIdx: null,
      dual: true,
      createTargets: () => { createTargetsCalls++; return { subJobs: [], isMulti: true }; },
    });
    assert.equal(createTargetsCalls, 0);
    assert.equal(rpcCalls, 0);
    assert.equal(activeMessages.length, 2);
    assert.equal(rpc.state.statusTone, 'ok');
    assert.equal(rpc.state.activeStreams.size, 0);

    // 3. [user, empty-error model] + empty composer -> blocked
    activeMessages.splice(0, activeMessages.length,
      { id: 'u1', role: 'user', text: 'hi' },
      { id: 'm_err', role: 'model', text: '', errorMessage: 'HTTP 400' }
    );
    Z.uiRefs.composerTa.value = '';
    setReadyStatus();
    await rpc.runGenerationCore({ sliceEndIdx: null });
    assert.equal(rpcCalls, 0);
    assert.equal(activeMessages.length, 2);
    assert.equal(rpc.state.statusTone, 'ok');

    // 4. [user, model] with explicit sliceEndIdx targeting model -> blocked
    activeMessages.splice(0, activeMessages.length,
      { id: 'u1', role: 'user', text: 'hi' },
      { id: 'm1', role: 'model', text: 'hello' }
    );
    setReadyStatus();
    await rpc.runGenerationCore({ sliceEndIdx: 1 });
    assert.equal(rpcCalls, 0);
    assert.equal(activeMessages.length, 2);
    assert.equal(rpc.state.statusTone, 'ok');

    // 5. [user, hidden model] + empty composer -> ALLOWED
    activeMessages.splice(0, activeMessages.length,
      { id: 'u1', role: 'user', text: 'hi' },
      { id: 'm1', role: 'model', text: 'hidden reply', hidden: true }
    );
    await rpc.runGenerationCore({ sliceEndIdx: null });
    assert.equal(rpcCalls, 1);
    assert.equal(activeMessages.length, 3);

    // 6. [user, model, manual user] + empty composer -> ALLOWED
    activeMessages.splice(0, activeMessages.length,
      { id: 'u1', role: 'user', text: 'hi' },
      { id: 'm1', role: 'model', text: 'reply' },
      { id: 'u2', role: 'user', text: 'follow-up' }
    );
    await rpc.runGenerationCore({ sliceEndIdx: null });
    assert.equal(rpcCalls, 2);
    assert.equal(activeMessages.length, 4);
    assert.ok(toasts.length >= 4);

    // 7. Draft attachment whose upload/serialization fails must NOT push phantom empty User turn or clear draftAtts
    let draftAtts = [{ name: 'bad.png', _uploadPromise: Promise.reject(new Error('upload fail')) }];
    let clearedAtts = false;
    Z.db.getDraftAttachments = () => draftAtts;
    Z.db.serializeAttachment = () => null;
    Z.db.setDraftAttachments = () => { clearedAtts = true; };
    activeMessages.splice(0, activeMessages.length,
      { id: 'u1', role: 'user', text: 'hi' },
      { id: 'm1', role: 'model', text: 'reply' }
    );
    Z.uiRefs.composerTa.value = '';
    setReadyStatus();
    await rpc.runGenerationCore({ sliceEndIdx: null });
    assert.equal(rpcCalls, 2);
    assert.equal(activeMessages.length, 2);
    assert.equal(clearedAtts, false);
    assert.equal(draftAtts.length, 1);

    // 8. rerunTurn does NOT splice model turn when preceding slice ends with model
    Z.db.getActiveMessages = () => activeMessages;
    activeMessages.splice(0, activeMessages.length,
      { id: 'u1', role: 'user', text: 'hi' },
      { id: 'm1', role: 'model', text: 'first' },
      { id: 'm2', role: 'model', text: 'second' }
    );
    rpc.rerunTurn(2);
    assert.equal(activeMessages.length, 3);
    assert.equal(rpcCalls, 2);
  } finally {
    cleanup();
  }
});

test('v0.2.0-personal.2: CountTokens rejects 0/false/null for non-empty text and falls through to Direct REST', async () => {
  const { rpc, ctx, cleanup } = createRpcHarness();
  try {
    rpc.state.modelProtos.set('models/gemini-2.5-flash', { id: 'models/gemini-2.5-flash' });
    rpc.state.liveFy = { ok: true };
    rpc.state.ctClientProp = 'Ra';
    rpc.state.ctTypeKey = 'Bb';

    // 1. Internal countTokensFn returning 0 -> falls through to Direct REST
    let restBody = '[42]';
    let restCalls = 0;
    ctx.fetch = async () => {
      restCalls++;
      return { ok: true, status: 200, text: async () => restBody };
    };
    ctx.document.cookie = 'SAPISID=test_sapisid';
    ctx.window.WIZ_global_data = { WIu0Nc: 'AIzaTestKey123' };

    for (const badVal of [0, false, null, undefined, '']) {
      restCalls = 0;
      rpc.state.countTokensFn = async () => badVal;
      const got = await rpc.countTokensExact('Hello non-empty', 'user', 'models/gemini-2.5-flash');
      assert.equal(got, 42, `expected REST fallback for internal return ${String(badVal)}`);
      assert.equal(restCalls, 1);
    }

    // 2. Direct REST returning [null] / [0] / [false] returns null (never 0)
    rpc.state.countTokensFn = async () => null;
    for (const badRest of ['[null]', '[0]', '[false]', '[""]', '[]']) {
      restBody = badRest;
      const got = await rpc.countTokensExact('Hello non-empty', 'user', 'models/gemini-2.5-flash');
      assert.equal(got, null, `expected null for REST body ${badRest}`);
    }

    // 3. countMediaTokensExact returning null/0/false returns null
    const att = { kind: 'image', base64: 'AAAA', mimeType: 'image/png', size: 10 };
    for (const badVal of [0, false, null, undefined, '']) {
      rpc.state.countTokensFn = async () => badVal;
      const got = await rpc.countMediaTokensExact(att, 'models/gemini-2.5-flash');
      assert.equal(got, null, `expected null media count for ${String(badVal)}`);
    }

    // 4. Empty text still legitimately returns 0 without calling RPC
    restCalls = 0;
    rpc.state.countTokensFn = async () => { throw new Error('should not be called'); };
    assert.equal(await rpc.countTokensExact('   ', 'user', 'models/gemini-2.5-flash'), 0);
    assert.equal(restCalls, 0);
  } finally {
    cleanup();
  }
});

test('Step 1 RPC guards: deepCloneJson Attempt 0 non-aliasing, normalizeSysPart, stopSequences clear, gRPC status, abortable retry', async () => {
  const { rpc, prefs, activeMessages, cleanup } = createRpcHarness();
  try {
    // 1. deepCloneJson primitives, nested arrays/objects, circular ref WeakSet fallback
    assert.equal(rpc.deepCloneJson(null), null);
    assert.equal(rpc.deepCloneJson(42), 42);
    const nested = { a: [1, { b: 2 }] };
    const cloned = rpc.deepCloneJson(nested);
    assert.deepEqual(cloned, nested);
    cloned.a[1].b = 99;
    assert.equal(nested.a[1].b, 2);
    const circ = { name: 'root' };
    circ.self = circ;
    const circClone = rpc.deepCloneJson(circ);
    assert.equal(circClone.name, 'root');
    assert.equal(circClone.self, null);

    // 2. normalizeSysPart across all 6 shapes (+ whitespace-only canonical proto)
    assert.equal(rpc.normalizeSysPart(null), null);
    assert.equal(rpc.normalizeSysPart('   '), null);
    assert.equal(rpc.normalizeSysPart([[[null, '   ']], 'user']), null);
    assert.deepEqual(JSON.parse(JSON.stringify(rpc.normalizeSysPart('System rule'))), [[[null, 'System rule']], 'user']);
    assert.deepEqual(JSON.parse(JSON.stringify(rpc.normalizeSysPart([null, 'Legacy tuple']))), [[[null, 'Legacy tuple']], 'user']);
    assert.deepEqual(JSON.parse(JSON.stringify(rpc.normalizeSysPart([[null, 'Wrapped tuple']]))), [[[null, 'Wrapped tuple']], 'user']);
    const canonical = [[[null, 'Canonical']], 'user'];
    const normCanon = rpc.normalizeSysPart(canonical);
    assert.deepEqual(JSON.parse(JSON.stringify(normCanon)), canonical);
    assert.notEqual(normCanon, canonical);

    // 3. runGenerationCore Attempt 0 non-aliasing (mutating req1 inside zaFn must not corrupt req2)
    const capturedRunReqs = [];
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async (req1) => {
      // Simulate Closure JSPB mutating req1 arrays in place
      req1.args[1].push(['POISON']);
      if (Array.isArray(req1.args[3]?.[1])) req1.args[3][1].push('POISON_STOP');
      return 'hash1';
    };
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.liveFy = {
      generateContent(req2) {
        capturedRunReqs.push(req2.args);
        const handlers = {};
        setImmediate(() => {
          handlers.data?.([[[[[[null, 'clean']]]]]]);
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    prefs.stopSequences = ['END_USER'];
    prefs.modelId = 'models/gemini-2.5-flash';
    activeMessages.length = 0;
    activeMessages.push({ id: 'u1', role: 'user', text: 'hello' });
    await rpc.runGenerationCore({ sliceEndIdx: 0 });
    assert.equal(capturedRunReqs.length, 1);
    assert.equal(capturedRunReqs[0][1].length, 1);
    assert.deepEqual(Array.from(capturedRunReqs[0][3][1]), ['END_USER']);

    // 4. streamRawGenerateContent: deepClone non-aliasing, cfg[1] cleared by default, preserved when opted in, tools: []
    const capturedRawReqs = [];
    rpc.state.liveFy = {
      generateContent(req2) {
        capturedRawReqs.push(req2.args);
        const handlers = {};
        setImmediate(() => {
          handlers.data?.([[[[[[null, 'summary ok']]]]]]);
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    const cfgWithStop = rpc.buildGenerationConfig('models/gemini-2.5-flash');
    assert.deepEqual(Array.from(cfgWithStop[1]), ['END_USER']);
    const rawRes = await rpc.streamRawGenerateContent({
      modelId: 'models/gemini-2.5-flash',
      contents: [[[[null, 'summarize']]], 'user'],
      generationConfig: cfgWithStop,
      sysPart: [null, 'Compact sys'],
      tools: [],
    });
    assert.equal(rawRes.text, 'summary ok');
    assert.equal(capturedRawReqs[0][1].length, 2); // unpoisoned (poisoned pushed to req1 only)
    assert.deepEqual(Array.from(capturedRawReqs[0][3][1]), []); // stopSequences cleared!
    assert.deepEqual(JSON.parse(JSON.stringify(capturedRawReqs[0][5])), [[[null, 'Compact sys']], 'user']);
    assert.deepEqual(Array.from(capturedRawReqs[0][6]), []);

    await rpc.streamRawGenerateContent({
      modelId: 'models/gemini-2.5-flash',
      contents: [[[[null, 'keep stop']]], 'user'],
      generationConfig: cfgWithStop,
      preserveStopSequences: true,
    });
    assert.deepEqual(Array.from(capturedRawReqs[1][3][1]), ['END_USER']);

    // 5. gRPC non-zero status event rejects on end
    rpc.state.zaFn = async () => 'hash2';
    rpc.state.liveFy = {
      generateContent() {
        const handlers = {};
        setImmediate(() => {
          handlers.status?.({ code: 13, details: 'Internal gRPC failure' });
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    await assert.rejects(
      () => rpc.streamRawGenerateContent({
        modelId: 'models/gemini-2.5-flash',
        contents: [[[[null, 'hi']]], 'user'],
      }),
      (err) => err.code === 13 && /Internal gRPC failure/.test(err.message)
    );

    // 6. Abort during WAA 403 retry backoff rejects promptly with AbortError
    let retry403Calls = 0;
    const abortCtrl = new AbortController();
    rpc.state.waaConfirmedWarm = true;
    rpc.state.liveFy = {
      generateContent() {
        retry403Calls++;
        const handlers = {};
        setImmediate(() => {
          handlers.error?.({ code: 403, message: 'HTTP 403 forbidden retryable' });
          setTimeout(() => abortCtrl.abort(), 30);
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };
    const t0 = Date.now();
    await assert.rejects(
      () => rpc.streamRawGenerateContent({
        modelId: 'models/gemini-2.5-flash',
        contents: [[[[null, 'retry abort']]], 'user'],
        signal: abortCtrl.signal,
      }),
      (err) => err?.name === 'AbortError'
    );
    assert.equal(retry403Calls, 1);
    assert.ok(Date.now() - t0 < 800, 'abort during retry sleep should reject immediately');
  } finally {
    cleanup();
  }
});

test('Step 1 compact RPC guards: leading model anchor, rerunTurn protection, and MAX_TOKENS finishReason=2', async () => {
  const { rpc, ctx, activeMessages, cleanup } = createRpcHarness();
  try {
    const Z = ctx.window.__aisZero;
    Z.db.getActiveMessages = () => activeMessages;
    const sentContents = [];
    let emitFinishReason = 1;
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async () => 'h';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.liveFy = {
      generateContent(req2) {
        sentContents.push(req2.args[1]);
        const handlers = {};
        setImmediate(() => {
          const cand = [[[[null, 'partial reply']]], emitFinishReason];
          handlers.data?.([[cand]]);
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };

    // 1. Leading role: 'model' compact summary injects serialization-only user anchor without mutating messages
    activeMessages.length = 0;
    activeMessages.push(
      { id: 'u_old', role: 'user', text: 'old', hidden: true, compactedIntoId: 'm_sum' },
      { id: 'm_sum', role: 'model', text: 'Summary of old turns', isCompactSummary: true },
      { id: 'u_next', role: 'user', text: 'Continue question' }
    );
    emitFinishReason = 2; // MAX_TOKENS
    await rpc.runGenerationCore({ sliceEndIdx: 2 });
    assert.equal(sentContents.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(sentContents[0][0])), [[[null, '[Compacted conversation history]']], 'user']);
    assert.equal(sentContents[0][1][1], 'model');
    assert.equal(sentContents[0][2][1], 'user');
    assert.equal(activeMessages.some((m) => m.text === '[Compacted conversation history]'), false);

    // 2. MAX_TOKENS (finishReason === 2) recorded on modelMsg and sets wait tone
    const genMsg = activeMessages[activeMessages.length - 1];
    assert.equal(genMsg.finishReason, 2);
    assert.equal(rpc.state.statusTone, 'wait');
    assert.ok(rpc.state.statusText.includes('Max tokens'));

    // 3. Non-compact leading model turn does NOT inject anchor
    sentContents.length = 0;
    emitFinishReason = 1;
    activeMessages.length = 0;
    activeMessages.push(
      { id: 'm_plain', role: 'model', text: 'Plain leading model' },
      { id: 'u2', role: 'user', text: 'Reply' }
    );
    await rpc.runGenerationCore({ sliceEndIdx: 1 });
    assert.equal(sentContents[0][0][1], 'model');

    // 4. keep=0 with only summary active (no trailing user) rejected by validateSliceForGeneration
    const onlySummaryCheck = rpc.validateSliceForGeneration([
      { id: 'u_old', role: 'user', text: 'old', hidden: true, compactedIntoId: 'm_sum' },
      { id: 'm_sum', role: 'model', text: 'Summary', isCompactSummary: true },
    ], { isComposerSubmit: true });
    assert.equal(onlySummaryCheck.ok, false);
    assert.equal(onlySummaryCheck.reason, 'model-end');

    // 5. rerunTurn blocks summary, compacted source, and hidden turns; user rerun before summary does not splice summary
    sentContents.length = 0;
    activeMessages.length = 0;
    activeMessages.push(
      { id: 'u_a', role: 'user', text: 'Turn A', hidden: true, compactedIntoId: 'm_sum' },
      { id: 'u_b', role: 'user', text: 'Turn B' },
      { id: 'm_sum', role: 'model', text: 'Summary', isCompactSummary: true },
      { id: 'u_c', role: 'user', text: 'Turn C' }
    );
    rpc.rerunTurn(0); // compacted + hidden
    rpc.rerunTurn(2); // isCompactSummary
    assert.equal(sentContents.length, 0);
    assert.equal(activeMessages.length, 4);

    // Rerunning Turn B right before m_sum must NOT delete m_sum
    rpc.rerunTurn(1);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(activeMessages.some((m) => m.id === 'm_sum'), true);

    // 6. continueMaxTokensTurn appends user continuation, clears finishReason notice, and patches card
    let patchedId = null;
    Z.turns = { patchTurnCard: (id) => { patchedId = id; } };
    activeMessages.length = 0;
    activeMessages.push(
      { id: 'u1', role: 'user', text: 'Write essay' },
      { id: 'm1', role: 'model', text: 'Half...', finishReason: 2 }
    );
    assert.equal(rpc.continueMaxTokensTurn('m1'), true);
    assert.equal(patchedId, 'm1');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(activeMessages[1].maxTokensDismissed, true);
    assert.equal(activeMessages[2].role, 'user');
    assert.ok(/Continue/.test(activeMessages[2].text));
    assert.equal(activeMessages[3].role, 'model');
  } finally {
    cleanup();
  }
});

test('Step 2 beforeSend hook: sync pre-first-await execution, extraAttachments/draft mutation, non-composer skip, and clean abort/cancel', async () => {
  const { rpc, ctx, activeMessages, cleanup } = createRpcHarness();
  try {
    const Z = ctx.window.__aisZero;
    const chat = Z.db.getActiveChat();
    ctx.AbortController = AbortController;
    Z.db.store.prefs.activeChatId = chat.id;
    activeMessages.length = 0;
    Z.db.store.bodies = Z.db.store.bodies || new Map();
    Z.db.store.bodies.set(chat.id, activeMessages);
    Z.db.getActiveMessages = () => activeMessages;
    let draftAtts = [];
    Z.db.getDraftAttachments = () => draftAtts;
    Z.db.setDraftAttachments = (_cid, arr) => { draftAtts = arr; };
    Z.db.setChatDraft = () => {};
    Z.db.serializeAttachment = (a) => (a ? { ...a } : null);
    const toasts = [];
    Z.io = { showToast: (m) => toasts.push(String(m)) };

    Z.dom.autoResize = () => {};
    const composerTa = { value: 'Check @a.js', dataset: {}, style: {}, scrollHeight: 24, focus() {} };
    Z.uiRefs = { composerTa };

    const sentContents = [];
    rpc.state.aa = { J: Promise.resolve() };
    rpc.state.reqCls = function (args) { this.args = args; };
    rpc.state.zaFn = async () => 'h';
    rpc.state.waaTokenFn = async () => 'W'.repeat(1600);
    rpc.state.liveFy = {
      generateContent(req2) {
        sentContents.push(req2.args[1]);
        const handlers = {};
        setImmediate(() => {
          const cand = [[[[null, 'ok']]], 1];
          handlers.data?.([[cand]]);
          handlers.end?.();
        });
        return { on(ev, fn) { handlers[ev] = fn; }, cancel() {} };
      },
    };

    let hookCalls = 0;
    let syncInsideCaller = false;
    let nextMode = 'inject';
    let hookAbortSignal = null;
    Z.registerBeforeSendHook((hookCtx) => {
      hookCalls++;
      syncInsideCaller = true;
      hookAbortSignal = hookCtx.signal;
      if (nextMode === 'inject') {
        return {
          draft: 'Modified prompt @a.js',
          extraAttachments: [{ id: 'att_1', kind: 'text', name: 'a.js', mimeType: 'text/plain', size: 12, text: 'const x = 1;' }],
        };
      }
      if (nextMode === 'abort') {
        return { abort: true, toast: 'Blocked by hook' };
      }
      if (nextMode === 'false') {
        return false;
      }
      if (nextMode === 'throw') {
        throw new Error('Hook boom');
      }
      if (nextMode === 'wait-cancel') {
        return new Promise((resolve) => {
          hookCtx.signal.addEventListener('abort', () => resolve({ abort: true }), { once: true });
        });
      }
      return null;
    });

    // 1. Hook runs synchronously BEFORE first await & injects extraAttachments + draft mutation
    const p1 = rpc.runGenerationCore({ sliceEndIdx: null });
    assert.equal(syncInsideCaller, true, 'beforeSend hook must run synchronously before first await when body is cached');
    await p1;
    assert.equal(hookCalls, 1);
    assert.equal(activeMessages.length, 2);
    assert.equal(activeMessages[0].text, 'Modified prompt @a.js');
    assert.equal(activeMessages[0].attachments.length, 1);
    assert.equal(activeMessages[0].attachments[0].name, 'a.js');
    assert.ok(JSON.stringify(sentContents[0]).includes('const x = 1;'));

    // 2. Non-composer callers (sliceEndIdx !== null / replaceMsgId) MUST skip beforeSend
    const beforeNonComposer = hookCalls;
    await rpc.runGenerationCore({ sliceEndIdx: 0 });
    assert.equal(hookCalls, beforeNonComposer);

    // 3. { abort: true, toast }, false, and thrown error leave zero ghost user turn & preserve draft
    for (const mode of ['abort', 'false', 'throw']) {
      nextMode = mode;
      composerTa.value = 'Keep my draft';
      const countBefore = activeMessages.length;
      rpc.state.statusTone = 'ok';
      rpc.state.statusText = 'Ready';
      await rpc.runGenerationCore({ sliceEndIdx: null });
      assert.equal(activeMessages.length, countBefore, `mode=${mode} must not push user turn`);
      assert.equal(composerTa.value, 'Keep my draft', `mode=${mode} must preserve draft`);
      assert.equal(rpc.state.activeStreams.size, 0, `mode=${mode} must release lock`);
      assert.equal(rpc.state.statusTone, 'ok');
      assert.equal(rpc.state.statusText, 'Ready');
    }
    assert.ok(toasts.includes('Blocked by hook'));
    assert.ok(toasts.includes('Hook boom'));

    // 4. stopGeneration() aborts signal and releases lock during async beforeSend
    nextMode = 'wait-cancel';
    composerTa.value = 'Waiting prompt';
    const countBeforeCancel = activeMessages.length;
    const pCancel = rpc.runGenerationCore({ sliceEndIdx: null });
    assert.equal(rpc.state.activeStreams.size, 1);
    rpc.stopGeneration(chat.id);
    await pCancel;
    assert.equal(hookAbortSignal.aborted, true);
    assert.equal(activeMessages.length, countBeforeCancel);
    assert.equal(composerTa.value, 'Waiting prompt');
    assert.equal(rpc.state.activeStreams.size, 0);
  } finally {
    cleanup();
  }
});

test('v0.4.0-personal.2: CountTokens Direct REST 401/403 circuit breaker stops repeated 403 storms', async () => {
  let fetchCalls = 0;
  const { rpc, cleanup } = createRpcHarness({
    cookie: 'SAPISID=secretSapi',
    wizGlobalData: { WIu0Nc: 'key_403_a' },
    fetchImpl: async () => {
      fetchCalls++;
      return { ok: false, status: 403, text: async () => '' };
    },
  });
  try {
    rpc.state.sniffedApiKeys.push('key_403_b');
    assert.equal(rpc.state.directCountTokensDisabled, false);
    const r1 = await rpc.countTokensExact('First chunk', 'user', 'models/gemini-2.5-flash');
    assert.equal(r1, null);
    assert.equal(fetchCalls, 2); // tried both candidate keys once
    assert.equal(rpc.state.directCountTokensDisabled, true);

    // Subsequent calls must short-circuit with zero network requests
    const r2 = await rpc.countTokensExact('Second chunk', 'user', 'models/gemini-2.5-flash');
    const r3 = await rpc.countTokensExact('Third chunk', 'model', 'models/gemini-2.5-flash');
    assert.equal(r2, null);
    assert.equal(r3, null);
    assert.equal(fetchCalls, 2);

    // Late-sniffed new key resets circuit breaker cleanly via passive XHR header sniff (old bad keys remain skipped)
    let lastTriedKey = '';
    const { rpc: rpcLate, MockXMLHttpRequest: LateXhr, cleanup: cleanupLate } = createRpcHarness({
      cookie: 'SAPISID=secretSapi',
      wizGlobalData: { WIu0Nc: 'cold_bad_key' },
      fetchImpl: async (_url, init) => {
        lastTriedKey = init.headers['X-Goog-Api-Key'];
        if (lastTriedKey === 'cold_bad_key') return { ok: false, status: 403, text: async () => '' };
        return { ok: true, status: 200, text: async () => '[88]' };
      },
    });
    try {
      assert.equal(await rpcLate.countTokensExact('Cold', 'user', 'models/gemini-2.5-flash'), null);
      assert.equal(rpcLate.state.directCountTokensDisabled, true);
      const xhr = new LateXhr();
      xhr.open('POST', 'https://alkalimakersuite-pa.clients6.google.com/$rpc/MakerSuiteService/ListModels');
      xhr.setRequestHeader('X-Goog-Api-Key', 'late_good_key');
      xhr.send();
      assert.equal(rpcLate.state.directCountTokensDisabled, false);
      assert.equal(await rpcLate.countTokensExact('Warm', 'user', 'models/gemini-2.5-flash'), 88);
      assert.equal(lastTriedKey, 'late_good_key');
    } finally {
      cleanupLate();
    }
  } finally {
    cleanup();
  }
});

test('v0.4.0-personal.3: countTokensDirectRest single-flights concurrent initial 403 probes', async () => {
  let fetchCalls = 0;
  const { rpc, cleanup } = createRpcHarness({
    cookie: 'SAPISID=secretSapi',
    wizGlobalData: { WIu0Nc: 'key_a' },
    fetchImpl: async () => {
      fetchCalls++;
      await new Promise((r) => setTimeout(r, 15));
      return { ok: false, status: 403, text: async () => '' };
    },
  });
  try {
    rpc.state.sniffedApiKeys.push('key_b');
    const [r1, r2] = await Promise.all([
      rpc.countTokensDirectRest('Chunk one', 'user', 'models/gemini-2.5-flash'),
      rpc.countTokensDirectRest('Chunk two', 'model', 'models/gemini-2.5-flash'),
    ]);
    assert.equal(r1, null);
    assert.equal(r2, null);
    assert.equal(fetchCalls, 2);
    assert.equal(rpc.state.directCountTokensDisabled, true);

    // Concurrent initial 429 must hit fetch only once and propagate isRateLimit to waiters
    let calls429 = 0;
    const { rpc: rpc429, cleanup: cleanup429 } = createRpcHarness({
      cookie: 'SAPISID=secretSapi',
      wizGlobalData: { WIu0Nc: 'key_429' },
      fetchImpl: async () => {
        calls429++;
        await new Promise((r) => setTimeout(r, 15));
        return { ok: false, status: 429, text: async () => '' };
      },
    });
    try {
      const settled = await Promise.allSettled([
        rpc429.countTokensDirectRest('A', 'user', 'models/gemini-2.5-flash'),
        rpc429.countTokensDirectRest('B', 'model', 'models/gemini-2.5-flash'),
      ]);
      assert.equal(calls429, 1);
      assert.equal(settled[0].status, 'rejected');
      assert.equal(settled[1].status, 'rejected');
      assert.equal(settled[0].reason?.isRateLimit, true);
      assert.equal(settled[1].reason?.isRateLimit, true);
    } finally {
      cleanup429();
    }
  } finally {
    cleanup();
  }
});

test('CP 1 split: 03a/03b/03c load cleanly with zero __rpcBoot or internal helper leaks', async () => {
  const { Z, rpc, cleanup } = createRpcHarness();
  try {
    assert.deepEqual(RPC_MODULES, [
      '03a_rpc_hooks_waa.js',
      '03b_rpc_drive_tokens.js',
      '03c_rpc_generation.js',
    ]);
    assert.equal(Object.prototype.hasOwnProperty.call(Z, '__rpcBoot'), false);
    assert.equal(Object.getOwnPropertySymbols(Z).length, 0);
    for (const leaked of [
      'unwrapVal',
      'getAaReadyPromise',
      'cleanupWaaWarmupMonitor',
      'normalizeBaseUrl',
      'parseJsonWireRaw',
      'isRateLimitErr',
      'directCountTokensProbe',
      'startEngine',
    ]) {
      assert.equal(Object.prototype.hasOwnProperty.call(rpc, leaked), false, `Z.rpc must not expose internal helper ${leaked}`);
    }
    assert.equal(Object.isExtensible(rpc), true);
    assert.equal(Object.keys(rpc).length, 70);
  } finally {
    cleanup();
  }

  const bootPartialRpc = (toggles) => {
    const localStore = new Map([['ais_reremake_v1_toggles', JSON.stringify(toggles)]]);
    const stubWin = {
      location: { origin: 'https://aistudio.google.com', pathname: '/prompts/new_chat', href: 'https://aistudio.google.com/prompts/new_chat' },
      document: { hidden: false, visibilityState: 'visible', cookie: '', addEventListener() {}, removeEventListener() {} },
      localStorage: {
        getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
        setItem: (k, v) => localStore.set(k, String(v)),
      },
      addEventListener() {},
      removeEventListener() {},
      setTimeout: () => 1,
      clearTimeout() {},
      setInterval: () => 1,
      clearInterval() {},
      fetch: async () => ({ ok: false, status: 403, text: async () => '' }),
      XMLHttpRequest: function Xhr() {},
      console: { log() {}, warn() {}, error() {}, debug() {} },
      Math, Date, Object, Array, Map, Set, Promise, Error, Number, String, Boolean, RegExp, JSON, URL, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer,
    };
    stubWin.XMLHttpRequest.prototype = { open() {}, send() {}, setRequestHeader() {}, addEventListener() {} };
    stubWin.window = stubWin;
    stubWin.self = stubWin;
    stubWin.top = stubWin;
    stubWin.globalThis = stubWin;
    const ctx = vm.createContext(stubWin);
    vm.runInContext(CORE_00_SRC, ctx, { filename: '00_core.js' });
    for (const mod of RPC_MODULE_SRCS) {
      vm.runInContext(mod.src, ctx, { filename: mod.name });
    }
    return stubWin.__aisZero;
  };

  // Early-return cleanup guard: if 03c fails registerModule (disabled), Z.__rpcBoot must still be deleted
  const earlyZ = bootPartialRpc({ '03c_rpc_generation': false });
  assert.equal(Object.prototype.hasOwnProperty.call(earlyZ, '__rpcBoot'), false, 'Z.__rpcBoot must be cleaned up even when 03c returns early');

  // Prerequisite guard: if 03b is disabled while 03a & 03c are enabled, 03c must NOT register with undefined Drive helpers, and Z.__rpcBoot must still be deleted
  const no03bZ = bootPartialRpc({ '03b_rpc_drive_tokens': false });
  assert.equal(Object.prototype.hasOwnProperty.call(no03bZ, '__rpcBoot'), false, 'Z.__rpcBoot must be cleaned up when 03b is missing');
  assert.equal(no03bZ.list().some((m) => m.id === '03c_rpc_generation'), false, '03c must not register when prerequisite 03b Drive helpers are missing');
  assert.equal(no03bZ.rpc.runGenerationCore, undefined, '03c must not export broken runGenerationCore without 03b');

  // Cross-module 03a -> 03b shared directCountTokensProbe reset when passive sniffer records a fresh API key
  const fetchKeys = [];
  const h2 = createRpcHarness({
    cookie: 'SAPISID=secretSapi',
    wizGlobalData: { WIu0Nc: 'key_old' },
    fetchImpl: async (_url, opts) => {
      const k = opts?.headers?.['X-Goog-Api-Key'] || '';
      fetchKeys.push(k);
      if (k === 'key_fresh') return { ok: true, status: 200, text: async () => '[77]' };
      return { ok: false, status: 403, text: async () => '' };
    },
  });
  try {
    assert.equal(await h2.rpc.countTokensDirectRest('hello', 'user', 'models/gemini-2.5-flash'), null);
    assert.equal(h2.rpc.state.directCountTokensDisabled, true);
    // Trigger 03a passive fetch sniffer with a new API key header
    await h2.sandbox.fetch('https://alkalimakersuite-pa.clients6.google.com/$rpc/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/GetModel', {
      headers: { 'X-Goog-Api-Key': 'key_fresh' },
    });
    assert.equal(h2.rpc.state.directCountTokensDisabled, false);
    assert.equal(await h2.rpc.countTokensDirectRest('hello', 'user', 'models/gemini-2.5-flash'), 77);
    assert.ok(fetchKeys.includes('key_fresh'));
  } finally {
    h2.cleanup();
  }
});
