'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  ROOT_DIR,
  createDocumentStub,
  createElementStub,
  createExtensionContext,
  createChromeStub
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

describe('HTML/CSS contracts (F4, F10, F16, F19)', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('F4: panel.html define estado inicial de verificacao nos containers assincronos', () => {
    assert.match(panelHtml, /id="solicitacao-output"[^>]*>[\s\S]*Verificando contexto da página…/);
    assert.match(panelHtml, /id="field-browser-body"[^>]*>[\s\S]*Verificando contexto da página…/);
    assert.match(panelHtml, /id="widget-list"[^>]*>[\s\S]*Verificando contexto da página…/);
  });

  it('F10 e F19: panel.html inicia botoes de copia com disabled e net-monitor-status com aria-live', () => {
    assert.match(panelHtml, /<button[^>]*id="btn-ds-copy"[^>]*\bdisabled\b/);
    assert.match(panelHtml, /<button[^>]*id="btn-copy-dump"[^>]*\bdisabled\b/);
    assert.match(panelHtml, /id="net-monitor-status"[^>]*\baria-live="polite"/);
  });

  it('F10 e F16: panel.css estiliza button:disabled e variante button.btn-warn com tokens --warn', () => {
    assert.match(panelCss, /button:disabled\s*\{[^}]*opacity:\s*0\.45;[^}]*cursor:\s*not-allowed;[^}]*pointer-events:\s*none;/);
    assert.match(panelCss, /button\.btn-warn\s*\{[^}]*color:\s*var\(--warn\);[^}]*background:\s*var\(--warn-bg\);[^}]*border-color:\s*var\(--warn-line\);/);
  });
});

describe('F1 e F5: boot sem chrome.devtools e estados fora do Fluig', () => {
  it('main.js inicia sem chrome.devtools rodando preferencias, dump options e exibindo contexto fora do DevTools', () => {
    const storage = makeStorageStub();
    storage.setItem('fluig_devtools_prefs_v1', JSON.stringify({ 'ds-limit': 120, 'dump-opt-rest': true }));

    const doc = createDocumentStub({
      autoCreateIds: [
        'btn-dump',
        'btn-copy-dump',
        'btn-read-history',
        'dump-opt-datasets',
        'dump-opt-rest',
        'dump-opt-responses',
        'dump-opt-noise',
        'dump-opt-logs',
        'dump-json',
        'dump-status',
        'ds-limit',
        'ds-status',
        'solicitacao-status',
        'solicitacao-output',
        'field-status',
        'field-browser-body',
        'widget-status',
        'widget-page',
        'widget-list',
        'net-monitor-list',
        'net-monitor-inspector',
        'net-monitor-status',
        'tab-btn-rede'
      ]
    });
    const dsLimitEl = doc.getElementById('ds-limit');
    dsLimitEl.value = '50';
    const optDatasets = doc.getElementById('dump-opt-datasets');
    optDatasets.checked = false;
    const optRest = doc.getElementById('dump-opt-rest');
    optRest.checked = false;

    const ctx = createExtensionContext(
      [
        'js/bridge.js',
        'js/ui-utils.js',
        'js/textarea-history.js',
        'js/dump-sanitize.js',
        'js/dump-network.js',
        'js/network-monitor.js',
        'js/dump.js',
        'js/dataset-inspect.js',
        'js/solicitacao.js',
        'js/form-events.js',
        'js/main.js'
      ],
      {
        document: doc,
        localStorage: storage,
        chrome: {},
        globals: {
          invalidateFieldIndex() {},
          loadSolicitacao() {},
          loadFieldBrowser() {}
        }
      }
    );

    assert.equal(ctx.pageIsFluig, false);
    assert.equal(dsLimitEl.value, '120');
    assert.equal(optRest.checked, true);
    assert.equal(doc.getElementById('dump-opt-responses').disabled, false);
    assert.equal(doc.getElementById('dump-opt-noise').disabled, false);
    assert.equal(doc.getElementById('btn-copy-dump').disabled, true);
    assert.match(doc.getElementById('solicitacao-output').innerHTML, /fora do Chrome DevTools/i);
    assert.match(doc.getElementById('field-browser-body').innerHTML, /fora do Chrome DevTools/i);
    assert.match(doc.getElementById('widget-list').innerHTML, /fora do Chrome DevTools/i);
    assert.match(doc.getElementById('net-monitor-status').textContent, /pausada fora do DevTools/i);
    assert.match(doc.getElementById('dump-status').innerHTML, /pausados fora do DevTools/i);
  });

  it('showNonFluigState dentro do DevTools atualiza #net-monitor-status e #dump-status como pausados fora do Fluig', () => {
    const doc = createDocumentStub({
      autoCreateIds: [
        'btn-dump',
        'btn-copy-dump',
        'btn-read-history',
        'dump-opt-datasets',
        'dump-opt-rest',
        'dump-opt-responses',
        'dump-opt-noise',
        'dump-opt-logs',
        'dump-json',
        'dump-status',
        'solicitacao-output',
        'field-browser-body',
        'widget-list',
        'net-monitor-list',
        'net-monitor-inspector',
        'net-monitor-status',
        'tab-btn-rede'
      ]
    });
    const chrome = createChromeStub();
    const ctx = createExtensionContext(
      [
        'js/bridge.js',
        'js/ui-utils.js',
        'js/textarea-history.js',
        'js/dump-sanitize.js',
        'js/dump-network.js',
        'js/network-monitor.js',
        'js/dump.js',
        'js/solicitacao.js',
        'js/form-events.js',
        'js/main.js'
      ],
      {
        document: doc,
        chrome,
        globals: {
          invalidateFieldIndex() {},
          loadSolicitacao() {},
          loadFieldBrowser() {}
        }
      }
    );

    ctx.showNonFluigState();
    assert.match(doc.getElementById('net-monitor-status').textContent, /pausada fora do Fluig/i);
    assert.match(doc.getElementById('dump-status').innerHTML, /pausados fora do Fluig/i);
  });
});

describe('F10 e F11: botoes de copia disabled e estado ocupado em Dataset, Dump e Ler', () => {
  it('dataset-inspect.js sincroniza disabled em #btn-ds-copy e estado ocupado em #btn-ds-run', async () => {
    const doc = createDocumentStub({
      autoCreateIds: [
        'ds-name',
        'ds-name-ac',
        'btn-ds-clear',
        'btn-ds-run',
        'btn-ds-copy',
        'ds-status',
        'ds-result',
        'ds-confirm',
        'ds-constraints',
        'ds-limit'
      ]
    });
    const runBtn = doc.getElementById('btn-ds-run');
    runBtn.textContent = 'Consultar';
    const copyBtn = doc.getElementById('btn-ds-copy');
    const nameInput = doc.getElementById('ds-name');
    nameInput.value = 'colleague';

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
      { document: doc }
    );

    assert.equal(copyBtn.disabled, true);

    let resolveStart;
    ctx.evalInPage = () => new Promise((resolve) => { resolveStart = resolve; });

    ctx.dsRunQuery();
    assert.equal(runBtn.disabled, true);
    assert.equal(runBtn.getAttribute('aria-busy'), 'true');
    assert.equal(runBtn.textContent, 'Consultando…');
    assert.equal(copyBtn.disabled, true);

    // Simula erro no start para verificar restauracao
    resolveStart({ ok: false, message: 'DatasetFactory ausente' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(runBtn.disabled, false);
    assert.equal(runBtn.getAttribute('aria-busy'), null);
    assert.equal(runBtn.textContent, 'Consultar');
    assert.equal(copyBtn.disabled, true);

    // Simula consulta bem-sucedida
    let callCount = 0;
    ctx.evalInPage = () => {
      callCount++;
      if (callCount === 1) { return Promise.resolve({ ok: true, id: 'q-1' }); }
      return Promise.resolve({ status: 'ok', columns: ['colleagueId'], rows: [['u1']], rowCount: 1, truncated: false });
    };
    ctx.dsRunQuery();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(runBtn.disabled, false);
    assert.equal(runBtn.textContent, 'Consultar');
    assert.equal(copyBtn.disabled, false);
  });

  it('dump.js gerencia disabled em #btn-copy-dump e ocupado em #btn-dump', async () => {
    const doc = createDocumentStub({
      autoCreateIds: [
        'btn-dump',
        'btn-copy-dump',
        'dump-status',
        'dump-json',
        'dump-opt-fields',
        'dump-opt-logs',
        'dump-opt-context',
        'dump-opt-datasets',
        'dump-opt-rest',
        'dump-opt-responses',
        'dump-opt-noise',
        'dump-opt-compact',
        'dump-opt-mask'
      ]
    });
    const dumpBtn = doc.getElementById('btn-dump');
    dumpBtn.textContent = 'Gerar dump JSON';
    const copyBtn = doc.getElementById('btn-copy-dump');
    doc.getElementById('dump-opt-fields').checked = true;

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dump-network.js', 'js/dump.js'],
      { document: doc }
    );
    ctx.syncDumpCopyBtn();
    assert.equal(copyBtn.disabled, true);

    let resolveEval;
    ctx.evalInPage = () => new Promise((resolve) => { resolveEval = resolve; });

    ctx.dumpFields();
    assert.equal(dumpBtn.disabled, true);
    assert.equal(dumpBtn.getAttribute('aria-busy'), 'true');
    assert.equal(dumpBtn.textContent, 'Gerando…');

    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(typeof resolveEval, 'function');
    resolveEval({ entries: [{ raw: 'nome', name: 'nome', value: 'Ana', disabled: false }], logs: [], framesScanned: 1 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(dumpBtn.disabled, false);
    assert.equal(dumpBtn.getAttribute('aria-busy'), null);
    assert.equal(dumpBtn.textContent, 'Gerar dump JSON');
    assert.equal(copyBtn.disabled, false);
  });

  it('read.js aplica estado ocupado em #btn-read e classe .btn-warn em Aplicar so na tela', async () => {
    const doc = createDocumentStub({
      autoCreateIds: ['read-field', 'btn-read', 'read-output']
    });
    const readInput = doc.getElementById('read-field');
    readInput.value = 'nome';
    const readBtn = doc.getElementById('btn-read');
    readBtn.textContent = 'Ler';

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/page-find.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/read.js'],
      {
        document: doc,
        globals: {
          recordRead() {}
        }
      }
    );

    let resolveFind;
    ctx.evalInPage = () => new Promise((resolve) => { resolveFind = resolve; });
    ctx.readField();

    assert.equal(readBtn.disabled, true);
    assert.equal(readBtn.getAttribute('aria-busy'), 'true');
    assert.equal(readBtn.textContent, 'Lendo…');

    resolveFind({
      typed: 'nome',
      base: 'nome',
      framesScanned: 1,
      matches: [{ name: 'nome', value: 'Ana', visible: true }]
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(readBtn.disabled, false);
    assert.equal(readBtn.getAttribute('aria-busy'), null);
    assert.equal(readBtn.textContent, 'Ler');
    assert.match(doc.getElementById('read-output').innerHTML, /class="btn-warn"[^>]*data-match-apply-dom=/);
  });
});

describe('F16 e F17: inspetor DataGrid (.btn-warn, <=4 acoes, dirty e rascunho por celula)', () => {
  it('renderDgInspectorHtml usa .btn-warn, <=4 acoes principais e badge "não aplicado"', () => {
    const ctx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/field-browser.js']);
    const html = ctx.renderDgInspectorHtml('tb_itens', {
      rowIdx: '1',
      colName: 'item',
      rawName: 'item___1',
      value: 'Parafuso',
      visible: true,
      zoom: null
    });

    assert.match(html, /class="btn-warn"[^>]*data-dg-apply-dom="tb_itens"/);
    assert.match(html, /id="dg-dirty-tb_itens"[^>]*hidden>não aplicado</);
    assert.equal(/data-dg-copy-val/.test(html), false);
    assert.equal(/data-copy-row/.test(html), false);
    assert.match(html, /data-copy="item___1"/);

    const actsMatch = html.match(/<div class="dg-inspector-acts">([\s\S]*?)<\/div>/);
    assert.ok(actsMatch);
    const btnCount = (actsMatch[1].match(/<button\b/g) || []).length;
    assert.equal(btnCount <= 4, true, `Esperado <= 4 acoes principais, encontrado ${btnCount}`);
  });

  it('preserva rascunho por celula ao trocar selecao, sincroniza "não aplicado" e limpa ao aplicar/reverter', () => {
    const body = createElementStub('div', 'field-browser-body');
    const gridWrap = createElementStub('div');
    gridWrap.setAttribute('data-dg-table', 'tb_itens');
    const inspector = createElementStub('div');
    const dirtyBadge = createElementStub('span', 'dg-dirty-tb_itens');
    dirtyBadge.hidden = true;
    const ta = createElementStub('textarea', 'dg-val-tb_itens');
    ta.classList.add('dg-inspector-textarea');
    ta.setAttribute('data-dg-table', 'tb_itens');

    const cell1 = createElementStub('td');
    cell1.classList.add('dg-cell');
    cell1.setAttribute('data-dg-cell', 'tb_itens');
    cell1.setAttribute('data-dg-row', '1');
    cell1.setAttribute('data-dg-col', 'item');
    cell1.setAttribute('data-dg-raw', 'item___1');
    cell1.closest = (sel) => (sel === '.dg-grid-wrap[data-dg-table]' ? gridWrap : null);

    const cell2 = createElementStub('td');
    cell2.classList.add('dg-cell');
    cell2.setAttribute('data-dg-cell', 'tb_itens');
    cell2.setAttribute('data-dg-row', '2');
    cell2.setAttribute('data-dg-col', 'item');
    cell2.setAttribute('data-dg-raw', 'item___2');
    cell2.closest = (sel) => (sel === '.dg-grid-wrap[data-dg-table]' ? gridWrap : null);

    gridWrap.querySelectorAll = (sel) => (sel === '.dg-cell' ? [cell1, cell2] : []);
    gridWrap.querySelector = (sel) => (sel === '.dg-inspector' ? inspector : null);
    body.querySelectorAll = (sel) => (sel === '[data-dg-table]' || sel === '.dg-grid-wrap[data-dg-table]' ? [gridWrap] : []);

    const doc = createDocumentStub({
      elements: {
        'field-browser-body': body,
        'dg-dirty-tb_itens': dirtyBadge,
        'dg-val-tb_itens': ta
      }
    });

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/field-browser.js'],
      { document: doc }
    );
    ctx.browserRows = [
      { name: 'item___1', child: '1', logical: 'item', value: 'A' },
      { name: 'item___2', child: '2', logical: 'item', value: 'B' }
    ];

    // Seleciona celula 1 e simula edicao nao aplicada
    ctx.selectDataGridCell(cell1);
    ta.value = 'A-editado';
    const dirty1 = ctx.syncDgDirtyFromTextarea(ta);
    assert.equal(dirty1, true);
    assert.equal(dirtyBadge.hidden, false);
    assert.equal(cell1.classList.contains('dirty'), true);
    assert.equal(ctx.getDgCellDraft('tb_itens', 'item___1'), 'A-editado');

    // Troca para celula 2: rascunho da celula 1 deve ficar salvo
    ctx.selectDataGridCell(cell2);
    assert.equal(ctx.getDgCellDraft('tb_itens', 'item___1'), 'A-editado');
    assert.equal(ctx.getDgCellDraft('tb_itens', 'item___2'), null);

    // Ao renderizar inspetor da celula 1 novamente, deve restaurar rascunho e mostrar badge visivel
    const html1 = ctx.renderDgInspectorHtml('tb_itens', {
      rowIdx: '1',
      colName: 'item',
      rawName: 'item___1',
      value: 'A',
      visible: true
    });
    assert.match(html1, /id="dg-dirty-tb_itens">não aplicado</);
    assert.match(html1, />A-editado<\/textarea>/);

    // Volta para celula 1, reverte com performRevert e confirma limpeza do dirty
    ta.value = 'A-editado';
    ctx.selectDataGridCell(cell1);
    ctx.initTextareaHistory(ta, 'A', 'A-editado');
    ctx.performRevert(ta);
    assert.equal(ta.value, 'A');
    const dirtyAfterRevert = ctx.syncDgDirtyFromTextarea(ta);
    assert.equal(dirtyAfterRevert, false);
    assert.equal(dirtyBadge.hidden, true);
    assert.equal(cell1.classList.contains('dirty'), false);
    assert.equal(ctx.getDgCellDraft('tb_itens', 'item___1'), null);

    // Edita novamente e aplica via applyIncrementalCellUpdate -> limpa draft
    ta.value = 'A-novo';
    ctx.syncDgDirtyFromTextarea(ta);
    assert.equal(ctx.getDgCellDraft('tb_itens', 'item___1'), 'A-novo');
    ctx.applyIncrementalCellUpdate('tb_itens', ctx.browserSelectedCells.tb_itens, 'A-novo', null, '<span class="ok">ok</span>');
    assert.equal(ctx.getDgCellDraft('tb_itens', 'item___1'), null);
    assert.equal(dirtyBadge.hidden, true);
  });
});

describe('F19: alertas inline em Processo e erros de Localizar no card do Widget', () => {
  it('solicitacao.js renderiza erro como .inline-alert-err visivel em #solicitacao-output', () => {
    const doc = createDocumentStub({
      autoCreateIds: ['solicitacao-status', 'solicitacao-output']
    });
    const ctx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/solicitacao.js'], { document: doc });

    ctx.renderSolicitacao({
      ok: false,
      stage: 'dataset',
      numProcess: '777',
      message: 'DatasetFactory indisponível'
    });
    const outHtml = doc.getElementById('solicitacao-output').innerHTML;
    assert.match(outHtml, /class="inline-alert inline-alert-err" role="alert"/);
    assert.match(outHtml, /DatasetFactory indisponível/);

    ctx.renderSolicitacao(null);
    assert.match(doc.getElementById('solicitacao-output').innerHTML, /Sem retorno da página\./);
  });

  it('widget-inspect.js exibe erro de Localizar no proprio card do widget clicado', async () => {
    const widgetStatus = createElementStub('span', 'widget-status');
    widgetStatus.innerHTML = '<span class="ok">1 instância(s)</span>';
    const fb = createElementStub('div');
    fb.classList.add('match-feedback');
    fb.setAttribute('data-widget-feedback', '0');

    const card = createElementStub('div');
    card.classList.add('match');
    card.querySelector = (sel) => (sel === '.match-feedback' ? fb : null);

    const btn = createElementStub('button');
    btn.innerHTML = '<span>Localizar</span>';
    btn.closest = (sel) => (sel === '.match' ? card : null);

    const doc = createDocumentStub({
      elements: {
        'widget-status': widgetStatus,
        'widget-list': createElementStub('div', 'widget-list')
      }
    });

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/widget-inspect.js'],
      { document: doc }
    );
    ctx.widgetScan = { widgets: [{ frameIndex: 0, id: 'meuWidget_1' }] };
    ctx.evalInPage = () => Promise.resolve({ ok: false, reason: 'Widget oculto no layout.' });

    ctx.focusWidget(0, btn);
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.match(fb.innerHTML, /Widget oculto no layout\./);
    assert.equal(btn.classList.contains('danger'), true);
    assert.equal(widgetStatus.innerHTML, '<span class="ok">1 instância(s)</span>');
  });
});
