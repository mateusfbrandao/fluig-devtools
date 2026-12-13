// js/dataset-inspect.js — Aba Consultar Dataset: consulta somente leitura de datasets
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// Consulta DatasetFactory.getDataset no frame da pagina, com callback, e devolve
// o resultado por um job em __FLUIG_DEBUG_DS__. O eval nao espera XHR; o painel
// faz poll ate o job sair de "pending". Nao ha gravacao: dsSetCardValue fica
// bloqueado de proposito.

var DS_LIMIT_DEFAULT = 50;
var DS_LIMIT_MAX = 300;
var DS_CELL_MAX = 2000;
var DS_POLL_MS = 200;
var DS_POLL_MAX = 225; // ~45s

var dsRunToken = 0;
var dsCatalogToken = 0;
var dsActiveJobId = null;
var dsPollTimer = null;
var dsLastPayload = null;
var dsLastResult = null;
var dsSelectedCell = null;
var dsCatalogItems = [];
var dsRecentHistory = [];
var dsCatalogRequested = false;

var DS_MUTATING_TOKENS = [
  'set', 'save', 'salva', 'salvar', 'grava', 'gravar',
  'update', 'delete', 'deletar', 'remove', 'remover',
  'create', 'criar', 'insere', 'inserir', 'exclui', 'excluir'
];

function dsNameTokens(name) {
  if (name == null) { return []; }
  var norm = String(name);
  if (typeof norm.normalize === 'function') {
    norm = norm.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  var split = norm
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase();
  return split.split(/[^a-z0-9]+/).filter(Boolean);
}

function isMutatingDatasetName(name) {
  var tokens = dsNameTokens(name);
  for (var i = 0; i < tokens.length; i++) {
    if (DS_MUTATING_TOKENS.indexOf(tokens[i]) >= 0) {
      return true;
    }
  }
  return false;
}

function dsHideConfirm() {
  var box = document.getElementById('ds-confirm');
  if (!box) { return; }
  box.hidden = true;
  box.innerHTML = '';
}

function dsShowConfirm(name) {
  var box = document.getElementById('ds-confirm');
  if (!box) { return; }
  box.innerHTML =
    '<p>O dataset <code>' + esc(name) + '</code> parece executar escrita ou alteração no servidor. ' +
    'Deseja executar a consulta mesmo assim?</p>' +
    '<div class="field-row">' +
      '<button id="btn-ds-confirm-run" type="button" class="danger">Executar mesmo assim</button>' +
      '<button id="btn-ds-confirm-cancel" type="button">Cancelar</button>' +
    '</div>';
  box.hidden = false;
  var runBtn = document.getElementById('btn-ds-confirm-run');
  if (runBtn) {
    runBtn.addEventListener('click', function () {
      dsHideConfirm();
      dsRunQuery({ confirmed: true });
    });
  }
  var cancelBtn = document.getElementById('btn-ds-confirm-cancel');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', function () {
      dsHideConfirm();
      dsSetStatus('<span class="muted">Consulta cancelada.</span>');
    });
  }
  if (typeof box.scrollIntoView === 'function') {
    box.scrollIntoView({ block: 'nearest' });
  }
  if (cancelBtn && typeof cancelBtn.focus === 'function') {
    cancelBtn.focus();
  }
}

var DS_SYSTEM_CATALOG = [
  { name: 'colleague', desc: 'Usuários e colaboradores cadastrados no Fluig', type: 'SYSTEM' },
  { name: 'workflowProcess', desc: 'Solicitações e instâncias de processos de workflow', type: 'SYSTEM' },
  { name: 'processDefinition', desc: 'Definições e versões de processos de workflow', type: 'SYSTEM' },
  { name: 'processHistory', desc: 'Histórico de movimentações das solicitações', type: 'SYSTEM' },
  { name: 'workflowTask', desc: 'Tarefas e atividades das solicitações', type: 'SYSTEM' },
  { name: 'document', desc: 'Documentos do GED e fichas de formulários', type: 'SYSTEM' },
  { name: 'documentVersion', desc: 'Versões e histórico de documentos do GED', type: 'SYSTEM' },
  { name: 'colleagueGroup', desc: 'Associação de usuários a grupos', type: 'SYSTEM' },
  { name: 'group', desc: 'Grupos de usuários da plataforma', type: 'SYSTEM' },
  { name: 'colleagueRole', desc: 'Associação de usuários a papéis', type: 'SYSTEM' },
  { name: 'role', desc: 'Papéis / funções cadastrados na plataforma', type: 'SYSTEM' },
  { name: 'processState', desc: 'Atividades e status de fluxos de processo', type: 'SYSTEM' },
  { name: 'processLink', desc: 'Transições e links entre atividades de processo', type: 'SYSTEM' },
  { name: 'customMatrix', desc: 'Matrizes de atribuição customizadas', type: 'SYSTEM' },
  { name: 'holiday', desc: 'Cadastro de feriados da plataforma', type: 'SYSTEM' },
  { name: 'colleagueReplacement', desc: 'Substitutos de usuários / colegas', type: 'SYSTEM' }
];

function dsSetStatus(html) {
  var el = document.getElementById('ds-status');
  if (el) { el.innerHTML = html; }
}

function dsSplitList(raw) {
  if (raw == null) { return null; }
  var parts = String(raw).split(',');
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var s = parts[i].replace(/^\s+|\s+$/g, '');
    if (s) { out.push(s); }
  }
  return out.length ? out : null;
}

function dsReadLimit() {
  var el = document.getElementById('ds-limit');
  var n = el ? parseInt(el.value, 10) : DS_LIMIT_DEFAULT;
  if (!n || n < 1) { n = DS_LIMIT_DEFAULT; }
  if (n > DS_LIMIT_MAX) { n = DS_LIMIT_MAX; }
  return n;
}

function dsConstraintTypeName(raw) {
  var key = String(raw == null ? '' : raw).toUpperCase();
  if (key === '1' || key === 'MUST') { return 'MUST'; }
  if (key === '2' || key === 'SHOULD') { return 'SHOULD'; }
  if (key === '3' || key === 'MUST_NOT') { return 'MUST_NOT'; }
  return 'MUST';
}

function dsConstraintModeFromPreset(preset) {
  var p = preset || {};
  if (p.like) { return 'like'; }
  var initStr = p.initial != null ? String(p.initial) : '';
  var finalStr = p.final != null ? String(p.final) : '';
  if (finalStr !== '' && finalStr !== initStr) { return 'range'; }
  return 'eq';
}

function dsSyncConstraintRowMode(row) {
  if (!row || !row.querySelector) { return; }
  var opEl = row.querySelector('[data-ds-op]');
  var initialEl = row.querySelector('[data-ds-initial]');
  var finalEl = row.querySelector('[data-ds-final]');
  var op = opEl ? opEl.value : 'eq';
  var isRange = op === 'range';
  if (finalEl) { finalEl.hidden = !isRange; }
  if (initialEl) {
    initialEl.placeholder = isRange ? 'valor inicial' : 'valor';
  }
  if (row.classList && typeof row.classList.toggle === 'function') {
    row.classList.toggle('is-range', isRange);
  }
}

function dsAddConstraintRow(preset) {
  var box = document.getElementById('ds-constraints');
  if (!box) { return; }
  var p = preset || {};
  var type = dsConstraintTypeName(p.type);
  var op = dsConstraintModeFromPreset(p);
  var isRange = op === 'range';
  var row = document.createElement('div');
  row.className = 'ds-constraint' + (isRange ? ' is-range' : '');
  row.innerHTML =
    '<input type="text" data-ds-field placeholder="campo" aria-label="Campo" autocomplete="off" value="' + esc(p.field || '').replace(/"/g, '&quot;') + '" />' +
    '<select data-ds-op aria-label="Modo do filtro">' +
      '<option value="eq"' + (op === 'eq' ? ' selected' : '') + '>=</option>' +
      '<option value="range"' + (op === 'range' ? ' selected' : '') + '>Faixa</option>' +
      '<option value="like"' + (op === 'like' ? ' selected' : '') + '>LIKE</option>' +
    '</select>' +
    '<input type="text" data-ds-initial placeholder="' + (isRange ? 'valor inicial' : 'valor') + '" aria-label="Valor inicial" autocomplete="off" value="' + esc(p.initial != null ? p.initial : '').replace(/"/g, '&quot;') + '" />' +
    '<input type="text" data-ds-final placeholder="valor final" aria-label="Valor final" autocomplete="off" value="' + esc(p.final != null ? p.final : '').replace(/"/g, '&quot;') + '"' + (isRange ? '' : ' hidden') + ' />' +
    '<select data-ds-type aria-label="Tipo da constraint">' +
      '<option value="MUST"' + (type === 'MUST' ? ' selected' : '') + '>MUST</option>' +
      '<option value="SHOULD"' + (type === 'SHOULD' ? ' selected' : '') + '>SHOULD</option>' +
      '<option value="MUST_NOT"' + (type === 'MUST_NOT' ? ' selected' : '') + '>MUST_NOT</option>' +
    '</select>' +
    '<button type="button" class="btn-icon ds-remove-btn" data-ds-remove title="Remover filtro" aria-label="Remover filtro">&times;</button>';
  box.appendChild(row);
}

function dsReadConstraints() {
  var rows = document.querySelectorAll('#ds-constraints .ds-constraint');
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var fieldEl = row.querySelector('[data-ds-field]');
    var field = fieldEl ? fieldEl.value.replace(/^\s+|\s+$/g, '') : '';
    if (!field) { continue; }
    var opEl = row.querySelector('[data-ds-op]');
    var initialEl = row.querySelector('[data-ds-initial]');
    var finalEl = row.querySelector('[data-ds-final]');
    var typeEl = row.querySelector('[data-ds-type]');
    var likeEl = row.querySelector('[data-ds-like]');
    var initial = initialEl ? initialEl.value : '';
    var op = opEl ? opEl.value : '';
    var isLike = op ? (op === 'like') : !!(likeEl && likeEl.checked);
    var finalVal;
    if (op === 'eq' || op === 'like') {
      finalVal = initial;
    } else {
      finalVal = finalEl ? finalEl.value : '';
      if (!finalVal) { finalVal = initial; }
    }
    out.push({
      field: field,
      initial: initial,
      final: finalVal,
      type: dsConstraintTypeName(typeEl ? typeEl.value : 'MUST'),
      like: isLike
    });
  }
  return out;
}

function dsHasSqlLimit(constraints) {
  for (var i = 0; i < constraints.length; i++) {
    if (String(constraints[i].field).toLowerCase() === 'sqllimit') { return true; }
  }
  return false;
}

function buildDsStartExpr(spec) {
  return [
    '(function () {',
    PAGE_HELPERS,
    '  var spec = ' + JSON.stringify(spec) + ';',
    '  function clip(v) {',
    '    var s = v == null ? "" : String(v);',
    '    return s.length > ' + DS_CELL_MAX + ' ? s.slice(0, ' + DS_CELL_MAX + ') + "\\u2026" : s;',
    '  }',
    '  function colName(c) {',
    '    if (typeof c === "string") { return c; }',
    '    if (c && c.name) { return String(c.name); }',
    '    return c == null ? "" : String(c);',
    '  }',
    '  function unwrap(data) {',
    '    if (!data) { return null; }',
    '    if (data.content && (data.content.values || data.content.columns)) { return data.content; }',
    '    if (data.values || data.columns) { return data; }',
    '    return null;',
    '  }',
    '  function pack(data) {',
    '    var content = unwrap(data);',
    '    if (!content) { return null; }',
    '    var values = Array.isArray(content.values) ? content.values : [];',
    '    var columns = [];',
    '    if (Array.isArray(content.columns)) {',
    '      for (var c = 0; c < content.columns.length; c++) { columns.push(colName(content.columns[c])); }',
    '    }',
    '    if (!columns.length && values.length && values[0] && typeof values[0] === "object" && !Array.isArray(values[0])) {',
    '      columns = Object.keys(values[0]);',
    '    }',
    '    var limit = spec.limit;',
    '    var sliced = values.length > limit ? values.slice(0, limit) : values;',
    '    var rows = [];',
    '    for (var r = 0; r < sliced.length; r++) {',
    '      var src = sliced[r];',
    '      var line = [];',
    '      if (Array.isArray(src)) {',
    '        for (var a = 0; a < columns.length; a++) { line.push(clip(src[a])); }',
    '      } else {',
    '        for (var b = 0; b < columns.length; b++) { line.push(clip(src ? src[columns[b]] : "")); }',
    '      }',
    '      rows.push(line);',
    '    }',
    '    return { columns: columns, rows: rows, rowCount: values.length, truncated: values.length > limit };',
    '  }',
    '  var wins = collectWindows(window, [], 0);',
    '  var dsWin = null;',
    '  for (var i = 0; i < wins.length; i++) {',
    '    try {',
    '      if (wins[i].DatasetFactory && typeof wins[i].DatasetFactory.getDataset === "function") { dsWin = wins[i]; break; }',
    '    } catch (e) {}',
    '  }',
    '  if (!dsWin) {',
    '    return { ok: false, message: "DatasetFactory não disponível. Abra o DevTools sobre uma página Fluig já carregada." };',
    '  }',
    '  var jobs = dsWin.__FLUIG_DEBUG_DS__ || (dsWin.__FLUIG_DEBUG_DS__ = {});',
    '  jobs[spec.id] = { status: "pending" };',
    '  var settled = false;',
    '  function clearJob() {',
    '    try {',
    '      if (jobs && Object.prototype.hasOwnProperty.call(jobs, spec.id)) {',
    '        delete jobs[spec.id];',
    '        if (Object.keys(jobs).length === 0) {',
    '          try { delete dsWin.__FLUIG_DEBUG_DS__; } catch (e2) { dsWin.__FLUIG_DEBUG_DS__ = undefined; }',
    '        }',
    '      }',
    '    } catch (e) {}',
    '  }',
    '  var safetyTimer = setTimeout(function () {',
    '    if (settled) { return; }',
    '    settled = true;',
    '    clearJob();',
    '  }, 50000);',
    '  function finishOk(data) {',
    '    if (settled) { return; }',
    '    settled = true;',
    '    try { clearTimeout(safetyTimer); } catch (e) {}',
    '    if (!Object.prototype.hasOwnProperty.call(jobs, spec.id)) { return; }',
    '    var packed = pack(data);',
    '    if (!packed) { jobs[spec.id] = { status: "error", message: "O dataset não devolveu colunas nem linhas." }; return; }',
    '    packed.status = "ok";',
    '    jobs[spec.id] = packed;',
    '  }',
    '  function finishErr(xhr, textStatus, errorThrown) {',
    '    if (settled) { return; }',
    '    settled = true;',
    '    try { clearTimeout(safetyTimer); } catch (e) {}',
    '    if (!Object.prototype.hasOwnProperty.call(jobs, spec.id)) { return; }',
    '    var msg = errorThrown || textStatus || "falha na consulta";',
    '    try {',
    '      if (xhr && xhr.responseText) { msg = String(xhr.responseText).slice(0, 500); }',
    '      else if (xhr && xhr.status) { msg = "HTTP " + xhr.status + (msg ? " " + msg : ""); }',
    '    } catch (e) {}',
    '    jobs[spec.id] = { status: "error", message: String(msg) };',
    '  }',
    '  try {',
    '    var DF = dsWin.DatasetFactory, CT = dsWin.ConstraintType;',
    '    var constraints = [];',
    '    for (var k = 0; k < spec.constraints.length; k++) {',
    '      var c = spec.constraints[k];',
    '      var type = CT[c.type] || CT.MUST;',
    '      if (c.like) { constraints.push(DF.createConstraint(c.field, c.initial, c.final, type, true)); }',
    '      else { constraints.push(DF.createConstraint(c.field, c.initial, c.final, type)); }',
    '    }',
    '    if (!spec.hasSqlLimit) {',
    '      constraints.push(DF.createConstraint("sqlLimit", String(spec.limit), String(spec.limit), CT.MUST));',
    '    }',
    '    var sync = DF.getDataset(spec.name, spec.fields, constraints.length ? constraints : null, spec.order, {',
    '      success: function (content) { finishOk(content); },',
    '      error: function (xhr, textStatus, errorThrown) { finishErr(xhr, textStatus, errorThrown); }',
    '    });',
    '    var immediate = pack(sync);',
    '    if (immediate) {',
    '      settled = true;',
    '      try { clearTimeout(safetyTimer); } catch (e) {}',
    '      if (Object.prototype.hasOwnProperty.call(jobs, spec.id)) {',
    '        immediate.status = "ok";',
    '        jobs[spec.id] = immediate;',
    '      }',
    '    }',
    '    return { ok: true, id: spec.id };',
    '  } catch (e) {',
    '    settled = true;',
    '    try { clearTimeout(safetyTimer); } catch (e2) {}',
    '    clearJob();',
    '    return { ok: false, message: "Erro ao consultar: " + (e && e.message ? e.message : String(e)) };',
    '  }',
    '})()'
  ].join('\n');
}

function buildDsPollExpr(id) {
  return buildDsJobPollExpr(id);
}

function buildDsCatalogExpr(id) {
  return [
    '(function () {',
    PAGE_HELPERS,
    '  var id = ' + JSON.stringify(id) + ';',
    '  function parseDatasets(list) {',
    '    var src = list;',
    '    if (src && src.values && Array.isArray(src.values)) { src = src.values; }',
    '    if (src && src.content && Array.isArray(src.content)) { src = src.content; }',
    '    if (!Array.isArray(src)) { return []; }',
    '    var out = [];',
    '    var seen = Object.create(null);',
    '    for (var i = 0; i < src.length; i++) {',
    '      var item = src[i];',
    '      var name = "";',
    '      var desc = "";',
    '      var type = "";',
    '      if (typeof item === "string") { name = item; }',
    '      else if (item && typeof item === "object") {',
    '        name = item.datasetId || item.datasetName || item.name || item.id || "";',
    '        desc = item.datasetDescription || item.description || item.datasetTitle || "";',
    '        type = item.datasetType || item.type || "";',
    '      }',
    '      name = String(name || "").replace(/^\\s+|\\s+$/g, "");',
    '      if (name && !seen[name]) {',
    '        seen[name] = 1;',
    '        out.push({ name: name, desc: String(desc || "").trim(), type: String(type || "").trim() });',
    '      }',
    '    }',
    '    return out;',
    '  }',
    '  var wins = collectWindows(window, [], 0);',
    '  var dsWin = null;',
    '  for (var i = 0; i < wins.length; i++) {',
    '    try {',
    '      if (wins[i].DatasetFactory && typeof wins[i].DatasetFactory.getDataset === "function") { dsWin = wins[i]; break; }',
    '    } catch (e) {}',
    '  }',
    '  if (!dsWin || typeof dsWin.DatasetFactory.getAvailableDatasets !== "function") {',
    '    return { ok: false, message: "Lista de datasets indisponível." };',
    '  }',
    '  var jobs = dsWin.__FLUIG_DEBUG_DS__ || (dsWin.__FLUIG_DEBUG_DS__ = {});',
    '  jobs[id] = { status: "pending" };',
    '  var settled = false;',
    '  function clearJob() {',
    '    try {',
    '      if (jobs && Object.prototype.hasOwnProperty.call(jobs, id)) {',
    '        delete jobs[id];',
    '        if (Object.keys(jobs).length === 0) {',
    '          try { delete dsWin.__FLUIG_DEBUG_DS__; } catch (e2) { dsWin.__FLUIG_DEBUG_DS__ = undefined; }',
    '        }',
    '      }',
    '    } catch (e) {}',
    '  }',
    '  var safetyTimer = setTimeout(function () {',
    '    if (settled) { return; }',
    '    settled = true;',
    '    clearJob();',
    '  }, 12000);',
    '  try {',
    '    var sync = dsWin.DatasetFactory.getAvailableDatasets({',
    '      success: function (list) {',
    '        if (settled) { return; }',
    '        settled = true;',
    '        try { clearTimeout(safetyTimer); } catch (e) {}',
    '        if (!Object.prototype.hasOwnProperty.call(jobs, id)) { return; }',
    '        jobs[id] = { status: "ok", datasets: parseDatasets(list) };',
    '      },',
    '      error: function () {',
    '        if (settled) { return; }',
    '        settled = true;',
    '        try { clearTimeout(safetyTimer); } catch (e) {}',
    '        if (!Object.prototype.hasOwnProperty.call(jobs, id)) { return; }',
    '        jobs[id] = { status: "error", datasets: [] };',
    '      }',
    '    });',
    '    var syncItems = parseDatasets(sync);',
    '    if (syncItems.length) {',
    '      settled = true;',
    '      try { clearTimeout(safetyTimer); } catch (e) {}',
    '      if (Object.prototype.hasOwnProperty.call(jobs, id)) {',
    '        jobs[id] = { status: "ok", datasets: syncItems };',
    '      }',
    '    }',
    '    return { ok: true, id: id };',
    '  } catch (e) {',
    '    settled = true;',
    '    try { clearTimeout(safetyTimer); } catch (e2) {}',
    '    clearJob();',
    '    return { ok: false, message: e && e.message ? e.message : String(e) };',
    '  }',
    '})()'
  ].join('\n');
}

function getUnifiedDatasetList() {
  var map = Object.create(null);
  var order = [];

  function add(item, category, fromNetwork, fromForm) {
    if (!item || !item.name) { return; }
    var key = String(item.name).trim();
    if (!key) { return; }
    var existing = hasOwn(map, key) ? map[key] : null;
    if (!existing) {
      existing = {
        name: key,
        desc: item.desc || '',
        type: item.type || '',
        category: category || 'CUSTOM',
        fromNetwork: !!fromNetwork,
        fromForm: !!fromForm,
        isRecent: dsRecentHistory.indexOf(key) >= 0
      };
      setOwn(map, key, existing);
      order.push(key);
    } else {
      if (item.desc && !existing.desc) { existing.desc = item.desc; }
      if (item.type && !existing.type) { existing.type = item.type; }
      if (fromNetwork) { existing.fromNetwork = true; }
      if (fromForm) { existing.fromForm = true; existing.category = 'CURRENT_FORM'; }
      if (category && existing.category === 'CUSTOM') { existing.category = category; }
      if (dsRecentHistory.indexOf(key) >= 0) { existing.isRecent = true; }
    }
  }

  // 1. Datasets de sistema conhecidos
  for (var s = 0; s < DS_SYSTEM_CATALOG.length; s++) {
    add(DS_SYSTEM_CATALOG[s], 'SYSTEM', false, false);
  }

  // 2. Datasets do catálogo retornado pelo servidor
  for (var c = 0; c < dsCatalogItems.length; c++) {
    var it = dsCatalogItems[c];
    var cat = (it.type && it.type.toUpperCase() === 'SYSTEM') ? 'SYSTEM' : 'CUSTOM';
    add(it, cat, false, false);
  }

  // 3. Datasets observados nas chamadas de rede da sessão
  if (typeof netMonitorItems !== 'undefined') {
    for (var n = 0; n < netMonitorItems.length; n++) {
      var netInfo = netMonitorItems[n].datasetInfo;
      if (netInfo && netInfo.dataset) {
        add({ name: netInfo.dataset, desc: 'Capturado nas chamadas de rede desta sessão' }, 'NETWORK', true, false);
      }
    }
  }

  var list = [];
  for (var i = 0; i < order.length; i++) {
    list.push(map[order[i]]);
  }
  return list;
}

function filterDatasetSuggestions(typed) {
  var q = String(typed || '').trim().toLowerCase();
  var pool = getUnifiedDatasetList();

  function priorityScore(item) {
    if (item.fromForm) { return 1; }
    if (item.isRecent) { return 2; }
    if (item.fromNetwork) { return 3; }
    if (item.category === 'SYSTEM') { return 4; }
    return 5;
  }

  if (!q) {
    pool.sort(function (a, b) {
      var pa = priorityScore(a), pb = priorityScore(b);
      if (pa !== pb) { return pa - pb; }
      return a.name.localeCompare(b.name);
    });
    return pool.slice(0, 30);
  }

  var starts = [];
  var contains = [];
  var descMatches = [];

  for (var i = 0; i < pool.length; i++) {
    var item = pool[i];
    var nameLower = item.name.toLowerCase();
    var descLower = (item.desc || '').toLowerCase();
    var at = nameLower.indexOf(q);

    if (at === 0) {
      starts.push(item);
    } else if (at > 0) {
      contains.push(item);
    } else if (descLower.indexOf(q) >= 0) {
      descMatches.push(item);
    }
  }

  function sortGroup(arr) {
    arr.sort(function (a, b) {
      var pa = priorityScore(a), pb = priorityScore(b);
      if (pa !== pb) { return pa - pb; }
      return a.name.localeCompare(b.name);
    });
  }

  sortGroup(starts);
  sortGroup(contains);
  sortGroup(descMatches);

  return starts.concat(contains, descMatches).slice(0, 30);
}

function datasetSuggestionTags(item) {
  var tags = [];
  if (item.fromForm || item.category === 'CURRENT_FORM') {
    tags.push('<span class="tag ok">formulário atual</span>');
  }
  if (item.fromNetwork || item.category === 'NETWORK') {
    tags.push('<span class="tag net-tag-ds">chamado na rede</span>');
  }
  if (item.isRecent) {
    tags.push('<span class="tag">recente</span>');
  }
  if (item.category === 'SYSTEM') {
    tags.push('<span class="tag">sistema</span>');
  } else if (item.category === 'CUSTOM' || (item.type && item.type.toUpperCase() === 'CUSTOM')) {
    tags.push('<span class="tag">customizado</span>');
  }
  return tags.join(' ');
}

function dsSyncClearBtn() {
  var input = document.getElementById('ds-name');
  var clearBtn = document.getElementById('btn-ds-clear');
  if (!input || !clearBtn) { return; }
  var hasVal = Boolean(input.value && input.value.trim());
  clearBtn.hidden = !hasVal;
  input.classList.toggle('has-clear', hasVal);
}

function attachDatasetAutocomplete(inputId, boxId, clearBtnId) {
  var input = document.getElementById(inputId);
  var box = document.getElementById(boxId);
  var clearBtn = document.getElementById(clearBtnId);
  if (!input || !box) { return; }

  var popover = document.getElementById(boxId + '-popover') || (box.closest ? box.closest('.ac-popover') : null);
  var wrap = (input.closest ? input.closest('.ac-wrap') : null) || (box.closest ? box.closest('.ac-wrap') : null);
  var footEl = document.getElementById(boxId + '-foot') || (popover && popover.querySelector ? popover.querySelector('.ac-foot') : null);
  var emptyEl = document.getElementById(boxId + '-empty') || (popover && popover.querySelector ? popover.querySelector('.ac-empty') : null);
  var shown = [];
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
  }

  function syncClearBtn() {
    if (inputId === 'ds-name') {
      dsSyncClearBtn();
      return;
    }
    if (!clearBtn) { return; }
    var hasVal = Boolean(input.value && input.value.trim());
    clearBtn.hidden = !hasVal;
    input.classList.toggle('has-clear', hasVal);
  }

  function foot(total) {
    var parts = ['↑/↓ navega · Enter escolhe · Esc fecha'];
    if (total > shown.length) {
      parts.push('+' + (total - shown.length) + ' dataset(s) — refine a busca');
    }
    return parts.join(' · ');
  }

  function draw() {
    syncClearBtn();
    if (!shown.length) {
      box.innerHTML = '';
      box.hidden = true;
      box.style.display = 'none';
      if (footEl) {
        footEl.hidden = true;
        footEl.innerHTML = '';
      }
      if (emptyEl) {
        emptyEl.textContent = 'Nenhum dataset encontrado com este termo.';
        emptyEl.hidden = false;
      }
    } else {
      var html = '';
      var boxIdEsc = esc(boxId);
      for (var i = 0; i < shown.length; i++) {
        var s = shown[i];
        var tags = datasetSuggestionTags(s);
        var descHtml = s.desc ? '<div class="ac-desc">' + esc(s.desc) + '</div>' : '';
        html +=
          '<div class="ac-item" id="' + boxIdEsc + '-opt-' + i + '" role="option" aria-selected="false" data-i="' + i + '">' +
          '<div class="ac-name"><code>' + esc(s.name) + '</code> ' + tags + '</div>' +
          descHtml +
          '</div>';
      }
      box.innerHTML = html;
      box.hidden = false;
      box.style.display = 'block';
      if (emptyEl) {
        emptyEl.hidden = true;
        emptyEl.textContent = '';
      }
      if (footEl) {
        var totalKnown = getUnifiedDatasetList().length;
        footEl.innerHTML = foot(totalKnown);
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
    paintActive();
  }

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

  function refresh() {
    shown = filterDatasetSuggestions(input.value);
    if (active >= shown.length) { active = shown.length - 1; }
    draw();
  }

  function pick(i) {
    if (i < 0 || i >= shown.length) { return; }
    input.value = shown[i].name;
    dsHideConfirm();
    syncClearBtn();
    close();
  }

  input.addEventListener('input', function () {
    dsHideConfirm();
    active = -1;
    refresh();
  });

  input.addEventListener('focus', function () {
    active = -1;
    refresh();
  });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open || !shown.length) { refresh(); return; }
      if (active < 0) {
        active = e.key === 'ArrowDown' ? 0 : shown.length - 1;
      } else {
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      }
      paintActive();
      return;
    }

    if (e.key === 'Enter') {
      if (open && active >= 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pick(active);
        return;
      }
      close();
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
      if (open && active >= 0) {
        pick(active);
      } else {
        close();
      }
    }
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', function (e) {
      e.preventDefault();
      input.value = '';
      dsHideConfirm();
      syncClearBtn();
      input.focus();
      refresh();
    });
  }

  box.addEventListener('mousedown', function (e) {
    var el = e.target.closest ? e.target.closest('.ac-item') : null;
    if (!el) { return; }
    e.preventDefault();
    pick(Number(el.getAttribute('data-i')));
  });

  box.addEventListener('mouseover', function (e) {
    var el = e.target.closest ? e.target.closest('.ac-item') : null;
    if (!el) { return; }
    var idx = Number(el.getAttribute('data-i'));
    if (!isNaN(idx) && idx !== active) {
      active = idx;
      paintActive();
    }
  });

  document.addEventListener('click', function (e) {
    if (!open) { return; }
    if (!e.target.closest || (
      !e.target.closest('#' + boxId) &&
      !e.target.closest('#' + boxId + '-popover') &&
      !e.target.closest('#' + boxId + '-foot') &&
      !e.target.closest('#' + boxId + '-empty') &&
      e.target !== input &&
      e.target !== clearBtn
    )) {
      close();
    }
  });

  syncClearBtn();
}

function dsLoadCatalog() {
  if (dsCatalogRequested) { return; }
  dsCatalogRequested = true;
  var token = ++dsCatalogToken;
  var id = 'catalog-' + Date.now() + '_' + token;
  evalInPage(buildDsCatalogExpr(id))
    .then(function (started) {
      if (token !== dsCatalogToken) {
        cleanupDsJob(id);
        return;
      }
      if (!started || !started.ok) {
        dsCatalogRequested = false;
        cleanupDsJob(id);
        return;
      }
      var attempts = 0;
      function poll() {
        if (token !== dsCatalogToken) {
          cleanupDsJob(id);
          return;
        }
        attempts++;
        evalInPage(buildDsPollExpr(id)).then(function (job) {
          if (token !== dsCatalogToken) {
            cleanupDsJob(id);
            return;
          }
          if (job && job.status === 'ok') {
            dsCatalogItems = job.datasets || [];
            return;
          }
          if (job && job.status === 'error') {
            dsCatalogRequested = false;
            return;
          }
          if (attempts < 40 && (!job || job.status === 'pending' || job.status === 'missing')) {
            setTimeout(poll, DS_POLL_MS);
            return;
          }
          dsCatalogRequested = false;
          cleanupDsJob(id);
        }).catch(function () {
          if (token === dsCatalogToken) { dsCatalogRequested = false; }
          cleanupDsJob(id);
        });
      }
      poll();
    })
    .catch(function () {
      if (token === dsCatalogToken) { dsCatalogRequested = false; }
      cleanupDsJob(id);
    });
}

function dsMaskRows(columns, rows) {
  var objects = [];
  for (var r = 0; r < rows.length; r++) {
    var obj = Object.create(null);
    var line = rows[r] || [];
    for (var c = 0; c < columns.length; c++) {
      setOwn(obj, columns[c] || String(c), line[c]);
    }
    objects.push(obj);
  }
  var masked = maskDeep(objects, null);
  var out = [];
  for (var i = 0; i < masked.length; i++) {
    var row = [];
    for (var j = 0; j < columns.length; j++) {
      var key = columns[j] || String(j);
      var val = (masked[i] && hasOwn(masked[i], key)) ? masked[i][key] : null;
      row.push(val != null ? val : '');
    }
    out.push(row);
  }
  return out;
}

function dsBuildViewPayload(job, spec) {
  var columns = job.columns || [];
  var rows = job.rows || [];
  var maskEl = document.getElementById('ds-opt-mask');
  if (maskEl && maskEl.checked && typeof maskDeep === 'function') {
    rows = dsMaskRows(columns, rows);
  }
  return { dataset: spec.name, columns: columns, rowCount: job.rowCount, truncated: !!job.truncated, rows: rows };
}

function dsSyncCopyBtn() {
  var btn = document.getElementById('btn-ds-copy');
  if (btn) {
    btn.disabled = !(dsLastResult || dsLastPayload);
  }
}

function dsClearPendingPoll() {
  if (dsPollTimer) {
    clearTimeout(dsPollTimer);
    dsPollTimer = null;
  }
}

function dsSetRunBusy(busy) {
  var btn = document.getElementById('btn-ds-run');
  if (typeof setButtonBusy === 'function') {
    setButtonBusy(btn, busy, 'Consultando…');
  } else if (btn) {
    btn.disabled = !!busy;
  }
  var cancelBtn = document.getElementById('btn-ds-cancel');
  if (cancelBtn) {
    cancelBtn.hidden = !busy;
    cancelBtn.disabled = !busy;
  }
  if (!busy) {
    dsClearPendingPoll();
    dsActiveJobId = null;
  }
}

function dsCancelQuery() {
  var runBtn = document.getElementById('btn-ds-run');
  var isBusy = Boolean(dsActiveJobId || dsPollTimer ||
    (runBtn && runBtn.disabled && runBtn.getAttribute && runBtn.getAttribute('aria-busy') === 'true'));
  if (!isBusy) { return false; }
  dsRunToken++;
  var jobId = dsActiveJobId;
  dsSetRunBusy(false);
  if (jobId && typeof cleanupDsJob === 'function') {
    cleanupDsJob(jobId);
  }
  dsSetStatus('<span class="muted">Consulta cancelada.</span>');
  if (runBtn && !runBtn.disabled && typeof runBtn.focus === 'function') {
    runBtn.focus();
  }
  return true;
}

function dsRenderInspectorHtml(columns, rows, rowIdx, colIdx) {
  if (!rows || !rows.length || !columns || !columns.length) {
    return '<div class="dg-inspector-empty">Clique em uma célula acima para visualizar o valor completo.</div>';
  }
  var r = Math.max(0, Math.min(rowIdx || 0, rows.length - 1));
  var c = Math.max(0, Math.min(colIdx || 0, columns.length - 1));
  var colName = columns[c] != null ? String(columns[c]) : String(c);
  var line = rows[r] || [];
  var rawVal = line[c];
  var valStr = rawVal == null ? '' : String(rawVal);
  var colEsc = esc(colName);
  var lineNum = r + 1;

  return '<div class="dg-inspector-head">' +
    '<span class="dg-inspector-title">Linha ' + esc(lineNum) + ' · <code>' + colEsc + '</code></span>' +
    '<div class="dg-inspector-acts">' +
      '<button type="button" data-ds-copy-row="' + r + '" title="Copiar linha ' + esc(lineNum) + ' como JSON">Copiar linha</button>' +
      '<button type="button" class="primary" data-ds-copy-cell title="Copiar valor completo da célula">Copiar</button>' +
    '</div>' +
  '</div>' +
  '<textarea class="dg-inspector-textarea" id="ds-inspector-val" readonly aria-label="Valor de ' + colEsc + ' na linha ' + esc(lineNum) + '" placeholder="(vazio)">' + esc(valStr) + '</textarea>';
}

function dsSelectCell(elCell) {
  if (!elCell || !dsLastPayload) { return null; }
  var rowIdx = Number(elCell.getAttribute('data-ds-row'));
  var colIdx = Number(elCell.getAttribute('data-ds-col'));
  var columns = dsLastPayload.columns || [];
  var rows = dsLastPayload.rows || [];
  if (isNaN(rowIdx) || isNaN(colIdx) || rowIdx < 0 || rowIdx >= rows.length || colIdx < 0 || colIdx >= columns.length) {
    return null;
  }
  dsSelectedCell = { row: rowIdx, col: colIdx };

  var gridWrap = elCell.closest ? elCell.closest('.dg-grid-wrap') : null;
  if (!gridWrap) {
    var resultBox = document.getElementById('ds-result');
    gridWrap = resultBox && resultBox.querySelector ? resultBox.querySelector('.dg-grid-wrap') : null;
  }
  if (gridWrap) {
    var allCells = gridWrap.querySelectorAll('.dg-cell');
    for (var i = 0; i < allCells.length; i++) {
      var c = allCells[i];
      var isTarget = c === elCell;
      c.classList.toggle('selected', isTarget);
      c.setAttribute('aria-selected', isTarget ? 'true' : 'false');
      c.setAttribute('tabindex', isTarget ? '0' : '-1');
    }
    var inspector = gridWrap.querySelector('.dg-inspector');
    if (inspector) {
      inspector.innerHTML = dsRenderInspectorHtml(columns, rows, rowIdx, colIdx);
    }
  }
  return dsSelectedCell;
}

function dsCopySelectedCell(btn) {
  if (!dsLastPayload || !dsLastPayload.rows || !dsLastPayload.rows.length) { return; }
  var sel = dsSelectedCell || { row: 0, col: 0 };
  var row = dsLastPayload.rows[sel.row];
  var rawVal = row ? row[sel.col] : '';
  copyWithFeedback(rawVal == null ? '' : String(rawVal), btn);
}

function dsCopyRow(rowIdx, btn) {
  if (!dsLastPayload || !dsLastPayload.rows || !dsLastPayload.columns) { return; }
  var row = dsLastPayload.rows[rowIdx];
  if (!row) { return; }
  var cols = dsLastPayload.columns;
  var obj = Object.create(null);
  for (var c = 0; c < cols.length; c++) {
    var key = cols[c] != null ? String(cols[c]) : String(c);
    setOwn(obj, key, row[c] != null ? row[c] : '');
  }
  copyWithFeedback(JSON.stringify(obj, null, 2), btn);
}

function dsRenderResult(job, spec) {
  dsLastResult = { job: job, spec: spec };
  var view = dsBuildViewPayload(job, spec);
  dsLastPayload = view;
  dsSyncCopyBtn();
  var box = document.getElementById('ds-result');
  if (!box) { return; }
  var columns = view.columns;
  var rows = view.rows;

  if (!rows.length || !columns.length) {
    dsSelectedCell = null;
    box.innerHTML = '<span class="muted">O dataset respondeu sem linhas.</span>';
    return;
  }

  var selRow = dsSelectedCell && dsSelectedCell.row >= 0 && dsSelectedCell.row < rows.length ? dsSelectedCell.row : 0;
  var selCol = dsSelectedCell && dsSelectedCell.col >= 0 && dsSelectedCell.col < columns.length ? dsSelectedCell.col : 0;
  dsSelectedCell = { row: selRow, col: selCol };

  var dsLabel = esc((spec && spec.name) || 'dataset');
  var html = '<div class="dg-grid-wrap" data-ds-grid>';
  html += '<div class="dg-scroll-pane">';
  html += '<table class="dg-table" role="grid" aria-label="Resultado do dataset ' + dsLabel + '">';
  html += '<thead><tr><th scope="col" class="dg-th-idx">#</th>';
  for (var c = 0; c < columns.length; c++) {
    var colName = columns[c] != null ? String(columns[c]) : String(c);
    html += '<th scope="col"><div class="dg-col-header" title="' + esc(colName) + '">' +
      '<span class="dg-col-title">' + esc(colName) + '</span></div></th>';
  }
  html += '</tr></thead><tbody>';
  for (var r = 0; r < rows.length; r++) {
    var lineNum = r + 1;
    html += '<tr><th scope="row" class="dg-td-idx" title="Linha ' + esc(lineNum) + '">' + esc(lineNum) + '</th>';
    var line = rows[r] || [];
    for (var i = 0; i < columns.length; i++) {
      var cell = line[i];
      var isEmpty = cell === '' || cell == null;
      var cellStr = isEmpty ? '' : String(cell);
      var isSelected = r === selRow && i === selCol;
      var cellTitle = isEmpty
        ? 'Clique para inspecionar'
        : esc(cellStr.length > 300 ? cellStr.slice(0, 300) + '…' : cellStr);
      html += '<td class="dg-cell' + (isSelected ? ' selected' : '') + (isEmpty ? ' empty' : '') + '" ' +
        'role="gridcell" ' +
        'aria-selected="' + (isSelected ? 'true' : 'false') + '" ' +
        'tabindex="' + (isSelected ? '0' : '-1') + '" ' +
        'data-ds-row="' + r + '" ' +
        'data-ds-col="' + i + '" ' +
        'title="' + cellTitle + '">' +
        (isEmpty ? '(vazio)' : esc(cellStr)) +
        '</td>';
    }
    html += '</tr>';
  }
  html += '</tbody></table></div>';
  html += '<div class="dg-inspector">' + dsRenderInspectorHtml(columns, rows, selRow, selCol) + '</div>';
  html += '</div>';
  box.innerHTML = html;
}

function dsRunQuery(opts) {
  var ctxErr = typeof getPageContextError === 'function' ? getPageContextError() : '';
  if (ctxErr) {
    dsHideConfirm();
    dsSetStatus('<span class="muted">' + esc(ctxErr) + '</span>');
    return;
  }
  var runBtn = document.getElementById('btn-ds-run');
  if (dsActiveJobId || (runBtn && runBtn.disabled)) {
    return;
  }
  var nameEl = document.getElementById('ds-name');
  var name = nameEl ? nameEl.value.replace(/^\s+|\s+$/g, '') : '';
  if (!name) {
    dsHideConfirm();
    dsSetStatus('<span class="muted">Informe o nome do dataset.</span>');
    return;
  }
  if (/^dsSetCardValue$/i.test(name)) {
    dsHideConfirm();
    dsSetStatus('<span class="err">Esta consulta fica desligada: dsSetCardValue grava no banco.</span>');
    return;
  }
  if (isMutatingDatasetName(name) && !(opts && opts.confirmed)) {
    dsShowConfirm(name);
    dsSetStatus('');
    return;
  }
  dsHideConfirm();

  // Guarda no histórico recente de consultas desta sessão
  var recIdx = dsRecentHistory.indexOf(name);
  if (recIdx >= 0) { dsRecentHistory.splice(recIdx, 1); }
  dsRecentHistory.unshift(name);
  if (dsRecentHistory.length > 20) { dsRecentHistory.pop(); }

  var constraints = dsReadConstraints();
  var limit = dsReadLimit();
  var spec = {
    id: 'q-' + Date.now() + '-' + (++dsRunToken),
    name: name,
    fields: dsSplitList((document.getElementById('ds-fields') || {}).value),
    order: dsSplitList((document.getElementById('ds-order') || {}).value),
    constraints: constraints,
    hasSqlLimit: dsHasSqlLimit(constraints),
    limit: limit
  };
  var token = dsRunToken;
  var startedAt = Date.now();
  dsLastResult = null;
  dsLastPayload = null;
  dsSelectedCell = null;
  dsSyncCopyBtn();
  dsActiveJobId = spec.id;
  dsSetRunBusy(true);
  var result = document.getElementById('ds-result');
  if (result) { result.innerHTML = ''; }
  dsSetStatus('<span class="muted">Consultando <code>' + esc(name) + '</code>…</span>');

  evalInPage(buildDsStartExpr(spec), { track: true })
    .then(function (started) {
      if (token !== dsRunToken) {
        cleanupDsJob(spec.id);
        return;
      }
      if (!started || !started.ok) {
        cleanupDsJob(spec.id);
        dsSetRunBusy(false);
        dsSetStatus('<span class="err">' + esc((started && started.message) || 'Não foi possível consultar.') + '</span>');
        return;
      }
      var attempts = 0;
      function poll() {
        if (token !== dsRunToken) {
          cleanupDsJob(spec.id);
          return;
        }
        attempts++;
        evalInPage(buildDsPollExpr(spec.id))
          .then(function (job) {
            if (token !== dsRunToken) {
              cleanupDsJob(spec.id);
              return;
            }
            if (!job || job.status === 'pending' || job.status === 'missing') {
              if (attempts >= DS_POLL_MAX) {
                cleanupDsJob(spec.id);
                dsSetRunBusy(false);
                dsSetStatus('<span class="err">A consulta passou de 45s sem resposta.</span>');
                return;
              }
              dsClearPendingPoll();
              dsPollTimer = setTimeout(function () {
                dsPollTimer = null;
                poll();
              }, DS_POLL_MS);
              return;
            }
            if (job.status === 'error') {
              dsSetRunBusy(false);
              dsSetStatus('<span class="err">' + esc(job.message || 'Falha na consulta.') + '</span>');
              return;
            }
            dsSetRunBusy(false);
            var ms = Date.now() - startedAt;
            var shown = (job.rows || []).length;
            var total = job.rowCount != null ? job.rowCount : shown;
            var note = shown + ' linha(s)';
            if (job.truncated || total > shown) { note += ' de ' + total; }
            note += ' em ' + ms + ' ms';
            if (shown === limit) { note += '. O limite é ' + limit + '; pode haver mais.'; }
            dsSetStatus('<span class="ok">' + esc(note) + '</span>');
            dsRenderResult(job, spec);
          })
          .catch(function (err) {
            cleanupDsJob(spec.id);
            if (token !== dsRunToken) { return; }
            dsSetRunBusy(false);
            dsSetStatus('<span class="err">Erro ao ler o retorno: ' + esc(formatErr(err)) + '</span>');
          });
      }
      poll();
    })
    .catch(function (err) {
      cleanupDsJob(spec.id);
      if (token !== dsRunToken) { return; }
      dsSetRunBusy(false);
      dsSetStatus('<span class="err">Erro ao consultar: ' + esc(formatErr(err)) + '</span>');
    });
}

function dsFillFromNetworkItem(item) {
  var info = item && item.datasetInfo;
  if (!item || item.kind !== 'dataset' || !info || !info.dataset) {
    dsSetStatus('<span class="muted">Na aba Rede, selecione uma chamada de dataset e volte aqui.</span>');
    return false;
  }
  var nameEl = document.getElementById('ds-name');
  var fieldsEl = document.getElementById('ds-fields');
  var orderEl = document.getElementById('ds-order');
  if (nameEl) { nameEl.value = info.dataset; }
  dsHideConfirm();
  dsSyncClearBtn();
  var fields = Array.isArray(info.fields) ? info.fields : [];
  var order = Array.isArray(info.order) ? info.order : [];
  var constraints = Array.isArray(info.constraints) ? info.constraints : [];
  if (fieldsEl) { fieldsEl.value = fields.join(', '); }
  if (orderEl) { orderEl.value = order.join(', '); }
  var box = document.getElementById('ds-constraints');
  if (box) { box.innerHTML = ''; }
  if (!constraints.length) { dsAddConstraintRow(); }
  for (var c = 0; c < constraints.length; c++) {
    dsAddConstraintRow({
      field: constraints[c].field,
      initial: constraints[c].initial,
      final: constraints[c].final,
      type: constraints[c].type,
      like: !!constraints[c].like
    });
  }
  var hasDetails = !!(fields.length || order.length || constraints.length);
  var more = document.getElementById('ds-more');
  if (more) { more.open = hasDetails; }
  dsSetStatus('<span class="ok">Filtros copiados de <code>' + esc(info.dataset) + '</code>. Clique em Consultar.</span>');
  return true;
}

function dsFillFromNetwork(explicitItem) {
  var item = (explicitItem && explicitItem.datasetInfo) ? explicitItem : null;
  if (!item && typeof getSelectedNetMonitorItem === 'function') {
    item = getSelectedNetMonitorItem();
  }
  if (!item && typeof netMonitorItems !== 'undefined') {
    for (var i = 0; i < netMonitorItems.length; i++) {
      if (netMonitorItems[i].id === netMonitorSelectedId) { item = netMonitorItems[i]; break; }
    }
  }
  return dsFillFromNetworkItem(item);
}

function dsOpenFromNetworkItem(item) {
  if (!dsFillFromNetworkItem(item)) { return false; }
  if (typeof switchTab === 'function') { switchTab('dados'); }
  if (typeof isFluigPage === 'function' && isFluigPage()) { dsLoadCatalog(); }
  var runBtn = document.getElementById('btn-ds-run');
  if (runBtn && typeof runBtn.focus === 'function') { runBtn.focus(); }
  return true;
}

function dsCopyResult(btn) {
  if (!dsLastResult && !dsLastPayload) {
    dsSetStatus('<span class="muted">Consulte um dataset antes de copiar.</span>');
    return;
  }
  if (dsLastResult) {
    dsLastPayload = dsBuildViewPayload(dsLastResult.job, dsLastResult.spec);
  }
  copyWithFeedback(JSON.stringify(dsLastPayload, null, 2), btn);
}

(function initDatasetInspect() {
  dsAddConstraintRow();
  attachDatasetAutocomplete('ds-name', 'ds-name-ac', 'btn-ds-clear');

  var tabBtn = document.getElementById('tab-btn-dados');
  if (tabBtn) {
    tabBtn.addEventListener('click', function () {
      switchTab('dados');
      if (typeof isFluigPage !== 'function' || isFluigPage()) { dsLoadCatalog(); }
    });
  }

  var runBtn = document.getElementById('btn-ds-run');
  if (runBtn) { runBtn.addEventListener('click', function () { dsRunQuery(); }); }

  var cancelBtn = document.getElementById('btn-ds-cancel');
  if (cancelBtn) { cancelBtn.addEventListener('click', function () { dsCancelQuery(); }); }

  var nameEl = document.getElementById('ds-name');
  if (nameEl) {
    nameEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.defaultPrevented) {
        var rBtn = document.getElementById('btn-ds-run');
        if (dsActiveJobId || (rBtn && rBtn.disabled)) { return; }
        dsRunQuery();
      }
    });
  }

  var maskOpt = document.getElementById('ds-opt-mask');
  if (maskOpt) {
    maskOpt.addEventListener('change', function () {
      if (dsLastResult) {
        dsRenderResult(dsLastResult.job, dsLastResult.spec);
      }
    });
  }

  var addBtn = document.getElementById('btn-ds-add');
  if (addBtn) { addBtn.addEventListener('click', function () { dsAddConstraintRow(); }); }

  var fromNet = document.getElementById('btn-ds-from-net');
  if (fromNet) { fromNet.addEventListener('click', function () { dsFillFromNetwork(); }); }

  var copyBtn = document.getElementById('btn-ds-copy');
  if (copyBtn) { copyBtn.addEventListener('click', function () { dsCopyResult(copyBtn); }); }
  dsSyncCopyBtn();

  var box = document.getElementById('ds-constraints');
  if (box) {
    box.addEventListener('change', function (e) {
      if (!e.target || !e.target.hasAttribute || !e.target.hasAttribute('data-ds-op')) { return; }
      var row = e.target.closest ? e.target.closest('.ds-constraint') : null;
      if (row) { dsSyncConstraintRowMode(row); }
    });
    box.addEventListener('click', function (e) {
      if (!e.target.closest) { return; }
      var removeBtn = e.target.closest('[data-ds-remove]');
      if (!removeBtn) { return; }
      var row = removeBtn.closest('.ds-constraint');
      if (row && row.parentNode) { row.parentNode.removeChild(row); }
      if (!box.querySelector('.ds-constraint')) { dsAddConstraintRow(); }
    });
  }

  var resultBox = document.getElementById('ds-result');
  if (resultBox) {
    resultBox.addEventListener('click', function (e) {
      if (!e.target || !e.target.closest) { return; }
      var copyCellBtn = e.target.closest('[data-ds-copy-cell]');
      if (copyCellBtn) {
        dsCopySelectedCell(copyCellBtn);
        return;
      }
      var copyRowBtn = e.target.closest('[data-ds-copy-row]');
      if (copyRowBtn) {
        dsCopyRow(Number(copyRowBtn.getAttribute('data-ds-copy-row')), copyRowBtn);
        return;
      }
      var cellEl = e.target.closest('.dg-cell[data-ds-row][data-ds-col]');
      if (cellEl) {
        dsSelectCell(cellEl);
      }
    });
    resultBox.addEventListener('keydown', function (e) {
      if (!e.target || !e.target.closest) { return; }
      if (e.key === 'Escape' && e.target.id === 'ds-inspector-val') {
        var selCell = resultBox.querySelector ? resultBox.querySelector('.dg-cell.selected') : null;
        if (selCell) {
          e.preventDefault();
          focusGridCell(selCell);
        }
        return;
      }
      var cellEl = e.target.closest('.dg-cell[data-ds-row][data-ds-col]');
      if (!cellEl || e.target !== cellEl) { return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        dsSelectCell(cellEl);
        var valTa = document.getElementById('ds-inspector-val');
        if (valTa && typeof valTa.focus === 'function') { valTa.focus(); }
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        dsSelectCell(cellEl);
        focusGridCell(cellEl);
        return;
      }
      if (!isGridNavKey(e.key)) { return; }
      var nextCell = findNextGridCell(cellEl, e.key, e.ctrlKey || e.metaKey);
      e.preventDefault();
      if (nextCell) {
        dsSelectCell(nextCell);
        focusGridCell(nextCell);
      }
    });
  }
})();
