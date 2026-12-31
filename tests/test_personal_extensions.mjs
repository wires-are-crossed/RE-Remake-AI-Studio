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
    const e = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev };
    for (const fn of [...(this.listeners.get(ev.type) || [])]) fn(e);
    return true;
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
    addEventListener() {},
    removeEventListener() {},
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
    navigator: {},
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
  return { Z, ctx, html, locationObj, sessionMap };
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
