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
const SRC_05 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '05_minimap.js'), 'utf8');
const SRC_06 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '06_turn_cards.js'), 'utf8');
const SRC_07A = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '07a_workspace_controller.js'), 'utf8');
const SRC_07B = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '07b_media_and_modals.js'), 'utf8');
const SRC_07C = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '07c_context_manager.js'), 'utf8');
const SRC_07D = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '07d_cli_shell_ui.js'), 'utf8');
const SRC_09 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '09_export_import.js'), 'utf8');

function cloneIdbVal(v) {
  if (v === null || v === undefined || typeof v !== 'object') return v;
  return structuredClone(v);
}

function createMockIndexedDB({ initialDbs = {}, supportDatabasesApi = true } = {}) {
  const dbDefs = new Map();
  for (const [name, def] of Object.entries(initialDbs)) {
    const stores = new Map();
    for (const [sName, sDef] of Object.entries(def.stores || {})) {
      const records = new Map();
      for (const rec of sDef.records || []) {
        const key = rec[sDef.keyPath || 'id'];
        records.set(key, cloneIdbVal(rec));
      }
      stores.set(sName, { keyPath: sDef.keyPath || 'id', records });
    }
    dbDefs.set(name, { version: def.version || 2, stores });
  }

  const openLog = [];
  const txLog = [];
  const closeLog = [];
  const liveHandles = [];

  function makeReq(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => executor(req));
    return req;
  }

  function makeDbHandle(name, def) {
    let closed = false;
    const objectStoreNames = {
      contains(sName) {
        return def.stores.has(sName);
      },
    };
    const db = {
      name,
      version: def.version,
      objectStoreNames,
      onversionchange: null,
      createObjectStore(sName, opts = {}) {
        const s = { keyPath: opts.keyPath || 'id', records: new Map() };
        def.stores.set(sName, s);
        return {
          createIndex() {},
        };
      },
      close() {
        closed = true;
        closeLog.push({ name });
      },
      isClosed() {
        return closed;
      },
      transaction(storeNames, mode = 'readonly') {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        txLog.push({ db: name, stores: [...names], mode });
        const tx = {
          mode,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort() {
            tx.error = new Error('Transaction aborted');
            if (typeof tx.onabort === 'function') tx.onabort({ target: tx });
          },
          objectStore(sName) {
            const st = def.stores.get(sName);
            if (!st) throw new Error(`Missing objectStore ${sName} in ${name}`);
            return {
              get(key) {
                return makeReq((r) => {
                  r.result = st.records.has(key) ? cloneIdbVal(st.records.get(key)) : undefined;
                  r.onsuccess?.({ target: r });
                });
              },
              getAll() {
                return makeReq((r) => {
                  r.result = Array.from(st.records.values()).map(cloneIdbVal);
                  r.onsuccess?.({ target: r });
                });
              },
              getAllKeys() {
                return makeReq((r) => {
                  r.result = Array.from(st.records.keys());
                  r.onsuccess?.({ target: r });
                });
              },
              put(val) {
                if (mode === 'readonly') throw new Error(`Write attempted on readonly transaction in ${name}`);
                const copy = cloneIdbVal(val);
                const key = copy[st.keyPath];
                st.records.set(key, copy);
                return makeReq((r) => {
                  r.result = key;
                  r.onsuccess?.({ target: r });
                });
              },
              delete(key) {
                if (mode === 'readonly') throw new Error(`Delete attempted on readonly transaction in ${name}`);
                st.records.delete(key);
                return makeReq((r) => {
                  r.result = undefined;
                  r.onsuccess?.({ target: r });
                });
              },
            };
          },
        };
        setTimeout(() => {
          tx.oncomplete?.({ target: tx });
        }, 0);
        return tx;
      },
    };
    liveHandles.push(db);
    return db;
  }

  const indexedDB = {
    open(name, version) {
      openLog.push({ name, version: version ?? null });
      const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      queueMicrotask(() => {
        let def = dbDefs.get(name);
        let upgraded = false;
        if (!def) {
          def = { version: version || 1, stores: new Map() };
          dbDefs.set(name, def);
          upgraded = true;
        } else if (version && version > def.version) {
          def.version = version;
          upgraded = true;
        }
        const db = makeDbHandle(name, def);
        req.result = db;
        if (upgraded && typeof req.onupgradeneeded === 'function') {
          let aborted = false;
          const upgTx = {
            abort() {
              aborted = true;
              dbDefs.delete(name);
            },
          };
          req.onupgradeneeded({ target: { result: db, transaction: upgTx } });
          if (aborted) {
            req.onsuccess?.({ target: req });
            return;
          }
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };

  if (supportDatabasesApi) {
    indexedDB.databases = async () => {
      return Array.from(dbDefs.entries()).map(([name, def]) => ({ name, version: def.version }));
    };
  }

  return { indexedDB, dbDefs, openLog, txLog, closeLog, liveHandles };
}

class MockClassList {
  constructor(el) {
    this.el = el;
    this.set = new Set();
  }
  _syncFromAttr(str) {
    this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
  }
  add(...tokens) {
    for (const t of tokens) if (t) this.set.add(t);
    this.el._className = Array.from(this.set).join(' ');
  }
  remove(...tokens) {
    for (const t of tokens) this.set.delete(t);
    this.el._className = Array.from(this.set).join(' ');
  }
  toggle(t, force) {
    if (force === undefined) {
      if (this.set.has(t)) { this.set.delete(t); this.el._className = Array.from(this.set).join(' '); return false; }
      this.set.add(t); this.el._className = Array.from(this.set).join(' '); return true;
    }
    if (force) this.set.add(t); else this.set.delete(t);
    this.el._className = Array.from(this.set).join(' ');
    return Boolean(force);
  }
  contains(t) {
    return this.set.has(t);
  }
}

class MockElement {
  constructor(tagName) {
    this.nodeType = 1;
    this.tagName = String(tagName || 'DIV').toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = {
      display: '',
      setProperty() {},
      removeProperty() {},
    };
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
    this.clientWidth = 200;
    this.offsetTop = 0;
    this.offsetHeight = 40;
    this.offsetWidth = 200;
  }
  get className() {
    return this._className;
  }
  set className(v) {
    this._className = String(v || '');
    this.classList._syncFromAttr(this._className);
  }
  get textContent() {
    if (this._textContent) return this._textContent;
    return this.children.map(c => c.textContent || '').join('');
  }
  set textContent(v) {
    this._textContent = String(v ?? '');
    this.children = [];
  }
  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur._isDocRoot) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  appendChild(child) {
    if (!child) return child;
    if (child.parentNode && child.parentNode !== this) {
      child.remove();
    }
    if (!this.children.includes(child)) this.children.push(child);
    child.parentNode = this;
    return child;
  }
  append(...nodes) {
    for (const n of nodes) if (n && typeof n === 'object') this.appendChild(n);
  }
  insertBefore(newNode, refNode) {
    if (!refNode) return this.appendChild(newNode);
    const idx = this.children.indexOf(refNode);
    if (idx < 0) throw new Error('NotFoundError: refNode is not a child of this node');
    if (newNode.parentNode) newNode.remove();
    this.children.splice(idx, 0, newNode);
    newNode.parentNode = this;
    return newNode;
  }
  after(newNode) {
    if (!this.parentNode) return;
    if (newNode.parentNode) newNode.remove();
    const idx = this.parentNode.children.indexOf(this);
    this.parentNode.children.splice(idx + 1, 0, newNode);
    newNode.parentNode = this.parentNode;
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
    for (const n of nodes) {
      if (n && typeof n === 'object') this.appendChild(n);
    }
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
  getAttribute(k) {
    if (k === 'id') return this.id;
    return this.attributes.get(k) ?? null;
  }
  addEventListener(type, fn, opts) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    if (opts && typeof opts === 'object' && opts.signal) {
      opts.signal.addEventListener('abort', () => this.listeners.get(type)?.delete(fn), { once: true });
    }
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatchEvent(ev) {
    if (!ev || !ev.type) return true;
    const eventObj = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev };
    for (const fn of [...(this.listeners.get(ev.type) || [])]) fn(eventObj);
    return true;
  }
  getBoundingClientRect() {
    return { top: 0, left: 0, right: 100, bottom: 40, width: 100, height: 40 };
  }
  scrollIntoView() {}
  contains(other) {
    if (other === this) return true;
    for (const c of this.children) if (c.contains?.(other)) return true;
    return false;
  }
  closest(selector) {
    const parts = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
    let cur = this;
    while (cur) {
      for (const sel of parts) {
        if (matchesSimpleSelector(cur, sel)) return cur;
      }
      cur = cur.parentNode;
    }
    return null;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  querySelectorAll(selector) {
    const out = [];
    const parts = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
    const matchChain = (el, chain) => {
      const tokens = (chain.match(/(?:[^\s\[]+|\[[^\]]*\])+/g) || []).filter(Boolean);
      if (!tokens.length || !matchesSimpleSelector(el, tokens[tokens.length - 1])) return false;
      let idx = tokens.length - 2;
      let anc = el.parentNode;
      while (idx >= 0 && anc) {
        if (matchesSimpleSelector(anc, tokens[idx])) idx--;
        anc = anc.parentNode;
      }
      return idx < 0;
    };
    const walk = (node) => {
      for (const c of node.children || []) {
        for (const sel of parts) {
          if (matchChain(c, sel)) { out.push(c); break; }
        }
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  click() {
    this.dispatchEvent({ type: 'click' });
  }
  focus() {}
}

function matchesSimpleSelector(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  let rest = sel;
  const attrMatches = [];
  rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
    const m = inner.match(/^([^=~*]+)(\*=|=)?(.*)$/);
    if (m) {
      const k = m[1].trim();
      const op = m[2] || '';
      const val = op ? m[3].trim().replace(/\s+i$/, '').replace(/^["']|["']$/g, '') : null;
      attrMatches.push([k, op, val]);
    }
    return '';
  });
  const classMatches = [];
  rest = rest.replace(/\.([A-Za-z0-9_-]+)/g, (_, cls) => {
    classMatches.push(cls);
    return '';
  });
  const tag = rest.trim().toUpperCase();
  if (tag && el.tagName !== tag) return false;
  for (const cls of classMatches) if (!el.classList.contains(cls)) return false;
  for (const [k, op, v] of attrMatches) {
    const actual = el.getAttribute(k);
    if (actual === null) return false;
    if (op === '*=' && !actual.toLowerCase().includes(String(v || '').toLowerCase())) return false;
    if (op === '=' && actual !== v) return false;
  }
  return true;
}

function createIdbHarness({ initialDbs = {}, supportDatabasesApi = true, withUi = false, withIo = false, initialPathname = '', mountNativeShell = false } = {}) {
  const mockIdb = createMockIndexedDB({ initialDbs, supportDatabasesApi });
  const localMap = new Map();
  const sessionMap = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const body = new MockElement('body');
  const head = new MockElement('head');
  const documentElement = new MockElement('html');
  documentElement._isDocRoot = true;
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  const mockDocument = {
    body,
    head,
    documentElement,
    activeElement: null,
    visibilityState: 'visible',
    createElement(tag) { return new MockElement(tag); },
    createElementNS(_ns, tag) { return new MockElement(tag); },
    createTextNode(txt) { return { nodeType: 3, textContent: String(txt || ''), parentNode: null, remove() {} }; },
    getElementById(id) { return documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return documentElement.querySelector(sel); },
    querySelectorAll(sel) { return documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, opts) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
      if (opts && typeof opts === 'object' && opts.signal) {
        opts.signal.addEventListener('abort', () => docListeners.get(type)?.delete(fn), { once: true });
      }
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
  };

  const locationObj = {
    origin: 'https://aistudio.google.com',
    pathname: initialPathname || '',
    search: '',
    hash: '',
    href: `https://aistudio.google.com${initialPathname || ''}`,
  };
  const historyObj = {
    pushState(_state, _title, url) {
      if (typeof url === 'string') {
        const nextPath = url.split('?')[0].split('#')[0];
        locationObj.pathname = nextPath;
        locationObj.href = `https://aistudio.google.com${url}`;
      }
    },
    replaceState(_state, _title, url) {
      if (typeof url === 'string') {
        const nextPath = url.split('?')[0].split('#')[0];
        locationObj.pathname = nextPath;
        locationObj.href = `https://aistudio.google.com${url}`;
      }
    },
  };

  if (mountNativeShell) {
    const appRoot = new MockElement('app-root');
    const msApp = new MockElement('ms-app');
    const layout = new MockElement('div');
    layout.className = 'makersuite-layout';
    const navbar = new MockElement('ms-navbar-v2');
    const navContent = new MockElement('div');
    navContent.className = 'nav-content v3-left-nav expanded';
    const navHeader = new MockElement('div');
    navHeader.className = 'navbar-header v3-design';
    const logoLink = new MockElement('a');
    logoLink.className = 'logo-link';
    logoLink.setAttribute('href', '/prompts/new_chat');
    const toggleBtn = new MockElement('button');
    toggleBtn.className = 'navbar-toggle-button';
    toggleBtn.setAttribute('aria-label', 'Collapse navigation menu');
    toggleBtn.addEventListener('click', () => {
      navContent.classList.toggle('collapsed');
      navContent.classList.toggle('expanded');
    });
    navHeader.appendChild(logoLink);
    navHeader.appendChild(toggleBtn);
    const navEl = new MockElement('nav');
    const navItems = new MockElement('ms-nav-items-v2');
    const mainItems = new MockElement('ms-nav-items-main-v2');
    const pgItems = new MockElement('ms-nav-items-playground-v2');
    const modalityNav = new MockElement('ms-playground-modality-nav');
    const pgLink = new MockElement('button');
    pgLink.className = 'playground-link';
    pgLink.textContent = 'Playground';
    const imgBtn = new MockElement('button');
    imgBtn.textContent = 'Images';
    modalityNav.appendChild(pgLink);
    modalityNav.appendChild(imgBtn);
    const historyLink = new MockElement('a');
    historyLink.setAttribute('href', '/library');
    historyLink.textContent = 'History';
    pgItems.appendChild(modalityNav);
    pgItems.appendChild(historyLink);
    const buildItems = new MockElement('ms-nav-items-build-v2');
    const appsLink = new MockElement('a');
    appsLink.setAttribute('href', '/apps');
    appsLink.textContent = 'New app';
    buildItems.appendChild(appsLink);
    const dashLink = new MockElement('a');
    dashLink.setAttribute('href', '/billing');
    dashLink.textContent = 'Dashboard';
    const docsLink = new MockElement('a');
    docsLink.setAttribute('href', '/docs');
    docsLink.textContent = 'Documentation';
    mainItems.appendChild(pgItems);
    mainItems.appendChild(buildItems);
    mainItems.appendChild(dashLink);
    mainItems.appendChild(docsLink);
    navItems.appendChild(mainItems);
    const bottomActions = new MockElement('div');
    bottomActions.className = 'bottom-actions';
    bottomActions.appendChild(new MockElement('ms-navbar-promo-card'));
    bottomActions.appendChild(new MockElement('ms-navbar-footer'));
    navEl.appendChild(navItems);
    navEl.appendChild(bottomActions);
    navContent.appendChild(navHeader);
    navContent.appendChild(navEl);
    navbar.appendChild(navContent);

    const layoutWrap = new MockElement('div');
    layoutWrap.className = 'layout-wrapper';
    const routerOutlet = new MockElement('span');
    routerOutlet.className = 'router-outlet-wrapper';
    if (/^(\/u\/\d+)?\/prompts\/new_chat\/?$/.test(initialPathname || '')) {
      const renderer = new MockElement('ms-prompt-renderer');
      const chunkEditor = new MockElement('ms-chunk-editor');
      const mainSec = new MockElement('section');
      mainSec.className = 'chunk-editor-main';
      const rightPanel = new MockElement('ms-right-side-panel');
      const contentWrap = new MockElement('div');
      contentWrap.className = 'content-container';
      contentWrap.appendChild(new MockElement('ms-run-settings'));
      rightPanel.appendChild(contentWrap);
      chunkEditor.appendChild(mainSec);
      chunkEditor.appendChild(rightPanel);
      renderer.appendChild(chunkEditor);
      routerOutlet.appendChild(renderer);
    }
    layoutWrap.appendChild(routerOutlet);
    layout.appendChild(navbar);
    layout.appendChild(layoutWrap);
    msApp.appendChild(layout);
    appRoot.appendChild(msApp);
    body.appendChild(appRoot);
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
    Promise,
    TextEncoder,
    TextDecoder,
    AbortController,
    Blob,
    Uint8Array,
    crypto: globalThis.crypto,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    location: locationObj,
    history: historyObj,
    open: (url) => { sandbox.__openedUrls.push(url); return {}; },
    __openedUrls: [],
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    indexedDB: mockIdb.indexedDB,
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
    document: mockDocument,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout,
    queueMicrotask,
    setInterval: () => 0,
    clearInterval() {},
    getComputedStyle: () => ({ lineHeight: '20px', fontSize: '14px', boxSizing: 'border-box', borderTopWidth: '0', borderBottomWidth: '0', paddingTop: '0', paddingBottom: '0' }),
    ResizeObserver: class { observe() {} disconnect() {} },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  sandbox.innerWidth = 1440;
  sandbox.innerHeight = 900;
  sandbox.addEventListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, new Set());
    winListeners.get(type).add(fn);
  };
  sandbox.removeEventListener = (type, fn) => {
    winListeners.get(type)?.delete(fn);
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(SRC_00, ctx, { filename: '00_core.js' });
  if (withUi) vm.runInContext(SRC_01, ctx, { filename: '01_css_themes.js' });
  vm.runInContext(SRC_02, ctx, { filename: '02_idb_store.js' });
  if (withUi) {
    vm.runInContext(SRC_05, ctx, { filename: '05_minimap.js' });
    vm.runInContext(SRC_06, ctx, { filename: '06_turn_cards.js' });
    vm.runInContext(SRC_07A, ctx, { filename: '07a_workspace_controller.js' });
    vm.runInContext(SRC_07B, ctx, { filename: '07b_media_and_modals.js' });
    vm.runInContext(SRC_07C, ctx, { filename: '07c_context_manager.js' });
    vm.runInContext(SRC_07D, ctx, { filename: '07d_cli_shell_ui.js' });
  }
  if (withIo) {
    vm.runInContext(SRC_09, ctx, { filename: '09_export_import.js' });
  }

  return {
    ctx,
    Z: ctx.window.__aisZero,
    mockIdb,
    localMap,
    docListeners,
    winListeners,
    body,
    documentElement,
    locationObj,
    historyObj,
  };
}

test('Empty-browser guard: never calls indexedDB.open("ais_zero_db_v1") when absent or databases() unavailable', async () => {
  // Case A: indexedDB.databases() returns []
  const h1 = createIdbHarness({ initialDbs: {}, supportDatabasesApi: true });
  await h1.Z.db.initDb();
  assert.equal(h1.mockIdb.openLog.some(x => x.name === 'ais_zero_db_v1'), false);
  assert.equal(h1.mockIdb.openLog.some(x => x.name === 'ais_reremake_db_v1'), true);
  assert.equal(h1.Z.db.store.prefs.migratedLegacyPrompts, true);
  assert.ok(h1.Z.db.store.prompts.length >= 2);
  h1.Z.setEnabled('02_idb_store', false);
  assert.ok(h1.localMap.has('ais_reremake_v1_toggles'));
  assert.equal(h1.localMap.has('ais_zero_v1_toggles'), false);

  // Case B: indexedDB.databases is unavailable
  const h2 = createIdbHarness({ initialDbs: {}, supportDatabasesApi: false });
  await h2.Z.db.initDb();
  assert.equal(h2.mockIdb.openLog.some(x => x.name === 'ais_zero_db_v1'), false);
  assert.equal(h2.Z.db.store.prefs.migratedLegacyPrompts, true);
});

test('1-time read-only legacy prompt migration copies only prompts + prompt folders and closes legacy handle', async () => {
  const initialDbs = {
    ais_zero_db_v1: {
      version: 2,
      stores: {
        chats: {
          keyPath: 'id',
          records: [{ id: 'legacy_chat_1', title: 'Old Session', sortOrder: 10, messageCount: 1 }],
        },
        chat_bodies: {
          keyPath: 'id',
          records: [{ id: 'legacy_chat_1', messages: [{ id: 'm1', role: 'user', text: 'do not copy' }] }],
        },
        prompts: {
          keyPath: 'id',
          records: [
            { id: 'pr_leg_1', title: 'Legacy Architect', text: 'Design clean systems.', sortOrder: 20, updatedAt: 20 },
            { id: 'pr_leg_2', title: 'Legacy Reviewer', text: 'Find bugs fast.', folderId: 'pf_leg_1', sortOrder: 10, updatedAt: 10 },
          ],
        },
        kv: {
          keyPath: 'key',
          records: [
            {
              key: 'folders_v1',
              value: {
                chat: [{ id: 'cf_leg_1', title: 'Legacy Chat Folder', sortOrder: 5 }],
                prompt: [{ id: 'pf_leg_1', title: 'Legacy Prompt Folder', sortOrder: 5 }],
              },
            },
          ],
        },
      },
    },
  };

  const h1 = createIdbHarness({ initialDbs, supportDatabasesApi: true });
  await h1.Z.db.initDb();

  // Verified read-only access on legacy DB and zero reads on chats/chat_bodies
  const legacyOpens = h1.mockIdb.openLog.filter(x => x.name === 'ais_zero_db_v1');
  assert.equal(legacyOpens.length, 1);
  const legacyTxs = h1.mockIdb.txLog.filter(x => x.db === 'ais_zero_db_v1');
  assert.ok(legacyTxs.length >= 1);
  for (const tx of legacyTxs) {
    assert.equal(tx.mode, 'readonly');
    assert.equal(tx.stores.includes('chats'), false);
    assert.equal(tx.stores.includes('chat_bodies'), false);
  }
  assert.ok(h1.mockIdb.closeLog.some(x => x.name === 'ais_zero_db_v1'));

  // Prompts + prompt folder copied; chats/chat_bodies/chat folders ignored
  assert.deepEqual(Array.from(h1.Z.db.store.prompts.map(p => p.id)), ['pr_leg_1', 'pr_leg_2']);
  assert.deepEqual(Array.from(h1.Z.db.store.folders.prompt.map(f => f.id)), ['pf_leg_1']);
  assert.equal(h1.Z.db.store.folders.chat.length, 0);
  assert.equal(h1.Z.db.store.chats.some(c => c.id === 'legacy_chat_1'), false);
  assert.equal(h1.Z.db.store.prefs.migratedLegacyPrompts, true);

  // Second boot with persisted DB does not probe ais_zero_db_v1 again
  const exportedStores = {};
  for (const [sName, sDef] of h1.mockIdb.dbDefs.get('ais_reremake_db_v1').stores.entries()) {
    exportedStores[sName] = { keyPath: sDef.keyPath, records: Array.from(sDef.records.values()) };
  }
  const h2 = createIdbHarness({
    initialDbs: {
      ais_zero_db_v1: initialDbs.ais_zero_db_v1,
      ais_reremake_db_v1: { version: 2, stores: exportedStores },
    },
    supportDatabasesApi: true,
  });
  await h2.Z.db.initDb();
  assert.equal(h2.mockIdb.openLog.some(x => x.name === 'ais_zero_db_v1'), false);
});

test('Manual importLegacyPrompts({ force: true }) re-imports new legacy prompts and guards missing legacy DB', async () => {
  const initialDbs = {
    ais_zero_db_v1: {
      version: 2,
      stores: {
        prompts: {
          keyPath: 'id',
          records: [{ id: 'pr_a', title: 'Prompt A', text: 'Alpha prompt', sortOrder: 10, updatedAt: 10 }],
        },
        kv: { keyPath: 'key', records: [] },
      },
    },
  };
  const h = createIdbHarness({ initialDbs, supportDatabasesApi: true });
  await h.Z.db.initDb();
  assert.equal(h.Z.db.store.prompts.length, 1);

  // Add a second prompt in legacy DB after initial migration and force re-import
  h.mockIdb.dbDefs.get('ais_zero_db_v1').stores.get('prompts').records.set('pr_b', {
    id: 'pr_b', title: 'Prompt B', text: 'Beta prompt', sortOrder: 20, updatedAt: 20,
  });
  const res1 = await h.Z.db.store.importLegacyPrompts({ force: true });
  assert.equal(res1.ok, true);
  assert.equal(res1.importedPrompts, 1);
  assert.equal(h.Z.db.store.prompts.length, 2);

  // Missing legacy DB guard on manual force re-import
  h.mockIdb.dbDefs.delete('ais_zero_db_v1');
  const opensBefore = h.mockIdb.openLog.filter(x => x.name === 'ais_zero_db_v1').length;
  const res2 = await h.Z.db.importLegacyPrompts({ force: true });
  const opensAfter = h.mockIdb.openLog.filter(x => x.name === 'ais_zero_db_v1').length;
  assert.equal(res2.ok, true);
  assert.equal(res2.skipped, true);
  assert.equal(res2.reason, 'no-legacy-db');
  assert.equal(opensAfter, opensBefore);
});

test('db.onversionchange closes DB handle and clears cached store handles', async () => {
  const h = createIdbHarness({ initialDbs: {}, supportDatabasesApi: true });
  await h.Z.db.initDb();
  const dbHandle = h.Z.db.store.db;
  assert.ok(dbHandle);
  assert.equal(h.Z.db.store.ready, true);

  dbHandle.onversionchange();
  assert.equal(dbHandle.isClosed(), true);
  assert.equal(h.Z.db.store.db, null);
  assert.equal(h.Z.db.store.initPromise, null);
  assert.equal(h.Z.db.store.ready, false);
});

test('Default prefs, createNewChatHelper prompt persistence, and 4 default-OFF feature toggles', async () => {
  const h = createIdbHarness({ initialDbs: {}, supportDatabasesApi: true, withUi: true });
  await h.Z.db.initDb();
  // Let microtask/db:ready handlers run
  await new Promise(r => setTimeout(r, 10));

  const prefs = h.Z.db.store.prefs;
  assert.equal(prefs.autoOpenWorkspace, false);
  assert.equal(prefs.persistLastSystemPrompt, true);
  assert.equal(prefs.lastSystemPromptId, null);
  assert.equal(prefs.enableManualTurns, false);
  assert.equal(prefs.enableMinimap, false);
  assert.equal(prefs.enableBookmarks, false);
  assert.equal(prefs.enableBookmarkSelectionPopup, false);
  assert.equal(prefs.enableSnippets, false);
  assert.equal(prefs.enableCommandPalette, false);
  assert.equal(prefs.enableDualGen, undefined);
  assert.equal(prefs.enableAccountSwitcher, undefined);
  assert.equal(prefs.leftCollapsed, undefined);
  assert.equal(prefs.rightCollapsed, undefined);
  assert.equal(prefs.runSettingsCollapsed, undefined);
  assert.equal(prefs.monospaceProse, false);
  assert.deepEqual(Array.from(prefs.stopSequences || []), []);
  assert.equal(prefs.themeId, 'tokyo-night');
  assert.equal(prefs.temperature, null);
  assert.equal(prefs.topP, null);
  assert.equal(prefs.maxOutputTokens, null);
  assert.equal(prefs.mediaResolution, 0);
  assert.deepEqual({ ...prefs.safetySettings }, { 7: 5, 8: 5, 9: 5, 10: 5 });

  // Prompt persistence in createNewChatHelper
  h.Z.db.setChatSystemPrompt('pr_coder');
  assert.equal(prefs.lastSystemPromptId, 'pr_coder');
  const chat1Id = await h.Z.ui.createNewChatHelper();
  const chat1 = h.Z.db.store.chats.find(c => c.id === chat1Id);
  assert.equal(chat1.systemPromptId, 'pr_coder');

  // Clearing prompt persists null
  h.Z.db.setChatSystemPrompt(null);
  assert.equal(prefs.lastSystemPromptId, null);
  const chat2Id = await h.Z.ui.createNewChatHelper();
  const chat2 = h.Z.db.store.chats.find(c => c.id === chat2Id);
  assert.equal(chat2.systemPromptId, null);

  // persistLastSystemPrompt: false resets new chat prompt to null
  h.Z.db.setChatSystemPrompt('pr_short');
  prefs.persistLastSystemPrompt = false;
  const chat3Id = await h.Z.ui.createNewChatHelper();
  const chat3 = h.Z.db.store.chats.find(c => c.id === chat3Id);
  assert.equal(chat3.systemPromptId, null);

  // Deleted prompt falls back to null safely
  prefs.persistLastSystemPrompt = true;
  h.Z.db.setChatSystemPrompt('pr_short');
  h.Z.db.store.prompts = h.Z.db.store.prompts.filter(p => p.id !== 'pr_short');
  await h.Z.db.deletePromptRecord('pr_short');
  const chat4Id = await h.Z.ui.createNewChatHelper();
  const chat4 = h.Z.db.store.chats.find(c => c.id === chat4Id);
  assert.equal(chat4.systemPromptId, null);

  // Feature toggles default OFF state: zero controls/listeners mounted
  const uiRefs = h.Z.uiRefs;
  assert.equal(uiRefs.manualTurnsStack.isConnected, false);
  assert.equal(uiRefs.dualSendBtn, undefined);
  assert.equal(uiRefs.bookmarksBtn.isConnected, false);
  assert.equal(uiRefs.bookmarksPop.isConnected, false);
  assert.equal(uiRefs.snippetsBtn.isConnected, false);
  assert.equal(uiRefs.snippetsPop.isConnected, false);
  assert.equal(h.Z.minimap.state.root.isConnected, false);
  assert.equal(h.Z.minimap.state.tip.isConnected, false);
  assert.equal(h.Z.minimap.state.eventsBound, false);
  assert.equal(h.Z.isEnabled('05_minimap'), false);

  const sampleTurn = h.Z.turns.buildTurnCard(
    { id: 'm_test', role: 'model', text: 'hello' },
    0,
    chat4,
    [{ id: 'm_test', role: 'model', text: 'hello' }]
  );
  assert.equal(sampleTurn.querySelector('[data-act="rerunAb"]'), null);
  assert.equal(sampleTurn.querySelector('[data-act="bookmark"]'), null);

  // Selection popup stays inactive if enableBookmarkSelectionPopup=true while enableBookmarks=false
  h.Z.setFeatureEnabled('enableBookmarkSelectionPopup', true);
  assert.equal(h.Z.isFeatureEnabled('enableBookmarkSelectionPopup'), false);
  assert.equal((h.docListeners.get('mouseup')?.size || 0), 0);
  const selOutOff = h.Z.getSelectionProviders()[0]({ selectedText: 'hello', chatId: chat4Id, turnId: 'm_test' });
  assert.equal(selOutOff, null);

  // Toggle built-in features ON
  h.Z.setFeatureEnabled('enableManualTurns', true);
  h.Z.setFeatureEnabled('enableMinimap', true);
  h.Z.setFeatureEnabled('enableBookmarks', true);
  h.Z.setFeatureEnabled('enableSnippets', true);

  assert.equal(uiRefs.manualTurnsStack.isConnected, true);
  assert.equal(uiRefs.bookmarksBtn.isConnected, true);
  assert.equal(uiRefs.bookmarksPop.isConnected, true);
  assert.equal(uiRefs.snippetsBtn.isConnected, true);
  assert.equal(uiRefs.snippetsPop.isConnected, true);
  assert.equal(h.Z.minimap.state.root.isConnected, true);
  assert.equal(h.Z.minimap.state.tip.isConnected, true);
  assert.equal(h.Z.minimap.state.eventsBound, true);
  assert.equal(h.Z.isEnabled('05_minimap'), true);
  assert.equal(h.Z.isFeatureEnabled('enableBookmarkSelectionPopup'), true);
  assert.equal((h.docListeners.get('mouseup')?.size || 0), 1);

  const sampleTurnOn = h.Z.turns.buildTurnCard(
    { id: 'm_test', role: 'model', text: 'hello' },
    0,
    chat4,
    [{ id: 'm_test', role: 'model', text: 'hello' }]
  );
  assert.equal(sampleTurnOn.querySelector('[data-act="rerunAb"]'), null);
  assert.ok(sampleTurnOn.querySelector('[data-act="bookmark"]'));
  const selOutOn = h.Z.getSelectionProviders()[0]({ selectedText: 'hello', chatId: chat4Id, turnId: 'm_test' });
  assert.ok(selOutOn);

  // Toggle all back OFF cleanly removes DOM nodes & listeners
  h.Z.setFeatureEnabled('enableManualTurns', false);
  h.Z.setFeatureEnabled('enableMinimap', false);
  h.Z.setFeatureEnabled('enableBookmarks', false);
  h.Z.setFeatureEnabled('enableSnippets', false);

  assert.equal(uiRefs.manualTurnsStack.isConnected, false);
  assert.equal(uiRefs.bookmarksBtn.isConnected, false);
  assert.equal(uiRefs.bookmarksPop.isConnected, false);
  assert.equal(uiRefs.snippetsBtn.isConnected, false);
  assert.equal(uiRefs.snippetsPop.isConnected, false);
  assert.equal(h.Z.minimap.state.root.isConnected, false);
  assert.equal(h.Z.minimap.state.tip.isConnected, false);
  assert.equal(h.Z.minimap.state.eventsBound, false);
  assert.equal(h.Z.isEnabled('05_minimap'), false);
  assert.equal(h.Z.isFeatureEnabled('enableBookmarkSelectionPopup'), false);
  assert.equal((h.docListeners.get('mouseup')?.size || 0), 0);
});

test('Option 4: 4-Tab CLI shell, Tokyo Night Storm, Neofetch ASCII boot, fixed header, no preview popup, Ready chip & /ready, extension hooks', async () => {
  const h = createIdbHarness({ initialDbs: {}, supportDatabasesApi: true, withUi: true, withIo: true });
  await h.Z.db.initDb();
  await new Promise(r => setTimeout(r, 15));

  const dispatchWinKey = (opts) => {
    let prevented = false;
    const ev = { preventDefault() { prevented = true; }, stopPropagation() {}, ...opts };
    for (const fn of [...(h.winListeners.get('keydown') || [])]) fn(ev);
    return prevented;
  };

  // Bare-DOM boots open on Current tab with 4 tabs & Tokyo Night Storm (#1a1b26 canvas)
  const zeroRoot = h.documentElement.querySelector('#__zero_root');
  const portalEl = h.documentElement.querySelector('#__zero_portal');
  assert.equal(h.Z.uiState.workspaceOpen, true);
  assert.equal(h.Z.uiState.activeTab, 'current');
  assert.equal(h.Z.themes.getEffectiveTheme('tokyo-night').bg, '#1a1b26');
  assert.equal(h.Z.themes.getEffectiveTheme('default').bg, '#1a1b26');
  assert.equal(h.Z.themes.getEffectiveTheme('auto').bg, '#1a1b26');

  const tabs = zeroRoot.querySelectorAll('.cli-tab');
  assert.deepEqual(tabs.map(t => t.textContent), ['Current', 'Sessions', 'Prompts', 'Settings']);
  assert.equal(zeroRoot.querySelector('.ais-re-exit-btn')?.textContent, '\u2190 AI Studio');
  assert.equal(/remake for ai studio|alex\(god\)|wyccstreams|telegram|60fps/i.test(zeroRoot.textContent), false);

  // Quick sidebar removed; Sessions tab filter bar exposes + New and Import
  assert.equal(zeroRoot.querySelector('#__zero_left_rail'), null);
  assert.equal(h.Z.uiRefs.chatsListBox, undefined);
  assert.equal(/open sidebar|hide sidebar/i.test(zeroRoot.querySelector('.cli-footer-bar')?.textContent || ''), false);

  // Footer hides Temp: and exposes tier-colored Think: chip
  const footerBar = zeroRoot.querySelector('.cli-footer-bar');
  assert.equal(footerBar.textContent.includes('Temp:'), false);
  const thinkChip = footerBar.querySelector('.cli-fb-think');
  assert.ok(thinkChip);
  assert.ok(thinkChip.dataset.thinkTier);

  // Fixed slim session sub-bar sits ABOVE .zs-chat-stage, and .zs-scroller holds ONLY chatCol
  const currentMain = zeroRoot.querySelector('.cli-current-main');
  assert.ok(currentMain.children[0].classList.contains('cli-session-subbar'));
  assert.ok(currentMain.children[1].classList.contains('zs-chat-stage'));
  const scroller = zeroRoot.querySelector('.zs-scroller');
  assert.equal(scroller.children.length, 1);
  assert.equal(scroller.children[0], h.Z.uiRefs.chatCol);

  // Neofetch boot banner on empty chat renders Google / AI Studio ASCII + remake@google-ai-studio + /exit
  const neo = h.Z.uiRefs.chatCol.querySelector('.cli-neofetch');
  assert.ok(neo);
  assert.ok(neo.querySelector('.cli-neo-ascii-top')?.textContent?.includes('___'));
  assert.ok(neo.querySelector('.cli-neo-ascii-bot')?.textContent?.includes('/_\\'));
  assert.ok(neo.textContent.includes('remake@google-ai-studio'));
  assert.ok(neo.textContent.includes('/exit'));
  assert.equal(neo.querySelectorAll('.cli-neo-sw').length, 16);

  // Zero dead side preview element in portal; main has zero personal extension UI
  assert.equal(portalEl.querySelector('.zs-side-preview'), null);
  assert.equal(zeroRoot.querySelector('.cli-acct-pill'), null);
  assert.equal(zeroRoot.querySelector('.zs-dual-run-btn'), null);

  // Ready chip sits at right edge of footer bar and responds to rpc:status + /ready + /status
  const readyBtn = footerBar.querySelector('.cli-fb-ready');
  assert.ok(readyBtn);
  assert.equal(footerBar.querySelector('.cli-fb-right').children[footerBar.querySelector('.cli-fb-right').children.length - 1], readyBtn);
  assert.equal(readyBtn.dataset.readyState, 'wait');

  // Tab focus guard: blocked inside TEXTAREA/INPUT, works when focused outside inputs
  h.ctx.document.activeElement = h.Z.uiRefs.composerTa;
  assert.equal(dispatchWinKey({ key: 'Tab' }), false);
  assert.equal(h.Z.uiState.activeTab, 'current');
  h.ctx.document.activeElement = null;
  assert.equal(dispatchWinKey({ key: 'Tab' }), true);
  assert.equal(h.Z.uiState.activeTab, 'sessions');

  // Alt+1..4 jump directly to tabs
  dispatchWinKey({ altKey: true, key: '4' });
  assert.equal(h.Z.uiState.activeTab, 'settings');
  assert.equal(h.Z.uiState.settingsOpen, true);
  dispatchWinKey({ altKey: true, key: '3' });
  assert.equal(h.Z.uiState.activeTab, 'prompts');
  assert.equal(portalEl.querySelector('.zs-side-preview'), null);
  dispatchWinKey({ altKey: true, key: '1' });
  assert.equal(h.Z.uiState.activeTab, 'current');

  // Slash commands execute cleanly; both /exit and /ais close workspace
  await h.Z.ui.runSlashCommand('/temp 0.4');
  assert.equal(h.Z.db.store.prefs.temperature, 0.4);
  await h.Z.ui.runSlashCommand('/sessions');
  assert.equal(h.Z.uiState.activeTab, 'sessions');
  await h.Z.ui.runSlashCommand('/settings');
  assert.equal(h.Z.uiState.activeTab, 'settings');
  await h.Z.ui.runSlashCommand('/exit');
  assert.equal(h.Z.uiState.workspaceOpen, false);
  h.Z.ui.openWorkspace();
  assert.equal(h.Z.uiState.workspaceOpen, true);
  await h.Z.ui.runSlashCommand('/ais');
  assert.equal(h.Z.uiState.workspaceOpen, false);
  h.Z.ui.openWorkspace();
  dispatchWinKey({ altKey: true, key: '4' });

  // Settings tab: 6 built-in extensions default OFF; personal extensions absent on main
  assert.equal(zeroRoot.querySelector('.cli-acct-pill'), null);
  assert.equal(h.Z.uiRefs.bookmarksBtn.isConnected, false);
  h.Z.setFeatureEnabled('enableBookmarks', true);
  h.Z.setFeatureEnabled('enableCommandPalette', true);
  assert.equal(h.Z.uiRefs.bookmarksBtn.isConnected, true);
  h.Z.setFeatureEnabled('enableBookmarks', false);
  h.Z.setFeatureEnabled('enableCommandPalette', false);
  assert.equal(h.Z.uiRefs.bookmarksBtn.isConnected, false);

  // Stop sequences editor adds/removes cleanly on prefs.stopSequences
  const stopIn = zeroRoot.querySelector('[data-test-id="stopSequences"] input');
  const stopAddBtn = zeroRoot.querySelector('[data-test-id="stopSequences"] button');
  stopIn.value = 'END_TURN';
  stopAddBtn.click();
  assert.deepEqual(Array.from(h.Z.db.store.prefs.stopSequences), ['END_TURN']);

  // Sessions tab Source filter includes Drive and queries listDrivePromptFiles
  let probeCalls = 0;
  h.Z.rpc = {
    state: { models: [{ id: 'models/gemini-2.5-flash', name: 'Gemini 2.5 Flash' }], errorText: '', statusTone: 'wait', statusText: 'Warming' },
    getAccountInfo: () => ({ email: 'acct2@example.com', uIndex: '1' }),
    getModelMeta: () => ({ defaultTemp: 1, defaultTopP: 0.95, maxOutTokens: 65536 }),
    normalizeStopSequences: (raw) => (Array.isArray(raw) ? raw : []).slice(0, 5),
    listDrivePromptFiles: async () => [{ id: 'drv_remote_1', name: 'Remote AIS Prompt', size: 1200, modifiedTime: new Date().toISOString() }],
    probeSessionReady: async () => {
      probeCalls++;
      h.Z.rpc.state.statusTone = 'ok';
      h.Z.rpc.state.statusText = 'Ready · WAA 1620b';
      h.Z.emit('rpc:status');
      return { ok: true, ready: true, tokenLen: 1620, delta: 60, modelsCount: 1 };
    },
  };
  await h.Z.ui.runSlashCommand('/ready');
  assert.equal(probeCalls, 1);
  assert.equal(readyBtn.dataset.readyState, 'ok');
  assert.equal(readyBtn.textContent.includes('Ready'), true);
  await h.Z.ui.runSlashCommand('/status');
  assert.equal(probeCalls, 2);
  readyBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(probeCalls, 3);
  h.Z.rpc.state.statusTone = 'err';
  h.Z.rpc.state.errorText = 'Mock failure';
  h.Z.emit('rpc:status');
  assert.equal(readyBtn.dataset.readyState, 'err');
  h.Z.rpc.state.errorText = '';
  h.Z.rpc.state.statusTone = 'ok';
  h.Z.emit('rpc:status');

  // Generic extension hooks work end-to-end when registered dynamically
  let mockSlashArg = '';
  h.Z.registerSettingsExtension({ key: 'enableMockExt', label: 'Mock Extension', defaultVal: false });
  assert.equal(h.Z.isExtensionRegistered('enableMockExt'), true);
  assert.equal(h.Z.isFeatureEnabled('enableMockExt'), false);
  h.Z.registerSlashCommand({ cmd: '/mockext', arg: '[val]', desc: 'Mock test cmd', aliases: ['/mx'], handler: async ({ arg }) => { mockSlashArg = arg; } });
  await h.Z.ui.runSlashCommand('/mx hello');
  assert.equal(mockSlashArg, 'hello');
  const mockTopBtn = h.ctx.document.createElement('button');
  mockTopBtn.className = 'mock-top-ext';
  h.Z.registerTopbarAction(() => mockTopBtn);
  assert.ok(zeroRoot.querySelector('.mock-top-ext'));
  const mockCompBtn = h.ctx.document.createElement('button');
  mockCompBtn.className = 'mock-comp-ext';
  h.Z.registerComposerAction(() => mockCompBtn, { slot: 'beforeSend' });
  assert.ok(zeroRoot.querySelector('.mock-comp-ext'));
  const compChildren = h.Z.uiRefs.composerBarEl.children;
  assert.ok(compChildren.indexOf(mockCompBtn) < compChildren.indexOf(h.Z.uiRefs.sendBtn));

  h.Z.ui.setSessionsSource('drive');
  await new Promise(r => setTimeout(r, 20));
  assert.ok(zeroRoot.querySelector('[data-drive-id="drv_remote_1"]'));

  // Multi-account Drive push mismatch guard cancels cleanly when declined
  const activeChat = h.Z.db.getActiveChat();
  activeChat.linkedDriveId = 'drv_old_1';
  activeChat.linkedDriveOwner = 'acct1@example.com';
  h.Z.rpc.saveDrivePromptFile = async () => { throw new Error('Should not be called'); };
  let confirmShown = false;
  h.Z.confirm = async () => { confirmShown = true; return false; };
  const guardedRes = await h.Z.io.pushChatToDrive(activeChat.id);
  assert.equal(confirmShown, true);
  assert.equal(guardedRes.ok, false);
  assert.equal(guardedRes.accountMismatch, true);

  // Alt+Shift+R closes and re-opens cleanly preserving DOM
  dispatchWinKey({ altKey: true, shiftKey: true, code: 'KeyR', key: 'R' });
  assert.equal(h.Z.uiState.workspaceOpen, false);
  assert.equal(zeroRoot.classList.contains('ais-re-hidden'), true);
  assert.equal(portalEl.classList.contains('ais-re-hidden'), true);
  dispatchWinKey({ altKey: true, shiftKey: true, code: 'KeyR', key: 'R' });
  assert.equal(h.Z.uiState.workspaceOpen, true);
  assert.equal(zeroRoot.classList.contains('ais-re-hidden'), false);
});

test('CP 5-2: Native-shell Option A boots closed, docks launcher at top of ms-navbar-v2 nav, isolates hotkeys, falls back when collapsed, and respects autoOpenWorkspace', async () => {
  const h = createIdbHarness({
    initialDbs: {},
    supportDatabasesApi: true,
    withUi: true,
    initialPathname: '/prompts/new_chat',
    mountNativeShell: true,
  });
  await h.Z.db.initDb();
  await new Promise(r => setTimeout(r, 10));

  const dispatchWinKey = (opts) => {
    let prevented = false;
    const ev = {
      preventDefault() { prevented = true; },
      stopPropagation() {},
      ...opts,
    };
    for (const fn of [...(h.winListeners.get('keydown') || [])]) fn(ev);
    return prevented;
  };

  const navbar = h.body.querySelector('ms-navbar-v2');
  const navContent = navbar.querySelector('.nav-content');
  const navEl = navbar.querySelector('nav');
  const toggleBtn = navbar.querySelector('button.navbar-toggle-button');
  const chunkEditor = h.body.querySelector('ms-chunk-editor');
  const zeroRoot = h.body.querySelector('#__zero_root');
  const portalEl = h.body.querySelector('#__zero_portal');
  const launcher = h.body.querySelector('#__zero_launcher');

  // Starts closed in pure native AIS
  assert.equal(h.Z.uiState.workspaceOpen, false);
  assert.equal(h.documentElement.classList.contains('ais-re-active'), false);
  assert.equal(zeroRoot?.parentNode, h.body);
  assert.equal(zeroRoot?.classList.contains('ais-re-hidden'), true);
  assert.equal(portalEl?.classList.contains('ais-re-hidden'), true);
  assert.ok(chunkEditor?.querySelector('ms-run-settings'));
  assert.ok(navbar.querySelector('a[href="/library"]'));
  assert.ok(navbar.querySelector('ms-navbar-promo-card'));
  assert.ok(navbar.querySelector('a[href="/billing"]'));
  assert.ok(navbar.querySelector('a[href="/docs"]'));
  assert.ok(navbar.querySelector('ms-navbar-footer'));

  // Launcher docked as first child of ms-navbar-v2 nav
  assert.ok(launcher);
  assert.equal(launcher.parentNode, navEl);
  assert.equal(navEl.children[0], launcher);
  assert.equal(launcher.classList.contains('ais-re-launcher-nav'), true);
  assert.equal(launcher.classList.contains('ais-re-hidden'), false);
  assert.equal(h.documentElement.querySelector('#__zero_nav_chats'), null);

  // Hotkeys isolated while closed (only Alt+Shift+R works)
  assert.equal(dispatchWinKey({ altKey: true, shiftKey: true, code: 'KeyF', key: 'F' }), false);
  assert.equal(dispatchWinKey({ altKey: true, shiftKey: true, code: 'KeyS', key: 'S' }), false);
  assert.equal(dispatchWinKey({ key: 'Escape' }), false);
  assert.equal(h.Z.db.store.prefs.leftCollapsed, undefined);
  assert.equal(h.Z.db.store.prefs.rightCollapsed, undefined);
  assert.equal(Boolean(h.Z.uiState.settingsOpen), false);

  // Alt+Shift+R opens full-viewport workspace & hides launcher
  assert.equal(dispatchWinKey({ altKey: true, shiftKey: true, code: 'KeyR', key: 'R' }), true);
  assert.equal(h.Z.uiState.workspaceOpen, true);
  assert.equal(zeroRoot.classList.contains('ais-re-hidden'), false);
  assert.equal(portalEl.classList.contains('ais-re-hidden'), false);
  assert.equal(launcher.classList.contains('ais-re-hidden'), true);

  // <- AI Studio closes back to native AIS preserving DOM
  const exitBtn = zeroRoot.querySelector('.ais-re-exit-btn');
  assert.ok(exitBtn);
  exitBtn.click();
  assert.equal(h.Z.uiState.workspaceOpen, false);
  assert.equal(zeroRoot.parentNode, h.body);
  assert.equal(zeroRoot.classList.contains('ais-re-hidden'), true);
  assert.equal(launcher.classList.contains('ais-re-hidden'), false);

  // Collapsed native sidebar falls back to floating chip on document.body
  toggleBtn.click();
  assert.equal(navContent.classList.contains('collapsed'), true);
  h.Z.ui.ensureLauncherMounted();
  assert.equal(launcher.parentNode, h.body);
  assert.equal(launcher.classList.contains('ais-re-launcher-float'), true);
  assert.equal(launcher.classList.contains('ais-re-launcher-nav'), false);

  toggleBtn.click();
  assert.equal(navContent.classList.contains('collapsed'), false);
  h.Z.ui.ensureLauncherMounted();
  assert.equal(launcher.parentNode, navEl);
  assert.equal(navEl.children[0], launcher);
  assert.equal(launcher.classList.contains('ais-re-launcher-nav'), true);

  // Route helper checks remain exact
  assert.equal(h.Z.ui.isPlaygroundRoute('/prompts/new_chat'), true);
  assert.equal(h.Z.ui.isPlaygroundRoute('/u/1/prompts/new_chat'), true);
  assert.equal(h.Z.ui.isPlaygroundRoute('/app/prompts/new_chat'), true);
  assert.equal(h.Z.ui.isPlaygroundRoute('/prompts/1a2b3c_drive_id'), false);
  assert.equal(h.Z.ui.isPlaygroundRoute('/billing'), false);

  // Opt-in autoOpenWorkspace: opens on /prompts/new_chat, stays closed on /billing
  const autoSeed = {
    ais_reremake_db_v1: {
      version: 2,
      stores: {
        chats: { keyPath: 'id', records: [] },
        chat_bodies: { keyPath: 'id', records: [] },
        prompts: { keyPath: 'id', records: [] },
        kv: { keyPath: 'key', records: [{ key: 'prefs', value: { autoOpenWorkspace: true } }] },
      },
    },
  };
  const autoOnNewChat = createIdbHarness({
    initialDbs: autoSeed,
    supportDatabasesApi: true,
    withUi: true,
    initialPathname: '/prompts/new_chat',
    mountNativeShell: true,
  });
  await autoOnNewChat.Z.db.initDb();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(autoOnNewChat.Z.uiState.workspaceOpen, true);
  assert.equal(autoOnNewChat.body.querySelector('#__zero_root').classList.contains('ais-re-hidden'), false);

  const autoOnBilling = createIdbHarness({
    initialDbs: autoSeed,
    supportDatabasesApi: true,
    withUi: true,
    initialPathname: '/billing',
    mountNativeShell: true,
  });
  await autoOnBilling.Z.db.initDb();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(autoOnBilling.Z.uiState.workspaceOpen, false);
  assert.equal(autoOnBilling.body.querySelector('#__zero_root').classList.contains('ais-re-hidden'), true);
});

test('v0.6.0: Header Drive Sync popover and Pull/Push round-trip (Option 4 Sessions view)', async () => {
  const h = createIdbHarness({
    initialDbs: {},
    supportDatabasesApi: true,
    withUi: true,
    withIo: true,
    initialPathname: '/prompts/drive_abc123',
  });
  await h.Z.db.initDb();
  await new Promise(r => setTimeout(r, 15));

  // Mock Drive APIs on Z.rpc
  const driveFiles = new Map();
  let nextSeq = 1;
  let uploadedBlobs = 0;
  h.Z.rpc = {
    state: { errorText: '' },
    getAccountInfo: () => ({ email: 'tester@example.com', uIndex: '0' }),
    getModelMeta: () => ({ defaultTemp: 1, defaultTopP: 0.95, maxOutTokens: 32768 }),
    isDriveForeignToAccount: () => false,
    async uploadBlobToDrive({ name }) {
      uploadedBlobs++;
      return { driveId: `drv_media_${uploadedBlobs}`, driveOwner: 'tester@example.com', reused: false, name };
    },
    async saveDrivePromptFile({ driveId, name, jsonObj }) {
      const isUpdate = Boolean(driveId && driveFiles.has(driveId));
      const id = isUpdate ? driveId : `drv_prompt_${nextSeq++}`;
      driveFiles.set(id, { id, name, jsonObj });
      return { id, name, updated: isUpdate, url: `https://aistudio.google.com/prompts/${id}` };
    },
    async getDriveFileMeta(id) {
      const f = driveFiles.get(id);
      return f ? { id: f.id, name: f.name, mimeType: 'application/vnd.google-makersuite.prompt' } : null;
    },
    async downloadDriveBlob(id) {
      const f = driveFiles.get(id);
      if (!f) throw new Error('Not found');
      return new Blob([JSON.stringify(f.jsonObj)], { type: 'application/json' });
    },
  };

  // Seed a chat with text attachment, local image media blob, hidden turn, thought + text
  const store = h.Z.db.store;
  const imgRec = await h.Z.db.saveMediaBlob({
    blob: new Blob(['fake-png-bytes'], { type: 'image/png' }),
    mimeType: 'image/png',
    name: 'diagram.png',
    kind: 'image',
  });
  const activeChat = h.Z.db.getActiveChat();
  activeChat.title = 'Linked Session';
  store.prefs.temperature = 0.4;
  store.prefs.topP = 0.8;
  store.prefs.maxOutputTokens = 4096;
  store.prefs.safetySettings = { 7: 5, 8: 2, 9: 3, 10: 1 };
  h.Z.db.setChatSystemPrompt('pr_coder');
  store.bodies.set(activeChat.id, [
    {
      id: 'm1',
      role: 'user',
      text: 'Analyze this diagram',
      attachments: [
        { id: 'a_txt', kind: 'text', name: 'notes.txt', text: 'hello notes' },
        { id: 'a_img', kind: 'image', name: 'diagram.png', mimeType: 'image/png', mediaId: imgRec.id, sha256: imgRec.sha256 },
      ],
    },
    { id: 'm_hid', role: 'user', text: 'Should be skipped', hidden: true },
    { id: 'm2', role: 'model', thought: 'Thinking carefully', text: 'Here is the analysis.' },
  ]);
  activeChat.messageCount = 3;
  await h.Z.db.markChatDirty(activeChat.id, true);
  h.Z.ui.switchTab('sessions');
  assert.ok(h.documentElement.querySelectorAll('.cli-s-row').length >= 1);
  const dispatchEsc = () => {
    const ev = { key: 'Escape', preventDefault() {}, stopPropagation() {} };
    for (const fn of [...(h.winListeners.get('keydown') || [])]) fn(ev);
  };

  // Serialize check: maps safety enums, uses parts[] systemInstruction, pendingInputs, merges text attachment, valid model fallback, uploads local image once
  assert.equal(h.Z.io.getCurrentNativeDrivePromptId(), 'drive_abc123');
  assert.equal(h.Z.io.getCurrentNativeDrivePromptId('/prompts/new_chat'), null);
  h.Z.rpc.state.models = [{ id: 'models/gemini-2.5-flash' }];
  store.prefs.modelId = 'models/nonexistent-old-model';
  const ser = await h.Z.io.serializeToNativeAiStudioPromptAsync(activeChat.id);
  assert.equal(ser.uploadedMediaCount, 1);
  assert.equal(ser.jsonObj.runSettings.model, 'models/gemini-2.5-flash');
  assert.equal(ser.jsonObj.runSettings.temperature, 0.4);
  assert.equal(ser.jsonObj.runSettings.topP, 0.8);
  assert.equal(ser.jsonObj.runSettings.maxOutputTokens, 4096);
  assert.deepEqual(JSON.parse(JSON.stringify(ser.jsonObj.runSettings.safetySettings)), [
    { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'OFF' },
    { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
    { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
    { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_LOW_AND_ABOVE' },
  ]);
  assert.ok(Array.isArray(ser.jsonObj.systemInstruction.parts) && ser.jsonObj.systemInstruction.parts[0].text.length > 0);
  assert.ok(Array.isArray(ser.jsonObj.chunkedPrompt.pendingInputs));
  const chunks = ser.jsonObj.chunkedPrompt.chunks;
  assert.ok(chunks.some(c => c.text && c.text.includes('notes.txt') && c.text.includes('Analyze this diagram')));
  assert.ok(chunks.some(c => c.driveImage?.id === 'drv_media_1'));
  assert.ok(chunks.some(c => c.isThought === true && c.text === 'Thinking carefully'));
  assert.equal(chunks.some(c => c.text === 'Should be skipped'), false);

  // Concurrency lock blocks overlapping pushChatToDrive
  const origSave = h.Z.rpc.saveDrivePromptFile;
  let saveCalls = 0;
  h.Z.rpc.saveDrivePromptFile = async (args) => {
    saveCalls++;
    await new Promise(r => setTimeout(r, 25));
    return origSave(args);
  };
  const [p1, pOverlap] = await Promise.all([
    h.Z.io.pushChatToDrive(activeChat.id),
    h.Z.io.pushChatToDrive(activeChat.id),
  ]);
  h.Z.rpc.saveDrivePromptFile = origSave;
  assert.equal(p1.ok, true);
  assert.equal(p1.updated, false);
  assert.equal(pOverlap.ok, false);
  assert.equal(pOverlap.busy, true);
  assert.equal(saveCalls, 1);
  assert.equal(activeChat.linkedDriveId, 'drv_prompt_1');
  assert.equal(uploadedBlobs, 1); // reused cached driveId on second serialization!
  h.Z.ui.switchTab('sessions');
  assert.ok(h.documentElement.querySelector('.cli-s-sync.is-drive'));
  assert.equal(h.Z.uiRefs.driveSyncBtn.classList.contains('is-linked'), true);

  // Push #2 updates in place & Open in AI Studio preserves /u/N/
  h.locationObj.pathname = '/u/1/prompts/drive_abc123';
  const p2 = await h.Z.io.pushChatToDrive(activeChat.id, { openAfter: true });
  assert.equal(p2.ok, true);
  assert.equal(p2.updated, true);
  assert.equal(p2.id, 'drv_prompt_1');
  assert.equal(h.ctx.__openedUrls[0], 'https://aistudio.google.com/u/1/prompts/drv_prompt_1');

  // Header Drive Sync popover shows linked controls + Pull Current AI Studio Chat
  h.Z.uiRefs.driveSyncBtn.click();
  const syncMenu = h.documentElement.querySelector('.zs-move-menu');
  assert.ok(syncMenu);
  for (const label of ['Update on AI Studio Drive', 'Pull Latest from Drive', 'Open in AI Studio', 'Unlink Drive ID', 'Pull Current AI Studio Chat']) {
    assert.ok(syncMenu.textContent.includes(label), `missing drive sync menu item: ${label}`);
  }
  dispatchEsc();

  // Pull updates existing linked chat in place & clears stale editor state
  h.Z.uiState.editingTurnId = 'm1';
  h.Z.uiState.activeFind = { query: 'test' };
  driveFiles.get('drv_prompt_1').jsonObj.chunkedPrompt.chunks.push({ role: 'user', text: 'Continued on native AIS' });
  const pullUpdate = await h.Z.io.pullDrivePromptById('drv_prompt_1', { targetChatId: activeChat.id, skipConfirm: true });
  assert.equal(pullUpdate.ok, true);
  assert.equal(pullUpdate.updated, true);
  assert.equal(h.Z.uiState.editingTurnId, null);
  assert.equal(h.Z.uiState.activeFind, null);
  const updatedMsgs = await h.Z.db.loadChatBody(activeChat.id);
  assert.ok(updatedMsgs.some(m => m.text.includes('Continued on native AIS')));

  // Re-importing same linkedDriveId via importDrivePromptEntries updates in place (no duplicate chat row)
  const countBeforeReimport = store.chats.filter(c => c.linkedDriveId === 'drv_prompt_1').length;
  const reImp = await h.Z.io.importDrivePromptEntries([{ id: 'drv_prompt_1', name: 'Linked Session' }]);
  assert.equal(reImp.updatedLinkedCount, 1);
  assert.equal(store.chats.filter(c => c.linkedDriveId === 'drv_prompt_1').length, countBeforeReimport);

  // Pull new native Drive prompt creates linked local chat
  driveFiles.set('drive_abc123', {
    id: 'drive_abc123',
    name: 'Native AIS Chat',
    jsonObj: {
      runSettings: { model: 'models/gemini-2.5-flash' },
      systemInstruction: { parts: [{ text: 'Be helpful.' }] },
      chunkedPrompt: { chunks: [{ role: 'user', text: 'Hello from native' }] },
    },
  });
  const pullNew = await h.Z.io.pullDrivePromptById('drive_abc123');
  assert.equal(pullNew.ok, true);
  assert.equal(pullNew.updated, false);
  const pulledChat = store.chats.find(c => c.id === pullNew.chatId);
  assert.equal(pulledChat.linkedDriveId, 'drive_abc123');

  // Unlink clears linkedDriveId locally without deleting messages
  const unlinked = await h.Z.io.unlinkChatDrive(activeChat.id);
  assert.equal(unlinked, true);
  assert.equal(activeChat.linkedDriveId, undefined);
  assert.ok((await h.Z.db.loadChatBody(activeChat.id)).length > 0);
});

test('v0.6.1: Entering RE-Remake always opens a fresh empty session, reuses existing clean empty chat, and preserves unsent drafts', async () => {
  const h = createIdbHarness({
    initialDbs: {},
    supportDatabasesApi: true,
    withUi: true,
    initialPathname: '/prompts/new_chat',
    mountNativeShell: true,
  });
  await h.Z.db.initDb();
  await new Promise(r => setTimeout(r, 15));
  const store = h.Z.db.store;

  // Seed active chat with messages
  const oldChat = h.Z.db.getActiveChat();
  store.bodies.set(oldChat.id, [{ id: 'm1', role: 'user', text: 'Previous session turn' }]);
  oldChat.messageCount = 1;
  await h.Z.db.markChatDirty(oldChat.id, true);

  // Entering RE-Remake switches to a fresh empty chat
  h.Z.ui.openWorkspace();
  await new Promise(r => setTimeout(r, 20));
  const fresh1 = h.Z.db.getActiveChat();
  assert.notEqual(fresh1.id, oldChat.id);
  assert.equal(Number(fresh1.messageCount) || 0, 0);
  const totalAfterFirst = store.chats.length;

  // Closing & re-entering reuses the clean empty chat (no duplicate empty chat spam)
  h.Z.ui.closeWorkspace();
  h.Z.ui.openWorkspace();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.Z.db.getActiveChat().id, fresh1.id);
  assert.equal(store.chats.length, totalAfterFirst);

  // Switching to old chat and typing an unsent draft preserves it across toggle
  await h.Z.db.selectChat(oldChat.id, null);
  h.Z.uiRefs.composerTa.value = 'Keep this unsent draft';
  h.Z.ui.closeWorkspace();
  h.Z.ui.openWorkspace();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.Z.db.getActiveChat().id, oldChat.id);
  assert.equal(h.Z.uiRefs.composerTa.value, 'Keep this unsent draft');

  // Clearing draft and re-entering switches back to the clean empty session
  h.Z.uiRefs.composerTa.value = '';
  store.drafts.delete(oldChat.id);
  h.Z.ui.closeWorkspace();
  h.Z.ui.openWorkspace();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.Z.db.getActiveChat().id, fresh1.id);
});
