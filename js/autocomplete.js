// js/autocomplete.js — Autocomplete de nome de campo
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// UI — Autocomplete de nome de campo
// ---------------------------------------------------------------------------
//
// Plugado no input de nome de campo. O textarea de valor não tem autocomplete.
//
// Indice em cache: uma varredura serve para os tres inputs e para varias teclas.
// O TTL e curto porque o formulario Fluig muda em runtime (linha nova em tabela
// pai-filho, campo habilitado/desabilitado), mas evita uma varredura por tecla.
var fieldIndex = null;
var fieldIndexAt = 0;
var fieldIndexPending = null;
var fieldIndexGen = 0;
var INDEX_TTL_MS = 3000;
var MAX_SUGGESTIONS = 50;
var EMPTY_INDEX = { fields: [], rows: [], fieldsTotal: 0, rowsTotal: 0 };

function ensureFieldIndex() {
  if (fieldIndex && fieldIndex.fields && fieldIndex.fields.length > 0 && !fieldIndex.formLoading && (Date.now() - fieldIndexAt) < INDEX_TTL_MS) {
    return Promise.resolve(fieldIndex);
  }
  // Uma varredura em voo por vez: as 3 caixas compartilham a mesma promise.
  if (fieldIndexPending) { return fieldIndexPending; }

  var myGen = fieldIndexGen;
  fieldIndexPending = evalInPage(buildFieldIndexExpr())
    .then(function (result) {
      var idx = result || EMPTY_INDEX;
      if (myGen === fieldIndexGen) {
        if (idx.fields && idx.fields.length > 0 && !idx.formLoading) {
          fieldIndex = idx;
          fieldIndexAt = Date.now();
        } else {
          fieldIndex = null;
          fieldIndexAt = 0;
        }
        fieldIndexPending = null;
      }
      return idx;
    })
    .catch(function () {
      if (myGen === fieldIndexGen) {
        fieldIndexPending = null;
      }
      // Autocomplete e conveniencia: se a varredura falhar (pagina navegando,
      // formulario ainda carregando), o input segue funcionando na digitacao
      // manual. Nao poluimos a UI com erro por causa da sugestao.
      return fieldIndex || EMPTY_INDEX;
    });

  return fieldIndexPending;
}

function invalidateFieldIndex() {
  fieldIndexGen++;
  fieldIndex = null;
  fieldIndexAt = 0;
  fieldIndexPending = null;
}

// Filtra o indice pelo que foi digitado. Dois modos:
//   normal    — casa o NOME LOGICO; prefixo vem antes de substring no ranking.
//   por linha — disparado quando o texto contem "___": lista as ocorrencias
//               ___N. O que vem antes do "___" filtra o nome, o que vem depois
//               filtra o numero da linha (ex: "desc___1" -> linhas 1, 10, 11...).
function filterSuggestions(index, typed) {
  var q = String(typed || '').trim().toLowerCase();
  var sepAt = q.indexOf('___');

  if (sepAt >= 0) {
    var namePart = q.slice(0, sepAt);
    var childPart = q.slice(sepAt + 3);
    return (index.rows || []).filter(function (r) {
      if (namePart && String(r.logical).toLowerCase().indexOf(namePart) < 0) { return false; }
      if (childPart && String(r.child).indexOf(childPart) !== 0) { return false; }
      return true;
    }).map(function (r) {
      return { label: r.name, item: r, row: true };
    });
  }

  var pool = index.fields || [];
  var picked;
  if (!q) {
    picked = pool;
  } else {
    var starts = [];
    var contains = [];
    pool.forEach(function (f) {
      var at = String(f.logical).toLowerCase().indexOf(q);
      if (at === 0) { starts.push(f); }
      else if (at > 0) { contains.push(f); }
    });
    picked = starts.concat(contains);
  }
  return picked.map(function (f) {
    return { label: f.logical, item: f, row: false };
  });
}

// Badges da sugestao. Reaproveita o vocabulario do matchTags (mesmas tags que o
// resultado do Ler usa) e acrescenta tabela / contagens.
function suggestionTags(s) {
  var item = s.item;
  var tags = [];
  if (item.disabled) { tags.push('<span class="tag warn">desabilitado (_)</span>'); }
  if (s.row) { tags.push('<span class="tag">linha ' + esc(item.child) + '</span>'); }
  else if (item.rowCount) { tags.push('<span class="tag">' + item.rowCount + ' linha(s)</span>'); }
  else if (item.occurrences > 1) { tags.push('<span class="tag">' + item.occurrences + ' ocorrência(s)</span>'); }
  if (item.table) { tags.push('<span class="tag">' + esc(item.table) + '</span>'); }
  if (item.type === 'span') { tags.push('<span class="tag">somente leitura</span>'); }
  else if (item.type) { tags.push('<span class="tag">' + esc(item.type) + '</span>'); }
  return tags.join(' ');
}

// Liga um dropdown de sugestoes a um input. Uma instancia por input, com estado
// proprio (a lista visivel e o item ativo).
//
// Por padrao abre ao digitar (`openOnInput: true`), mas aceita `opts` com
// `{ openOnInput: false, toggleBtnId: '...' }` para abrir apenas sob demanda
// (seta para baixo ou clique no botao acoplado ao campo).
function attachAutocomplete(inputId, boxId, onPick, opts) {
  var input = document.getElementById(inputId);
  var box = document.getElementById(boxId);
  if (!input || !box) { return; }
  var cfg = (opts && typeof opts === 'object') ? opts : {};
  var openOnInput = cfg.openOnInput !== false;
  var toggleBtn = cfg.toggleBtnId ? document.getElementById(cfg.toggleBtnId) : null;
  var popover = document.getElementById(boxId + '-popover') || (box.closest ? box.closest('.ac-popover') : null);
  var wrap = (input.closest ? input.closest('.ac-wrap') : null) || (box.closest ? box.closest('.ac-wrap') : null);
  var footEl = document.getElementById(boxId + '-foot') || (popover && popover.querySelector ? popover.querySelector('.ac-foot') : null);
  var emptyEl = document.getElementById(boxId + '-empty') || (popover && popover.querySelector ? popover.querySelector('.ac-empty') : null);
  var shown = [];
  var hidden = 0;
  var active = -1;
  var open = false;

  function close() {
    open = false;
    active = -1;
    box.style.display = 'none';
    box.hidden = true;
    box.innerHTML = '';
    if (emptyEl) {
      emptyEl.hidden = true;
      emptyEl.textContent = '';
    }
    if (footEl) {
      footEl.hidden = true;
      footEl.innerHTML = '';
    }
    if (popover) {
      popover.hidden = true;
    }
    if (wrap && wrap.classList) {
      wrap.classList.remove('is-open');
    }
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', 'false');
    }
  }

  function foot() {
    var parts = ['↑/↓ navega · Enter escolhe · Esc fecha'];
    if (hidden > 0) { parts.push('+' + hidden + ' não exibido(s) — refine a busca'); }
    // Dica so faz sentido quando ha linha para mirar e ainda nao estamos no
    // modo por linha.
    var hasRows = shown.some(function (s) { return !s.row && s.item.rowCount; });
    if (hasRows) { parts.push('digite <code>___</code> para mirar uma linha'); }
    if (fieldIndex && fieldIndex.fieldsTotal > (fieldIndex.fields || []).length) {
      parts.push('índice truncado em ' + fieldIndex.fields.length + ' de ' + fieldIndex.fieldsTotal + ' campos');
    }
    return parts.join(' · ');
  }

  function draw() {
    if (!shown.length) {
      box.innerHTML = '';
      box.hidden = true;
      box.style.display = 'none';
      if (footEl) {
        footEl.hidden = true;
        footEl.innerHTML = '';
      }
      if (emptyEl) {
        emptyEl.textContent = 'nenhum campo casa com isso';
        emptyEl.hidden = false;
      }
    } else {
      var html = '';
      var boxIdEsc = esc(boxId);
      shown.forEach(function (s, i) {
        html +=
          '<div class="ac-item" id="' + boxIdEsc + '-opt-' + i + '" role="option" aria-selected="false" data-i="' + i + '">' +
          '<div class="ac-name"><code>' + esc(s.label) + '</code> ' + suggestionTags(s) + '</div>' +
          '<div class="ac-val">' + renderValue(s.item.value) + '</div>' +
          '</div>';
      });
      box.innerHTML = html;
      box.hidden = false;
      box.style.display = 'block';
      if (emptyEl) {
        emptyEl.hidden = true;
        emptyEl.textContent = '';
      }
      if (footEl) {
        footEl.innerHTML = foot();
        footEl.hidden = false;
      }
    }
    if (popover) {
      popover.hidden = false;
    }
    if (wrap && wrap.classList) {
      wrap.classList.add('is-open');
    }
    open = true;
    input.setAttribute('aria-expanded', 'true');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', 'true');
    }
    paintActive();
  }

  // Move so o destaque, sem reconstruir a lista — o innerHTML inteiro a cada
  // seta/hover causaria flicker e mataria o elemento sob o cursor.
  function paintActive() {
    var items = box.querySelectorAll('.ac-item');
    for (var i = 0; i < items.length; i++) {
      var isAct = i === active;
      if (isAct) { items[i].classList.add('active'); }
      else { items[i].classList.remove('active'); }
      items[i].setAttribute('aria-selected', isAct ? 'true' : 'false');
    }
    if (active >= 0 && items[active]) {
      if (items[active].id) {
        input.setAttribute('aria-activedescendant', items[active].id);
      }
      if (items[active].scrollIntoView) {
        items[active].scrollIntoView({ block: 'nearest' });
      }
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function refresh(forceOpen) {
    ensureFieldIndex().then(function (index) {
      // A varredura e assincrona: se o usuario saiu do input nesse meio-tempo,
      // nao abrimos a lista por cima de outra coisa (salvo abertura via botao).
      if (!forceOpen && document.activeElement !== input) { return; }
      // Indice vazio = varredura falhou ou pagina sem campos. Melhor nao abrir
      // nada do que abrir um "nenhum campo casa com isso" enganoso.
      if (!(index.fields || []).length && !(index.rows || []).length) {
        close();
        return;
      }
      var all = filterSuggestions(index, input.value);
      hidden = Math.max(0, all.length - MAX_SUGGESTIONS);
      shown = all.slice(0, MAX_SUGGESTIONS);
      if (active >= shown.length) { active = shown.length - 1; }
      draw();
    });
  }

  function pick(i) {
    if (i < 0 || i >= shown.length) { return; }
    var chosen = shown[i];
    input.value = chosen.label;
    close();
    if (typeof renderFieldBrowser === 'function' && typeof browserFields !== 'undefined' && browserFields.length) {
      renderFieldBrowser();
    }
    if (typeof onPick === 'function') {
      onPick(chosen.label, chosen);
    } else if (inputId === 'read-field' && typeof readField === 'function') {
      readField(chosen.label);
    }
  }

  input.addEventListener('input', function () {
    active = -1;
    if (openOnInput || open) {
      refresh();
    }
  });

  if (toggleBtn) {
    if (input.classList) { input.classList.add('has-ac-toggle'); }
    toggleBtn.addEventListener('mousedown', function (e) {
      e.preventDefault();
    });
    toggleBtn.addEventListener('click', function () {
      if (open) {
        close();
        return;
      }
      active = -1;
      if (document.activeElement !== input && typeof input.focus === 'function') {
        input.focus();
      }
      refresh(true);
    });
  }

  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open || !shown.length) { refresh(); return; }
      if (active < 0) {
        // Nada destacado ainda: ↓ vai para o primeiro, ↑ para o ULTIMO.
        active = e.key === 'ArrowDown' ? 0 : shown.length - 1;
      } else {
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      }
      paintActive();
      return;
    }

    if (e.key === 'Enter') {
      // Enter com item ativo SO escolhe a sugestao — nao dispara Ler/Setar. O
      // stopImmediatePropagation impede o handler de Enter que o Wiring registra
      // neste mesmo input (por isso o attach vem antes dele).
      if (open && active >= 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pick(active);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        close();
      }
      return;
    }

    if (e.key === 'Tab') {
      if (open && active >= 0) { pick(active); }
      else { close(); }
    }
  });

  // mousedown (nao click) + preventDefault: o click chegaria depois do blur, que
  // ja teria fechado a lista e removido o item de baixo do cursor.
  box.addEventListener('mousedown', function (e) {
    var el = e.target.closest ? e.target.closest('.ac-item') : null;
    if (!el) { return; }
    e.preventDefault();
    pick(Number(el.getAttribute('data-i')));
  });

  box.addEventListener('mouseover', function (e) {
    var el = e.target.closest ? e.target.closest('.ac-item') : null;
    if (!el) { return; }
    var i = Number(el.getAttribute('data-i'));
    if (i === active) { return; }
    active = i;
    paintActive();
  });

  if (popover) {
    popover.addEventListener('mousedown', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('.ac-item') : null;
      if (!el) { e.preventDefault(); }
    });
  }

  input.addEventListener('blur', close);
}
