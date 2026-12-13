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

function matchCssBlock(css, selectorRegex) {
  const re = new RegExp(selectorRegex.source + '\\s*\\{([^}]*)\\}', selectorRegex.flags);
  const m = css.match(re);
  assert.ok(m, `Regra CSS nao encontrada para ${selectorRegex}`);
  return m[1];
}

function assertMinSizePx(ruleBody, prop, minPx, label) {
  const m = ruleBody.match(new RegExp(`${prop}:\\s*(\\d+(?:\\.\\d+)?)px`));
  assert.ok(m, `${label} deve definir ${prop} em px`);
  const val = Number(m[1]);
  assert.ok(val >= minPx, `${label} ${prop}=${val}px deve ser >= ${minPx}px`);
}

function extractBalancedElement(html, idAttr) {
  const start = html.indexOf(`id="${idAttr}"`);
  assert.ok(start >= 0, `Elemento #${idAttr} nao encontrado em panel.html`);
  const openTagStart = html.lastIndexOf('<', start);
  const tagMatch = html.slice(openTagStart).match(/^<([a-z0-9-]+)/i);
  assert.ok(tagMatch);
  const tag = tagMatch[1];
  let depth = 0;
  let i = openTagStart;
  const openRe = new RegExp(`<${tag}\\b`, 'gi');
  const closeRe = new RegExp(`</${tag}>`, 'gi');
  while (i < html.length) {
    openRe.lastIndex = i;
    closeRe.lastIndex = i;
    const nextOpen = openRe.exec(html);
    const nextClose = closeRe.exec(html);
    if (!nextClose) { break; }
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth++;
      i = nextOpen.index + nextOpen[0].length;
    } else {
      depth--;
      i = nextClose.index + nextClose[0].length;
      if (depth === 0) {
        return html.slice(openTagStart, i);
      }
    }
  }
  assert.fail(`Tag <${tag}> nao balanceada para #${idAttr}`);
}

describe('Round 2 — Audit (F11 e F12)', () => {
  const panelHtml = fs.readFileSync(path.join(ROOT_DIR, 'panel.html'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT_DIR, 'css/panel.css'), 'utf8');

  it('F11: alvos interativos pequenos atingem minimo 24px (WCAG 2.2 Target Size 2.5.8)', () => {
    const copyableIcon = matchCssBlock(panelCss, /\.copyable\s+\.btn-icon/);
    assertMinSizePx(copyableIcon, 'width', 24, '.copyable .btn-icon');
    assertMinSizePx(copyableIcon, 'height', 24, '.copyable .btn-icon');

    const copyRowBtn = matchCssBlock(panelCss, /\.dg-copy-row-btn/);
    assertMinSizePx(copyRowBtn, 'width', 24, '.dg-copy-row-btn');
    assertMinSizePx(copyRowBtn, 'height', 24, '.dg-copy-row-btn');

    const baseSummary = matchCssBlock(panelCss, /details\s*>\s*summary/);
    assertMinSizePx(baseSummary, 'min-height', 28, 'details > summary');
    assert.match(baseSummary, /display:\s*inline-flex;/);
    assert.match(baseSummary, /align-items:\s*center;/);

    const dsDumpSummary = matchCssBlock(panelCss, /details\.ds-more\s*>\s*summary,\s*details\.dump-more\s*>\s*summary/);
    assertMinSizePx(dsDumpSummary, 'min-height', 28, 'details.ds-more/dump-more > summary');
    assert.match(dsDumpSummary, /display:\s*inline-flex;/);
    assert.match(dsDumpSummary, /align-items:\s*center;/);

    const formMetaSummary = matchCssBlock(panelCss, /details\.form-meta-details\s*>\s*summary/);
    assertMinSizePx(formMetaSummary, 'min-height', 28, 'details.form-meta-details > summary');
    assert.match(formMetaSummary, /align-items:\s*center;/);

    const dsMask = matchCssBlock(panelCss, /\.ds-like,\s*\.ds-mask/);
    assertMinSizePx(dsMask, 'min-height', 24, '.ds-mask');

    const netOptLabel = matchCssBlock(panelCss, /\.net-options-row\s+label/);
    assertMinSizePx(netOptLabel, 'min-height', 24, '.net-options-row label');

    const dumpOptLabel = matchCssBlock(panelCss, /\.dump-options\s+label/);
    assertMinSizePx(dumpOptLabel, 'min-height', 24, '.dump-options label');

    const dumpMaskOpt = matchCssBlock(panelCss, /\.dump-mask-opt/);
    assertMinSizePx(dumpMaskOpt, 'min-height', 24, '.dump-mask-opt');

    const clearToggle = matchCssBlock(panelCss, /\.btn-input-clear,\s*\.btn-ac-toggle/);
    assertMinSizePx(clearToggle, 'min-width', 24, '.btn-input-clear/.btn-ac-toggle');
    assertMinSizePx(clearToggle, 'min-height', 24, '.btn-input-clear/.btn-ac-toggle');

    const histBtn = matchCssBlock(panelCss, /\.hist\s+button/);
    assertMinSizePx(histBtn, 'min-height', 24, '.hist button');

    const dumpActsBtn = matchCssBlock(panelCss, /\.dump-acts\s+button/);
    assertMinSizePx(dumpActsBtn, 'min-height', 24, '.dump-acts button');

    const tableToolbarChip = matchCssBlock(panelCss, /\.browser-table-toolbar\s+\.chip/);
    assertMinSizePx(tableToolbarChip, 'min-height', 24, '.browser-table-toolbar .chip');
  });

  it('F12: CSS oculta filhos de <details> fechado e panel.html envolve corpo em .details-body', () => {
    assert.match(
      panelCss,
      /details:not\(\[open\]\)\s*>\s*:not\(summary\),\s*details:not\(\[open\]\)\s*>\s*\.details-body\s*\{\s*display:\s*none;\s*\}/
    );

    const dsMoreHtml = extractBalancedElement(panelHtml, 'ds-more');
    assert.match(dsMoreHtml, /<summary>Colunas e filtros<\/summary>\s*<div class="details-body">[\s\S]*id="ds-constraints"[\s\S]*<\/div>\s*<\/details>$/);

    const dumpMoreMatch = panelHtml.match(/<details class="dump-more">[\s\S]*?<\/details>/);
    assert.ok(dumpMoreMatch, '<details class="dump-more"> presente');
    assert.match(dumpMoreMatch[0], /<summary>[^<]+<\/summary>\s*<div class="details-body">[\s\S]*class="dump-options"[\s\S]*<\/div>\s*<\/details>$/);
  });

  it('F12: panel.html posiciona .ac-foot, .ac-empty e #net-monitor-empty fora dos elementos role="listbox"', () => {
    for (const acId of ['read-field-ac', 'ds-name-ac']) {
      const popoverHtml = extractBalancedElement(panelHtml, `${acId}-popover`);
      const listboxHtml = extractBalancedElement(popoverHtml, acId);
      assert.match(listboxHtml, new RegExp(`^<div id="${acId}" class="ac-box" role="listbox"[^>]*><\\/div>$`));
      assert.doesNotMatch(listboxHtml, /ac-foot|ac-empty/);
      assert.match(popoverHtml, new RegExp(`id="${acId}-empty" class="ac-empty muted" hidden`));
      assert.match(popoverHtml, new RegExp(`id="${acId}-foot" class="ac-foot muted" hidden`));
    }

    const netListHtml = extractBalancedElement(panelHtml, 'net-monitor-list');
    assert.match(netListHtml, /role="listbox"/);
    assert.doesNotMatch(netListHtml, /dg-inspector-empty/);
    assert.match(
      panelHtml,
      /<div class="dg-grid-wrap net-monitor-wrap">\s*<div id="net-monitor-empty" class="dg-inspector-empty">[\s\S]*?<\/div>\s*<div id="net-monitor-list" class="net-monitor-list" role="listbox"[^>]*\bhidden\b><\/div>/
    );
  });

  it('F12: autocomplete.js (#read-field-ac) coloca apenas role="option" dentro do listbox e .ac-foot/.ac-empty fora', async () => {
    const readInput = createElementStub('input', 'read-field');
    const toggleBtn = createElementStub('button', 'btn-read-ac-toggle');
    const popover = createElementStub('div', 'read-field-ac-popover');
    popover.hidden = true;
    const acBox = createElementStub('div', 'read-field-ac');
    acBox.hidden = true;
    const emptyEl = createElementStub('div', 'read-field-ac-empty');
    emptyEl.hidden = true;
    const footEl = createElementStub('div', 'read-field-ac-foot');
    footEl.hidden = true;
    const wrap = createElementStub('div');
    wrap.classList.add('ac-wrap');

    readInput.closest = (sel) => (sel === '.ac-wrap' ? wrap : null);
    acBox.closest = (sel) => (sel === '.ac-popover' ? popover : sel === '.ac-wrap' ? wrap : null);

    const doc = createDocumentStub({
      elements: {
        'read-field': readInput,
        'btn-read-ac-toggle': toggleBtn,
        'read-field-ac-popover': popover,
        'read-field-ac': acBox,
        'read-field-ac-empty': emptyEl,
        'read-field-ac-foot': footEl
      }
    });
    doc.activeElement = readInput;

    const picked = [];
    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/autocomplete.js'],
      { document: doc }
    );
    ctx.buildFieldIndexExpr = () => 'idx';
    ctx.evalInPage = () => Promise.resolve({
      fields: [
        { logical: 'nome_cliente', value: 'ACME', type: 'text' },
        { logical: 'item', value: 'A', type: 'text', rowCount: 2 }
      ],
      rows: [],
      fieldsTotal: 2
    });

    ctx.attachAutocomplete('read-field', 'read-field-ac', (label) => picked.push(label), {
      openOnInput: false,
      toggleBtnId: 'btn-read-ac-toggle'
    });

    // Com resultados: role="listbox" tem apenas role="option"; .ac-foot fica no irmao externo
    readInput.value = '';
    toggleBtn.dispatchEvent({ type: 'click' });
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(popover.hidden, false);
    assert.equal(acBox.hidden, false);
    assert.equal(acBox.style.display, 'block');
    assert.equal(emptyEl.hidden, true);
    assert.equal(footEl.hidden, false);
    assert.equal(wrap.classList.contains('is-open'), true);
    assert.match(acBox.innerHTML, /role="option"/);
    assert.doesNotMatch(acBox.innerHTML, /ac-foot|ac-empty/);
    assert.match(footEl.innerHTML, /Enter escolhe/);
    assert.match(footEl.innerHTML, /___/);

    // Sem resultados: role="listbox" fica vazio e hidden; .ac-empty aparece fora
    readInput.value = 'inexistente_xyz';
    readInput.dispatchEvent({ type: 'input' });
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(popover.hidden, false);
    assert.equal(acBox.hidden, true);
    assert.equal(acBox.style.display, 'none');
    assert.equal(acBox.innerHTML, '');
    assert.equal(footEl.hidden, true);
    assert.equal(emptyEl.hidden, false);
    assert.match(emptyEl.textContent, /nenhum campo/i);

    // Fechar com Escape oculta popover, foot, empty e listbox
    readInput.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {}
    });
    assert.equal(popover.hidden, true);
    assert.equal(acBox.hidden, true);
    assert.equal(emptyEl.hidden, true);
    assert.equal(footEl.hidden, true);
    assert.equal(wrap.classList.contains('is-open'), false);
    assert.equal(readInput.getAttribute('aria-expanded'), 'false');

    // Reabrir e escolher com ArrowDown + Enter
    readInput.value = 'nome';
    toggleBtn.dispatchEvent({ type: 'click' });
    await new Promise((r) => setTimeout(r, 0));
    const opt0 = createElementStub('div', 'read-field-ac-opt-0');
    opt0.classList.add('ac-item');
    acBox.querySelectorAll = (sel) => (sel === '.ac-item' ? [opt0] : []);
    readInput.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault() {} });
    readInput.dispatchEvent({
      type: 'keydown',
      key: 'Enter',
      preventDefault() {},
      stopImmediatePropagation() {}
    });
    assert.deepEqual(picked, ['nome_cliente']);
    assert.equal(popover.hidden, true);
  });

  it('F12: dataset-inspect.js (#ds-name-ac) mantem apenas role="option" dentro do listbox e .ac-foot/.ac-empty fora', () => {
    const dsName = createElementStub('input', 'ds-name');
    const dsClear = createElementStub('button', 'btn-ds-clear');
    const popover = createElementStub('div', 'ds-name-ac-popover');
    popover.hidden = true;
    const dsBox = createElementStub('div', 'ds-name-ac');
    dsBox.hidden = true;
    const emptyEl = createElementStub('div', 'ds-name-ac-empty');
    emptyEl.hidden = true;
    const footEl = createElementStub('div', 'ds-name-ac-foot');
    footEl.hidden = true;
    const wrap = createElementStub('div');
    wrap.classList.add('ac-wrap');

    dsName.closest = (sel) => (sel === '.ac-wrap' ? wrap : null);
    dsBox.closest = (sel) => (sel === '.ac-popover' ? popover : sel === '.ac-wrap' ? wrap : null);

    const doc = createDocumentStub({
      autoCreateIds: ['btn-ds-run', 'btn-ds-cancel', 'btn-ds-copy', 'ds-status', 'ds-result', 'ds-confirm', 'ds-constraints'],
      elements: {
        'ds-name': dsName,
        'btn-ds-clear': dsClear,
        'ds-name-ac-popover': popover,
        'ds-name-ac': dsBox,
        'ds-name-ac-empty': emptyEl,
        'ds-name-ac-foot': footEl
      }
    });

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-sanitize.js', 'js/dataset-inspect.js'],
      { document: doc }
    );

    dsName.dispatchEvent({ type: 'focus' });
    assert.equal(popover.hidden, false);
    assert.equal(dsBox.hidden, false);
    assert.equal(dsBox.style.display, 'block');
    assert.equal(emptyEl.hidden, true);
    assert.equal(footEl.hidden, false);
    assert.match(dsBox.innerHTML, /role="option"/);
    assert.doesNotMatch(dsBox.innerHTML, /ac-foot|ac-empty/);
    assert.match(footEl.innerHTML, /Enter escolhe/);

    // Sem match -> listbox vazio e oculto, mensagem no sibling #ds-name-ac-empty
    dsName.value = 'nao_existe_dataset_xyz';
    dsName.dispatchEvent({ type: 'input' });
    assert.equal(popover.hidden, false);
    assert.equal(dsBox.hidden, true);
    assert.equal(dsBox.innerHTML, '');
    assert.equal(footEl.hidden, true);
    assert.equal(emptyEl.hidden, false);
    assert.match(emptyEl.textContent, /Nenhum dataset encontrado/);

    // Escape fecha tudo
    dsName.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {}
    });
    assert.equal(popover.hidden, true);
    assert.equal(dsBox.hidden, true);
    assert.equal(emptyEl.hidden, true);
    assert.equal(footEl.hidden, true);
  });

  it('F12: network-monitor.js alterna hidden entre #net-monitor-empty e #net-monitor-list mantendo apenas role="option" no listbox', () => {
    const emptyEl = createElementStub('div', 'net-monitor-empty');
    emptyEl.hidden = false;
    const listEl = createElementStub('div', 'net-monitor-list');
    let listHtml = '';
    Object.defineProperty(listEl, 'innerHTML', {
      get() { return listHtml; },
      set(v) {
        listHtml = String(v);
        if (listHtml === '') {
          listEl.children = [];
          listEl.firstChild = null;
        }
      }
    });
    listEl.hidden = true;
    const inspEl = createElementStub('div', 'net-monitor-inspector');
    inspEl.hidden = true;

    const doc = createDocumentStub({
      autoCreateIds: ['tab-btn-rede', 'net-tab-badge', 'net-monitor-status', 'net-filter', 'net-opt-hide-noise', 'net-opt-preserve'],
      elements: {
        'net-monitor-empty': emptyEl,
        'net-monitor-list': listEl,
        'net-monitor-inspector': inspEl
      }
    });

    const ctx = createExtensionContext(
      ['js/bridge.js', 'js/ui-utils.js', 'js/dump-network.js', 'js/network-monitor.js'],
      { document: doc, chrome: createChromeStub() }
    );
    ctx.netFluigState = 'fluig';

    // Sem itens: #net-monitor-empty visivel e #net-monitor-list vazio + hidden
    ctx.renderNetworkMonitor();
    assert.equal(emptyEl.hidden, false);
    assert.equal(listEl.hidden, true);
    assert.equal(listEl.innerHTML, '');
    assert.equal(listEl.children.length, 0);

    // Ao receber requisicao ao vivo: #net-monitor-list exibe apenas role="option" e #net-monitor-empty fica hidden
    ctx.handleNetRequestFinished({
      _resourceType: 'xhr',
      startedDateTime: '2026-01-01T10:00:00.000Z',
      time: 14,
      request: { method: 'GET', url: 'https://fluig.local/api/public/ecm/dataset/search?datasetId=colleague' },
      response: { status: 200, content: { mimeType: 'application/json', size: 2 } }
    });
    assert.equal(emptyEl.hidden, true);
    assert.equal(listEl.hidden, false);
    assert.equal(listEl.children.length, 1);
    assert.equal(listEl.children[0].getAttribute('role'), 'option');

    // renderNetworkMonitor() com item presente preserva listbox apenas com options
    ctx.renderNetworkMonitor();
    assert.equal(emptyEl.hidden, true);
    assert.equal(listEl.hidden, false);
    const frag = listEl.children[0];
    const rows = frag && frag.tagName === 'FRAGMENT' ? frag.children : listEl.children;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].getAttribute('role'), 'option');
    assert.doesNotMatch(listEl.innerHTML, /dg-inspector-empty/);

    // clearNetworkMonitor() limpa listbox e restaura #net-monitor-empty
    ctx.clearNetworkMonitor();
    assert.equal(emptyEl.hidden, false);
    assert.equal(listEl.hidden, true);
    assert.equal(listEl.innerHTML, '');
  });
});
