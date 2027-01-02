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
const SRC_09 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '09_export_import.js'), 'utf8');
const SRC_10 = fs.readFileSync(path.join(ROOT_DIR, 'core', 'modules', '10_tokens_context.js'), 'utf8');

function cloneIdbVal(v) {
  if (v === null || v === undefined || typeof v !== 'object') return v;
  if (v.__isMockFileHandle) return v;
  if (v.value && typeof v.value === 'object' && v.value.__isMockFileHandle) {
    const rest = structuredClone({ ...v, value: null });
    rest.value = v.value;
    return rest;
  }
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
    if (child.nodeType === 11) {
      for (const fc of [...child.children]) this.appendChild(fc);
      child.children = [];
      return child;
    }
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
  blur() {}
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

function createIdbHarness({ initialDbs = {}, supportDatabasesApi = true, withUi = false, withIo = false, withMd = false, withTokens = false, enableIntervals = false, initialPathname = '', mountNativeShell = false } = {}) {
  const mockIdb = createMockIndexedDB({ initialDbs, supportDatabasesApi });
  const liveIntervals = new Set();
  const liveTimeouts = new Set();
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
    createElement(tag) {
      const el = new MockElement(tag);
      const low = String(tag || '').toLowerCase();
      if (low === 'a') {
        const origClick = el.click.bind(el);
        el.click = () => {
          const blob = blobUrlMap.get(el.href);
          if (blob || el.download) downloads.push({ filename: el.download || '', blob: blob || null, href: el.href || '' });
          origClick();
        };
      } else if (low === 'input') {
        const origClick = el.click.bind(el);
        el.click = () => {
          if (el.type === 'file' && mockFileInputQueue.length) {
            const next = mockFileInputQueue.shift();
            if (next?.cancel) el.dispatchEvent({ type: 'cancel' });
            else {
              el.files = next?.file ? [next.file] : [];
              el.dispatchEvent({ type: 'change' });
            }
            return;
          }
          origClick();
        };
      }
      return el;
    },
    createElementNS(_ns, tag) { return new MockElement(tag); },
    createDocumentFragment() {
      const frag = {
        nodeType: 11,
        children: [],
        appendChild(c) { if (c) this.children.push(c); return c; },
        append(...nodes) { for (const n of nodes) if (n) this.children.push(n); },
      };
      return frag;
    },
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

  const downloads = [];
  const blobUrlMap = new Map();
  let blobUrlSeq = 1;
  const mockFileInputQueue = [];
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
    __downloads: downloads,
    URL: {
      createObjectURL: (blob) => {
        const u = `blob:mock_${blobUrlSeq++}`;
        blobUrlMap.set(u, blob);
        return u;
      },
      revokeObjectURL: () => {},
    },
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
    requestAnimationFrame: (fn) => {
      const id = setTimeout(() => { liveTimeouts.delete(id); fn(); }, 0);
      liveTimeouts.add(id);
      return id;
    },
    cancelAnimationFrame: (id) => {
      if (liveTimeouts.delete(id)) clearTimeout(id);
    },
    setTimeout: (fn, ms, ...args) => {
      const id = setTimeout(() => { liveTimeouts.delete(id); fn(...args); }, ms);
      liveTimeouts.add(id);
      return id;
    },
    clearTimeout: (id) => {
      if (liveTimeouts.delete(id)) clearTimeout(id);
    },
    queueMicrotask,
    setInterval: (fn, ms) => {
      if (!enableIntervals) return 0;
      const id = setInterval(fn, ms);
      liveIntervals.add(id);
      return id;
    },
    clearInterval: (id) => {
      if (liveIntervals.delete(id)) clearInterval(id);
    },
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
  if (withMd) vm.runInContext(SRC_04, ctx, { filename: '04_markdown.js' });
  if (withUi) {
    vm.runInContext(SRC_05, ctx, { filename: '05_minimap.js' });
    vm.runInContext(SRC_06, ctx, { filename: '06_turn_cards.js' });
    for (const mod of UI_07_SRCS) {
      vm.runInContext(mod.src, ctx, { filename: mod.name });
    }
  }
  if (withIo) {
    vm.runInContext(SRC_09, ctx, { filename: '09_export_import.js' });
  }
  if (withTokens) {
    vm.runInContext(SRC_10, ctx, { filename: '10_tokens_context.js' });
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
    downloads,
    mockFileInputQueue,
    liveIntervals,
    cleanupTimers() {
      for (const id of liveIntervals) clearInterval(id);
      liveIntervals.clear();
      for (const id of liveTimeouts) clearTimeout(id);
      liveTimeouts.clear();
    },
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
  h.Z.db.store.bodies.set(chat4Id, [{ id: 'm_test', role: 'model', text: 'hello' }]);
  assert.equal(sampleTurn.querySelector('[data-act="rerunAb"]'), null);
  assert.equal(sampleTurn.querySelector('[data-act="bookmark"]'), null);
  sampleTurn.querySelector('[data-act="more"]').click();
  assert.equal(h.ctx.document.querySelector('.zs-turn-more-menu [data-act="bookmark"]'), null);
  h.Z.turns.closeActiveTurnMoreMenu();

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
  assert.equal(sampleTurnOn.querySelector('[data-act="bookmark"]'), null); // lives inside ··· menu now
  sampleTurnOn.querySelector('[data-act="more"]').click();
  assert.ok(h.ctx.document.querySelector('.zs-turn-more-menu [data-act="bookmark"]'));
  h.Z.turns.closeActiveTurnMoreMenu();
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

  // Footer hides Temp: and old Think: chip; plain-text Think: control sits beside Model: in prompt meta
  const footerBar = zeroRoot.querySelector('.cli-footer-bar');
  assert.equal(footerBar.textContent.includes('Temp:'), false);
  assert.equal(footerBar.querySelector('.cli-fb-think'), null);
  assert.equal(footerBar.textContent.includes('Think:'), false);
  const thinkBtn = zeroRoot.querySelector('.cli-prompt-meta .cli-pm-right .cli-pm-think-btn');
  assert.ok(thinkBtn);
  assert.ok(thinkBtn.dataset.thinkTier);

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
  const fbRightKids = footerBar.querySelector('.cli-fb-right').children;
  assert.equal(fbRightKids.length, 3); // hdrTokBtn, sep, fbReadyBtn (fbModelRightBtn removed)
  assert.equal(fbRightKids[fbRightKids.length - 1], readyBtn);
  assert.equal(footerBar.querySelector('.cli-fb-right').querySelectorAll('button').length, 2);
  assert.equal(readyBtn.dataset.readyState, 'wait');

  // Tab focus guard: empty composer cycles tabs immediately; non-empty composer or input stays guarded
  h.ctx.document.activeElement = h.Z.uiRefs.composerTa;
  h.Z.uiRefs.composerTa.value = 'draft text';
  assert.equal(dispatchWinKey({ key: 'Tab' }), false);
  assert.equal(h.Z.uiState.activeTab, 'current');
  h.Z.uiRefs.composerTa.value = '';
  assert.equal(dispatchWinKey({ key: 'Tab' }), true);
  assert.equal(h.Z.uiState.activeTab, 'sessions');
  dispatchWinKey({ altKey: true, key: '1' });
  h.ctx.document.activeElement = h.ctx.document.createElement('input');
  assert.equal(dispatchWinKey({ key: 'Tab' }), false);
  assert.equal(h.Z.uiState.activeTab, 'current');
  h.ctx.document.activeElement = null;
  assert.equal(dispatchWinKey({ key: 'Tab' }), true);
  assert.equal(h.Z.uiState.activeTab, 'sessions');

  // Footer /? help chip restored & clickable; composer cleaned (no collapseCode/hideThoughts, TXT chip); /? opens help modal
  const helpChip = footerBar.querySelector('.cli-fb-help');
  assert.ok(helpChip);
  assert.equal(helpChip.textContent.trim(), '/? help');
  helpChip.click();
  assert.ok(portalEl.querySelector('.cli-picker-box'));
  assert.ok(portalEl.querySelector('.cli-picker-head').textContent.includes('Commands & Shortcuts'));
  dispatchWinKey({ key: 'Escape' });
  assert.equal(portalEl.querySelector('.cli-picker-box'), null);
  assert.equal(h.Z.uiRefs.collapseCodeBtn, undefined);
  assert.equal(h.Z.uiRefs.hideThoughtsBtn, undefined);
  assert.equal(h.Z.uiRefs.largePasteBtn.textContent, 'TXT');
  assert.equal(await h.Z.ui.runSlashCommand('/?'), true);
  assert.ok(portalEl.querySelector('.cli-picker-box'));
  assert.ok(portalEl.querySelector('.cli-picker-head').textContent.includes('Commands & Shortcuts'));
  dispatchWinKey({ key: 'Escape' });
  assert.equal(portalEl.querySelector('.cli-picker-box'), null);
  assert.equal(await h.Z.ui.runSlashCommand('/help think'), true);
  assert.ok(portalEl.querySelector('.cli-picker-note')?.textContent?.includes('/think'));
  dispatchWinKey({ key: 'Escape' });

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
  // Track 1B: Streaming & Max tok labels distinguished from Warming
  h.Z.rpc.state.errorText = '';
  h.Z.rpc.state.statusTone = 'wait';
  h.Z.rpc.state.statusText = 'Warming up WAA...';
  h.Z.rpc.state.isGenerating = false;
  h.Z.emit('rpc:status');
  assert.equal(readyBtn.textContent.includes('Warming'), true);
  h.Z.rpc.state.isGenerating = true;
  h.Z.rpc.state.statusText = 'Preparing request...';
  h.Z.emit('rpc:status');
  assert.equal(readyBtn.textContent.includes('Preparing'), true);
  h.Z.rpc.state.statusText = 'Streaming...';
  h.Z.emit('rpc:status');
  assert.equal(readyBtn.textContent.includes('Streaming'), true);
  h.Z.rpc.state.isGenerating = false;
  h.Z.rpc.state.statusText = 'Max tokens (12.34s)';
  h.Z.emit('rpc:status');
  assert.equal(readyBtn.textContent.includes('Max tok'), true);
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

  // Subbar exposes /new and footer `/ commands` stays open after bubbling click (toggles closed on 2nd click)
  const subCmdLinks = zeroRoot.querySelectorAll('.cli-session-subbar .cli-cmd-link');
  const newLink = subCmdLinks.find((b) => b.textContent.trim() === '/new');
  assert.ok(newLink, 'Expected /new quick link in session subbar');
  const chatsBeforeNew = h.Z.db.store.chats.length;
  newLink.click();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.Z.db.store.chats.length, chatsBeforeNew + 1);

  const footerChips = zeroRoot.querySelectorAll('.cli-footer-bar .cli-fb-chip');
  const cmdChip = footerChips.find((b) => b.textContent.trim() === '/ commands');
  assert.ok(cmdChip, 'Expected / commands footer chip');
  const slashPop = zeroRoot.querySelector('.cli-slash-pop');
  assert.ok(slashPop);
  let stoppedOnFirst = false;
  cmdChip.dispatchEvent({ type: 'click', stopPropagation() { stoppedOnFirst = true; } });
  // Simulate bubbling click reaching document when stopPropagation was not called
  if (!stoppedOnFirst) h.ctx.document.dispatchEvent?.({ type: 'click', target: cmdChip });
  assert.equal(slashPop.classList.contains('open'), true);
  assert.equal(slashPop.querySelector('.cli-slash-cmd')?.textContent, '/new');
  // Second click closes popup cleanly
  cmdChip.dispatchEvent({ type: 'click', stopPropagation() {} });
  assert.equal(slashPop.classList.contains('open'), false);
  // Outside click closes popup cleanly
  cmdChip.dispatchEvent({ type: 'click', stopPropagation() {} });
  assert.equal(slashPop.classList.contains('open'), true);
  const docClickHandlers = [...(h.docListeners.get('click') || [])];
  assert.ok(docClickHandlers.length > 0);
  if (typeof h.ctx.document.contains !== 'function') {
    h.ctx.document.contains = (node) => Boolean(node?.isConnected);
  }
  for (const fn of docClickHandlers) fn({ target: zeroRoot });
  assert.equal(slashPop.classList.contains('open'), false);
  // Bubbling click on cmdChip itself (even if stopPropagation were omitted) must NOT close popup
  cmdChip.dispatchEvent({ type: 'click', stopPropagation() {} });
  assert.equal(slashPop.classList.contains('open'), true);
  for (const fn of docClickHandlers) fn({ target: cmdChip });
  assert.equal(slashPop.classList.contains('open'), true);
  // Closing `/ commands` restores an in-progress draft without wiping it
  cmdChip.dispatchEvent({ type: 'click', stopPropagation() {} });
  assert.equal(slashPop.classList.contains('open'), false);
  h.Z.uiRefs.composerTa.value = 'keep my draft';
  cmdChip.dispatchEvent({ type: 'click', stopPropagation() {} });
  assert.equal(slashPop.classList.contains('open'), true);
  assert.equal(h.Z.uiRefs.composerTa.value, '/');
  cmdChip.dispatchEvent({ type: 'click', stopPropagation() {} });
  assert.equal(slashPop.classList.contains('open'), false);
  assert.equal(h.Z.uiRefs.composerTa.value, 'keep my draft');
  h.Z.uiRefs.composerTa.value = '';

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

test('CP 7-2 & 7-3 UI/Prefs: useCodeExecution persistence/Gemma/export, diff & output fences, thinking timer, and error card Copy/Retry', async () => {
  const h = createIdbHarness({
    initialDbs: {},
    supportDatabasesApi: true,
    withUi: true,
    withIo: true,
    withMd: true,
    enableIntervals: true,
  });
  try {
    await h.Z.db.initDb();
    await new Promise(r => setTimeout(r, 15));
    const store = h.Z.db.store;

    // 1. useCodeExecution defaults to false, toggles via /tools code, disables on Gemma, and exports properly
    assert.equal(store.prefs.useCodeExecution, false);
    assert.ok(h.Z.uiRefs.codeExecToolCtrl);
    await h.Z.ui.runSlashCommand('/tools code');
    assert.equal(store.prefs.useCodeExecution, true);
    assert.equal(h.Z.uiRefs.codeExecToolCtrl.input.checked, true);

    store.prefs.modelId = 'models/gemma-3-27b-it';
    h.Z.ui.renderModelSelect();
    assert.equal(h.Z.uiRefs.codeExecToolCtrl.input.disabled, true);
    assert.equal(h.Z.uiRefs.codeExecToolCtrl.input.checked, false);

    store.prefs.modelId = 'models/gemini-2.5-flash';
    h.Z.ui.renderModelSelect();
    assert.equal(h.Z.uiRefs.codeExecToolCtrl.input.disabled, false);
    assert.equal(h.Z.uiRefs.codeExecToolCtrl.input.checked, true);

    const activeChat = h.Z.db.getActiveChat();
    const serOn = await h.Z.io.serializeToNativeAiStudioPromptAsync(activeChat.id);
    assert.equal(serOn.jsonObj.runSettings.enableCodeExecution, true);
    store.prefs.useCodeExecution = false;
    const serOff = await h.Z.io.serializeToNativeAiStudioPromptAsync(activeChat.id);
    assert.equal(serOff.jsonObj.runSettings.enableCodeExecution, false);

    // Verify persistence across IDB reload
    store.prefs.useCodeExecution = true;
    await h.Z.db.markPrefsDirty(true);
    const exportedStores = {};
    for (const [sName, sDef] of h.mockIdb.dbDefs.get('ais_reremake_db_v1').stores.entries()) {
      exportedStores[sName] = { keyPath: sDef.keyPath, records: Array.from(sDef.records.values()) };
    }
    const hReload = createIdbHarness({
      initialDbs: { ais_reremake_db_v1: { version: 2, stores: exportedStores } },
      supportDatabasesApi: true,
    });
    await hReload.Z.db.initDb();
    assert.equal(hReload.Z.db.store.prefs.useCodeExecution, true);

    // 2. diff highlighting (escaped HTML textContent) & output/output-error/output-timeout fences
    assert.equal(h.Z.md.isDiffLang('diff'), true);
    assert.equal(h.Z.md.isDiffLang('PATCH'), true);
    assert.equal(h.Z.md.isDiffLang('javascript'), false);

    const diffCard = h.Z.md.buildCodeBlockCard('diff', 'diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1,2 +1,2 @@\n----\n++++\n-const x = "<script>";\n+const x = "safe";');
    assert.equal(diffCard.classList.contains('zs-diff-card'), true);
    assert.equal(diffCard.querySelectorAll('.tok-diff-meta').length, 3);
    assert.ok(diffCard.querySelector('.tok-diff-hunk'));
    assert.equal(diffCard.querySelectorAll('.tok-diff-del').length, 2);
    assert.equal(diffCard.querySelectorAll('.tok-diff-add').length, 2);
    assert.ok(diffCard.textContent.includes('<script>'));
    assert.equal(diffCard.querySelector('script'), null);

    const outCard = h.Z.md.buildCodeBlockCard('output', 'const return 42');
    assert.equal(outCard.classList.contains('zs-exec-out'), true);
    assert.equal(outCard.querySelector('.zs-code-lang')?.textContent, 'Output');
    assert.equal(outCard.querySelector('.tok-kw'), null);

    const outErrCard = h.Z.md.buildCodeBlockCard('output-error', 'Traceback...');
    assert.equal(outErrCard.classList.contains('zs-exec-err'), true);
    assert.equal(outErrCard.querySelector('.zs-code-lang')?.textContent, 'Output (Error)');

    const outToCard = h.Z.md.buildCodeBlockCard('output-timeout', 'Timed out');
    assert.equal(outToCard.classList.contains('zs-exec-err'), true);
    assert.equal(outToCard.querySelector('.zs-code-lang')?.textContent, 'Output (Timeout)');

    // 3. Thinking elapsed timer formatting & self-clearing shared 1s interval
    assert.equal(h.Z.turns.formatThoughtHeaderLabel({ isStreaming: true, text: '', thoughtStartAt: 10000 }, 22500), 'Thinking \u00b7 12s...');
    assert.equal(h.Z.turns.formatThoughtHeaderLabel({ isStreaming: true, text: '', thoughtStartAt: 10000 }, 9000), 'Thinking \u00b7 0s...');
    assert.equal(h.Z.turns.formatThoughtHeaderLabel({ isStreaming: true, text: '' }, 22500), 'Thinking...');
    assert.equal(h.Z.turns.formatThoughtHeaderLabel({ isStreaming: false, thoughtStartAt: 1000, firstTextAt: 15200 }), 'Thought for 14.2s');
    assert.equal(h.Z.turns.formatThoughtHeaderLabel({ isStreaming: false, thoughtStartAt: 1000, thoughtEndAt: 3500 }), 'Thought for 2.5s');
    assert.equal(h.Z.turns.formatThoughtHeaderLabel({ isStreaming: false }), 'Thought');

    const liveMsg = { id: 'm_live_th', role: 'model', text: '', thought: 'Analyzing...', thoughtStartAt: Date.now() - 3000, isStreaming: true };
    const liveCard = h.Z.turns.buildTurnCard(liveMsg, 0, activeChat, [liveMsg]);
    h.Z.uiRefs.chatCol.appendChild(liveCard);
    assert.ok(h.Z.turns.getActiveThinkTimerCount() >= 1);
    assert.equal(h.Z.turns.hasThinkTimerInterval(), true);
    liveCard.remove();
    await new Promise(r => setTimeout(r, 1150));
    assert.equal(h.Z.turns.getActiveThinkTimerCount(), 0);
    assert.equal(h.Z.turns.hasThinkTimerInterval(), false);

    // 4. Error card Copy error & Retry buttons (including active-stream guard)
    let copiedText = '';
    h.ctx.navigator.clipboard = { writeText: async (t) => { copiedText = t; } };
    let rerunIdx = -1;
    let mockGenerating = false;
    h.Z.rpc = {
      isChatGenerating: () => mockGenerating,
      rerunTurn: (idx) => { rerunIdx = idx; },
    };

    const errMsgs = [
      { id: 'u_e1', role: 'user', text: 'Run test' },
      { id: 'm_e1', role: 'model', text: '', isStreaming: false, errorMessage: 'HTTP 429: Quota exceeded' },
    ];
    const errCard = h.Z.turns.buildTurnCard(errMsgs[1], 1, activeChat, errMsgs);
    const copyBtn = errCard.querySelector('[data-act="copy-error"]');
    const retryBtn = errCard.querySelector('[data-act="retry-error"]');
    assert.ok(copyBtn);
    assert.ok(retryBtn);
    assert.equal(retryBtn.disabled, false);
    copyBtn.click();
    assert.equal(copiedText, 'HTTP 429: Quota exceeded');
    retryBtn.click();
    assert.equal(rerunIdx, 1);

    rerunIdx = -1;
    mockGenerating = true;
    const busyErrCard = h.Z.turns.buildTurnCard(errMsgs[1], 1, activeChat, errMsgs);
    const busyRetryBtn = busyErrCard.querySelector('[data-act="retry-error"]');
    assert.equal(busyRetryBtn.disabled, true);
    busyRetryBtn.click();
    assert.equal(rerunIdx, -1);

    // Dynamic TC-3 step 5 guard: mounted error Retry button toggles disabled/enabled on rpc:generating
    mockGenerating = false;
    h.Z.uiRefs.chatCol.appendChild(errCard);
    h.Z.emit('rpc:generating', { chatId: activeChat.id, generating: false });
    assert.equal(retryBtn.disabled, false);
    mockGenerating = true;
    h.Z.emit('rpc:generating', { chatId: activeChat.id, generating: true });
    assert.equal(retryBtn.disabled, true);
    mockGenerating = false;
    h.Z.emit('rpc:generating', { chatId: activeChat.id, generating: false });
    assert.equal(retryBtn.disabled, false);
    errCard.remove();

    // Copy error rejection path shows graceful fallback
    h.ctx.navigator.clipboard = { writeText: async () => { throw new Error('denied'); } };
    const failCopyCard = h.Z.turns.buildTurnCard(errMsgs[1], 1, activeChat, errMsgs);
    const failCopyBtn = failCopyCard.querySelector('[data-act="copy-error"]');
    failCopyBtn.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(failCopyBtn.textContent, 'Copy failed');
  } finally {
    h.cleanupTimers();
  }
});

test('CP 2-1: GFM table parser hardening, multi-backtick inline code, alignments, and non-table guards', async () => {
  const h = createIdbHarness({ initialDbs: {}, supportDatabasesApi: true, withUi: true, withMd: true });
  try {
    const md = h.Z.md;

    // 1. splitTableRow: escaped pipes, backslashes before pipe, single & multi-backtick code spans, LaTeX, empty cells
    assert.deepEqual(Array.from(md.splitTableRow('| a | b \\| c | d \\\\|')), ['a', 'b | c', 'd \\']);
    assert.deepEqual(Array.from(md.splitTableRow('| a | b \\\\\\| c |')), ['a', 'b \\| c']);
    assert.deepEqual(Array.from(md.splitTableRow('| `a | b` | ``c | d`` | \\(\\alpha\\) | |')), ['`a | b`', '``c | d``', '\\(\\alpha\\)', '']);
    assert.deepEqual(Array.from(md.splitTableRow('| left | trailing \\|')), ['left', 'trailing |']);
    assert.deepEqual(Array.from(md.splitTableRow('Col A | Col B')), ['Col A', 'Col B']);

    // 2. isTableSeparatorRow rejects bare HR and non-separator pipes
    assert.equal(md.isTableSeparatorRow('---'), false);
    assert.equal(md.isTableSeparatorRow('foo | bar'), false);
    assert.equal(md.isTableSeparatorRow('--- | :---: | ---: | :---'), true);
    assert.deepEqual(Array.from(md.parseTableAlignments('| --- | :---: | ---: | :--- |')), ['', 'center', 'right', 'left']);

    // 3. Full renderMarkdownInto: semantic thead/th + tbody/td, alignments, outer-pipeless GFM table
    const host1 = h.ctx.document.createElement('div');
    md.renderMarkdownInto(host1, [
      'Name | Score | Ratio',
      ':--- | :---: | ---:',
      '``a | b`` | \\|val\\| | 100%',
      'only one |',
    ].join('\n'));
    const tbl1 = host1.querySelector('table');
    assert.ok(tbl1);
    const ths = tbl1.querySelectorAll('thead th');
    assert.equal(ths.length, 3);
    assert.deepEqual(ths.map(t => t.textContent), ['Name', 'Score', 'Ratio']);
    assert.deepEqual(ths.map(t => t.style.textAlign || ''), ['left', 'center', 'right']);
    const tds = tbl1.querySelectorAll('tbody tr td');
    assert.equal(tds.length, 6);
    assert.equal(tds[0].querySelector('.inline-code')?.textContent, 'a | b');
    assert.equal(tds[1].textContent, '|val|');
    assert.equal(tds[2].style.textAlign, 'right');
    assert.equal(tds[3].textContent, 'only one');
    assert.equal(tds[4].textContent, '');

    // 4. Stray pipe prose is NOT turned into a table
    const host2 = h.ctx.document.createElement('div');
    md.renderMarkdownInto(host2, 'foo | bar\nbaz | qux');
    assert.equal(host2.querySelector('table'), null);
    assert.ok(host2.querySelector('p'));

    // 5. Header-only table emits thead without empty tbody
    const host3 = h.ctx.document.createElement('div');
    md.renderMarkdownInto(host3, '| H1 | H2 |\n| --- | --- |');
    assert.equal(host3.querySelectorAll('thead th').length, 2);
    assert.equal(host3.querySelector('tbody'), null);

    // 6. Multi-backtick inline code in prose & unmatched double-backtick guard
    const host4 = h.ctx.document.createElement('div');
    md.renderMarkdownInto(host4, 'Use `` `inner` `` and ignore ``unmatched');
    const codes = host4.querySelectorAll('.inline-code');
    assert.equal(codes.length, 1);
    assert.equal(codes[0].textContent, '`inner`');
    assert.ok(host4.textContent.includes('``unmatched'));

    // 7. Hyperlinks: explicit (title, angle dest, uppercase), <autolink>, bare URLs w/ punctuation & parens, code exclusion, javascript: blocked
    const host5 = h.ctx.document.createElement('div');
    md.renderMarkdownInto(host5, [
      'Bare https://example.com/path?a=1&b=2, and (https://en.wikipedia.org/wiki/Foo_(bar)).',
      'Angle <https://example.org/auto> and [Docs](https://docs.example.com "Title") and [Up](HTTPS://EXAMPLE.NET) and [Angle](<https://a.example/b>).',
      'Code `https://code.example` and bad [x](javascript:alert(1)).',
    ].join('\n'));
    const links5 = host5.querySelectorAll('a');
    assert.deepEqual(
      Array.from(links5.map(a => a.getAttribute('href'))),
      [
        'https://example.com/path?a=1&b=2',
        'https://en.wikipedia.org/wiki/Foo_(bar)',
        'https://example.org/auto',
        'https://docs.example.com',
        'HTTPS://EXAMPLE.NET',
        'https://a.example/b',
      ]
    );
    assert.equal(links5.some(a => a.getAttribute('href').includes('code.example')), false);
    assert.equal(links5.some(a => /^javascript:/i.test(a.getAttribute('href') || '')), false);

    // 8. Nested lists, ordered list start continuity (including start="0"), and root switch/dedent preservation
    const host6 = h.ctx.document.createElement('div');
    md.renderMarkdownInto(host6, '1. First\n   - Sub A\n   - Sub B\n2. Second\n\n5. Fifth\n\n0. Zero');
    const ols6 = host6.querySelectorAll('ol');
    assert.equal(ols6.length, 3);
    assert.equal(ols6[0].querySelectorAll('li').length >= 2, true);
    assert.ok(ols6[0].querySelector('ul'));
    assert.equal(ols6[1].getAttribute('start'), '5');
    assert.equal(ols6[2].getAttribute('start'), '0');

    const host7 = h.ctx.document.createElement('div');
    md.renderMarkdownInto(host7, '- Item A\n1. Item One');
    assert.ok(host7.textContent.includes('Item A'));
    assert.ok(host7.textContent.includes('Item One'));

    const host8 = h.ctx.document.createElement('div');
    md.renderMarkdownInto(host8, '  - Indented first\n- Outer second');
    assert.ok(host8.textContent.includes('Indented first'));
    assert.ok(host8.textContent.includes('Outer second'));
  } finally {
    h.cleanupTimers();
  }
});

test('CP 2-2: Pure-client TXT/HTML export, code/XSS protection, portal ZIP dialog, /export & Sessions e key', async () => {
  const h = createIdbHarness({ initialDbs: {}, supportDatabasesApi: true, withUi: true, withIo: true, withMd: true });
  try {
    await h.Z.db.initDb();
    await new Promise(r => setTimeout(r, 15));
    const store = h.Z.db.store;
    const chat = h.Z.db.getActiveChat();
    chat.title = 'Export Test';
    h.Z.db.setChatSystemPrompt('pr_coder');
    store.bodies.set(chat.id, [
      {
        id: 'u1',
        role: 'user',
        text: '',
        attachments: [
          { id: 'a1', kind: 'text', name: 'notes.py', text: 'x = 1' },
          { id: 'a2', kind: 'image', name: 'hidden.png', hidden: true },
        ],
      },
      { id: 'u_hid', role: 'user', text: 'SECRET_HIDDEN_TURN', hidden: true },
      {
        id: 'm1',
        role: 'model',
        modelName: 'Gemini',
        text: [
          'Check `foo_bar_baz` and ``a * b`` and snake_case_var.',
          '',
          '<script>alert(1)</script> [bad](javascript:alert(2)) [good](https://example.com/a_b)',
          '',
          'Col1 | Col2 | Col3',
          ':--- | :---: | ---:',
          'x \\| y | **bold** | 42',
          '',
          '```js',
          'const keep_me = 1 < 2;',
          '```',
        ].join('\n'),
      },
    ]);
    chat.messageCount = 3;

    // 1. Readable markdown skips hidden turns/attachments and keeps attachment-only notes
    const readable = h.Z.io.buildReadableChatMarkdown(chat, store.bodies.get(chat.id));
    assert.equal(readable.includes('SECRET_HIDDEN_TURN'), false);
    assert.equal(readable.includes('ais-turn:'), false);
    assert.equal(readable.includes('hidden.png'), false);
    assert.ok(readable.includes('[Attached: notes.py (text)]'));
    assert.ok(readable.includes('## System Instructions'));

    // 2. Plain text preserves inline code, snake_case, and HTML comments inside fenced code blocks
    const mdWithCodeComment = readable + '\n\n```html\n<!-- keep-in-code -->\n<div>ok</div>\n```\n';
    const plain = h.Z.io.stripMarkdownToPlainText(mdWithCodeComment);
    assert.ok(plain.includes('foo_bar_baz'));
    assert.ok(plain.includes('a * b'));
    assert.ok(plain.includes('snake_case_var'));
    assert.ok(plain.includes('const keep_me = 1 < 2;'));
    assert.ok(plain.includes('<!-- keep-in-code -->'));
    assert.equal(plain.includes('```'), false);
    assert.ok(plain.includes('x | y | bold | 42'));

    // 3. Printable HTML escapes XSS, blocks javascript: links, strips images to alt, protects code, avoids ReDoS
    const redosProbe = '[x](https://a.com/' + 'a'.repeat(32) + 'X';
    const extraMd = [
      '',
      '![alt](https://example.com/img.png)',
      'Visit https://bare.example.com/page_(1). and <https://auto.example.org/x?a=1&b=2>.',
      "Also https://example.com/it's-a-test and https://example.com/a& and [link](https://example.com/foo_(a&b=1)).",
      'Inline code `https://ignore-me.example/` stays literal.',
      '',
      '1. One',
      '   - Sub 1',
      '   - Sub 2',
      '2. Two',
      '',
      '4. Four',
      '',
      '0. Zero',
      '',
      redosProbe,
    ].join('\n');
    const t0 = Date.now();
    const html = h.Z.io.markdownToExportHtml(readable + extraMd, 'Export Test', 'Sub');
    assert.ok((Date.now() - t0) < 500, 'URL link regex must not backtrack exponentially');
    assert.equal(html.includes('<script>'), false);
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.equal(html.includes('href="javascript:'), false);
    assert.equal(html.includes('!<a href='), false);
    assert.ok(html.includes('<a href="https://example.com/a_b">good</a>'));
    assert.ok(html.includes('<a href="https://bare.example.com/page_(1)">https://bare.example.com/page_(1)</a>.'));
    assert.ok(html.includes('<a href="https://auto.example.org/x?a=1&amp;b=2">https://auto.example.org/x?a=1&amp;b=2</a>'));
    assert.ok(html.includes('<a href="https://example.com/it&#39;s-a-test">https://example.com/it&#39;s-a-test</a>'));
    assert.ok(html.includes('<a href="https://example.com/a&amp;">https://example.com/a&amp;</a>'));
    assert.equal(html.includes('&amp</a>;'), false);
    assert.ok(html.includes('<a href="https://example.com/foo_(a&amp;b=1)">link</a>'));
    assert.equal(html.includes('href="https://ignore-me.example/"'), false);
    assert.ok(html.includes('<ol><li>One<ul><li>Sub 1</li><li>Sub 2</li></ul></li><li>Two</li></ol>'));
    assert.ok(html.includes('<ol start="4"><li>Four</li></ol>'));
    assert.ok(html.includes('<ol start="0"><li>Zero</li></ol>'));
    assert.ok(html.includes('<code class="inline-code">foo_bar_baz</code>'));
    assert.ok(html.includes('<code class="inline-code">a * b</code>'));
    assert.ok(html.includes('text-align:center;'));
    assert.ok(html.includes('text-align:right;'));
    assert.ok(html.includes('@media print'));
    assert.ok(html.includes('.code-block{overflow:visible;break-inside:auto;}'));
    assert.ok(html.includes('tr,blockquote{break-inside:avoid;}'));

    // 4. /export md (readable default) vs /export md-backup (lossless), txt, html, zip, all-zip, bare picker
    h.downloads.length = 0;
    await h.Z.ui.runSlashCommand('/export md');
    assert.equal(h.downloads[0]?.filename, 'Export Test.md');
    const readableMdDl = await h.downloads[0].blob.text();
    assert.equal(readableMdDl.includes('SECRET_HIDDEN_TURN'), false);
    assert.equal(readableMdDl.includes('ais-turn:'), false);

    await h.Z.ui.runSlashCommand('/export md-backup');
    assert.equal(h.downloads[1]?.filename, 'Export Test.md');
    const backupMdDl = await h.downloads[1].blob.text();
    assert.ok(backupMdDl.includes('SECRET_HIDDEN_TURN'));
    assert.ok(backupMdDl.includes('ais-turn:'));

    await h.Z.ui.runSlashCommand('/export txt');
    assert.equal(h.downloads[2]?.filename, 'Export Test.txt');
    assert.ok((await h.downloads[2].blob.text()).includes('foo_bar_baz'));

    await h.Z.ui.runSlashCommand('/export html');
    assert.equal(h.downloads[3]?.filename, 'Export Test.html');
    const dlHtml = await h.downloads[3].blob.text();
    assert.ok(dlHtml.includes('@media print'));
    assert.equal(dlHtml.includes('<script>'), false);

    // /export zip opens single-chat modal mounted in #__zero_portal
    const zipProm = h.Z.ui.runSlashCommand('/export zip');
    await new Promise(r => setTimeout(r, 15));
    const portal = h.documentElement.querySelector('#__zero_portal');
    const zipBackdrop = portal.querySelector('.zs-confirm-backdrop');
    assert.ok(zipBackdrop);
    assert.ok(zipBackdrop.textContent.includes('Export "Export Test"'));
    zipBackdrop.querySelector('button')?.click(); // Cancel
    await zipProm;

    // /export all-zip opens all-chats modal in #__zero_portal
    const allZipProm = h.Z.ui.runSlashCommand('/export all-zip');
    await new Promise(r => setTimeout(r, 15));
    const allBackdrop = portal.querySelector('.zs-confirm-backdrop');
    assert.ok(allBackdrop);
    assert.ok(allBackdrop.textContent.includes('Export all local chats'));
    allBackdrop.querySelector('button')?.click(); // Cancel
    await allZipProm;

    // Bare /export opens 6-item format picker
    await h.Z.ui.runSlashCommand('/export');
    const picker = portal.querySelector('.cli-picker-box');
    assert.ok(picker);
    const pickerItems = picker.querySelectorAll('.cli-picker-item');
    assert.equal(pickerItems.length, 6);
    picker.querySelector('.cli-btn')?.click(); // Esc button

    // Sessions tab `e` key opens export picker for local row and shows toast on Drive row
    h.Z.ui.switchTab('sessions');
    await new Promise(r => setTimeout(r, 15));
    const ev = { key: 'e', ctrlKey: false, metaKey: false, altKey: false, preventDefault() {}, stopPropagation() {} };
    for (const fn of [...(h.winListeners.get('keydown') || [])]) fn(ev);
    await new Promise(r => setTimeout(r, 15));
    const sPicker = portal.querySelector('.cli-picker-box');
    assert.ok(sPicker);
    sPicker.querySelector('.cli-btn')?.click();
  } finally {
    h.cleanupTimers();
  }
});

test('CP 2-3: Local prompt file resync, KV helpers, storage overview skip, prDelBtn ghost-delete fix, and fallback', async () => {
  const h = createIdbHarness({ initialDbs: {}, supportDatabasesApi: true, withUi: true, withIo: true });
  try {
    await h.Z.db.initDb();
    await new Promise(r => setTimeout(r, 15));
    const store = h.Z.db.store;
    const chat = h.Z.db.getActiveChat();
    const prompt = store.prompts[0];
    assert.ok(prompt);
    h.Z.db.setChatSystemPrompt(prompt.id);
    h.Z.ui.switchTab('prompts');
    h.Z.uiRefs.syncPromptsEditor();

    // 1. KV helpers + getStorageOverview skips prompt_sync:
    const mockHandleState = { text: '\uFEFFLine 1\r\nLine 2\r\n', mode: 'granted', missing: false };
    const mockHandle = {
      __isMockFileHandle: true,
      name: 'sys_prompt.txt',
      queryPermission: async () => mockHandleState.mode,
      requestPermission: async () => mockHandleState.mode,
      getFile: async () => {
        if (mockHandleState.missing) {
          const e = new Error('not found');
          e.name = 'NotFoundError';
          throw e;
        }
        return { name: 'sys_prompt.txt', text: async () => mockHandleState.text };
      },
    };
    const ovBefore = await h.Z.db.getStorageOverview();
    assert.equal(await h.Z.db.saveKvImmediate(`prompt_sync:${prompt.id}`, mockHandle), true);
    assert.equal(await h.Z.db.getKvImmediate(`prompt_sync:${prompt.id}`), mockHandle);
    const ovAfter = await h.Z.db.getStorageOverview();
    assert.equal(ovAfter.otherKvBytes, ovBefore.otherKvBytes);

    // 2. Chromium showOpenFilePicker: link -> 1-click resync -> NotFoundError -> AbortError -> Unlink
    let pickerBehavior = 'return';
    let pickerCalls = 0;
    let lastPickerOpts = null;
    h.ctx.showOpenFilePicker = async (opts) => {
      pickerCalls++;
      lastPickerOpts = opts;
      if (pickerBehavior === 'abort') {
        const e = new Error('aborted');
        e.name = 'AbortError';
        throw e;
      }
      return [mockHandle];
    };

    const rLink = await h.Z.ui.syncPromptFromLocalFile(prompt, { forcePick: true });
    assert.equal(rLink.ok, true);
    assert.equal(rLink.persistent, true);
    assert.equal(lastPickerOpts?.id, 'reremake-prompt-sync');
    assert.deepEqual(Array.from(lastPickerOpts?.types?.[0]?.accept?.['text/markdown']), ['.md', '.markdown']);
    assert.equal(prompt.syncFileName, 'sys_prompt.txt');
    assert.equal(prompt.text, 'Line 1\nLine 2\n'); // BOM stripped + CRLF normalized
    assert.equal(pickerCalls, 1);

    // KV helpers recover after store.db is closed/cleared WITHOUT replacing live store.chats/store.prompts
    const chatsRefBefore = store.chats;
    const promptsRefBefore = store.prompts;
    store.db = null;
    store.initPromise = null;
    assert.equal(await h.Z.db.getKvImmediate(`prompt_sync:${prompt.id}`), mockHandle);
    assert.equal(store.chats, chatsRefBefore);
    assert.equal(store.prompts, promptsRefBefore);
    assert.equal(h.Z.db.getActiveChat(), chat);

    // 1-click resync reuses stored handle without re-opening picker
    mockHandleState.text = 'Line 1\nLine 2\nLine 3';
    const rResync = await h.Z.ui.syncPromptFromLocalFile(prompt);
    assert.equal(rResync.ok, true);
    assert.equal(rResync.changed, true);
    assert.equal(pickerCalls, 1);
    assert.equal(prompt.text, 'Line 1\nLine 2\nLine 3');
    assert.ok(h.Z.uiRefs.prSyncBtn.textContent.includes('Resync'));

    // Permission denied falls back to picker; AbortError returns cancelled gracefully
    mockHandleState.mode = 'denied';
    pickerBehavior = 'abort';
    const rAbort = await h.Z.ui.syncPromptFromLocalFile(prompt);
    assert.equal(rAbort.ok, false);
    assert.equal(rAbort.cancelled, true);

    // NotFoundError falls back to picker and re-links
    mockHandleState.mode = 'granted';
    mockHandleState.missing = true;
    pickerBehavior = 'return';
    let failedGetFile = false;
    const origGetFile = mockHandle.getFile;
    mockHandle.getFile = async () => {
      if (!failedGetFile) {
        failedGetFile = true;
        const e = new Error('missing');
        e.name = 'NotFoundError';
        throw e;
      }
      return { name: 'relocated.txt', text: async () => 'Relocated body' };
    };
    const rRelink = await h.Z.ui.syncPromptFromLocalFile(prompt);
    assert.equal(rRelink.ok, true);
    assert.equal(prompt.syncFileName, 'relocated.txt');
    assert.equal(prompt.text, 'Relocated body');
    mockHandle.getFile = origGetFile;

    // Unlink clears sync metadata and KV handle
    assert.equal(await h.Z.ui.unlinkPromptLocalFile(prompt), true);
    assert.equal(prompt.syncFileName, undefined);
    assert.equal(await h.Z.db.getKvImmediate(`prompt_sync:${prompt.id}`), null);

    // 3. Non-Chromium <input type="file"> fallback labels honestly and does NOT persist syncFileName
    delete h.ctx.showOpenFilePicker;
    h.Z.uiRefs.syncPromptsEditor();
    assert.equal(h.Z.uiRefs.prSyncBtn.textContent, 'Load file...');
    h.mockFileInputQueue.push({ file: { name: 'oneshot.txt', text: async () => '\uFEFFOne\r\nShot' } });
    const rFallback = await h.Z.ui.syncPromptFromLocalFile(prompt);
    assert.equal(rFallback.ok, true);
    assert.equal(rFallback.persistent, false);
    assert.equal(prompt.syncFileName, undefined);
    assert.equal(prompt.text, 'One\nShot');

    // 4. prDelBtn ghost-delete bugfix: removes from store.prompts, clears chat.systemPromptId, deletes prompt_sync:<id>
    await h.Z.db.saveKvImmediate(`prompt_sync:${prompt.id}`, mockHandle);
    h.Z.confirm = async () => true;
    const deletedId = prompt.id;
    h.Z.uiRefs.prDelBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(store.prompts.some(p => p.id === deletedId), false);
    assert.equal(chat.systemPromptId, null);
    assert.equal(store.prefs.activeSystemId, null);
    assert.equal(store.prefs.lastSystemPromptId, null);
    assert.equal(await h.Z.db.getKvImmediate(`prompt_sync:${deletedId}`), null);
  } finally {
    h.cleanupTimers();
  }
});

test('v0.2.0-personal.2: legacy chatMaxWidthPx 1000 migrates once to 1800, and token cache rejects/purges 0 & handles rpc:generating object', async () => {
  // 1. Legacy record without migratedCliStreamWidthV1 migrates 1000 -> 1800
  const legacyDb = {
    ais_reremake_db_v1: {
      version: 2,
      stores: {
        chats: { keyPath: 'id', records: [{ id: 'c1', title: 'Old', sortOrder: 1, updatedAt: 1, messageCount: 0 }] },
        chat_bodies: { keyPath: 'id', records: [{ id: 'c1', messages: [] }] },
        prompts: { keyPath: 'id', records: [] },
        kv: {
          keyPath: 'key',
          records: [
            { key: 'prefs', value: { activeChatId: 'c1', chatMaxWidthPx: 1000, migratedLegacyPrompts: true } },
            { key: 'tokcache_v1', value: [['bad_zero_key', 0], ['neg_key', -5], ['nan_key', 'bad'], ['good_key', 42]] },
          ],
        },
        media: { keyPath: 'id', records: [] },
      },
    },
  };
  const h1 = createIdbHarness({ initialDbs: legacyDb, supportDatabasesApi: true, withUi: true, withTokens: true });
  try {
    h1.Z.rpc = {
      state: { liveFy: { ok: true }, countTokensFn: async () => null, modelProtos: new Map([['m', {}]]) },
      countTokensExact: async () => null,
    };
    await h1.Z.db.initDb();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(h1.Z.db.store.prefs.chatMaxWidthPx, 1800);
    assert.equal(h1.Z.db.store.prefs.migratedCliStreamWidthV1, true);

    // Poisoned 0 entry must be purged from tokcache_v1 while positive entry survives
    const cleaned = await h1.Z.db.getKvImmediate('tokcache_v1');
    assert.deepEqual(cleaned, [['good_key', 42]]);

    // rpc:generating object { generating: false } must trigger token refresh without poisoning cache with 0
    const chat = h1.Z.db.getActiveChat();
    h1.Z.db.store.bodies.set(chat.id, [{ id: 'u1', role: 'user', text: 'Uncached test message' }]);
    chat.messageCount = 1;
    let countCalls = 0;
    h1.Z.rpc.countTokensExact = async () => { countCalls++; return null; };
    h1.Z.emit('rpc:generating', { chatId: chat.id, generating: false });
    await new Promise(r => setTimeout(r, 120));
    assert.ok(countCalls >= 1, 'rpc:generating object with generating:false must trigger countTokensExact');
    const info = h1.Z.tokens.getMessageTokenInfo(h1.Z.db.getActiveMessages()[0]);
    assert.equal(info.exact, false);
    assert.ok(info.sent > 0);
  } finally {
    h1.cleanupTimers();
  }

  // 2. Explicit 1000 WITH migratedCliStreamWidthV1: true must stay 1000
  const explicitDb = {
    ais_reremake_db_v1: {
      version: 2,
      stores: {
        chats: { keyPath: 'id', records: [{ id: 'c1', title: 'New', sortOrder: 1, updatedAt: 1, messageCount: 0 }] },
        chat_bodies: { keyPath: 'id', records: [{ id: 'c1', messages: [] }] },
        prompts: { keyPath: 'id', records: [] },
        kv: {
          keyPath: 'key',
          records: [{ key: 'prefs', value: { activeChatId: 'c1', chatMaxWidthPx: 1000, migratedCliStreamWidthV1: true, migratedLegacyPrompts: true } }],
        },
        media: { keyPath: 'id', records: [] },
      },
    },
  };
  const h2 = createIdbHarness({ initialDbs: explicitDb, supportDatabasesApi: true });
  try {
    await h2.Z.db.initDb();
    assert.equal(h2.Z.db.store.prefs.chatMaxWidthPx, 1000);
  } finally {
    h2.cleanupTimers();
  }
});

test('Step 1 core compaction integrity guards: Z.compactLinks, 06 turn cards, 07c context manager, and 09 export/duplicate/Drive', async () => {
  const h = createIdbHarness({ withUi: true, withIo: true, withTokens: true });
  try {
    let contCalls = 0;
    h.Z.rpc = {
      state: { liveFy: { ok: true }, models: [{ id: 'models/gemini-2.5-flash', name: 'Gemini 2.5 Flash' }] },
      isChatGenerating: () => false,
      getModelMeta: () => ({ id: 'models/gemini-2.5-flash', name: 'Gemini 2.5 Flash' }),
      getEffectiveThinkingLevel: () => 2,
      countTokensExact: async () => null,
      continueMaxTokensTurn: (id) => { contCalls++; return Boolean(id); },
    };
    await h.Z.db.initDb();
    const chat = h.Z.db.getActiveChat();
    const msgs = [
      { id: 'u1', role: 'user', text: 'turn 1', hidden: true, compactedIntoId: 's1', preCompactHidden: false, omittedCodeBlocks: [0] },
      { id: 'm1', role: 'model', text: 'turn 2', hidden: true, compactedIntoId: 's1', preCompactHidden: true },
      { id: 'u2', role: 'user', text: 'turn 3 plain hidden', hidden: true },
      { id: 's1', role: 'model', text: 'Summary 1', isCompactSummary: true, compactMeta: { compactedIds: ['u1', 'm1'], compactedCount: 2 } },
      { id: 'u3', role: 'user', text: 'Latest question' },
      { id: 'm3', role: 'model', text: 'Truncated reply', finishReason: 2, promptFeedback: { finishReason: 8, dismissed: true, ratings: [{ category: 7, probability: 1 }] } },
    ];
    h.Z.db.store.bodies.set(chat.id, msgs);
    chat.messageCount = msgs.length;
    h.Z.ui.renderChatMessages();

    // 1. Summary card role swap locked & omits primary rerun (+ ··· omits rerun); MAX_TOKENS Continue card renders
    const doc = h.ctx.document;
    const s1Card = doc.querySelector('.zs-turn[data-msg-id="s1"]');
    assert.equal(s1Card.dataset.roleSwapLocked, '1');
    assert.equal(s1Card.querySelector('.zs-act-btn[data-act="rerun"]'), null);
    s1Card.querySelector('[data-act="more"]').click();
    assert.equal(doc.querySelector('.zs-turn-more-menu [data-act="rerun"]'), null);
    h.Z.turns.closeActiveTurnMoreMenu();
    s1Card.querySelector('.zs-author-name').click();
    assert.equal(msgs[3].role, 'model');

    // Primary hover bar: earlier turns omit rerun (5 btns); hidden u1 omits rerun even in ···; visible earlier u3 shows rerun in ···; latest m3 keeps rerun (6 btns)
    const u1PreCard = doc.querySelector('.zs-turn[data-msg-id="u1"]');
    assert.equal(u1PreCard.querySelector('.zs-turn-actions').children.length, 5);
    assert.equal(u1PreCard.querySelector('.zs-act-btn[data-act="eye"]').getAttribute('title'), 'Hidden from context — click to show');
    u1PreCard.querySelector('[data-act="more"]').click();
    assert.equal(doc.querySelector('.zs-turn-more-menu [data-act="rerun"]'), null);
    assert.ok(doc.querySelector('.zs-turn-more-menu [data-act="shield"]'));
    assert.ok(doc.querySelector('.zs-turn-more-menu [data-act="branch"]'));
    assert.ok(doc.querySelector('.zs-turn-more-menu [data-act="eyeUp"]'));
    h.Z.turns.closeActiveTurnMoreMenu();

    const u3PreCard = doc.querySelector('.zs-turn[data-msg-id="u3"]');
    assert.equal(u3PreCard.querySelector('.zs-turn-actions').children.length, 5);
    assert.equal(u3PreCard.querySelector('.zs-act-btn[data-act="eye"]').getAttribute('title'), 'In context — click to hide');
    u3PreCard.querySelector('[data-act="more"]').click();
    assert.ok(doc.querySelector('.zs-turn-more-menu [data-act="rerun"]'));
    h.Z.turns.closeActiveTurnMoreMenu();

    const m3Card = doc.querySelector('.zs-turn[data-msg-id="m3"]');
    assert.equal(m3Card.querySelector('.zs-turn-actions').children.length, 6);
    assert.ok(m3Card.querySelector('.zs-act-btn[data-act="rerun"]'));
    const contBtn = m3Card.querySelector('.zs-max-tok-continue-btn');
    assert.ok(contBtn);
    assert.equal(contBtn.disabled, false);
    contBtn.click();
    assert.equal(contCalls, 1);

    // appendTurnCard moves primary rerun off m3 onto the newly appended turn
    const m4 = { id: 'm4', role: 'model', text: 'New latest reply' };
    msgs.push(m4);
    h.Z.turns.appendTurnCard(m4);
    assert.equal(m3Card.querySelector('.zs-act-btn[data-act="rerun"]'), null);
    assert.ok(doc.querySelector('.zs-turn[data-msg-id="m4"] .zs-act-btn[data-act="rerun"]'));
    msgs.pop();
    doc.querySelector('.zs-turn[data-msg-id="m4"]')?.remove();
    h.Z.turns.syncPrimaryRerunStates();

    // 2. hideAboveFrom unhide-all keeps compacted sources hidden under live summary
    h.Z.turns.hideAboveFrom(2);
    assert.equal(msgs[0].hidden, true);
    assert.equal(msgs[1].hidden, true);
    assert.equal(msgs[2].hidden, false);

    // 3. 07c Reset filters preserves compacted sources' hidden flag & heals orphaned refs
    msgs.push({ id: 'u_orphan', role: 'user', text: 'orphan', hidden: true, compactedIntoId: 'missing_sum', preCompactHidden: false });
    h.Z.ui.openContextManagerModal();
    const ctxReset = doc.querySelectorAll('.zs-ctx-pill-btn').find((b) => b.textContent === 'Reset filters');
    assert.ok(ctxReset);
    ctxReset.click();
    assert.equal(msgs[0].hidden, true);
    assert.equal(msgs[0].compactedIntoId, 's1');
    assert.equal(msgs[1].hidden, true);
    assert.equal(msgs[6].hidden, undefined);
    assert.equal(msgs[6].compactedIntoId, undefined);

    // 4. 06 eyeBtn unhiding a compacted source detaches compactedIntoId & updates compactMeta
    const u1Card = doc.querySelector('.zs-turn[data-msg-id="u1"]');
    u1Card.querySelector('.zs-act-btn[data-act="eye"]').click();
    assert.equal(msgs[0].hidden, false);
    assert.equal(msgs[0].compactedIntoId, undefined);
    assert.equal(msgs[3].compactMeta.compactedCount, 1);

    // Re-link u1 so branch/duplicate/backup tests cover both preCompactHidden false & true
    msgs[0].hidden = true;
    msgs[0].compactedIntoId = 's1';
    msgs[0].preCompactHidden = false;
    msgs[3].compactMeta.compactedIds = ['u1', 'm1'];
    msgs[3].compactMeta.compactedCount = 2;

    // 5. branchChatFrom BEFORE summary heals/unhides; branchChatFrom INCLUDING summary remaps & deep-clones
    await h.Z.turns.branchChatFrom(1);
    const branchBefore = h.Z.db.getActiveMessages();
    assert.equal(branchBefore[0].compactedIntoId, undefined);
    assert.equal(branchBefore[0].hidden, undefined); // preCompactHidden was false
    assert.equal(branchBefore[1].hidden, true); // preCompactHidden was true
    branchBefore[0].omittedCodeBlocks.push(99);
    assert.deepEqual(msgs[0].omittedCodeBlocks, [0]); // deep-cloned!

    await h.Z.db.selectChat(chat.id);
    await h.Z.turns.branchChatFrom(5);
    const branchFull = h.Z.db.getActiveMessages();
    assert.equal(branchFull[0].compactedIntoId, branchFull[3].id);
    assert.notEqual(branchFull[3].id, 's1');
    assert.deepEqual(Array.from(branchFull[3].compactMeta.compactedIds), [branchFull[0].id, branchFull[1].id]);
    branchFull[5].promptFeedback.ratings[0].probability = 9;
    assert.equal(msgs[5].promptFeedback.ratings[0].probability, 1);

    // 6. 09 duplicateChat remaps compaction links & deep-clones omittedCodeBlocks
    await h.Z.db.selectChat(chat.id);
    const dupId = await h.Z.io.duplicateChat(chat.id);
    const dupMsgs = h.Z.db.store.bodies.get(dupId);
    assert.equal(dupMsgs[0].compactedIntoId, dupMsgs[3].id);
    assert.notEqual(dupMsgs[3].id, 's1');
    dupMsgs[0].omittedCodeBlocks.push(42);
    assert.deepEqual(msgs[0].omittedCodeBlocks, [0]);

    // 7. 09 buildChatMarkdown -> importChatsFromFiles round-trips compaction links & remaps IDs
    const mdBackup = h.Z.io.buildChatMarkdown(chat, msgs);
    const parsedBackup = h.Z.io.parseChatMarkdown(mdBackup);
    assert.equal(parsedBackup.messages[3].isCompactSummary, true);
    assert.equal(parsedBackup.messages[0].compactedIntoId, parsedBackup.messages[3].origId);
    const impRes = await h.Z.io.importChatsFromFiles([{ name: 'backup.md', text: async () => mdBackup }]);
    assert.equal(impRes.count, 1);
    const importedChat = h.Z.db.store.chats.find((c) => c.id === impRes.chatIds[0]);
    assert.ok(importedChat);
    const impMsgs = await h.Z.db.loadChatBody(importedChat.id);
    assert.equal(impMsgs[3].isCompactSummary, true);
    assert.equal(impMsgs[0].compactedIntoId, impMsgs[3].id);
    assert.equal(impMsgs[1].compactedIntoId, impMsgs[3].id);
    assert.notEqual(impMsgs[3].id, 's1');
    assert.deepEqual(Array.from(impMsgs[0].omittedCodeBlocks), [0]);
    assert.deepEqual(Array.from(impMsgs[3].compactMeta.compactedIds), [impMsgs[0].id, impMsgs[1].id]);

    // 8. Readable markdown excludes hidden sources and keeps summary
    const readableMd = h.Z.io.buildReadableChatMarkdown(chat, msgs);
    assert.equal(readableMd.includes('turn 1'), false);
    assert.equal(readableMd.includes('Summary 1'), true);

    // 9. Drive .prompt serialization skips hidden sources & prepends user anchor when summary leads
    msgs[2].hidden = true;
    const promptPayload = await h.Z.io.serializeToNativeAiStudioPromptAsync(chat.id);
    assert.equal(promptPayload.jsonObj.chunkedPrompt.chunks[0].role, 'user');
    assert.equal(promptPayload.jsonObj.chunkedPrompt.chunks[0].text, '[Compacted conversation history]');
    assert.equal(promptPayload.jsonObj.chunkedPrompt.chunks[1].role, 'model');
    assert.equal(promptPayload.jsonObj.chunkedPrompt.chunks[1].text, 'Summary 1');

    // 10. 06 single-turn delBtn deleting summary restores sources via preCompactHidden
    await h.Z.db.selectChat(chat.id);
    h.Z.confirm = async () => true;
    h.Z.ui.renderChatMessages();
    const s1DelCard = doc.querySelector('.zs-turn[data-msg-id="s1"]');
    s1DelCard.querySelector('.zs-act-btn[data-act="delete"]').click();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(msgs.some((m) => m.id === 's1'), false);
    assert.equal(msgs[0].compactedIntoId, undefined);
    assert.equal(msgs[0].hidden, undefined);
    assert.equal(msgs[1].hidden, true);
  } finally {
    h.cleanupTimers();
  }
});

test('Step 1 07c confirmDelBtn restores compacted turns via preCompactHidden when summary is bulk-deleted', async () => {
  const h = createIdbHarness({ withUi: true, withTokens: true });
  try {
    h.Z.rpc = { state: { liveFy: { ok: true } }, isChatGenerating: () => false, countTokensExact: async () => null };
    await h.Z.db.initDb();
    const chat = h.Z.db.getActiveChat();
    const msgs = [
      { id: 'u1', role: 'user', text: 'src visible', hidden: true, compactedIntoId: 's1', preCompactHidden: false },
      { id: 'm1', role: 'model', text: 'src prehidden', hidden: true, compactedIntoId: 's1', preCompactHidden: true },
      { id: 's1', role: 'model', text: 'Summary turn', isCompactSummary: true, compactMeta: { compactedIds: ['u1', 'm1'], compactedCount: 2 } },
      { id: 'u2', role: 'user', text: 'Keep me' },
    ];
    h.Z.db.store.bodies.set(chat.id, msgs);
    chat.messageCount = msgs.length;

    const doc = h.ctx.document;
    h.Z.ui.openContextManagerModal();
    const delToggleBtn = doc.querySelectorAll('.zs-ctx-pill-btn').find((b) => /Delete/i.test(b.textContent));
    assert.ok(delToggleBtn);
    delToggleBtn.click();

    const s1Card = doc.querySelectorAll('.zs-ctx-item').find((el) => el.textContent.includes('Summary turn'));
    assert.ok(s1Card);
    const s1Chk = s1Card.querySelector('.zs-ctx-chk') || s1Card.querySelector('button');
    assert.ok(s1Chk);
    s1Chk.click();

    const delSelectedBtn = doc.querySelector('.zs-ctx-del-btn.is-exec');
    assert.ok(delSelectedBtn);
    delSelectedBtn.click();

    const confirmBtn = doc.querySelector('.zs-ctx-del-btn.is-confirm-yes');
    assert.ok(confirmBtn);
    confirmBtn.click();

    assert.equal(msgs.some((m) => m.id === 's1'), false);
    assert.equal(msgs[0].compactedIntoId, undefined);
    assert.equal(msgs[0].hidden, undefined);
    assert.equal(msgs[1].compactedIntoId, undefined);
    assert.equal(msgs[1].hidden, true);
  } finally {
    h.cleanupTimers();
  }
});

test('v0.4.0-personal.3: Sessions tab active focus sync and empty-session dedup/reuse', async () => {
  const h = createIdbHarness({
    initialDbs: {},
    supportDatabasesApi: true,
    withUi: true,
    initialPathname: '/prompts/new_chat',
    mountNativeShell: true,
  });
  try {
    await h.Z.db.initDb();
    await new Promise((r) => setTimeout(r, 15));
    const store = h.Z.db.store;
    const doc = h.ctx.document;

    // Seed pinned chat with messages, normal chat with messages, 2 stale clean empty chats, and 1 custom-titled empty chat
    const now = Date.now();
    const pinnedChat = { id: 'chat_pin', title: 'Pinned Chat', starred: true, messageCount: 2, sortOrder: now - 5000, updatedAt: now - 5000 };
    const normalChat = { id: 'chat_norm', title: 'Normal Chat', messageCount: 2, sortOrder: now - 2000, updatedAt: now - 2000 };
    const emptyA = { id: 'chat_emp_a', title: 'Chat 3', messageCount: 0, sortOrder: now - 4000, updatedAt: now - 4000 };
    const emptyB = { id: 'chat_emp_b', title: 'Chat 4', messageCount: 0, sortOrder: now - 1000, updatedAt: now - 1000 };
    const namedEmpty = { id: 'chat_named', title: 'Architecture Notes', messageCount: 0, sortOrder: now - 3000, updatedAt: now - 3000 };

    store.chats = [pinnedChat, normalChat, emptyA, emptyB, namedEmpty];
    store.bodies.set(pinnedChat.id, [{ id: 'p1', role: 'user', text: 'hi' }, { id: 'p2', role: 'model', text: 'ok' }]);
    store.bodies.set(normalChat.id, [{ id: 'n1', role: 'user', text: 'q' }, { id: 'n2', role: 'model', text: 'a' }]);
    store.bodies.set(emptyA.id, []);
    store.bodies.set(emptyB.id, []);
    store.bodies.set(namedEmpty.id, []);
    await h.Z.db.markChatDirty(pinnedChat.id, true);
    await h.Z.db.markChatDirty(normalChat.id, true);
    await h.Z.db.markChatDirty(emptyA.id, true);
    await h.Z.db.markChatDirty(emptyB.id, true);
    await h.Z.db.markChatDirty(namedEmpty.id, true);
    await h.Z.db.selectChat(normalChat.id, null);

    // Switch to Sessions tab and focus row 0 (pinnedChat)
    h.Z.ui.switchTab('sessions');
    const firstRow = doc.querySelector('.cli-s-row');
    assert.equal(firstRow?.dataset?.chatId, pinnedChat.id);
    firstRow.click();

    // Run /new -> should reuse most recent clean empty chat (emptyB), prune emptyA, and keep namedEmpty
    h.Z.ui.switchTab('current');
    await h.Z.ui.runSlashCommand('/new');
    const activeAfterNew = h.Z.db.getActiveChat();
    assert.equal(activeAfterNew.id, emptyB.id);
    assert.equal(store.chats.some((c) => c.id === emptyA.id), false);
    assert.equal(store.chats.some((c) => c.id === namedEmpty.id), true);

    // Switch back to Sessions -> active focus MUST point to emptyB (not pinnedChat at row 0)
    h.Z.ui.switchTab('sessions');
    const activeRow = doc.querySelector('.cli-s-row.is-active');
    assert.equal(activeRow?.dataset?.chatId, emptyB.id);

    // Running /new again while already in clean empty session must NOT create duplicates
    const countBefore = store.chats.length;
    await h.Z.ui.runSlashCommand('/new');
    assert.equal(store.chats.length, countBefore);
    assert.equal(h.Z.db.getActiveChat().id, emptyB.id);

    // Simulate reload with active chat having messages + stale extra clean empty chat
    const staleEmpty = { id: 'chat_emp_stale', title: 'New chat', messageCount: 0, sortOrder: now - 6000, updatedAt: now - 6000 };
    store.chats.push(staleEmpty);
    store.bodies.set(staleEmpty.id, []);
    await h.Z.db.markChatDirty(staleEmpty.id, true);
    await h.Z.db.selectChat(normalChat.id, null);
    await h.Z.ui.ensureFreshSessionOnEnter();
    assert.equal(h.Z.db.getActiveChat().id, emptyB.id);
    assert.equal(store.chats.some((c) => c.id === staleEmpty.id), false);
    h.Z.ui.switchTab('sessions');
    assert.equal(doc.querySelector('.cli-s-row.is-active')?.dataset?.chatId, emptyB.id);
  } finally {
    h.cleanupTimers();
  }
});

test('v0.4.0-personal.3: /rename preserves spaces, handles empty arg, prefills slash popup, and works via Send button', async () => {
  const h = createIdbHarness({
    initialDbs: {},
    supportDatabasesApi: true,
    withUi: true,
  });
  try {
    const toasts = [];
    let genCalls = 0;
    h.Z.io = { showToast: (m) => toasts.push(String(m)) };
    h.Z.rpc = { state: { liveFy: { ok: true } }, isChatGenerating: () => false, runGeneration: () => { genCalls++; } };
    await h.Z.db.initDb();
    await new Promise((r) => setTimeout(r, 15));
    const doc = h.ctx.document;
    const chat = h.Z.db.getActiveChat();

    // 1. Multi-word title with spaces
    await h.Z.ui.runSlashCommand('/rename Project Alpha v2');
    assert.equal(chat.title, 'Project Alpha v2');
    assert.equal(h.Z.uiRefs.titleInput.value, 'Project Alpha v2');
    assert.equal(doc.querySelector('.cli-pm-path')?.textContent, '~/Project Alpha v2');
    h.Z.ui.switchTab('sessions');
    assert.equal(doc.querySelector('.cli-s-row.is-active .cli-s-title')?.textContent, 'Project Alpha v2');

    // 2. Tabs/newlines normalized, edges trimmed, multi-byte Korean spacing preserved (ASCII escape to satisfy English-only file rule)
    await h.Z.ui.runSlashCommand('/rename   Leading  and\tTabs\nHere  ');
    assert.equal(chat.title, 'Leading  and Tabs Here');
    const koTitle = '\uD504\uB85C\uC81D\uD2B8 \uC124\uACC4 \uB9AC\uBDF0';
    await h.Z.ui.runSlashCommand(`/rename ${koTitle}`);
    assert.equal(chat.title, koTitle);

    // 3. Empty/whitespace-only arg must NOT blank title
    await h.Z.ui.runSlashCommand('/rename   ');
    assert.equal(chat.title, koTitle);
    assert.ok(toasts.some((t) => /Usage: \/rename/i.test(t)));

    // 4. Clicking /rename in slash popup prefills "/rename " instead of executing immediately
    h.Z.ui.switchTab('current');
    h.Z.uiRefs.composerTa.value = '/ren';
    h.Z.uiRefs.composerTa.dispatchEvent({ type: 'input' });
    const renamePopItem = doc.querySelector('.cli-slash-pop .cli-slash-item');
    assert.equal(renamePopItem?.querySelector('.cli-slash-cmd')?.textContent, '/rename');
    renamePopItem.click();
    assert.equal(h.Z.uiRefs.composerTa.value, '/rename ');

    // 5. Clicking Send button with /rename executes command instead of calling runGeneration
    h.Z.uiRefs.composerTa.value = '/rename Clicked Send Title';
    h.Z.uiRefs.sendBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(genCalls, 0);
    assert.equal(chat.title, 'Clicked Send Title');
    assert.equal(h.Z.uiRefs.composerTa.value, '');
  } finally {
    h.cleanupTimers();
  }
});

test('v0.4.0: /sync pushes/pulls active session and /prompt (alias /sys) manages system prompts', async () => {
  const h = createIdbHarness({
    initialDbs: {},
    supportDatabasesApi: true,
    withUi: true,
  });
  try {
    const toasts = [];
    const pushCalls = [];
    const pullCalls = [];
    h.Z.io = {
      showToast: (m) => toasts.push(String(m)),
      pushChatToDrive: async (cid) => { pushCalls.push(cid); return { ok: true }; },
      pullDrivePromptById: async (driveId, opts) => { pullCalls.push({ driveId, opts }); return { ok: true }; },
    };
    await h.Z.db.initDb();
    await new Promise((r) => setTimeout(r, 15));
    const doc = h.ctx.document;
    const chat = h.Z.db.getActiveChat();
    h.Z.db.store.prompts.push({
      id: 'pr_alpha',
      title: 'Code Reviewer',
      text: 'Review carefully',
      updatedAt: Date.now(),
    });

    // Slash autocomplete matches /prompt on /pro and via alias on /sys
    h.Z.ui.switchTab('current');
    h.Z.uiRefs.composerTa.value = '/pro';
    h.Z.uiRefs.composerTa.dispatchEvent({ type: 'input' });
    const proCmds = Array.from(doc.querySelectorAll('.cli-slash-pop .cli-slash-cmd')).map((el) => el.textContent);
    assert.ok(proCmds.includes('/prompt'), `expected /prompt in ${JSON.stringify(proCmds)}`);

    h.Z.uiRefs.composerTa.value = '/sys';
    h.Z.uiRefs.composerTa.dispatchEvent({ type: 'input' });
    const sysCmds = Array.from(doc.querySelectorAll('.cli-slash-pop .cli-slash-cmd')).map((el) => el.textContent);
    assert.ok(sysCmds.includes('/prompt'), `expected /prompt alias match on /sys in ${JSON.stringify(sysCmds)}`);

    // /prompt and /sys alias select, clear, and switch to prompts tab when empty
    await h.Z.ui.runSlashCommand('/prompt reviewer');
    assert.equal(chat.systemPromptId, 'pr_alpha');
    await h.Z.ui.runSlashCommand('/prompt none');
    assert.equal(chat.systemPromptId, null);
    await h.Z.ui.runSlashCommand('/sys reviewer');
    assert.equal(chat.systemPromptId, 'pr_alpha');
    await h.Z.ui.runSlashCommand('/sys clear');
    assert.equal(chat.systemPromptId, null);
    await h.Z.ui.runSlashCommand('/prompt');
    assert.equal(h.Z.uiState.activeTab, 'prompts');

    // /sync pushes active chat
    await h.Z.ui.runSlashCommand('/sync');
    assert.deepEqual(pushCalls, [chat.id]);

    // /sync pull when unlinked does not call pullDrivePromptById and warns user
    delete chat.linkedDriveId;
    await h.Z.ui.runSlashCommand('/sync pull');
    assert.equal(pullCalls.length, 0);
    assert.ok(toasts.some((t) => /not linked/i.test(t)), `expected unlinked toast in ${JSON.stringify(toasts)}`);

    // /sync pull when linked invokes pullDrivePromptById with targetChatId
    chat.linkedDriveId = 'drv_sync_1';
    await h.Z.ui.runSlashCommand('/sync pull');
    assert.deepEqual(JSON.parse(JSON.stringify(pullCalls)), [{ driveId: 'drv_sync_1', opts: { targetChatId: chat.id } }]);
  } finally {
    h.cleanupTimers();
  }
});

test('v0.4.0-personal.3: Copy Diagnostics button and getDiagnostics() 5-block zero-PII contract', async () => {
  const h = createIdbHarness({
    initialDbs: {},
    supportDatabasesApi: true,
    withUi: true,
    withTokens: true,
    initialPathname: '/u/2/prompts/new_chat',
  });
  try {
    let copiedText = '';
    h.ctx.navigator.userAgent = 'Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36';
    h.ctx.navigator.clipboard = { writeText: async (t) => { copiedText = String(t); } };
    h.Z.rpc = {
      state: {
        ey: {},
        aa: {},
        fyCls: function Fy() {},
        liveFy: {},
        reqCls: null,
        waaTokenFn: () => {},
        zaFn: null,
        listModelsFn: () => {},
        gmDesc: null,
        countTokensFn: () => {},
        genAccessTokenFn: null,
        models: [{ id: 'models/gemini-2.5-flash' }],
        modelsFetched: true,
        waaReady: true,
        waaConfirmedWarm: false,
        lastWaaTokenLen: 123,
        directCountTokensDisabled: true,
        statusTone: 'ok',
        statusText: 'Uploading secret_report.pdf to Drive...',
        errorText: 'HTTP 403 key=bareSecret123 SAPISID=cookieSecret99 user@example.com ' + 'C:\\Us' + 'ers\\alice\\secret.txt https://drive.google.com/file/d/drv123/view Bearer tok_secret_abc SAPISIDHASH 123_hash ya29.abc ?token=qsecret ' + 'x'.repeat(300),
      },
      isChatGenerating: () => false,
      getModelMeta: () => ({ inputTokenLimit: 1048576 }),
      getEffectiveThinkingLevel: () => 3,
      countTokensExact: async () => null,
    };
    await h.Z.db.initDb();
    await new Promise((r) => setTimeout(r, 15));
    const store = h.Z.db.store;
    const chat = h.Z.db.getActiveChat();
    chat.title = 'SECRET_CHAT_TITLE';
    chat.linkedDriveId = 'SECRET_DRIVE_ID';
    store.prompts.push({ id: 'pr_sec', title: 'Secret Prompt', text: 'SECRET_SYS_PROMPT' });
    chat.systemPromptId = 'pr_sec';
    store.bodies.set(chat.id, [
      { id: 'm1', role: 'user', text: 'SECRET_MSG_BODY' },
      { id: 'm2', role: 'model', text: 'hidden turn', hidden: true },
      { id: 'm3', role: 'user', text: 'locked turn', shielded: true },
      { id: 'm4', role: 'model', text: 'summary turn', isCompactSummary: true },
    ]);
    chat.messageCount = 4;

    const snap = JSON.parse(JSON.stringify(h.Z.getDiagnostics()));
    assert.deepEqual(Object.keys(snap).sort(), ['meta', 'rpcHooks', 'rpcState', 'runConfig', 'sessionStats']);
    assert.equal(snap.meta.version, h.Z.version);
    assert.match(snap.meta.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    assert.equal(snap.meta.accountSlot, '/u/2/');
    assert.equal(snap.meta.chromeMajor, 159);
    assert.deepEqual(snap.meta.viewport, { width: 1440, height: 900 });

    const hookKeys = ['ey', 'aa', 'fy', 'liveFy', 'reqCls', 'waaTokenFn', 'zaFn', 'listModelsFn', 'gmDescFallback', 'countTokensFn', 'genAccessTokenFn'];
    assert.deepEqual(Object.keys(snap.rpcHooks).sort(), hookKeys.sort());
    for (const k of hookKeys) assert.equal(typeof snap.rpcHooks[k], 'boolean');
    assert.equal(snap.rpcHooks.ey, true);
    assert.equal(snap.rpcHooks.reqCls, false);
    assert.equal(snap.rpcState.directCountTokensDisabled, true);
    assert.ok(snap.rpcState.lastError.length <= 240);

    assert.equal(snap.sessionStats.activeTurns, 3);
    assert.equal(snap.sessionStats.hiddenTurns, 1);
    assert.equal(snap.sessionStats.lockedTurns, 1);
    assert.equal(snap.sessionStats.summaryTurns, 1);
    assert.equal(snap.sessionStats.localChatsCount, store.chats.length);
    assert.equal(snap.sessionStats.promptsCount, store.prompts.length);

    const raw = JSON.stringify(snap);
    assert.equal(snap.rpcState.statusText, 'Uploading attachment to Drive...');
    for (const secret of ['SECRET_MSG_BODY', 'SECRET_SYS_PROMPT', 'SECRET_CHAT_TITLE', 'SECRET_DRIVE_ID', 'secret_report.pdf', 'bareSecret123', 'cookieSecret99', 'user@example.com', 'alice', 'drv123', 'tok_secret_abc', '123_hash', 'ya29.abc', 'qsecret']) {
      assert.equal(raw.includes(secret), false, `Diagnostics leaked secret: ${secret}`);
    }

    // Verify _lastRpcHttpError fallback (status + endpoint + parsed.message) when errorText is empty
    h.Z.rpc.state.errorText = '';
    h.Z.rpc.state._lastRpcHttpError = { status: 403, endpoint: 'CountTokens', rawText: 'RAW_DUMP_IGNORED', parsed: { message: 'Caller denied for key=hiddenKeyVal' } };
    const snapHttp = JSON.parse(JSON.stringify(h.Z.getDiagnostics()));
    assert.ok(snapHttp.rpcState.lastError.includes('403 CountTokens'));
    assert.equal(snapHttp.rpcState.lastError.includes('RAW_DUMP_IGNORED'), false);
    assert.equal(snapHttp.rpcState.lastError.includes('hiddenKeyVal'), false);

    // UI button check: exactly 1 Copy Diagnostics button in Settings -> Data & Storage, no /diag command
    h.Z.ui.switchTab('settings');
    const doc = h.ctx.document;
    const dataCard = doc.querySelector('.cli-set-card[data-section="data-storage"]');
    assert.ok(dataCard);
    const diagBtns = dataCard.querySelectorAll('button[data-action="copy-diagnostics"]');
    assert.equal(diagBtns.length, 1);
    diagBtns[0].click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(diagBtns[0].textContent, 'Copied');
    const parsedCopied = JSON.parse(copiedText);
    assert.deepEqual(Object.keys(parsedCopied).sort(), ['meta', 'rpcHooks', 'rpcState', 'runConfig', 'sessionStats']);

    h.Z.ui.switchTab('current');
    h.Z.uiRefs.composerTa.value = '/di';
    h.Z.uiRefs.composerTa.dispatchEvent({ type: 'input' });
    const slashTexts = doc.querySelectorAll('.cli-slash-pop .cli-slash-cmd').map((el) => el.textContent);
    assert.equal(slashTexts.includes('/diag'), false);
  } finally {
    h.cleanupTimers();
  }
});

test('CP 2 split: 07d-07g load cleanly with zero _cliTabs leak and exact uiRefs/ui invariants', async () => {
  const h = createIdbHarness({ withUi: true });
  try {
    assert.deepEqual(UI_07_MODULES, [
      '07a_workspace_controller.js',
      '07b_media_and_modals.js',
      '07c_context_manager.js',
      '07d_cli_sessions_tab.js',
      '07e_cli_prompts_tab.js',
      '07f_cli_settings_tab.js',
      '07g_cli_shell_ui.js',
    ]);
    assert.equal(Object.prototype.hasOwnProperty.call(h.Z.uiCtrl, '_cliTabs'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(h.Z, '_cliTabs'), false);
    assert.equal(Object.keys(h.Z.uiRefs).length, 78);
    assert.equal(Object.keys(h.Z.ui).length, 59);
    assert.equal(h.Z.uiRefs.chatsListBox, undefined);
    assert.equal(h.Z.uiRefs.collapseCodeBtn, undefined);
    assert.equal(h.Z.uiRefs.hideThoughtsBtn, undefined);
    assert.equal(h.Z.uiRefs.dualSendBtn, undefined);
    assert.ok(h.Z.uiRefs.studioWidthRange);
    assert.ok(h.Z.uiRefs.studioWidthLabel);

    // 07e fmtTime path & 07f renderPromptsList path + 07a CP 3 prompt folder tree / openTreeActionMenu
    await h.Z.db.initDb();
    h.Z.ui.openWorkspace();
    const pr = { id: 'pr_sync_fmt', title: 'Synced Prompt', text: 'Body', syncFileName: 'sys.md', syncUpdatedAt: Date.now() - 60000 };
    h.Z.db.store.prompts.push(pr);
    h.Z.db.setChatSystemPrompt(pr.id);
    h.ctx.showOpenFilePicker = async () => [];
    h.Z.uiRefs.syncPromptsEditor();
    assert.ok(h.Z.uiRefs.prSyncBtn.title.includes('synced'));

    const fld = h.Z.db.addFolder('prompt', 'Review Folder');
    h.Z.db.moveItemToFolder('prompt', pr.id, fld.id);
    h.Z.ui.renderPromptsList();
    assert.ok(h.Z.uiRefs.promptsListBox.querySelector(`.zs-folder-wrap[data-folder-id="${fld.id}"]`));
    h.Z.uiCtrl.openTreeActionMenu({ kind: 'prompt', folder: fld, x: 40, y: 40, isContext: true });
    assert.ok(h.ctx.document.querySelector('.zs-move-menu'));
    h.Z.uiCtrl.openTreeActionMenu({ kind: 'prompt', item: pr, x: 60, y: 60, isContext: true });
    assert.ok(h.ctx.document.querySelector('.zs-move-menu'));
    h.Z.uiCtrl.closeMoveMenu();

    h.Z.ui.switchTab('settings');
    const importLegacyBtn = Array.from(h.ctx.document.querySelectorAll('.cli-set-card[data-section="data-storage"] button'))
      .find((b) => b.textContent === 'Import Legacy Prompts');
    assert.ok(importLegacyBtn);
    importLegacyBtn.click();
    await new Promise((r) => setTimeout(r, 15));
  } finally {
    h.cleanupTimers();
  }

  // Partial boot guard: non-enumerable _cliTabs mid-boot, deleted on 07g early return, and 07g not falsely registered
  const hPartial = createIdbHarness({ withUi: false });
  try {
    vm.runInContext(SRC_05, hPartial.ctx, { filename: '05_minimap.js' });
    vm.runInContext(SRC_06, hPartial.ctx, { filename: '06_turn_cards.js' });
    for (const m of UI_07_SRCS.filter((x) => x.name !== '07f_cli_settings_tab.js' && x.name !== '07g_cli_shell_ui.js')) {
      vm.runInContext(m.src, hPartial.ctx, { filename: m.name });
    }
    assert.equal(Object.keys(hPartial.Z.uiCtrl).includes('_cliTabs'), false, '_cliTabs must stay non-enumerable mid-boot');
    assert.ok(hPartial.Z.uiCtrl._cliTabs?.sessions && hPartial.Z.uiCtrl._cliTabs?.prompts);
    const mod07g = UI_07_SRCS.find((x) => x.name === '07g_cli_shell_ui.js');
    vm.runInContext(mod07g.src, hPartial.ctx, { filename: mod07g.name });
    assert.equal(Object.prototype.hasOwnProperty.call(hPartial.Z.uiCtrl, '_cliTabs'), false, '_cliTabs must be deleted even on partial boot');
    assert.equal(hPartial.Z.list().some((m) => m.id === '07g_cli_shell_ui'), false, '07g must not register when prerequisite tab module is missing');
  } finally {
    hPartial.cleanupTimers();
  }
});
