// js/network-monitor.js — Aba Rede Fluig: monitor ao vivo de chamadas REST e Dataset
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// Monitor de Rede Fluig (aba Rede Fluig)
// ---------------------------------------------------------------------------
//
// Captura e exibe em tempo real as chamadas de dataset e REST do Fluig sem
// poluir com assets estaticos (.js, .css, imagens, fontes) nem chamadas do
// proprio painel. Combina:
//   1. Leitura inicial do HAR (chrome.devtools.network.getHAR) para mostrar
//      o que ja aconteceu desde que o DevTools foi aberto.
//   2. Listener em tempo real (chrome.devtools.network.onRequestFinished)
//      para adicionar cada nova requisicao assim que ela termina na pagina.

var netMonitorItems = [];
var netMonitorSeen = Object.create(null);
var netMonitorSeq = 0;
var netMonitorGen = 0;
var netMonitorSelectedId = null;
var netMonitorSelectedItem = null;
var netMonitorKindFilter = 'all'; // 'all' | 'dataset' | 'rest' | 'error'
var NET_MONITOR_MAX = 300;
var NET_APP_ERROR_MAX_BYTES = 256 * 1024;
var netMonitorCutoffMs = 0;
var netBootBuffer = [];
var NET_BOOT_BUFFER_MAX = 100;
var netFluigState = 'unknown'; // 'unknown' | 'fluig' | 'non-fluig'

function isNetItemError(it) {
  return !!(it && (it.failed || it.appError));
}

function detectFluigAppError(json) {
  if (!json || typeof json !== 'object') { return null; }

  // a) Envelope Fluig REST: message.type === 'ERROR' ou errorCode quando type != 'INFO'/'WARNING'
  if (!Array.isArray(json) && json.message && typeof json.message === 'object') {
    var msgObj = json.message;
    var msgType = String(msgObj.type || '').toUpperCase();
    var hasErrCode = msgObj.errorCode != null &&
      msgObj.errorCode !== 0 &&
      String(msgObj.errorCode).trim() !== '';
    if (msgType === 'ERROR' || (hasErrCode && msgType !== 'INFO' && msgType !== 'WARNING')) {
      var envText = msgObj.message || msgObj.detail || (hasErrCode ? String(msgObj.errorCode) : '') || 'Erro Fluig REST';
      return { isError: true, message: String(envText).trim() };
    }
  }

  // b) Dataset Fluig: checa ate 5 primeiras linhas buscando ERROR, ERRO, MSG_ERRO ou DS_ERROR
  var content = (!Array.isArray(json) && json.content && typeof json.content === 'object') ? json.content : json;
  var values = Array.isArray(content) ? content : (content && typeof content === 'object' ? content.values : null);
  if (Array.isArray(values) && values.length > 0) {
    var maxRows = Math.min(values.length, 5);
    for (var r = 0; r < maxRows; r++) {
      var row = values[r];
      if (!row || typeof row !== 'object' || Array.isArray(row)) { continue; }
      var keys = Object.keys(row);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var upper = String(key).toUpperCase();
        if (upper !== 'ERROR' && upper !== 'ERRO' && upper !== 'MSG_ERRO' && upper !== 'DS_ERROR') { continue; }
        var val = row[key];
        if (val == null) { continue; }
        var valStr = (typeof val === 'object') ? JSON.stringify(val) : String(val);
        var norm = valStr.trim();
        var lower = norm.toLowerCase();
        if (!norm || lower === 'false' || lower === '0' || lower === 'ok' || lower === 'null') { continue; }
        return { isError: true, message: lower === 'true' ? (key + ': true') : norm };
      }
    }
  }

  // c) Outros payloads JSON explicitos
  if (!Array.isArray(json)) {
    if (json.error === true) {
      var errTrueMsg = (typeof json.message === 'string' && json.message.trim()) ||
        (typeof json.errorMessage === 'string' && json.errorMessage.trim()) ||
        'Erro na requisição';
      return { isError: true, message: String(errTrueMsg).trim() };
    }
    if (typeof json.error === 'string' && json.error.trim() !== '') {
      return { isError: true, message: json.error.trim() };
    }
    if (json.error && typeof json.error === 'object' && (json.error.message || json.error.code)) {
      return { isError: true, message: String(json.error.message || json.error.code).trim() };
    }
    if (json.success === false || json.ok === false) {
      var failMsg = '';
      if (typeof json.errorMessage === 'string' && json.errorMessage.trim()) {
        failMsg = json.errorMessage.trim();
      } else if (typeof json.message === 'string' && json.message.trim()) {
        failMsg = json.message.trim();
      } else if (typeof json.error === 'string' && json.error.trim()) {
        failMsg = json.error.trim();
      }
      if (failMsg) {
        return { isError: true, message: failMsg };
      }
    }
    if (typeof json.status === 'string' && /^(error|fail|failed)$/i.test(json.status.trim())) {
      var stMsg = (typeof json.message === 'string' && json.message.trim()) ||
        (typeof json.errorMessage === 'string' && json.errorMessage.trim()) ||
        ('Status: ' + json.status.trim());
      return { isError: true, message: String(stMsg).trim() };
    }
  }

  return null;
}

function entryStartedMs(entry) {
  if (!entry || !entry.startedDateTime) { return 0; }
  var t = Date.parse(entry.startedDateTime);
  return isNaN(t) ? 0 : t;
}

function netEntryKey(entry) {
  var req = (entry && entry.request) || {};
  return String(entry && entry.startedDateTime || '') + '|' + String(req.method || '') + '|' + String(req.url || '');
}

function createNetMonitorItem(entry) {
  try {
    if (!entry || !isApiEntry(entry)) { return null; }
    if (netFluigState === 'non-fluig') { return null; }
    if (netFluigState === 'unknown') {
      if (netBootBuffer.length >= NET_BOOT_BUFFER_MAX) { netBootBuffer.shift(); }
      netBootBuffer.push(entry);
      return null;
    }

    var startedMs = entryStartedMs(entry);
    if (netMonitorCutoffMs > 0 && startedMs > 0 && startedMs <= netMonitorCutoffMs) { return null; }

    var st = entry.response ? entry.response.status : 0;
    var failed = st === 0 || st >= 400;
    var byPanel = isPanelCall(entry);
    // Ignora chamadas bem-sucedidas feitas pelo proprio painel
    if (byPanel && !failed) { return null; }

    var key = netEntryKey(entry);
    if (hasOwn(netMonitorSeen, key)) { return null; }
    setOwn(netMonitorSeen, key, true);

    var req = entry.request;
    var kind = isDatasetUrl(req.url) ? 'dataset' : 'rest';
    var cleanUrl = stripCacheBuster(req.url);
    var dsInfo = kind === 'dataset' ? parseDatasetCall(entry) : null;

    var item = {
      id: ++netMonitorSeq,
      _key: key,
      _startedMs: startedMs,
      _evictedId: null,
      _appErrorProbed: false,
      _responsePromise: null,
      entry: entry,
      kind: kind,
      method: req.method || 'GET',
      url: cleanUrl,
      path: netPathOf(cleanUrl),
      status: st,
      failed: failed,
      appError: false,
      appErrorMessage: null,
      timeMs: Math.round(entry.time || 0),
      at: entry.startedDateTime || new Date().toISOString(),
      noise: kind === 'rest' && isPortalNoise(req.url),
      byPanel: byPanel,
      datasetInfo: dsInfo,
      requestBody: (req.postData && req.postData.text) || null,
      responseLoaded: false,
      responseText: null,
      responseJson: null,
      datasetSummary: null
    };

    netMonitorItems.push(item);
    if (netMonitorItems.length > NET_MONITOR_MAX) {
      var evicted = netMonitorItems.shift();
      if (evicted) {
        item._evictedId = evicted.id;
        if (evicted._key) { delete netMonitorSeen[evicted._key]; }
        if (evicted._startedMs && evicted._startedMs > netMonitorCutoffMs) {
          netMonitorCutoffMs = evicted._startedMs;
        }
      }
    }
    return item;
  } catch (e) {
    return null;
  }
}

function ensureNetItemResponse(item) {
  if (!item || item.responseLoaded) { return Promise.resolve(item); }
  if (item._responsePromise) { return item._responsePromise; }
  item._responsePromise = harGetContent(item.entry).then(function (res) {
    item._responsePromise = null;
    item.responseLoaded = true;
    var text = res && res.content;
    if (text == null || (res && res.encoding === 'base64')) {
      item.responseText = '';
      return item;
    }
    item.responseText = String(text);
    item.responseJson = parseJsonSafe(item.responseText);
    if (item.kind === 'dataset' && item.responseJson) {
      item.datasetSummary = summarizeDatasetResponse(item.responseJson);
    }
    if (!item.failed && item.status >= 200 && item.status < 300 && item.responseJson) {
      var appErr = detectFluigAppError(item.responseJson);
      if (appErr) {
        item.appError = true;
        item.appErrorMessage = appErr.message;
      }
    }
    return item;
  }, function (err) {
    item._responsePromise = null;
    throw err;
  });
  return item._responsePromise;
}

function getNetFilterState() {
  var hideNoiseEl = document.getElementById('net-opt-hide-noise');
  var hideNoise = hideNoiseEl ? hideNoiseEl.checked : true;
  var q = ((document.getElementById('net-filter') || {}).value || '').trim().toLowerCase();
  return { hideNoise: hideNoise, query: q };
}

function netItemMatchesFilter(item, state) {
  if (!item) { return false; }
  var f = state || getNetFilterState();
  if (f.hideNoise && item.noise) { return false; }
  if (netMonitorKindFilter === 'dataset' && item.kind !== 'dataset') { return false; }
  if (netMonitorKindFilter === 'rest' && item.kind !== 'rest') { return false; }
  if (netMonitorKindFilter === 'error' && !isNetItemError(item)) { return false; }
  if (!f.query) { return true; }

  var dsName = (item.datasetInfo && item.datasetInfo.dataset) || '';
  var hay = (
    item.method + ' ' +
    item.url + ' ' +
    dsName + ' ' +
    String(item.status) + ' ' +
    (item.appErrorMessage || '') + ' ' +
    (item.requestBody || '')
  ).toLowerCase();
  return hay.indexOf(f.query) >= 0;
}

function getFilteredNetMonitorItems() {
  var f = getNetFilterState();
  return netMonitorItems.filter(function (it) {
    return netItemMatchesFilter(it, f);
  });
}

function updateNetTabBadge() {
  var btn = document.getElementById('tab-btn-rede');
  var badge = document.getElementById('net-tab-badge') || (btn && btn.querySelector ? btn.querySelector('.tab-badge') : null);
  if (!badge) { return; }
  var hideNoiseEl = document.getElementById('net-opt-hide-noise');
  var hideNoise = hideNoiseEl ? hideNoiseEl.checked : true;
  var count = netMonitorItems.filter(function (it) { return !hideNoise || !it.noise; }).length;
  badge.textContent = count > 0 ? String(count) : '';
  badge.hidden = count <= 0;
}

function updateNetMonitorSummary(filteredItems) {
  var statusEl = document.getElementById('net-monitor-status');
  if (!statusEl) { return; }
  var items = Array.isArray(filteredItems) ? filteredItems : getFilteredNetMonitorItems();
  if (netFluigState === 'non-fluig' && !items.length) {
    var outsideDevTools = typeof chrome === 'undefined' || !chrome.devtools;
    statusEl.textContent = outsideDevTools ? 'Captura pausada fora do DevTools.' : 'Captura pausada fora do Fluig.';
    return;
  }
  var dsCount = 0;
  var restCount = 0;
  var errCount = 0;
  for (var i = 0; i < items.length; i++) {
    if (items[i].kind === 'dataset') { dsCount++; }
    else { restCount++; }
    if (isNetItemError(items[i])) { errCount++; }
  }
  var summary = items.length + ' chamada(s) (' + dsCount + ' dataset, ' + restCount + ' REST' +
    (errCount ? ', ' + errCount + ' erro' : '') + ')';
  if (netFluigState === 'non-fluig') {
    summary += ' · captura pausada';
  }
  statusEl.textContent = summary;
}

function buildDatasetSnippet(dsInfo) {
  if (!dsInfo || !dsInfo.dataset) { return ''; }
  var lines = [];
  var constraints = Array.isArray(dsInfo.constraints) ? dsInfo.constraints : [];
  if (constraints.length > 0) {
    lines.push('var constraints = [');
    constraints.forEach(function (c, idx) {
      if (!c || typeof c !== 'object') { return; }
      var cType = 'ConstraintType.' + (c.type || 'MUST');
      var comma = idx < constraints.length - 1 ? ',' : '';
      lines.push(
        '  DatasetFactory.createConstraint(' +
          JSON.stringify(c.field || '') + ', ' +
          JSON.stringify(c.initial != null ? c.initial : '') + ', ' +
          JSON.stringify(c.final != null ? c.final : '') + ', ' +
          cType +
          (c.like ? ', true' : '') +
        ')' + comma
      );
    });
    lines.push('];');
  } else {
    lines.push('var constraints = null;');
  }
  var fieldsLit = (Array.isArray(dsInfo.fields) && dsInfo.fields.length) ? JSON.stringify(dsInfo.fields) : 'null';
  var orderLit = (Array.isArray(dsInfo.order) && dsInfo.order.length) ? JSON.stringify(dsInfo.order) : 'null';
  lines.push(
    'var dataset = DatasetFactory.getDataset(' +
      JSON.stringify(dsInfo.dataset) + ', ' +
      fieldsLit + ', constraints, ' + orderLit +
    ');'
  );
  return lines.join('\n');
}

function formatNetCallExportJson(item) {
  var out = {
    kind: item.kind,
    method: item.method,
    url: item.url,
    status: item.status,
    timeMs: item.timeMs,
    at: item.at
  };
  if (item.appError) {
    out.appError = true;
    if (item.appErrorMessage) { out.appErrorMessage = item.appErrorMessage; }
  }
  if (item.datasetInfo) {
    if (item.datasetInfo.dataset) { out.dataset = item.datasetInfo.dataset; }
    if (item.datasetInfo.fields) { out.fields = item.datasetInfo.fields; }
    if (item.datasetInfo.constraints) { out.constraints = item.datasetInfo.constraints; }
    if (item.datasetInfo.order) { out.order = item.datasetInfo.order; }
  } else if (item.requestBody) {
    out.requestBody = parseJsonSafe(item.requestBody) || item.requestBody;
  }
  if (item.responseLoaded) {
    out.response = item.responseJson != null ? item.responseJson : item.responseText;
  }
  return out;
}

function renderNetInspector(item) {
  if (!item) {
    return '<div class="dg-inspector-empty">Clique em uma requisição acima para inspecionar os parâmetros, constraints e o retorno completo.</div>';
  }

  var urlEsc = esc(item.url);
  var itemIdEsc = esc(Number(item.id) || 0);
  var statusClass = item.failed ? 'err' : 'ok';
  var statusLabel = item.status === 0 ? 'FALHA / 0' : String(item.status);
  var statusBadge = (item.appError && !item.failed)
    ? '<span class="tag app-error">' + esc(item.status) + ' · erro</span>'
    : '<span class="' + statusClass + '">' + esc(statusLabel) + '</span>';
  var dsName = item.datasetInfo && item.datasetInfo.dataset;
  var timeLabel = (Number(item.timeMs) || 0) + ' ms';

  var html = '<div class="dg-inspector-head">' +
    '<span class="dg-inspector-title inline-flex-wrap-md">' +
    '<span class="tag">' + esc(item.method) + '</span>' +
    statusBadge +
    '<span class="muted">' + esc(timeLabel) + '</span>' +
    '<code>' + esc(dsName ? ('dataset: ' + dsName) : item.path) + '</code>' +
    '<button type="button" class="btn-icon" data-copy="' + urlEsc + '" title="Copiar URL completa" aria-label="Copiar URL completa">' + COPY_SVG + '</button>' +
    '</span>' +
    '<div class="dg-inspector-acts">' +
    '<button type="button" class="primary" data-net-copy-call="' + itemIdEsc + '" title="Copiar JSON completo da chamada (envio + retorno)">Copiar Chamada JSON</button>' +
    '<button type="button" data-net-copy-resp="' + itemIdEsc + '" title="Copiar apenas o retorno da chamada">Copiar Retorno</button>';

  if (item.kind === 'dataset' && dsName) {
    html += '<button type="button" data-net-test-ds="' + itemIdEsc + '" title="Preencher e abrir na aba Consultar Dataset">Testar em Consultar Dataset</button>';
    html += '<button type="button" data-net-copy-ds-code="' + itemIdEsc + '" title="Copiar código JS DatasetFactory.getDataset">Copiar JS</button>';
  }
  html += '<button type="button" class="btn-icon net-inspector-close" data-net-close title="Fechar detalhes (Esc)" aria-label="Fechar detalhes">&times;</button>';
  html += '</div></div>';
  html += '<div class="dg-inspector-feedback" id="net-inspector-feedback" aria-live="polite"></div>';

  html += '<div class="net-detail-meta">' +
    '<div class="row"><span class="k">URL</span><code class="break-all">' + esc(item.url) + '</code></div>';

  if (item.appError) {
    html += '<div class="row"><span class="k">Erro (200)</span><span class="err break-all">' +
      esc(item.appErrorMessage || 'Erro de negócio detectado no retorno.') + '</span></div>';
  }

  if (item.datasetInfo) {
    var dsi = item.datasetInfo;
    var fields = Array.isArray(dsi.fields) ? dsi.fields : [];
    var order = Array.isArray(dsi.order) ? dsi.order : [];
    var constraints = Array.isArray(dsi.constraints) ? dsi.constraints : [];
    if (fields.length) {
      html += '<div class="row"><span class="k">Campos</span><code>' + esc(fields.join(', ')) + '</code></div>';
    }
    if (order.length) {
      html += '<div class="row"><span class="k">Ordenação</span><code>' + esc(order.join(', ')) + '</code></div>';
    }
    if (constraints.length) {
      var cLen = Number(constraints.length) || 0;
      html += '<div class="row"><span class="k">Constraints</span><span>' + esc(cLen) + ' filtro(s)</span></div>';
      html += '<div class="net-constraints-wrap"><table class="dg-table net-constraints-table">' +
        '<thead><tr><th>Campo</th><th>Valor Inicial</th><th>Valor Final</th><th>Tipo</th></tr></thead><tbody>';
      constraints.forEach(function (c) {
        if (!c || typeof c !== 'object') { return; }
        html += '<tr>' +
          '<td><code>' + esc(c.field || '') + '</code></td>' +
          '<td>' + renderValue(c.initial != null ? String(c.initial) : '') + '</td>' +
          '<td>' + renderValue(c.final != null ? String(c.final) : '') + '</td>' +
          '<td><span class="tag">' + esc(c.type || 'MUST') + (c.like ? ' (LIKE)' : '') + '</span></td>' +
          '</tr>';
      });
      html += '</tbody></table></div>';
    }
  } else if (item.requestBody && item.requestBody !== 'null') {
    var prettyReq = item.requestBody;
    var parsedReq = parseJsonSafe(item.requestBody);
    if (parsedReq != null) { prettyReq = JSON.stringify(parsedReq, null, 2); }
    html += '<div class="net-section-label">Payload enviado</div>' +
      '<textarea class="dg-inspector-textarea net-req-textarea" aria-label="Payload da requisição" readonly>' + esc(prettyReq) + '</textarea>';
  }
  html += '</div>';

  html += '<div class="net-section-label">Retorno ';
  if (item.datasetSummary) {
    var rowCount = Number(item.datasetSummary.rowCount) || 0;
    var cols = Array.isArray(item.datasetSummary.columns) ? item.datasetSummary.columns : [];
    html += '<span class="tag">' + esc(rowCount) + ' linha(s)</span> ';
    if (cols.length) {
      html += '<span class="muted">(' + esc(Number(cols.length) || 0) + ' coluna(s))</span>';
    }
  }
  html += '</div>';

  if (!item.responseLoaded) {
    html += '<div class="muted pad-y-xs">Carregando corpo da resposta…</div>';
  } else {
    var displayResp = item.responseText || '';
    if (item.responseJson != null) {
      displayResp = JSON.stringify(item.responseJson, null, 2);
    }
    html += '<textarea class="dg-inspector-textarea net-resp-textarea" aria-label="Corpo da resposta" readonly placeholder="(resposta vazia)">' + esc(displayResp) + '</textarea>';
  }

  return html;
}

function buildNetRowElement(item) {
  var isSel = item.id === netMonitorSelectedId;
  var dsName = item.datasetInfo && item.datasetInfo.dataset;
  var cCount = (item.datasetInfo && Array.isArray(item.datasetInfo.constraints))
    ? (Number(item.datasetInfo.constraints.length) || 0)
    : 0;
  var titleText = dsName ? dsName : item.path;
  var stBadge;
  if (item.failed) {
    stBadge = '<span class="tag danger">' + esc(item.status === 0 ? 'ERR' : item.status) + '</span>';
  } else if (item.appError) {
    stBadge = '<span class="tag app-error" title="' + esc(item.appErrorMessage || '') + '">' + esc(item.status) + ' · erro</span>';
  } else {
    stBadge = '<span class="tag">' + esc(item.status) + '</span>';
  }
  var kindBadge = item.kind === 'dataset'
    ? '<span class="tag net-tag-ds">Dataset</span>'
    : '<span class="tag">REST</span>';
  var extraMeta = dsName && cCount
    ? '<span class="muted text-xs">· ' + esc(cCount) + ' filtro(s)</span>'
    : '';

  var rowEl = document.createElement('div');
  rowEl.className = 'net-row' +
    (isSel ? ' selected' : '') +
    (item.failed ? ' failed' : '') +
    (item.appError ? ' app-error' : '');
  rowEl.setAttribute('data-net-select', String(Number(item.id) || 0));
  rowEl.setAttribute('role', 'option');
  rowEl.setAttribute('aria-selected', isSel ? 'true' : 'false');
  rowEl.setAttribute('tabindex', isSel ? '0' : '-1');
  rowEl.innerHTML =
    '<div class="net-row-main">' +
    kindBadge +
    '<span class="net-method">' + esc(item.method) + '</span>' +
    '<code class="net-title" title="' + esc(item.url) + '">' + esc(titleText) + '</code>' +
    extraMeta +
    '</div>' +
    '<div class="net-row-meta">' +
    stBadge +
    '<span class="muted">' + esc((Number(item.timeMs) || 0) + ' ms') + '</span>' +
    '</div>';
  return rowEl;
}

function syncNetListRovingTabindex(listEl) {
  if (!listEl) { return; }
  var rows = listEl.querySelectorAll('.net-row[data-net-select]');
  if (!rows.length) { return; }
  var activeRow = null;
  var selRow = null;
  var activeEl = document.activeElement;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i] === activeEl) { activeRow = rows[i]; }
    if (rows[i].getAttribute('aria-selected') === 'true') { selRow = rows[i]; }
  }
  var targetRow = activeRow || selRow || rows[0];
  for (var j = 0; j < rows.length; j++) {
    rows[j].setAttribute('tabindex', rows[j] === targetRow ? '0' : '-1');
  }
}

function isInNetMonitorItems(id) {
  for (var i = 0; i < netMonitorItems.length; i++) {
    if (netMonitorItems[i].id === id) { return true; }
  }
  return false;
}

function getSelectedNetMonitorItem() {
  if (netMonitorSelectedId == null) { return null; }
  if (netMonitorSelectedItem && netMonitorSelectedItem.id === netMonitorSelectedId) {
    return netMonitorSelectedItem;
  }
  for (var i = 0; i < netMonitorItems.length; i++) {
    if (netMonitorItems[i].id === netMonitorSelectedId) {
      netMonitorSelectedItem = netMonitorItems[i];
      return netMonitorSelectedItem;
    }
  }
  return null;
}

function syncNetMonitorEmptyState(listEl, hasItems) {
  var emptyEl = document.getElementById('net-monitor-empty');
  if (listEl) { listEl.hidden = !hasItems; }
  if (emptyEl) { emptyEl.hidden = !!hasItems; }
}

function renderNetInspectorPanel(selectedItem) {
  var inspEl = document.getElementById('net-monitor-inspector');
  if (!inspEl) { return; }
  if (!selectedItem) {
    inspEl.hidden = true;
    inspEl.innerHTML = '';
    return;
  }
  inspEl.hidden = false;
  inspEl.innerHTML = renderNetInspector(selectedItem);
}

function insertNetRowInOrder(listEl, newRow, itemId) {
  var children = listEl.children;
  for (var i = 0; i < children.length; i++) {
    var child = children[i];
    var childId = Number(child.getAttribute('data-net-select'));
    if (!isNaN(childId) && childId < itemId) {
      listEl.insertBefore(newRow, child);
      return;
    }
  }
  listEl.appendChild(newRow);
}

function updateNetMonitorRowAfterAppError(item) {
  if (!item) { return; }
  if (!isInNetMonitorItems(item.id) && item.id !== netMonitorSelectedId) { return; }

  updateNetTabBadge();
  updateNetMonitorSummary();

  var listEl = document.getElementById('net-monitor-list');
  if (listEl) {
    var existingRow = listEl.querySelector('.net-row[data-net-select="' + item.id + '"]');
    if (existingRow) {
      var hadFocus = document.activeElement === existingRow;
      var prevTab = existingRow.getAttribute('tabindex');
      var newRow = buildNetRowElement(item);
      if (prevTab === '0') { newRow.setAttribute('tabindex', '0'); }
      existingRow.parentNode.replaceChild(newRow, existingRow);
      if (hadFocus) { newRow.focus(); }
    } else if (netItemMatchesFilter(item) && isInNetMonitorItems(item.id)) {
      syncNetMonitorEmptyState(listEl, true);
      var insRow = buildNetRowElement(item);
      var wasScrolled = listEl.scrollTop > 0;
      insertNetRowInOrder(listEl, insRow, item.id);
      if (wasScrolled && insRow === listEl.firstChild) {
        listEl.scrollTop += insRow.offsetHeight;
      }
      syncNetListRovingTabindex(listEl);
    }
  }

  if (item.id === netMonitorSelectedId) {
    renderNetInspectorPanel(item);
  }
}

function shouldProbeNetItemAppError(item) {
  if (!item || item.failed || item.noise) { return false; }
  if (item.status < 200 || item.status >= 300) { return false; }
  var resp = (item.entry && item.entry.response) || {};
  var content = resp.content || {};
  var mime = String(content.mimeType || '').toLowerCase();
  if (mime && !/json|javascript/i.test(mime)) { return false; }
  var size = content.size;
  if (typeof size !== 'number' || isNaN(size) || size < 0) { size = resp.bodySize; }
  if (typeof size === 'number' && !isNaN(size) && size > NET_APP_ERROR_MAX_BYTES) { return false; }
  return true;
}

function probeNetItemAppError(item) {
  if (!shouldProbeNetItemAppError(item) || item._appErrorProbed) { return; }
  item._appErrorProbed = true;
  var gen = netMonitorGen;
  var wasAppError = !!item.appError;
  ensureNetItemResponse(item).then(function () {
    if (gen !== netMonitorGen) { return; }
    if (!wasAppError && item.appError) {
      updateNetMonitorRowAfterAppError(item);
    }
  }).catch(function () {});
}

function renderNetworkMonitor() {
  updateNetTabBadge();
  var listEl = document.getElementById('net-monitor-list');
  var inspEl = document.getElementById('net-monitor-inspector');
  if (!listEl || !inspEl) { return; }

  var items = getFilteredNetMonitorItems();
  updateNetMonitorSummary(items);

  if (!items.length) {
    listEl.innerHTML = '';
    syncNetMonitorEmptyState(listEl, false);
    renderNetInspectorPanel(getSelectedNetMonitorItem());
    return;
  }

  // Mostra as mais recentes no topo
  syncNetMonitorEmptyState(listEl, true);
  listEl.innerHTML = '';
  var frag = document.createDocumentFragment();
  for (var i = items.length - 1; i >= 0; i--) {
    frag.appendChild(buildNetRowElement(items[i]));
  }
  listEl.appendChild(frag);
  syncNetListRovingTabindex(listEl);
  renderNetInspectorPanel(getSelectedNetMonitorItem());
}

function selectNetMonitorItem(id) {
  var nextId = (id == null || id === '') ? null : Number(id);
  if (nextId !== null && isNaN(nextId)) { nextId = null; }
  var prevId = netMonitorSelectedId;
  netMonitorSelectedId = nextId;

  var selectedItem = null;
  if (nextId !== null) {
    if (netMonitorSelectedItem && netMonitorSelectedItem.id === nextId) {
      selectedItem = netMonitorSelectedItem;
    } else {
      for (var i = 0; i < netMonitorItems.length; i++) {
        if (netMonitorItems[i].id === nextId) {
          selectedItem = netMonitorItems[i];
          break;
        }
      }
    }
  }
  netMonitorSelectedItem = selectedItem;

  var listEl = document.getElementById('net-monitor-list');
  if (listEl) {
    if (prevId != null && prevId !== nextId) {
      var prevRow = listEl.querySelector('.net-row[data-net-select="' + prevId + '"]');
      if (prevRow) {
        prevRow.classList.remove('selected');
        prevRow.setAttribute('aria-selected', 'false');
        prevRow.setAttribute('tabindex', '-1');
      }
    }
    var newRow = listEl.querySelector('.net-row[data-net-select="' + nextId + '"]');
    var zeroRows = listEl.querySelectorAll('.net-row[tabindex="0"]');
    for (var z = 0; z < zeroRows.length; z++) {
      if (zeroRows[z] !== newRow) {
        zeroRows[z].setAttribute('tabindex', '-1');
      }
    }
    if (newRow) {
      newRow.classList.add('selected');
      newRow.setAttribute('aria-selected', 'true');
      newRow.setAttribute('tabindex', '0');
    } else {
      syncNetListRovingTabindex(listEl);
    }
  }

  renderNetInspectorPanel(selectedItem);

  if (selectedItem && !selectedItem.responseLoaded) {
    var gen = netMonitorGen;
    var wasAppError = !!selectedItem.appError;
    ensureNetItemResponse(selectedItem).then(function () {
      if (gen !== netMonitorGen) { return; }
      if (!wasAppError && selectedItem.appError) {
        updateNetMonitorRowAfterAppError(selectedItem);
      } else if (selectedItem.id === netMonitorSelectedId) {
        renderNetInspectorPanel(selectedItem);
      }
    }).catch(function (err) {
      if (gen !== netMonitorGen || selectedItem.id !== netMonitorSelectedId) { return; }
      renderNetInspectorPanel(selectedItem);
      var fb = document.getElementById('net-inspector-feedback');
      if (fb) {
        var msg = typeof formatErr === 'function' ? formatErr(err) : ((err && err.message) || String(err || 'falha'));
        fb.innerHTML = '<span class="err">Erro ao carregar corpo da resposta: ' + esc(msg) + '</span>';
      }
    });
  }
}

function closeNetMonitorInspector() {
  var prevId = netMonitorSelectedId;
  selectNetMonitorItem(null);
  var listEl = document.getElementById('net-monitor-list');
  if (listEl) {
    var row = prevId != null
      ? listEl.querySelector('.net-row[data-net-select="' + prevId + '"]')
      : null;
    if (!row) { row = listEl.querySelector('.net-row[data-net-select]'); }
    if (row && typeof row.focus === 'function') { row.focus(); }
  }
}

function loadNetworkMonitorFromHar() {
  if (netFluigState !== 'fluig') {
    renderNetworkMonitor();
    return;
  }
  var net = typeof chrome !== 'undefined' && chrome.devtools && chrome.devtools.network;
  if (!net || typeof net.getHAR !== 'function') {
    renderNetworkMonitor();
    return;
  }
  net.getHAR(function (har) {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) { /* silencia lastError */ }
    if (netFluigState !== 'fluig') { return; }
    var entries = (har && har.entries) || [];
    var created = [];
    entries.forEach(function (entry) {
      var startedMs = entryStartedMs(entry);
      if (netMonitorCutoffMs > 0 && startedMs > 0 && startedMs <= netMonitorCutoffMs) { return; }
      try {
        var item = createNetMonitorItem(entry);
        if (item) { created.push(item); }
      } catch (e) {}
    });
    renderNetworkMonitor();
    for (var i = 0; i < created.length; i++) {
      probeNetItemAppError(created[i]);
    }
  });
}

var netClearConfirmTimer = null;

function resetNetClearConfirm(restoreSummary) {
  if (netClearConfirmTimer) {
    clearTimeout(netClearConfirmTimer);
    netClearConfirmTimer = null;
  }
  var btn = document.getElementById('btn-net-clear');
  if (btn) {
    if (typeof btn.removeAttribute === 'function') { btn.removeAttribute('data-confirm'); }
    if (btn.classList) { btn.classList.remove('danger'); }
    btn.textContent = btn._origClearText || 'Limpar';
  }
  if (restoreSummary) {
    updateNetMonitorSummary();
  }
}

function confirmClearNetworkMonitor() {
  var btn = document.getElementById('btn-net-clear');
  if (!btn) {
    clearNetworkMonitor();
    return true;
  }
  if (!netMonitorItems.length) {
    resetNetClearConfirm(true);
    return false;
  }
  if (btn.getAttribute && btn.getAttribute('data-confirm') === '1') {
    resetNetClearConfirm(false);
    clearNetworkMonitor();
    return true;
  }
  if (btn._origClearText == null) {
    btn._origClearText = btn.textContent || 'Limpar';
  }
  if (typeof btn.setAttribute === 'function') { btn.setAttribute('data-confirm', '1'); }
  if (btn.classList) { btn.classList.add('danger'); }
  btn.textContent = 'Confirmar limpar?';
  var statusEl = document.getElementById('net-monitor-status');
  if (statusEl) {
    var count = netMonitorItems.length;
    statusEl.textContent = 'Clique novamente para limpar ' + count + (count === 1 ? ' chamada' : ' chamadas');
  }
  if (netClearConfirmTimer) { clearTimeout(netClearConfirmTimer); }
  netClearConfirmTimer = setTimeout(function () {
    netClearConfirmTimer = null;
    resetNetClearConfirm(true);
  }, 3000);
  return false;
}

function clearNetworkMonitor() {
  resetNetClearConfirm(false);
  netMonitorGen++;
  netMonitorItems = [];
  netMonitorSeen = Object.create(null);
  netMonitorSelectedId = null;
  netMonitorSelectedItem = null;
  netMonitorCutoffMs = 0;
  netBootBuffer = [];
  renderNetworkMonitor();
}

function onNavigatedNetworkMonitor() {
  netBootBuffer = [];
  netFluigState = 'unknown';
  var preserveEl = document.getElementById('net-opt-preserve');
  if (preserveEl && !preserveEl.checked) {
    clearNetworkMonitor();
  }
}

function onFluigStateChange(isFluig) {
  if (isFluig) {
    var shouldSyncHar = netFluigState !== 'fluig';
    netFluigState = 'fluig';
    var buf = netBootBuffer;
    netBootBuffer = [];
    var created = [];
    for (var i = 0; i < buf.length; i++) {
      try {
        var item = createNetMonitorItem(buf[i]);
        if (item) { created.push(item); }
      } catch (e) {}
    }
    if (created.length) {
      renderNetworkMonitor();
      for (var j = 0; j < created.length; j++) {
        probeNetItemAppError(created[j]);
      }
    }
    if (shouldSyncHar) { loadNetworkMonitorFromHar(); }
  } else {
    netFluigState = 'non-fluig';
    netBootBuffer = [];
  }
}

function isPageChangeEntry(entry) {
  if (!entry || !entry.request || !entry.request.url) { return false; }
  if (typeof isPanelCall === 'function' && isPanelCall(entry)) { return false; }
  var url = String(entry.request.url);
  var path = url.split('?')[0].split('#')[0];
  if (/\.(js|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|map)($|\?)/i.test(path)) { return false; }
  var type = String(entry._resourceType || '').toLowerCase();
  if (type === 'document') { return true; }
  if (/\/streamcontrol\//i.test(url)) { return true; }
  if (/workflowview|ecm_workflowview|cardviewer/i.test(url)) { return true; }
  if (/\/portal\/p\/[^/]+\/[^/?#]+/i.test(path)) { return true; }
  if (/\/wcm\/(page|widget|application)\b/i.test(path)) { return true; }
  if (/view\.ftl($|\?)/i.test(path)) { return true; }
  if (/renderWidget|pageRender|application\/render/i.test(url)) { return true; }
  return false;
}

function handleNetListKeydown(e) {
  var listEl = e.currentTarget;
  var targetRow = e.target && e.target.closest ? e.target.closest('.net-row[data-net-select]') : null;
  if (!targetRow || !listEl.contains(targetRow)) { return; }

  var key = e.key;
  if (key === 'Escape' && netMonitorSelectedId != null) {
    e.preventDefault();
    selectNetMonitorItem(null);
    return;
  }
  if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
    e.preventDefault();
    selectNetMonitorItem(targetRow.getAttribute('data-net-select'));
    return;
  }

  if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') {
    return;
  }

  var allRows = listEl.querySelectorAll('.net-row[data-net-select]');
  var visibleRows = [];
  var idx = -1;
  for (var i = 0; i < allRows.length; i++) {
    if (!allRows[i].hidden) {
      if (allRows[i] === targetRow) { idx = visibleRows.length; }
      visibleRows.push(allRows[i]);
    }
  }
  if (!visibleRows.length || idx < 0) { return; }

  var nextIdx = idx;
  if (key === 'ArrowDown') {
    nextIdx = Math.min(visibleRows.length - 1, idx + 1);
  } else if (key === 'ArrowUp') {
    nextIdx = Math.max(0, idx - 1);
  } else if (key === 'Home') {
    nextIdx = 0;
  } else if (key === 'End') {
    nextIdx = visibleRows.length - 1;
  }

  e.preventDefault();
  var nextRow = visibleRows[nextIdx];
  if (nextRow && nextRow !== targetRow) {
    targetRow.setAttribute('tabindex', '-1');
    nextRow.setAttribute('tabindex', '0');
    nextRow.focus();
    if (typeof nextRow.scrollIntoView === 'function') {
      nextRow.scrollIntoView({ block: 'nearest' });
    }
  }
}

function handleNetRequestFinished(entry) {
  var added = null;
  var pageChange = false;
  try {
    added = createNetMonitorItem(entry);
    pageChange = netFluigState !== 'non-fluig' && isPageChangeEntry(entry);
  } catch (e) {
    added = null;
    pageChange = false;
  }
  if (added) {
    updateNetTabBadge();
    updateNetMonitorSummary();
    var listEl = document.getElementById('net-monitor-list');
    if (listEl) {
      if (added._evictedId != null) {
        var evictedEl = listEl.querySelector('[data-net-select="' + added._evictedId + '"]');
        if (evictedEl && evictedEl.parentNode) {
          evictedEl.parentNode.removeChild(evictedEl);
        }
      }
      if (netItemMatchesFilter(added)) {
        syncNetMonitorEmptyState(listEl, true);
        var rowEl = buildNetRowElement(added);
        var wasScrolled = listEl.scrollTop > 0;
        listEl.insertBefore(rowEl, listEl.firstChild);
        if (wasScrolled) {
          listEl.scrollTop += rowEl.offsetHeight;
        }
      }
      var hasRows = !!((listEl.querySelector && listEl.querySelector('.net-row')) ||
        (listEl.children && listEl.children.length > 0));
      syncNetMonitorEmptyState(listEl, hasRows);
      if (hasRows) {
        syncNetListRovingTabindex(listEl);
      }
    }
    probeNetItemAppError(added);
  }
  // Documento, iframe do formulario ou pagina do portal: o Fluig monta o
  // conteudo depois da resposta. A assinatura e relida em alguns instantes.
  if (pageChange && typeof schedulePageWatch === 'function') {
    schedulePageWatch();
  }
}

function initNetworkMonitor() {
  var listEl = document.getElementById('net-monitor-list');
  if (listEl && !listEl._netKeyBound) {
    listEl._netKeyBound = true;
    listEl.addEventListener('keydown', handleNetListKeydown);
  }
  var inspEl = document.getElementById('net-monitor-inspector');
  if (inspEl && !inspEl._netInspBound) {
    inspEl._netInspBound = true;
    inspEl.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest) { return; }
      var closeBtn = e.target.closest('[data-net-close]');
      if (closeBtn) {
        e.preventDefault();
        if (typeof e.stopPropagation === 'function') { e.stopPropagation(); }
        closeNetMonitorInspector();
      }
    });
    inspEl.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && netMonitorSelectedId != null) {
        e.preventDefault();
        closeNetMonitorInspector();
      }
    });
  }
  var clearBtn = document.getElementById('btn-net-clear');
  if (clearBtn && !clearBtn._netClearKeyBound) {
    clearBtn._netClearKeyBound = true;
    clearBtn.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && clearBtn.getAttribute && clearBtn.getAttribute('data-confirm') === '1') {
        e.preventDefault();
        resetNetClearConfirm(true);
      }
    });
  }
  loadNetworkMonitorFromHar();
  var net = typeof chrome !== 'undefined' && chrome.devtools && chrome.devtools.network;
  if (net && net.onRequestFinished && typeof net.onRequestFinished.addListener === 'function') {
    net.onRequestFinished.addListener(handleNetRequestFinished);
  }
}
