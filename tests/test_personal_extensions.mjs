import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SRC_00 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '00_core.js'), 'utf8');
const SRC_01 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '01_css_themes.js'), 'utf8');
const SRC_02 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '02_idb_store.js'), 'utf8');
const SRC_04 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '04_markdown.js'), 'utf8');
const SRC_05 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '05_minimap.js'), 'utf8');
const SRC_06 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '06_turn_cards.js'), 'utf8');
const SRC_07A = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '07a_workspace_controller.js'), 'utf8');
const SRC_07B = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '07b_media_and_modals.js'), 'utf8');
const SRC_07C = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '07c_context_manager.js'), 'utf8');
const SRC_07D = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '07d_cli_shell_ui.js'), 'utf8');
const SRC_12 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '12_ext_account_switcher.js'), 'utf8');
const SRC_13 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '13_ext_dual_gen.js'), 'utf8');
const SRC_14 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '14_ext_thought_strip.js'), 'utf8');
const SRC_16 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '16_ext_local_files.js'), 'utf8');

class MockClassList {
  constructor(el) { this.el = el; this.set = new Set(); }
  _sync(str) { this.set = new Set(String(str || '').split(/\s+/).filter(Boolean)); }
  add(...tokens) { for (const t of tokens) if (t) this.set.add(t); this.el._className = [...this.set].join(' '); }
  remove(...tokens) { for (const t of tokens) this.set.delete(t); this.el._className = [...this.set].join(' '); }
  toggle(t, force) {
    const on = force === undefined ? !this.set.has(t) : Boolean(force);
    if (on) this.set.add(t); else this.set.delete(t);
    this.el._className = [...this.set].join(' ');
    return on;
  }
  contains(t) { return this.set.has(t); }
}

class MockElement {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag || 'DIV').toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = { display: '', setProperty() {}, removeProperty() {} };
    this._className = '';
    this.classList = new MockClassList(this);
    this._textContent = '';
    this.id = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.scrollTop = 0;
    this.scrollHeight = 100;
    this.clientHeight = 100;
    this.clientWidth = 800;
    this.offsetTop = 0;
    this.offsetHeight = 40;
    this.selectionStart = 0;
    this.selectionEnd = 0;
  }
  setSelectionRange(s, e) {
    this.selectionStart = Number(s) || 0;
    this.selectionEnd = Number(e) || 0;
  }
  get className() { return this._className; }
  set className(v) { this._className = String(v || ''); this.classList._sync(this._className); }
  get textContent() { return this._textContent || this.children.map((c) => c.textContent || '').join(''); }
  set textContent(v) { this._textContent = String(v ?? ''); this.children = []; }
  get isConnected() {
    let cur = this;
    while (cur) { if (cur._isDocRoot) return true; cur = cur.parentNode; }
    return false;
  }
  appendChild(c) {
    if (!c) return c;
    if (c.nodeType === 11) {
      for (const fc of [...c.children]) this.appendChild(fc);
      c.children = [];
      return c;
    }
    if (c.parentNode && c.parentNode !== this) c.remove();
    if (!this.children.includes(c)) this.children.push(c);
    c.parentNode = this;
    return c;
  }
  append(...nodes) { for (const n of nodes) if (n && typeof n === 'object') this.appendChild(n); }
  insertBefore(n, ref) {
    if (!ref) return this.appendChild(n);
    const idx = this.children.indexOf(ref);
    if (idx < 0) return this.appendChild(n);
    if (n.parentNode) n.remove();
    this.children.splice(idx, 0, n);
    n.parentNode = this;
    return n;
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }
  replaceChildren(...nodes) {
    for (const c of [...this.children]) c.parentNode = null;
    this.children = [];
    this._textContent = '';
    for (const n of nodes) if (n && typeof n === 'object') this.appendChild(n);
  }
  replaceWith(node) {
    if (!this.parentNode) return;
    const p = this.parentNode;
    const idx = p.children.indexOf(this);
    this.parentNode = null;
    if (node) {
      if (node.parentNode) node.remove();
      p.children.splice(idx, 1, node);
      node.parentNode = p;
    } else {
      p.children.splice(idx, 1);
    }
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
    if (k === 'id') this.id = String(v);
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = String(v);
    }
  }
  getAttribute(k) { return k === 'id' ? this.id : (this.attributes.get(k) ?? null); }
  addEventListener(t, fn) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(fn); }
  removeEventListener(t, fn) { this.listeners.get(t)?.delete(fn); }
  dispatchEvent(ev) {
    const e = {
      target: this,
      currentTarget: this,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() {},
      ...ev,
    };
    for (const fn of [...(this.listeners.get(ev.type) || [])]) fn(e);
    return !e.defaultPrevented;
  }
  click() { this.dispatchEvent({ type: 'click' }); }
  focus() {}
  scrollIntoView(opts) { this._lastScrollIntoView = opts || true; }
  getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40, width: 100, height: 40 }; }
  closest(sel) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (matchesSimple(cur, sel)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
    const matchChain = (el, chain) => {
      const direct = chain.startsWith(':scope > ');
      const cleaned = direct ? chain.slice(':scope > '.length) : chain;
      const toks = cleaned.match(/(?:[^\s\[]+|\[[^\]]*\])+/g) || [];
      if (!toks.length || !matchesSimple(el, toks[toks.length - 1])) return false;
      if (direct && el.parentNode !== this) return false;
      let i = toks.length - 2;
      let anc = el.parentNode;
      while (i >= 0 && anc) { if (matchesSimple(anc, toks[i])) i--; anc = anc.parentNode; }
      return i < 0;
    };
    const walk = (node) => {
      for (const c of node.children || []) {
        for (const p of parts) if (matchChain(c, p)) { out.push(c); break; }
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}

function matchesSimple(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  let rest = sel;
  const attrs = [];
  rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
    const m = inner.match(/^([^=~*]+)(=)?(.*)$/);
    if (m) attrs.push([m[1].trim(), m[2] || '', m[3] ? m[3].trim().replace(/^["']|["']$/g, '') : null]);
    return '';
  });
  const classes = [];
  rest = rest.replace(/\.([A-Za-z0-9_-]+)/g, (_, cls) => { classes.push(cls); return ''; });
  const tag = rest.trim().toUpperCase();
  if (tag && el.tagName !== tag) return false;
  for (const cls of classes) if (!el.classList.contains(cls)) return false;
  for (const [k, op, v] of attrs) {
    const actual = el.getAttribute(k);
    if (actual === null) return false;
    if (op === '=' && actual !== v) return false;
  }
  return true;
}

function createExtHarness({ initialPathname = '/prompts/new_chat', mountNativeShell = false } = {}) {
  const localMap = new Map();
  const sessionMap = new Map();
  const body = new MockElement('body');
  const head = new MockElement('head');
  const html = new MockElement('html');
  html._isDocRoot = true;
  html.appendChild(head);
  html.appendChild(body);
  if (mountNativeShell) body.appendChild(new MockElement('app-root'));

  const docListeners = new Map();
  const mockKv = new Map();
  const mockClipboard = { lastText: '', failNext: false };
  const mockToasts = [];
  const mockDocument = {
    body,
    head,
    documentElement: html,
    activeElement: null,
    createElement: (t) => new MockElement(t),
    createElementNS: (_ns, t) => new MockElement(t),
    createDocumentFragment: () => ({
      nodeType: 11,
      children: [],
      appendChild(c) { if (c) this.children.push(c); return c; },
      append(...nodes) { for (const n of nodes) if (n) this.children.push(n); },
    }),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt || ''), parentNode: null, remove() {} }),
    getElementById: (id) => html.querySelector(`#${id}`),
    querySelector: (sel) => html.querySelector(sel),
    querySelectorAll: (sel) => html.querySelectorAll(sel),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchMockEvent(t, ev) {
      const e = { target: body, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(t) || [])]) fn(e);
      return e;
    },
  };

  const locationObj = {
    origin: 'https://aistudio.google.com',
    pathname: initialPathname,
    href: `https://aistudio.google.com${initialPathname}`,
  };

  const sandbox = {
    console, Date, Math, JSON, Array, Object, String, Number, Boolean, Set, Map, RegExp, Error, Promise,
    TextEncoder, TextDecoder, AbortController, Blob, Uint8Array,
    location: locationObj,
    history: { pushState() {}, replaceState() {} },
    open() {},
    document: mockDocument,
    localStorage: {
      getItem: (k) => (localMap.has(k) ? localMap.get(k) : null),
      setItem: (k, v) => { localMap.set(k, String(v)); },
      removeItem: (k) => { localMap.delete(k); },
    },
    sessionStorage: {
      getItem: (k) => (sessionMap.has(k) ? sessionMap.get(k) : null),
      setItem: (k, v) => { sessionMap.set(k, String(v)); },
      removeItem: (k) => { sessionMap.delete(k); },
    },
    navigator: {
      clipboard: {
        writeText: async (txt) => {
          if (mockClipboard.failNext) {
            mockClipboard.failNext = false;
            throw new Error('Clipboard denied');
          }
          mockClipboard.lastText = String(txt);
        },
      },
    },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout, clearTimeout, queueMicrotask,
    setInterval: () => 0, clearInterval() {},
    getComputedStyle: () => ({ lineHeight: '20px', fontSize: '14px' }),
    ResizeObserver: class { observe() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};

  const ctx = vm.createContext(sandbox);
  for (const [src, name] of [
    [SRC_00, '00_core.js'],
    [SRC_01, '01_css_themes.js'],
    [SRC_02, '02_idb_store.js'],
    [SRC_04, '04_markdown.js'],
    [SRC_05, '05_minimap.js'],
    [SRC_06, '06_turn_cards.js'],
    [SRC_07A, '07a_workspace_controller.js'],
    [SRC_07B, '07b_media_and_modals.js'],
    [SRC_07C, '07c_context_manager.js'],
    [SRC_07D, '07d_cli_shell_ui.js'],
    [SRC_12, '12_ext_account_switcher.js'],
    [SRC_13, '13_ext_dual_gen.js'],
    [SRC_14, '14_ext_thought_strip.js'],
    [SRC_16, '16_ext_local_files.js'],
  ]) {
    vm.runInContext(src, ctx, { filename: name });
  }

  const Z = ctx.window.__aisZero;
  Z.db.store.ready = true;
  Z.db.store.chats = [{ id: 'c1', title: 'Test Chat', messageCount: 0, updatedAt: Date.now() }];
  Z.db.store.prefs.activeChatId = 'c1';
  Z.db.store.bodies.set('c1', []);
  Z.db.markChatDirty = () => {};
  Z.db.markPrefsDirty = () => {};
  Z.db.saveKvImmediate = async (k, v) => { mockKv.set(k, v); return true; };
  Z.db.getKvImmediate = async (k) => (mockKv.has(k) ? mockKv.get(k) : null);
  Z.db.deleteKvImmediate = async (k) => { mockKv.delete(k); return true; };
  Z.io = { ...(Z.io || {}), showToast: (m) => mockToasts.push(String(m)) };
  return { Z, ctx, html, mockDocument, mockKv, mockClipboard, mockToasts, locationObj, sessionMap };
}

test('Extension 12 (Account Switcher): default OFF, toggle ON/OFF, URL builder, /u command, and 30s one-shot reopen flag', async () => {
  const h = createExtHarness({ initialPathname: '/u/1/prompts/new_chat', mountNativeShell: true });
  assert.equal(h.Z.isExtensionRegistered('enableAccountSwitcher'), true);
  assert.equal(h.Z.isFeatureEnabled('enableAccountSwitcher'), false);
  assert.equal(h.html.querySelector('.cli-acct-pill'), null);
  assert.equal(h.Z.extAccountSwitcher.buildAccountSlotUrl(2), 'https://aistudio.google.com/u/2/prompts/new_chat');

  // Toggle ON mounts pill, toggle OFF removes pill
  h.Z.setFeatureEnabled('enableAccountSwitcher', true);
  assert.ok(h.html.querySelector('.cli-acct-pill'));
  await h.Z.ui.runSlashCommand('/u 3');
  assert.equal(h.locationObj.href, 'https://aistudio.google.com/u/3/prompts/new_chat');
  assert.ok(h.sessionMap.has('__ais_reremake_reopen_once_v1'));

  h.Z.setFeatureEnabled('enableAccountSwitcher', false);
  assert.equal(h.html.querySelector('.cli-acct-pill'), null);

  // Fresh reopen flag returns true once and clears; stale flag (>30s) returns false and clears
  h.sessionMap.set('__ais_reremake_reopen_once_v1', JSON.stringify({ ts: Date.now() }));
  assert.equal(h.Z.extAccountSwitcher.consumeAccountSwitchReopen(), true);
  assert.equal(h.sessionMap.has('__ais_reremake_reopen_once_v1'), false);

  h.sessionMap.set('__ais_reremake_reopen_once_v1', JSON.stringify({ ts: Date.now() - 60000 }));
  assert.equal(h.Z.extAccountSwitcher.consumeAccountSwitchReopen(), false);
  assert.equal(h.sessionMap.has('__ais_reremake_reopen_once_v1'), false);
});

test('Extension 13 (A|B Dual Generation): default OFF, A|B toggle, pair rendering, undecided send-lock, winner choice, sibling unpairing, Thought Strip suppression, and 2-target RPC delegation', async () => {
  const h = createExtHarness();
  assert.equal(h.Z.isExtensionRegistered('enableDualGen'), true);
  assert.equal(h.Z.isFeatureEnabled('enableDualGen'), false);
  assert.equal(h.html.querySelector('.zs-dual-run-btn'), null);

  // Toggle ON mounts A|B button before sendBtn and adds rerunAb inside ··· menu
  h.Z.setFeatureEnabled('enableDualGen', true);
  h.Z.setFeatureEnabled('enableThoughtStrip', true);
  const dualBtn = h.html.querySelector('.zs-dual-run-btn');
  assert.ok(dualBtn);
  assert.equal(dualBtn.textContent, 'A|B');
  const compKids = h.Z.uiRefs.composerBarEl.children;
  assert.ok(compKids.indexOf(dualBtn) < compKids.indexOf(h.Z.uiRefs.sendBtn));

  // Seed undecided A|B pair with multi-step thoughts and verify Thought Step Strip is suppressed inside pair
  const sampleThought = '**Step one**\nalpha\n**Step two**\nbeta';
  const chat = h.Z.db.getActiveChat();
  const msgs = [
    { id: 'u1', role: 'user', text: 'Compare options' },
    { id: 'a1', role: 'model', text: 'Variant A text', thought: sampleThought, abGroupId: 'ab_1', abSide: 'A', isDualGen: true },
    { id: 'b1', role: 'model', text: 'Variant B text', thought: sampleThought, abGroupId: 'ab_1', abSide: 'B', isDualGen: true },
  ];
  h.Z.db.store.bodies.set(chat.id, msgs);
  chat.messageCount = msgs.length;
  h.Z.ui.renderChatMessages();

  const pairEl = h.html.querySelector('.zs-turn-pair');
  assert.ok(pairEl);
  assert.equal(pairEl.classList.contains('is-undecided'), true);
  assert.equal(pairEl.querySelectorAll('.zs-th-strip').length, 0);
  h.Z.setFeatureEnabled('enableThoughtStrip', false);
  assert.equal(h.Z.uiRefs.sendBtn.classList.contains('is-ab-locked'), true);
  pairEl.querySelector('.zs-turn[data-msg-id="b1"] [data-act="more"]').click();
  assert.ok(h.html.querySelector('.zs-turn-more-menu [data-act="rerunAb"]'));
  h.Z.turns.closeActiveTurnMoreMenu();

  // Picking variant B hides A, marks pair decided (collapsed), mounts Compare A|B toggle, and unlocks send button
  assert.equal(h.Z.extDualGen.chooseDualVariant('b1'), true);
  assert.equal(msgs[1].hidden, true);
  assert.equal(msgs[2].hidden, false);
  assert.equal(pairEl.classList.contains('is-decided'), true);
  assert.equal(pairEl.classList.contains('is-ab-expanded'), false);
  assert.ok(pairEl.querySelector('.zs-ab-compare-btn'));
  assert.equal(h.Z.extDualGen.toggleDualPairCompare(pairEl), true);
  assert.equal(pairEl.classList.contains('is-ab-expanded'), true);
  // Switching winner while expanded collapses and invalidates cached pair height
  let invalidatedPairId = null;
  h.Z.perf = { invalidateTurnHeight: (_cid, mid) => { invalidatedPairId = mid; } };
  assert.equal(h.Z.extDualGen.chooseDualVariant('a1'), true);
  assert.equal(pairEl.classList.contains('is-ab-expanded'), false);
  assert.equal(pairEl.classList.contains('is-decided'), true);
  assert.equal(invalidatedPairId, 'a1');
  assert.equal(h.Z.extDualGen.chooseDualVariant('b1'), true);
  assert.equal(h.Z.extDualGen.toggleDualPairCompare(pairEl), true);
  assert.equal(h.Z.extDualGen.toggleDualPairCompare(pairEl), false);
  assert.equal(pairEl.classList.contains('is-ab-expanded'), false);
  assert.equal(h.Z.uiRefs.sendBtn.classList.contains('is-ab-locked'), false);

  // rerunAb inside ··· menu resolves live index even after splicing a preceding turn
  pairEl.querySelector('.zs-turn[data-msg-id="b1"] [data-act="more"]').click();
  const rerunAbBtn = h.html.querySelector('.zs-turn-more-menu [data-act="rerunAb"]');
  assert.ok(rerunAbBtn);
  msgs.splice(0, 0, { id: 'u0', role: 'user', text: 'Inserted above' });
  let capturedRerunSlice = null;
  h.Z.rpc = {
    isChatGenerating: () => false,
    runGenerationCore: async (opts) => { capturedRerunSlice = opts.sliceEndIdx; return null; },
  };
  h.Z.confirm = async () => true;
  rerunAbBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(capturedRerunSlice, 1);
  // Restore seeded undecided state for deletion test
  msgs.splice(0, msgs.length,
    { id: 'u1', role: 'user', text: 'Compare options' },
    { id: 'a1', role: 'model', text: 'Variant A text', abGroupId: 'ab_1', abSide: 'A', isDualGen: true },
    { id: 'b1', role: 'model', text: 'Variant B text', abGroupId: 'ab_1', abSide: 'B', isDualGen: true }
  );
  h.Z.ui.renderChatMessages();
  const pairEl2 = h.html.querySelector('.zs-turn-pair');

  // Deleting A unpairs sibling B cleanly
  const cardA = pairEl2.querySelector('.zs-turn[data-msg-id="a1"]');
  const delHandled = h.Z.getTurnPairAdapter().onDeleteTurn(msgs[1], cardA, chat, msgs, pairEl2);
  assert.equal(delHandled, true);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[1].abGroupId, undefined);
  assert.equal(msgs[1].abSide, undefined);
  assert.equal(h.html.querySelector('.zs-turn-pair'), null);

  // runDualGeneration delegates 2 target subJobs to Z.rpc.runGenerationCore
  let capturedCoreArgs = null;
  h.Z.rpc = {
    isChatGenerating: () => false,
    runGenerationCore: async (opts) => {
      capturedCoreArgs = opts;
      const made = opts.createTargets({
        makeFreshModelMsg: (extra) => ({ id: `m_${extra.abSide}`, role: 'model', text: '', ...extra }),
        messages: msgs,
        chat,
        sliceEndIdx: null,
        targetChatId: chat.id,
      });
      return made;
    },
  };
  const made = await h.Z.extDualGen.runDualGeneration(null);
  assert.equal(capturedCoreArgs.dual, true);
  assert.equal(made.isMulti, true);
  assert.equal(made.subJobs.length, 2);
  assert.equal(made.subJobs[0].sideLabel, 'A');
  assert.equal(made.subJobs[1].sideLabel, 'B');

  // Verify Extension 13 CSS moves turn actions out of header overlay to bottom flex row
  const dualCss = h.html.querySelector('#__zero_ext_dual_css')?.textContent || '';
  assert.ok(dualCss.includes('#__zero_root .zs-turn-pair > .zs-turn > .zs-turn-actions-sticky'));
  assert.ok(dualCss.includes('order: 99;'));
  assert.ok(dualCss.includes('position: static;'));
  assert.ok(dualCss.includes('.zs-turn-pair .zs-ab-pick-btn'));
  assert.ok(dualCss.includes('margin-left: auto;'));
  assert.ok(dualCss.includes('#__zero_root .zs-turn-pair > .zs-turn > .zs-turn-footer'));
  assert.ok(dualCss.includes('#__zero_root .zs-turn-pair > .zs-turn.is-ab-winner.is-shielded'));

  // Toggle OFF removes A|B button cleanly
  h.Z.setFeatureEnabled('enableDualGen', false);
  assert.equal(h.html.querySelector('.zs-dual-run-btn'), null);
});

function createMockDirHandle(name, tree, opts = {}) {
  const perm = opts.perm || { current: 'granted', nextRequest: 'granted', throwSync: false };
  const makeFileHandle = (fName, entry) => ({
    kind: 'file',
    name: fName,
    getFile: async () => {
      const val = typeof entry === 'function' ? entry() : entry;
      const buf = val instanceof Uint8Array
        ? val
        : new TextEncoder().encode(String(val));
      return {
        name: fName,
        size: opts.sizeOverride?.[fName] ?? buf.byteLength,
        slice: (s = 0, e = buf.byteLength) => ({
          arrayBuffer: async () => buf.slice(s, e).buffer.slice(0),
        }),
        text: async () => new TextDecoder('utf-8').decode(buf),
      };
    },
  });
  const makeDir = (dName, obj) => ({
    kind: 'directory',
    name: dName,
    queryPermission: async () => perm.current,
    requestPermission: () => {
      if (perm.throwSync) throw Object.assign(new Error('No gesture'), { name: 'SecurityError' });
      perm.current = perm.nextRequest;
      return Promise.resolve(perm.current);
    },
    values: async function* () {
      for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === 'object' && !(v instanceof Uint8Array)) {
          yield makeDir(k, v);
        } else {
          yield makeFileHandle(k, v);
        }
      }
    },
    getDirectoryHandle: async (sub) => {
      const v = obj[sub];
      if (!v || typeof v !== 'object' || v instanceof Uint8Array) {
        const err = new Error('not dir');
        err.name = !v ? 'NotFoundError' : 'TypeMismatchError';
        throw err;
      }
      return makeDir(sub, v);
    },
    getFileHandle: async (fName) => {
      const v = obj[fName];
      if (v === undefined) {
        const err = new Error('missing');
        err.name = 'NotFoundError';
        throw err;
      }
      if (v && typeof v === 'object' && !(v instanceof Uint8Array)) {
        const err = new Error('is dir');
        err.name = 'TypeMismatchError';
        throw err;
      }
      return makeFileHandle(fName, v);
    },
  });
  return makeDir(name, tree);
}

test('Extension 16 (Local Files): default OFF, zero write APIs, core decoupling, @file parsing, ignore set & depth/count caps', async () => {
  // Static read-only guard on 16_ext_local_files.js
  assert.equal(/\b(createWritable|removeEntry|showSaveFilePicker)\b|readwrite|\bcreate\s*:\s*true\b/.test(SRC_16), false);
  // Zero coupling inside core/modules/00..11
  const coreModules = fs.readdirSync(path.join(ROOT_DIR, 'core', 'modules'))
    .filter((f) => /^(0[0-9]|1[01])_/.test(f) && f.endsWith('.js'));
  for (const mod of coreModules) {
    const src = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', mod), 'utf8');
    assert.equal(/16_ext_local_files|enableLocalFiles|extLocalFiles|AGY Handoff/.test(src), false, `Core module ${mod} must stay decoupled from Extension 16`);
  }

  const h = createExtHarness();
  const lf = h.Z.extLocalFiles;
  assert.ok(lf);
  assert.equal(h.Z.isExtensionRegistered('enableLocalFiles'), true);
  assert.equal(h.Z.isFeatureEnabled('enableLocalFiles'), false);
  assert.equal(h.html.querySelector('.zs-lf-chip'), null);
  assert.equal(h.html.querySelector('.zs-lf-at-pop'), null);

  // @file boundary & extraction edge cases
  assert.equal(lf.isValidAtBoundary(''), true);
  assert.equal(lf.isValidAtBoundary(' '), true);
  assert.equal(lf.isValidAtBoundary('('), true);
  assert.equal(lf.isValidAtBoundary('a'), false);
  assert.equal(lf.isValidAtBoundary('/'), false);
  assert.equal(lf.isSafeRelativePath('core/modules/00_core.js'), true);
  assert.equal(lf.isSafeRelativePath('../secret.txt'), false);
  assert.equal(lf.isSafeRelativePath('/etc/passwd'), false);
  assert.equal(lf.isSafeRelativePath('C:\\Users\\test\\a.txt'), false);
  assert.equal(lf.isSafeRelativePath('file.txt:stream'), false);
  assert.equal(lf.formatAtInsertion('docs/my notes.md'), '@"docs/my notes.md" ');
  assert.equal(lf.formatAtInsertion('core/a.js'), '@core/a.js ');

  const extracted = lf.extractFileRefsFromPrompt([
    'Email foo@bar.com and remake@google-ai-studio and /cmd@foo and @alice.',
    'Check @core/a.js, @"docs/my notes.md", @README.md! And duplicate @core/a.js.',
    'Reject @../escape.js @/abs/path.js @C:\\win\\a.js @foo:ads.txt',
    '```js',
    '// @ignored/in_fence.js',
    '```',
    'Inline `@also_ignored.js` stays skipped.',
  ].join('\n'), [{ path: 'README.md', pathLow: 'readme.md', nameLow: 'readme.md' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(extracted)), ['core/a.js', 'docs/my notes.md', 'README.md']);

  // Trigger scan with spaces & quoted paths
  assert.deepEqual(JSON.parse(JSON.stringify(lf.findActiveAtTrigger('Read @src/ap', 12))), { start: 5, end: 12, query: 'src/ap', quoted: false });
  assert.deepEqual(JSON.parse(JSON.stringify(lf.findActiveAtTrigger('Read @"docs/my no', 17))), { start: 5, end: 17, query: 'docs/my no', quoted: true });
  assert.equal(lf.findActiveAtTrigger('email foo@bar', 13), null);

  // Mount + ignore set (all 8 dirs incl. mixed case) + depth > 12 cap
  h.Z.setFeatureEnabled('enableLocalFiles', true);
  assert.ok(h.html.querySelector('.zs-lf-chip'));
  let deepObj = { 'too_deep.txt': 'x' };
  for (let d = 0; d < 14; d++) deepObj = { [`d${d}`]: deepObj };
  const tree = {
    'README.md': 'hello',
    '.GIT': { config: 'secret' },
    'Node_Modules': { pkg: { 'index.js': 'skip' } },
    dist: { 'out.js': 'skip' },
    build: { 'b.js': 'skip' },
    '.venv': { 'py.py': 'skip' },
    '.local': { 'priv.md': 'skip' },
    __pycache__: { 'a.pyc': 'skip' },
    target: { 'bin.o': 'skip' },
    src: { 'app.js': 'ok', 'utils.js': 'ok' },
    docs: { 'my notes.md': 'spaces' },
    deep: deepObj,
  };
  h.ctx.showDirectoryPicker = async () => createMockDirHandle('demo-repo', tree);
  const mounted = await lf.mountFolderInteractive();
  assert.equal(mounted.ok, true);
  const st = lf.getState();
  assert.equal(st.rootName, 'demo-repo');
  assert.deepEqual(JSON.parse(JSON.stringify(st.files.sort())), ['README.md', 'docs/my notes.md', 'src/app.js', 'src/utils.js']);
  assert.ok(h.mockKv.has('local_files:root_v1'));

  // Unsupported browser & AbortError cancel keep state intact
  h.ctx.showDirectoryPicker = async () => { throw Object.assign(new Error('cancel'), { name: 'AbortError' }); };
  const aborted = await lf.mountFolderInteractive();
  assert.equal(aborted.cancelled, true);
  assert.equal(lf.getState().mounted, true);

  // Toggle OFF cleans up chip/pop
  h.Z.setFeatureEnabled('enableLocalFiles', false);
  assert.equal(h.html.querySelector('.zs-lf-chip'), null);
  assert.equal(h.html.querySelector('.zs-lf-at-pop'), null);

  // Unmount removes persisted KV handle
  h.Z.setFeatureEnabled('enableLocalFiles', true);
  await lf.unmountFolder();
  assert.equal(h.mockKv.has('local_files:root_v1'), false);
  assert.equal(lf.getState().mounted, false);
});

test('Extension 16: keyboard/IME coordination, live re-read boundaries (256 KB, 8 KB null), permission gate & Copy AGY Handoff', async () => {
  const h = createExtHarness();
  const lf = h.Z.extLocalFiles;
  h.Z.setFeatureEnabled('enableLocalFiles', true);

  let liveText = '\uFEFFline1\r\nline2';
  const binAt8191 = new Uint8Array(8200).fill(65);
  binAt8191[8191] = 0;
  const exact256k = 'x'.repeat(256 * 1024);
  const over256k = 'x'.repeat(256 * 1024 + 1);
  const perm = { current: 'granted', nextRequest: 'granted', throwSync: false };
  const dirHandle = createMockDirHandle('ws', {
    'live.js': () => liveText,
    'exact.txt': exact256k,
    'over.txt': over256k,
    'bin.dat': binAt8191,
    sub1: { 'dup.js': 'one' },
    sub2: { 'dup.js': 'two' },
    docs: { 'my file.md': 'space content' },
  }, { perm });
  h.ctx.showDirectoryPicker = async () => dirHandle;
  await lf.mountFolderInteractive();

  // Keyboard & IME coordination
  const ta = h.Z.uiRefs.composerTa;
  ta.value = 'Open @live';
  ta.setSelectionRange(10, 10);
  ta.dispatchEvent({ type: 'input' });
  const pop = h.html.querySelector('.zs-lf-at-pop');
  assert.equal(pop.classList.contains('open'), true);
  // IME composing must NOT be intercepted
  const imeRes = ta.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
  assert.equal(imeRes, true);
  // Tab inserts selection & closes popup explicitly (even without input event)
  const tabAllowed = ta.dispatchEvent({ type: 'keydown', key: 'Tab' });
  assert.equal(tabAllowed, false);
  assert.equal(ta.value, 'Open @live.js ');
  assert.equal(pop.classList.contains('open'), false);

  // Live disk mutation reflected on send; exact 256 KB accepted; 256 KB+1 & byte 8191 null skipped; ambiguous basename skipped
  liveText = 'MUTATED_FROM_DISK';
  const rExact = await lf.readFreshFileAttachment(dirHandle, 'exact.txt');
  assert.equal(rExact.ok, true);
  const rOver = await lf.readFreshFileAttachment(dirHandle, 'over.txt');
  assert.equal(rOver.ok, false);
  assert.ok(rOver.reason.includes('256 KB'));
  const rBin = await lf.readFreshFileAttachment(dirHandle, 'bin.dat');
  assert.equal(rBin.ok, false);
  assert.equal(rBin.reason, 'binary file');
  const rDup = await lf.readFreshFileAttachment(dirHandle, 'dup.js');
  assert.equal(rDup.ok, false);
  assert.ok(rDup.reason.includes('ambiguous'));

  const sendRes = await lf.onBeforeSend({ draft: 'Review @live.js and @"docs/my file.md"', attachments: [], setStatus() {} });
  assert.equal(sendRes.extraAttachments.length, 2);
  assert.equal(sendRes.extraAttachments[0].text, 'MUTATED_FROM_DISK');
  assert.equal(sendRes.extraAttachments[1].name, 'docs/my file.md');

  // Expired permission throwing SecurityError opens #__zero_portal dialog with Cancel / Grant / Skip
  perm.current = 'prompt';
  perm.throwSync = true;
  const expiredPromise = lf.onBeforeSend({
    draft: 'Check @live.js',
    attachments: [],
    signal: new AbortController().signal,
    setStatus() {},
  });
  await new Promise((r) => setTimeout(r, 15));
  const modal = h.html.querySelector('.zs-lf-modal[role="dialog"][aria-modal="true"]');
  assert.ok(modal);
  const cancelBtn = modal.querySelectorAll('.zs-lf-btn').find((b) => b.textContent === 'Cancel');
  cancelBtn.click();
  assert.deepEqual(JSON.parse(JSON.stringify(await expiredPromise)), { abort: true });

  // Copy AGY Handoff: code card + dynamic fence + context files + thought/streaming suppression + clipboard failure
  const srCode = '<<<<<<< SEARCH\nconst x = 1;\n=======\nconst x = 2;\n>>>>>>> REPLACE\n```js\nfoo\n```';
  const cardText = lf.buildCodeCardHandoff({
    code: srCode,
    lang: 'js',
    suggestedFileName: 'src/app.js',
    msg: { id: 'm1', role: 'model', text: 'patch' },
    messages: [
      { id: 'u1', role: 'user', text: 'Fix @src/app.js', attachments: [{ kind: 'text', name: 'live.js', text: 'a' }] },
      { id: 'm1', role: 'model', text: 'patch' },
    ],
    rootName: 'ws',
  });
  assert.ok(cardText.includes('SEARCH/REPLACE patch'));
  assert.ok(cardText.includes('````js'));
  assert.ok(cardText.includes('`live.js`'));
  assert.ok(cardText.includes('`src/app.js`'));

  // Code card button hidden during streaming/thought, shown when settled
  const streamingCard = h.Z.md.buildCodeBlockCard('js', 'console.log(1)', null, { isBody: true, isStreaming: true });
  assert.equal(streamingCard.querySelector('.zs-lf-handoff-btn'), null);
  const thoughtCard = h.Z.md.buildCodeBlockCard('js', 'console.log(1)', null, { isThought: true, isStreaming: false });
  assert.equal(thoughtCard.querySelector('.zs-lf-handoff-btn'), null);
  const settledCard = h.Z.md.buildCodeBlockCard('js', 'console.log(1)', 'm1:0', { isBody: true, isStreaming: false, msg: { id: 'm1', role: 'model', text: 'hi' }, cbIdx: 0 });
  const handoffBtn = settledCard.querySelector('.zs-lf-handoff-btn');
  assert.ok(handoffBtn);
  h.mockClipboard.failNext = true;
  handoffBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(h.mockToasts.some((t) => t.includes('Clipboard copy failed')));
  handoffBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(h.mockClipboard.lastText.includes('# AGY Handoff'));

  // Turn ··· action present for model turn & absent when disabled
  const turnActions = h.Z.getTurnActionProviders()
    .map((fn) => fn({ msg: { id: 'm1', role: 'model', text: 'Guidance here' }, messages: [] }))
    .filter(Boolean);
  assert.ok(turnActions.some((b) => b.getAttribute('data-act') === 'copy-agy-handoff'));

  h.Z.setFeatureEnabled('enableLocalFiles', false);
  const offCard = h.Z.md.buildCodeBlockCard('js', 'console.log(1)', 'm1:0', { isBody: true, isStreaming: false });
  assert.equal(offCard.querySelector('.zs-lf-handoff-btn'), null);
});

test('Extension 16 review fixes: CJK punctuation, unmounted Enter pass-through, denied modal, sync mount throw, caps, dedup, abort, unmount race, hydrate & inline backticks', async () => {
  const h = createExtHarness();
  const lf = h.Z.extLocalFiles;
  h.Z.setFeatureEnabled('enableLocalFiles', true);

  // 1. CJK / fullwidth punctuation stripping
  const cjkRefs = lf.extractFileRefsFromPrompt(
    'Check @src/app.js\u3002 Also \uFF08@docs/guide.md\uFF09 and \u300C@README.md\u300D!',
    [{ path: 'README.md', pathLow: 'readme.md', nameLow: 'readme.md' }]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(cjkRefs)), ['src/app.js', 'docs/guide.md', 'README.md']);

  // 2. findActiveAtTrigger preserves trailing period & unclosed quote
  assert.deepEqual(JSON.parse(JSON.stringify(lf.findActiveAtTrigger('Open @src/app.js.', 12))), {
    start: 5,
    end: 16,
    query: 'src/ap',
    quoted: false,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(lf.findActiveAtTrigger('Open @"docs/my foo bar', 14))), {
    start: 5,
    end: 14,
    query: 'docs/my',
    quoted: true,
  });

  // 3. Unmounted Enter does NOT hijack non-file @mention; Tab opens mount prompt
  const ta = h.Z.uiRefs.composerTa;
  let mountPicked = 0;
  h.ctx.showDirectoryPicker = async () => {
    mountPicked++;
    throw Object.assign(new Error('cancel'), { name: 'AbortError' });
  };
  ta.value = 'Ask @alice';
  ta.setSelectionRange(10, 10);
  ta.dispatchEvent({ type: 'input' });
  const pop = h.html.querySelector('.zs-lf-at-pop');
  assert.equal(pop.classList.contains('open'), true);
  // Enter passes through to composer's normal send handler (07d calls preventDefault + runGeneration) and closes pop
  let rpcRuns = 0;
  h.Z.rpc = { runGeneration: () => { rpcRuns++; } };
  const enterAllowed = ta.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(enterAllowed, false);
  assert.equal(mountPicked, 0);
  assert.equal(rpcRuns, 1);
  assert.equal(pop.classList.contains('open'), false);
  // Tab triggers mount picker
  ta.value = 'Open @';
  ta.setSelectionRange(6, 6);
  ta.dispatchEvent({ type: 'input' });
  const tabAllowed = ta.dispatchEvent({ type: 'keydown', key: 'Tab' });
  assert.equal(tabAllowed, false);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mountPicked, 1);

  // 4. mode: 'mount' synchronous throw shows toast & resolves { abort: true }
  h.ctx.showDirectoryPicker = () => {
    throw Object.assign(new Error('Policy blocked'), { name: 'SecurityError' });
  };
  const mountGateP = lf.onBeforeSend({
    draft: 'Check @src/app.js',
    attachments: [],
    signal: new AbortController().signal,
    setStatus() {},
  });
  await new Promise((r) => setTimeout(r, 15));
  const mountModal = h.html.querySelector('.zs-lf-modal[role="dialog"][aria-modal="true"]');
  assert.ok(mountModal);
  const mountBtn = mountModal.querySelectorAll('.zs-lf-btn').find((b) => /Mount Folder/.test(b.textContent));
  mountBtn.click();
  assert.deepEqual(JSON.parse(JSON.stringify(await mountGateP)), { abort: true });
  assert.ok(h.mockToasts.some((t) => t.includes('Policy blocked')));

  // 5. permState === 'denied' modal makes 'Pick Folder Again' primary and omits 'Grant Read Access & Send'
  const deniedPerm = { current: 'denied', nextRequest: 'denied', throwSync: false };
  const deniedHandle = createMockDirHandle('denied-repo', { 'a.js': 'ok' }, { perm: deniedPerm });
  h.ctx.showDirectoryPicker = async () => deniedHandle;
  await lf.mountFolderInteractive();
  const deniedP = lf.onBeforeSend({
    draft: 'Check @a.js',
    attachments: [],
    signal: new AbortController().signal,
    setStatus() {},
  });
  await new Promise((r) => setTimeout(r, 15));
  const deniedModal = h.html.querySelector('.zs-lf-modal[role="dialog"][aria-modal="true"]');
  assert.ok(deniedModal);
  const deniedBtns = deniedModal.querySelectorAll('.zs-lf-btn');
  assert.equal(deniedBtns.some((b) => /Grant Read Access/.test(b.textContent)), false);
  const pickBtn = deniedBtns.find((b) => /Pick Folder Again/.test(b.textContent));
  assert.ok(pickBtn?.classList.contains('primary'));
  deniedBtns.find((b) => b.textContent === 'Cancel').click();
  assert.deepEqual(JSON.parse(JSON.stringify(await deniedP)), { abort: true });

  // 6. AbortSignal closes modal cleanly
  const ac = new AbortController();
  const abortP = lf.onBeforeSend({
    draft: 'Check @a.js',
    attachments: [],
    signal: ac.signal,
    setStatus() {},
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(h.html.querySelector('.zs-lf-modal[role="dialog"][aria-modal="true"]'));
  ac.abort();
  assert.deepEqual(JSON.parse(JSON.stringify(await abortP)), { abort: true });
  assert.equal(h.html.querySelector('.zs-lf-modal'), null);

  // 7. unmountFolder() racing with in-flight requestRootPermissionAndIndex() stays unmounted
  let resolveSlowPerm;
  const slowHandle = {
    kind: 'directory',
    name: 'slow-repo',
    queryPermission: async () => 'prompt',
    requestPermission: () => new Promise((r) => { resolveSlowPerm = r; }),
    values: async function* () {},
  };
  h.ctx.showDirectoryPicker = async () => slowHandle;
  await lf.mountFolderInteractive();
  const permRaceP = lf.requestRootPermissionAndIndex();
  await lf.unmountFolder();
  resolveSlowPerm('granted');
  const raceRes = await permRaceP;
  assert.equal(raceRes.cancelled, true);
  assert.equal(lf.getState().mounted, false);
  assert.equal(lf.getState().permState, 'none');

  // 8. Dedup against existing ctx.attachments + MAX_FILES_PER_SEND (12) + MAX_TOTAL_BYTES_PER_SEND (1 MB) + all-skipped modal
  const manyTree = {};
  for (let i = 0; i < 14; i++) manyTree[`f${i}.txt`] = `content-${i}`;
  for (let i = 0; i < 5; i++) manyTree[`big${i}.txt`] = 'Z'.repeat(240 * 1024);
  const manyHandle = createMockDirHandle('cap-repo', manyTree);
  h.ctx.showDirectoryPicker = async () => manyHandle;
  await lf.mountFolderInteractive();

  const dedupRes = await lf.onBeforeSend({
    draft: 'Check @f0.txt and @f1.txt',
    attachments: [{ kind: 'text', name: 'f0.txt', text: 'content-0' }],
    setStatus() {},
  });
  assert.equal(dedupRes.extraAttachments.length, 1);
  assert.equal(dedupRes.extraAttachments[0].name, 'f1.txt');

  const cap12Draft = Array.from({ length: 14 }, (_, i) => `@f${i}.txt`).join(' ');
  const cap12Res = await lf.onBeforeSend({ draft: cap12Draft, attachments: [], setStatus() {} });
  assert.equal(cap12Res.extraAttachments.length, 12);

  const cap1MbDraft = Array.from({ length: 5 }, (_, i) => `@big${i}.txt`).join(' ');
  const cap1MbRes = await lf.onBeforeSend({ draft: cap1MbDraft, attachments: [], setStatus() {} });
  assert.equal(cap1MbRes.extraAttachments.length, 4);

  const allSkipP = lf.onBeforeSend({
    draft: 'Check @missing1.js',
    attachments: [],
    signal: new AbortController().signal,
    setStatus() {},
  });
  await new Promise((r) => setTimeout(r, 20));
  const skipModal = h.html.querySelector('.zs-lf-modal[role="dialog"][aria-modal="true"]');
  assert.ok(skipModal);
  skipModal.querySelectorAll('.zs-lf-btn').find((b) => /Send Without/.test(b.textContent)).click();
  assert.equal(await allSkipP, null);

  // 9. hydrateSavedRoot passively reads queryPermission ('prompt') without calling requestPermission
  let reqCalled = 0;
  const h2 = createExtHarness();
  h2.mockKv.set('local_files:root_v1', {
    kind: 'directory',
    name: 'saved-repo',
    queryPermission: async () => 'prompt',
    requestPermission: () => { reqCalled++; return Promise.resolve('granted'); },
  });
  h2.Z.setFeatureEnabled('enableLocalFiles', true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(reqCalled, 0);
  assert.equal(h2.Z.extLocalFiles.getState().rootName, 'saved-repo');
  assert.equal(h2.Z.extLocalFiles.getState().permState, 'prompt');

  // 10. buildTurnHandoff, detectPatchKind & formatInlineCode with backticks
  assert.equal(lf.detectPatchKind('--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-a\n+b', 'txt'), 'Unified diff');
  assert.equal(lf.detectPatchKind('const a = 1;', 'js'), 'Code / implementation snippet');
  assert.equal(lf.formatInlineCode('weird`name'), '``weird`name``');
  const turnText = lf.buildTurnHandoff({
    msg: { id: 'm2', role: 'model', text: 'Do the refactor cleanly.' },
    messages: [
      { id: 'u2', role: 'user', text: 'Look at @core/a.js', attachments: [] },
      { id: 'm2', role: 'model', text: 'Do the refactor cleanly.' },
    ],
    rootName: 'my`repo',
  });
  assert.ok(turnText.includes('# AGY Handoff'));
  assert.ok(turnText.includes('``my`repo``'));
  assert.ok(turnText.includes('`core/a.js`'));
  assert.ok(turnText.includes('Do the refactor cleanly.'));
});
