// js/wiring-browser.js — Wiring: eventos do browser de campos
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// Browser de campos: filtro e cliques delegados nos containers estaveis.
var browserFilterInput = document.getElementById('read-field');
if (browserFilterInput) {
  browserFilterInput.addEventListener('input', function () {
    if (browserFields.length) {
      renderFieldBrowser();
      return;
    }
    if (browserLoadPending || browserRetryTimer) { return; }
    loadFieldBrowser();
  });
}
document.getElementById('btn-browser-reload').addEventListener('click', reloadFieldBrowser);
document.getElementById('field-browser-body').addEventListener('keydown', function (e) {
  if (!e.target || !e.target.closest) { return; }

  // Escape no textarea do inspector devolve o foco para a celula selecionada no grid
  if (e.key === 'Escape' && e.target.classList && e.target.classList.contains('dg-inspector-textarea')) {
    var gridWrap = e.target.closest('.dg-grid-wrap[data-dg-table]');
    var selCell = gridWrap ? gridWrap.querySelector('.dg-cell.selected') : null;
    if (selCell && typeof selCell.focus === 'function') {
      e.preventDefault();
      selCell.focus();
    }
    return;
  }

  // Enter / Espaco na faixa de tabela pai-filho
  var band = e.target.closest('[data-toggle-table]');
  if (band && e.target === band) {
    if (e.key !== 'Enter' && e.key !== ' ') { return; }
    e.preventDefault();
    toggleBrowserTable(band.getAttribute('data-toggle-table'));
    return;
  }

  // Navegacao e edicao por teclado nas celulas do DataGrid
  var elCell = e.target.closest('[data-dg-cell]');
  if (elCell && e.target === elCell) {
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      if (!elCell.classList.contains('selected')) {
        selectDataGridCell(elCell);
      }
      var tName = elCell.getAttribute('data-dg-cell');
      var ta = document.getElementById('dg-val-' + tName);
      if (ta && typeof ta.focus === 'function') { ta.focus(); }
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      selectDataGridCell(elCell);
      elCell.focus({ preventScroll: true });
      return;
    }

    var isNavKey = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' || e.key === 'ArrowDown' ||
      e.key === 'Home' || e.key === 'End';
    if (!isNavKey) { return; }

    var tr = elCell.closest('tr');
    var tbody = tr ? tr.parentElement : null;
    if (!tr || !tbody) { return; }

    var rowCells = Array.prototype.slice.call(tr.querySelectorAll('.dg-cell'));
    var colPos = rowCells.indexOf(elCell);
    var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr'));
    var rowPos = rows.indexOf(tr);
    if (colPos < 0 || rowPos < 0) { return; }

    var nextCell = null;
    if (e.key === 'ArrowLeft') {
      nextCell = colPos > 0 ? rowCells[colPos - 1] : null;
    } else if (e.key === 'ArrowRight') {
      nextCell = colPos < rowCells.length - 1 ? rowCells[colPos + 1] : null;
    } else if (e.key === 'ArrowUp') {
      if (rowPos > 0) {
        var upCells = rows[rowPos - 1].querySelectorAll('.dg-cell');
        nextCell = upCells[colPos] || null;
      }
    } else if (e.key === 'ArrowDown') {
      if (rowPos < rows.length - 1) {
        var downCells = rows[rowPos + 1].querySelectorAll('.dg-cell');
        nextCell = downCells[colPos] || null;
      }
    } else if (e.key === 'Home') {
      if (e.ctrlKey || e.metaKey) {
        nextCell = rows[0].querySelectorAll('.dg-cell')[0] || null;
      } else {
        nextCell = rowCells[0] || null;
      }
    } else if (e.key === 'End') {
      if (e.ctrlKey || e.metaKey) {
        var lastRowCells = rows[rows.length - 1].querySelectorAll('.dg-cell');
        nextCell = lastRowCells[lastRowCells.length - 1] || null;
      } else {
        nextCell = rowCells[rowCells.length - 1] || null;
      }
    }

    e.preventDefault();
    if (nextCell) {
      selectDataGridCell(nextCell);
      try { nextCell.focus({ preventScroll: true }); }
      catch (eFocus) { nextCell.focus(); }
      if (nextCell.scrollIntoView) {
        nextCell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    return;
  }

  // Enter / Espaco nas linhas de campos simples / resumo de colunas
  if (e.key !== 'Enter' && e.key !== ' ') { return; }
  var row = e.target.closest('[data-browse-read]');
  if (!row || e.target !== row) { return; }
  e.preventDefault();
  readFromBrowser(row.getAttribute('data-browse-read'));
});
document.getElementById('field-browser-body').addEventListener('click', function (e) {
  if (!e.target.closest) { return; }

  // Toggle de tabela pai-filho
  var band = e.target.closest('[data-toggle-table]');
  if (band) {
    toggleBrowserTable(band.getAttribute('data-toggle-table'));
    return;
  }

  // Alternancia de modo da tabela (linhas vs colunas)
  var modeBtn = e.target.closest('[data-tbl-mode]');
  if (modeBtn) {
    var rawMode = modeBtn.getAttribute('data-tbl-mode') || '';
    var sepIdx = rawMode.lastIndexOf(':');
    var tblName = sepIdx >= 0 ? rawMode.slice(0, sepIdx) : rawMode;
    var mode = sepIdx >= 0 ? rawMode.slice(sepIdx + 1) : '';
    if (tblName && mode) { setBrowserTableMode(tblName, mode); }
    return;
  }

  // Selecao de celula no DataGrid (estilo DataGrip)
  var elCell = e.target.closest('[data-dg-cell]');
  if (elCell) {
    selectDataGridCell(elCell);
    return;
  }

  // Acao: Setar DOM direto do Inspector da celula
  var elApplyDom = e.target.closest('[data-dg-apply-dom]');
  if (elApplyDom) {
    var tName = elApplyDom.getAttribute('data-dg-apply-dom');
    var selected = hasOwn(browserSelectedCells, tName) ? browserSelectedCells[tName] : null;
    if (!selected) { return; }
    var ta = document.getElementById('dg-val-' + tName);
    var newVal = ta ? ta.value : '';
    var statusEl = document.getElementById('dg-status-' + tName);
    if (statusEl) { statusEl.innerHTML = '<span class="muted">Aplicando no DOM…</span>'; }

    evalInPage(buildSetExpr(selected.rawName, newVal))
      .then(function (res) {
        if (!res || res.setCount === 0) {
          if (statusEl) { statusEl.innerHTML = '<span class="err">Elemento ' + esc(selected.rawName) + ' não encontrado no DOM.</span>'; }
          return;
        }
        var readBackVal = res.readBack != null ? res.readBack : newVal;
        var oldVal = res.before != null ? String(res.before) : (selected.value != null ? String(selected.value) : '');
        if (selected.zoom) {
          if (selected.zoom.display === selected.zoom.stored) {
            selected.zoom.display = String(readBackVal);
          }
          selected.zoom.stored = String(readBackVal);
        }
        selected.value = readBackVal;
        recordSet(selected.rawName, oldVal, readBackVal, {
          name: selected.rawName,
          type: (res.type != null && res.type !== '') ? res.type : (selected.type || ''),
          disabled: res.disabled != null ? !!res.disabled : !!selected.disabled,
          readOnly: res.readOnly != null ? !!res.readOnly : !!selected.readOnly,
          child: selected.rowIdx || null,
          table: tName || '',
          zoom: !!selected.zoom
        });
        applyIncrementalCellUpdate(
          tName,
          selected,
          readBackVal,
          selected.zoom,
          '<span class="ok">✓ Valor aplicado no DOM com sucesso!</span>'
        );
      })
      .catch(function (err) {
        if (statusEl) { statusEl.innerHTML = '<span class="err">Erro: ' + esc(formatErr(err)) + '</span>'; }
      });
    return;
  }

  // Acao: Reler celula
  var elReloadCell = e.target.closest('[data-dg-reload-cell]');
  if (elReloadCell) {
    var tName = elReloadCell.getAttribute('data-dg-reload-cell');
    var selected = hasOwn(browserSelectedCells, tName) ? browserSelectedCells[tName] : null;
    if (!selected) { return; }
    var statusEl = document.getElementById('dg-status-' + tName);
    if (statusEl) { statusEl.innerHTML = '<span class="muted">Lendo valor atual…</span>'; }

    evalInPage(buildFindExpr(selected.rawName))
      .then(function (findRes) {
        var matches = (findRes && findRes.matches) || [];
        if (matches.length > 0) {
          selected.value = matches[0].value;
          selected.zoom = matches[0].zoom || null;
          if (typeof matches[0].visible === 'boolean') {
            selected.visible = matches[0].visible;
          }
          applyIncrementalCellUpdate(
            tName,
            selected,
            matches[0].value,
            selected.zoom,
            '<span class="ok">✓ Valor atualizado do DOM.</span>'
          );
        } else {
          if (statusEl) { statusEl.innerHTML = '<span class="err">Campo não encontrado na página.</span>'; }
        }
      })
      .catch(function (err) {
        if (statusEl) { statusEl.innerHTML = '<span class="err">Erro ao ler: ' + esc(formatErr(err)) + '</span>'; }
      });
    return;
  }

  // Acao de ler campo (fora do grid)
  var elRead = e.target.closest('[data-browse-read]');
  if (elRead && !e.target.closest('button, a, input, textarea, select')) {
    readFromBrowser(elRead.getAttribute('data-browse-read'));
  }
});
