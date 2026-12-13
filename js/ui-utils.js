// js/ui-utils.js — Utilitarios de UI: render, copiar, escape, tags
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// UI — utilitarios
// ---------------------------------------------------------------------------

function render(id, html) {
  document.getElementById(id).innerHTML = html;
}

// Inline SVG string for the copy icon (reused across all copy buttons).
var COPY_SVG = '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/>' +
  '<path d="M5 10.5H3.5a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 3.5 1.5h6A1.5 1.5 0 0 1 11 3v1.5"/>' +
  '</svg>';

// Inline SVG string for the target / focus icon
var TARGET_SVG = '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  '<circle cx="8" cy="8" r="6"/>' +
  '<circle cx="8" cy="8" r="2"/>' +
  '<path d="M8 0.5v3M8 12.5v3M0.5 8h3M12.5 8h3"/>' +
  '</svg>';

// Copia um texto usando textarea efemera (compativel com DevTools panel)
// e com fallback para navigator.clipboard se disponivel.
function copyText(text) {
  var str = String(text != null ? text : '');
  var ok = false;
  var ta = null;
  try {
    ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.width = '2em';
    ta.style.height = '2em';
    ta.style.padding = '0';
    ta.style.border = 'none';
    ta.style.outline = 'none';
    ta.style.boxShadow = 'none';
    ta.style.background = 'transparent';
    ta.style.opacity = '0.01';
    ta.style.zIndex = '-1';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, str.length);
    ok = document.execCommand('copy');
  } catch (e) {
    ok = false;
  } finally {
    if (ta && ta.parentNode) {
      try { ta.parentNode.removeChild(ta); } catch (e2) {}
    }
  }
  return ok;
}

// Copia texto e dá feedback visual no botão (troca o ícone ou texto por Copiado por 1.2s).
// Prioriza cópia síncrona via execCommand para preservar o user-gesture no painel DevTools.
function copyWithFeedback(text, btn) {
  var str = String(text != null ? text : '');
  var ok = copyText(str);
  if (ok) {
    flashCopied(btn);
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(str)
      .then(function () { flashCopied(btn); })
      .catch(function () {});
  }
}

function flashCopied(btn) {
  if (!btn || !btn.classList) { return; }
  var isTextBtn = btn.classList.contains('btn-icon-text') || (!btn.classList.contains('btn-icon') && btn.tagName === 'BUTTON');
  var textTarget = null;
  if (isTextBtn) {
    var span = btn.querySelector ? btn.querySelector('span') : null;
    textTarget = span || btn;
    if (btn._flashPrevText == null) {
      btn._flashPrevText = textTarget.textContent != null ? String(textTarget.textContent) : '';
      btn._flashTextTarget = textTarget;
    }
    (btn._flashTextTarget || textTarget).textContent = 'Copiado!';
  }
  btn.classList.add('copied');
  if (btn._flashTimer) { clearTimeout(btn._flashTimer); }
  btn._flashTimer = setTimeout(function () {
    btn._flashTimer = null;
    btn.classList.remove('copied');
    var target = btn._flashTextTarget || textTarget;
    if (target && btn._flashPrevText != null) {
      target.textContent = btn._flashPrevText;
      btn._flashPrevText = null;
      btn._flashTextTarget = null;
    }
  }, 1200);
}

function setButtonBusy(btn, busy, busyLabel) {
  if (!btn) { return; }
  if (busy) {
    if (btn._busyOrigText == null) {
      btn._busyOrigText = btn.textContent != null ? String(btn.textContent) : '';
    }
    btn.disabled = true;
    if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('aria-busy', 'true');
    }
    if (busyLabel != null) {
      btn.textContent = busyLabel;
    }
  } else {
    btn.disabled = false;
    if (typeof btn.removeAttribute === 'function') {
      btn.removeAttribute('aria-busy');
    }
    if (btn._busyOrigText != null) {
      btn.textContent = btn._busyOrigText;
      btn._busyOrigText = null;
    }
  }
}

function isGridNavKey(key) {
  return key === 'ArrowLeft' || key === 'ArrowRight' ||
    key === 'ArrowUp' || key === 'ArrowDown' ||
    key === 'Home' || key === 'End';
}

function findNextGridCell(elCell, key, ctrlOrMeta) {
  if (!elCell || !elCell.closest) { return null; }
  var tr = elCell.closest('tr');
  var tbody = tr ? tr.parentElement : null;
  if (!tr || !tbody) { return null; }

  var rowCells = Array.prototype.slice.call(tr.querySelectorAll('.dg-cell'));
  var colPos = rowCells.indexOf(elCell);
  var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr'));
  var rowPos = rows.indexOf(tr);
  if (colPos < 0 || rowPos < 0) { return null; }

  if (key === 'ArrowLeft') { return colPos > 0 ? rowCells[colPos - 1] : null; }
  if (key === 'ArrowRight') { return colPos < rowCells.length - 1 ? rowCells[colPos + 1] : null; }
  if (key === 'ArrowUp') {
    return rowPos > 0 ? (rows[rowPos - 1].querySelectorAll('.dg-cell')[colPos] || null) : null;
  }
  if (key === 'ArrowDown') {
    return rowPos < rows.length - 1 ? (rows[rowPos + 1].querySelectorAll('.dg-cell')[colPos] || null) : null;
  }
  if (key === 'Home') {
    return ctrlOrMeta ? (rows[0].querySelectorAll('.dg-cell')[0] || null) : (rowCells[0] || null);
  }
  if (key === 'End') {
    if (ctrlOrMeta) {
      var lastRowCells = rows[rows.length - 1].querySelectorAll('.dg-cell');
      return lastRowCells[lastRowCells.length - 1] || null;
    }
    return rowCells[rowCells.length - 1] || null;
  }
  return null;
}

function focusGridCell(elCell) {
  if (!elCell) { return; }
  if (typeof elCell.focus === 'function') {
    try { elCell.focus({ preventScroll: true }); }
    catch (eFocus) { elCell.focus(); }
  }
  if (typeof elCell.scrollIntoView === 'function') {
    elCell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

// Gera o HTML de um valor copiável: code + botão de copiar inline.
function renderCopyable(value, escValue) {
  if (value === '' || value == null) {
    return '<span class="muted">(vazio)</span>';
  }
  var display = escValue || esc(value);
  return '<span class="copyable"><code>' + display + '</code>' +
    '<button type="button" class="btn-icon" data-copy="' + esc(value).replace(/"/g, '&quot;') + '" title="Copiar">' + COPY_SVG + '</button></span>';
}

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderValue(v) {
  return v === '' ? '<span class="muted">(vazio)</span>' : esc(v);
}

function matchTags(m) {
  var tags = [];
  if (m.disabled) { tags.push('<span class="tag warn">desabilitado (_)</span>'); }
  if (m.readOnly) { tags.push('<span class="tag">readonly</span>'); }
  if (m.visible === false) { tags.push('<span class="tag">oculto / hidden</span>'); }
  if (m.child) { tags.push('<span class="tag">linha ' + esc(m.child) + '</span>'); }
  if (m.zoom || m.type === 'zoom') { tags.push('<span class="tag">zoom</span>'); }
  if (m.type === 'span') { tags.push('<span class="tag">somente leitura</span>'); }
  else if (m.type && m.type !== 'zoom') { tags.push('<span class="tag">' + esc(m.type) + '</span>'); }
  return tags.join(' ');
}

function renderZoomLines(zoom) {
  if (!zoom) { return ''; }
  var datasetHtml;
  if (zoom.datasetMissing || !zoom.dataset) {
    datasetHtml = '<span class="muted">O componente não expôs o dataset.</span>';
  } else {
    datasetHtml = renderCopyable(zoom.dataset);
  }
  var fields = zoom.resultFields;
  var fieldsText = '';
  if (Object.prototype.toString.call(fields) === '[object Array]') {
    fieldsText = fields.join(', ');
  } else if (fields) {
    fieldsText = String(fields);
  }
  return '<div class="zoom-read">' +
    '<div class="row"><span class="k">Valor gravado</span>' + renderValue(zoom.stored == null ? '' : zoom.stored) + '</div>' +
    '<div class="row"><span class="k">Texto exibido</span>' + renderValue(zoom.display == null ? '' : zoom.display) + '</div>' +
    '<div class="row"><span class="k">Dataset</span>' + datasetHtml + '</div>' +
    '<div class="row"><span class="k">displayKey</span>' + renderValue(zoom.displayKey || '') + '</div>' +
    '<div class="row"><span class="k">Campos</span>' + renderValue(fieldsText) + '</div>' +
    '</div>';
}

// ---------------------------------------------------------------------------
// Preferencias persistentes do painel (localStorage)
// ---------------------------------------------------------------------------

var PREFS_KEY = 'fluig_devtools_prefs_v1';

var PANEL_PREF_IDS = [
  'widget-opt-custom',
  'ds-limit',
  'ds-opt-mask',
  'net-opt-hide-noise',
  'net-opt-preserve',
  'dump-opt-fields',
  'dump-opt-logs',
  'dump-opt-context',
  'dump-opt-datasets',
  'dump-opt-rest',
  'dump-opt-responses',
  'dump-opt-noise',
  'dump-opt-compact',
  'dump-opt-mask'
];

function clampDsLimitPref(val, fallback) {
  var n = parseInt(val, 10);
  if (isNaN(n)) { return fallback; }
  if (n < 1) { return 1; }
  if (n > 300) { return 300; }
  return n;
}

function loadPanelPrefs() {
  try {
    if (typeof localStorage === 'undefined') { return {}; }
    var raw = localStorage.getItem(PREFS_KEY);
    if (!raw) { return {}; }
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object' && Object.prototype.toString.call(parsed) !== '[object Array]') ? parsed : {};
  } catch (e) {
    return {};
  }
}

function savePanelPrefs(patch) {
  if (!patch || typeof patch !== 'object') { return {}; }
  try {
    if (typeof localStorage === 'undefined') { return {}; }
    var cur = loadPanelPrefs();
    var keys = Object.keys(patch);
    for (var i = 0; i < keys.length; i++) {
      cur[keys[i]] = patch[keys[i]];
    }
    localStorage.setItem(PREFS_KEY, JSON.stringify(cur));
    return cur;
  } catch (e) {
    return {};
  }
}

function applyAndBindPanelPrefs() {
  var prefs = loadPanelPrefs();
  for (var i = 0; i < PANEL_PREF_IDS.length; i++) {
    (function (id) {
      var el = document.getElementById(id);
      if (!el) { return; }
      if (id === 'ds-limit') {
        if (Object.prototype.hasOwnProperty.call(prefs, id)) {
          el.value = String(clampDsLimitPref(prefs[id], 50));
        }
        if (!el._prefsBound) {
          el._prefsBound = true;
          el.addEventListener('change', function () {
            var clamped = clampDsLimitPref(el.value, 50);
            el.value = String(clamped);
            savePanelPrefs({ 'ds-limit': clamped });
          });
        }
        return;
      }
      if (Object.prototype.hasOwnProperty.call(prefs, id)) {
        el.checked = Boolean(prefs[id]);
      }
      if (!el._prefsBound) {
        el._prefsBound = true;
        el.addEventListener('change', function () {
          var patch = {};
          patch[id] = Boolean(el.checked);
          savePanelPrefs(patch);
        });
      }
    })(PANEL_PREF_IDS[i]);
  }
}
