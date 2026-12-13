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

describe('Round 2 — Consultar Dataset (F1, F2, F13)', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('F1: #ds-confirm fica abaixo de #ds-name/#btn-ds-run e acima de #ds-more em panel.html', () => {
    const tabStart = panelHtml.indexOf('id="tab-dados"');
    const tabEnd = panelHtml.indexOf('id="tab-rede"');
    assert.ok(tabStart > 0 && tabEnd > tabStart);
    const dadosSlice = panelHtml.slice(tabStart, tabEnd);

    const runIdx = dadosSlice.indexOf('id="btn-ds-run"');
    const confirmIdx = dadosSlice.indexOf('id="ds-confirm"');
    const moreIdx = dadosSlice.indexOf('id="ds-more"');

    assert.ok(runIdx > 0, '#btn-ds-run presente');
    assert.ok(confirmIdx > runIdx, '#ds-confirm deve vir depois de #btn-ds-run');
    assert.ok(moreIdx > confirmIdx, '#ds-confirm deve vir antes de #ds-more');
  });

  it('F1: dsShowConfirm rola com scrollIntoView({ block: "nearest" }) e foca #btn-ds-confirm-cancel', () => {
    const confirmBox = createElementStub('div', 'ds-confirm');
    confirmBox.hidden = true;
    const cancelBtn = createElementStub('button', 'btn-ds-confirm-cancel');
    const runConfirmBtn = createElementStub('button', 'btn-ds-confirm-run');

    let scrolledOpts = null;
    let cancelFocused = false;
    confirmBox.scrollIntoView = (opts) => { scrolledOpts = opts; };
    cancelBtn.focus = () => { cancelFocused = true; };

    const doc = createDocumentStub({
      autoCreateIds: ['ds-name', 'ds-name-ac', 'btn-ds-clear', 'btn-ds-run', 'btn-ds-copy', 'ds-status', 'ds-result', 'ds-constraints'],
      elements: {
        'ds-confirm': confirmBox,
        'btn-ds-confirm-cancel': cancelBtn,
        'btn-ds-confirm-run': runConfirmBtn
      }
    });
    doc.getElementById('ds-name').value = 'dsSalvaDados';

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
      { document: doc }
    );

    ctx.dsRunQuery();
    assert.equal(confirmBox.hidden, false);
    assert.match(confirmBox.innerHTML, /btn-ds-confirm-cancel/);
    assert.equal(scrolledOpts && scrolledOpts.block, 'nearest');
    assert.equal(cancelFocused, true);
  });

  it('F2: #tab-dados tem unico scroll container e <section> usa flex: 0 1 auto quando #ds-result esta vazio', () => {
    assert.match(panelCss, /#tab-dados:not\(\[hidden\]\)\s*\{[^}]*overflow-y:\s*auto/);
    assert.doesNotMatch(panelCss, /#tab-dados:not\(\[hidden\]\)\s*>\s*section\s*\{[^}]*overflow-y:\s*auto/);
    assert.match(panelCss, /#tab-dados:not\(\[hidden\]\)\s*>\s*section\s*\{[^}]*flex:\s*0 1 auto;/);
    assert.match(panelCss, /#tab-dados:not\(\[hidden\]\)\s*>\s*section:has\(#ds-result:not\(:empty\)\)\s*\{[^}]*flex:\s*1;/);
    assert.match(panelCss, /#tab-dados\s+#ds-result\.out:empty\s*\{\s*display:\s*none;\s*\}/);
  });

  it('F13: css/panel.css aplica .dg-cell com truncamento 220px e regras .dg-* em #tab-dados', () => {
    assert.match(panelCss, /\.dg-cell\s*\{[^}]*max-width:\s*220px;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/);
    assert.match(panelCss, /#tab-dados\s+\.dg-grid-wrap\s*\{/);
    assert.match(panelCss, /#tab-dados\s+\.dg-scroll-pane\s*\{/);
    assert.match(panelCss, /#tab-dados\s+\.dg-inspector\s*\{/);
  });

  it('F13: dsRenderResult usa .dg-table com coluna #, inspetor somente leitura, copia e preserva #ds-opt-mask', () => {
    const resultBox = createElementStub('div', 'ds-result');
    const maskOpt = createElementStub('input', 'ds-opt-mask');
    maskOpt.checked = true;
    const copyBtn = createElementStub('button', 'btn-ds-copy');

    let copiedText = '';
    const doc = createDocumentStub({
      autoCreateIds: ['ds-name', 'ds-name-ac', 'btn-ds-clear', 'btn-ds-run', 'ds-status', 'ds-confirm', 'ds-constraints'],
      elements: {
        'ds-result': resultBox,
        'ds-opt-mask': maskOpt,
        'btn-ds-copy': copyBtn
      }
    });
    doc.execCommand = (cmd) => {
      if (cmd === 'copy') {
        const lastChild = doc.body.children[doc.body.children.length - 1];
        if (lastChild) { copiedText = lastChild.value; }
        return true;
      }
      return false;
    };

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
      { document: doc }
    );

    const longNote = 'Texto muito longo '.repeat(25) + 'FIM_INTEGRAL';
    const job = {
      status: 'ok',
      columns: ['nome', 'cpf', 'observacao'],
      rows: [
        ['Maria', '123.456.789-00', longNote],
        ['Joao', '98765432100', 'Curto']
      ],
      rowCount: 2,
      truncated: false
    };
    const spec = { name: 'colleague' };

    ctx.dsRenderResult(job, spec);

    assert.equal(copyBtn.disabled, false);
    assert.match(resultBox.innerHTML, /<div class="dg-grid-wrap" data-ds-grid>/);
    assert.match(resultBox.innerHTML, /<table class="dg-table" role="grid"/);
    assert.match(resultBox.innerHTML, /<th scope="col" class="dg-th-idx">#<\/th>/);
    assert.match(resultBox.innerHTML, /<th scope="row" class="dg-td-idx" title="Linha 1">1<\/th>/);
    assert.match(resultBox.innerHTML, /<th scope="row" class="dg-td-idx" title="Linha 2">2<\/th>/);
    // Sem botoes extras por linha na coluna # (nao cria dezenas de paradas Tab)
    assert.doesNotMatch(resultBox.innerHTML, /dg-copy-row-btn/);
    // Primeira celula inicia selecionada com tabindex="0" e demais com "-1"
    assert.match(resultBox.innerHTML, /class="dg-cell selected"[^>]*aria-selected="true"[^>]*tabindex="0"[^>]*data-ds-row="0"[^>]*data-ds-col="0"/);
    assert.match(resultBox.innerHTML, /class="dg-cell"[^>]*aria-selected="false"[^>]*tabindex="-1"[^>]*data-ds-row="0"[^>]*data-ds-col="2"/);
    // Inspetor somente leitura e mascaramento ativo
    assert.match(resultBox.innerHTML, /<div class="dg-inspector">/);
    assert.match(resultBox.innerHTML, /Linha 1 · <code>nome<\/code>/);
    assert.match(resultBox.innerHTML, /<textarea class="dg-inspector-textarea" id="ds-inspector-val" readonly/);
    assert.match(resultBox.innerHTML, /data-ds-copy-cell[^>]*>Copiar<\/button>/);
    assert.match(resultBox.innerHTML, /\*\*\*/);
    assert.doesNotMatch(resultBox.innerHTML, /123\.456\.789-00/);

    // Selecao da celula (0, 2) exibe o valor longo integral no inspetor e copia sem truncamento
    const cell02 = createElementStub('td');
    cell02.setAttribute('data-ds-row', '0');
    cell02.setAttribute('data-ds-col', '2');
    const inspectorStub = createElementStub('div');
    const gridWrapStub = createElementStub('div');
    const cell00 = createElementStub('td');
    gridWrapStub.querySelectorAll = (sel) => (sel === '.dg-cell' ? [cell00, cell02] : []);
    gridWrapStub.querySelector = (sel) => (sel === '.dg-inspector' ? inspectorStub : null);
    cell02.closest = (sel) => (sel === '.dg-grid-wrap' ? gridWrapStub : null);

    ctx.dsSelectCell(cell02);
    assert.equal(cell02.classList.contains('selected'), true);
    assert.equal(cell02.getAttribute('aria-selected'), 'true');
    assert.equal(cell02.getAttribute('tabindex'), '0');
    assert.equal(cell00.getAttribute('tabindex'), '-1');
    assert.match(inspectorStub.innerHTML, /Linha 1 · <code>observacao<\/code>/);
    assert.ok(inspectorStub.innerHTML.includes(longNote), 'inspetor deve exibir valor completo sem truncamento');

    // Botao "Copiar" do inspetor copia o valor completo da celula selecionada
    const copyCellBtn = createElementStub('button');
    ctx.dsCopySelectedCell(copyCellBtn);
    assert.equal(copiedText, longNote);
    assert.equal(copyCellBtn.classList.contains('copied'), true);

    // Selecao da celula (0, 1) (cpf mascarado) e toggle de #ds-opt-mask preserva selecao
    const cell01 = createElementStub('td');
    cell01.setAttribute('data-ds-row', '0');
    cell01.setAttribute('data-ds-col', '1');
    cell01.closest = (sel) => (sel === '.dg-grid-wrap' ? gridWrapStub : null);
    ctx.dsSelectCell(cell01);
    assert.match(inspectorStub.innerHTML, />(\*\*\*)<\/textarea>/);

    maskOpt.checked = false;
    maskOpt.dispatchEvent({ type: 'change' });
    assert.match(resultBox.innerHTML, /Linha 1 · <code>cpf<\/code>/);
    assert.match(resultBox.innerHTML, />123\.456\.789-00<\/textarea>/);
    assert.equal(ctx.dsLastPayload.rows[0][1], '123.456.789-00');

    // "Copiar linha" respeita payload atual e gera JSON valido
    const copyRowBtn = createElementStub('button');
    ctx.dsCopyRow(0, copyRowBtn);
    const parsedRow = JSON.parse(copiedText);
    assert.equal(parsedRow.nome, 'Maria');
    assert.equal(parsedRow.cpf, '123.456.789-00');
    assert.equal(parsedRow.observacao, longNote);
  });

  it('F13: navegacao por teclado na grade (#ds-result) move selecao e foco com ArrowRight/ArrowDown/Home/End', () => {
    const resultBox = createElementStub('div', 'ds-result');
    const maskOpt = createElementStub('input', 'ds-opt-mask');
    maskOpt.checked = false;

    const doc = createDocumentStub({
      autoCreateIds: ['ds-name', 'ds-name-ac', 'btn-ds-clear', 'btn-ds-run', 'btn-ds-copy', 'ds-status', 'ds-confirm', 'ds-constraints'],
      elements: {
        'ds-result': resultBox,
        'ds-opt-mask': maskOpt
      }
    });

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
      { document: doc }
    );

    ctx.dsRenderResult(
      { status: 'ok', columns: ['a', 'b'], rows: [['1', '2'], ['3', '4']], rowCount: 2, truncated: false },
      { name: 'dsTest' }
    );

    const tbody = createElementStub('tbody');
    const tr0 = createElementStub('tr');
    const tr1 = createElementStub('tr');
    const inspector = createElementStub('div');
    const gridWrap = createElementStub('div');

    const makeCell = (r, c, tr) => {
      const td = createElementStub('td');
      td.classList.add('dg-cell');
      td.setAttribute('data-ds-row', String(r));
      td.setAttribute('data-ds-col', String(c));
      td.parentElement = tr;
      td.closest = (sel) => {
        if (sel === '.dg-cell[data-ds-row][data-ds-col]') { return td; }
        if (sel === 'tr') { return tr; }
        if (sel === '.dg-grid-wrap') { return gridWrap; }
        return null;
      };
      td.focusedCount = 0;
      td.focus = () => { td.focusedCount++; };
      return td;
    };

    const c00 = makeCell(0, 0, tr0);
    const c01 = makeCell(0, 1, tr0);
    const c10 = makeCell(1, 0, tr1);
    const c11 = makeCell(1, 1, tr1);

    tr0.parentElement = tbody;
    tr1.parentElement = tbody;
    tr0.querySelectorAll = (sel) => (sel === '.dg-cell' ? [c00, c01] : []);
    tr1.querySelectorAll = (sel) => (sel === '.dg-cell' ? [c10, c11] : []);
    tbody.querySelectorAll = (sel) => (sel === 'tr' ? [tr0, tr1] : []);
    gridWrap.querySelectorAll = (sel) => (sel === '.dg-cell' ? [c00, c01, c10, c11] : []);
    gridWrap.querySelector = (sel) => (sel === '.dg-inspector' ? inspector : null);

    let prevented = 0;
    resultBox.dispatchEvent({
      type: 'keydown',
      key: 'ArrowRight',
      target: c00,
      preventDefault() { prevented++; }
    });
    assert.equal(prevented, 1);
    assert.equal(c01.classList.contains('selected'), true);
    assert.equal(c01.focusedCount, 1);
    assert.match(inspector.innerHTML, /Linha 1 · <code>b<\/code>/);

    resultBox.dispatchEvent({
      type: 'keydown',
      key: 'ArrowDown',
      target: c01,
      preventDefault() { prevented++; }
    });
    assert.equal(prevented, 2);
    assert.equal(c11.classList.contains('selected'), true);
    assert.equal(c11.focusedCount, 1);
    assert.match(inspector.innerHTML, /Linha 2 · <code>b<\/code>/);
    assert.match(inspector.innerHTML, />4<\/textarea>/);

    resultBox.dispatchEvent({
      type: 'keydown',
      key: 'Home',
      ctrlKey: true,
      target: c11,
      preventDefault() { prevented++; }
    });
    assert.equal(prevented, 3);
    assert.equal(c00.classList.contains('selected'), true);
    assert.equal(c00.focusedCount, 1);
  });
});
