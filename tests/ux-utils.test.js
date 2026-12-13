'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {
  ROOT_DIR,
  createDocumentStub,
  createElementStub,
  createExtensionContext,
  createPageContext
} = require('./helpers');

function createTimerRegistry() {
  let nextId = 1;
  const active = new Map();
  const cleared = [];

  return {
    active,
    cleared,
    setTimeout(fn, delay) {
      const id = nextId++;
      active.set(id, { id, fn, delay });
      return id;
    },
    clearTimeout(id) {
      if (id != null && active.has(id)) {
        active.delete(id);
        cleared.push(id);
      }
    },
    flushAll() {
      const entries = Array.from(active.values());
      for (const entry of entries) {
        if (active.has(entry.id)) {
          active.delete(entry.id);
          entry.fn();
        }
      }
    }
  };
}

describe('ui-utils.js (flashCopied e copyWithFeedback)', () => {
  it('flashCopied restaura o texto original mesmo apos duplo clique rapido', () => {
    const timers = createTimerRegistry();
    const ctx = createExtensionContext(['js/ui-utils.js'], {
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });

    const btn = createElementStub('button');
    btn.textContent = 'Copiar JSON';

    ctx.flashCopied(btn);
    assert.equal(btn.textContent, 'Copiado!');
    assert.equal(btn.classList.contains('copied'), true);
    assert.equal(timers.active.size, 1);
    const firstTimerId = Array.from(timers.active.keys())[0];

    // Segundo clique rapido antes de o primeiro timer expirar
    ctx.flashCopied(btn);
    assert.equal(btn.textContent, 'Copiado!');
    assert.equal(btn.classList.contains('copied'), true);
    assert.ok(timers.cleared.includes(firstTimerId));
    assert.equal(timers.active.size, 1);

    // Quando o timer vigente dispara, deve restaurar o rotulo original (nao 'Copiado!')
    timers.flushAll();
    assert.equal(btn.textContent, 'Copiar JSON');
    assert.equal(btn.classList.contains('copied'), false);

    // Novo clique apos restauracao continua funcionando normalmente
    ctx.flashCopied(btn);
    assert.equal(btn.textContent, 'Copiado!');
    timers.flushAll();
    assert.equal(btn.textContent, 'Copiar JSON');
  });

  it('flashCopied preserva texto do span em .btn-icon-text apos cliques rapidos', () => {
    const timers = createTimerRegistry();
    const ctx = createExtensionContext(['js/ui-utils.js'], {
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });

    const span = createElementStub('span');
    span.textContent = 'Copiar';
    const btn = createElementStub('button');
    btn.classList.add('btn-icon-text');
    btn.querySelector = (sel) => (sel === 'span' ? span : null);

    ctx.flashCopied(btn);
    ctx.flashCopied(btn);
    assert.equal(span.textContent, 'Copiado!');

    timers.flushAll();
    assert.equal(span.textContent, 'Copiar');
    assert.equal(btn.classList.contains('copied'), false);
  });

  it('copyWithFeedback prioriza copia sincrona e nao falha quando navigator.clipboard rejeita', async () => {
    const timers = createTimerRegistry();
    const doc = createDocumentStub();
    let execCalls = 0;
    doc.execCommand = (cmd) => {
      if (cmd === 'copy') { execCalls++; return true; }
      return false;
    };

    let clipboardCalls = 0;
    const ctx = createExtensionContext(['js/ui-utils.js'], {
      document: doc,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      navigator: {
        userAgent: 'node-test',
        clipboard: {
          writeText() {
            clipboardCalls++;
            return Promise.reject(new Error('Document is not focused'));
          }
        }
      }
    });

    const btn = createElementStub('button');
    btn.textContent = 'Copiar';

    ctx.copyWithFeedback('valor-secreto', btn);
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(execCalls, 1);
    assert.equal(clipboardCalls, 0);
    assert.equal(btn.textContent, 'Copiado!');
    timers.flushAll();
    assert.equal(btn.textContent, 'Copiar');
  });

  it('copyWithFeedback usa fallback navigator.clipboard quando execCommand falha e trata rejeicao sem erro', async () => {
    const timers = createTimerRegistry();
    const doc = createDocumentStub();
    doc.execCommand = () => false;

    const ctx = createExtensionContext(['js/ui-utils.js'], {
      document: doc,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      navigator: {
        userAgent: 'node-test',
        clipboard: {
          writeText() {
            return Promise.reject(new Error('Clipboard denied'));
          }
        }
      }
    });

    const btn = createElementStub('button');
    btn.textContent = 'Copiar';

    assert.doesNotThrow(() => ctx.copyWithFeedback('abc', btn));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(btn.textContent, 'Copiar');
  });
});

describe('field-browser.js (sem alert nativo e focusElementInPage idempotente)', () => {
  it('nao contem chamadas nativas a alert(', () => {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, 'js/field-browser.js'), 'utf8');
    assert.equal(/\balert\s*\(/.test(src), false);
  });

  it('focusElementInPage preserva label original e cancela timer anterior em cliques rapidos', async () => {
    const timers = createTimerRegistry();
    const fieldStatus = createElementStub('span', 'field-status');
    const doc = createDocumentStub({ elements: { 'field-status': fieldStatus } });

    const ctx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/field-browser.js'], {
      document: doc,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });
    ctx.buildFocusElementExpr = (name) => 'focus(' + name + ')';
    ctx.evalInPage = () => Promise.resolve({ ok: true, visible: true });
    ctx.formatErr = (e) => String(e);

    const btn = createElementStub('button');
    btn.classList.add('btn-icon-text');
    btn.innerHTML = '<svg></svg><span>Localizar</span>';

    ctx.focusElementInPage('campo_a', btn);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(btn.innerHTML, '<span>✓ Localizado no formulário</span>');
    assert.equal(btn.classList.contains('active'), true);
    const firstTimerId = Array.from(timers.active.keys())[0];

    // Segundo clique rapido antes do primeiro timer expirar
    ctx.focusElementInPage('campo_a', btn);
    assert.ok(timers.cleared.includes(firstTimerId));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(btn.innerHTML, '<span>✓ Localizado no formulário</span>');

    timers.flushAll();
    assert.equal(btn.innerHTML, '<svg></svg><span>Localizar</span>');
    assert.equal(btn.classList.contains('active'), false);
  });

  it('focusElementInPage reporta erro de forma inline sem alert(', async () => {
    const timers = createTimerRegistry();
    const fieldStatus = createElementStub('span', 'field-status');
    const doc = createDocumentStub({ elements: { 'field-status': fieldStatus } });

    const ctx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/field-browser.js'], {
      document: doc,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });
    ctx.buildFocusElementExpr = (name) => 'focus(' + name + ')';
    ctx.evalInPage = () => Promise.resolve({ ok: false, reason: 'Elemento não encontrado no DOM.' });
    ctx.formatErr = (e) => String(e);

    const btn = createElementStub('button');
    btn.innerHTML = '<span>Localizar</span>';

    ctx.focusElementInPage('campo_inexistente', btn);
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(btn.innerHTML, '<span>Localizar</span>');
    assert.ok(fieldStatus.innerHTML.includes('Elemento não encontrado no DOM.'));
    assert.equal(btn.classList.contains('danger'), true);
    timers.flushAll();
    assert.equal(btn.classList.contains('danger'), false);
  });
});

describe('widget-inspect.js (buildFocusWidgetExpr)', () => {
  it('restaura outline, outlineOffset e boxShadow originais apos dois disparos seguidos', () => {
    const extCtx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/widget-inspect.js']);
    const expr = extCtx.buildFocusWidgetExpr(0, 'meuWidget_12');

    const rootNode = createElementStub('div', 'meuWidget_12');
    rootNode.offsetParent = {};
    rootNode.style = {
      outline: '2px dashed blue',
      outlineOffset: '1px',
      boxShadow: 'none'
    };

    const timers = createTimerRegistry();
    const pageCtx = createPageContext({
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      document: {
        body: createElementStub('body'),
        getElementById(id) { return id === 'meuWidget_12' ? rootNode : null; },
        querySelectorAll() { return []; }
      }
    });

    const res1 = vm.runInContext(expr, pageCtx);
    assert.equal(res1.ok, true);
    assert.equal(rootNode.style.outline, '3px solid #016a71');
    assert.equal(rootNode.style.outlineOffset, '2px');
    const timersAfterFirst = Array.from(timers.active.keys());
    assert.ok(timersAfterFirst.length >= 1);

    // Segundo disparo rapido enquanto o destaque ainda esta ativo
    const res2 = vm.runInContext(expr, pageCtx);
    assert.equal(res2.ok, true);
    assert.equal(rootNode.style.outline, '3px solid #016a71');
    assert.ok(timers.cleared.length >= 1);

    // Ao expirar o timer vigente, deve restaurar os estilos originais e nao a cor de destaque
    timers.flushAll();
    assert.equal(rootNode.style.outline, '2px dashed blue');
    assert.equal(rootNode.style.outlineOffset, '1px');
    assert.equal(rootNode.style.boxShadow, 'none');
  });
});
