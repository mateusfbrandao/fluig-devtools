// js/history-actions.js — Registro e acoes das entradas do historico
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// Historico — registro de cada acao
// ---------------------------------------------------------------------------

// Uma leitura. `matches` vazio = nao encontrado (fica no historico tambem: saber
// que o campo NAO existia naquele momento e informacao de debug).
function recordRead(typed, matches) {
  var rows;
  if (!matches.length) {
    rows = [{ k: 'resultado', v: '<span class="err">não encontrado</span>' }];
  } else {
    rows = [];
    matches.forEach(function (m) {
      rows.push({ k: m.name === typed ? 'valor' : m.name, v: '<code>' + renderValue(m.value) + '</code>' });
      if (!m.zoom) { return; }
      var zoomPrefix = matches.length > 1 ? (m.name + ' · ') : '';
      rows.push({ k: zoomPrefix + 'valor gravado', v: '<code>' + renderValue(m.zoom.stored == null ? '' : m.zoom.stored) + '</code>' });
      rows.push({ k: zoomPrefix + 'texto exibido', v: '<code>' + renderValue(m.zoom.display == null ? '' : m.zoom.display) + '</code>' });
      if (m.zoom.dataset) {
        rows.push({ k: zoomPrefix + 'dataset', v: '<code>' + renderValue(m.zoom.dataset) + '</code>' });
      } else {
        rows.push({ k: zoomPrefix + 'dataset', v: '<span class="muted">O componente não expôs o dataset.</span>' });
      }
    });
  }

  pushHistory('read', {
    label: typed,
    tags: matches.length === 1 ? matchTags(matches[0]) : '',
    rows: rows,
    typed: typed,
    // Assinatura para colapsar leituras repetidas identicas em "N×".
    signature: matches.map(function (m) {
      var z = m.zoom ? '|' + m.zoom.stored + '|' + m.zoom.display + '|' + (m.zoom.dataset || '') : '';
      return m.name + '=' + m.value + z;
    }).join('|'),
    canRestore: false
  });
}

// Uma alteracao no DOM. `newValue` e o read-back (o que de fato ficou no campo),
// nao o que foi pedido.
function recordSet(rawName, oldValue, newValue, target) {
  var meta = target ? {
    name: rawName,
    type: target.type || '',
    disabled: !!target.disabled,
    readOnly: !!target.readOnly,
    child: target.child || null,
    table: target.table || '',
    zoom: !!target.zoom
  } : { name: rawName };
  pushHistory('set', {
    label: rawName,
    tags: target ? matchTags(target) : '',
    rows: [
      { k: 'anterior', v: '<code>' + renderValue(oldValue) + '</code>' },
      { k: 'novo', v: '<code>' + renderValue(newValue) + '</code>' }
    ],
    fieldName: rawName,
    rawName: rawName,
    oldValue: oldValue,
    newValue: newValue,
    type: meta.type || '',
    meta: meta,
    canRestore: true
  });
}

// ---------------------------------------------------------------------------
// Historico — acoes das entradas
// ---------------------------------------------------------------------------

function clearHistoryError() {
  var statusEl = document.getElementById('read-history-status');
  if (statusEl) { statusEl.innerHTML = ''; }
}

function showHistoryError(msg) {
  var statusEl = document.getElementById('read-history-status');
  if (statusEl) {
    statusEl.innerHTML = '<div class="inline-alert inline-alert-err" role="alert">' + esc(msg) + '</div>';
    return;
  }
  var box = document.getElementById('read-history');
  if (box) {
    var errHtml = '<div id="read-history-status" class="hist-feedback" aria-live="polite">' +
      '<div class="inline-alert inline-alert-err" role="alert">' + esc(msg) + '</div></div>';
    var head = box.querySelector ? box.querySelector('.hist-head') : null;
    if (head && head.insertAdjacentHTML) {
      head.insertAdjacentHTML('afterend', errHtml);
    } else {
      box.innerHTML = errHtml + (box.innerHTML || '');
    }
    return;
  }
  var fieldStatus = document.getElementById('field-status');
  if (fieldStatus) {
    fieldStatus.innerHTML = '<span class="err">' + esc(msg) + '</span>';
  }
}

// Restaurar devolve o valor anterior no DOM sem sobrescrever a busca ativa. Nao grava no Fluig.
function restoreFromHistory(kind, id) {
  var e = findHistoryEntry(kind, id);
  if (!e || !e.canRestore || !e.fieldName) { return; }
  clearHistoryError();
  var oldValue = e.oldValue != null ? String(e.oldValue) : '';
  evalInPage(buildSetExpr(e.fieldName, oldValue))
    .then(function (res) {
      if (!res || res.setCount === 0) {
        showHistoryError('Não foi possível restaurar ' + e.fieldName + ': elemento não encontrado no DOM.');
        return;
      }
      var readBackVal = res.readBack != null ? String(res.readBack) : oldValue;
      var before = res.before != null ? String(res.before) : '';
      var baseMeta = e.meta || {};
      var restoreTarget = {
        name: e.fieldName,
        type: (res.type != null && res.type !== '') ? res.type : (baseMeta.type || ''),
        disabled: res.disabled != null ? !!res.disabled : !!baseMeta.disabled,
        readOnly: res.readOnly != null ? !!res.readOnly : !!baseMeta.readOnly,
        child: baseMeta.child || null,
        table: baseMeta.table || '',
        zoom: !!baseMeta.zoom
      };
      recordSet(e.fieldName, before, readBackVal, restoreTarget);
      if (typeof syncRestoredFieldInBrowser === 'function') {
        syncRestoredFieldInBrowser(e.fieldName, readBackVal);
      }
      var ro = document.getElementById('read-output');
      if (ro && ro.querySelectorAll) {
        var btns = ro.querySelectorAll('[data-match-apply-dom]');
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].getAttribute('data-match-apply-dom') === e.fieldName) {
            var cardId = btns[i].getAttribute('data-card-id');
            var ta = cardId ? document.getElementById('match-val-' + cardId) : null;
            if (ta) {
              if (typeof syncMatchAppliedValue === 'function') {
                syncMatchAppliedValue(ta, readBackVal);
              } else {
                ta.value = readBackVal;
              }
            }
          }
        }
      }
    })
    .catch(function (err) {
      var msg = typeof formatErr === 'function' ? formatErr(err) : ((err && err.message) || String(err || 'falha'));
      showHistoryError('Erro ao restaurar ' + e.fieldName + ': ' + msg);
    });
}

// Reler: leitura nao altera nada, entao roda direto.
function rereadFromHistory(id) {
  var e = findHistoryEntry('read', id);
  if (!e) { return; }
  readField(e.typed);
}
