import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CORE_00_PATH = path.join(ROOT_DIR, 'core', 'modules', '00_core.js');
const RPC_03_PATH = path.join(ROOT_DIR, 'core', 'modules', '03_rpc_engine.js');

const CORE_00_SRC = fs.readFileSync(CORE_00_PATH, 'utf8');
const RPC_03_SRC = fs.readFileSync(RPC_03_PATH, 'utf8');

function createRpcHarness({
  cookie = '',
  wizGlobalData = {},
  fetchImpl = null,
  enableIntervals = false,
} = {}) {
  const docListeners = new Map();
  const storage = new Map();
  const intervals = [];

  const mockDocument = {
    cookie,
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
      for (const fn of docListeners.get(type) || []) fn(ev);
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
    emitLoad(responseText, responseType = '') {
      this.responseType = responseType;
      this.responseText = responseText;
      this.response = responseText;
      for (const fn of this._listeners?.load || []) fn();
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
    store: { ready: true, prefs },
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

  vm.runInContext(RPC_03_SRC, ctx, { filename: '03_rpc_engine.js' });

  const cleanup = () => {
    Z.rpc.stopHookScanTimer();
    for (const id of intervals) clearInterval(id);
  };

  return { sandbox, ctx, Z, rpc: Z.rpc, mockDocument, MockXMLHttpRequest, prefs, activeMessages, cleanup };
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
