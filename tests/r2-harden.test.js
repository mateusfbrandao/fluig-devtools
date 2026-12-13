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

describe('Round 2 — Robustez e Segurança Operacional (F3, F6, F7, F8, F10)', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('F3: syncPageInteractiveState desabilita controles dependentes da pagina fora do Fluig e reabilita ao voltar respeitando estados proprios', () => {
    const controlIds = [
      'btn-reload-solicitacao', 'read-field', 'btn-read-ac-toggle', 'btn-read',
      'btn-browser-reload', 'widget-filter', 'widget-opt-custom', 'btn-widget-reload',
      'ds-name', 'btn-ds-clear', 'btn-ds-run', 'ds-fields', 'ds-order', 'ds-limit',
      'btn-ds-add', 'btn-ds-from-net', 'ds-opt-mask', 'btn-net-reload',
      'btn-dump', 'dump-opt-mask', 'dump-opt-fields', 'dump-opt-context',
      'dump-opt-logs', 'dump-opt-datasets', 'dump-opt-rest', 'dump-opt-compact'
    ];
    const localNetIds = ['btn-net-clear', 'net-filter', 'net-opt-hide-noise', 'net-opt-preserve'];
    const doc = createDocumentStub({
      autoCreateIds: [
        ...controlIds,
        ...localNetIds,
        'btn-ds-copy', 'btn-copy-dump', 'btn-read-history',
        'dump-opt-responses', 'dump-opt-noise', 'dump-json', 'dump-status',
        'ds-status', 'ds-constraints', 'solicitacao-status', 'solicitacao-output',
        'form-meta', 'form-events', 'field-status', 'field-browser-body',
        'read-output', 'widget-status', 'widget-page', 'widget-list',
        'net-monitor-list', 'net-monitor-inspector', 'net-monitor-status', 'tab-btn-rede'
      ]
    });
    doc.getElementById('btn-ds-copy').disabled = true;
    doc.getElementById('btn-copy-dump').disabled = true;
    doc.getElementById('dump-opt-datasets').checked = true;
    doc.getElementById('dump-opt-rest').checked = true;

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
        'js/dataset-inspect.js',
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

    // Estado não-Fluig -> controles dependentes desabilitados, filtros locais de Rede ativos
    ctx.notePageSignature({ isFluig: false, sig: 'non-fluig-1' });
    for (const id of controlIds) {
      const el = doc.getElementById(id);
      assert.equal(el.disabled, true, `#${id} deve estar disabled fora do Fluig`);
      assert.equal(el.getAttribute('aria-disabled'), 'true', `#${id} deve ter aria-disabled="true"`);
    }
    for (const id of localNetIds) {
      assert.equal(doc.getElementById(id).disabled, false, `controle local #${id} permanece ativo`);
    }

    // Volta a ser Fluig -> reabilita respeitando disabled proprio de copia e ocupado
    doc.getElementById('btn-ds-run').setAttribute('aria-busy', 'true');
    doc.getElementById('btn-ds-run').disabled = true;
    ctx.notePageSignature({ isFluig: true, sig: 'fluig-1' });

    assert.equal(doc.getElementById('read-field').disabled, false);
    assert.equal(doc.getElementById('read-field').getAttribute('aria-disabled'), null);
    assert.equal(doc.getElementById('btn-read').disabled, false);
    assert.equal(doc.getElementById('btn-net-reload').disabled, false);
    assert.equal(doc.getElementById('btn-dump').disabled, false);
    assert.equal(doc.getElementById('btn-ds-copy').disabled, true, '#btn-ds-copy sem resultado permanece disabled');
    assert.equal(doc.getElementById('btn-copy-dump').disabled, true, '#btn-copy-dump sem dump permanece disabled');
    assert.equal(doc.getElementById('btn-ds-run').disabled, true, '#btn-ds-run ocupado permanece disabled');
  });

  it('F3: readField, dsRunQuery e dumpFields bloqueiam entrada fora do Fluig/DevTools com aviso inline sem chamar evalInPage', () => {
    const doc = createDocumentStub({
      autoCreateIds: [
        'read-field', 'btn-read', 'read-output',
        'ds-name', 'btn-ds-run', 'btn-ds-cancel', 'btn-ds-copy', 'ds-status', 'ds-confirm', 'ds-result',
        'btn-dump', 'btn-copy-dump', 'dump-status', 'dump-json',
        'dump-opt-fields', 'dump-opt-logs', 'dump-opt-context', 'dump-opt-datasets',
        'dump-opt-rest', 'dump-opt-responses', 'dump-opt-noise', 'dump-opt-compact', 'dump-opt-mask'
      ]
    });
    doc.getElementById('read-field').value = 'nome';
    doc.getElementById('ds-name').value = 'colleague';

    let evalCalls = 0;
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/page-find.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/dump-sanitize.js', 'js/dump-network.js', 'js/read.js', 'js/dataset-inspect.js', 'js/dump.js'],
      {
        document: doc,
        globals: {
          isFluigPage: () => false
        }
      }
    );
    ctx.evalInPage = () => {
      evalCalls++;
      return Promise.resolve(null);
    };

    ctx.readField();
    ctx.dsRunQuery();
    ctx.dumpFields();

    assert.equal(evalCalls, 0, 'nao deve chamar evalInPage quando isFluigPage() === false');
    assert.match(doc.getElementById('read-output').innerHTML, /não é Fluig/i);
    assert.match(doc.getElementById('ds-status').innerHTML, /não é Fluig/i);
    assert.match(doc.getElementById('dump-status').innerHTML, /não é Fluig/i);

    // Tambem bloqueia quando fora do DevTools (!hasDevtoolsContext())
    const noDtDoc = createDocumentStub({
      autoCreateIds: ['read-field', 'read-output', 'ds-name', 'ds-status', 'ds-confirm', 'dump-status', 'btn-dump']
    });
    noDtDoc.getElementById('read-field').value = 'nome';
    noDtDoc.getElementById('ds-name').value = 'colleague';
    const noDtCtx = createExtensionContext(
      ['js/bridge.js', 'js/page-find.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/dump-sanitize.js', 'js/dump-network.js', 'js/read.js', 'js/dataset-inspect.js', 'js/dump.js'],
      { document: noDtDoc, chrome: {} }
    );
    noDtCtx.readField();
    noDtCtx.dsRunQuery();
    noDtCtx.dumpFields();
    assert.match(noDtDoc.getElementById('read-output').innerHTML, /fora do Chrome DevTools/i);
    assert.match(noDtDoc.getElementById('ds-status').innerHTML, /fora do Chrome DevTools/i);
    assert.match(noDtDoc.getElementById('dump-status').innerHTML, /fora do Chrome DevTools/i);
  });

  it('F6: read.js replica badge "não aplicado", limpa feedback ao digitar, sincroniza em Reverter/Aplicar e sinaliza Zoom', async () => {
    const readOutput = createElementStub('div', 'read-output');
    const docListeners = new Map();
    const doc = createDocumentStub({
      autoCreateIds: [
        'read-field', 'read-field-ac', 'btn-read-ac-toggle', 'btn-read', 'btn-read-history',
        'tab-btn-processo', 'tab-btn-formulario', 'tab-btn-rede', 'tab-btn-dump',
        'btn-dump', 'btn-copy-dump', 'dump-opt-datasets', 'dump-opt-rest', 'dump-opt-responses',
        'dump-opt-noise', 'dump-opt-logs', 'net-monitor-list', 'net-monitor-inspector', 'net-monitor-status'
      ],
      elements: { 'read-output': readOutput }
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

    const card = createElementStub('div', 'match-card-0');
    const badge = createElementStub('span', 'match-dirty-match-card-0');
    badge.hidden = true;
    const ta = createElementStub('textarea', 'match-val-match-card-0');
    ta.classList.add('match-textarea');
    ta.setAttribute('data-card-id', 'match-card-0');
    ta.setAttribute('data-is-zoom', 'true');
    ta.value = 'Inicial';
    const statusEl = createElementStub('div', 'match-status-match-card-0');

    const ctx = createExtensionContext(
      [
        'js/bridge.js', 'js/page-find.js', 'js/page-set.js', 'js/ui-utils.js',
        'js/textarea-history.js', 'js/history.js', 'js/history-actions.js',
        'js/autocomplete.js', 'js/read.js', 'js/wiring-read.js',
        'js/dump-sanitize.js', 'js/dump-network.js', 'js/network-monitor.js',
        'js/dump.js', 'js/solicitacao.js', 'js/form-events.js', 'js/main.js'
      ],
      {
        document: doc,
        globals: {
          invalidateFieldIndex() {},
          loadSolicitacao() {},
          loadFieldBrowser() {}
        }
      }
    );

    doc.getElementById('read-field').value = 'zoom_cliente';
    ctx.evalInPage = () => Promise.resolve({
      typed: 'zoom_cliente',
      base: 'zoom_cliente',
      framesScanned: 1,
      matches: [{
        name: 'zoom_cliente',
        value: 'Inicial',
        type: 'zoom',
        visible: true,
        zoom: { stored: '001', display: 'Inicial', dataset: 'colleague' }
      }]
    });
    ctx.notePageSignature({ isFluig: true, sig: 's1' });
    ctx.readField();
    await new Promise((r) => setTimeout(r, 0));

    assert.match(readOutput.innerHTML, /id="match-dirty-match-card-0"[^>]*hidden>não aplicado</);

    // Conecta elementos simulados do card para interagir via eventos
    const origGetById = doc.getElementById.bind(doc);
    const cardMap = {
      'match-card-0': card,
      'match-dirty-match-card-0': badge,
      'match-val-match-card-0': ta,
      'match-status-match-card-0': statusEl
    };
    doc.getElementById = (id) => cardMap[id] || origGetById(id);
    ta._matchOrigValue = 'Inicial';
    ctx.initTextareaHistory(ta, 'Inicial');

    // 1. Digitar marca dirty
    ta.value = 'Editado';
    readOutput.dispatchEvent({ type: 'input', target: ta });
    assert.equal(badge.hidden, false);
    assert.equal(card.classList.contains('dirty'), true);

    // 2. Reverter limpa dirty
    const revertBtn = createElementStub('button');
    revertBtn.setAttribute('data-revert-ta', 'match-val-match-card-0');
    revertBtn.closest = (sel) => (sel === '[data-revert-ta]' ? revertBtn : null);
    doc.dispatchEvent({ type: 'click', target: revertBtn, preventDefault() {} });
    assert.equal(ta.value, 'Inicial');
    assert.equal(badge.hidden, true);
    assert.equal(card.classList.contains('dirty'), false);

    // 3. Aplicar Zoom -> mensagem explica DOM visivel e oculta badge dirty
    ta.value = 'Novo Zoom';
    readOutput.dispatchEvent({ type: 'input', target: ta });
    assert.equal(badge.hidden, false);

    ctx.evalInPage = () => Promise.resolve({ setCount: 1, before: 'Inicial', readBack: 'Novo Zoom', type: 'zoom' });
    const applyBtn = createElementStub('button');
    applyBtn.setAttribute('data-match-apply-dom', 'zoom_cliente');
    applyBtn.setAttribute('data-card-id', 'match-card-0');
    applyBtn.closest = (sel) => (sel === '[data-match-apply-dom]' ? applyBtn : null);
    readOutput.dispatchEvent({ type: 'click', target: applyBtn });
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(badge.hidden, true);
    assert.equal(card.classList.contains('dirty'), false);
    assert.match(statusEl.innerHTML, /Valor aplicado no DOM/);
    assert.match(statusEl.innerHTML, /elemento DOM visível/i);
    assert.match(statusEl.innerHTML, /Zoom/i);

    // 4. Voltar a digitar limpa imediatamente "Valor aplicado no DOM"
    ta.value = 'Novo Zoom 2';
    readOutput.dispatchEvent({ type: 'input', target: ta });
    assert.equal(statusEl.innerHTML, '');
    assert.equal(badge.hidden, false);
  });

  it('F6: DataGrid limpa "Valor aplicado no DOM" ao voltar a digitar e exibe aviso especifico de Zoom ao aplicar', async () => {
    const body = createElementStub('div', 'field-browser-body');
    const gridWrap = createElementStub('div');
    gridWrap.setAttribute('data-dg-table', 'tb_itens');
    const inspector = createElementStub('div');
    gridWrap.querySelector = (sel) => (sel === '.dg-inspector' ? inspector : null);
    body.querySelectorAll = (sel) => (sel === '[data-dg-table]' ? [gridWrap] : []);
    const ta = createElementStub('textarea', 'dg-val-tb_itens');
    ta.classList.add('dg-inspector-textarea');
    ta.setAttribute('data-dg-table', 'tb_itens');
    const statusEl = createElementStub('div', 'dg-status-tb_itens');

    const doc = createDocumentStub({
      autoCreateIds: ['read-field', 'btn-browser-reload'],
      elements: {
        'field-browser-body': body,
        'dg-val-tb_itens': ta,
        'dg-status-tb_itens': statusEl
      }
    });

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/page-set.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/history.js', 'js/history-actions.js', 'js/field-browser.js', 'js/wiring-browser.js'],
      { document: doc }
    );
    ctx.browserSelectedCells.tb_itens = {
      rowIdx: '1',
      colName: 'zoom_col',
      rawName: 'zoom_col___1',
      value: 'Antigo',
      type: 'zoom',
      zoom: { stored: '1', display: 'Antigo', dataset: 'colleague' }
    };
    ta.value = 'Novo';
    ctx.evalInPage = () => Promise.resolve({ setCount: 1, before: 'Antigo', readBack: 'Novo', type: 'zoom' });

    const applyBtn = createElementStub('button');
    applyBtn.setAttribute('data-dg-apply-dom', 'tb_itens');
    applyBtn.closest = (sel) => (sel === '[data-dg-apply-dom]' ? applyBtn : null);
    body.dispatchEvent({ type: 'click', target: applyBtn });
    await new Promise((r) => setTimeout(r, 0));

    assert.match(statusEl.innerHTML, /Valor aplicado no DOM/);
    assert.match(statusEl.innerHTML, /elemento DOM visível/i);

    ta.value = 'Editando de novo';
    body.dispatchEvent({ type: 'input', target: ta });
    assert.equal(statusEl.innerHTML, '');
  });

  it('F7: permite cancelar consulta de Dataset em andamento e bloqueia Enter repetido em #ds-name', async () => {
    assert.match(panelHtml, /<button[^>]*id="btn-ds-cancel"[^>]*\bhidden\b[^>]*>Cancelar<\/button>/);

    const doc = createDocumentStub({
      autoCreateIds: ['ds-name', 'ds-name-ac', 'btn-ds-clear', 'btn-ds-run', 'btn-ds-cancel', 'btn-ds-copy', 'ds-status', 'ds-result', 'ds-confirm', 'ds-constraints', 'ds-limit']
    });
    const runBtn = doc.getElementById('btn-ds-run');
    runBtn.textContent = 'Consultar';
    const cancelBtn = doc.getElementById('btn-ds-cancel');
    cancelBtn.hidden = true;
    const nameEl = doc.getElementById('ds-name');
    nameEl.value = 'colleague';

    const evalExprs = [];
    let pollResponses = 0;
    const timers = [];
    const clearedTimers = [];

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
      {
        document: doc,
        setTimeout(fn, delay) {
          const id = timers.length + 1;
          timers.push({ id, fn, delay });
          return id;
        },
        clearTimeout(id) {
          clearedTimers.push(id);
        }
      }
    );
    ctx.evalInPage = (expr) => {
      evalExprs.push(expr);
      if (evalExprs.length === 1) { return Promise.resolve({ ok: true, id: 'q-test' }); }
      if (expr.indexOf('__FLUIG_DEBUG_DS__') >= 0 && expr.indexOf('delete jobs') >= 0) {
        return Promise.resolve();
      }
      pollResponses++;
      return Promise.resolve({ status: 'pending' });
    };

    const tokenBefore = ctx.dsRunToken;
    ctx.dsRunQuery();
    assert.equal(runBtn.disabled, true);
    assert.equal(cancelBtn.hidden, false);
    assert.equal(cancelBtn.disabled, false);

    // Enter repetido nao deve iniciar segunda query paralela
    const callsBeforeEnter = evalExprs.length;
    nameEl.dispatchEvent({ type: 'keydown', key: 'Enter', defaultPrevented: false, preventDefault() {}, stopImmediatePropagation() {} });
    assert.equal(evalExprs.length, callsBeforeEnter);

    await Promise.resolve();
    await Promise.resolve();
    assert.ok(timers.length >= 1, 'polling agendado');

    // Clique em Cancelar interrompe polling, incrementa token, limpa job e restaura UI
    cancelBtn.dispatchEvent({ type: 'click' });
    assert.ok(ctx.dsRunToken > tokenBefore);
    assert.equal(runBtn.disabled, false);
    assert.equal(runBtn.textContent, 'Consultar');
    assert.equal(cancelBtn.hidden, true);
    assert.match(doc.getElementById('ds-status').innerHTML, /Consulta cancelada\./);
    assert.ok(clearedTimers.length >= 1, 'timer de poll deve ser cancelado');
    assert.ok(evalExprs.some((e) => e.indexOf('delete jobs') >= 0), 'cleanupDsJob deve ser executado');
  });

  it('F8: #net-monitor-inspector fecha via botao [data-net-close] e Escape mantendo lista, e #btn-net-clear exige dupla confirmacao', () => {
    assert.match(panelCss, /\.dg-inspector-acts button\.net-inspector-close\s*\{[^}]*min-width:\s*28px;[^}]*min-height:\s*28px;/);

    const listEl = createElementStub('div', 'net-monitor-list');
    const inspEl = createElementStub('div', 'net-monitor-inspector');
    inspEl.hidden = true;
    const clearBtn = createElementStub('button', 'btn-net-clear');
    clearBtn.textContent = 'Limpar';
    const statusEl = createElementStub('span', 'net-monitor-status');

    const timers = [];
    const doc = createDocumentStub({
      autoCreateIds: ['tab-btn-rede', 'net-tab-badge', 'net-filter', 'net-opt-hide-noise', 'net-opt-preserve', 'tab-rede', 'btn-dump', 'btn-copy-dump', 'btn-read-history', 'dump-opt-datasets', 'dump-opt-rest', 'dump-opt-responses', 'dump-opt-noise', 'dump-opt-logs'],
      elements: {
        'net-monitor-list': listEl,
        'net-monitor-inspector': inspEl,
        'btn-net-clear': clearBtn,
        'net-monitor-status': statusEl
      }
    });

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dump-network.js', 'js/network-monitor.js', 'js/dump.js', 'js/solicitacao.js', 'js/form-events.js', 'js/main.js'],
      {
        document: doc,
        setTimeout(fn, delay) {
          const id = timers.length + 1;
          timers.push({ id, fn, delay });
          return id;
        },
        clearTimeout() {},
        globals: {
          invalidateFieldIndex() {},
          loadSolicitacao() {},
          loadFieldBrowser() {}
        }
      }
    );

    ctx.onFluigStateChange(true);
    ctx.createNetMonitorItem({
      startedDateTime: new Date().toISOString(),
      time: 12,
      request: { method: 'GET', url: 'https://fluig.local/api/public/ecm/dataset/search?datasetId=colleague' },
      response: { status: 200 },
      _resourceType: 'xhr'
    });
    assert.equal(ctx.netMonitorItems.length, 1);

    const itemId = ctx.netMonitorItems[0].id;
    ctx.selectNetMonitorItem(itemId);
    assert.equal(inspEl.hidden, false);
    assert.match(inspEl.innerHTML, /data-net-close[^>]*aria-label="Fechar detalhes"/);

    // Fechar pelo botao [data-net-close]
    const closeBtn = createElementStub('button');
    closeBtn.setAttribute('data-net-close', '');
    closeBtn.closest = (sel) => (sel === '[data-net-close]' ? closeBtn : null);
    inspEl.dispatchEvent({ type: 'click', target: closeBtn, preventDefault() {}, stopPropagation() {} });
    assert.equal(ctx.netMonitorSelectedId, null);
    assert.equal(inspEl.hidden, true);
    assert.equal(ctx.netMonitorItems.length, 1, 'fechar inspetor nao deve perder a lista');

    // Reabre e fecha via Escape no inspetor
    ctx.selectNetMonitorItem(itemId);
    assert.equal(inspEl.hidden, false);
    inspEl.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {} });
    assert.equal(ctx.netMonitorSelectedId, null);
    assert.equal(inspEl.hidden, true);
    assert.equal(ctx.netMonitorItems.length, 1);

    // Dupla confirmacao no #btn-net-clear: 1o clique arma confirmacao sem limpar
    clearBtn.dispatchEvent({ type: 'click' });
    assert.equal(ctx.netMonitorItems.length, 1);
    assert.equal(clearBtn.textContent, 'Confirmar limpar?');
    assert.equal(clearBtn.getAttribute('data-confirm'), '1');
    assert.match(statusEl.textContent, /Clique novamente para limpar 1 chamada/);

    // Se timeout expirar sem 2o clique, restaura botao e nao limpa
    const confirmTimer = timers[timers.length - 1];
    confirmTimer.fn();
    assert.equal(clearBtn.textContent, 'Limpar');
    assert.equal(clearBtn.getAttribute('data-confirm'), null);
    assert.equal(ctx.netMonitorItems.length, 1);

    // 1o + 2o clique efetivam limpeza
    clearBtn.dispatchEvent({ type: 'click' });
    assert.equal(clearBtn.getAttribute('data-confirm'), '1');
    clearBtn.dispatchEvent({ type: 'click' });
    assert.equal(ctx.netMonitorItems.length, 0);
    assert.equal(clearBtn.textContent, 'Limpar');
  });

  it('F10: substitui catch silenciosos por erros visiveis em restoreFromHistory, loadFormMeta, loadFormEvents e copia do inspetor de rede', async () => {
    // 1. restoreFromHistory
    const histDoc = createDocumentStub({
      autoCreateIds: ['read-history', 'read-history-status', 'btn-read-history', 'field-status']
    });
    const histCtx = createExtensionContext(
      ['js/bridge.js', 'js/page-set.js', 'js/ui-utils.js', 'js/history.js', 'js/history-actions.js'],
      { document: histDoc }
    );
    histCtx.recordSet('nome', 'Antigo', 'Novo', { name: 'nome' });
    const entryId = histCtx.histories.set[0].id;
    histCtx.evalInPage = () => Promise.reject(new Error('Falha ao injetar'));
    histCtx.restoreFromHistory('set', entryId);
    await new Promise((r) => setTimeout(r, 0));
    assert.match(histDoc.getElementById('read-history-status').innerHTML, /Erro ao restaurar nome: Falha ao injetar/);

    // 2. loadFormMeta
    const metaDoc = createDocumentStub({ autoCreateIds: ['form-meta'] });
    const metaCtx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/form-meta.js'],
      { document: metaDoc }
    );
    metaCtx.evalInPage = () => Promise.reject(new Error('Iframe indisponivel'));
    metaCtx.loadFormMeta();
    await new Promise((r) => setTimeout(r, 0));
    assert.match(metaDoc.getElementById('form-meta').innerHTML, /inline-alert-err/);
    assert.match(metaDoc.getElementById('form-meta').innerHTML, /Iframe indisponivel/);

    // 3. loadFormEvents
    const evDoc = createDocumentStub({ autoCreateIds: ['form-events'] });
    const evCtx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/form-events.js'],
      { document: evDoc }
    );
    evCtx.evalInPage = () => Promise.resolve({ ok: false, message: 'Sessao expirada' });
    evCtx.loadFormEvents();
    await new Promise((r) => setTimeout(r, 0));
    assert.match(evDoc.getElementById('form-events').innerHTML, /inline-alert-err/);
    assert.match(evDoc.getElementById('form-events').innerHTML, /Sessao expirada/);

    // 4. Botoes de copia do inspetor de rede usam setButtonBusy e mostram erro inline
    const tabRede = createElementStub('div', 'tab-rede');
    const netFeedback = createElementStub('div', 'net-inspector-feedback');
    const netDoc = createDocumentStub({
      autoCreateIds: [
        'btn-dump', 'btn-copy-dump', 'btn-read-history', 'dump-opt-datasets', 'dump-opt-rest',
        'dump-opt-responses', 'dump-opt-noise', 'dump-opt-logs', 'net-monitor-list',
        'net-monitor-inspector', 'net-monitor-status', 'tab-btn-rede'
      ],
      elements: {
        'tab-rede': tabRede,
        'net-inspector-feedback': netFeedback
      }
    });
    const netCtx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dump-network.js', 'js/network-monitor.js', 'js/dump.js', 'js/solicitacao.js', 'js/form-events.js', 'js/field-browser.js', 'js/main.js'],
      {
        document: netDoc,
        globals: {
          invalidateFieldIndex() {},
          loadSolicitacao() {},
          loadFieldBrowser() {}
        }
      }
    );
    netCtx.netMonitorItems = [{
      id: 42,
      kind: 'rest',
      method: 'GET',
      url: 'https://fluig.local/api/test',
      status: 200,
      timeMs: 10,
      at: '2026-01-01T00:00:00Z',
      responseLoaded: false,
      entry: {}
    }];

    let rejectHar;
    netCtx.ensureNetItemResponse = () => new Promise((_res, rej) => { rejectHar = rej; });

    const copyRespBtn = createElementStub('button');
    copyRespBtn.textContent = 'Copiar Retorno';
    copyRespBtn.setAttribute('data-net-copy-resp', '42');
    copyRespBtn.closest = (sel) => (sel === '[data-net-copy-resp]' ? copyRespBtn : null);

    tabRede.dispatchEvent({ type: 'click', target: copyRespBtn });
    assert.equal(copyRespBtn.disabled, true);
    assert.equal(copyRespBtn.getAttribute('aria-busy'), 'true');
    assert.equal(copyRespBtn.textContent, 'Carregando…');

    rejectHar(new Error('HAR sem corpo'));
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(copyRespBtn.disabled, false);
    assert.equal(copyRespBtn.getAttribute('aria-busy'), null);
    assert.equal(copyRespBtn.textContent, 'Copiar Retorno');
    assert.equal(copyRespBtn.classList.contains('danger'), true);
    assert.match(netFeedback.innerHTML, /HAR sem corpo/);
  });
});
