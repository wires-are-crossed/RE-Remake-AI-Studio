import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { CORE_MODULES } from '../core/build.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SRC_00 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '00_core.js'), 'utf8');
const SRC_01 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '01_css_themes.js'), 'utf8');
const SRC_02 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '02_idb_store.js'), 'utf8');
const SRC_04 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '04_markdown.js'), 'utf8');
const SRC_05 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '05_minimap.js'), 'utf8');
const SRC_06 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '06_turn_cards.js'), 'utf8');
const UI_07_MODULES = CORE_MODULES.filter((f) => /^07[a-z]?_/.test(f));
const UI_07_SRCS = UI_07_MODULES.map((name) => ({
  name,
  src: fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', name), 'utf8'),
}));
const SRC_14 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '14_ext_thought_strip.js'), 'utf8');
const SRC_15 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '15_ext_compact.js'), 'utf8');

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
    ...UI_07_SRCS.map((m) => [m.src, m.name]),
    [SRC_14, '14_ext_thought_strip.js'],
    [SRC_15, '15_ext_compact.js'],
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

test('Extension 14 (Thought Step Strip): step extraction, default OFF, live toggle, exclusion suppression, and safe jump', () => {
  const h = createExtHarness();
  assert.equal(h.Z.isExtensionRegistered('enableThoughtStrip'), true);
  assert.equal(h.Z.isFeatureEnabled('enableThoughtStrip'), false);

  const ext = h.Z.extThoughtStrip;
  // 1. extractThoughtSteps: bold, headings, Unicode/Korean, fenced-code exclusion, <2 empty, 24-step cap
  assert.deepEqual(Array.from(ext.extractThoughtSteps('**Only one step**\nbody')), []);
  const sampleThought = [
    '**Analyze request:**',
    'Reading details.',
    '```md',
    '# Fake heading inside code',
    '**Fake bold inside code**',
    '```',
    '### Plan implementation',
    'Designing steps.',
    '**Verify result**',
    'Done.',
  ].join('\n');
  const steps = ext.extractThoughtSteps(sampleThought);
  assert.deepEqual(Array.from(steps.map((s) => s.label)), ['Analyze request', 'Plan implementation', 'Verify result']);

  const manySteps = Array.from({ length: 30 }, (_, i) => `**Step ${i + 1}**\ntext`).join('\n');
  assert.equal(ext.extractThoughtSteps(manySteps).length, 24);

  // Long thought > 80KB scales pct against full source length (not MAX_SCAN_CHARS)
  const longThought = '**Start**\n' + 'x'.repeat(50000) + '\n**Mid**\n' + 'y'.repeat(120000);
  const longSteps = ext.extractThoughtSteps(longThought);
  assert.equal(longSteps.length, 2);
  assert.ok(longSteps[1].pct < 0.35, `Expected pct < 0.35, got ${longSteps[1].pct}`);

  // Heading with inline markdown normalizes cleanly for matching
  const inlineSteps = ext.extractThoughtSteps('## **Step** `one`\nbody\n## **Step** `two`\nbody');
  assert.deepEqual(Array.from(inlineSteps.map((s) => s.label)), ['Step one', 'Step two']);

  // 2. Default OFF renders zero .zs-th-strip
  const chat = h.Z.db.getActiveChat();
  const msgs = [{ id: 'm_th1', role: 'model', text: 'Answer', thought: sampleThought }];
  h.Z.db.store.bodies.set(chat.id, msgs);
  chat.messageCount = 1;
  h.Z.ui.renderChatMessages();
  assert.equal(h.html.querySelector('.zs-th-strip'), null);

  // 3. Live toggle ON mounts strip between .zs-thought-head and .zs-thought-body
  h.Z.setFeatureEnabled('enableThoughtStrip', true);
  const thCard = h.html.querySelector('.zs-thought-card');
  const strip = thCard.querySelector('.zs-th-strip');
  assert.ok(strip);
  assert.equal(thCard.children[0].classList.contains('zs-thought-head'), true);
  assert.equal(thCard.children[1], strip);
  assert.equal(thCard.children[2].classList.contains('zs-thought-body'), true);
  assert.ok(strip.querySelector('.zs-th-strip-meta'));
  assert.ok(strip.querySelector('.zs-th-strip-track'));
  assert.equal(strip.querySelectorAll('.zs-th-step-idx').length, 3);
  assert.equal(strip.querySelectorAll('.zs-th-step-btn').length, 3);

  // 3b. Messages tagged with abGroupId suppress Thought Step Strip even when enabled
  msgs.push(
    { id: 'm_da', role: 'model', text: 'A', thought: sampleThought, abGroupId: 'ab_strip_test', abSide: 'A' },
    { id: 'm_db', role: 'model', text: 'B', thought: sampleThought, abGroupId: 'ab_strip_test', abSide: 'B' }
  );
  h.Z.ui.renderChatMessages();
  assert.equal(h.html.querySelectorAll('.zs-turn[data-msg-id="m_da"] .zs-th-strip, .zs-turn[data-msg-id="m_db"] .zs-th-strip').length, 0);
  msgs.splice(1, 2);
  h.Z.ui.renderChatMessages();
  const thCard2 = h.html.querySelector('.zs-thought-card');
  const strip2 = thCard2.querySelector('.zs-th-strip');

  // 4. Click-to-jump on collapsed card expands card, re-renders stale body, matches p > strong, and scrolls center
  const thBody = thCard2.querySelector('.zs-thought-body');
  thBody.dataset.zsRenderedTh = 'stale';
  assert.equal(thCard2.classList.contains('expanded'), false);
  const firstStepBtn = strip2.querySelectorAll('.zs-th-step-btn')[0];
  firstStepBtn.click();
  assert.equal(thCard2.classList.contains('expanded'), true);
  assert.equal(h.Z.uiState.expandedThoughts.has('m_th1'), true);
  assert.equal(thCard2.querySelector('.cli-th-chev').textContent, '\u25be');
  const matchedP = thBody.querySelector('p');
  assert.ok(matchedP?._lastScrollIntoView);
  assert.equal(matchedP._lastScrollIntoView.block, 'center');
  assert.equal(firstStepBtn.classList.contains('is-active'), true);
  assert.equal(strip2.querySelector('.zs-th-strip-meta').textContent, '1/3');

  // 4b. Rebuilding strip (e.g. streaming finishes) preserves active step highlight & k/N meta
  const rebuiltStrip = ext.decorateThoughtCard({
    msg: msgs[0],
    chat,
    card: h.html.querySelector('.zs-turn'),
    thCard: thCard2,
    thHead: thCard2.querySelector('.zs-thought-head'),
    thBody,
    thChevron: thCard2.querySelector('.cli-th-chev'),
    isStreaming: true,
    isExcluded: false,
  });
  assert.ok(rebuiltStrip);
  assert.equal(rebuiltStrip.querySelector('.zs-th-strip-meta').textContent, '1/3');
  assert.equal(rebuiltStrip.querySelectorAll('.zs-th-step-btn')[0].classList.contains('is-active'), true);

  // 5. Exclusion hides/removes strip via syncTurnContextStates
  msgs[0].thoughtHidden = true;
  h.Z.turns.syncTurnContextStates();
  assert.equal(thCard2.classList.contains('is-ctx-excluded'), true);
  assert.equal(thCard2.querySelector('.zs-th-strip'), null);
  msgs[0].thoughtHidden = false;
  h.Z.turns.syncTurnContextStates();
  assert.ok(thCard2.querySelector('.zs-th-strip'));

  // 6. Toggle OFF removes strip cleanly
  h.Z.setFeatureEnabled('enableThoughtStrip', false);
  assert.equal(h.html.querySelector('.zs-th-strip'), null);
});

test('Extension 15 (Conversation Compaction /compact): default OFF, plan bounds, live findIndex, modal stream/abort/MAX_TOKENS, Hide Above, Restore, New Clean Chat', async () => {
  // Zero direct coupling to Extensions 14 / 15 across all CORE_MODULES (including letter-suffixed splits)
  for (const mod of CORE_MODULES) {
    const src = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', mod), 'utf8');
    assert.equal(/14_ext_thought_strip|enableThoughtStrip|extThoughtStrip|15_ext_compact|enableCompact|extCompact/.test(src), false, `Core module ${mod} must stay decoupled from Extensions 14/15`);
  }

  const h = createExtHarness({ mountNativeShell: true });
  assert.equal(h.Z.isExtensionRegistered('enableCompact'), true);
  assert.equal(h.Z.isFeatureEnabled('enableCompact'), false);

  const chat = h.Z.db.getActiveChat();
  const msgs = [
    { id: 'u1', role: 'user', text: 'First question about auth tokens and session handling' },
    { id: 'm1', role: 'model', text: 'First answer describing token flow in detail' },
    { id: 'u2', role: 'user', text: 'Pinned requirement', shielded: true },
    { id: 'm2', role: 'model', text: 'Second answer with code changes' },
    { id: 'u3', role: 'user', text: 'Third follow-up question' },
    { id: 'm3', role: 'model', text: 'Latest answer' },
  ];
  h.Z.db.store.bodies.set('c1', msgs);
  chat.messageCount = msgs.length;

  const toasts = [];
  h.Z.io = { showToast: (t) => toasts.push(String(t)) };
  h.Z.confirm = async () => true;
  let lastStreamOpts = null;
  let streamMode = 'ok';
  h.Z.rpc = {
    state: {
      liveFy: { ok: true },
      models: [{ id: 'models/gemini-2.5-flash', name: 'Gemini 2.5 Flash' }],
    },
    isChatGenerating: () => false,
    getModelMeta: () => ({ id: 'models/gemini-2.5-flash', name: 'Gemini 2.5 Flash' }),
    buildGenerationConfig: () => [null, ['STOP_X'], null, 4096, 1, 0.95, 64],
    deepCloneJson: (v) => JSON.parse(JSON.stringify(v)),
    streamRawGenerateContent: async (opts) => {
      lastStreamOpts = opts;
      if (streamMode === 'abort') {
        return new Promise((_resolve, reject) => {
          opts.signal.addEventListener('abort', () => {
            const e = new Error('Aborted');
            e.name = 'AbortError';
            reject(e);
          }, { once: true });
        });
      }
      if (streamMode === 'empty') return { text: '   ', finishReason: 1 };
      if (streamMode === 'max') {
        opts.onChunk?.({ text: 'Partial summary' }, { text: 'Partial summary' });
        return { text: 'Partial summary', finishReason: 2 };
      }
      opts.onChunk?.({ text: 'Concise ' }, { text: 'Concise ' });
      opts.onChunk?.({ text: 'handoff summary.' }, { text: 'Concise handoff summary.' });
      return { text: 'Concise handoff summary.', finishReason: 1 };
    },
  };

  // 1. Default OFF: zero compact buttons, /compact shows toast
  h.Z.ui.renderChatMessages();
  assert.equal(h.html.querySelector('[data-act="compact-up-to"]'), null);
  await h.Z.uiRefs.runSlashCommand('/compact');
  assert.ok(toasts.some((t) => /Settings > Extensions/.test(t)));

  // 2. computeCompactPlan boundary values
  const ext = h.Z.extCompact;
  const pKeep2 = ext.computeCompactPlan(msgs, { keepRecent: 2 });
  assert.equal(pKeep2.ok, true);
  assert.deepEqual(Array.from(pKeep2.targetMessages.map((m) => m.id)), ['u1', 'm1', 'm2']); // shielded u2 skipped
  assert.equal(pKeep2.shieldedSkippedCount, 1);
  assert.equal(pKeep2.keptCount, 3); // u2 (shielded) + u3 + m3

  const pKeep0 = ext.computeCompactPlan(msgs, { keepRecent: 0 });
  assert.equal(pKeep0.ok, true);
  assert.equal(pKeep0.targetMessages.length, 5);

  const pKeepTooBig = ext.computeCompactPlan(msgs, { keepRecent: 99 });
  assert.equal(pKeepTooBig.ok, false);

  const pUpToInf = ext.computeCompactPlan(msgs, { upToIdx: Infinity });
  assert.equal(pUpToInf.ok, false);

  const pUpTo = ext.computeCompactPlan(msgs, { upToIdx: 3 });
  assert.equal(pUpTo.ok, true);
  assert.deepEqual(Array.from(pUpTo.targetMessages.map((m) => m.id)), ['u1', 'm1', 'm2']);

  // 3. Enable extension -> compact action appears inside ··· menu & resolves live index after array shift
  h.Z.setFeatureEnabled('enableCompact', true);
  const m2Card = h.html.querySelector('.zs-turn[data-msg-id="m2"]');
  assert.equal(m2Card.querySelector('[data-act="compact-up-to"]'), null);
  m2Card.querySelector('[data-act="more"]').click();
  const compactTurnBtn = h.html.querySelector('.zs-turn-more-menu [data-act="compact-up-to"]');
  assert.ok(compactTurnBtn);
  assert.ok(compactTurnBtn.textContent.includes('Compact up to this turn'));
  msgs.unshift({ id: 'u0', role: 'user', text: 'Inserted earlier turn' });
  compactTurnBtn.click(); // must resolve live index of m2 (now 4, not stale 3!)
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(lastStreamOpts);
  assert.deepEqual(Array.from(lastStreamOpts.generationConfig[1]), []);
  assert.deepEqual(Array.from(lastStreamOpts.tools), []);
  assert.ok(lastStreamOpts.contents[0][0][0][1].includes('Inserted earlier turn'));
  assert.equal(h.html.querySelector('.zs-compact-preview').value, 'Concise handoff summary.');

  // 4. Close modal & test AbortController cancel disables Apply until edited/regenerated, plus empty & MAX_TOKENS
  h.html.querySelector('.zs-compact-close').click();
  streamMode = 'abort';
  const abortModal = ext.openCompactModal({ keepRecent: 2, autoStart: true });
  assert.ok(abortModal);
  abortModal.previewTa.value = 'Partial aborted text';
  abortModal.cancelBtn.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(abortModal.statusEl.textContent, 'Cancelled');
  assert.equal(abortModal.applyBtn.disabled, true);
  assert.equal(abortModal.newChatBtn.disabled, true);
  abortModal.previewTa.value = 'User edited summary';
  abortModal.previewTa.dispatchEvent({ type: 'input' });
  assert.equal(abortModal.statusEl.textContent, 'Edited');
  assert.equal(abortModal.applyBtn.disabled, false);
  assert.equal(abortModal.newChatBtn.disabled, false);
  abortModal.close();

  streamMode = 'empty';
  const emptyModal = ext.openCompactModal({ keepRecent: 2, autoStart: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(emptyModal.applyBtn.disabled, true);
  assert.ok(emptyModal.bannerEl.classList.contains('is-visible'));
  emptyModal.close();

  streamMode = 'max';
  const maxModal = ext.openCompactModal({ keepRecent: 2, autoStart: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(maxModal.statusEl.textContent, 'MAX_TOKENS');
  assert.ok(maxModal.bannerEl.textContent.includes('MAX_TOKENS'));

  // 5. Apply & Hide Above -> badge & restore bar survive syncTurnContextStates()
  await maxModal.applyHideAbove();
  const sumMsg = msgs.find((m) => m.isCompactSummary);
  assert.ok(sumMsg);
  assert.equal(sumMsg.role, 'model');
  assert.equal(msgs.find((m) => m.id === 'u0').hidden, true);
  assert.equal(msgs.find((m) => m.id === 'u0').compactedIntoId, sumMsg.id);
  assert.equal(msgs.find((m) => m.id === 'u2').hidden, undefined); // shielded untouched
  h.Z.turns.syncTurnContextStates();
  const sumCard = h.html.querySelector(`.zs-turn[data-msg-id="${sumMsg.id}"]`);
  assert.ok(sumCard.querySelector('.zs-compact-badge'));
  assert.ok(sumCard.querySelector('.zs-compact-bar .zs-compact-restore-btn'));

  // 5b. patchTurnCard / turn:rendered preserves badge & restore bar
  h.Z.turns.patchTurnCard(sumMsg.id);
  const patchedSumCard = h.html.querySelector(`.zs-turn[data-msg-id="${sumMsg.id}"]`);
  assert.ok(patchedSumCard.querySelector('.zs-compact-badge'));
  assert.ok(patchedSumCard.querySelector('.zs-compact-bar .zs-compact-restore-btn'));

  // 5c. applyHideAboveToChat ignores turns shielded or hidden after modal open
  const shieldedAfter = { id: 'u_late_shield', role: 'user', text: 'shielded later', shielded: true };
  const lateCheck = ext.applyHideAboveToChat(chat, [shieldedAfter], [shieldedAfter], 'summary');
  assert.equal(lateCheck.ok, false);

  // 6. Incremental chain compaction S1 -> S2
  const pChain = ext.computeCompactPlan(msgs, { keepRecent: 1 });
  assert.equal(pChain.ok, true);
  assert.ok(pChain.targetMessages.some((m) => m.id === sumMsg.id));
  assert.ok(ext.buildCompactionTranscript(pChain.targetMessages).includes('[Previous Summary]'));

  // 7. Restore compacted turns removes summary and restores original turns
  await ext.restoreSummaryGroup(sumMsg.id);
  assert.equal(msgs.some((m) => m.id === sumMsg.id), false);
  assert.equal(msgs.find((m) => m.id === 'u0').hidden, undefined);
  assert.equal(msgs.find((m) => m.id === 'u0').compactedIntoId, undefined);

  // 8. Open in New Clean Chat keeps original chat untouched
  const origSnapshotLen = msgs.length;
  streamMode = 'ok';
  const cleanModal = ext.openCompactModal({ keepRecent: 2, autoStart: true });
  await new Promise((r) => setTimeout(r, 15));
  await cleanModal.openNewCleanChat();
  assert.equal(msgs.length, origSnapshotLen);
  assert.equal(msgs.some((m) => m.isCompactSummary), false);
  assert.notEqual(h.Z.db.getActiveChat().id, 'c1');
  const cleanMsgs = h.Z.db.getActiveMessages();
  assert.equal(cleanMsgs[0].isCompactSummary, true);
  assert.equal(cleanMsgs[0].compactMeta.fromChatId, 'c1');
  assert.ok(cleanMsgs.some((m) => m.text === 'Pinned requirement'));

  // 9. Toggle OFF cleans up compact UI elements
  h.Z.setFeatureEnabled('enableCompact', false);
  assert.equal(h.html.querySelector('.zs-compact-badge'), null);
  assert.equal(h.html.querySelector('.zs-compact-bar'), null);
  assert.equal(h.html.querySelector('[data-act="compact-up-to"]'), null);
});
