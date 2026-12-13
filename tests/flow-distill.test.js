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

describe('F14: readFromBrowser preserva filtro e pick() do autocomplete dispara leitura imediata', () => {
  it('readField(overrideName) e readFromBrowser(fieldLogical) leem o campo sem sobrescrever #read-field', async () => {
    const readInput = createElementStub('input', 'read-field');
    readInput.value = 'filtro_usuario';
    const readBtn = createElementStub('button', 'btn-read');
    readBtn.textContent = 'Ler';
    const readOutput = createElementStub('div', 'read-output');

    const doc = createDocumentStub({
      elements: {
        'read-field': readInput,
        'btn-read': readBtn,
        'read-output': readOutput
      }
    });

    const recorded = [];
    const evalCalls = [];
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/page-find.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/read.js', 'js/field-browser.js'],
      {
        document: doc,
        globals: {
          recordRead(typed, matches) { recorded.push({ typed, matches }); }
        }
      }
    );
    ctx.buildFindExpr = (typed) => 'find:' + typed;
    ctx.evalInPage = (expr) => {
      evalCalls.push(expr);
      return Promise.resolve({
        typed: 'campo_escolhido',
        base: 'campo_escolhido',
        framesScanned: 1,
        matches: [{ name: 'campo_escolhido', value: 'OK', visible: true }]
      });
    };

    ctx.readFromBrowser('campo_escolhido');
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(readInput.value, 'filtro_usuario');
    assert.deepEqual(evalCalls, ['find:campo_escolhido']);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].typed, 'campo_escolhido');
    assert.match(readOutput.innerHTML, /campo_escolhido/);

    // MouseEvent passado por addEventListener('click', readField) nao deve virar overrideName
    ctx.readField({ type: 'click' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(evalCalls[1], 'find:filtro_usuario');
  });

  it('pick() do autocomplete de #read-field dispara leitura imediata via Enter ou mousedown', async () => {
    const readInput = createElementStub('input', 'read-field');
    const acBox = createElementStub('div', 'read-field-ac');
    const optEl = createElementStub('div');
    optEl.classList.add('ac-item');
    optEl.setAttribute('data-i', '0');
    optEl.closest = (sel) => (sel === '.ac-item' ? optEl : null);
    acBox.querySelectorAll = (sel) => (sel === '.ac-item' ? [optEl] : []);

    const doc = createDocumentStub({
      autoCreateIds: ['btn-read', 'read-output', 'tab-btn-processo', 'tab-btn-formulario', 'tab-btn-rede', 'tab-btn-dump'],
      elements: {
        'read-field': readInput,
        'read-field-ac': acBox
      }
    });
    doc.activeElement = readInput;

    const pickedCalls = [];
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/autocomplete.js', 'js/wiring-read.js'],
      {
        document: doc,
        globals: {
          readField(name) { pickedCalls.push(name); }
        }
      }
    );
    ctx.buildFieldIndexExpr = () => 'idx';
    ctx.evalInPage = () => Promise.resolve({
      fields: [{ logical: 'nome_solicitante', value: 'Ana', type: 'text' }],
      rows: []
    });

    assert.ok(ctx);
    readInput.value = 'nome';
    readInput.dispatchEvent({ type: 'input' });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // F5: digitar nao abre #read-field-ac; 1a ArrowDown abre sob demanda, 2a destaca o item
    assert.notEqual(acBox.style.display, 'block');
    readInput.dispatchEvent({
      type: 'keydown',
      key: 'ArrowDown',
      preventDefault() {}
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(acBox.style.display, 'block');

    readInput.dispatchEvent({
      type: 'keydown',
      key: 'ArrowDown',
      preventDefault() {}
    });
    let immediateStopped = false;
    const enterEvent = {
      type: 'keydown',
      key: 'Enter',
      defaultPrevented: false,
      preventDefault() { enterEvent.defaultPrevented = true; },
      stopImmediatePropagation() { immediateStopped = true; }
    };
    readInput.dispatchEvent(enterEvent);

    assert.equal(immediateStopped, true);
    assert.equal(readInput.value, 'nome_solicitante');
    assert.deepEqual(pickedCalls, ['nome_solicitante']);

    // Tambem funciona ao clicar com mousedown em .ac-item apos abrir sob demanda
    readInput.value = 'nome';
    readInput.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault() {} });
    await new Promise((resolve) => setTimeout(resolve, 0));
    acBox.dispatchEvent({
      type: 'mousedown',
      target: optEl,
      preventDefault() {}
    });
    assert.deepEqual(pickedCalls, ['nome_solicitante', 'nome_solicitante']);
  });
});

describe('F15: aba Formulario compacta em 1280x480 (#form-meta recolhivel e #read-history compacto)', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('panel.html agrupa #form-meta e #form-events em .form-context-grid e panel.css limita altura de .hist', () => {
    assert.match(panelHtml, /<div class="form-context-grid">[\s\S]*?id="form-meta"[\s\S]*?id="form-events"[\s\S]*?<\/div>/);
    assert.match(panelCss, /\.form-context-grid\s*\{/);
    assert.match(panelCss, /\.hist\s*\{[^}]*max-height:\s*min\(210px,\s*38vh\);[^}]*overflow-y:\s*auto;/);
    assert.match(panelCss, /@media\s*\(max-height:\s*560px\)\s*\{[\s\S]*?\.hist\s*\{[^}]*max-height:\s*150px;/);
  });

  it('renderFormMeta renderiza <details class="form-meta-details"> recolhivel com resumo visivel e copia interna', () => {
    const metaEl = createElementStub('div', 'form-meta');
    const doc = createDocumentStub({
      elements: { 'form-meta': metaEl }
    });
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/solicitacao.js', 'js/form-meta.js'],
      { document: doc }
    );

    ctx.renderFormMeta({
      name: 'Solicitação de Compra',
      version: '7',
      formId: '1042',
      cardId: '5510',
      companyId: '1',
      widgets: [{ code: 'w_teste', instanceId: '9', id: 'w_teste_9', custom: true }]
    });

    assert.match(metaEl.innerHTML, /^<details class="form-meta-details">/);
    assert.doesNotMatch(metaEl.innerHTML, /^<details class="form-meta-details" open>/);
    assert.match(metaEl.innerHTML, /<summary class="form-meta-summary">[\s\S]*Solicitação de Compra[\s\S]*v7[\s\S]*Form 1042[\s\S]*Ficha 5510/);
    assert.match(metaEl.innerHTML, /<div class="form-meta-body">[\s\S]*data-copy="Solicitação de Compra"[\s\S]*data-copy="1042"/);

    // Preserva estado expandido em re-renderizacoes
    ctx.formMetaExpanded = true;
    ctx.renderFormMeta({
      name: 'Solicitação de Compra',
      version: '8',
      formId: '1042',
      cardId: '5510',
      companyId: '1',
      widgets: []
    });
    assert.match(metaEl.innerHTML, /^<details class="form-meta-details" open>/);
  });

  it('historyItemHtml coloca acao inline em .hist-item-head/.hist-item-acts sem empilhar .field-row extra', () => {
    const ctx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/history.js']);
    const readHtml = ctx.historyItemHtml('read', {
      id: 1,
      at: new Date('2026-01-01T12:00:00Z'),
      label: 'campo_x',
      tags: '',
      rows: [{ k: 'valor', v: '<code>abc</code>' }],
      canRestore: false,
      repeat: 1
    });
    assert.match(readHtml, /<div class="hist-item-head">[\s\S]*<div class="hist-item-acts"><button type="button" data-hist-reread="1">Ler de novo<\/button><\/div><\/div>/);
    assert.doesNotMatch(readHtml, /<div class="field-row">/);
  });
});

describe('F18: fluxo direto Rede -> Consultar Dataset e modo compacto em .ds-constraint', () => {
  it('renderNetInspector inclui "Testar em Consultar Dataset" apenas para chamadas de dataset e omite em REST', () => {
    const ctx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/dump-network.js', 'js/network-monitor.js']);

    const dsHtml = ctx.renderNetInspector({
      id: 10,
      kind: 'dataset',
      method: 'POST',
      url: 'https://fluig.local/api/public/ecm/dataset/datasets',
      path: '/api/public/ecm/dataset/datasets',
      status: 200,
      failed: false,
      timeMs: 25,
      datasetInfo: { dataset: 'colleague', fields: ['colleagueId'], constraints: [], order: [] },
      responseLoaded: true,
      responseText: '{}'
    });
    assert.match(dsHtml, /<button type="button" data-net-test-ds="10"[^>]*>Testar em Consultar Dataset<\/button>/);

    const restHtml = ctx.renderNetInspector({
      id: 11,
      kind: 'rest',
      method: 'GET',
      url: 'https://fluig.local/api/v1/tasks',
      path: '/api/v1/tasks',
      status: 200,
      failed: false,
      timeMs: 12,
      datasetInfo: null,
      responseLoaded: true,
      responseText: '{}'
    });
    assert.doesNotMatch(restHtml, /data-net-test-ds/);
  });

  it('dsOpenFromNetworkItem preenche dataset/campos/ordem/constraints, troca para Consultar Dataset e abre #ds-more quando ha detalhes', () => {
    const dsMore = createElementStub('details', 'ds-more');
    dsMore.open = false;
    const dsBox = createElementStub('div', 'ds-constraints');
    let dsBoxHtml = '';
    Object.defineProperty(dsBox, 'innerHTML', {
      get() { return dsBoxHtml; },
      set(v) {
        dsBoxHtml = String(v);
        if (dsBoxHtml === '') { dsBox.children = []; }
      }
    });
    const doc = createDocumentStub({
      autoCreateIds: [
        'ds-name', 'ds-name-ac', 'btn-ds-clear', 'ds-fields', 'ds-order',
        'ds-limit', 'ds-status', 'ds-result', 'ds-confirm', 'btn-ds-run', 'btn-ds-copy',
        'tab-processo', 'tab-btn-processo',
        'tab-formulario', 'tab-btn-formulario',
        'tab-widget', 'tab-btn-widget',
        'tab-dados', 'tab-btn-dados',
        'tab-rede', 'tab-btn-rede',
        'tab-dump', 'tab-btn-dump'
      ],
      elements: {
        'ds-more': dsMore,
        'ds-constraints': dsBox
      }
    });
    doc.getElementById('tab-rede').hidden = false;
    doc.getElementById('tab-dados').hidden = true;

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/tabs.js', 'js/dataset-inspect.js'],
      { document: doc }
    );

    // Sem colunas, ordenacao nem filtros -> #ds-more permanece fechado
    const okSimple = ctx.dsOpenFromNetworkItem({
      id: 1,
      kind: 'dataset',
      datasetInfo: { dataset: 'colleague', fields: [], order: [], constraints: [] }
    });
    assert.equal(okSimple, true);
    assert.equal(doc.getElementById('ds-name').value, 'colleague');
    assert.equal(doc.getElementById('tab-dados').hidden, false);
    assert.equal(doc.getElementById('tab-rede').hidden, true);
    assert.equal(doc.getElementById('tab-btn-dados').classList.contains('active'), true);
    assert.equal(dsMore.open, false);

    // Com colunas/ordenacao/filtros -> #ds-more abre automaticamente
    doc.getElementById('tab-dados').hidden = true;
    const okRich = ctx.dsOpenFromNetworkItem({
      id: 2,
      kind: 'dataset',
      datasetInfo: {
        dataset: 'workflowProcess',
        fields: ['workflowProcessPK.processInstanceId', 'status'],
        order: ['workflowProcessPK.processInstanceId'],
        constraints: [
          { field: 'active', initial: 'true', final: 'true', type: 'MUST', like: false },
          { field: 'cod', initial: '10', final: '20', type: 'SHOULD', like: false }
        ]
      }
    });
    assert.equal(okRich, true);
    assert.equal(doc.getElementById('ds-name').value, 'workflowProcess');
    assert.equal(doc.getElementById('ds-fields').value, 'workflowProcessPK.processInstanceId, status');
    assert.equal(doc.getElementById('ds-order').value, 'workflowProcessPK.processInstanceId');
    assert.equal(doc.getElementById('tab-dados').hidden, false);
    assert.equal(dsMore.open, true);
    assert.equal(dsBox.children.length, 2);
  });

  it('.ds-constraint oculta valor final por padrao, revela em Faixa e dsReadConstraints coleta corretamente', () => {
    const dsBox = createElementStub('div', 'ds-constraints');
    let dsBoxHtml = '';
    Object.defineProperty(dsBox, 'innerHTML', {
      get() { return dsBoxHtml; },
      set(v) {
        dsBoxHtml = String(v);
        if (dsBoxHtml === '') { dsBox.children = []; }
      }
    });
    const doc = createDocumentStub({
      autoCreateIds: ['ds-name', 'ds-name-ac', 'btn-ds-clear', 'btn-ds-copy', 'ds-status'],
      elements: { 'ds-constraints': dsBox }
    });

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
      { document: doc }
    );

    dsBox.innerHTML = '';
    dsBox.children = [];

    // 1. Igualdade (=): valor final fica hidden
    ctx.dsAddConstraintRow({ field: 'active', initial: 'true', final: 'true', type: 'MUST', like: false });
    // 2. Faixa: valor final fica visivel
    ctx.dsAddConstraintRow({ field: 'periodo', initial: '2026-01', final: '2026-12', type: 'MUST', like: false });
    // 3. LIKE: valor final fica hidden e modo LIKE selecionado
    ctx.dsAddConstraintRow({ field: 'nome', initial: 'Ana', final: 'Ana', type: 'SHOULD', like: true });

    assert.equal(dsBox.children.length, 3);
    assert.match(dsBox.children[0].innerHTML, /<option value="eq" selected>=<\/option>/);
    assert.match(dsBox.children[0].innerHTML, /data-ds-final[^>]*\bhidden\b/);

    assert.match(dsBox.children[1].innerHTML, /<option value="range" selected>Faixa<\/option>/);
    assert.doesNotMatch(dsBox.children[1].innerHTML, /data-ds-final[^>]*\bhidden\b/);

    assert.match(dsBox.children[2].innerHTML, /<option value="like" selected>LIKE<\/option>/);
    assert.match(dsBox.children[2].innerHTML, /data-ds-final[^>]*\bhidden\b/);

    // Simula troca interativa de modo (= -> Faixa -> =) via dsSyncConstraintRowMode
    const opEl = createElementStub('select');
    opEl.value = 'eq';
    const initialEl = createElementStub('input');
    initialEl.value = 'A';
    const finalEl = createElementStub('input');
    finalEl.value = 'Z';
    finalEl.hidden = true;
    const typeEl = createElementStub('select');
    typeEl.value = 'MUST';
    const fieldEl = createElementStub('input');
    fieldEl.value = 'codigo';
    const rowStub = createElementStub('div');
    rowStub.classList.add('ds-constraint');
    rowStub.querySelector = (sel) => {
      if (sel === '[data-ds-field]') { return fieldEl; }
      if (sel === '[data-ds-op]') { return opEl; }
      if (sel === '[data-ds-initial]') { return initialEl; }
      if (sel === '[data-ds-final]') { return finalEl; }
      if (sel === '[data-ds-type]') { return typeEl; }
      return null;
    };

    opEl.value = 'range';
    ctx.dsSyncConstraintRowMode(rowStub);
    assert.equal(finalEl.hidden, false);
    assert.equal(initialEl.placeholder, 'valor inicial');

    // Coleta como Faixa
    doc.querySelectorAll = (sel) => (sel === '#ds-constraints .ds-constraint' ? [rowStub] : []);
    let collected = ctx.dsReadConstraints();
    assert.equal(collected.length, 1);
    assert.equal(collected[0].initial, 'A');
    assert.equal(collected[0].final, 'Z');
    assert.equal(collected[0].like, false);

    // Volta para igualdade (=): oculta final e envia final === initial mesmo com texto residual
    opEl.value = 'eq';
    ctx.dsSyncConstraintRowMode(rowStub);
    assert.equal(finalEl.hidden, true);
    assert.equal(initialEl.placeholder, 'valor');
    collected = ctx.dsReadConstraints();
    assert.equal(collected[0].initial, 'A');
    assert.equal(collected[0].final, 'A');
    assert.equal(collected[0].like, false);

    // Troca para LIKE
    opEl.value = 'like';
    ctx.dsSyncConstraintRowMode(rowStub);
    assert.equal(finalEl.hidden, true);
    collected = ctx.dsReadConstraints();
    assert.equal(collected[0].initial, 'A');
    assert.equal(collected[0].final, 'A');
    assert.equal(collected[0].like, true);
  });
});

describe('Polish: alinhamento de .field-row, accent-color e metadados HTML', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('alinha .field-row ao centro, define accent-color em checkboxes e lang="pt-BR" em panel.html', () => {
    assert.match(panelHtml, /<html lang="pt-BR">/);
    assert.match(panelHtml, /<title>Fluig devtools<\/title>/);
    assert.match(panelCss, /\.field-row\s*\{[^}]*align-items:\s*center;/);
    assert.match(panelCss, /input\[type="checkbox"\]\s*\{\s*accent-color:\s*var\(--teal\);\s*\}/);
    assert.match(panelCss, /details\s*>\s*summary:focus-visible\s*\{/);
  });
});
