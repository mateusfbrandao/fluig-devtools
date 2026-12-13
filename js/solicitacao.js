// js/solicitacao.js — Solicitacao: documentId e helpers de dataset
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// Solicitação: documentId a partir do nº da solicitação (CU-03)
// ---------------------------------------------------------------------------
//
// Fluxo (roda automatico ao abrir o painel, sem clique):
//   1. Le o numero da solicitacao na URL, em qualquer parametro do workflowview
//      terminado em processInstanceId (o nome muda conforme a origem da
//      abertura: _detailsProcessInstanceID na consulta, _processInstanceId na
//      tarefa). Ver numProcessFromUrl.
//   2. Consulta o dataset workflowProcess (via DatasetFactory CLIENT-SIDE, que
//      existe no contexto do formulario Fluig) filtrando por
//      workflowProcessPK.processInstanceId e pedindo cardDocumentId.
//   3. cardDocumentId e o documentId da solicitacao.
//
// Nao garimpamos o DOM: o valor vem do proprio dataset do Fluig (autoritativo).
// O DatasetFactory client-side devolve { columns, values }, onde values e um
// array de objetos indexados por nome de coluna (diferente do server-side).
// Helpers de dataset (client-side) injetados no IIFE. Usados para resolver o
// documentId da solicitação via workflowProcess.
var DATASET_HELPERS = [
  '  // Frame que expoe o DatasetFactory client-side do Fluig.',
  '  function findDatasetWin(wins) {',
  '    for (var i = 0; i < wins.length; i++) {',
  '      try { if (wins[i].DatasetFactory && typeof wins[i].DatasetFactory.getDataset === "function") { return wins[i]; } } catch (e) {}',
  '    }',
  '    return null;',
  '  }',
  '  // Numero da solicitacao a partir da URL (param do workflowview). O nome do',
  '  // parametro MUDA conforme por onde a solicitacao foi aberta:',
  '  //   ...?app_ecm_workflowview_detailsProcessInstanceID=717  (consulta/detalhes)',
  '  //   ...?app_ecm_workflowview_processInstanceId=698707      (tarefa/movimentacao)',
  '  // Por isso nao fixamos um nome: varremos os parametros da query e aceitamos',
  '  // qualquer chave que termine em "processinstanceid" (case-insensitive) com',
  '  // valor numerico. O sufixo e especifico o bastante para nao pegar os vizinhos',
  '  // (currentMovto, taskUserId, managerMode).',
  '  function readWorkflowUrl(href) {',
    '    var found = {};',
    '    var raw = String(href || "");',
    '    var pathMatchProc = raw.match(/\\/processid\\/([^/?#]+)/i);',
    '    if (pathMatchProc && pathMatchProc[1]) {',
    '      try { found.processId = decodeURIComponent(pathMatchProc[1]); } catch (e) { found.processId = pathMatchProc[1]; }',
    '    }',
    '    var pathMatchInst = raw.match(/\\/processinstanceid\\/(\\d+)/i);',
    '    if (pathMatchInst && pathMatchInst[1] && pathMatchInst[1] !== "0") {',
    '      found.numProcess = pathMatchInst[1];',
    '    }',
    '    var qs = raw.split("#")[0].split("?").slice(1).join("?");',
    '    if (!qs) { return found; }',
    '    var parts = qs.split("&");',
    '    for (var i = 0; i < parts.length; i++) {',
    '      var eq = parts[i].indexOf("=");',
    '      if (eq < 0) { continue; }',
    '      var key, val;',
    '      try { key = decodeURIComponent(parts[i].slice(0, eq)); val = decodeURIComponent(parts[i].slice(eq + 1)); } catch (e) { continue; }',
    '      if (!val) { continue; }',
    '      if (/processinstanceid$/i.test(key) && /^\\d+$/.test(val) && val !== "0") { found.numProcess = val; }',
    '      else if (/processid$/i.test(key)) { found.processId = val; }',
    '      else if (/taskuserid$/i.test(key)) { found.taskUserId = val; }',
    '      else if (/currentmovto$/i.test(key)) { found.currentMovto = val; }',
    '      else if (/managermode$/i.test(key)) { found.managerMode = val; }',
    '      else if (/companyid$/i.test(key)) { found.companyId = val; }',
    '    }',
    '    return found;',
    '  }',
    '  function findWorkflowUrl(wins) {',
    '    var merged = {};',
    '    for (var i = 0; i < wins.length; i++) {',
    '      var href;',
    '      try { href = String(wins[i].location.href); } catch (e) { continue; }',
    '      var part = readWorkflowUrl(href);',
    '      for (var k in part) {',
    '        if (part[k] && !merged[k]) { merged[k] = part[k]; }',
    '      }',
    '    }',
    '    return merged;',
    '  }',
    '  function wvText(wv, key) {',
    '    try {',
    '      var v = wv[key];',
    '      if (v == null || typeof v === "function" || typeof v === "object") { return null; }',
    '      var s = String(v).replace(/^\\s+|\\s+$/g, "");',
    '      return s ? s : null;',
    '    } catch (e) { return null; }',
    '  }',
    '  function firstText() {',
    '    for (var i = 0; i < arguments.length; i++) {',
    '      if (arguments[i] != null && String(arguments[i]) !== "") { return String(arguments[i]); }',
    '    }',
    '    return null;',
    '  }',
    '  function statusLabel(v) {',
    '    var s = v == null ? "" : String(v).replace(/^\\s+|\\s+$/g, "");',
    '    if (s === "0") { return "Aberto"; }',
    '    if (s === "1") { return "Cancelado"; }',
    '    if (s === "2") { return "Finalizado"; }',
    '    return s || null;',
    '  }',
    '  function formatWhen(v) {',
    '    if (v == null || v === "") { return null; }',
    '    var raw = typeof v === "number" ? String(v) : String(v).replace(/^\\s+|\\s+$/g, "");',
    '    if (/^\\d{12,}$/.test(raw)) {',
    '      var d = new Date(Number(raw));',
    '      if (isNaN(d.getTime())) { return raw; }',
    '      function p(n) { return (n < 10 ? "0" : "") + n; }',
    '      var date = p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();',
    '      if (d.getHours() || d.getMinutes()) { return date + " " + p(d.getHours()) + ":" + p(d.getMinutes()); }',
    '      return date;',
    '    }',
    '    return raw || null;',
    '  }',
    '  function cell(row, name) {',
    '    if (!row || row[name] == null || row[name] === "") { return null; }',
    '    return row[name];',
    '  }',
  '  // documentId da solicitacao: workflowProcess -> cardDocumentId + metadados workflowView.',
  '  function resolveDocId(wins) {',
  '    var page = findWorkflowUrl(wins);',
  '    var numProcess = (page.numProcess && page.numProcess !== "0") ? page.numProcess : null;',
  '',
  '    // Tenta obter metadados do ECM.workflowView e WCMAPI através dos frames',
  '    var wfInfo = {',
  '      formDescription: null, formVersion: null, sequence: null, currentStateDescription: null,',
  '      processId: null, processDescription: null, processVersion: null,',
  '      companyId: null, currentMovto: null, taskUserId: null',
  '    };',
  '    var currentUser = null;',
  '    var currentCompany = null;',
  '',
  '    for (var wIdx = 0; wIdx < wins.length; wIdx++) {',
  '      var wObj = wins[wIdx];',
  '      try {',
  '        if (wObj.WCMAPI) {',
  '          if (!currentUser) { currentUser = wObj.WCMAPI.userCode || wObj.WCMAPI.user || (typeof wObj.WCMAPI.getUserCode === "function" ? wObj.WCMAPI.getUserCode() : null); }',
  '          if (!currentCompany) { currentCompany = wObj.WCMAPI.tenantCode || wObj.WCMAPI.organizationId; }',
  '        }',
  '      } catch (e) {}',
  '',
  '      var wv = null;',
  '      try {',
  '        if (wObj.ECM && wObj.ECM.workflowView) { wv = wObj.ECM.workflowView; }',
  '        else if (wObj.parent && wObj.parent.ECM && wObj.parent.ECM.workflowView) { wv = wObj.parent.ECM.workflowView; }',
  '        else if (wObj.top && wObj.top.ECM && wObj.top.ECM.workflowView) { wv = wObj.top.ECM.workflowView; }',
  '      } catch (e) {}',
  '',
  '      if (wv) {',
  '        if (!wfInfo.formDescription) { wfInfo.formDescription = wvText(wv, "formDescription"); }',
  '        if (!wfInfo.formVersion) { wfInfo.formVersion = wvText(wv, "formVersion"); }',
  '        if (!wfInfo.sequence) { wfInfo.sequence = wvText(wv, "sequence"); }',
  '        if (!wfInfo.currentStateDescription) { wfInfo.currentStateDescription = wvText(wv, "currentStateDescription"); }',
  '        if (!wfInfo.processId) { wfInfo.processId = wvText(wv, "processId"); }',
  '        if (!wfInfo.processDescription) { wfInfo.processDescription = wvText(wv, "processDescription"); }',
  '        if (!wfInfo.processVersion) { wfInfo.processVersion = wvText(wv, "version"); }',
  '        if (!wfInfo.companyId) { wfInfo.companyId = wvText(wv, "companyId"); }',
  '        if (!wfInfo.currentMovto) { wfInfo.currentMovto = firstText(wvText(wv, "currentMovto"), wvText(wv, "movementSequence")); }',
  '        if (!wfInfo.taskUserId) { wfInfo.taskUserId = firstText(wvText(wv, "taskUserId"), wvText(wv, "taskUser")); }',
  '      }',
  '',
  '      try {',
  '        var wDoc = wObj.document;',
  '        if (wDoc) {',
  '          if (!numProcess) {',
  '            var inNum = wDoc.querySelector("input[name=\\"WKNumProces\\"]");',
  '            var valNum = inNum && inNum.value ? String(inNum.value).replace(/^\\s+|\\s+$/g, "") : null;',
  '            if (valNum && valNum !== "0" && /^\\d+$/.test(valNum)) { numProcess = valNum; }',
  '          }',
  '          if (!wfInfo.processId && !page.processId) {',
  '            var inDef = wDoc.querySelector("input[name=\\"WKDef\\"], input[name=\\"processId\\"]");',
  '            var valDef = inDef && inDef.value ? String(inDef.value).replace(/^\\s+|\\s+$/g, "") : null;',
  '            if (valDef) { wfInfo.processId = valDef; }',
  '          }',
  '        }',
  '      } catch (eInp) {}',
  '',
  '      if ((wfInfo.formDescription || wfInfo.sequence) && numProcess && (page.processId || wfInfo.processId)) {',
  '        break;',
  '      }',
  '    }',
  '',
  '    if (numProcess === "0") { numProcess = null; }',
  '',
  '    var effectiveProcessId = firstText(page.processId, wfInfo.processId);',
  '    var isNewProcess = !numProcess && Boolean(effectiveProcessId);',
  '',
  '    if (!numProcess && !isNewProcess) {',
  '      return { ok: false, stage: "url", message: "Número da solicitação ou processo não encontrado na URL. Abra a extensão sobre uma solicitação ou tela de início de workflow." };',
  '    }',
  '',
  '    var dsWin = findDatasetWin(wins);',
  '    if (!dsWin) {',
  '      return {',
  '        ok: false,',
  '        stage: "dataset",',
  '        numProcess: numProcess,',
  '        isNew: isNewProcess,',
  '        workflowView: wfInfo,',
  '        page: page,',
  '        message: "DatasetFactory não disponível no client-side (formulário ainda carregando?). Tente Recarregar."',
  '      };',
  '    }',
  '    var DF = dsWin.DatasetFactory, CT = dsWin.ConstraintType;',
  '',
  '    // CASO 1: Processo ainda não iniciado (Nova solicitação / Modo inicial)',
  '    if (isNewProcess) {',
  '      var procDesc = wfInfo.processDescription;',
  '      var procVer = wfInfo.processVersion;',
  '      var compId = firstText(page.companyId, wfInfo.companyId, currentCompany);',
  '      var userCode = firstText(page.taskUserId, wfInfo.taskUserId, currentUser);',
  '      if (effectiveProcessId) {',
  '        try {',
  '          var cProc = DF.createConstraint("processDefinitionPK.processId", effectiveProcessId, effectiveProcessId, CT.MUST);',
  '          var dsProc = DF.getDataset("processDefinition", ["processDescription", "processDefinitionPK.version", "active"], [cProc], null);',
  '          var pVals = (dsProc && dsProc.values) ? dsProc.values : [];',
  '          if (pVals.length) {',
  '            var chosen = pVals[0];',
  '            for (var p = 0; p < pVals.length; p++) {',
  '              if (String(pVals[p].active).toLowerCase() === "true" || pVals[p].active === true) { chosen = pVals[p]; break; }',
  '            }',
  '            if (!procDesc) { procDesc = cell(chosen, "processDescription"); }',
  '            if (!procVer) { procVer = cell(chosen, "processDefinitionPK.version"); }',
  '          }',
  '        } catch (eProc) {}',
  '      }',
  '      // Regra de negócio explícita: atividade sem iniciar será 0',
  '      wfInfo.sequence = "0";',
  '      wfInfo.currentStateDescription = wfInfo.currentStateDescription || "Início";',
  '      wfInfo.processId = effectiveProcessId;',
  '      if (procDesc) { wfInfo.processDescription = procDesc; }',
  '      if (procVer) { wfInfo.processVersion = procVer; }',
  '      var newProcessMeta = {',
  '        processId: effectiveProcessId,',
  '        processDescription: procDesc,',
  '        version: procVer,',
  '        status: "Não iniciada",',
  '        requesterId: userCode,',
  '        start: "(em preenchimento)",',
  '        end: null,',
  '        companyId: compId,',
  '        currentMovto: "0",',
  '        taskUserId: userCode,',
  '        managerMode: page.managerMode || null',
  '      };',
  '      return {',
  '        ok: true,',
  '        isNew: true,',
  '        numProcess: null,',
  '        documentId: null,',
  '        cardIndexDocumentId: null,',
  '        process: newProcessMeta,',
  '        workflowView: wfInfo,',
  '        page: page,',
  '        frame: (dsWin === window ? "top" : "iframe")',
  '      };',
  '    }',
  '',
  '    // CASO 2: Processo já iniciado',
  '    try {',
  '      var c1 = DF.createConstraint("workflowProcessPK.processInstanceId", numProcess, numProcess, CT.MUST);',
  '      var c4 = DF.createConstraint("sqlLimit", "300", "300", CT.MUST);',
  '      var dataset = DF.getDataset("workflowProcess", ["processId", "version", "status", "requesterId", "startDateProcess", "endDateProcess", "companyId", "cardIndexDocumentId", "cardDocumentId"], [c1, c4], null);',
  '      var values = (dataset && dataset.values) ? dataset.values : [];',
  '      if (!values.length) {',
  '        return {',
  '          ok: false,',
  '          stage: "empty",',
  '          numProcess: numProcess,',
  '          workflowView: wfInfo,',
  '          page: page,',
  '          message: "Consulta ao workflowProcess retornou vazio para a solicitação " + numProcess + "."',
  '        };',
  '      }',
  '      var row = values[0];',
  '      var processMeta = {',
  '        processId: firstText(cell(row, "processId"), wfInfo.processId),',
  '        processDescription: wfInfo.processDescription,',
  '        version: firstText(cell(row, "version"), wfInfo.processVersion),',
  '        status: statusLabel(cell(row, "status")),',
  '        requesterId: cell(row, "requesterId") != null ? String(cell(row, "requesterId")) : null,',
  '        start: formatWhen(cell(row, "startDateProcess")),',
  '        end: formatWhen(cell(row, "endDateProcess")),',
  '        companyId: firstText(cell(row, "companyId"), cell(row, "workflowProcessPK.companyId"), wfInfo.companyId, page.companyId, currentCompany),',
  '        currentMovto: firstText(page.currentMovto, wfInfo.currentMovto),',
  '        taskUserId: firstText(page.taskUserId, wfInfo.taskUserId),',
  '        managerMode: page.managerMode || null',
  '      };',
  '      return {',
  '        ok: true,',
  '        isNew: false,',
  '        numProcess: numProcess,',
  '        documentId: (row.cardDocumentId != null ? String(row.cardDocumentId) : null),',
  '        cardIndexDocumentId: (row.cardIndexDocumentId != null ? String(row.cardIndexDocumentId) : null),',
  '        process: processMeta,',
  '        workflowView: wfInfo,',
  '        page: page,',
  '        frame: (dsWin === window ? "top" : "iframe")',
  '      };',
  '    } catch (e) {',
  '      return {',
  '        ok: false,',
  '        stage: "query",',
  '        numProcess: numProcess,',
  '        workflowView: wfInfo,',
  '        page: page,',
  '        message: "Erro na consulta ao dataset: " + (e && e.message ? e.message : String(e))',
  '      };',
  '    }',
  '  }'
].join('\n');

function buildDocumentIdExpr() {
  return [
    '(function () {',
    PAGE_HELPERS,
    DATASET_HELPERS,
    '  return resolveDocId(collectWindows(window, [], 0));',
    '})()'
  ].join('\n');
}

function ctxRow(label, value, valueClass) {
  var text = value == null ? '' : String(value);
  if (!text) { return ''; }
  var attr = esc(text).replace(/"/g, '&quot;');
  var cls = 'ctx-val' + (valueClass ? ' ' + valueClass : '');
  return '<div class="ctx-row">' +
    '<dt>' + esc(label) + '</dt>' +
    '<dd><button type="button" class="' + cls + '" data-copy="' + attr + '" title="Copiar ' + esc(label) + ': ' + attr + '">' +
    esc(text) + '</button></dd></div>';
}

function ctxGroup(title, rows) {
  if (!rows) { return ''; }
  return '<div class="ctx-group"><h3>' + esc(title) + '</h3><dl>' + rows + '</dl></div>';
}

function statusValueClass(status) {
  if (status === 'Aberto') { return 'is-open'; }
  if (status === 'Cancelado') { return 'is-cancel'; }
  if (status === 'Não iniciada') { return 'is-warn'; }
  return '';
}

function solicitacaoHasStrip() {
  var out = document.getElementById('solicitacao-output');
  return !!(out && out.querySelector('.ctx-board, .ctx-strip'));
}

function showSolicitacaoInlineError(msg) {
  var out = document.getElementById('solicitacao-output');
  if (!out) { return; }
  var alertHtml = '<div class="inline-alert inline-alert-err" role="alert">' + esc(msg) + '</div>';
  if (!solicitacaoHasStrip()) {
    out.innerHTML = alertHtml;
    return;
  }
  var prev = out.querySelector ? out.querySelector('.inline-alert-err') : null;
  if (prev && prev.parentNode) { prev.parentNode.removeChild(prev); }
  if (out.insertAdjacentHTML) {
    out.insertAdjacentHTML('afterbegin', alertHtml);
  } else {
    out.innerHTML = alertHtml + out.innerHTML;
  }
}

function tarefaRows(result, meta, ativText) {
  var flow = result.flow;
  var resp = meta.taskUserId || '';
  if (flow && flow.assignees && flow.assignees.length) {
    resp = flow.assignees.join(', ');
  }
  var rows = ctxRow('Atividade', ativText) +
    ctxRow('Movimento', meta.currentMovto) +
    ctxRow('Responsável', resp);
  var next = flow && flow.next;
  if (next && next.length) {
    for (var i = 0; i < next.length; i++) {
      var item = next[i];
      var label = next.length === 1 ? 'Seguinte' : 'Destino';
      var text = item.name || ('#' + item.sequence);
      if (item.assignment) { text += ' · ' + item.assignment; }
      rows += ctxRow(label, text);
    }
  }
  return rows;
}

function processEventsNote() {
  return '<p class="form-events-note">Eventos de processo rodam no servidor e não aparecem no cliente. O envio visível no cliente é beforeSendValidate, listado na aba Formulário.</p>';
}

// Histórico de movimentos, somente leitura. A página devolve as linhas;
// a junção fica no painel para poder ser testada sem Fluig.
function doisDigitos(n) {
  return (n < 10 ? '0' : '') + n;
}

function valorCampo(row, key) {
  if (!row || !key) { return null; }
  var direct = row[key];
  if (direct != null && typeof direct !== 'object') { return direct; }
  var parts = key.split('.');
  if (parts.length < 2) { return null; }
  var cur = row;
  for (var i = 0; i < parts.length; i++) {
    if (cur == null || typeof cur !== 'object') { return null; }
    cur = cur[parts[i]];
  }
  if (cur == null || typeof cur === 'object') { return null; }
  return cur;
}

function primeiroCampo(row, keys) {
  for (var i = 0; i < keys.length; i++) {
    var v = valorCampo(row, keys[i]);
    if (v == null) { continue; }
    var s = String(v).replace(/^\s+|\s+$/g, '');
    if (s) { return s; }
  }
  return '';
}

function mesmaSequencia(a, b) {
  if (a == null || b == null || a === '' || b === '') { return false; }
  if (String(a) === String(b)) { return true; }
  var na = Number(a);
  var nb = Number(b);
  return !isNaN(na) && !isNaN(nb) && na === nb;
}

function formatMovimentoQuando(movementDate, movementHour) {
  var date = '';
  var time = '';
  var hourText = movementHour == null ? '' : String(movementHour).replace(/^\s+|\s+$/g, '');
  if (hourText) { time = hourText; }
  if (movementDate != null && movementDate !== '') {
    var raw = typeof movementDate === 'number' ? String(movementDate) : String(movementDate).replace(/^\s+|\s+$/g, '');
    if (/^\d{12,}$/.test(raw)) {
      var d = new Date(Number(raw));
      if (isNaN(d.getTime())) {
        date = raw;
      } else {
        date = doisDigitos(d.getDate()) + '/' + doisDigitos(d.getMonth() + 1) + '/' + d.getFullYear();
        if (!hourText && (d.getHours() || d.getMinutes())) {
          time = doisDigitos(d.getHours()) + ':' + doisDigitos(d.getMinutes());
        }
      }
    } else if (raw) {
      date = raw;
    }
  }
  return { date: date, time: time };
}

function atividadeDoMovimento(stateSequence, stateRows) {
  var seq = stateSequence == null ? '' : String(stateSequence).replace(/^\s+|\s+$/g, '');
  if (!seq) { return ''; }
  var rows = stateRows || [];
  var name = '';
  for (var i = 0; i < rows.length; i++) {
    var stateSeq = primeiroCampo(rows[i], ['processStatePK.sequence', 'sequence', 'stateSequence']);
    if (!mesmaSequencia(stateSeq, seq)) { continue; }
    name = primeiroCampo(rows[i], ['stateDescription', 'stateName']);
    if (name) { break; }
  }
  if (name) { return seq + ' · ' + name; }
  return seq;
}

function responsaveisDoMovimento(movementSequence, taskRows) {
  var rows = taskRows || [];
  var names = [];
  for (var i = 0; i < rows.length; i++) {
    var seq = primeiroCampo(rows[i], ['processTaskPK.movementSequence', 'movementSequence']);
    if (!mesmaSequencia(seq, movementSequence)) { continue; }
    var who = primeiroCampo(rows[i], ['colleagueName', 'colleagueId', 'processTaskPK.colleagueId']);
    if (!who || names.indexOf(who) >= 0) { continue; }
    names.push(who);
  }
  return names.join(', ');
}

function movimentoAtual(row, currentMovto) {
  var active = primeiroCampo(row, ['active']).toLowerCase();
  var ligado = active === 'true' || active === '1';
  var seq = primeiroCampo(row, ['processHistoryPK.movementSequence', 'movementSequence']);
  var corrente = currentMovto != null && String(currentMovto) !== '' && mesmaSequencia(seq, currentMovto);
  return ligado || corrente;
}

function textoMovimento(mov) {
  var parts = [];
  if (!mov) { return ''; }
  if (mov.activity) { parts.push(mov.activity); }
  if (mov.date) { parts.push(mov.date); }
  if (mov.time) { parts.push(mov.time); }
  if (mov.responsible) { parts.push(mov.responsible); }
  return parts.join(' · ');
}

function rotuloMovimento(mov) {
  var seq = !mov || mov.sequence == null || mov.sequence === '' ? '' : String(mov.sequence);
  var label = seq ? ('Movimento ' + seq) : 'Movimento';
  if (mov && mov.current) { label += ' · atual'; }
  return label;
}

function joinMovimentos(historyRows, taskRows, stateRows, currentMovto) {
  var rows = Array.isArray(historyRows) ? historyRows : [];
  var movements = [];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i] || {};
    var sequence = primeiroCampo(row, ['processHistoryPK.movementSequence', 'movementSequence']);
    var stateSequence = primeiroCampo(row, ['stateSequence', 'processHistoryPK.stateSequence']);
    var when = formatMovimentoQuando(valorCampo(row, 'movementDate'), valorCampo(row, 'movementHour'));
    movements.push({
      sequence: sequence,
      activity: atividadeDoMovimento(stateSequence, stateRows),
      date: when.date,
      time: when.time,
      responsible: responsaveisDoMovimento(sequence, taskRows),
      current: movimentoAtual(row, currentMovto)
    });
  }
  movements.sort(function (a, b) {
    var na = Number(a.sequence);
    var nb = Number(b.sequence);
    var fa = a.sequence === '' || isNaN(na);
    var fb = b.sequence === '' || isNaN(nb);
    if (fa && fb) { return 0; }
    if (fa) { return 1; }
    if (fb) { return -1; }
    return na - nb;
  });
  return {
    truncated: rows.length >= 200,
    movements: movements
  };
}

function historicoCaixa(inner) {
  return '<div class="ctx-group ctx-hist"><h3>Histórico</h3>' + inner + '</div>';
}

function historicoGroup(result) {
  if (!result || !result.ok) { return ''; }
  if (result.isNew) {
    return historicoCaixa('<p class="ctx-hist-msg">Não há movimentação.</p>');
  }
  var hist = result.history;
  if (!hist) {
    return historicoCaixa('<p class="ctx-hist-msg">Lendo o histórico.</p>');
  }
  if (!hist.ok) {
    return historicoCaixa('<p class="ctx-hist-msg">O histórico não veio.</p>');
  }
  var movements = hist.movements || [];
  if (!movements.length) {
    return historicoCaixa('<p class="ctx-hist-msg">Não há movimentação.</p>');
  }
  var rows = '';
  for (var i = 0; i < movements.length; i++) {
    var mov = movements[i];
    var text = textoMovimento(mov) || 'sem detalhe';
    rows += ctxRow(rotuloMovimento(mov), text);
  }
  var cut = hist.truncated ? '<p class="ctx-hist-msg">A lista foi cortada em 200 movimentos.</p>' : '';
  return historicoCaixa('<dl>' + rows + '</dl>' + cut);
}

function renderSolicitacao(result) {
  var status = document.getElementById('solicitacao-status');

  if (!result) {
    status.textContent = 'sem retorno';
    showSolicitacaoInlineError('Sem retorno da página.');
    return;
  }

  if (!result.ok && (result.stage === 'url' || (!result.numProcess && !result.isNew))) {
    status.textContent = '';
    render('solicitacao-output',
      '<div class="ctx-strip ctx-strip-empty">' +
      '<span>Sem processo nesta página.</span>' +
      '<button type="button" class="chip" data-goto-tab="formulario">Abrir Formulário</button>' +
      '</div>' + processEventsNote());
    return;
  }

  if (!result.ok) {
    var errMsg = result.message || 'Não foi possível resolver os dados da solicitação.';
    status.textContent = '';
    var pageBits = result.page || {};
    var partial = '<div class="inline-alert inline-alert-err" role="alert">' + esc(errMsg) + '</div>' +
      '<div class="ctx-board">' +
      ctxGroup('Solicitação', ctxRow('Número', result.numProcess)) +
      ctxGroup('Tarefa', ctxRow('Movimento', pageBits.currentMovto) + ctxRow('Responsável', pageBits.taskUserId)) +
      '</div>' + processEventsNote();
    render('solicitacao-output', partial);
    return;
  }

  status.textContent = '';
  var wv = result.workflowView || {};
  var meta = result.process || {};
  var formText = wv.formDescription || '';
  if (formText && wv.formVersion) { formText += ' v' + wv.formVersion; }
  else if (!formText && wv.formVersion) { formText = 'v' + wv.formVersion; }
  var ativText = '';
  if (result.isNew) {
    ativText = '0 · ' + (wv.currentStateDescription || 'Início');
  } else if (wv.sequence && wv.currentStateDescription) {
    ativText = wv.sequence + ' · ' + wv.currentStateDescription;
  } else if (wv.sequence) {
    ativText = String(wv.sequence);
  } else if (wv.currentStateDescription) {
    ativText = wv.currentStateDescription;
  }
  var manager = String(meta.managerMode || '').toLowerCase();
  var isManager = manager === 'true' || manager === '1' || manager === 's' || manager === 'yes';

  var numDisplay = result.isNew ? 'Não iniciada' : result.numProcess;
  var numClass = 'is-strong' + (result.isNew ? ' is-warn' : '');

  var html = '<div class="ctx-board">' +
    ctxGroup('Solicitação',
      ctxRow('Número', numDisplay, numClass) +
      ctxRow('Situação', meta.status, statusValueClass(meta.status)) +
      ctxRow('Processo', meta.processId) +
      ctxRow('Descrição', meta.processDescription) +
      ctxRow('Versão', meta.version) +
      ctxRow('Solicitante', meta.requesterId) +
      ctxRow('Início', meta.start) +
      ctxRow('Fim', meta.end) +
      ctxRow('Empresa', meta.companyId) +
      (isManager ? ctxRow('Abertura', 'modo gestor') : '')
    ) +
    ctxGroup('Formulário',
      ctxRow('Nome', formText) +
      ctxRow('documentId', result.documentId || (result.isNew ? '(em criação)' : null)) +
      (result.cardIndexDocumentId && result.cardIndexDocumentId !== result.documentId
        ? ctxRow('Card index', result.cardIndexDocumentId) : '')
    ) +
    ctxGroup('Tarefa', tarefaRows(result, meta, ativText)) +
    '</div>' + historicoGroup(result) + processEventsNote();
  render('solicitacao-output', html);
}

var solicitacaoView = null;
var flowToken = 0;
var flowCacheKey = '';
var flowCache = null;
var historyToken = 0;
var historyCacheKey = '';
var historyCache = null;

function flowKey(result) {
  var meta = (result && result.process) || {};
  var wv = (result && result.workflowView) || {};
  return [
    result && result.numProcess ? result.numProcess : (result && result.isNew ? 'new' : ''),
    meta.processId || '',
    meta.version != null ? meta.version : '',
    wv.sequence != null ? wv.sequence : ''
  ].join('|');
}

function buildFlowStartExpr(spec) {
  return [
    '(function () {',
    PAGE_HELPERS,
    '  var spec = ' + JSON.stringify(spec) + ';',
    '  function rowsOf(data) {',
    '    if (!data) { return []; }',
    '    var content = data;',
    '    if (data.content && (data.content.values || data.content.columns)) { content = data.content; }',
    '    return Array.isArray(content.values) ? content.values : [];',
    '  }',
    '  function cellOf(row, key) {',
    '    try {',
    '      if (!row || !key) { return ""; }',
    '      if (row[key] != null && typeof row[key] !== "object") { return row[key]; }',
    '      var parts = key.split(".");',
    '      var cur = row;',
    '      for (var p = 0; p < parts.length; p++) {',
    '        if (cur == null || typeof cur !== "object") { return ""; }',
    '        cur = cur[parts[p]];',
    '      }',
    '      if (cur == null || typeof cur === "object") { return ""; }',
    '      return cur;',
    '    } catch (e) { return ""; }',
    '  }',
    '  function pick(row, keys) {',
    '    for (var i = 0; i < keys.length; i++) {',
    '      var v = cellOf(row, keys[i]);',
    '      if (v != null && String(v) !== "") { return String(v); }',
    '    }',
    '    return "";',
    '  }',
    '  function isOpen(row) {',
    '    var st = pick(row, ["status", "taskStatus"]);',
    '    if (st === "0" || st === "1") { return true; }',
    '    if (st === "2" || st === "3" || st === "4") { return false; }',
    '    var active = pick(row, ["active"]);',
    '    return active === "true" || active === "1";',
    '  }',
    '  var wins = collectWindows(window, [], 0);',
    '  var dsWin = null;',
    '  for (var i = 0; i < wins.length; i++) {',
    '    try { if (wins[i].DatasetFactory && typeof wins[i].DatasetFactory.getDataset === "function") { dsWin = wins[i]; break; } } catch (e) {}',
    '  }',
    '  if (!dsWin) { return { ok: false, message: "DatasetFactory indisponível." }; }',
    '  var jobs = dsWin.__FLUIG_DEBUG_DS__ || (dsWin.__FLUIG_DEBUG_DS__ = {});',
    '  jobs[spec.id] = { status: "pending" };',
    '  var DF = dsWin.DatasetFactory, CT = dsWin.ConstraintType;',
    '  var needLinks = !!(spec.processId && spec.version && (spec.sequence != null && spec.sequence !== ""));',
    '  var got = {};',
    '  var bagFail = {};',
    '  var bag = { tasks: [], links: [], states: [] };',
    '  function finish() {',
    '    var mov = spec.currentMovto ? String(spec.currentMovto) : "";',
    '    var openAll = [];',
    '    var openMov = [];',
    '    for (var t = 0; t < bag.tasks.length; t++) {',
    '      var task = bag.tasks[t];',
    '      if (!isOpen(task)) { continue; }',
    '      var who = pick(task, ["colleagueName", "processTaskPK.colleagueId", "colleagueId"]);',
    '      if (!who) { continue; }',
    '      if (openAll.indexOf(who) < 0) { openAll.push(who); }',
    '      var taskMov = pick(task, ["processTaskPK.movementSequence", "movementSequence"]);',
    '      if (mov && taskMov === mov && openMov.indexOf(who) < 0) { openMov.push(who); }',
    '    }',
    '    var assignees = openMov.length ? openMov : openAll;',
    '    var next = [];',
    '    var seenDest = Object.create(null);',
    '    if (needLinks) {',
    '      for (var l = 0; l < bag.links.length; l++) {',
    '        var link = bag.links[l];',
    '        var from = pick(link, ["initialStateSequence"]);',
    '        if (spec.isNew) {',
    '          if (from !== "0" && from !== "4" && from !== String(spec.sequence)) { continue; }',
    '        } else {',
    '          if (from !== String(spec.sequence)) { continue; }',
    '        }',
    '        var dest = pick(link, ["finalStateSequence", "processLinkPK.finalStateSequence"]);',
    '        if (!dest || seenDest[dest]) { continue; }',
    '        seenDest[dest] = true;',
    '        var state = null;',
    '        for (var s = 0; s < bag.states.length; s++) {',
    '          if (pick(bag.states[s], ["processStatePK.sequence", "sequence"]) === dest) { state = bag.states[s]; break; }',
    '        }',
    '        var name = dest;',
    '        var assignment = "";',
    '        if (state) {',
    '          name = pick(state, ["stateDescription", "stateName"]) || dest;',
    '          var mech = pick(state, ["engineAllocationId"]);',
    '          var cfg = pick(state, ["engineAllocationConfiguration"]);',
    '          if (cfg.length > 80) { cfg = cfg.slice(0, 80) + "…"; }',
    '          if (mech && cfg) { assignment = mech + " · " + cfg; }',
    '          else { assignment = mech || cfg; }',
    '        }',
    '        next.push({ sequence: dest, name: name, assignment: assignment });',
    '        if (next.length >= 8) { break; }',
    '      }',
    '    }',
    '    if (!Object.prototype.hasOwnProperty.call(jobs, spec.id)) { return; }',
    '    jobs[spec.id] = {',
    '      status: "ok",',
    '      assignees: assignees,',
    '      next: next,',
    '      nextStatus: !needLinks || bagFail.links || !next.length ? "skipped" : "ok"',
    '    };',
    '  }',
    '  function done(key, rows, failed) {',
    '    if (got[key]) { return; }',
    '    got[key] = true;',
    '    bag[key] = rows || [];',
    '    if (failed) { bagFail[key] = true; }',
    '    if (got.tasks && (!needLinks || (got.links && got.states))) { finish(); }',
    '  }',
    '  function query(name, fields, constraints, key) {',
    '    var syncTaken = false;',
    '    try {',
    '      var ret = DF.getDataset(name, fields, constraints, null, {',
    '        success: function (data) { if (!syncTaken) { done(key, rowsOf(data), false); } },',
    '        error: function () { if (!syncTaken) { done(key, [], true); } }',
    '      });',
    '      var syncRows = rowsOf(ret);',
    '      if (syncRows.length) { syncTaken = true; done(key, syncRows, false); }',
    '    } catch (e) {',
    '      try { syncTaken = true; done(key, rowsOf(DF.getDataset(name, fields, constraints, null)), false); }',
    '      catch (e2) { done(key, [], true); }',
    '    }',
    '  }',
    '  function must(field, value) {',
    '    return DF.createConstraint(field, String(value), String(value), CT.MUST);',
    '  }',
    '  var cap = DF.createConstraint("sqlLimit", "200", "200", CT.MUST);',
    '  if (spec.isNew) {',
    '    got.tasks = true;',
    '    bag.tasks = [];',
    '    if (needLinks) {',
    '      query("processLink", null, [must("processLinkPK.processId", spec.processId), must("processLinkPK.version", spec.version), cap], "links");',
    '      query("processState", null, [must("processStatePK.processId", spec.processId), must("processStatePK.version", spec.version), cap], "states");',
    '    } else {',
    '      finish();',
    '    }',
    '  } else {',
    '    query("processTask", null, [must("processTaskPK.processInstanceId", spec.numProcess), cap], "tasks");',
    '    if (needLinks) {',
    '      query("processLink", null, [must("processLinkPK.processId", spec.processId), must("processLinkPK.version", spec.version), must("initialStateSequence", spec.sequence), cap], "links");',
    '      query("processState", null, [must("processStatePK.processId", spec.processId), must("processStatePK.version", spec.version), cap], "states");',
    '    }',
    '  }',
    '  setTimeout(function () {',
    '    if (!got.tasks) { done("tasks", []); }',
    '    if (needLinks) {',
    '      if (!got.links) { done("links", []); }',
    '      if (!got.states) { done("states", []); }',
    '    }',
    '  }, 7000);',
    '  return { ok: true, id: spec.id };',
    '})()'
  ].join('\n');
}

function buildFlowPollExpr(id) {
  return buildDsJobPollExpr(id);
}

function startFlowLoad(result) {
  var meta = result.process || {};
  var wv = result.workflowView || {};
  if (!result.numProcess && !result.isNew) { return; }
  var key = flowKey(result);
  if (flowCache && flowCacheKey === key) {
    result.flow = flowCache;
    renderSolicitacao(result);
    return;
  }
  if (flowCacheKey === key) { return; }
  flowCacheKey = key;
  flowCache = null;
  var token = ++flowToken;
  var spec = {
    id: 'flow-' + Date.now() + '_' + token,
    isNew: !!result.isNew,
    numProcess: result.numProcess ? String(result.numProcess) : '',
    processId: meta.processId ? String(meta.processId) : '',
    version: meta.version != null ? String(meta.version) : '',
    sequence: wv.sequence != null ? String(wv.sequence) : (result.isNew ? '0' : ''),
    currentMovto: meta.currentMovto != null ? String(meta.currentMovto) : (result.isNew ? '0' : ''),
    taskUserId: meta.taskUserId ? String(meta.taskUserId) : ''
  };
  evalInPage(buildFlowStartExpr(spec), { track: true })
    .then(function (started) {
      if (token !== flowToken) {
        cleanupDsJob(spec.id);
        return;
      }
      if (!started || !started.ok) {
        cleanupDsJob(spec.id);
        if (flowCacheKey === key) { flowCacheKey = ''; }
        return;
      }
      var attempts = 0;
      function poll() {
        if (token !== flowToken) {
          cleanupDsJob(spec.id);
          return;
        }
        attempts++;
        evalInPage(buildFlowPollExpr(spec.id))
          .then(function (job) {
            if (token !== flowToken) {
              cleanupDsJob(spec.id);
              return;
            }
            if (job && job.status === 'ok') {
              flowCache = job;
              if (solicitacaoView && flowKey(solicitacaoView) === key) {
                solicitacaoView.flow = job;
                renderSolicitacao(solicitacaoView);
              }
              return;
            }
            if (job && job.status === 'error') { return; }
            if (attempts < 40) {
              setTimeout(poll, 200);
              return;
            }
            cleanupDsJob(spec.id);
          })
          .catch(function () {
            if (token !== flowToken) {
              cleanupDsJob(spec.id);
              return;
            }
            if (attempts < 40) {
              setTimeout(poll, 200);
              return;
            }
            cleanupDsJob(spec.id);
          });
      }
      poll();
    })
    .catch(function () {
      if (token !== flowToken) {
        cleanupDsJob(spec.id);
        return;
      }
      if (flowCacheKey === key) { flowCacheKey = ''; }
      cleanupDsJob(spec.id);
    });
}

function historyKey(result) {
  var meta = (result && result.process) || {};
  return [
    result && result.numProcess ? String(result.numProcess) : '',
    meta.processId ? String(meta.processId) : '',
    meta.version != null ? String(meta.version) : '',
    meta.currentMovto != null ? String(meta.currentMovto) : ''
  ].join('|');
}

function buildHistoryStartExpr(spec) {
  return [
    '(function () {',
    PAGE_HELPERS,
    '  var spec = ' + JSON.stringify(spec) + ';',
    '  function plainScalar(v) {',
    '    if (v == null || typeof v === "function") { return null; }',
    '    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") { return v; }',
    '    if (typeof v === "object" && typeof v.getTime === "function") {',
    '      try {',
    '        var t = v.getTime();',
    '        if (typeof t === "number" && !isNaN(t)) { return t; }',
    '      } catch (e) {}',
    '    }',
    '    return null;',
    '  }',
    '  function plainRow(src, columns) {',
    '    var out = {};',
    '    function put(key, val) {',
    '      if (!key || Object.prototype.hasOwnProperty.call(out, key)) { return; }',
    '      var scalar = plainScalar(val);',
    '      if (scalar != null) { out[key] = scalar; }',
    '    }',
    '    if (Array.isArray(src)) {',
    '      var cols = columns || [];',
    '      for (var i = 0; i < cols.length && i < src.length; i++) { put(cols[i], src[i]); }',
    '      return out;',
    '    }',
    '    if (!src || typeof src !== "object") { return out; }',
    '    var seen = {};',
    '    var keys = [];',
    '    function addKey(key) {',
    '      if (!key || seen[key]) { return; }',
    '      seen[key] = true;',
    '      keys.push(key);',
    '    }',
    '    var cols2 = columns || [];',
    '    for (var c = 0; c < cols2.length; c++) { addKey(cols2[c]); }',
    '    for (var k in src) {',
    '      if (Object.prototype.hasOwnProperty.call(src, k)) { addKey(k); }',
    '    }',
    '    for (var j = 0; j < keys.length; j++) {',
    '      var key = keys[j];',
    '      var val;',
    '      try { val = src[key]; } catch (e1) { continue; }',
    '      if (val && typeof val === "object" && typeof val.getTime !== "function" && !Array.isArray(val)) {',
    '        for (var k2 in val) {',
    '          if (!Object.prototype.hasOwnProperty.call(val, k2)) { continue; }',
    '          var child;',
    '          try { child = val[k2]; } catch (e2) { continue; }',
    '          put(key + "." + k2, child);',
    '        }',
    '      } else {',
    '        put(key, val);',
    '      }',
    '    }',
    '    return out;',
    '  }',
    '  function isDataset(data) {',
    '    if (!data) { return false; }',
    '    var content = data;',
    '    if (data.content && (data.content.values || data.content.columns)) { content = data.content; }',
    '    return !!(content && (Array.isArray(content.values) || Array.isArray(content.columns)));',
    '  }',
    '  function plainRows(data) {',
    '    if (!isDataset(data)) { return []; }',
    '    var content = data;',
    '    if (data.content && (data.content.values || data.content.columns)) { content = data.content; }',
    '    var values = Array.isArray(content.values) ? content.values : [];',
    '    var columns = [];',
    '    if (Array.isArray(content.columns)) {',
    '      for (var c = 0; c < content.columns.length; c++) {',
    '        var col = content.columns[c];',
    '        if (typeof col === "string") { columns.push(col); }',
    '        else if (col && col.name) { columns.push(String(col.name)); }',
    '      }',
    '    }',
    '    var out = [];',
    '    var max = values.length > 200 ? 200 : values.length;',
    '    for (var r = 0; r < max; r++) { out.push(plainRow(values[r], columns)); }',
    '    return out;',
    '  }',
    '  var wins = collectWindows(window, [], 0);',
    '  var dsWin = null;',
    '  for (var i = 0; i < wins.length; i++) {',
    '    try { if (wins[i].DatasetFactory && typeof wins[i].DatasetFactory.getDataset === "function") { dsWin = wins[i]; break; } } catch (e) {}',
    '  }',
    '  if (!dsWin) { return { ok: false, message: "DatasetFactory indisponível." }; }',
    '  var jobs = dsWin.__FLUIG_DEBUG_DS__ || (dsWin.__FLUIG_DEBUG_DS__ = {});',
    '  jobs[spec.id] = { status: "pending" };',
    '  var DF = dsWin.DatasetFactory, CT = dsWin.ConstraintType;',
    '  var needStates = !!(spec.processId && spec.version);',
    '  var got = {};',
    '  var bagFail = {};',
    '  var bag = { history: [], tasks: [], states: [] };',
    '  var finished = false;',
    '  function finish() {',
    '    if (finished) { return; }',
    '    finished = true;',
    '    if (!Object.prototype.hasOwnProperty.call(jobs, spec.id)) { return; }',
    '    if (bagFail.history) { jobs[spec.id] = { status: "error" }; return; }',
    '    jobs[spec.id] = { status: "ok", history: bag.history || [], tasks: bag.tasks || [], states: bag.states || [] };',
    '  }',
    '  function done(key, rows, failed) {',
    '    if (finished || got[key]) { return; }',
    '    got[key] = true;',
    '    bag[key] = rows || [];',
    '    if (failed) { bagFail[key] = true; }',
    '    if (key === "history" && failed) { finish(); return; }',
    '    if (got.history && got.tasks && got.states) { finish(); }',
    '  }',
    '  if (!needStates) { got.states = true; bag.states = []; }',
    '  function query(name, constraints, key) {',
    '    if (finished) { return; }',
    '    var syncTaken = false;',
    '    try {',
    '      var ret = DF.getDataset(name, null, constraints, null, {',
    '        success: function (data) { if (!syncTaken) { done(key, plainRows(data), false); } },',
    '        error: function () { if (!syncTaken) { done(key, [], true); } }',
    '      });',
    '      var syncRows = plainRows(ret);',
    '      if (syncRows.length) { syncTaken = true; done(key, syncRows, false); }',
    '    } catch (e) {',
    '      try {',
    '        var ret2 = DF.getDataset(name, null, constraints, null);',
    '        if (isDataset(ret2)) { done(key, plainRows(ret2), false); }',
    '        else { done(key, [], true); }',
    '      } catch (e2) { done(key, [], true); }',
    '    }',
    '  }',
    '  function must(field, value) {',
    '    return DF.createConstraint(field, String(value), String(value), CT.MUST);',
    '  }',
    '  function cap() {',
    '    return DF.createConstraint("sqlLimit", "200", "200", CT.MUST);',
    '  }',
    '  query("processHistory", [must("processHistoryPK.processInstanceId", spec.numProcess), cap()], "history");',
    '  query("processTask", [must("processTaskPK.processInstanceId", spec.numProcess), cap()], "tasks");',
    '  if (needStates) {',
    '    query("processState", [must("processStatePK.processId", spec.processId), must("processStatePK.version", spec.version), cap()], "states");',
    '  }',
    '  setTimeout(function () {',
    '    if (!got.history) { done("history", [], true); }',
    '    if (!got.tasks) { done("tasks", [], true); }',
    '    if (!got.states) { done("states", [], true); }',
    '  }, 7000);',
    '  return { ok: true, id: spec.id };',
    '})()'
  ].join('\n');
}

function applyHistory(key, token, history) {
  if (token !== historyToken) { return; }
  historyCacheKey = key;
  historyCache = history;
  if (solicitacaoView && historyKey(solicitacaoView) === key) {
    solicitacaoView.history = history;
    renderSolicitacao(solicitacaoView);
  }
}

function startHistoryLoad(result) {
  if (!result || !result.ok || result.isNew || !result.numProcess) { return; }
  var key = historyKey(result);
  if (historyCache && historyCacheKey === key) {
    result.history = historyCache;
    renderSolicitacao(result);
    return;
  }
  if (historyCacheKey === key) { return; }
  historyCacheKey = key;
  historyCache = null;
  var token = ++historyToken;
  var meta = result.process || {};
  var spec = {
    id: 'hist-' + Date.now() + '_' + token,
    numProcess: String(result.numProcess),
    processId: meta.processId ? String(meta.processId) : '',
    version: meta.version != null && String(meta.version) !== '' ? String(meta.version) : ''
  };
  var currentMovto = meta.currentMovto != null ? String(meta.currentMovto) : '';
  evalInPage(buildHistoryStartExpr(spec), { track: true })
    .then(function (started) {
      if (token !== historyToken) {
        cleanupDsJob(spec.id);
        return;
      }
      if (!started || !started.ok) {
        cleanupDsJob(spec.id);
        applyHistory(key, token, { ok: false });
        return;
      }
      var attempts = 0;
      function poll() {
        if (token !== historyToken) {
          cleanupDsJob(spec.id);
          return;
        }
        attempts++;
        evalInPage(buildFlowPollExpr(spec.id))
          .then(function (job) {
            if (token !== historyToken) {
              cleanupDsJob(spec.id);
              return;
            }
            if (job && job.status === 'ok') {
              var joined = joinMovimentos(job.history, job.tasks, job.states, currentMovto);
              applyHistory(key, token, {
                ok: true,
                movements: joined.movements,
                truncated: joined.truncated
              });
              return;
            }
            if (job && job.status === 'error') {
              applyHistory(key, token, { ok: false });
              return;
            }
            if (attempts < 40) { setTimeout(poll, 200); return; }
            cleanupDsJob(spec.id);
            applyHistory(key, token, { ok: false });
          })
          .catch(function () {
            if (token !== historyToken) {
              cleanupDsJob(spec.id);
              return;
            }
            if (attempts < 40) { setTimeout(poll, 200); return; }
            cleanupDsJob(spec.id);
            applyHistory(key, token, { ok: false });
          });
      }
      poll();
    })
    .catch(function () {
      if (token !== historyToken) {
        cleanupDsJob(spec.id);
        return;
      }
      cleanupDsJob(spec.id);
      applyHistory(key, token, { ok: false });
    });
}

var solicitacaoRetryTimer = null;
var solicitacaoRetryCount = 0;
var SOLICITACAO_MAX_RETRIES = 25;
var SOLICITACAO_RETRY_MS = 650;

function cancelSolicitacaoRetry() {
  if (solicitacaoRetryTimer) {
    clearTimeout(solicitacaoRetryTimer);
    solicitacaoRetryTimer = null;
  }
}

function scheduleSolicitacaoRetry() {
  if (solicitacaoRetryCount >= SOLICITACAO_MAX_RETRIES) { return false; }
  solicitacaoRetryCount++;
  cancelSolicitacaoRetry();
  solicitacaoRetryTimer = setTimeout(function () {
    solicitacaoRetryTimer = null;
    loadSolicitacao(true);
  }, SOLICITACAO_RETRY_MS);
  return true;
}

function loadSolicitacao(isRetry) {
  var status = document.getElementById('solicitacao-status');
  if (!status) { return; }
  var ctxErr = typeof getPageContextError === 'function' ? getPageContextError() : '';
  if (ctxErr) {
    cancelSolicitacaoRetry();
    status.textContent = '';
    var out = document.getElementById('solicitacao-output');
    if (out) { out.innerHTML = '<div class="ctx-strip ctx-strip-empty"><span>' + esc(ctxErr) + '</span></div>'; }
    return;
  }
  if (isRetry !== true) {
    cancelSolicitacaoRetry();
    solicitacaoRetryCount = 0;
    flowToken++;
    flowCacheKey = '';
    flowCache = null;
    historyToken++;
    historyCacheKey = '';
    historyCache = null;
    status.textContent = 'atualizando';
  }

  evalInPage(buildDocumentIdExpr(), { track: true })
    .then(function (result) {
      // Enquanto a pagina / iframe ainda esta carregando o DatasetFactory,
      // aguarda e tenta novamente sem exibir erro prematuro.
      if (!result || (!result.ok && (result.stage === 'dataset' || result.stage === 'query'))) {
        if (scheduleSolicitacaoRetry()) {
          status.textContent = 'atualizando';
          return;
        }
      }

      solicitacaoView = result;
      renderSolicitacao(result);
      if (typeof noteFormMetaFromProcess === 'function') { noteFormMetaFromProcess(); }
      if (result && result.ok) {
        startFlowLoad(result);
        startHistoryLoad(result);
      }

      // Se o documentId ja resolveu mas os metadados do ECM.workflowView
      // (formDescription / sequence) ainda nao chegaram via AJAX, faz mais
      // algumas tentativas silenciosas para preencher o cabeçalho completo.
      // Em solicitacoes nao iniciadas (isNew), evita loops desnecessarios quando
      // formDescription for nula e processId/processDescription ja foram obtidos.
      var shouldRetryFormDesc = !(result && result.ok && result.isNew) && !(result && result.workflowView && result.workflowView.formDescription);
      var shouldRetryNewProc = result && result.ok && result.isNew && (!result.process || !result.process.processId || !result.process.processDescription);

      if (result && result.ok && (shouldRetryFormDesc || shouldRetryNewProc)) {
        scheduleSolicitacaoRetry();
      } else {
        cancelSolicitacaoRetry();
      }
    })
    .catch(function (exceptionInfo) {
      if (scheduleSolicitacaoRetry()) {
        status.textContent = 'atualizando';
        return;
      }
      status.textContent = 'erro';
      var errText = typeof formatErr === 'function' ? formatErr(exceptionInfo) : JSON.stringify(exceptionInfo);
      showSolicitacaoInlineError('Erro ao resolver: ' + errText);
    });
}

var solicitacaoOutputEl = document.getElementById('solicitacao-output');
if (solicitacaoOutputEl) {
  solicitacaoOutputEl.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-goto-tab]');
    if (!btn) { return; }
    var name = btn.getAttribute('data-goto-tab');
    if (typeof switchTab === 'function') { switchTab(name); }
    if (name === 'formulario') {
      var rf = document.getElementById('read-field');
      if (rf) { rf.focus(); }
    }
  });
}
