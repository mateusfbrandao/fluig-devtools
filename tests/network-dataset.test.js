'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createExtensionContext, createChromeStub } = require('./helpers');

function loadNetCtx(options = {}) {
  return createExtensionContext(
    ['js/bridge.js', 'js/ui-utils.js', 'js/dump-network.js', 'js/network-monitor.js'],
    options
  );
}

function loadDatasetCtx(options = {}) {
  return createExtensionContext(
    ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
    options
  );
}

function makeHarEntry({
  url = 'https://fluig.local/api/public/ecm/dataset/datasets',
  method = 'POST',
  status = 200,
  startedDateTime = '2026-01-01T10:00:00.000Z',
  resourceType = 'xhr',
  postText = null,
  mimeType = 'application/json',
  body = '{}'
} = {}) {
  return {
    _resourceType: resourceType,
    startedDateTime,
    time: 12,
    request: {
      method,
      url,
      postData: postText != null ? { text: postText } : undefined
    },
    response: {
      status,
      bodySize: body.length,
      content: { mimeType, size: body.length }
    },
    getContent(cb) {
      cb(body, 'utf-8');
    }
  };
}

describe('dump-network.js (parseDatasetCall, summarizeDatasetResponse)', () => {
  it('parseDatasetCall extrai dataset, fields, constraints e order de POST e query string', () => {
    const ctx = loadNetCtx();

    const postInfo = ctx.parseDatasetCall({
      request: {
        url: 'https://fluig.local/api/public/ecm/dataset/datasets',
        postData: {
          text: JSON.stringify({
            name: 'colleague',
            fields: ['colleagueId', 'colleagueName'],
            constraints: [
              { _field: 'active', _initialValue: 'true', _finalValue: 'true', _type: 1 },
              { fieldName: 'colleagueName', initialValue: 'Ana', finalValue: 'Ana', type: 2, likeSearch: true },
              null
            ],
            order: ['colleagueName']
          })
        }
      }
    });

    assert.equal(postInfo.dataset, 'colleague');
    assert.deepEqual(Array.from(postInfo.fields), ['colleagueId', 'colleagueName']);
    assert.deepEqual(Array.from(postInfo.order), ['colleagueName']);
    assert.equal(postInfo.constraints.length, 2);
    assert.equal(postInfo.constraints[0].type, 'MUST');
    assert.equal(postInfo.constraints[1].type, 'SHOULD');
    assert.equal(postInfo.constraints[1].like, true);

    const getInfo = ctx.parseDatasetCall({
      request: {
        url: 'https://fluig.local/dataset/search?datasetId=workflowProcess&fields=status,version'
      }
    });
    assert.equal(getInfo.dataset, 'workflowProcess');
    assert.deepEqual(Array.from(getInfo.fields), ['status', 'version']);
  });

  it('parseDatasetCall ignora constraints/fields/order nao-array e body/name invalidos', () => {
    const ctx = loadNetCtx();

    const weird = ctx.parseDatasetCall({
      request: {
        url: 'https://fluig.local/api/public/ecm/dataset/datasets',
        postData: {
          text: JSON.stringify({
            name: { nested: 'bad' },
            fields: { length: 2, 0: 'a', 1: 'b' },
            constraints: 'colleagueId=1',
            order: 123
          })
        }
      }
    });

    assert.equal(weird.dataset, undefined);
    assert.equal(weird.fields, undefined);
    assert.equal(weird.constraints, undefined);
    assert.equal(weird.order, undefined);

    const arrBody = ctx.parseDatasetCall({
      request: {
        url: 'https://fluig.local/api/public/ecm/dataset/datasets/meuDataset',
        postData: { text: '["not-an-object"]' }
      }
    });
    assert.equal(arrBody.dataset, 'meuDataset');
    assert.equal(arrBody.fields, undefined);
  });

  it('summarizeDatasetResponse lida com payloads maliciosos e formatos variados', () => {
    const ctx = loadNetCtx();

    // columns array-like com XSS em length, mas values[0] e objeto valido
    const xssColsWithRowObj = ctx.summarizeDatasetResponse({
      columns: { length: '<img onerror=1>' },
      values: [{ nome: 'Alice', idade: 30 }]
    });
    assert.equal(xssColsWithRowObj.rowCount, 1);
    assert.deepEqual(Array.from(xssColsWithRowObj.columns), ['nome', 'idade']);

    // columns array-like com XSS e values: [null]
    const xssColsWithNull = ctx.summarizeDatasetResponse({
      columns: { length: '<img onerror=1>' },
      values: [null]
    });
    assert.equal(xssColsWithNull.rowCount, 1);
    assert.equal(xssColsWithNull.columns, undefined);
    assert.deepEqual(Array.from(xssColsWithNull.sample), [null]);

    // values: [[1, 2]] sem columns nao deve gerar columns ['0', '1']
    const matrixValues = ctx.summarizeDatasetResponse({
      values: [[1, 2]]
    });
    assert.equal(matrixValues.rowCount, 1);
    assert.equal(matrixValues.columns, undefined);
    assert.deepEqual(Array.from(matrixValues.sample[0]), [1, 2]);

    // Truncamento acima de NET_LIMITS.sampleRows (10)
    const many = Array.from({ length: 15 }, (_, i) => ({ id: i }));
    const truncated = ctx.summarizeDatasetResponse({ content: { columns: ['id'], values: many } });
    assert.equal(truncated.rowCount, 15);
    assert.equal(truncated.sample.length, 10);
    assert.equal(truncated.sampleTruncated, true);

    assert.equal(ctx.summarizeDatasetResponse(null), null);
    assert.equal(ctx.summarizeDatasetResponse({ values: 'invalid' }), null);
  });
});

describe('dataset-inspect.js (dsMaskRows)', () => {
  it('mascara cpf e protege Object.prototype contra coluna __proto__', () => {
    const ctx = loadDatasetCtx();
    const vmObjectProto = vm.runInContext('Object.prototype', ctx);

    const cols = ['__proto__', 'cpf', 'nome'];
    const rows = [
      ['tentativa-proto', '123.456.789-00', 'Maria'],
      [null, '98765432100', '']
    ];

    const out = ctx.dsMaskRows(cols, rows);

    assert.equal(({}).polluted, undefined);
    assert.equal(vmObjectProto.polluted, undefined);
    assert.equal(out.length, 2);
    assert.deepEqual(Array.from(out[0]), ['tentativa-proto', '***', 'Maria']);
    assert.deepEqual(Array.from(out[1]), ['', '***', '']);
  });
});

describe('network-monitor.js (netBootBuffer, onFluigStateChange, poda e getters)', () => {
  it('armazena chamadas em netBootBuffer enquanto estado e unknown e drena em onFluigStateChange(true)', () => {
    const harEntries = [
      makeHarEntry({
        url: 'https://fluig.local/api/public/ecm/dataset/datasets?datasetId=harDs',
        startedDateTime: '2026-01-01T10:00:05.000Z'
      })
    ];
    const chrome = createChromeStub({
      getHAR(cb) { cb({ entries: harEntries }); }
    });
    const ctx = loadNetCtx({ chrome, autoCreateIds: ['tab-btn-rede', 'net-monitor-status', 'net-monitor-list', 'net-monitor-inspector'] });

    assert.equal(ctx.netFluigState, 'unknown');

    // Chamada estatica nao entra no buffer
    assert.equal(ctx.createNetMonitorItem(makeHarEntry({ url: 'https://fluig.local/app.js' })), null);
    assert.equal(ctx.netBootBuffer.length, 0);

    // Chamada de API entra no buffer
    const apiEntry = makeHarEntry({
      url: 'https://fluig.local/api/public/ecm/dataset/datasets?datasetId=bootDs',
      startedDateTime: '2026-01-01T10:00:01.000Z'
    });
    assert.equal(ctx.createNetMonitorItem(apiEntry), null);
    assert.equal(ctx.netBootBuffer.length, 1);
    assert.equal(ctx.netMonitorItems.length, 0);

    // Transicao para fluig drena o buffer e sincroniza HAR sem duplicar
    ctx.onFluigStateChange(true);
    assert.equal(ctx.netFluigState, 'fluig');
    assert.equal(ctx.netBootBuffer.length, 0);
    assert.equal(ctx.netMonitorItems.length, 2);
    assert.equal(ctx.netMonitorItems[0].datasetInfo.dataset, 'bootDs');
    assert.equal(ctx.netMonitorItems[1].datasetInfo.dataset, 'harDs');
  });

  it('descarta netBootBuffer e ignora novas entradas em onFluigStateChange(false)', () => {
    const ctx = loadNetCtx();
    ctx.createNetMonitorItem(makeHarEntry({ url: 'https://fluig.local/api/v1/ping' }));
    assert.equal(ctx.netBootBuffer.length, 1);

    ctx.onFluigStateChange(false);
    assert.equal(ctx.netFluigState, 'non-fluig');
    assert.equal(ctx.netBootBuffer.length, 0);

    const res = ctx.createNetMonitorItem(makeHarEntry({ url: 'https://fluig.local/api/v1/after' }));
    assert.equal(res, null);
    assert.equal(ctx.netMonitorItems.length, 0);
  });

  it('poda netMonitorSeen e avanca netMonitorCutoffMs ao exceder NET_MONITOR_MAX', () => {
    const ctx = loadNetCtx();
    ctx.netFluigState = 'fluig';

    const max = ctx.NET_MONITOR_MAX; // 300
    const baseMs = Date.parse('2026-01-01T10:00:00.000Z');

    for (let i = 0; i < max; i++) {
      const e = makeHarEntry({
        url: `https://fluig.local/api/v1/item/${i}`,
        startedDateTime: new Date(baseMs + i * 1000).toISOString()
      });
      const item = ctx.createNetMonitorItem(e);
      assert.ok(item);
    }

    assert.equal(ctx.netMonitorItems.length, max);
    const firstKey = ctx.netMonitorItems[0]._key;
    const firstMs = ctx.netMonitorItems[0]._startedMs;
    assert.equal(Object.prototype.hasOwnProperty.call(ctx.netMonitorSeen, firstKey), true);
    assert.equal(ctx.netMonitorCutoffMs, 0);

    // Entrada #301 provoca eviccao da #1, poda em netMonitorSeen e atualiza netMonitorCutoffMs
    const overflow = ctx.createNetMonitorItem(makeHarEntry({
      url: 'https://fluig.local/api/v1/item/300',
      startedDateTime: new Date(baseMs + max * 1000).toISOString()
    }));
    assert.ok(overflow);
    assert.equal(ctx.netMonitorItems.length, max);
    assert.equal(overflow._evictedId, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(ctx.netMonitorSeen, firstKey), false);
    assert.equal(ctx.netMonitorCutoffMs, firstMs);

    // Tentativa de reinserir a entrada podada (ou mais antiga que cutoff) e bloqueada pelo cutoff
    const replayed = ctx.createNetMonitorItem(makeHarEntry({
      url: 'https://fluig.local/api/v1/item/0',
      startedDateTime: new Date(firstMs).toISOString()
    }));
    assert.equal(replayed, null);
  });

  it('tolera entradas com getters que lancam erro sem derrubar createNetMonitorItem, handleNetRequestFinished ou HAR', () => {
    const badEntry = {
      _resourceType: 'xhr',
      startedDateTime: '2026-01-01T10:00:00.000Z',
      get request() { throw new Error('getter request falhou'); }
    };
    const badUrlEntry = {
      _resourceType: 'xhr',
      startedDateTime: '2026-01-01T10:00:00.000Z',
      request: {
        method: 'GET',
        get url() { throw new Error('getter url falhou'); }
      }
    };
    const goodEntry = makeHarEntry({
      url: 'https://fluig.local/api/v1/ok',
      startedDateTime: '2026-01-01T10:00:02.000Z'
    });

    const chrome = createChromeStub({
      getHAR(cb) { cb({ entries: [badEntry, badUrlEntry, goodEntry] }); }
    });
    const ctx = loadNetCtx({ chrome });

    ctx.netFluigState = 'fluig';
    assert.equal(ctx.createNetMonitorItem(badEntry), null);
    assert.equal(ctx.createNetMonitorItem(badUrlEntry), null);
    assert.doesNotThrow(() => ctx.handleNetRequestFinished(badEntry));

    ctx.loadNetworkMonitorFromHar();
    assert.equal(ctx.netMonitorItems.length, 1);
    assert.equal(ctx.netMonitorItems[0].path, '/api/v1/ok');
  });
});
