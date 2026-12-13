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

function hexLuminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(fgHex, bgHex) {
  const l1 = hexLuminance(fgHex);
  const l2 = hexLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('Layout & Responsividade (F2, F3, F6, F7, F12, F13)', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('F2 e F3: #tab-dados usa overflow-y: auto apenas no tab-panel, sem scroll aninhado em > section, e preserva altura minima de #ds-result', () => {
    assert.doesNotMatch(panelCss, /#tab-dados:not\(\[hidden\]\)\s*\{[^}]*overflow:\s*hidden/);
    assert.doesNotMatch(panelCss, /#tab-dados:not\(\[hidden\]\)\s*>\s*section\s*\{[^}]*overflow:\s*hidden/);
    assert.doesNotMatch(panelCss, /#tab-dados:not\(\[hidden\]\)\s*>\s*section\s*\{[^}]*overflow-y:\s*auto/);
    assert.match(panelCss, /#tab-dados:not\(\[hidden\]\)\s*\{[^}]*overflow-y:\s*auto/);
    assert.match(panelCss, /#tab-dados\s+#ds-result\.out\s*\{[^}]*min-height:\s*(?:1[4-9]\d|[2-9]\d\d)px/);
  });

  it('F6: #net-monitor-inspector inicia com hidden e .dg-inspector:empty fica oculto', () => {
    assert.match(panelHtml, /<div\b[^>]*id="net-monitor-inspector"[^>]*\bhidden\b/);
    assert.match(panelCss, /\.dg-inspector:empty\s*\{\s*display:\s*none;\s*\}/);

    const badge = createElementStub('span', 'net-tab-badge');
    badge.hidden = true;
    const insp = createElementStub('div', 'net-monitor-inspector');
    insp.hidden = true;
    const doc = createDocumentStub({
      autoCreateIds: ['net-monitor-status', 'net-monitor-list', 'tab-btn-rede'],
      elements: {
        'net-tab-badge': badge,
        'net-monitor-inspector': insp
      }
    });
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-network.js', 'js/network-monitor.js'],
      { document: doc, chrome: createChromeStub() }
    );
    ctx.netFluigState = 'fluig';
    const item = ctx.createNetMonitorItem({
      _resourceType: 'xhr',
      startedDateTime: '2026-01-01T10:00:00.000Z',
      time: 10,
      request: { method: 'GET', url: 'https://fluig.local/api/v1/test' },
      response: { status: 200, content: { mimeType: 'application/json', size: 2 } }
    });
    assert.ok(item);

    ctx.renderNetworkMonitor();
    assert.equal(insp.hidden, true);
    assert.equal(insp.innerHTML, '');

    ctx.selectNetMonitorItem(item.id);
    assert.equal(insp.hidden, false);
    assert.notEqual(insp.innerHTML, '');

    ctx.clearNetworkMonitor();
    assert.equal(insp.hidden, true);
    assert.equal(insp.innerHTML, '');
  });

  it('F7: telas baixas (max-height: 560px) ampliam #net-monitor-inspector e reduzem min-height de .net-resp-textarea', () => {
    assert.match(
      panelCss,
      /@media\s*\(max-height:\s*560px\)\s*\{[\s\S]*?#net-monitor-inspector\s*\{[^}]*max-height:\s*60%;[\s\S]*?\.net-resp-textarea\s*\{[^}]*min-height:\s*80px;/
    );
  });

  it('F12: tab-bar usa grid 3 colunas em <=560px e badge numerico tabular-nums sem reescrever o rotulo', () => {
    assert.match(
      panelCss,
      /@media\s*\(max-width:\s*560px\)\s*\{[\s\S]*?\.tab-bar\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*1fr\);/
    );
    assert.match(panelCss, /\.tab-badge\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/);
    assert.match(
      panelHtml,
      /<button[^>]*id="tab-btn-rede"[^>]*>Rede Fluig\s*<span[^>]*class="tab-badge"[^>]*id="net-tab-badge"[^>]*hidden><\/span><\/button>/
    );

    const btnRede = createElementStub('button', 'tab-btn-rede');
    btnRede.textContent = 'Rede Fluig';
    const badge = createElementStub('span', 'net-tab-badge');
    badge.hidden = true;
    const doc = createDocumentStub({
      autoCreateIds: ['net-monitor-status', 'net-monitor-list', 'net-monitor-inspector'],
      elements: {
        'tab-btn-rede': btnRede,
        'net-tab-badge': badge
      }
    });
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-network.js', 'js/network-monitor.js'],
      { document: doc, chrome: createChromeStub() }
    );
    ctx.netFluigState = 'fluig';
    ctx.updateNetTabBadge();
    assert.equal(badge.hidden, true);
    assert.equal(badge.textContent, '');
    assert.equal(btnRede.textContent, 'Rede Fluig');

    ctx.createNetMonitorItem({
      _resourceType: 'xhr',
      startedDateTime: '2026-01-01T10:00:01.000Z',
      time: 8,
      request: { method: 'GET', url: 'https://fluig.local/api/v1/ping' },
      response: { status: 200, content: { mimeType: 'application/json', size: 2 } }
    });
    ctx.updateNetTabBadge();
    assert.equal(badge.hidden, false);
    assert.equal(badge.textContent, '1');
    assert.equal(btnRede.textContent, 'Rede Fluig');

    ctx.clearNetworkMonitor();
    assert.equal(badge.hidden, true);
    assert.equal(badge.textContent, '');
  });

  it('F13: .dump-options agrupa sub-opcoes de rede, alinha checkboxes ao topo e colapsa abaixo de 600px', () => {
    assert.match(
      panelHtml,
      /<div class="dump-options-net">[\s\S]*?id="dump-opt-datasets"[\s\S]*?id="dump-opt-rest"[\s\S]*?class="dump-sub"[\s\S]*?id="dump-opt-responses"[\s\S]*?class="dump-sub"[\s\S]*?id="dump-opt-noise"[\s\S]*?<\/div>/
    );
    assert.match(panelCss, /\.dump-options label\s*\{[^}]*align-items:\s*flex-start;/);
    assert.match(panelCss, /\.dump-options label input\[type="checkbox"\]\s*\{[^}]*margin:\s*3px 0 0;/);
    assert.match(
      panelCss,
      /@media\s*\(max-width:\s*600px\)\s*\{[\s\S]*?\.dump-options,\s*\.dump-options-net\s*\{[^}]*grid-template-columns:\s*1fr;/
    );
  });
});

describe('Contraste & Acessibilidade (F8, F9, F20, F21, F22)', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('F8 e F9: tokens --graphite e --ash atingem contraste >= 4.5:1 WCAG AA nos temas claro e escuro', () => {
    const lightBlock = panelCss.match(/:root\s*\{([\s\S]*?)\n\s*\}/);
    const darkBlock = panelCss.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([\s\S]*?)\n\s*\}/);
    assert.ok(lightBlock && darkBlock);

    const pick = (block, name) => {
      const m = block.match(new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})'));
      assert.ok(m, `Token --${name} nao encontrado`);
      return m[1].toLowerCase();
    };

    const lightBgs = [pick(lightBlock[1], 'canvas'), pick(lightBlock[1], 'card'), pick(lightBlock[1], 'sunken')];
    const lightGraphite = pick(lightBlock[1], 'graphite');
    const lightAsh = pick(lightBlock[1], 'ash');
    for (const bg of lightBgs) {
      assert.ok(contrastRatio(lightGraphite, bg) >= 4.5, `Claro --graphite ${lightGraphite} sobre ${bg} < 4.5`);
      assert.ok(contrastRatio(lightAsh, bg) >= 4.5, `Claro --ash ${lightAsh} sobre ${bg} < 4.5`);
    }

    const darkBgs = [pick(darkBlock[1], 'canvas'), pick(darkBlock[1], 'card'), pick(darkBlock[1], 'sunken')];
    const darkGraphite = pick(darkBlock[1], 'graphite');
    const darkAsh = pick(darkBlock[1], 'ash');
    for (const bg of darkBgs) {
      assert.ok(contrastRatio(darkGraphite, bg) >= 4.5, `Escuro --graphite ${darkGraphite} sobre ${bg} < 4.5`);
      assert.ok(contrastRatio(darkAsh, bg) >= 4.5, `Escuro --ash ${darkAsh} sobre ${bg} < 4.5`);
    }
  });

  it('F20: .dump-acts permanece visivel em repouso (opacity: 0.65)', () => {
    assert.match(panelCss, /\.dump-acts\s*\{[^}]*opacity:\s*0\.65;/);
    assert.match(panelCss, /\.dump-row:hover\s+\.dump-acts,\s*\.dump-row:focus-within\s+\.dump-acts\s*\{\s*opacity:\s*1;\s*\}/);
  });

  it('F21: icones de recarregar tem aria-label, acordeoes usam button nativo e .dump-row nao aninha interativos', () => {
    assert.match(panelHtml, /id="btn-reload-solicitacao"[^>]*aria-label="Recarregar processo"/);
    assert.match(panelHtml, /id="btn-browser-reload"[^>]*aria-label="Recarregar campos do formulário"/);
    assert.match(panelHtml, /id="btn-widget-reload"[^>]*aria-label="Recarregar widgets"/);
    assert.match(panelHtml, /id="btn-net-reload"[^>]*aria-label="Recarregar tráfego de rede"/);

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/field-browser.js', 'js/form-events.js']
    );

    const rowHtml = ctx.browserRowHtml({ name: 'campo_a', logical: 'campo_a', value: '123', type: 'text' }, false);
    assert.match(rowHtml, /^<div class="dump-row" role="listitem">/);
    assert.doesNotMatch(rowHtml, /<div class="dump-row"[^>]*(?:tabindex|data-browse-read)/);
    assert.match(rowHtml, /<button type="button" class="dump-read-btn" data-browse-read="campo_a"[^>]*><code>campo_a<\/code><\/button>/);

    const evHtml = ctx.formEventsGroup('nota', '', false);
    assert.match(evHtml, /^<button type="button" class="browser-table-band" data-toggle-form-events aria-expanded="false">/);

    const body = createElementStub('div', 'field-browser-body');
    const doc = createDocumentStub({
      elements: {
        'field-browser-body': body,
        'read-field': createElementStub('input', 'read-field')
      }
    });
    const fbCtx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/textarea-history.js', 'js/field-browser.js'],
      { document: doc }
    );
    fbCtx.browserFields = [
      { name: 'item', logical: 'item', table: 'tb_itens', rowCount: 1, value: 'A', type: 'text' },
      { name: 'campo_simples', logical: 'campo_simples', value: 'X', type: 'text' }
    ];
    fbCtx.browserRows = [{ name: 'item___1', logical: 'item', table: 'tb_itens', child: '1', value: 'A' }];
    fbCtx.renderFieldBrowser();
    assert.match(body.innerHTML, /<button type="button" class="browser-table-band" data-toggle-table="tb_itens" aria-expanded="false">/);
    assert.match(body.innerHTML, /<div class="dump-row" role="listitem">/);
    assert.match(body.innerHTML, /<button type="button" class="dump-read-btn" data-browse-read="campo_simples"/);

    // updateDumpRowsInDom continua localizando a linha via [data-browse-read] no botao filho
    const valEl = createElementStub('div');
    const copyValBtn = createElementStub('button');
    const innerReadBtn = createElementStub('button');
    innerReadBtn.setAttribute('data-browse-read', 'campo_simples');
    const rowStub = createElementStub('div');
    rowStub.classList.add('dump-row');
    rowStub.querySelector = (sel) => {
      if (sel === '[data-browse-read]') { return innerReadBtn; }
      if (sel === '.dump-val') { return valEl; }
      if (sel === '.dump-acts [data-copy]') { return copyValBtn; }
      return null;
    };
    body.querySelectorAll = (sel) => (sel === '.dump-row' ? [rowStub] : []);
    fbCtx.updateDumpRowsInDom(body, 'campo_simples', 'campo_simples', null, 'NOVO', true);
    assert.equal(valEl.innerHTML, 'NOVO');
    assert.equal(copyValBtn.getAttribute('data-copy'), 'NOVO');

    // wiring-browser.js aciona readFromBrowser ao clicar no <button data-browse-read>
    let readCalledWith = null;
    const wireDoc = createDocumentStub({
      autoCreateIds: ['read-field', 'btn-browser-reload', 'field-browser-body']
    });
    const wireCtx = createExtensionContext(['js/wiring-browser.js'], {
      document: wireDoc,
      globals: {
        browserFields: [],
        browserLoadPending: false,
        browserRetryTimer: null,
        browserSelectedCells: {},
        reloadFieldBrowser() {},
        loadFieldBrowser() {},
        readFromBrowser(name) { readCalledWith = name; }
      }
    });
    assert.ok(wireCtx);
    const btnRead = createElementStub('button');
    btnRead.setAttribute('data-browse-read', 'campo_simples');
    btnRead.closest = (sel) => (sel === '[data-browse-read]' ? btnRead : sel === 'button' ? btnRead : null);
    wireDoc.getElementById('field-browser-body').dispatchEvent({ type: 'click', target: btnRead });
    assert.equal(readCalledWith, 'campo_simples');
  });

  it('F22: inputs e textarea possuem label visually-hidden associado e comboboxes tem aria-haspopup="listbox"', () => {
    const labeledIds = ['read-field', 'widget-filter', 'ds-name', 'ds-fields', 'ds-order', 'net-filter', 'dump-json'];
    for (const id of labeledIds) {
      assert.match(panelHtml, new RegExp(`<label\\s+class="visually-hidden"\\s+for="${id}">[^<]+</label>`));
    }
    assert.match(panelHtml, /id="read-field"[^>]*aria-haspopup="listbox"/);
    assert.match(panelHtml, /id="ds-name"[^>]*aria-haspopup="listbox"/);
  });
});
