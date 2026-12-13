// js/field-browser.js — Browser de campos e tabelas pai-filho
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// Browser de campos (aba Ler)
// ---------------------------------------------------------------------------
//
// Mostra os campos da pagina separados em:
//   1. Campos simples (ordem alfabetica)
//   2. Tabelas pai-filho (agrupadas e COLAPSADAS por padrao para nao poluir)
//
// Ao digitar no filtro, busca tanto nos campos normais quanto dentro das
// tabelas (expandindo automaticamente o que casar).

var browserFields = [];
var browserRows = [];
var browserExpandedTables = Object.create(null);
var browserTableModes = Object.create(null); // tableName -> 'grid' | 'columns'
var browserSelectedCells = Object.create(null); // tableName -> { rowIdx, colName, rawName, value, type, disabled, readOnly, visible, zoom }
var browserCellDrafts = Object.create(null); // tableName -> { rawName -> draft string }
var browserTableRenderCache = Object.create(null); // tableName -> tbl render model

function clearBrowserCellDrafts() {
  browserCellDrafts = Object.create(null);
}

function getDgCellDraft(tName, rawName) {
  if (!tName || !rawName || !hasOwn(browserCellDrafts, tName)) { return null; }
  var tblDrafts = browserCellDrafts[tName];
  return hasOwn(tblDrafts, rawName) ? tblDrafts[rawName] : null;
}

function clearDgCellDraft(tName, rawName) {
  if (!tName || !rawName || !hasOwn(browserCellDrafts, tName)) { return; }
  delete browserCellDrafts[tName][rawName];
}

function setDgCellDraft(tName, rawName, draftVal, appliedVal) {
  if (!tName || !rawName) { return; }
  var next = draftVal != null ? String(draftVal) : '';
  var orig = appliedVal != null ? String(appliedVal) : '';
  if (next === orig) {
    clearDgCellDraft(tName, rawName);
    return;
  }
  if (!hasOwn(browserCellDrafts, tName)) {
    setOwn(browserCellDrafts, tName, Object.create(null));
  }
  setOwn(browserCellDrafts[tName], rawName, next);
}

function syncDgDirtyUi(tName, taVal) {
  if (!tName || !hasOwn(browserSelectedCells, tName)) { return false; }
  var selected = browserSelectedCells[tName];
  var appliedVal = selected.value != null ? String(selected.value) : '';
  var curVal = taVal != null ? String(taVal) : appliedVal;
  var isDirty = curVal !== appliedVal;
  setDgCellDraft(tName, selected.rawName, curVal, appliedVal);

  var badge = document.getElementById('dg-dirty-' + tName);
  if (badge) { badge.hidden = !isDirty; }

  var body = document.getElementById('field-browser-body');
  var gridWrap = findElByDataAttr(body, 'data-dg-table', tName);
  if (gridWrap) {
    var cells = gridWrap.querySelectorAll('.dg-cell');
    for (var ci = 0; ci < cells.length; ci++) {
      var c = cells[ci];
      if (c.getAttribute('data-dg-raw') === selected.rawName ||
          (c.getAttribute('data-dg-row') === selected.rowIdx && c.getAttribute('data-dg-col') === selected.colName)) {
        c.classList.toggle('dirty', isDirty);
      }
    }
  }
  return isDirty;
}

function syncDgDirtyFromTextarea(ta) {
  if (!ta) { return false; }
  var tName = ta.getAttribute ? ta.getAttribute('data-dg-table') : '';
  if (!tName && ta.id && ta.id.indexOf('dg-val-') === 0) {
    tName = ta.id.slice('dg-val-'.length);
  }
  if (!tName) { return false; }
  return syncDgDirtyUi(tName, ta.value);
}
var browserRetryTimer = null;
var browserFollowUpTimer = null;
var browserRetryCount = 0;
var browserLoadPending = false;
var BROWSER_MAX_RETRIES = 25;
var BROWSER_RETRY_MS = 650;

function cancelFieldBrowserRetry() {
  if (browserRetryTimer) {
    clearTimeout(browserRetryTimer);
    browserRetryTimer = null;
  }
  if (browserFollowUpTimer) {
    clearTimeout(browserFollowUpTimer);
    browserFollowUpTimer = null;
  }
}

function loadFieldBrowser(isRetry) {
  var body = document.getElementById('field-browser-body');
  if (!body) { return; }
  var ctxErr = typeof getPageContextError === 'function' ? getPageContextError() : '';
  if (ctxErr) {
    cancelFieldBrowserRetry();
    browserLoadPending = false;
    body.innerHTML = '<span class="muted">' + esc(ctxErr) + '</span>';
    return;
  }
  if (typeof loadFormMeta === 'function') { loadFormMeta(); }
  if (isRetry !== true) {
    cancelFieldBrowserRetry();
    browserRetryCount = 0;
  }
  browserLoadPending = true;
  var fieldStatus = document.getElementById('field-status');
  var hasList = !!body.querySelector('.dump-row, .browser-table-band, .dg-table');
  if (!browserFields.length && !hasList) {
    body.innerHTML = '<span class="muted">Carregando campos…</span>';
  } else if (fieldStatus) {
    fieldStatus.textContent = 'atualizando';
  }

  ensureFieldIndex().then(function (index) {
    browserFields = (index && index.fields) || [];
    browserRows = (index && index.rows) || [];
    // Retenta somente se o indice indicar que ha um frame ou formulario ainda carregando
    var stillLoading = Boolean(index && index.formLoading);

    if (browserFields.length > 0) {
      renderFieldBrowser();
    }

    // No Fluig (pageworkflowview), o iframe do formulario (#workflowView-cardViewer)
    // e criado de forma assincrona alguns segundos apos a navegacao da pagina.
    if (stillLoading && browserRetryCount < BROWSER_MAX_RETRIES) {
      browserRetryCount++;
      if (browserRetryTimer) { clearTimeout(browserRetryTimer); }
      browserRetryTimer = setTimeout(function () {
        browserRetryTimer = null;
        loadFieldBrowser(true);
      }, BROWSER_RETRY_MS);
      return;
    }

    cancelFieldBrowserRetry();
    browserRetryCount = 0;
    browserLoadPending = false;
    renderFieldBrowser();

    // Faz uma releitura silenciosa 900ms apos o carregamento inicial do iframe
    // caso scripts $(document).ready do formulario criem linhas ou preencham campos.
    if (browserFields.length > 0) {
      browserFollowUpTimer = setTimeout(function () {
        browserFollowUpTimer = null;
        invalidateFieldIndex();
        if (typeof loadFormEvents === 'function') { loadFormEvents({ eventsOnly: true }); }
        ensureFieldIndex().then(function (fresh) {
          if (fresh && fresh.fields && fresh.fields.length >= browserFields.length) {
            browserFields = fresh.fields;
            browserRows = fresh.rows || [];
            renderFieldBrowser();
          }
        });
      }, 900);
    }
  });
}

function browserFieldTags(f, insideTable) {
  var tags = [];
  var rowCount = Number(f.rowCount) || 0;
  var occurrences = Number(f.occurrences) || 0;
  if (f.disabled) { tags.push('<span class="tag warn">desabilitado</span>'); }
  if (!insideTable) {
    if (rowCount > 0) { tags.push('<span class="tag">' + esc(rowCount) + ' linha(s)</span>'); }
    else if (occurrences > 1) { tags.push('<span class="tag">' + esc(occurrences) + '×</span>'); }
    if (f.table) { tags.push('<span class="tag">' + esc(f.table) + '</span>'); }
  } else {
    if (occurrences > 1 && !f.child) { tags.push('<span class="tag">' + esc(occurrences) + '×</span>'); }
  }
  if (f.type === 'span') { tags.push('<span class="tag">somente leitura</span>'); }
  else if (f.type) { tags.push('<span class="tag">' + esc(f.type) + '</span>'); }
  return tags.join(' ');
}

function findElByDataAttr(root, attr, val) {
  if (!root || !root.querySelectorAll) { return null; }
  var list = root.querySelectorAll('[' + attr + ']');
  for (var i = 0; i < list.length; i++) {
    if (list[i].getAttribute(attr) === val) { return list[i]; }
  }
  return null;
}

function previewFieldValue(v) {
  var s = String(v == null ? '' : v).replace(/\s+/g, ' ').replace(/^ | $/g, '');
  return s.length > 60 ? s.slice(0, 60) + '\u2026' : s;
}

function browserRowHtml(f, insideTable) {
  var displayName = f.name || f.logical;
  var sendName = f.name || f.logical;
  var escapedName = esc(sendName).replace(/"/g, '&quot;');
  var valEsc = esc(f.value || '').replace(/"/g, '&quot;');
  return '<div class="dump-row" role="listitem">' +
    '<div class="dump-name"><div class="inline-flex-gap-sm">' +
    '<button type="button" class="dump-read-btn" data-browse-read="' + escapedName + '" title="Ler e editar ' + escapedName + '"><code>' + esc(displayName) + '</code></button>' +
    '<button type="button" class="btn-icon" data-copy="' + escapedName + '" title="Copiar nome do campo" aria-label="Copiar nome do campo ' + escapedName + '">' + COPY_SVG + '</button></div>' +
    '<div class="dump-tags">' + browserFieldTags(f, insideTable) + '</div></div>' +
    '<div class="dump-val">' + renderValue(f.value || '') + '</div>' +
    '<div class="dump-acts">' +
    '<button type="button" class="btn-icon" data-copy="' + valEsc + '" title="Copiar valor" aria-label="Copiar valor de ' + escapedName + '">' + COPY_SVG + '</button>' +
    '</div>' +
    '</div>';
}

function renderDgInspectorHtml(tName, selected) {
  if (!selected) {
    return '<div class="dg-inspector-empty">Clique em uma célula acima para visualizar ou editar o valor diretamente aqui.</div>';
  }
  var rawEsc = esc(selected.rawName).replace(/"/g, '&quot;');
  var tNameEsc = esc(tName).replace(/"/g, '&quot;');
  var appliedVal = selected.value != null ? String(selected.value) : '';
  var draftVal = getDgCellDraft(tName, selected.rawName);
  var taVal = draftVal != null ? draftVal : appliedVal;
  var isDirty = taVal !== appliedVal;
  var focusBtn = selected.visible !== false
    ? '<button type="button" class="btn-icon-text" data-focus-elem="' + rawEsc + '" title="Rolar e destacar no formulário">' +
        TARGET_SVG + '<span>Localizar</span>' +
      '</button>'
    : '<span class="muted text-xs">(oculto)</span>';

  var html = '<div class="dg-inspector-head">' +
    '<span class="dg-inspector-title">Linha ' + esc(selected.rowIdx) + ' · <code>' + esc(selected.rawName) + '</code>' +
    (selected.zoom ? ' <span class="tag">zoom</span>' : '') +
    '<span class="tag warn dg-dirty-badge" id="dg-dirty-' + tNameEsc + '"' + (isDirty ? '' : ' hidden') + '>não aplicado</span>' +
    '<button type="button" class="btn-icon" data-copy="' + rawEsc + '" title="Copiar nome do campo" aria-label="Copiar nome do campo ' + rawEsc + '">' + COPY_SVG + '</button>' +
    focusBtn + '</span>' +
    '<div class="dg-inspector-acts">' +
    '<button type="button" class="btn-warn" data-dg-apply-dom="' + tNameEsc + '" title="Altera o valor no DOM. Não grava no Fluig.">Aplicar só na tela</button>' +
    '<button type="button" data-dg-reload-cell="' + tNameEsc + '" title="Reler valor atual do campo">Reler</button>' +
    '<button type="button" data-dg-copy-val="' + tNameEsc + '" title="Copiar conteúdo da célula">Copiar</button>' +
    '<button type="button" data-revert-ta="dg-val-' + tNameEsc + '" title="Reverter para o valor original do formulário (Ctrl+Z)">Reverter</button>' +
    '</div></div>';
  html += '<textarea class="dg-inspector-textarea" id="dg-val-' + tNameEsc + '" data-dg-table="' + tNameEsc + '" aria-label="Valor de ' + rawEsc + '" placeholder="(vazio)">' + esc(taVal) + '</textarea>';
  html += renderZoomLines(selected.zoom);
  html += '<div class="dg-inspector-feedback" id="dg-status-' + tNameEsc + '" aria-live="polite"></div>';
  return html;
}

function renderDataGripGrid(tbl, matchedRowsMap, shownRowKeys) {
  var tName = tbl.name;
  var cols = tbl.fields.map(function (f) { return f.logical; });
  // Remove duplicados de colunas preservando a ordem
  var uniqueCols = [];
  cols.forEach(function (c) { if (uniqueCols.indexOf(c) < 0) { uniqueCols.push(c); } });

  var selected = hasOwn(browserSelectedCells, tName) ? browserSelectedCells[tName] : null;
  var hasVisibleSelection = !!(selected && shownRowKeys.indexOf(selected.rowIdx) >= 0 && uniqueCols.indexOf(selected.colName) >= 0);

  var html = '<div class="dg-grid-wrap" data-dg-table="' + esc(tName) + '">';
  html += '<div class="dg-scroll-pane">';
  html += '<table class="dg-table" role="grid" aria-label="Tabela ' + esc(tName) + '">';

  // Cabeçalho da tabela
  html += '<thead><tr>';
  html += '<th scope="col" class="dg-th-idx">#</th>';
  uniqueCols.forEach(function (colName) {
    var fMeta = tbl.fields.filter(function (f) { return f.logical === colName; })[0];
    var badge = (fMeta && fMeta.type) ? '<span class="dg-col-badge">' + esc(fMeta.type) + '</span>' : '';
    html += '<th scope="col"><div class="dg-col-header" title="' + esc(colName) + '">' +
      '<span class="dg-col-title">' + esc(colName) + '</span>' + badge +
      '</div></th>';
  });
  html += '</tr></thead>';

  // Linhas de dados
  html += '<tbody>';
  shownRowKeys.forEach(function (lk, rowIdxPos) {
    var rList = hasOwn(matchedRowsMap, lk) ? matchedRowsMap[lk] : [];
    var rowData = Object.create(null);
    rList.forEach(function (item) {
      setOwn(rowData, item.logical, item);
    });

    var rowKeyAttr = esc(tName + ':' + lk).replace(/"/g, '&quot;');
    html += '<tr>';
    html += '<th scope="row" class="dg-td-idx" title="Linha ' + esc(lk) + '">' +
      '<div class="dg-idx-wrap">' +
      '<span>' + esc(lk) + '</span>' +
      '<button type="button" class="btn-icon dg-copy-row-btn" data-copy-row="' + rowKeyAttr + '" title="Copiar linha ' + esc(lk) + ' completa (JSON)" aria-label="Copiar linha ' + esc(lk) + ' completa como JSON">' + COPY_SVG + '</button>' +
      '</div></th>';

    uniqueCols.forEach(function (colName, colIdxPos) {
      var cellItem = hasOwn(rowData, colName) ? rowData[colName] : null;
      var cellVal = cellItem ? cellItem.value : '';
      var rawName = cellItem ? cellItem.name : (colName + '___' + lk);
      var isEmpty = cellVal === '' || cellVal == null;
      var draftCellVal = getDgCellDraft(tName, rawName);
      var isDirtyCell = draftCellVal != null && draftCellVal !== String(cellVal != null ? cellVal : '');
      var isSelected = !!(selected && selected.rowIdx === lk && selected.colName === colName);
      var isTabStop = hasVisibleSelection ? isSelected : (rowIdxPos === 0 && colIdxPos === 0);
      var cellTitle = isEmpty ? 'Clique para inspecionar' : esc(cellVal);

      html += '<td class="dg-cell' + (isSelected ? ' selected' : '') + (isEmpty ? ' empty' : '') + (isDirtyCell ? ' dirty' : '') + '" ' +
        'role="gridcell" ' +
        'aria-selected="' + (isSelected ? 'true' : 'false') + '" ' +
        'tabindex="' + (isTabStop ? '0' : '-1') + '" ' +
        'data-dg-cell="' + esc(tName) + '" ' +
        'data-dg-row="' + esc(lk) + '" ' +
        'data-dg-col="' + esc(colName) + '" ' +
        'data-dg-raw="' + esc(rawName) + '" ' +
        'data-dg-type="' + esc(cellItem ? (cellItem.type || '') : '') + '" ' +
        'data-dg-disabled="' + (cellItem && cellItem.disabled ? 'true' : 'false') + '" ' +
        'data-dg-readonly="' + (cellItem && cellItem.readOnly ? 'true' : 'false') + '" ' +
        'data-dg-visible="' + (cellItem && cellItem.visible === false ? 'false' : 'true') + '" ' +
        'title="' + cellTitle + '">';
      html += isEmpty ? '(vazio)' : esc(cellVal);
      html += '</td>';
    });

    html += '</tr>';
  });
  html += '</tbody>';
  html += '</table>';
  html += '</div>'; // .dg-scroll-pane

  // Inspector inferior estilo DataGrip
  html += '<div class="dg-inspector">';
  html += renderDgInspectorHtml(tName, selected);
  html += '</div>'; // .dg-inspector

  html += '</div>'; // .dg-grid-wrap
  return html;
}

function renderBrowserTableViewHtml(tbl) {
  var maxRows = Number(tbl.maxRows) || 0;
  if (tbl.mode === 'grid' && maxRows > 0) {
    var shownRowKeys = Object.keys(tbl.rowsMap).sort(function (a, b) { return Number(a) - Number(b); });
    if (!shownRowKeys.length) {
      return '<span class="muted pad-xs">Nenhuma linha encontrada.</span>';
    }
    return renderDataGripGrid(tbl, tbl.rowsMap, shownRowKeys);
  }
  return '<div role="list" aria-label="Campos de ' + esc(tbl.name) + '">' +
    tbl.fields.map(function (f) { return browserRowHtml(f, true); }).join('') +
    '</div>';
}

function renderBrowserTableContentHtml(tbl) {
  var maxRows = Number(tbl.maxRows) || 0;
  var html = '';
  if (maxRows > 0) {
    html += '<div class="browser-table-toolbar">' +
      '<span class="muted text-xs-mr">Exibir como:</span>' +
      '<button type="button" class="chip' + (tbl.mode === 'grid' ? ' active' : '') + '" data-tbl-mode="' + esc(tbl.name) + ':grid" aria-pressed="' + (tbl.mode === 'grid' ? 'true' : 'false') + '">Tabela / Grid</button>' +
      '<button type="button" class="chip' + (tbl.mode === 'columns' ? ' active' : '') + '" data-tbl-mode="' + esc(tbl.name) + ':columns" aria-pressed="' + (tbl.mode === 'columns' ? 'true' : 'false') + '">Colunas (resumo)</button>' +
      '</div>';
  }
  html += '<div class="browser-table-view">' + renderBrowserTableViewHtml(tbl) + '</div>';
  return html;
}

function initDgTextareaForTable(tName) {
  if (!tName || !hasOwn(browserSelectedCells, tName)) { return; }
  var ta = document.getElementById('dg-val-' + tName);
  if (ta) { initTextareaHistory(ta, browserSelectedCells[tName].value || '', ta.value); }
}

function selectDataGridCell(elCell) {
  if (!elCell) { return null; }
  var tName = elCell.getAttribute('data-dg-cell');
  var prevSel = hasOwn(browserSelectedCells, tName) ? browserSelectedCells[tName] : null;
  if (prevSel) {
    var prevTa = document.getElementById('dg-val-' + tName);
    if (prevTa) {
      var prevApplied = prevSel.value != null ? String(prevSel.value) : '';
      setDgCellDraft(tName, prevSel.rawName, prevTa.value, prevApplied);
      var prevGrid = elCell.closest ? elCell.closest('.dg-grid-wrap[data-dg-table]') : null;
      if (prevGrid) {
        var prevCellEl = findElByDataAttr(prevGrid, 'data-dg-raw', prevSel.rawName);
        if (prevCellEl) { prevCellEl.classList.toggle('dirty', prevTa.value !== prevApplied); }
      }
    }
  }
  var rowIdx = elCell.getAttribute('data-dg-row');
  var colName = elCell.getAttribute('data-dg-col');
  var rawName = elCell.getAttribute('data-dg-raw');
  var cellType = elCell.getAttribute('data-dg-type');
  var cellDisabled = elCell.getAttribute('data-dg-disabled') === 'true';
  var cellReadOnly = elCell.getAttribute('data-dg-readonly') === 'true';
  var cellVisible = elCell.getAttribute('data-dg-visible') !== 'false';

  // Encontra o valor real indexado
  var foundVal = '';
  var foundZoom = null;
  for (var bi = 0; bi < browserRows.length; bi++) {
    var br = browserRows[bi];
    if (br.name === rawName || (br.child === rowIdx && br.logical === colName)) {
      foundVal = br.value;
      foundZoom = br.zoom || null;
      if (!cellReadOnly && br.readOnly) { cellReadOnly = true; }
      if (br.visible === false) { cellVisible = false; }
      break;
    }
  }

  var selObj = {
    rowIdx: rowIdx,
    colName: colName,
    rawName: rawName,
    value: foundVal,
    type: cellType,
    disabled: cellDisabled,
    readOnly: cellReadOnly,
    visible: cellVisible,
    zoom: foundZoom
  };
  setOwn(browserSelectedCells, tName, selObj);

  var gridWrap = elCell.closest ? elCell.closest('.dg-grid-wrap[data-dg-table]') : null;
  if (gridWrap) {
    var allCells = gridWrap.querySelectorAll('.dg-cell');
    for (var ci = 0; ci < allCells.length; ci++) {
      var c = allCells[ci];
      var isTarget = (c === elCell);
      c.classList.toggle('selected', isTarget);
      c.setAttribute('aria-selected', isTarget ? 'true' : 'false');
      c.setAttribute('tabindex', isTarget ? '0' : '-1');
    }
    var inspector = gridWrap.querySelector('.dg-inspector');
    if (inspector) {
      inspector.innerHTML = renderDgInspectorHtml(tName, selObj);
    }
  }

  var ta = document.getElementById('dg-val-' + tName);
  if (ta) { initTextareaHistory(ta, foundVal, ta.value); }
  return selObj;
}

function updateZoomReadInInspector(inspector, zoomObj, anchorTa) {
  if (!inspector) { return; }
  var existingZoom = inspector.querySelector('.zoom-read');
  var zoomHtml = renderZoomLines(zoomObj);
  if (existingZoom && zoomHtml) {
    existingZoom.outerHTML = zoomHtml;
  } else if (existingZoom && !zoomHtml) {
    existingZoom.parentNode.removeChild(existingZoom);
  } else if (!existingZoom && zoomHtml) {
    if (anchorTa && anchorTa.insertAdjacentHTML) {
      anchorTa.insertAdjacentHTML('afterend', zoomHtml);
    } else {
      var fb = inspector.querySelector('.dg-inspector-feedback');
      if (fb && fb.insertAdjacentHTML) { fb.insertAdjacentHTML('beforebegin', zoomHtml); }
    }
  }
}

function updateCellNodeDisplay(cell, valStr) {
  if (!cell) { return; }
  var isEmpty = valStr === '';
  cell.textContent = isEmpty ? '(vazio)' : valStr;
  cell.classList.toggle('empty', isEmpty);
  cell.title = isEmpty ? 'Clique para inspecionar' : valStr;
}

function updateDumpRowsInDom(body, rawName, lg, child, previewVal, allowLogicalMatch) {
  if (!body || !body.querySelectorAll) { return; }
  var dumpRows = body.querySelectorAll('.dump-row');
  for (var di = 0; di < dumpRows.length; di++) {
    var row = dumpRows[di];
    var readBtn = row.querySelector ? row.querySelector('[data-browse-read]') : null;
    var attr = readBtn ? readBtn.getAttribute('data-browse-read') : row.getAttribute('data-browse-read');
    if (attr === rawName || (allowLogicalMatch && attr === lg)) {
      var valEl = row.querySelector('.dump-val');
      if (valEl) { valEl.innerHTML = renderValue(previewVal); }
      var copyValBtn = row.querySelector('.dump-acts [data-copy]');
      if (copyValBtn) { copyValBtn.setAttribute('data-copy', previewVal); }
    }
  }
}

function updateBrowserFieldMemory(rawName, valStr, zoomObj, rowIdx, colName) {
  var previewVal = previewFieldValue(valStr);
  var lg = colName || String(rawName).replace(/___\d+$/, '').replace(/^_/, '');
  var childMatch = String(rawName).match(/___(\d+)$/);
  var child = rowIdx != null ? String(rowIdx) : (childMatch ? childMatch[1] : null);
  var allowLogicalMatch = child === null;

  if (typeof fieldIndex !== 'undefined' && fieldIndex) {
    var idxFields = fieldIndex.fields || [];
    for (var fi = 0; fi < idxFields.length; fi++) {
      if (idxFields[fi].logical === lg && (child === null || idxFields[fi].occurrences === 1)) {
        idxFields[fi].value = previewVal;
        if (idxFields[fi].occurrences === 1) { allowLogicalMatch = true; }
      }
    }
    var idxRows = fieldIndex.rows || [];
    for (var ri = 0; ri < idxRows.length; ri++) {
      if (idxRows[ri].name === rawName || (child !== null && idxRows[ri].child === child && idxRows[ri].logical === lg)) {
        idxRows[ri].value = valStr;
      }
    }
  }

  for (var bi = 0; bi < browserFields.length; bi++) {
    if (browserFields[bi].logical === lg && (child === null || browserFields[bi].occurrences === 1)) {
      browserFields[bi].value = previewVal;
      if (browserFields[bi].occurrences === 1) { allowLogicalMatch = true; }
    }
  }

  for (var br = 0; br < browserRows.length; br++) {
    var rowItem = browserRows[br];
    if (rowItem.name === rawName || (child !== null && rowItem.child === child && rowItem.logical === lg)) {
      rowItem.value = valStr;
      if (zoomObj !== undefined) {
        rowItem.zoom = zoomObj;
      } else if (rowItem.zoom) {
        if (rowItem.zoom.display === rowItem.zoom.stored) {
          rowItem.zoom.display = valStr;
        }
        rowItem.zoom.stored = valStr;
      }
    }
  }

  return { previewVal: previewVal, lg: lg, child: child, allowLogicalMatch: allowLogicalMatch };
}

function applyIncrementalCellUpdate(tName, selected, newVal, zoomObj, statusHtml) {
  if (!selected) { return; }
  var valStr = newVal != null ? String(newVal) : '';
  selected.value = valStr;
  clearDgCellDraft(tName, selected.rawName);
  var mem = updateBrowserFieldMemory(selected.rawName, valStr, zoomObj, selected.rowIdx, selected.colName);
  var body = document.getElementById('field-browser-body');
  if (!body) { return; }

  var gridWrap = findElByDataAttr(body, 'data-dg-table', tName);
  if (gridWrap) {
    var cells = gridWrap.querySelectorAll('.dg-cell');
    for (var ci = 0; ci < cells.length; ci++) {
      var c = cells[ci];
      if (c.getAttribute('data-dg-raw') === selected.rawName ||
          (c.getAttribute('data-dg-row') === selected.rowIdx && c.getAttribute('data-dg-col') === selected.colName)) {
        updateCellNodeDisplay(c, valStr);
        c.classList.remove('dirty');
      }
    }
    var ta = document.getElementById('dg-val-' + tName);
    if (ta) {
      ta.value = valStr;
      initTextareaHistory(ta, valStr);
    }
    syncDgDirtyUi(tName, valStr);
    updateZoomReadInInspector(gridWrap.querySelector('.dg-inspector'), selected.zoom, ta);
    if (statusHtml != null) {
      var statusEl = document.getElementById('dg-status-' + tName);
      if (statusEl) { statusEl.innerHTML = statusHtml; }
    }
  }

  updateDumpRowsInDom(body, selected.rawName, mem.lg, mem.child, mem.previewVal, mem.allowLogicalMatch);
}

function renderFieldBrowser() {
  var body = document.getElementById('field-browser-body');
  if (!body) { return; }

  if (!browserFields.length) {
    body.innerHTML = '<span class="muted">Nenhum campo na página.</span>';
    var emptyStatus = document.getElementById('field-status');
    if (emptyStatus && emptyStatus.textContent === 'atualizando') { emptyStatus.textContent = ''; }
    return;
  }

  var term = (document.getElementById('read-field') || {}).value || '';
  var q = term.trim().toLowerCase();

  // Separa campos simples e agrupa tabelas pai-filho
  var simpleFields = [];
  var tablesMap = Object.create(null); // tableName -> { name: string, maxRows: 0, fields: [], rowsMap: {} }

  browserFields.forEach(function (f) {
    if (f.table || f.rowCount > 0) {
      var tName = f.table || 'Tabela pai-filho';
      if (!hasOwn(tablesMap, tName)) {
        setOwn(tablesMap, tName, { name: tName, maxRows: 0, fields: [], rowsMap: Object.create(null) });
      }
      var rowCnt = Number(f.rowCount) || 0;
      if (rowCnt > tablesMap[tName].maxRows) {
        tablesMap[tName].maxRows = rowCnt;
      }
      tablesMap[tName].fields.push(f);
    } else {
      simpleFields.push(f);
    }
  });

  // Agrupa as ocorrencias ___N por tabela e por linha
  browserRows.forEach(function (r) {
    var tName = r.table;
    if (!tName) {
      // Tenta achar pelo grupo de campos logicos
      for (var tk in tablesMap) {
        if (!hasOwn(tablesMap, tk)) { continue; }
        var hasCol = tablesMap[tk].fields.some(function (cf) { return cf.logical === r.logical; });
        if (hasCol) { tName = tk; break; }
      }
    }
    tName = tName || 'Tabela pai-filho';
    if (!hasOwn(tablesMap, tName)) {
      setOwn(tablesMap, tName, { name: tName, maxRows: 0, fields: [], rowsMap: Object.create(null) });
    }
    var lineNum = r.child || '0';
    if (!hasOwn(tablesMap[tName].rowsMap, lineNum)) {
      setOwn(tablesMap[tName].rowsMap, lineNum, []);
    }
    tablesMap[tName].rowsMap[lineNum].push(r);
  });

  // Filtra
  var filteredSimple = q
    ? simpleFields.filter(function (f) {
        return f.logical.toLowerCase().indexOf(q) >= 0 ||
          (f.value || '').toLowerCase().indexOf(q) >= 0;
      })
    : simpleFields;

  var tableKeys = Object.keys(tablesMap);
  var tablesRenderData = [];
  var totalTableFields = 0;

  tableKeys.forEach(function (tName) {
    var tbl = tablesMap[tName];
    var matchedFields = q
      ? tbl.fields.filter(function (f) {
          return tName.toLowerCase().indexOf(q) >= 0 ||
            f.logical.toLowerCase().indexOf(q) >= 0 ||
            (f.value || '').toLowerCase().indexOf(q) >= 0;
        })
      : tbl.fields;

    // Filtro por linhas
    var matchedRowsMap = Object.create(null);
    var hasMatchingRows = false;
    var rowKeys = Object.keys(tbl.rowsMap).sort(function (a, b) { return Number(a) - Number(b); });
    rowKeys.forEach(function (lk) {
      var rItems = tbl.rowsMap[lk];
      var filteredR = q
        ? rItems.filter(function (r) {
            return tName.toLowerCase().indexOf(q) >= 0 ||
              r.name.toLowerCase().indexOf(q) >= 0 ||
              r.logical.toLowerCase().indexOf(q) >= 0 ||
              (r.value || '').toLowerCase().indexOf(q) >= 0;
          })
        : rItems;
      if (filteredR.length > 0) {
        setOwn(matchedRowsMap, lk, filteredR);
        hasMatchingRows = true;
      }
    });

    if (matchedFields.length > 0 || hasMatchingRows) {
      var savedMode = hasOwn(browserTableModes, tName) ? browserTableModes[tName] : '';
      var currentMode = savedMode || (tbl.maxRows > 0 ? 'grid' : 'columns');
      tablesRenderData.push({
        name: tName,
        maxRows: tbl.maxRows,
        fields: matchedFields,
        rowsMap: matchedRowsMap,
        rowKeys: rowKeys,
        mode: currentMode,
        totalInTable: tbl.fields.length,
        // Se houver busca ativa, abre a tabela automaticamente para mostrar o resultado
        expanded: q ? true : !!(hasOwn(browserExpandedTables, tName) && browserExpandedTables[tName])
      });
      totalTableFields += matchedFields.length;
    }
  });

  if (filteredSimple.length === 0 && tablesRenderData.length === 0) {
    browserTableRenderCache = Object.create(null);
    body.innerHTML = '<span class="muted">Nenhum campo casa com o filtro.</span>';
    var missStatus = document.getElementById('field-status');
    if (missStatus && missStatus.textContent === 'atualizando') { missStatus.textContent = ''; }
    return;
  }

  // Captura snapshot de scroll e foco antes de substituir body.innerHTML
  var tabEl = document.getElementById('tab-formulario');
  var tabScrollTop = tabEl ? tabEl.scrollTop : 0;
  var dgScrolls = [];
  var prevGrids = body.querySelectorAll('[data-dg-table]');
  for (var gi = 0; gi < prevGrids.length; gi++) {
    var gEl = prevGrids[gi];
    var pane = gEl.querySelector('.dg-scroll-pane');
    if (pane) {
      dgScrolls.push({
        table: gEl.getAttribute('data-dg-table'),
        top: pane.scrollTop,
        left: pane.scrollLeft
      });
    }
  }

  var focusSnap = null;
  var activeEl = document.activeElement;
  if (activeEl && body.contains(activeEl)) {
    focusSnap = {
      id: activeEl.id || '',
      dgCell: activeEl.hasAttribute('data-dg-cell') ? {
        tName: activeEl.getAttribute('data-dg-cell'),
        rowIdx: activeEl.getAttribute('data-dg-row'),
        colName: activeEl.getAttribute('data-dg-col')
      } : null,
      toggleTable: activeEl.getAttribute('data-toggle-table') || '',
      tblMode: activeEl.getAttribute('data-tbl-mode') || '',
      browseRead: activeEl.getAttribute('data-browse-read') || '',
      selStart: null,
      selEnd: null,
      selDir: null
    };
    if (activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT') {
      try {
        focusSnap.selStart = activeEl.selectionStart;
        focusSnap.selEnd = activeEl.selectionEnd;
        focusSnap.selDir = activeEl.selectionDirection;
      } catch (e) {}
    }
  }

  browserTableRenderCache = Object.create(null);
  var html = '';

  // 1. Tabelas pai-filho NO TOPO (melhor usabilidade e destaque)
  if (tablesRenderData.length > 0) {
    html += '<div class="browser-group-title">Tabelas pai-filho (' + esc(tablesRenderData.length) + ')</div>';

    tablesRenderData.forEach(function (tbl) {
      setOwn(browserTableRenderCache, tbl.name, tbl);
      var isExp = tbl.expanded;
      var maxRows = Number(tbl.maxRows) || 0;
      var countLabel = (maxRows > 0 ? esc(maxRows) + ' linha(s) · ' : '') + esc(tbl.fields.length) + ' campo(s)';

      html += '<div class="browser-table-section" data-table-section="' + esc(tbl.name) + '">';
      html += '<button type="button" class="browser-table-band' + (isExp ? ' expanded' : '') + '" data-toggle-table="' + esc(tbl.name) + '" aria-expanded="' + (isExp ? 'true' : 'false') + '">';
      html += '<span class="caret" aria-hidden="true">▶</span>';
      html += '<span class="tbl-name">' + esc(tbl.name) + '</span>';
      html += '<span class="tbl-meta">' + countLabel + '</span>';
      html += '</button>';

      html += '<div class="browser-table-content"' + (isExp ? '' : ' hidden') + '>';
      if (isExp) {
        html += renderBrowserTableContentHtml(tbl);
      }
      html += '</div>';
      html += '</div>';
    });
  }

  // 2. Campos simples abaixo
  if (filteredSimple.length > 0) {
    html += '<div class="browser-group-title">Campos simples (' + esc(filteredSimple.length) + ')</div>';
    html += '<div role="list" aria-label="Campos simples">' +
      filteredSimple.map(function (f) { return browserRowHtml(f, false); }).join('') +
      '</div>';
  }

  var totalShown = filteredSimple.length + totalTableFields;
  html += '<div class="dump-foot muted">' + esc(totalShown) + ' campo(s) exibido(s).</div>';

  body.innerHTML = html;

  // Inicializa undo/redo dos textareas de inspector renderizados
  tablesRenderData.forEach(function (tbl) {
    if (tbl.expanded && tbl.mode === 'grid' && Number(tbl.maxRows) > 0) {
      initDgTextareaForTable(tbl.name);
    }
  });

  // Restaura scroll dos grids e do painel
  for (var si = 0; si < dgScrolls.length; si++) {
    var snap = dgScrolls[si];
    var newGrid = findElByDataAttr(body, 'data-dg-table', snap.table);
    var newPane = newGrid ? newGrid.querySelector('.dg-scroll-pane') : null;
    if (newPane) {
      newPane.scrollTop = snap.top;
      newPane.scrollLeft = snap.left;
    }
  }
  if (tabEl) { tabEl.scrollTop = tabScrollTop; }

  // Restaura foco e selecao
  if (focusSnap) {
    var focusTarget = null;
    if (focusSnap.id) {
      focusTarget = document.getElementById(focusSnap.id);
    } else if (focusSnap.dgCell) {
      var fg = findElByDataAttr(body, 'data-dg-table', focusSnap.dgCell.tName);
      if (fg) {
        var fCells = fg.querySelectorAll('.dg-cell');
        for (var fci = 0; fci < fCells.length; fci++) {
          if (fCells[fci].getAttribute('data-dg-row') === focusSnap.dgCell.rowIdx &&
              fCells[fci].getAttribute('data-dg-col') === focusSnap.dgCell.colName) {
            focusTarget = fCells[fci];
            break;
          }
        }
      }
    } else if (focusSnap.toggleTable) {
      focusTarget = findElByDataAttr(body, 'data-toggle-table', focusSnap.toggleTable);
    } else if (focusSnap.tblMode) {
      focusTarget = findElByDataAttr(body, 'data-tbl-mode', focusSnap.tblMode);
    } else if (focusSnap.browseRead) {
      focusTarget = findElByDataAttr(body, 'data-browse-read', focusSnap.browseRead);
    }
    if (focusTarget && typeof focusTarget.focus === 'function') {
      try { focusTarget.focus({ preventScroll: true }); }
      catch (eFocus) { focusTarget.focus(); }
      if (focusSnap.selStart !== null && typeof focusTarget.setSelectionRange === 'function') {
        try { focusTarget.setSelectionRange(focusSnap.selStart, focusSnap.selEnd, focusSnap.selDir || 'none'); }
        catch (eSel) {}
      }
    }
  }

  var fieldStatus = document.getElementById('field-status');
  if (fieldStatus && fieldStatus.textContent === 'atualizando') { fieldStatus.textContent = ''; }
}

function toggleBrowserTable(tableName) {
  var body = document.getElementById('field-browser-body');
  var sec = findElByDataAttr(body, 'data-table-section', tableName);
  var band = sec ? sec.querySelector('.browser-table-band') : null;
  var content = sec ? sec.querySelector('.browser-table-content') : null;
  var cur = band ? band.classList.contains('expanded') : (hasOwn(browserExpandedTables, tableName) ? !!browserExpandedTables[tableName] : false);
  var next = !cur;
  setOwn(browserExpandedTables, tableName, next);

  if (!sec || !band || !content) {
    renderFieldBrowser();
    return;
  }

  band.classList.toggle('expanded', next);
  band.setAttribute('aria-expanded', next ? 'true' : 'false');
  content.hidden = !next;

  if (next && !content.firstChild) {
    var tbl = hasOwn(browserTableRenderCache, tableName) ? browserTableRenderCache[tableName] : null;
    if (!tbl) {
      renderFieldBrowser();
      return;
    }
    var savedMode = hasOwn(browserTableModes, tableName) ? browserTableModes[tableName] : '';
    tbl.mode = savedMode || (tbl.maxRows > 0 ? 'grid' : 'columns');
    content.innerHTML = renderBrowserTableContentHtml(tbl);
    if (tbl.mode === 'grid' && Number(tbl.maxRows) > 0) {
      initDgTextareaForTable(tableName);
    }
  }
}

function setBrowserTableMode(tableName, mode) {
  setOwn(browserTableModes, tableName, mode);
  var body = document.getElementById('field-browser-body');
  var sec = findElByDataAttr(body, 'data-table-section', tableName);
  var content = sec ? sec.querySelector('.browser-table-content') : null;
  var tbl = hasOwn(browserTableRenderCache, tableName) ? browserTableRenderCache[tableName] : null;
  if (!sec || !content || !tbl) {
    renderFieldBrowser();
    return;
  }

  tbl.mode = mode;
  var modeBtns = content.querySelectorAll('[data-tbl-mode]');
  for (var i = 0; i < modeBtns.length; i++) {
    var btn = modeBtns[i];
    var isMatch = btn.getAttribute('data-tbl-mode') === (tableName + ':' + mode);
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
  }

  var viewEl = content.querySelector('.browser-table-view');
  if (viewEl) {
    viewEl.innerHTML = renderBrowserTableViewHtml(tbl);
  } else {
    content.innerHTML = renderBrowserTableContentHtml(tbl);
    var targetBtn = findElByDataAttr(content, 'data-tbl-mode', tableName + ':' + mode);
    if (targetBtn && typeof targetBtn.focus === 'function') { targetBtn.focus(); }
  }

  if (tbl.mode === 'grid' && Number(tbl.maxRows) > 0) {
    initDgTextareaForTable(tableName);
  }
}

function readFromBrowser(fieldLogical) {
  if (!fieldLogical) { return; }
  readField(String(fieldLogical));
}

function syncRestoredFieldInBrowser(rawName, newVal) {
  if (!rawName) { return; }
  var valStr = newVal != null ? String(newVal) : '';
  var mem = updateBrowserFieldMemory(rawName, valStr, undefined, null, null);
  var body = document.getElementById('field-browser-body');
  if (!body) { return; }

  for (var tName in browserSelectedCells) {
    if (!hasOwn(browserSelectedCells, tName)) { continue; }
    var sel = browserSelectedCells[tName];
    if (sel && (sel.rawName === rawName || (mem.child !== null && sel.rowIdx === mem.child && sel.colName === mem.lg))) {
      clearDgCellDraft(tName, sel.rawName);
      sel.value = valStr;
      if (sel.zoom) {
        if (sel.zoom.display === sel.zoom.stored) {
          sel.zoom.display = valStr;
        }
        sel.zoom.stored = valStr;
      }
      var ta = document.getElementById('dg-val-' + tName);
      if (ta) {
        ta.value = valStr;
        initTextareaHistory(ta, valStr);
      }
      syncDgDirtyUi(tName, valStr);
      var gridForSel = findElByDataAttr(body, 'data-dg-table', tName);
      if (gridForSel) {
        updateZoomReadInInspector(gridForSel.querySelector('.dg-inspector'), sel.zoom, ta);
      }
      var statusEl = document.getElementById('dg-status-' + tName);
      if (statusEl) { statusEl.innerHTML = '<span class="ok">✓ Valor restaurado do histórico.</span>'; }
    }
  }

  var grids = body.querySelectorAll('.dg-grid-wrap[data-dg-table]');
  for (var gi = 0; gi < grids.length; gi++) {
    var cells = grids[gi].querySelectorAll('.dg-cell');
    for (var ci = 0; ci < cells.length; ci++) {
      var c = cells[ci];
      if (c.getAttribute('data-dg-raw') === rawName ||
          (mem.child !== null && c.getAttribute('data-dg-row') === mem.child && c.getAttribute('data-dg-col') === mem.lg)) {
        updateCellNodeDisplay(c, valStr);
        c.classList.remove('dirty');
      }
    }
  }

  updateDumpRowsInDom(body, rawName, mem.lg, mem.child, mem.previewVal, mem.allowLogicalMatch);
}

function reloadFieldBrowser() {
  if (typeof isFluigPage === 'function' && !isFluigPage()) {
    if (typeof checkFluigAndRefresh === 'function') { checkFluigAndRefresh(); }
    return;
  }
  invalidateFieldIndex();
  browserFields = [];
  loadFieldBrowser();
}

// Formata os campos retornados por buildRowExpr(table, child) em um objeto JSON
// estruturado com todas as informacoes de cada celula da linha.
function formatRowCopyJson(rowResult) {
  var cells = Object.create(null);
  var fields = (rowResult && rowResult.fields) || [];
  fields.forEach(function (f) {
    var key = f.field || f.name;
    setOwn(cells, key, {
      name: f.name,
      id: f.id || null,
      field: f.field,
      value: f.value != null ? String(f.value) : '',
      type: f.type || '',
      disabled: !!f.disabled,
      visible: f.visible !== false
    });
  });
  return {
    table: (rowResult && rowResult.table) || null,
    row: (rowResult && rowResult.child) || null,
    fieldCount: Object.keys(cells).length,
    cells: cells
  };
}

function flashButtonDanger(btn) {
  if (!btn || !btn.classList) { return; }
  btn.classList.add('danger');
  if (btn._dangerTimer) { clearTimeout(btn._dangerTimer); }
  btn._dangerTimer = setTimeout(function () {
    btn._dangerTimer = null;
    btn.classList.remove('danger');
  }, 2200);
}

function findInlineFeedbackEl(btn, tableName) {
  var scope = btn && btn.closest ? btn.closest('.dg-inspector, .match') : null;
  var fb = scope ? scope.querySelector('.dg-inspector-feedback, .match-feedback') : null;
  if (!fb && tableName) { fb = document.getElementById('dg-status-' + tableName); }
  if (!fb && btn && btn.closest) {
    var gw = btn.closest('.dg-grid-wrap');
    if (gw) { fb = gw.querySelector('.dg-inspector-feedback'); }
  }
  if (!fb) { fb = document.getElementById('field-status'); }
  return fb;
}

function showInlineActionError(btn, msg, tableName) {
  var fb = findInlineFeedbackEl(btn, tableName);
  if (fb) {
    fb.innerHTML = '<span class="err">' + esc(msg) + '</span>';
  }
  flashButtonDanger(btn);
}

// Le a linha completa direto do DOM (valores integrais, sem truncar) e copia
// como JSON formatado para a area de transferencia.
function copyTableRowJson(tableName, rowIdx, btn) {
  if (!rowIdx) { return; }
  evalInPage(buildRowExpr(tableName || '', rowIdx))
    .then(function (rowResult) {
      var payload = formatRowCopyJson(rowResult);
      copyWithFeedback(JSON.stringify(payload, null, 2), btn);
    })
    .catch(function (err) {
      showInlineActionError(btn, 'Erro ao copiar linha: ' + formatErr(err), tableName);
    });
}

function clearFocusBtnTimers(btn) {
  if (!btn) { return; }
  if (btn._focusTimer) {
    clearTimeout(btn._focusTimer);
    btn._focusTimer = null;
  }
  if (btn._dangerTimer) {
    clearTimeout(btn._dangerTimer);
    btn._dangerTimer = null;
  }
}

function restoreFocusBtn(btn) {
  if (!btn) { return; }
  clearFocusBtnTimers(btn);
  if (btn.classList) {
    btn.classList.remove('active');
    btn.classList.remove('danger');
  }
  if (btn._focusOrigHtml != null) {
    btn.innerHTML = btn._focusOrigHtml;
    btn._focusOrigHtml = null;
  }
}

function focusElementInPage(rawName, btn) {
  if (!rawName) { return; }
  var seq = 0;
  if (btn) {
    clearFocusBtnTimers(btn);
    if (btn.classList) {
      btn.classList.remove('active');
      btn.classList.remove('danger');
    }
    if (btn._focusOrigHtml == null) {
      btn._focusOrigHtml = btn.innerHTML != null ? String(btn.innerHTML) : '';
    }
    btn._focusSeq = (btn._focusSeq || 0) + 1;
    seq = btn._focusSeq;
    btn.innerHTML = '<span>Localizando…</span>';
  }

  evalInPage(buildFocusElementExpr(rawName))
    .then(function (res) {
      if (btn && btn._focusSeq !== seq) { return; }
      if (!res || !res.ok) {
        if (res && res.visible === false) {
          var fbHidden = findInlineFeedbackEl(btn);
          if (fbHidden) {
            fbHidden.innerHTML = '<span class="err">' + esc((res && res.reason) || 'Campo oculto no formulário.') + '</span>';
          }
          if (btn) {
            if (btn.classList) { btn.classList.add('danger'); }
            btn.innerHTML = '<span>Campo oculto no formulário</span>';
            clearFocusBtnTimers(btn);
            btn._focusTimer = setTimeout(function () {
              restoreFocusBtn(btn);
            }, 2500);
          }
          return;
        }
        restoreFocusBtn(btn);
        showInlineActionError(btn, (res && res.reason) || 'Não foi possível localizar o elemento na página.');
        return;
      }
      if (btn) {
        if (btn.classList) { btn.classList.add('active'); }
        btn.innerHTML = '<span>✓ Localizado no formulário</span>';
        clearFocusBtnTimers(btn);
        btn._focusTimer = setTimeout(function () {
          restoreFocusBtn(btn);
        }, 1800);
      }
    })
    .catch(function (err) {
      if (btn && btn._focusSeq !== seq) { return; }
      restoreFocusBtn(btn);
      var errText = typeof formatErr === 'function' ? formatErr(err) : JSON.stringify(err);
      showInlineActionError(btn, 'Erro ao localizar elemento: ' + errText);
    });
}
