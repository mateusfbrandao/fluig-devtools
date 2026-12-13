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
  pushHistory('set', {
    label: rawName,
    tags: target ? matchTags(target) : '',
    rows: [
      { k: 'anterior', v: '<code>' + renderValue(oldValue) + '</code>' },
      { k: 'novo', v: '<code>' + renderValue(newValue) + '</code>' }
    ],
    fieldName: rawName,
    oldValue: oldValue,
    canRestore: true
  });
}

// ---------------------------------------------------------------------------
// Historico — acoes das entradas
// ---------------------------------------------------------------------------

// Restaurar devolve o valor anterior no DOM e relê o campo. Não grava no Fluig.
function restoreFromHistory(kind, id) {
  var e = findHistoryEntry(kind, id);
  if (!e || !e.canRestore || !e.fieldName) { return; }
  var oldValue = e.oldValue != null ? String(e.oldValue) : '';
  evalInPage(buildSetExpr(e.fieldName, oldValue))
    .then(function (res) {
      if (!res || res.setCount === 0) { return; }
      var readBackVal = res.readBack != null ? String(res.readBack) : oldValue;
      var before = res.before != null ? String(res.before) : '';
      recordSet(e.fieldName, before, readBackVal, { name: e.fieldName });
      var rf = document.getElementById('read-field');
      if (rf) {
        rf.value = e.fieldName;
        readField();
      }
    })
    .catch(function () {});
}

// Reler: leitura nao altera nada, entao roda direto.
function rereadFromHistory(id) {
  var e = findHistoryEntry('read', id);
  if (!e) { return; }
  document.getElementById('read-field').value = e.typed;
  readField();
}
