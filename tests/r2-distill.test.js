'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  ROOT_DIR,
  createDocumentStub,
  createElementStub,
  createExtensionContext
} = require('./helpers');

function makeStorageStub() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); }
  };
}

describe('Round 2 — Fluxo e Densidade (F4, F5, F9)', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('F4: #tab-dump posiciona acoes + #dump-opt-mask + #dump-json no topo, recolhe opcoes em <details class="dump-more"> e preserva IDs e aviso de logs', () => {
    const tabStart = panelHtml.indexOf('id="tab-dump"');
    assert.ok(tabStart > 0);
    const dumpSlice = panelHtml.slice(tabStart);

    const btnDumpIdx = dumpSlice.indexOf('id="btn-dump"');
    const btnCopyIdx = dumpSlice.indexOf('id="btn-copy-dump"');
    const maskIdx = dumpSlice.indexOf('id="dump-opt-mask"');
    const statusIdx = dumpSlice.indexOf('id="dump-status"');
    const textareaIdx = dumpSlice.indexOf('id="dump-json"');
    const detailsIdx = dumpSlice.indexOf('<details class="dump-more">');

    assert.ok(btnDumpIdx > 0 && btnCopyIdx > btnDumpIdx);
    assert.ok(maskIdx > btnCopyIdx && statusIdx > maskIdx);
    assert.ok(textareaIdx > statusIdx, '#dump-json deve ficar logo abaixo da barra de acoes no topo');
    assert.ok(detailsIdx > textareaIdx, '<details class="dump-more"> recolhido abaixo de #dump-json');
    assert.doesNotMatch(dumpSlice, /<details class="dump-more"[^>]*\bopen\b/);

    const expectedIds = [
      'dump-opt-fields',
      'dump-opt-context',
      'dump-opt-logs',
      'dump-opt-datasets',
      'dump-opt-rest',
      'dump-opt-responses',
      'dump-opt-noise',
      'dump-opt-compact',
      'dump-opt-mask'
    ];
    for (const id of expectedIds) {
      assert.match(dumpSlice, new RegExp(`id="${id}"`), `Checkbox #${id} preservada`);
    }

    // Nota clara junto a #dump-opt-logs sobre console.* e necessidade de recarregar
    assert.match(
      dumpSlice,
      /id="dump-opt-logs"[\s\S]{0,400}console\.\*[\s\S]{0,200}recarregar a página/i
    );

    // readDumpOptions + applyAndBindPanelPrefs continuam funcionando com todos os IDs
    const storage = makeStorageStub();
    storage.setItem('fluig_devtools_prefs_v1', JSON.stringify({
      'dump-opt-compact': true,
      'dump-opt-mask': false,
      'dump-opt-logs': true
    }));
    const doc = createDocumentStub({ autoCreateIds: expectedIds });
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dump-network.js', 'js/dump.js'],
      { document: doc, localStorage: storage }
    );
    ctx.applyAndBindPanelPrefs();
    const opts = ctx.readDumpOptions();
    assert.equal(opts.compact, true);
    assert.equal(opts.mask, false);
    assert.equal(opts.logs, true);
  });

  it('F5: #read-field filtra #field-browser-body sem abrir #read-field-ac ao digitar e abre sob demanda (ArrowDown ou botao)', async () => {
    assert.match(panelHtml, /id="btn-read-ac-toggle"[^>]*aria-label="Sugestões de campos"[^>]*aria-expanded="false"[^>]*aria-controls="read-field-ac"/);

    const readInput = createElementStub('input', 'read-field');
    const toggleBtn = createElementStub('button', 'btn-read-ac-toggle');
    const acBox = createElementStub('div', 'read-field-ac');
    const browserBody = createElementStub('div', 'field-browser-body');
    browserBody.contains = () => false;

    const doc = createDocumentStub({
      autoCreateIds: [
        'btn-read', 'read-output', 'btn-browser-reload',
        'tab-btn-processo', 'tab-btn-formulario', 'tab-btn-rede', 'tab-btn-dump'
      ],
      elements: {
        'read-field': readInput,
        'btn-read-ac-toggle': toggleBtn,
        'read-field-ac': acBox,
        'field-browser-body': browserBody
      }
    });
    doc.activeElement = readInput;

    const readCalls = [];
    let indexCalls = 0;
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/autocomplete.js', 'js/field-browser.js', 'js/wiring-read.js', 'js/wiring-browser.js'],
      {
        document: doc,
        globals: {
          readField(overrideName) {
            readCalls.push(typeof overrideName === 'string' ? overrideName : readInput.value);
          }
        }
      }
    );
    ctx.browserFields = [
      { logical: 'nome_cliente', name: 'nome_cliente', value: 'ACME', type: 'text' },
      { logical: 'codigo_produto', name: 'codigo_produto', value: 'P01', type: 'text' }
    ];
    ctx.browserRows = [];
    ctx.buildFieldIndexExpr = () => 'idx';
    ctx.evalInPage = () => {
      indexCalls++;
      return Promise.resolve({
        fields: ctx.browserFields,
        rows: []
      });
    };

    // 1. Digitar filtra #field-browser-body em tempo real sem abrir #read-field-ac
    readInput.value = 'nome';
    readInput.dispatchEvent({ type: 'input' });
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(indexCalls, 0, 'nao deve varrer indice nem abrir dropdown ao digitar');
    assert.notEqual(acBox.style.display, 'block');
    assert.equal(readInput.getAttribute('aria-expanded'), null);
    assert.match(browserBody.innerHTML, /nome_cliente/);
    assert.doesNotMatch(browserBody.innerHTML, /codigo_produto/);

    // 2. Enter direto le o campo digitado mesmo sem abrir sugestoes
    readInput.dispatchEvent({
      type: 'keydown',
      key: 'Enter',
      defaultPrevented: false,
      preventDefault() {},
      stopImmediatePropagation() {}
    });
    assert.deepEqual(readCalls, ['nome']);

    // 3. ArrowDown abre #read-field-ac sob demanda
    readInput.dispatchEvent({
      type: 'keydown',
      key: 'ArrowDown',
      preventDefault() {}
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(indexCalls, 1);
    assert.equal(acBox.style.display, 'block');
    assert.equal(readInput.getAttribute('aria-expanded'), 'true');
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
    assert.match(acBox.innerHTML, /nome_cliente/);

    // 4. Esc fecha e digitacao subsequente continua nao reabrindo sozinha
    readInput.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {}
    });
    assert.equal(acBox.style.display, 'none');
    assert.equal(readInput.getAttribute('aria-expanded'), 'false');
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');

    readInput.value = 'cod';
    readInput.dispatchEvent({ type: 'input' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(acBox.style.display, 'none');

    // 5. Clique no botao toggle abre e segundo clique fecha
    let mdPrevented = false;
    toggleBtn.dispatchEvent({ type: 'mousedown', preventDefault() { mdPrevented = true; } });
    assert.equal(mdPrevented, true);
    toggleBtn.dispatchEvent({ type: 'click' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(acBox.style.display, 'block');
    assert.match(acBox.innerHTML, /codigo_produto/);

    toggleBtn.dispatchEvent({ type: 'click' });
    assert.equal(acBox.style.display, 'none');
  });

  it('F5: attachAutocomplete mantem openOnInput: true por padrao e #ds-name preserva abertura no focus e input', async () => {
    const genericInput = createElementStub('input', 'g-in');
    const genericBox = createElementStub('div', 'g-ac');
    const doc = createDocumentStub({
      elements: { 'g-in': genericInput, 'g-ac': genericBox }
    });
    doc.activeElement = genericInput;

    const acCtx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/autocomplete.js'],
      { document: doc }
    );
    acCtx.buildFieldIndexExpr = () => 'idx';
    acCtx.evalInPage = () => Promise.resolve({
      fields: [{ logical: 'campo_a', value: '1', type: 'text' }],
      rows: []
    });
    acCtx.attachAutocomplete('g-in', 'g-ac');
    genericInput.value = 'campo';
    genericInput.dispatchEvent({ type: 'input' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(genericBox.style.display, 'block');

    // #ds-name continua abrindo no focus e no input
    const dsName = createElementStub('input', 'ds-name');
    const dsBox = createElementStub('div', 'ds-name-ac');
    const dsClear = createElementStub('button', 'btn-ds-clear');
    const dsDoc = createDocumentStub({
      autoCreateIds: ['btn-ds-run', 'btn-ds-copy', 'ds-status', 'ds-result', 'ds-confirm', 'ds-constraints'],
      elements: {
        'ds-name': dsName,
        'ds-name-ac': dsBox,
        'btn-ds-clear': dsClear
      }
    });
    const dsCtx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
      { document: dsDoc }
    );
    dsCtx.attachDatasetAutocomplete('ds-name', 'ds-name-ac', 'btn-ds-clear');
    dsName.dispatchEvent({ type: 'focus' });
    assert.equal(dsBox.style.display, 'block');
    dsBox.style.display = 'none';
    dsName.value = 'colleague';
    dsName.dispatchEvent({ type: 'input' });
    assert.equal(dsBox.style.display, 'block');
  });

  it('F9: botoes em .match-editor-acts e .dg-inspector-acts tem min-height >= 28px, DataGrid usa "Reler" e botao Copiar funcional', () => {
    const matchRule = panelCss.match(/\.match-editor-acts\s+button\s*\{([^}]*)\}/);
    const dgRule = panelCss.match(/\.dg-inspector-acts\s+button\s*\{([^}]*)\}/);
    assert.ok(matchRule && dgRule);

    const checkMinHeight = (ruleBody, label) => {
      const m = ruleBody.match(/min-height:\s*(\d+)px/);
      assert.ok(m, `${label} deve definir min-height em px`);
      const px = Number(m[1]);
      assert.ok(px >= 28 && px <= 32, `${label} min-height ${px}px fora de 28-32px`);
    };
    checkMinHeight(matchRule[1], '.match-editor-acts button');
    checkMinHeight(dgRule[1], '.dg-inspector-acts button');

    let copiedText = '';
    const ta = createElementStub('textarea', 'dg-val-tb_itens');
    ta.value = 'Valor completo da célula';
    const copyBtn = createElementStub('button');
    copyBtn.textContent = 'Copiar';
    copyBtn.setAttribute('data-dg-copy-val', 'tb_itens');
    copyBtn.closest = (sel) => (sel === '[data-dg-copy-val]' ? copyBtn : null);

    const docListeners = new Map();
    const doc = createDocumentStub({
      autoCreateIds: [
        'btn-dump', 'btn-copy-dump', 'btn-read-history',
        'dump-opt-datasets', 'dump-opt-rest', 'dump-opt-responses', 'dump-opt-noise', 'dump-opt-logs',
        'net-monitor-list', 'net-monitor-inspector', 'net-monitor-status', 'tab-btn-rede'
      ],
      elements: {
        'dg-val-tb_itens': ta
      }
    });
    const origAdd = doc.addEventListener.bind(doc);
    doc.addEventListener = (type, fn) => {
      if (!docListeners.has(type)) { docListeners.set(type, []); }
      docListeners.get(type).push(fn);
      origAdd(type, fn);
    };
    doc.dispatchEvent = (ev) => {
      for (const fn of (docListeners.get(ev.type) || [])) { fn(ev); }
    };
    doc.execCommand = (cmd) => {
      if (cmd === 'copy') {
        const lastChild = doc.body.children[doc.body.children.length - 1];
        if (lastChild) { copiedText = lastChild.value; }
        return true;
      }
      return false;
    };

    const ctx = createExtensionContext(
      [
        'js/bridge.js',
        'js/ui-utils.js',
        'js/textarea-history.js',
        'js/dump-sanitize.js',
        'js/dump-network.js',
        'js/network-monitor.js',
        'js/dump.js',
        'js/field-browser.js',
        'js/solicitacao.js',
        'js/form-events.js',
        'js/main.js'
      ],
      {
        document: doc,
        chrome: {},
        globals: {
          invalidateFieldIndex() {},
          loadSolicitacao() {},
          loadFieldBrowser() {}
        }
      }
    );

    const html = ctx.renderDgInspectorHtml('tb_itens', {
      rowIdx: '1',
      colName: 'item',
      rawName: 'item___1',
      value: 'Valor completo da célula',
      visible: true,
      zoom: null
    });

    assert.match(html, /data-dg-reload-cell="tb_itens"[^>]*>Reler<\/button>/);
    assert.doesNotMatch(html, /data-dg-reload-cell="tb_itens"[^>]*>Ler<\/button>/);
    assert.match(html, /data-dg-copy-val="tb_itens"[^>]*>Copiar<\/button>/);
    assert.match(html, /data-focus-elem="item___1"/);

    const actsMatch = html.match(/<div class="dg-inspector-acts">([\s\S]*?)<\/div>/);
    assert.ok(actsMatch);
    const btnCount = (actsMatch[1].match(/<button\b/g) || []).length;
    assert.equal(btnCount <= 4, true, `Esperado <= 4 acoes principais, encontrado ${btnCount}`);

    // Clique em [data-dg-copy-val="tb_itens"] aciona handler de main.js + copyWithFeedback
    doc.dispatchEvent({ type: 'click', target: copyBtn, preventDefault() {} });
    assert.equal(copiedText, 'Valor completo da célula');
    assert.equal(copyBtn.classList.contains('copied'), true);
    assert.equal(copyBtn.textContent, 'Copiado!');
  });
});
