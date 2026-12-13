// js/read.js — Aba Campos: ler campo
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// UI — Ler campo
// ---------------------------------------------------------------------------

function readFormatErr(err) {
  if (typeof formatErr === 'function') { return formatErr(err); }
  try { return (err && (err.message || err.description)) || JSON.stringify(err) || String(err); }
  catch (e) { return String(err); }
}

var readFieldSeq = 0;

function readSetBusy(busy) {
  var btn = document.getElementById('btn-read');
  if (typeof setButtonBusy === 'function') {
    setButtonBusy(btn, busy, 'Lendo…');
  } else if (btn) {
    btn.disabled = !!busy;
  }
}

function syncMatchDirtyFromTextarea(ta) {
  if (!ta) { return false; }
  var cardId = ta.getAttribute ? (ta.getAttribute('data-card-id') || '') : '';
  if (!cardId && ta.id && ta.id.indexOf('match-val-') === 0) {
    cardId = ta.id.slice('match-val-'.length);
  }
  if (!cardId) { return false; }

  var origVal = '';
  if (ta._matchOrigValue != null) {
    origVal = String(ta._matchOrigValue);
  } else if (typeof textareaHistory !== 'undefined' && ta.id && textareaHistory[ta.id]) {
    var initVal = textareaHistory[ta.id].initialValue;
    origVal = initVal != null ? String(initVal) : '';
  } else if (ta.getAttribute && ta.getAttribute('data-orig-value') != null) {
    origVal = String(ta.getAttribute('data-orig-value'));
  }

  var curVal = ta.value != null ? String(ta.value) : '';
  var isDirty = curVal !== origVal;
  var badge = document.getElementById('match-dirty-' + cardId);
  if (badge) { badge.hidden = !isDirty; }
  var card = document.getElementById(cardId);
  if (card && card.classList) { card.classList.toggle('dirty', isDirty); }
  return isDirty;
}

function syncMatchAppliedValue(ta, appliedVal) {
  if (!ta) { return; }
  var valStr = appliedVal != null ? String(appliedVal) : '';
  ta._matchOrigValue = valStr;
  if (typeof ta.setAttribute === 'function') {
    ta.setAttribute('data-orig-value', valStr);
  }
  ta.value = valStr;
  if (typeof initTextareaHistory === 'function') {
    initTextareaHistory(ta, valStr);
  }
  syncMatchDirtyFromTextarea(ta);
}

function readField(overrideName) {
  var ctxErr = typeof getPageContextError === 'function' ? getPageContextError() : '';
  if (ctxErr) {
    var outEl = document.getElementById('read-output');
    if (outEl) { outEl.innerHTML = '<span class="muted">' + esc(ctxErr) + '</span>'; }
    return;
  }
  var typed = (typeof overrideName === 'string'
    ? overrideName
    : ((document.getElementById('read-field') || {}).value || '')).trim();
  if (!typed) {
    render('read-output', '<span class="muted">Digite o nome de um campo.</span>');
    return;
  }

  var seq = ++readFieldSeq;
  readSetBusy(true);
  render('read-output', '<span class="muted">Procurando na página…</span>');

  evalInPage(buildFindExpr(typed))
    .then(function (result) {
      if (seq !== readFieldSeq) { return; }
      readSetBusy(false);
      if (!result) {
        render('read-output', '<span class="err">Sem retorno da página.</span>');
        return;
      }

      if (!Array.isArray(result.matches) || result.matches.length === 0) {
        render('read-output',
          '<div class="row"><span class="k">Campo</span><code>' + esc(result.typed) + '</code></div>' +
          '<div class="row"><span class="k">Resultado</span><span class="err">não encontrado</span></div>' +
          '<p class="muted">Nenhum input/select/textarea com nome lógico ' +
          '<code>' + esc(result.base) + '</code> em ' + esc(result.framesScanned) +
          ' frame(s). Confira o nome do campo.</p>'
        );
        recordRead(typed, []);
        return;
      }

      var matchCount = Number(result.matches.length) || 0;
      var html =
        '<div class="row"><span class="k">Campo</span><code>' + esc(result.typed) + '</code>' +
        ' <span class="muted">(' + esc(matchCount) + ' ocorrência(s))</span></div>';

      result.matches.forEach(function (m, idx) {
        var focusBtn = m.visible !== false
          ? '<button type="button" class="btn-icon-text" data-focus-elem="' + esc(m.name).replace(/"/g, '&quot;') + '" title="Rolar e destacar no formulário">' +
              TARGET_SVG + '<span>Localizar</span>' +
            '</button>'
          : '<span class="muted text-xs">(oculto)</span>';

        var mEscName = esc(m.name).replace(/"/g, '&quot;');
        var cardId = 'match-card-' + idx;
        var origVal = m.value != null ? String(m.value) : '';
        var isZoom = !!(m.zoom || m.type === 'zoom');

        html +=
          '<div class="match" id="' + cardId + '">' +
          '<div class="match-editor-head">' +
          '<div class="inline-flex-wrap-sm">' +
          '<span class="k k-compact">name</span><code>' + esc(m.name) + '</code>' +
          '<span class="tag warn dg-dirty-badge" id="match-dirty-' + cardId + '" hidden>não aplicado</span>' +
          '<button type="button" class="btn-icon" data-copy="' + mEscName + '" title="Copiar nome do campo" aria-label="Copiar nome do campo ' + mEscName + '">' + COPY_SVG + '</button> ' + matchTags(m) +
          '</div>' +
          '<div class="match-editor-acts">' +
          '<button type="button" class="btn-warn" data-match-apply-dom="' + mEscName + '" data-card-id="' + cardId + '" title="Altera o valor no DOM. Não grava no Fluig.">Aplicar só na tela</button>' +
          focusBtn +
          '<button type="button" data-match-copy-val="' + cardId + '" title="Copiar conteúdo do campo">Copiar</button>' +
          '<button type="button" data-revert-ta="match-val-' + cardId + '" title="Reverter para o valor original do formulário (Ctrl+Z)">Reverter</button>' +
          '</div></div>' +
          '<textarea class="match-textarea" id="match-val-' + cardId + '" data-card-id="' + cardId + '" data-orig-value="' + esc(origVal).replace(/"/g, '&quot;') + '" data-is-zoom="' + (isZoom ? 'true' : 'false') + '" placeholder="(vazio)">' + esc(origVal) + '</textarea>' +
          renderZoomLines(m.zoom) +
          '<div class="match-feedback" id="match-status-' + cardId + '" aria-live="polite"></div>' +
          '</div>';
      });

      // Linha completa: so quando o usuario mirou uma linha especifica (___N) e
      // o campo pertence a uma tabela pai-filho (tem tablename). Reserva o espaco
      // e preenche apos a 2a consulta (a linha).
      var typedChild = typed.match(/___(\d+)$/);
      var rowTarget = typedChild
        ? result.matches.filter(function (m) { return m.table && m.child; })[0]
        : null;
      if (rowTarget) {
        html += '<div id="read-row"><p class="muted">Carregando a linha completa…</p></div>';
      }

      render('read-output', html);

      result.matches.forEach(function (m, idx) {
        var cardId = 'match-card-' + idx;
        var ta = document.getElementById('match-val-' + cardId);
        if (ta) {
          var origVal = m.value != null ? String(m.value) : '';
          ta._matchOrigValue = origVal;
          initTextareaHistory(ta, origVal);
          syncMatchDirtyFromTextarea(ta);
        }
      });

      recordRead(typed, result.matches);

      if (rowTarget) {
        evalInPage(buildRowExpr(rowTarget.table, rowTarget.child))
          .then(function (row) { renderRow(row, rowTarget.name); })
          .catch(function (exceptionInfo) {
            var el = document.getElementById('read-row');
            if (el) { el.innerHTML = '<span class="err">Erro ao ler a linha: ' + esc(readFormatErr(exceptionInfo)) + '</span>'; }
          });
      }
    })
    .catch(function (exceptionInfo) {
      if (seq !== readFieldSeq) { return; }
      readSetBusy(false);
      render('read-output', '<span class="err">Erro ao avaliar na página: ' + esc(readFormatErr(exceptionInfo)) + '</span>');
    });
}

// Preenche o bloco "Linha completa" com os demais campos da mesma linha da
// tabela pai-filho. `queriedName` marca o campo que o usuario leu.
function renderRow(row, queriedName) {
  var el = document.getElementById('read-row');
  if (!el) { return; }

  if (!row || !Array.isArray(row.fields) || !row.fields.length) {
    el.innerHTML = '<p class="muted">Não encontrei os demais campos desta linha.</p>';
    return;
  }

  var rowKeyAttr = esc((row.table || '') + ':' + (row.child || ''));
  var fieldCount = Number(row.fields.length) || 0;
  var html =
    '<div class="row-head-inline">' +
    '<p class="m-0"><strong>Linha completa</strong></p>' +
    '<button type="button" data-copy-row="' + rowKeyAttr + '" title="Copiar JSON com todas as células desta linha">Copiar Linha JSON</button>' +
    '</div>' +
    '<div class="row"><span class="k">tabela</span><code>' + esc(row.table) + '</code> ' +
    '<span class="tag">linha ' + esc(row.child) + '</span> ' +
    '<span class="muted">(' + esc(fieldCount) + ' campo(s))</span></div>' +
    '<div class="match">';

  row.fields.forEach(function (f) {
    var extra = '';
    if (f.name === queriedName) { extra += ' <span class="tag">lido</span>'; }
    if (f.disabled) { extra += ' <span class="tag warn">desabilitado (_)</span>'; }
    html +=
      '<div class="row"><span class="k">' + esc(f.field) + '</span>' +
      '<code>' + renderValue(f.value) + '</code>' + extra + '</div>';
  });

  html += '</div>';
  el.innerHTML = html;
}
