'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {
  ROOT_DIR,
  createElementStub,
  createExtensionContext,
  createPageContext
} = require('./helpers');

function loadMainCtx() {
  return createExtensionContext(
    [
      'js/bridge.js',
      'js/ui-utils.js',
      'js/dump-sanitize.js',
      'js/dump-network.js',
      'js/network-monitor.js',
      'js/dump.js',
      'js/solicitacao.js',
      'js/form-events.js',
      'js/main.js'
    ],
    {
      autoCreateIds: [
        'btn-dump',
        'btn-copy-dump',
        'btn-read-history',
        'dump-opt-datasets',
        'dump-opt-rest',
        'dump-opt-responses',
        'dump-opt-noise',
        'dump-opt-logs',
        'net-monitor-list',
        'net-monitor-inspector',
        'net-monitor-status',
        'tab-btn-rede'
      ],
      globals: {
        dumpFields() {},
        copyDump() {},
        toggleHistory() {},
        invalidateFieldIndex() {},
        loadSolicitacao() {},
        loadFieldBrowser() {}
      }
    }
  );
}

describe('bridge.js (parseZoomConfig)', () => {
  it('interpreta JSON e sintaxe Fluig com aspas simples/chaves sem aspas e bloqueia poluicao __proto__', () => {
    const ctx = createExtensionContext(['js/bridge.js']);
    const vmObjectProto = vm.runInContext('Object.prototype', ctx);
    const parseZoomConfig = vm.runInContext(
      '(function () {\n' + ctx.PAGE_HELPERS + '\n  return parseZoomConfig;\n})()',
      ctx
    );

    const fromSingleQuotes = parseZoomConfig(
      "{datasetId:'colleague',displayKey:'colleagueName',resultFields:['colleagueId','colleagueName'],maxZoomValue:25,multiSelect:false}"
    );
    assert.equal(fromSingleQuotes.datasetId, 'colleague');
    assert.equal(fromSingleQuotes.displayKey, 'colleagueName');
    assert.deepEqual(Array.from(fromSingleQuotes.resultFields), ['colleagueId', 'colleagueName']);
    assert.equal(fromSingleQuotes.maxZoomValue, 25);
    assert.equal(fromSingleQuotes.multiSelect, false);

    // Tentativa de poluicao via __proto__ na sintaxe de aspas simples e via JSON
    const protoSingle = parseZoomConfig("{'__proto__':{'pollutedZoom':true},'datasetId':'ds_safe'}");
    assert.equal(({}).pollutedZoom, undefined);
    assert.equal(vmObjectProto.pollutedZoom, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(protoSingle, '__proto__'), true);
    assert.equal(Object.getPrototypeOf(protoSingle), vmObjectProto);
    assert.equal(protoSingle.datasetId, 'ds_safe');

    const protoJson = parseZoomConfig('{"__proto__":{"pollutedJson":true},"datasetId":"ds_json"}');
    assert.equal(({}).pollutedJson, undefined);
    assert.equal(vmObjectProto.pollutedJson, undefined);
    assert.equal(protoJson.datasetId, 'ds_json');

    assert.equal(parseZoomConfig(''), null);
    assert.equal(parseZoomConfig('invalid {'), null);
    assert.equal(parseZoomConfig('12345'), null);
  });
});

describe('dump.js (structureDump)', () => {
  it('estrutura campos, tabelas e orfaos com __proto__ e constructor sem poluir Object.prototype', () => {
    const ctx = createExtensionContext([
      'js/bridge.js',
      'js/ui-utils.js',
      'js/dump-sanitize.js',
      'js/dump-network.js',
      'js/dump.js'
    ]);
    const vmObjectProto = vm.runInContext('Object.prototype', ctx);

    const out = ctx.structureDump({
      capturedFrom: 'https://fluig.local/form',
      framesScanned: 2,
      entries: [
        { raw: '__proto__', name: '__proto__', value: 'valorProto', disabled: true, child: null, table: null },
        { raw: 'constructor', name: 'constructor', value: 'valorCtor', disabled: false, child: null, table: null },
        { raw: '__proto_____1', name: '__proto__', value: 'celula1', disabled: false, child: '1', table: '__proto__' },
        { raw: '__proto_____2', name: '__proto__', value: 'orfao', disabled: false, child: '2', table: null }
      ],
      logs: [{ frame: 'top', level: 'log', msg: 'ok' }]
    });

    assert.equal(({}).polluted, undefined);
    assert.equal(vmObjectProto.polluted, undefined);
    assert.equal(out.fields['__proto__'], 'valorProto');
    assert.equal(out.fields.constructor, 'valorCtor');
    assert.equal(out.tables['__proto__'][0]['__proto__'], 'celula1');
    assert.equal(out.childFieldsSemTabela['__proto_____2'], 'orfao');
    assert.deepEqual(Array.from(out.meta.disabled), ['__proto__']);
    assert.equal(out.meta.fieldCount, 2);
    assert.equal(out.meta.tableCount, 1);

    const roundTrip = JSON.parse(JSON.stringify(out));
    assert.equal(roundTrip.meta.logCount, 1);
  });
});

describe('solicitacao.js (joinMovimentos)', () => {
  it('ordena movimentos numericamente, resolve atividade/responsaveis, detecta atual e sinaliza truncated', () => {
    const ctx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/solicitacao.js']);

    const historyRows = [
      {
        'processHistoryPK.movementSequence': 10,
        stateSequence: 5,
        movementDate: '2026-01-02',
        movementHour: '14:30',
        active: 'false'
      },
      {
        'processHistoryPK.movementSequence': 2,
        stateSequence: 4,
        movementDate: Date.UTC(2026, 0, 1, 12, 0, 0),
        movementHour: '',
        active: 'false'
      }
    ];
    const taskRows = [
      { 'processTaskPK.movementSequence': '2', colleagueName: 'Ana' },
      { 'processTaskPK.movementSequence': 2, colleagueName: 'Ana' },
      { 'processTaskPK.movementSequence': 2, colleagueName: 'Bruno' },
      { 'processTaskPK.movementSequence': 10, colleagueId: 'carlos' }
    ];
    const stateRows = [
      { 'processStatePK.sequence': 4, stateDescription: 'Aprovar' },
      { sequence: '5', stateName: 'Finalizar' }
    ];

    const joined = ctx.joinMovimentos(historyRows, taskRows, stateRows, '10');
    assert.equal(joined.truncated, false);
    assert.equal(joined.movements.length, 2);

    assert.equal(joined.movements[0].sequence, '2');
    assert.equal(joined.movements[0].activity, '4 · Aprovar');
    assert.equal(joined.movements[0].responsible, 'Ana, Bruno');
    assert.equal(joined.movements[0].current, false);
    assert.match(joined.movements[0].date, /^\d{2}\/\d{2}\/2026$/);

    assert.equal(joined.movements[1].sequence, '10');
    assert.equal(joined.movements[1].activity, '5 · Finalizar');
    assert.equal(joined.movements[1].date, '2026-01-02');
    assert.equal(joined.movements[1].time, '14:30');
    assert.equal(joined.movements[1].responsible, 'carlos');
    assert.equal(joined.movements[1].current, true);

    const many = Array.from({ length: 200 }, (_, i) => ({ movementSequence: i + 1 }));
    assert.equal(ctx.joinMovimentos(many, [], [], null).truncated, true);
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.joinMovimentos(null, null, null, null))), {
      truncated: false,
      movements: []
    });
  });
});

describe('Contratos das expressoes injetadas', () => {
  it('FORM_EVENT_HOOK_EXPR e sincrono, sem fetch/XHR, idempotente e preserva retorno/erro', () => {
    const extCtx = createExtensionContext(['js/form-events.js']);
    const expr = extCtx.FORM_EVENT_HOOK_EXPR;

    assert.doesNotThrow(() => new vm.Script(expr));
    assert.equal(/\bfetch\b|\bXMLHttpRequest\b|\basync\b|\bawait\b/.test(expr), false);

    let callCount = 0;
    const childWin = {
      location: { pathname: '/webdesk/custom.html' },
      document: {},
      validateForm() {
        throw new Error('erro de validacao');
      }
    };
    const pageCtx = createPageContext({
      frames: [childWin],
      globals: {
        fetch() { throw new Error('fetch proibido em FORM_EVENT_HOOK_EXPR'); },
        XMLHttpRequest: function () { throw new Error('XHR proibido em FORM_EVENT_HOOK_EXPR'); },
        beforeSendValidate() {
          callCount++;
          return false;
        }
      }
    });
    pageCtx.frames.unshift(pageCtx.window); // cria ciclo: top.frames[0] === top
    childWin.frames = [pageCtx.window, childWin];

    const first = vm.runInContext(expr, pageCtx);
    assert.equal(first.frames, 2);
    assert.equal(first.installed, 2);
    assert.equal(callCount, 0); // nao invoca os eventos durante instalacao

    // Segunda execucao e idempotente e nao envolve de novo
    const second = vm.runInContext(expr, pageCtx);
    assert.equal(second.installed, 0);

    // Retorno original (false) preservado e erro relancado com registro
    assert.equal(pageCtx.beforeSendValidate(), false);
    assert.equal(callCount, 1);
    assert.throws(() => childWin.validateForm(), /erro de validacao/);

    const third = vm.runInContext(expr, pageCtx);
    const bsv = third.events.find((e) => e.name === 'beforeSendValidate');
    const vf = third.events.find((e) => e.name === 'validateForm');
    assert.equal(bsv.hits[0].count, 1);
    assert.ok(bsv.hits[0].lastAt > 0);
    assert.equal(vf.hits[0].count, 1);
    assert.equal(vf.hits[0].lastError, 'erro de validacao');
  });

  it('LOG_HOOK_EXPR e protegido contra ciclos de frames, frames cross-origin e idempotente', () => {
    const extCtx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dump-network.js', 'js/dump.js']);
    const expr = extCtx.LOG_HOOK_EXPR;

    assert.doesNotThrow(() => new vm.Script(expr));

    const origCalls = [];
    const childConsole = { log(...args) { origCalls.push(['child', ...args]); } };
    const childWin = {
      document: {},
      console: childConsole,
      addEventListener() {}
    };
    const crossOriginFrame = {
      get document() { throw new Error('Blocked cross-origin'); }
    };

    const pageCtx = createPageContext({
      console: {
        log(...args) { origCalls.push(['top', ...args]); },
        info() {},
        warn() {},
        error() {},
        debug() {}
      }
    });
    pageCtx.frames = [pageCtx.window, childWin, crossOriginFrame];
    childWin.frames = [pageCtx.window, childWin];

    const r1 = vm.runInContext(expr, pageCtx);
    assert.equal(r1.frames, 2);
    assert.equal(r1.installed, 2);

    // Segunda execucao e idempotente (installed: 0)
    const r2 = vm.runInContext(expr, pageCtx);
    assert.equal(r2.installed, 0);

    childWin.console.log('ola', { a: 1 });
    assert.equal(origCalls.length, 1);
    assert.equal(childWin.__FLUIG_DEBUG_LOGS__.length, 1);
    assert.equal(childWin.__FLUIG_DEBUG_LOGS__[0].msg, 'ola {"a":1}');

    // Em contexto de frame unico, logs do topo ficam em window.__FLUIG_DEBUG_LOGS__
    const singleCalls = [];
    const singleCtx = createPageContext({
      console: {
        log(...args) { singleCalls.push(args); },
        info() {},
        warn() {},
        error() {},
        debug() {}
      }
    });
    assert.equal(vm.runInContext(expr, singleCtx).installed, 1);
    assert.equal(vm.runInContext(expr, singleCtx).installed, 0);
    singleCtx.console.log('unico');
    assert.equal(singleCalls.length, 1);
    assert.equal(singleCtx.__FLUIG_DEBUG_LOGS__.length, 1);
    assert.equal(singleCtx.__FLUIG_DEBUG_LOGS__[0].msg, 'unico');
  });

  it('LOG_HOOK_EXPR isola __FLUIG_DEBUG_LOGS__ por frame quando ha 2 frames distintos', () => {
    const extCtx = createExtensionContext(['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dump-network.js', 'js/dump.js']);
    const expr = extCtx.LOG_HOOK_EXPR;

    const topCalls = [];
    const childCalls = [];
    const childWin = {
      document: {},
      console: {
        log(...args) { childCalls.push(['log', ...args]); },
        info(...args) { childCalls.push(['info', ...args]); },
        warn(...args) { childCalls.push(['warn', ...args]); },
        error(...args) { childCalls.push(['error', ...args]); },
        debug(...args) { childCalls.push(['debug', ...args]); }
      },
      addEventListener() {}
    };

    const pageCtx = createPageContext({
      frames: [childWin],
      console: {
        log(...args) { topCalls.push(['log', ...args]); },
        info(...args) { topCalls.push(['info', ...args]); },
        warn(...args) { topCalls.push(['warn', ...args]); },
        error(...args) { topCalls.push(['error', ...args]); },
        debug(...args) { topCalls.push(['debug', ...args]); }
      }
    });

    const res = vm.runInContext(expr, pageCtx);
    assert.equal(res.frames, 2);
    assert.equal(res.installed, 2);

    pageCtx.console.log('msg-topo');
    childWin.console.warn('msg-filho');

    assert.equal(topCalls.length, 1);
    assert.equal(childCalls.length, 1);
    assert.equal(pageCtx.__FLUIG_DEBUG_LOGS__.length, 1);
    assert.equal(pageCtx.__FLUIG_DEBUG_LOGS__[0].level, 'log');
    assert.equal(pageCtx.__FLUIG_DEBUG_LOGS__[0].msg, 'msg-topo');
    assert.equal(childWin.__FLUIG_DEBUG_LOGS__.length, 1);
    assert.equal(childWin.__FLUIG_DEBUG_LOGS__[0].level, 'warn');
    assert.equal(childWin.__FLUIG_DEBUG_LOGS__[0].msg, 'msg-filho');
  });

  it('buildFocusElementExpr preserva e restaura outline original apos cliques duplos rapidos', () => {
    const extCtx = createExtensionContext(['js/bridge.js', 'js/page-find.js']);
    const expr = extCtx.buildFocusElementExpr('campo_foco');
    assert.doesNotThrow(() => new vm.Script(expr));

    const el = createElementStub('input', 'campo_foco');
    el.setAttribute('name', 'campo_foco');
    el.offsetParent = {};
    el.style.outline = '2px dashed #abc';
    el.style.outlineOffset = '4px';
    el.style.boxShadow = '0 0 1px #000';
    el.style.transition = 'all 100ms';

    let nextTimerId = 1;
    const activeTimers = new Map();
    const clearedIds = [];

    const pageCtx = createPageContext({
      querySelectorAll(sel) {
        if (sel === 'input, select, textarea, span[name]') { return [el]; }
        return [];
      },
      setTimeout(fn, delay) {
        const id = nextTimerId++;
        activeTimers.set(id, { fn, delay });
        return id;
      },
      clearTimeout(id) {
        clearedIds.push(id);
        activeTimers.delete(id);
      }
    });

    // Primeiro clique
    const r1 = vm.runInContext(expr, pageCtx);
    assert.equal(r1.ok, true);
    assert.equal(el.style.outline, '3px solid #016a71');
    assert.equal(el.__fluigOrigOutline, '2px dashed #abc');
    assert.equal(el.__fluigOrigOutlineOffset, '4px');
    const firstFocusTimerId = el.__fluigFocusTimer;
    assert.ok(firstFocusTimerId != null);

    // Segundo clique rapido antes de o timer expirar
    const r2 = vm.runInContext(expr, pageCtx);
    assert.equal(r2.ok, true);
    assert.equal(clearedIds.includes(firstFocusTimerId), true);
    assert.notEqual(el.__fluigFocusTimer, firstFocusTimerId);
    assert.equal(el.__fluigOrigOutline, '2px dashed #abc');
    assert.equal(el.style.outline, '3px solid #016a71');

    // Executa todos os timers ainda ativos (o primeiro foco foi cancelado)
    for (const entry of Array.from(activeTimers.values())) {
      entry.fn();
    }

    assert.equal(el.style.outline, '2px dashed #abc');
    assert.equal(el.style.outlineOffset, '4px');
    assert.equal(el.style.boxShadow, '0 0 1px #000');
    assert.equal(el.style.transition, 'all 100ms');
    assert.equal(el.__fluigFocusTimer, undefined);
    assert.equal(el.__fluigOrigOutline, undefined);
  });

  it('buildDumpExpr e buildFindExpr detectam tabela via table[tablename] ou table[id]', () => {
    const extCtx = createExtensionContext([
      'js/bridge.js',
      'js/page-find.js',
      'js/ui-utils.js',
      'js/dump-sanitize.js',
      'js/dump-network.js',
      'js/dump.js'
    ]);
    const dumpExpr = extCtx.buildDumpExpr();
    const findExpr = extCtx.buildFindExpr('item___1');
    assert.doesNotThrow(() => new vm.Script(dumpExpr));
    assert.doesNotThrow(() => new vm.Script(findExpr));

    const tableById = createElementStub('table', 'tb_itens_id');
    const inputInIdTable = createElementStub('input', 'item___1');
    inputInIdTable.setAttribute('name', 'item___1');
    inputInIdTable.value = 'abc';
    inputInIdTable.closest = (sel) => (sel === 'table[id]' ? tableById : null);

    const pageCtx = createPageContext({
      querySelectorAll(sel) {
        if (sel === 'input, select, textarea, span[name]') { return [inputInIdTable]; }
        return [];
      }
    });

    const dumpRes = vm.runInContext(dumpExpr, pageCtx);
    assert.equal(dumpRes.entries.length, 1);
    assert.equal(dumpRes.entries[0].table, 'tb_itens_id');

    const findRes = vm.runInContext(findExpr, pageCtx);
    assert.equal(findRes.matches.length, 1);
    assert.equal(findRes.matches[0].table, 'tb_itens_id');
  });

  it('buildFormEventsStartExpr compila e respeita skipCatalog e fallback de scripts', async () => {
    const extCtx = createExtensionContext(['js/form-events.js']);

    const skipExpr = extCtx.buildFormEventsStartExpr('job-skip', { skipCatalog: true });
    assert.doesNotThrow(() => new vm.Script(skipExpr));

    const pageSkip = createPageContext({
      globals: {
        fetch() { throw new Error('nao deve chamar fetch com skipCatalog'); },
        beforeSendValidate() {}
      }
    });
    const startedSkip = vm.runInContext(skipExpr, pageSkip);
    assert.equal(startedSkip.ok, true);
    assert.equal(pageSkip.__FLUIG_DEBUG_DS__['job-skip'].status, 'ok');
    assert.equal(pageSkip.__FLUIG_DEBUG_DS__['job-skip'].skippedCatalog, true);
    assert.equal(pageSkip.__FLUIG_DEBUG_DS__['job-skip'].catalog, null);

    // Caso sem catalogo: var inputFields nao conta; function validateForm conta
    const fullExpr = extCtx.buildFormEventsStartExpr('job-full', { skipCatalog: false });
    assert.doesNotThrow(() => new vm.Script(fullExpr));

    const fakeScriptVar = createElementStub('script');
    fakeScriptVar.textContent = 'var inputFields = document.getElementsByTagName("input");';
    const fakeScriptFn = createElementStub('script');
    fakeScriptFn.textContent = 'function validateForm(form) { return true; }';
    const fakePortalScript = createElementStub('script');
    fakePortalScript.textContent = 'function displayFields(form) {}';

    const childFormFrame = {
      location: { pathname: '/webdesk/form.html' },
      document: {
        querySelectorAll(sel) {
          if (sel === 'script') { return [fakeScriptVar, fakeScriptFn]; }
          return [];
        }
      }
    };
    const pageFull = createPageContext({
      // Em pageworkflowview, scripts do topo fora de widget sao ignorados; apenas os do iframe entram
      querySelectorAll(sel) {
        if (sel === 'script') { return [fakePortalScript]; }
        return [];
      },
      frames: [childFormFrame]
    });
    const startedFull = vm.runInContext(fullExpr, pageFull);
    assert.equal(startedFull.ok, true);

    await new Promise((resolve) => setTimeout(resolve, 10));
    const job = pageFull.__FLUIG_DEBUG_DS__['job-full'];
    assert.equal(job.status, 'ok');
    assert.equal(job.scripts.length, 1);
    assert.deepEqual(Array.from(job.scripts[0].defines), ['validateForm']);

    // Caso com catalogo SOAP via fetch
    const soapExpr = extCtx.buildFormEventsStartExpr('job-soap', { skipCatalog: false });
    const pageSoap = createPageContext({
      globals: {
        WCMAPI: { tenantCode: '1' },
        ECM: { workflowView: { formId: '42' } },
        fetch: async () => ({
          ok: true,
          text: async () => '<soap><eventId>displayFields</eventId><eventId>bad-id!</eventId></soap>'
        }),
        DOMParser: class {
          parseFromString() {
            return {
              getElementsByTagName() {
                return [
                  { localName: 'eventId', textContent: 'displayFields' },
                  { localName: 'eventId', textContent: 'bad-id!' }
                ];
              }
            };
          }
        }
      }
    });
    vm.runInContext(soapExpr, pageSoap);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const soapJob = pageSoap.__FLUIG_DEBUG_DS__['job-soap'];
    assert.equal(soapJob.status, 'ok');
    assert.deepEqual(Array.from(soapJob.catalog), ['displayFields']);
    assert.deepEqual(Array.from(soapJob.scripts), []);
  });

  it('PAGE_SIG_EXPR compila, detecta Fluig em janela/iframe, tolera ciclos e altera sig', () => {
    const extCtx = loadMainCtx();
    const expr = extCtx.PAGE_SIG_EXPR;

    assert.doesNotThrow(() => new vm.Script(expr));

    const nonFluigCtx = createPageContext();
    const nonRes = vm.runInContext(expr, nonFluigCtx);
    assert.equal(nonRes.isFluig, false);
    assert.ok(nonRes.sig.length > 0);

    const childWin = {
      WCMAPI: { tenantCode: '1' },
      location: { pathname: '/form.html', search: '?v=1' },
      document: {
        querySelectorAll(sel) {
          if (sel.indexOf('wcm-widget-class') >= 0) { return [{ id: 'w1' }]; }
          if (sel.indexOf('input[name]') >= 0) { return [{ getAttribute: () => 'campoA' }]; }
          return [];
        }
      }
    };
    const iframeEl = {
      getAttribute(attr) { return attr === 'src' ? '/form.html?v=1' : null; },
      contentWindow: childWin
    };
    const crossOriginEl = {
      getAttribute(attr) { return attr === 'src' ? 'https://outro.local' : null; },
      get contentWindow() { throw new Error('cross-origin'); }
    };

    const fluigCtx = createPageContext({
      iframeElements: [iframeEl, crossOriginEl]
    });
    // Cria ciclo do iframe de volta para o topo
    childWin.document.querySelectorAll_orig = childWin.document.querySelectorAll;
    const prevQsa = childWin.document.querySelectorAll;
    childWin.document.querySelectorAll = (sel) => {
      if (sel === 'iframe, frame') {
        return [{ getAttribute: () => '/', contentWindow: fluigCtx.window }];
      }
      return prevQsa(sel);
    };

    const fluigRes1 = vm.runInContext(expr, fluigCtx);
    assert.equal(fluigRes1.isFluig, true);

    childWin.location.search = '?v=2';
    const fluigRes2 = vm.runInContext(expr, fluigCtx);
    assert.notEqual(fluigRes1.sig, fluigRes2.sig);
  });

  it('buildDsJobPollExpr compila, le jobs em iframe, preserva pending e limpa ao finalizar', () => {
    const extCtx = createExtensionContext(['js/bridge.js']);
    const expr = extCtx.buildDsJobPollExpr('ds-1');

    assert.doesNotThrow(() => new vm.Script(expr));

    const pageCtx = createPageContext();
    assert.equal(vm.runInContext(expr, pageCtx).status, 'missing');

    const childWin = {
      document: {},
      __FLUIG_DEBUG_DS__: {
        'ds-1': { status: 'pending' }
      }
    };
    pageCtx.frames = [pageCtx, childWin];

    assert.equal(vm.runInContext(expr, pageCtx).status, 'pending');
    assert.ok(childWin.__FLUIG_DEBUG_DS__['ds-1']);

    childWin.__FLUIG_DEBUG_DS__['ds-1'] = { status: 'ok', rows: [[1, 2]] };
    const done = vm.runInContext(expr, pageCtx);
    assert.equal(done.status, 'ok');
    assert.deepEqual(Array.from(done.rows[0]), [1, 2]);
    assert.equal(childWin.__FLUIG_DEBUG_DS__, undefined);
  });
});

describe('textarea-history.js e main.js (Undo/Redo multi-textarea e clearTextareaHistory)', () => {
  it('clearTextareaHistory limpa o historico acumulado', () => {
    const ctx = createExtensionContext(['js/ui-utils.js', 'js/textarea-history.js']);
    const ta = createElementStub('textarea', 'match-val-match-card-0');
    ta.value = 'v0';
    ctx.initTextareaHistory(ta, 'v0');
    ta.value = 'v1';
    ctx.recordTextareaSnapshot(ta);

    assert.equal(ctx.performUndo(ta), true);
    assert.equal(ta.value, 'v0');
    assert.equal(Object.keys(ctx.textareaHistory).length, 1);

    ctx.clearTextareaHistory();
    assert.equal(Object.keys(ctx.textareaHistory).length, 0);
    assert.equal(ctx.performRedo(ta), false);
  });

  it('main.js mantem timers de debounce por textarea e limpa historico/timers em onNavigated', () => {
    const { createDocumentStub, createChromeStub } = require('./helpers');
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
        'net-monitor-list',
        'net-monitor-inspector',
        'net-monitor-status',
        'tab-btn-rede'
      ]
    });
    const docListeners = new Map();
    const origAdd = doc.addEventListener.bind(doc);
    doc.addEventListener = (type, fn) => {
      if (!docListeners.has(type)) { docListeners.set(type, []); }
      docListeners.get(type).push(fn);
      origAdd(type, fn);
    };
    doc.dispatchEvent = (ev) => {
      for (const fn of (docListeners.get(ev.type) || [])) { fn(ev); }
    };

    const chrome = createChromeStub();
    let nextTimerId = 1;
    const activeTimers = new Map();
    const clearedIds = [];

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
        setTimeout(fn, delay) {
          const id = nextTimerId++;
          activeTimers.set(id, { fn, delay });
          return id;
        },
        clearTimeout(id) {
          clearedIds.push(id);
          activeTimers.delete(id);
        },
        globals: {
          dumpFields() {},
          copyDump() {},
          toggleHistory() {},
          invalidateFieldIndex() {},
          loadSolicitacao() {},
          loadFieldBrowser() {}
        }
      }
    );

    const ta1 = createElementStub('textarea', 'match-val-match-card-0');
    ta1.classList.add('match-textarea');
    ta1.value = 'inicial1';
    ctx.initTextareaHistory(ta1, 'inicial1');

    const ta2 = createElementStub('textarea', 'match-val-match-card-1');
    ta2.classList.add('match-textarea');
    ta2.value = 'inicial2';
    ctx.initTextareaHistory(ta2, 'inicial2');

    // Edita dois textareas em < 250ms: ambos devem preservar seus timers independentes
    ta1.value = 'editado1';
    doc.dispatchEvent({ type: 'input', target: ta1 });
    ta2.value = 'editado2';
    doc.dispatchEvent({ type: 'input', target: ta2 });

    const pendingIds = Object.keys(ctx.taDebounceTimers).map((k) => ctx.taDebounceTimers[k]);
    assert.equal(pendingIds.length, 2);

    for (const id of pendingIds) {
      const entry = activeTimers.get(id);
      assert.ok(entry);
      entry.fn();
      activeTimers.delete(id);
    }

    assert.equal(ctx.performUndo(ta1), true);
    assert.equal(ta1.value, 'inicial1');
    assert.equal(ctx.performUndo(ta2), true);
    assert.equal(ta2.value, 'inicial2');

    // Agenda novo debounce pendente e simula navegacao
    ta1.value = 'pendente';
    doc.dispatchEvent({ type: 'input', target: ta1 });
    const pendingBeforeNav = ctx.taDebounceTimers[ta1.id];
    assert.ok(pendingBeforeNav != null);

    chrome._listeners.navigated[0]();
    assert.equal(clearedIds.includes(pendingBeforeNav), true);
    assert.equal(Object.keys(ctx.taDebounceTimers).length, 0);
    assert.equal(Object.keys(ctx.textareaHistory).length, 0);
  });
});

describe('Integridade de manifest.json, panel.html e devtools.html', () => {
  function extractLocalRefs(htmlText) {
    const refs = [];
    const scriptRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
    const linkRe = /<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi;
    let m;
    while ((m = scriptRe.exec(htmlText)) !== null) { refs.push({ tag: 'script', ref: m[1] }); }
    while ((m = linkRe.exec(htmlText)) !== null) { refs.push({ tag: 'link', ref: m[1] }); }
    return refs;
  }

  it('manifest.json e valido e aponta para devtools_page e icones existentes', () => {
    const manifestPath = path.join(ROOT_DIR, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.devtools_page);
    assert.equal(fs.existsSync(path.join(ROOT_DIR, manifest.devtools_page)), true);

    const icons = manifest.icons || {};
    assert.ok(Object.keys(icons).length > 0);
    for (const [size, rel] of Object.entries(icons)) {
      const abs = path.join(ROOT_DIR, rel);
      assert.equal(fs.existsSync(abs), true, `Icone ${size} ausente: ${rel}`);
      assert.ok(fs.statSync(abs).size > 0, `Icone ${size} vazio: ${rel}`);
    }
  });

  it('todos os <script src> e <link href> de panel.html e devtools.html existem e scripts sao JS valido', () => {
    for (const htmlName of ['panel.html', 'devtools.html']) {
      const htmlPath = path.join(ROOT_DIR, htmlName);
      const html = fs.readFileSync(htmlPath, 'utf8');
      const refs = extractLocalRefs(html);
      assert.ok(refs.length > 0, `${htmlName} deve possuir referencias locais`);

      const seenScripts = new Set();
      const scriptRefs = [];
      for (const { tag, ref } of refs) {
        assert.equal(/^https?:\/\//i.test(ref), false, `Referencia externa nao esperada em ${htmlName}: ${ref}`);
        const abs = path.resolve(ROOT_DIR, ref);
        assert.equal(abs.startsWith(ROOT_DIR + path.sep), true, `Referencia fora do repo: ${ref}`);
        assert.equal(fs.existsSync(abs), true, `Arquivo referenciado em ${htmlName} nao existe: ${ref}`);

        if (tag === 'script') {
          assert.equal(seenScripts.has(ref), false, `Script duplicado em ${htmlName}: ${ref}`);
          seenScripts.add(ref);
          scriptRefs.push(ref);
          const code = fs.readFileSync(abs, 'utf8');
          assert.doesNotThrow(() => new vm.Script(code, { filename: abs }), `Erro de sintaxe em ${ref}`);
        }
      }

      if (htmlName === 'panel.html') {
        assert.equal(scriptRefs[0], 'js/bridge.js');
        assert.equal(scriptRefs[scriptRefs.length - 1], 'js/main.js');
      }
      if (htmlName === 'devtools.html') {
        assert.equal(scriptRefs.includes('js/form-events.js'), true);
        assert.equal(scriptRefs[scriptRefs.length - 1], 'devtools.js');
      }
    }
  });
});
