// js/dump.js — Aba Dump: dump de todos os campos
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// --- Hook de console (opt-in): envolve console.* num ring buffer por frame,
// sem perder o comportamento original. Idempotente (guarda __FLUIG_DEBUG_HOOK__).
// Instalado em window + iframes de mesma origem quando o usuario marca a opcao.
var LOG_HOOK_EXPR = [
  '(function () {',
  '  function collectWindows(win, acc, depth) {',
  '    if (!win || acc.indexOf(win) >= 0) { return acc; }',
  '    acc.push(win);',
  '    if (depth > 5) { return acc; }',
  '    try {',
  '      var frames = win.frames;',
  '      if (frames && typeof frames.length === "number") {',
  '        for (var i = 0; i < frames.length; i++) {',
  '          try { var f = frames[i]; if (f) { void f.document; collectWindows(f, acc, depth + 1); } } catch (e) {}',
  '        }',
  '      }',
  '    } catch (e) {}',
  '    return acc;',
  '  }',
  '  var wins = collectWindows(window, [], 0);',
  '  var MAX = 300;',
  '  var installed = 0;',
  '  for (var i = 0; i < wins.length; i++) {',
  '    (function (w) {',
  '      try {',
  '        if (w.__FLUIG_DEBUG_HOOK__) { return; }',
  '        var buf = w.__FLUIG_DEBUG_LOGS__ = (w.__FLUIG_DEBUG_LOGS__ || []);',
  '        var push = function (level, msg) { try { buf.push({ level: level, msg: msg }); if (buf.length > MAX) { buf.shift(); } } catch (e) {} };',
  '        var serialize = function (args) {',
  '          var parts = [];',
  '          for (var k = 0; k < args.length; k++) {',
  '            var a = args[k];',
  '            try { parts.push(typeof a === "string" ? a : JSON.stringify(a)); }',
  '            catch (e) { try { parts.push(String(a)); } catch (e2) { parts.push("[unserializable]"); } }',
  '          }',
  '          return parts.join(" ");',
  '        };',
  '        var levels = ["log", "info", "warn", "error", "debug"];',
  '        for (var j = 0; j < levels.length; j++) {',
  '          (function (level) {',
  '            try {',
  '              var orig = w.console && w.console[level];',
  '              if (typeof orig !== "function") { return; }',
  '              w.console[level] = function () { push(level, serialize(arguments)); try { return orig.apply(this, arguments); } catch (e) {} };',
  '            } catch (e) {}',
  '          })(levels[j]);',
  '        }',
  '        try { w.addEventListener("error", function (ev) { push("error", "[onerror] " + (ev && ev.message ? ev.message : "")); }); } catch (e) {}',
  '        try { w.addEventListener("unhandledrejection", function (ev) { push("error", "[unhandledrejection] " + (ev ? String(ev.reason) : "")); }); } catch (e) {}',
  '        w.__FLUIG_DEBUG_HOOK__ = true;',
  '        installed++;',
  '      } catch (e) {}',
  '    })(wins[i]);',
  '  }',
  '  return { installed: installed, frames: wins.length };',
  '})()'
].join('\n');

function installConsoleLogHook() {
  if (typeof isFluigPage === 'function' && !isFluigPage()) { return Promise.resolve(null); }
  if (typeof document !== 'undefined') {
    var opt = document.getElementById('dump-opt-logs');
    if (opt && !opt.checked) { return Promise.resolve(null); }
  }
  return evalInPage(LOG_HOOK_EXPR).catch(function () { return null; });
}

// ---------------------------------------------------------------------------
// Dump de todos os campos (CU-02)
// ---------------------------------------------------------------------------

// Varre todos os input/select/textarea de window + iframes e devolve uma lista
// crua de entradas. A estruturacao (fields/tables) e feita no painel, em JS
// normal, mais facil de manter que uma expressao gigante.
function buildDumpExpr() {
  return [
    '(function () {',
    PAGE_HELPERS,
    '  var wins = collectWindows(window, [], 0);',
    '  var entries = [];',
    '  var logs = [];',
    '  var perFrame = [];',
    '',
    '  for (var i = 0; i < wins.length; i++) {',
    '    var w = wins[i];',
    '    var doc;',
    '    try { doc = w.document; } catch (e) { continue; }',
    '    var jq = null;',
    '    try { jq = w.jQuery || w.$ || null; } catch (e) {}',
    '    var nodes;',
    '    try { nodes = doc.querySelectorAll("input, select, textarea, span[name]"); } catch (e) { continue; }',
    '    var url = null;',
    '    try { url = String(w.location.href); } catch (e) {}',
    '    var count = 0;',
    '',
    '    // Logs capturados pelo hook opt-in (installConsoleLogHook) neste frame.',
    '    try {',
    '      var flogs = w.__FLUIG_DEBUG_LOGS__ || null;',
    '      if (flogs) {',
    '        for (var m = 0; m < flogs.length; m++) {',
    '          logs.push({ frame: (w === window ? "top" : "iframe"), level: flogs[m].level, msg: flogs[m].msg });',
    '        }',
    '      }',
    '    } catch (e) {}',
    '',
    '    var seenRadios = Object.create(null);',
    '    for (var j = 0; j < nodes.length; j++) {',
    '      var node = nodes[j];',
    '      var nm = node.getAttribute("name");',
    '      var id = node.id || null;',
    '      var raw = nm || id;',
    '      if (!raw) { continue; }',
    '      var type = controlType(node);',
    '      if (type === "button" || type === "submit" || type === "reset" || type === "image") { continue; }',
    '      if (type === "radio" && nm) {',
    '        if (seenRadios[nm]) { continue; }',
    '        seenRadios[nm] = true;',
    '      }',
    '',
    '      var value = readValue(node, jq);',
    '      if (value == null) { value = ""; }',
    '',
    '      var childMatch = String(raw).match(/___(\\d+)$/);',
    '      var table = null;',
    '      try {',
    '        var t = node.closest ? (node.closest("table[tablename]") || node.closest("table[id]")) : null;',
    '        if (t) { table = t.getAttribute("tablename") || t.id || null; }',
    '      } catch (e) {}',
    '      var disabled = /^_/.test(String(nm || "")) || /^_/.test(String(id || "")) || !!node.disabled;',
    '      var readOnly = !!node.readOnly;',
    '',
    '      entries.push({',
    '        raw: raw,',
    '        name: logical(raw),',
    '        value: String(value),',
    '        disabled: disabled,',
    '        readOnly: readOnly,',
    '        child: childMatch ? childMatch[1] : null,',
    '        table: table,',
    '        type: type,',
    '        frame: (w === window ? "top" : "iframe")',
    '      });',
    '      count++;',
    '    }',
    '    perFrame.push({ url: url, count: count });',
    '  }',
    '',
    '  var best = null;',
    '  for (var k = 0; k < perFrame.length; k++) { if (!best || perFrame[k].count > best.count) { best = perFrame[k]; } }',
    '',
    '  var wfInfo = null;',
    '  for (var wIdx = 0; wIdx < wins.length; wIdx++) {',
    '    var wv = null;',
    '    try {',
    '      if (wins[wIdx].ECM && wins[wIdx].ECM.workflowView) { wv = wins[wIdx].ECM.workflowView; }',
    '      else if (wins[wIdx].parent && wins[wIdx].parent.ECM && wins[wIdx].parent.ECM.workflowView) { wv = wins[wIdx].parent.ECM.workflowView; }',
    '      else if (wins[wIdx].top && wins[wIdx].top.ECM && wins[wIdx].top.ECM.workflowView) { wv = wins[wIdx].top.ECM.workflowView; }',
    '    } catch (e) {}',
    '    if (wv) {',
    '      wfInfo = {',
    '        formDescription: wv.formDescription ? String(wv.formDescription).trim() : null,',
    '        formVersion: wv.formVersion ? String(wv.formVersion).trim() : null,',
    '        sequence: wv.sequence ? String(wv.sequence).trim() : null,',
    '        currentStateDescription: wv.currentStateDescription ? String(wv.currentStateDescription).trim() : null',
    '      };',
    '      break;',
    '    }',
    '  }',
    '',
    '  return { entries: entries, logs: logs, capturedFrom: best ? best.url : null, framesScanned: wins.length, workflowView: wfInfo };',
    '})()'
  ].join('\n');
}

function addField(fields, name, value) {
  if (!hasOwn(fields, name)) { setOwn(fields, name, value); return; }
  var cur = fields[name];
  if (Array.isArray(cur)) {
    if (cur.indexOf(value) < 0) { cur.push(value); }
  } else if (cur !== value) {
    setOwn(fields, name, [cur, value]);
  }
}

function structureDump(result) {
  var fields = Object.create(null);
  var tablesTmp = Object.create(null); // tabela -> { N -> { campo: valor } }
  var ungrouped = Object.create(null); // campo filho sem tablename identificavel -> valor
  var disabled = Object.create(null);

  (result.entries || []).forEach(function (e) {
    if (e.disabled) { setOwn(disabled, e.name, true); }

    if (e.child != null) {
      if (e.table) {
        if (!hasOwn(tablesTmp, e.table)) { setOwn(tablesTmp, e.table, Object.create(null)); }
        var tblMap = tablesTmp[e.table];
        if (!hasOwn(tblMap, e.child)) { setOwn(tblMap, e.child, Object.create(null)); }
        setOwn(tblMap[e.child], e.name, e.value);
      } else {
        setOwn(ungrouped, e.raw, e.value);
      }
    } else {
      addField(fields, e.name, e.value);
    }
  });

  var tables = Object.create(null);
  Object.keys(tablesTmp).forEach(function (t) {
    var rowsMap = tablesTmp[t];
    var ns = Object.keys(rowsMap).map(Number).sort(function (a, b) { return a - b; });
    setOwn(tables, t, ns.map(function (n) { return rowsMap[n]; }));
  });

  var logs = result.logs || [];

  var out = {
    meta: {
      capturedFrom: result.capturedFrom || null,
      framesScanned: result.framesScanned,
      workflow: result.workflowView || undefined,
      fieldCount: Object.keys(fields).length,
      tableCount: Object.keys(tables).length,
      logCount: logs.length,
      disabled: Object.keys(disabled)
    },
    fields: fields
  };
  if (Object.keys(tables).length) { out.tables = tables; }
  if (Object.keys(ungrouped).length) { out.childFieldsSemTabela = ungrouped; }
  if (logs.length) { out.logs = logs; }
  return out;
}

// Contexto da sessao lido da pagina (usuario/tenant do WCMAPI). Tudo defensivo:
// propriedade ausente simplesmente nao aparece no JSON.
function buildContextExpr() {
  return [
    '(function () {',
    PAGE_HELPERS,
    '  var wins = collectWindows(window, [], 0);',
    '  var ctx = { pageUrl: null, userAgent: null, user: null, tenant: null, locale: null };',
    '  try { ctx.pageUrl = String(window.location.href); } catch (e) {}',
    '  try { ctx.userAgent = String(navigator.userAgent); } catch (e) {}',
    '  for (var i = 0; i < wins.length; i++) {',
    '    var w = wins[i];',
    '    var api = null;',
    '    try { api = w.WCMAPI || null; } catch (e) {}',
    '    if (!api) { continue; }',
    '    try {',
    '      ctx.user = { code: api.userCode || null, login: api.userLogin || null };',
    '      ctx.tenant = api.tenantCode || api.organizationId || null;',
    '      ctx.locale = api.locale || null;',
    '    } catch (e) {}',
    '    break;',
    '  }',
    '  return ctx;',
    '})()'
  ].join('\n');
}

// Opcoes escolhidas nos checkboxes da aba Dump.
function readDumpOptions() {
  function on(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  return {
    fields: on('dump-opt-fields'),
    logs: on('dump-opt-logs'),
    context: on('dump-opt-context'),
    datasets: on('dump-opt-datasets'),
    rest: on('dump-opt-rest'),
    responses: on('dump-opt-responses'),
    noise: on('dump-opt-noise'),
    compact: on('dump-opt-compact'),
    mask: on('dump-opt-mask')
  };
}

// Numero da solicitacao/documentId + usuario. Falhas nao derrubam o dump.
function loadDumpContext() {
  return Promise.all([
    evalInPage(buildContextExpr()).catch(function () { return null; }),
    evalInPage(buildDocumentIdExpr(), { track: true }).catch(function () { return null; })
  ]).then(function (r) {
    var ctx = r[0] || {};
    var d = r[1];
    if (d && (d.numProcess || d.isNew)) {
      var pMeta = d.process || {};
      ctx.process = {
        numProcess: d.numProcess || 'Não iniciada',
        isNew: !!d.isNew,
        status: d.status || pMeta.status || (d.isNew ? 'Não iniciada' : null),
        processId: d.processId || pMeta.processId || null,
        processDescription: d.processDescription || pMeta.processDescription || null,
        version: d.version != null ? d.version : (pMeta.version != null ? pMeta.version : null)
      };
      if (d.ok) {
        ctx.process.documentId = d.documentId;
        ctx.process.cardIndexDocumentId = d.cardIndexDocumentId;
      } else {
        // Sem isso o documentId some do dump sem explicacao.
        ctx.process.documentIdError = { stage: d.stage || null, message: d.message || null };
      }
    } else if (d && d.message) {
      ctx.process = { documentIdError: { stage: d.stage || null, message: d.message } };
    }
    return ctx;
  });
}

// Modo compacto: tira campos vazios e linhas de tabela sem nenhum valor e
// trunca textos muito longos (RAT, JSON de payload/response...), que dominam o
// tamanho do dump e quase nunca ajudam o diagnostico. Atualiza as contagens do
// meta para refletirem o que de fato ficou no JSON.
var COMPACT_TEXT_MAX = 600;

function compactDump(out) {
  var omittedEmpty = 0, truncatedTexts = 0;
  function isEmpty(v) { return v === '' || v == null || (Array.isArray(v) && v.every(isEmpty)); }
  function cut(v) {
    if (typeof v === 'string' && v.length > COMPACT_TEXT_MAX) {
      truncatedTexts++;
      return v.slice(0, COMPACT_TEXT_MAX) + '… [+' + (v.length - COMPACT_TEXT_MAX) + ' chars]';
    }
    return Array.isArray(v) ? v.map(cut) : v;
  }
  Object.keys(out.fields || {}).forEach(function (k) {
    if (isEmpty(out.fields[k])) { delete out.fields[k]; omittedEmpty++; }
    else { setOwn(out.fields, k, cut(out.fields[k])); }
  });
  Object.keys(out.tables || {}).forEach(function (t) {
    setOwn(out.tables, t, out.tables[t].map(function (row) {
      var r = Object.create(null);
      Object.keys(row).forEach(function (k) {
        if (isEmpty(row[k])) { omittedEmpty++; } else { setOwn(r, k, cut(row[k])); }
      });
      return r;
    }).filter(function (row) { return Object.keys(row).length > 0; }));
  });
  out.meta.fieldCount = Object.keys(out.fields || {}).length;
  out.meta.compact = { omittedEmpty: omittedEmpty, truncatedTexts: truncatedTexts, textMaxChars: COMPACT_TEXT_MAX };
}

// Monta o JSON final conforme as secoes escolhidas.
function buildDumpOutput(result, ctx, net, opts) {
  var out = structureDump(result);
  if (!opts.fields) {
    delete out.fields; delete out.tables; delete out.childFieldsSemTabela;
  } else if (opts.compact) {
    compactDump(out);
  }
  if (!opts.logs) { delete out.logs; }
  if (opts.context && ctx) { out.context = ctx; }
  if (net) {
    var network = {};
    if (opts.datasets) { network.datasets = net.datasets; }
    if (opts.rest) { network.rest = net.rest; }
    if (net.truncated) { network.omittedOlderCalls = net.truncated; }
    out.network = network;
    var all = (net.datasets || []).concat(net.rest || []);
    out.meta.network = {
      datasets: (net.datasets || []).length,
      rest: (net.rest || []).length,
      failed: all.filter(function (c) { return c.failed; }).length,
      includesResponses: !!opts.responses,
      panelCallsIgnored: net.panelCallsIgnored || 0,
      portalNoiseIgnored: net.portalNoiseIgnored || 0
    };
  }
  return opts.mask ? maskDump(out) : out;
}

function syncDumpCopyBtn() {
  var ta = document.getElementById('dump-json');
  var btn = document.getElementById('btn-copy-dump');
  if (btn) {
    btn.disabled = !(ta && ta.value);
  }
}

function dumpSetBusy(busy) {
  var btn = document.getElementById('btn-dump');
  if (typeof setButtonBusy === 'function') {
    setButtonBusy(btn, busy, 'Gerando…');
  } else if (btn) {
    btn.disabled = !!busy;
  }
}

function dumpFields() {
  var status = document.getElementById('dump-status');
  var ctxErr = typeof getPageContextError === 'function' ? getPageContextError() : '';
  if (ctxErr) {
    if (status) { status.innerHTML = '<span class="muted">' + esc(ctxErr) + '</span>'; }
    return;
  }
  var dumpBtn = document.getElementById('btn-dump');
  if (dumpBtn && dumpBtn.disabled) { return; }
  var opts = readDumpOptions();
  status.textContent = 'Coletando…';
  document.getElementById('dump-json').value = '';
  syncDumpCopyBtn();
  dumpSetBusy(true);

  // A rede e lida ANTES das chamadas do proprio painel (contexto/documentId),
  // para que elas nao poluam o dump.
  var netP = (opts.datasets || opts.rest) ? collectNetwork(opts) : Promise.resolve(null);

  netP.then(function (net) {
    var ctxP = opts.context ? loadDumpContext() : Promise.resolve(null);
    return Promise.all([evalInPage(buildDumpExpr()), ctxP]).then(function (r) {
      var result = r[0];
      if (!result) {
        dumpSetBusy(false);
        status.innerHTML = '<span class="err">Sem retorno da página.</span>';
        return;
      }
      var out = buildDumpOutput(result, r[1], net, opts);
      var json = JSON.stringify(out, null, 2);
      document.getElementById('dump-json').value = json;
      syncDumpCopyBtn();
      dumpSetBusy(false);
      var parts = [];
      if (opts.fields) { parts.push(out.meta.fieldCount + ' campo(s), ' + out.meta.tableCount + ' tabela(s)'); }
      if (out.meta.network) {
        parts.push(out.meta.network.datasets + ' dataset(s), ' + out.meta.network.rest + ' REST' +
          (out.meta.network.failed ? ' (' + out.meta.network.failed + ' com erro)' : ''));
      }
      if (opts.logs) { parts.push(out.meta.logCount + ' log(s)'); }
      if (opts.mask) { parts.push(out.meta.masked + ' mascarado(s)'); }
      parts.push((json.length / 1024).toFixed(1) + ' KB (~' + Math.ceil(json.length / 4) + ' tokens)');
      status.innerHTML = '<span class="ok">' + esc(parts.join(' · ')) + '</span>';
    });
  }).catch(function (exceptionInfo) {
    dumpSetBusy(false);
    var msg;
    if (typeof formatErr === 'function') {
      msg = formatErr(exceptionInfo);
    } else {
      try { msg = (exceptionInfo && (exceptionInfo.message || exceptionInfo.description)) || JSON.stringify(exceptionInfo) || String(exceptionInfo); }
      catch (e) { msg = String(exceptionInfo); }
    }
    status.innerHTML = '<span class="err">Erro ao coletar: ' + esc(msg) + '</span>';
  });
}

function copyDump() {
  var ta = document.getElementById('dump-json');
  var status = document.getElementById('dump-status');
  if (!ta.value) {
    status.innerHTML = '<span class="muted">Gere o dump antes de copiar.</span>';
    return;
  }
  ta.focus();
  ta.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  if (ok) {
    status.innerHTML = '<span class="ok">JSON copiado para a área de transferência.</span>';
  } else if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(ta.value)
      .then(function () { status.innerHTML = '<span class="ok">JSON copiado.</span>'; })
      .catch(function () { status.innerHTML = '<span class="muted">Selecione o texto e use Ctrl+C.</span>'; });
  } else {
    status.innerHTML = '<span class="muted">Selecione o texto e use Ctrl+C.</span>';
  }
}
