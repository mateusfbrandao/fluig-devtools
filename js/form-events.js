// js/form-events.js — Eventos de formulário vistos depois que o painel abriu
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.
//
// A mesma expressão é carregada por devtools.html e instalada em devtools.js,
// antes do painel existir. Ler a lista roda a expressão de novo: se a função
// surgir ou for substituída depois, o wrapper novo entra e a contagem fica.
// O painel não chama displayFields, enableFields, inputFields, validateForm
// nem beforeSendValidate. Ao carregar a lista, lê o catálogo do formulário
// (getCustomizationEvents, sessão da página, usuário e senha vazios).
// A lista mostra sempre os cinco nomes, como presente ou ausente. presente
// se o nome está no catálogo ou se a função existe no cliente. Se a função
// rodou depois que o painel abriu, a linha também traz frame, contagem, hora
// e erro. O fonte do evento não aparece e não há varredura de scripts.

var FORM_EVENT_NAMES = [
  'displayFields',
  'enableFields',
  'inputFields',
  'validateForm',
  'beforeSendValidate'
];

var FORM_EVENT_CORE_HELPERS = [
  '  var NAMES = ' + JSON.stringify(FORM_EVENT_NAMES) + ';',
  '  function collectWindows(win, acc, depth) {',
  '    if (!win || acc.indexOf(win) >= 0) { return acc; }',
  '    acc.push(win);',
  '    if (depth > 5) { return acc; }',
  '    try {',
  '      var frames = win.frames;',
  '      if (frames && typeof frames.length === "number") {',
  '        for (var i = 0; i < frames.length; i++) {',
  '          try { var f = frames[i]; if (f) { void f.document; collectWindows(f, acc, depth + 1); } }',
  '          catch (e) {}',
  '        }',
  '      }',
  '    } catch (e) {}',
  '    try {',
  '      var doc = win.document;',
  '      if (doc && doc.querySelectorAll) {',
  '        var iframes = doc.querySelectorAll("iframe, frame");',
  '        for (var j = 0; j < iframes.length; j++) {',
  '          try { var cw = iframes[j].contentWindow; if (cw) { void cw.document; collectWindows(cw, acc, depth + 1); } }',
  '          catch (e2) {}',
  '        }',
  '      }',
  '    } catch (e3) {}',
  '    return acc;',
  '  }',
  '  function errText(e) {',
  '    var s = "";',
  '    try { s = (e && e.message) ? String(e.message) : String(e); }',
  '    catch (e2) { s = "erro"; }',
  '    s = s.replace(/\\s+/g, " ").replace(/^\\s+|\\s+$/g, "");',
  '    if (s.length > 180) { s = s.slice(0, 179) + "\\u2026"; }',
  '    return s;',
  '  }',
  '  function frameLabel(win, index) {',
  '    if (index === 0) { return "topo"; }',
  '    var leaf = "";',
  '    try {',
  '      var path = String(win.location && win.location.pathname || "");',
  '      var cut = path.split("/");',
  '      leaf = cut.length ? cut[cut.length - 1] : "";',
  '      if (leaf.length > 48) { leaf = leaf.slice(0, 48); }',
  '    } catch (e) {}',
  '    if (!leaf || leaf === "blank") { return "iframe " + index; }',
  '    return "iframe " + leaf;',
  '  }',
  '  function isWrapped(fn) {',
  '    try { return !!(fn && fn.__FLUIG_FORM_EVENT__); } catch (e) { return false; }',
  '  }',
  '  function markWrapped(fn) {',
  '    try {',
  '      Object.defineProperty(fn, "__FLUIG_FORM_EVENT__", { value: true });',
  '      return true;',
  '    } catch (e) {}',
  '    try { fn.__FLUIG_FORM_EVENT__ = true; return !!fn.__FLUIG_FORM_EVENT__; }',
  '    catch (e2) { return false; }',
  '  }',
  '  function slotFor(win, name) {',
  '    var store;',
  '    try {',
  '      store = win.__FLUIG_FORM_EVENTS__;',
  '      if (!store || typeof store !== "object") { store = win.__FLUIG_FORM_EVENTS__ = Object.create(null); }',
  '    } catch (e) { return null; }',
  '    var slot = store[name];',
  '    if (!slot || typeof slot !== "object" || typeof slot.count !== "number") {',
  '      slot = store[name] = { count: 0, lastAt: 0, lastError: "" };',
  '    }',
  '    return slot;',
  '  }',
  '  function watch(win, name) {',
  '    var current;',
  '    try { current = win[name]; } catch (e) { return false; }',
  '    if (typeof current !== "function") { return false; }',
  '    var slot = slotFor(win, name);',
  '    if (!slot) { return false; }',
  '    if (isWrapped(current)) { return false; }',
  '    var orig = current;',
  '    function wrapped() {',
  '      var thrown = false;',
  '      var error = null;',
  '      var result;',
  '      try { result = orig.apply(this, arguments); }',
  '      catch (e) { thrown = true; error = e; }',
  '      try {',
  '        slot.count += 1;',
  '        slot.lastAt = Date.now();',
  '        slot.lastError = thrown ? errText(error) : "";',
  '      } catch (e2) {}',
  '      if (thrown) { throw error; }',
  '      return result;',
  '    }',
  '    if (!markWrapped(wrapped)) { return false; }',
  '    try { win[name] = wrapped; return true; }',
  '    catch (e3) { return false; }',
  '  }',
  '  function installWatches(wins) {',
  '    var installed = 0;',
  '    for (var w = 0; w < wins.length; w++) {',
  '      for (var n = 0; n < NAMES.length; n++) {',
  '        try { if (watch(wins[w], NAMES[n])) { installed++; } } catch (e) {}',
  '      }',
  '    }',
  '    return installed;',
  '  }',
  '  function collectEvents(wins) {',
  '    var events = [];',
  '    for (var e = 0; e < NAMES.length; e++) {',
  '      var name = NAMES[e];',
  '      var hits = [];',
  '      for (var h = 0; h < wins.length; h++) {',
  '        var fn;',
  '        try { fn = wins[h][name]; } catch (e4) { continue; }',
  '        if (typeof fn !== "function") { continue; }',
  '        var stat = null;',
  '        try { stat = wins[h].__FLUIG_FORM_EVENTS__ && wins[h].__FLUIG_FORM_EVENTS__[name]; } catch (e5) {}',
  '        var count = 0;',
  '        var lastAt = 0;',
  '        var lastError = "";',
  '        if (stat && typeof stat === "object") {',
  '          count = typeof stat.count === "number" ? stat.count : 0;',
  '          lastAt = typeof stat.lastAt === "number" ? stat.lastAt : 0;',
  '          lastError = stat.lastError ? String(stat.lastError) : "";',
  '        }',
  '        hits.push({ frame: frameLabel(wins[h], h), frameIndex: h, count: count, lastAt: lastAt, lastError: lastError });',
  '      }',
  '      events.push({ name: name, hits: hits });',
  '    }',
  '    return events;',
  '  }'
].join('\n');

var FORM_EVENT_HOOK_EXPR = [
  '(function () {',
  FORM_EVENT_CORE_HELPERS,
  '  var wins = collectWindows(window, [], 0);',
  '  var installed = installWatches(wins);',
  '  return { installed: installed, frames: wins.length, events: collectEvents(wins) };',
  '})()'
].join('\n');

function buildFormEventsStartExpr(jobId, opts) {
  var skipCatalog = !!(opts && opts.skipCatalog);
  return [
    '(function () {',
    FORM_EVENT_CORE_HELPERS,
    '  var jobId = ' + JSON.stringify(String(jobId)) + ';',
    '  var skipCatalog = ' + JSON.stringify(skipCatalog) + ';',
    '  var wins = collectWindows(window, [], 0);',
    '  installWatches(wins);',
    '  var jobs = window.__FLUIG_DEBUG_DS__ || (window.__FLUIG_DEBUG_DS__ = {});',
    '  jobs[jobId] = { status: "pending" };',
    '  if (skipCatalog) {',
    '    jobs[jobId] = {',
    '      status: "ok",',
    '      events: collectEvents(wins),',
    '      catalog: null,',
    '      skippedCatalog: true',
    '    };',
    '    return { ok: true, id: jobId };',
    '  }',
    '  var settled = false;',
    '  var safetyTimer = setTimeout(function () {',
    '    if (settled) { return; }',
    '    settled = true;',
    '    try {',
    '      if (jobs && Object.prototype.hasOwnProperty.call(jobs, jobId)) {',
    '        delete jobs[jobId];',
    '        if (Object.keys(jobs).length === 0) {',
    '          try { delete window.__FLUIG_DEBUG_DS__; } catch (e2) { window.__FLUIG_DEBUG_DS__ = undefined; }',
    '        }',
    '      }',
    '    } catch (e) {}',
    '  }, 25000);',
    '  function finish(payload) {',
    '    if (settled) { return; }',
    '    settled = true;',
    '    try { clearTimeout(safetyTimer); } catch (e) {}',
    '    if (!Object.prototype.hasOwnProperty.call(jobs, jobId)) { return; }',
    '    jobs[jobId] = payload;',
    '  }',
    '  function onlyDigits(v) {',
    '    var s = "";',
    '    try {',
    '      if (v == null || typeof v === "function" || typeof v === "object") { return ""; }',
    '      s = String(v).replace(/^\\s+|\\s+$/g, "");',
    '    } catch (e) { return ""; }',
    '    if (!/^\\d+$/.test(s) || s === "0") { return ""; }',
    '    return s;',
    '  }',
    '  function takeDigit(slot, bag, v) {',
    '    if (bag[slot]) { return; }',
    '    var d = onlyDigits(v);',
    '    if (d) { bag[slot] = d; }',
    '  }',
    '  function absorbFormQuery(href, bag) {',
    '    var qs = String(href || "").split("#")[0].split("?").slice(1).join("?");',
    '    if (!qs) { return; }',
    '    var parts = qs.split("&");',
    '    for (var i = 0; i < parts.length; i++) {',
    '      var eq = parts[i].indexOf("=");',
    '      if (eq < 0) { continue; }',
    '      var key, val;',
    '      try {',
    '        key = decodeURIComponent(parts[i].slice(0, eq)).toLowerCase();',
    '        val = decodeURIComponent(parts[i].slice(eq + 1));',
    '      } catch (e) { continue; }',
    '      if (key === "parentdocumentid" || key === "cardindexdocumentid" || key === "formid") {',
    '        takeDigit("formId", bag, val);',
    '      }',
    '    }',
    '  }',
    '  function eventIdsFromXml(xml) {',
    '    var ids = [];',
    '    var seen = Object.create(null);',
    '    var doc = null;',
    '    try { doc = new DOMParser().parseFromString(String(xml || ""), "text/xml"); } catch (e) { doc = null; }',
    '    if (!doc || !doc.getElementsByTagName) { return ids; }',
    '    var nodes;',
    '    try { nodes = doc.getElementsByTagName("*"); } catch (e2) { return ids; }',
    '    for (var i = 0; i < nodes.length; i++) {',
    '      var node = nodes[i];',
    '      var tag = "";',
    '      try { tag = String(node.localName || node.nodeName || "").toLowerCase(); } catch (e3) { continue; }',
    '      if (tag !== "eventid") { continue; }',
    '      var id = "";',
    '      try { id = String(node.textContent || "").replace(/^\\s+|\\s+$/g, ""); } catch (e4) { id = ""; }',
    '      if (!id || seen[id] || id.length > 64 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) { continue; }',
    '      seen[id] = true;',
    '      ids.push(id);',
    '    }',
    '    return ids;',
    '  }',
    '  var catalogError = "";',
    '  async function readFormCatalogAsync(winsList) {',
    '    var bag = { companyId: "", formId: "" };',
    '    for (var w = 0; w < winsList.length; w++) {',
    '      var win = winsList[w];',
    '      try {',
    '        var api = win.WCMAPI;',
    '        if (api) {',
    '          takeDigit("companyId", bag, api.tenantCode);',
    '          if (!bag.companyId) { takeDigit("companyId", bag, api.organizationId); }',
    '        }',
    '      } catch (eApi) {}',
    '      var wv = null;',
    '      try {',
    '        if (win.ECM && win.ECM.workflowView) { wv = win.ECM.workflowView; }',
    '        else if (win.parent && win.parent.ECM && win.parent.ECM.workflowView) { wv = win.parent.ECM.workflowView; }',
    '        else if (win.top && win.top.ECM && win.top.ECM.workflowView) { wv = win.top.ECM.workflowView; }',
    '      } catch (eWv) {}',
    '      if (wv) {',
    '        try { takeDigit("formId", bag, wv.formId); } catch (eF) {}',
    '        try { if (!bag.formId) { takeDigit("formId", bag, wv.cardIndexDocumentId); } } catch (eC) {}',
    '        try { if (!bag.formId) { takeDigit("formId", bag, wv.parentDocumentId); } } catch (eP) {}',
    '      }',
    '      var href = "";',
    '      try { href = String(win.location && win.location.href || ""); } catch (eHref2) {}',
    '      absorbFormQuery(href, bag);',
    '      var docCat;',
    '      try { docCat = win.document; } catch (eDoc2) { docCat = null; }',
    '      if (docCat) {',
    '        var framesCat;',
    '        try { framesCat = docCat.querySelectorAll("iframe, frame"); } catch (eFr) { framesCat = []; }',
    '        for (var f = 0; f < framesCat.length; f++) {',
    '          try { absorbFormQuery(framesCat[f].getAttribute("src") || "", bag); } catch (eSrc2) {}',
    '        }',
    '        var inputs;',
    '        try { inputs = docCat.querySelectorAll("input[name], input[id]"); } catch (eIn) { inputs = []; }',
    '        for (var p = 0; p < inputs.length; p++) {',
    '          var input = inputs[p];',
    '          if (w === 0) {',
    '            var inWidgetInput = false;',
    '            try { inWidgetInput = !!(input.closest && input.closest(".wcm-widget-class, .super-widget, .widget-custom-inside")); } catch (eIw) {}',
    '            if (!inWidgetInput) { continue; }',
    '          }',
    '          var nm = "";',
    '          var val = "";',
    '          try { nm = String(input.getAttribute("name") || input.id || "").toLowerCase(); } catch (eNm) {}',
    '          try { val = input.value; } catch (eVal) {}',
    '          if (nm === "parentdocumentid" || nm === "cardindexdocumentid" || nm === "formid") {',
    '            takeDigit("formId", bag, val);',
    '          }',
    '        }',
    '      }',
    '      if (bag.companyId && bag.formId) { break; }',
    '    }',
    '    if (!bag.companyId || !bag.formId || typeof fetch !== "function") { return null; }',
    '    var xml = "<?xml version=\\"1.0\\" encoding=\\"UTF-8\\"?>" +',
    '      "<soapenv:Envelope xmlns:soapenv=\\"http://schemas.xmlsoap.org/soap/envelope/\\" xmlns:ws=\\"http://ws.dm.ecm.technology.totvs.com/\\">" +',
    '      "<soapenv:Body><ws:getCustomizationEvents><username></username><password></password>" +',
    '      "<companyId>" + bag.companyId + "</companyId><documentId>" + bag.formId + "</documentId>" +',
    '      "</ws:getCustomizationEvents></soapenv:Body></soapenv:Envelope>";',
    '    var ac = typeof AbortController === "function" ? new AbortController() : null;',
    '    var timer = ac ? setTimeout(function () { try { ac.abort(); } catch (e) {} }, 8000) : null;',
    '    try {',
    '      var fetchOpts = {',
    '        method: "POST",',
    '        credentials: "same-origin",',
    '        headers: { "Content-Type": "text/xml; charset=utf-8", "SOAPAction": "getCustomizationEvents" },',
    '        body: xml',
    '      };',
    '      if (ac) { fetchOpts.signal = ac.signal; }',
    '      var resp = await fetch("/webdesk/ECMCardIndexService", fetchOpts);',
    '      if (!resp || !resp.ok) { catalogError = "HTTP " + (resp ? resp.status : "0"); return null; }',
    '      var text = await resp.text();',
    '      return eventIdsFromXml(text);',
    '    } catch (eFetch) {',
    '      catalogError = errText(eFetch);',
    '      return null;',
    '    } finally {',
    '      if (timer != null) { clearTimeout(timer); }',
    '    }',
    '  }',
    '  (async function () {',
    '    try {',
    '      var catalog = await readFormCatalogAsync(wins);',
    '      finish({ status: "ok", events: collectEvents(wins), catalog: catalog, catalogError: catalogError || "" });',
    '    } catch (err) {',
    '      finish({ status: "error", message: errText(err) });',
    '    }',
    '  })();',
    '  return { ok: true, id: jobId };',
    '})()'
  ].join('\n');
}

var formEventsToken = 0;
var formEventsSeq = 0;
var formEventsCatalogCache = { key: null, catalog: null };

function resetFormEventsCache() {
  formEventsToken++;
  formEventsLastSnap = null;
  formEventsCatalogCache = { key: null, catalog: null };
}

function formEventPad(n) {
  n = String(n);
  return n.length < 2 ? '0' + n : n;
}

function formEventWhen(ms) {
  if (!ms) { return ''; }
  var d = new Date(ms);
  if (isNaN(d.getTime())) { return ''; }
  return formEventPad(d.getHours()) + ':' + formEventPad(d.getMinutes()) + ':' + formEventPad(d.getSeconds());
}

function formEventHitText(hit) {
  var n = Number(hit.count) || 0;
  var text = (hit.frame || 'frame') + ' · ' + (n === 1 ? '1 vez' : (n + ' vezes'));
  if (n > 0) {
    var when = formEventWhen(hit.lastAt);
    if (when) { text += ' · última ' + when; }
    if (hit.lastError) { text += ' · erro: ' + hit.lastError; }
  }
  return text;
}

function formEventCatalogNames(snap) {
  var list = snap && snap.catalog;
  if (!Array.isArray(list) || !list.length) { return null; }
  var out = [];
  var seen = Object.create(null);
  for (var i = 0; i < list.length; i++) {
    var name = String(list[i] == null ? '' : list[i]).replace(/^\s+|\s+$/g, '');
    if (!name || seen[name] || name.length > 64 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) { continue; }
    seen[name] = true;
    out.push(name);
  }
  return out.length ? out : null;
}

var formEventsLastSnap = null;

function formEventsGroupWasOpen(el) {
  var prev = el.querySelector('[data-toggle-form-events]');
  return !!(prev && prev.classList.contains('expanded'));
}

function formEventsGroup(note, rows, open) {
  var band = '<button type="button" class="browser-table-band' + (open ? ' expanded' : '') + '" data-toggle-form-events aria-expanded="' + (open ? 'true' : 'false') + '">' +
    '<span class="caret" aria-hidden="true">▶</span>' +
    '<span class="tbl-name">' + esc('Eventos do formulário') + '</span>' +
    '</button>';
  if (!open) { return band; }
  return band +
    '<div class="browser-table-content">' +
    '<p class="form-events-note">' + esc(note) + '</p>' +
    '<dl>' + rows + '</dl></div>';
}

function toggleFormEventsGroup() {
  var el = document.getElementById('form-events');
  if (!el) { return; }
  var band = el.querySelector('[data-toggle-form-events]');
  if (!band) { return; }
  if (band.classList.contains('expanded')) {
    band.classList.remove('expanded');
  } else {
    band.classList.add('expanded');
  }
  renderFormEvents(formEventsLastSnap || {});
  // innerHTML troca a faixa; devolve o foco para Enter e Espaço continuarem nela.
  var next = el.querySelector('[data-toggle-form-events]');
  if (next && typeof next.focus === 'function') { next.focus(); }
}

function formEventPresent(name, catalog, hits) {
  if (hits.length) { return true; }
  if (catalog) { return catalog.indexOf(name) >= 0; }
  return false;
}

function formEventValueRows(name, present, hits) {
  if (!present) { return ctxRow(name, 'ausente'); }
  var rows = '';
  for (var i = 0; i < hits.length; i++) {
    var hit = hits[i] || {};
    if ((Number(hit.count) || 0) <= 0) { continue; }
    rows += ctxRow(name, 'presente · ' + formEventHitText(hit), hit.lastError ? 'is-cancel' : 'is-open');
  }
  return rows || ctxRow(name, 'presente', 'is-open');
}

function renderFormEvents(snap) {
  formEventsLastSnap = snap || {};
  var el = document.getElementById('form-events');
  if (!el || typeof ctxRow !== 'function' || typeof esc !== 'function') { return; }
  var eventsOpen = formEventsGroupWasOpen(el);
  var events = (snap && snap.events) || [];
  var byName = Object.create(null);
  for (var i = 0; i < events.length; i++) {
    if (events[i] && events[i].name) { byName[events[i].name] = events[i]; }
  }
  var catalog = formEventCatalogNames(snap);
  var rows = '';
  for (var n = 0; n < FORM_EVENT_NAMES.length; n++) {
    var name = FORM_EVENT_NAMES[n];
    var item = byName[name];
    var hits = (item && item.hits) || [];
    rows += formEventValueRows(name, formEventPresent(name, catalog, hits), hits);
  }
  var note = catalog
    ? 'A lista mostra os cinco eventos como presente ou ausente. presente quando o nome está no catálogo ou a função existe no cliente. Se a função rodou depois que o painel abriu, a linha também mostra frame, contagem, hora e erro. O painel não chama a função.'
    : 'Sem o catálogo, presente só se a função existir no cliente. A contagem vale só para função que o cliente executou depois que o painel abriu. O painel não chama a função.';
  var catalogErrHtml = (snap && snap.catalogError)
    ? '<div class="inline-alert inline-alert-err" role="alert">Falha ao consultar catálogo SOAP de eventos (' + esc(snap.catalogError) + '). Exibindo apenas eventos detectados no cliente.</div>'
    : '';
  el.innerHTML = catalogErrHtml + '<div class="ctx-board form-events"><div>' +
    formEventsGroup(note, rows, eventsOpen) + '</div></div>';
}

function showFormEventsError(msg) {
  var el = document.getElementById('form-events');
  if (!el) { return; }
  var text = msg || 'Não foi possível ler os eventos do formulário.';
  var safeText = typeof esc === 'function' ? esc(text) : String(text);
  el.innerHTML = '<div class="inline-alert inline-alert-err" role="alert">' + safeText + '</div>';
}

function formEventsCacheKey() {
  if (typeof formMetaState !== 'undefined' && formMetaState) {
    var fid = formMetaState.formId || '';
    var cid = formMetaState.cardId || '';
    var cmp = formMetaState.companyId || '';
    if (fid || cid) { return [fid, cid, cmp].join('|'); }
  }
  return '';
}

(function bindFormEventsToggle() {
  var el = document.getElementById('form-events');
  if (!el) { return; }
  el.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('[data-toggle-form-events]')) { return; }
    toggleFormEventsGroup();
  });
})();

function loadFormEvents(opts) {
  var el = document.getElementById('form-events');
  if (!el || typeof evalInPage !== 'function') { return; }
  var eventsOnly = !!(opts && opts.eventsOnly);
  var curKey = formEventsCacheKey();
  var hasCache = !!formEventsCatalogCache.key;
  var sameKey = hasCache && (!curKey || formEventsCatalogCache.key === curKey || formEventsCatalogCache.key === 'page');
  var skipCatalog = hasCache && (eventsOnly || (curKey && formEventsCatalogCache.key === curKey));

  var token = ++formEventsToken;
  var jobId = 'fev-' + Date.now() + '_' + (++formEventsSeq);

  evalInPage(buildFormEventsStartExpr(jobId, { skipCatalog: skipCatalog }), { track: !skipCatalog })
    .then(function (started) {
      if (token !== formEventsToken) {
        cleanupDsJob(jobId);
        return;
      }
      if (!started || !started.ok) {
        cleanupDsJob(jobId);
        showFormEventsError((started && started.message) || 'Não foi possível iniciar a leitura dos eventos do formulário.');
        return;
      }
      var attempts = 0;
      var maxAttempts = 60;
      function poll() {
        if (token !== formEventsToken) {
          cleanupDsJob(jobId);
          return;
        }
        attempts++;
        evalInPage(buildDsJobPollExpr(jobId))
          .then(function (job) {
            if (token !== formEventsToken) {
              cleanupDsJob(jobId);
              return;
            }
            if (job && job.status === 'ok') {
              var snap = {
                events: job.events || [],
                catalog: job.catalog,
                catalogError: job.catalogError || ''
              };
              if (job.skippedCatalog && sameKey) {
                snap.catalog = formEventsCatalogCache.catalog || null;
              } else if (!job.skippedCatalog) {
                formEventsCatalogCache = {
                  key: formEventsCacheKey() || 'page',
                  catalog: Array.isArray(job.catalog) ? job.catalog : null
                };
              }
              renderFormEvents(snap);
              return;
            }
            if (job && job.status === 'error') {
              showFormEventsError(job.message || 'Erro ao ler os eventos do formulário.');
              return;
            }
            if (attempts < maxAttempts) {
              setTimeout(poll, 200);
              return;
            }
            cleanupDsJob(jobId);
            showFormEventsError('Tempo esgotado ao ler os eventos do formulário.');
          })
          .catch(function (err) {
            if (token !== formEventsToken) {
              cleanupDsJob(jobId);
              return;
            }
            if (attempts < maxAttempts) {
              setTimeout(poll, 200);
              return;
            }
            cleanupDsJob(jobId);
            var msg = typeof formatErr === 'function' ? formatErr(err) : ((err && err.message) || String(err || 'falha'));
            showFormEventsError('Erro ao ler os eventos do formulário: ' + msg);
          });
      }
      poll();
    })
    .catch(function (err) {
      cleanupDsJob(jobId);
      if (token !== formEventsToken) { return; }
      var msg = typeof formatErr === 'function' ? formatErr(err) : ((err && err.message) || String(err || 'falha'));
      showFormEventsError('Erro ao ler os eventos do formulário: ' + msg);
    });
}
