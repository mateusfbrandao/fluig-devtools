'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');

function createClassListStub() {
  const set = new Set();
  return {
    add(...names) {
      for (const n of names) { if (n) { set.add(String(n)); } }
    },
    remove(...names) {
      for (const n of names) { set.delete(String(n)); }
    },
    toggle(name, force) {
      const key = String(name);
      if (force === true) { set.add(key); return true; }
      if (force === false) { set.delete(key); return false; }
      if (set.has(key)) { set.delete(key); return false; }
      set.add(key);
      return true;
    },
    contains(name) {
      return set.has(String(name));
    },
    toString() {
      return Array.from(set).join(' ');
    }
  };
}

function createElementStub(tagName = 'div', id = '') {
  const attrs = new Map();
  const listeners = new Map();
  if (id) { attrs.set('id', id); }

  const el = {
    tagName: String(tagName).toUpperCase(),
    id: id || '',
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    open: false,
    innerHTML: '',
    textContent: '',
    scrollTop: 0,
    offsetHeight: 24,
    style: {},
    children: [],
    parentNode: null,
    parentElement: null,
    firstChild: null,
    options: [],
    selectedIndex: -1,
    classList: createClassListStub(),
    setAttribute(name, val) {
      const k = String(name);
      const v = String(val);
      attrs.set(k, v);
      if (k === 'id') { el.id = v; }
    },
    getAttribute(name) {
      const k = String(name);
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(name) {
      return attrs.has(String(name));
    },
    removeAttribute(name) {
      attrs.delete(String(name));
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) { listeners.set(type, []); }
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      const list = listeners.get(event && event.type) || [];
      for (const fn of list) { fn.call(el, event); }
    },
    appendChild(child) {
      if (child) {
        child.parentNode = el;
        child.parentElement = el;
        el.children.push(child);
        el.firstChild = el.children[0] || null;
      }
      return child;
    },
    insertBefore(newChild, refChild) {
      if (!newChild) { return newChild; }
      newChild.parentNode = el;
      newChild.parentElement = el;
      const idx = refChild ? el.children.indexOf(refChild) : -1;
      if (idx >= 0) {
        el.children.splice(idx, 0, newChild);
      } else {
        el.children.push(newChild);
      }
      el.firstChild = el.children[0] || null;
      return newChild;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) {
        el.children.splice(idx, 1);
        child.parentNode = null;
        child.parentElement = null;
      }
      el.firstChild = el.children[0] || null;
      return child;
    },
    replaceChild(newChild, oldChild) {
      const idx = el.children.indexOf(oldChild);
      if (idx >= 0) {
        el.children.splice(idx, 1, newChild);
        newChild.parentNode = el;
        newChild.parentElement = el;
        oldChild.parentNode = null;
        oldChild.parentElement = null;
      }
      el.firstChild = el.children[0] || null;
      return oldChild;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    focus() {},
    select() {},
    setSelectionRange() {},
    scrollIntoView() {}
  };

  return el;
}

function createDocumentStub(options = {}) {
  const elements = new Map();
  const listeners = new Map();
  const autoIds = new Set(options.autoCreateIds || []);

  if (options.elements) {
    for (const [id, el] of Object.entries(options.elements)) {
      elements.set(id, el);
    }
  }

  const body = createElementStub('body');

  const doc = {
    body,
    activeElement: null,
    getElementById(id) {
      if (elements.has(id)) { return elements.get(id); }
      if (autoIds.has(id)) {
        const created = createElementStub('div', id);
        elements.set(id, created);
        return created;
      }
      return null;
    },
    querySelector(selector) {
      if (options.querySelector) { return options.querySelector(selector); }
      return null;
    },
    querySelectorAll(selector) {
      if (options.querySelectorAll) { return options.querySelectorAll(selector); }
      return [];
    },
    createElement(tag) {
      return createElementStub(tag);
    },
    createDocumentFragment() {
      return createElementStub('fragment');
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) { listeners.set(type, []); }
      listeners.get(type).push(fn);
    },
    execCommand() {
      return false;
    }
  };

  return doc;
}

function createChromeStub(options = {}) {
  const listeners = {
    requestFinished: [],
    navigated: []
  };

  return {
    _listeners: listeners,
    runtime: {
      lastError: null,
      getManifest() {
        return { version: '2.0.0' };
      },
      ...(options.runtime || {})
    },
    devtools: {
      inspectedWindow: {
        eval: options.evalFn || function (_expr, cb) {
          if (typeof cb === 'function') { cb(null, null); }
        }
      },
      network: {
        getHAR: options.getHAR || function (cb) {
          if (typeof cb === 'function') { cb({ entries: [] }); }
        },
        onRequestFinished: {
          addListener(fn) { listeners.requestFinished.push(fn); }
        },
        onNavigated: {
          addListener(fn) { listeners.navigated.push(fn); }
        }
      },
      panels: {
        create(_title, _icon, _page, cb) {
          if (typeof cb === 'function') { cb(null); }
        }
      }
    }
  };
}

function createStorageStub() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); }
  };
}

function loadScripts(ctx, scriptPaths) {
  for (const relPath of scriptPaths) {
    const absPath = path.resolve(ROOT_DIR, relPath);
    const code = fs.readFileSync(absPath, 'utf8');
    vm.runInContext(code, ctx, { filename: absPath });
  }
  return ctx;
}

function createExtensionContext(scriptPaths = [], options = {}) {
  const document = options.document || createDocumentStub(options);
  const chrome = options.chrome || createChromeStub(options);

  let nextTimerId = 1;
  const scheduledTimeouts = [];

  const setTimeoutStub = options.setTimeout || function (fn, delay) {
    const id = nextTimerId++;
    if (options.collectTimers) {
      scheduledTimeouts.push({ id, fn, delay });
    }
    return id;
  };
  const clearTimeoutStub = options.clearTimeout || function () {};
  const setIntervalStub = options.setInterval || function () { return nextTimerId++; };
  const clearIntervalStub = options.clearInterval || function () {};

  const sandbox = {
    document,
    chrome,
    navigator: options.navigator || { userAgent: 'node-test' },
    localStorage: options.localStorage || createStorageStub(),
    URL,
    URLSearchParams,
    console: options.console || {
      log() {},
      info() {},
      warn() {},
      error() {},
      debug() {}
    },
    setTimeout: setTimeoutStub,
    clearTimeout: clearTimeoutStub,
    setInterval: setIntervalStub,
    clearInterval: clearIntervalStub,
    _scheduledTimeouts: scheduledTimeouts,
    ...(options.globals || {})
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext('window = this; self = this; globalThis = this;', ctx);
  loadScripts(ctx, scriptPaths);
  return ctx;
}

function createPageContext(options = {}) {
  const framesList = options.frames || [];
  const iframeEls = options.iframeElements || [];
  const doc = options.document || {
    body: createElementStub('body'),
    querySelectorAll(sel) {
      if (sel === 'iframe, frame') { return iframeEls; }
      if (options.querySelectorAll) { return options.querySelectorAll(sel); }
      return [];
    },
    querySelector(sel) {
      if (options.querySelector) { return options.querySelector(sel); }
      return null;
    }
  };

  const listeners = new Map();
  const pageSandbox = {
    location: options.location || {
      href: 'https://fluig.local/portal/p/1/pageworkflowview',
      origin: 'https://fluig.local',
      pathname: '/portal/p/1/pageworkflowview',
      search: ''
    },
    document: doc,
    frames: framesList,
    URL,
    URLSearchParams,
    console: options.console || {
      log() {},
      info() {},
      warn() {},
      error() {},
      debug() {}
    },
    setTimeout: options.setTimeout || function () { return 1; },
    clearTimeout: options.clearTimeout || function () {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) { listeners.set(type, []); }
      listeners.get(type).push(fn);
    },
    ...(options.globals || {})
  };

  const ctx = vm.createContext(pageSandbox);
  vm.runInContext('window = this; self = this; globalThis = this;', ctx);
  if (!options.top) { vm.runInContext('top = this;', ctx); }
  if (!options.parent) { vm.runInContext('parent = this;', ctx); }
  return ctx;
}

module.exports = {
  ROOT_DIR,
  createClassListStub,
  createElementStub,
  createDocumentStub,
  createChromeStub,
  createExtensionContext,
  createPageContext,
  loadScripts
};
