// js/main.js — Wiring final e inicializacao
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

document.getElementById('btn-dump').addEventListener('click', dumpFields);
document.getElementById('btn-copy-dump').addEventListener('click', copyDump);

var btnReloadSolicitacao = document.getElementById('btn-reload-solicitacao');
if (btnReloadSolicitacao) {
  btnReloadSolicitacao.addEventListener('click', function () {
    if (pageIsFluig === true) { loadSolicitacao(); }
    else { checkFluigAndRefresh(); }
  });
}

document.getElementById('btn-read-history').addEventListener('click', function () { toggleHistory('read'); });

// Delegacao: botoes de copiar inline, localizar e reverter sao criados dinamicamente
document.addEventListener('click', function (e) {
  if (!e.target.closest) { return; }

  // Copiar valor textual estatico (data-copy)
  var copyBtn = e.target.closest('[data-copy]');
  if (copyBtn) {
    e.preventDefault();
    var valToCopy = copyBtn.getAttribute('data-copy');
    copyWithFeedback(valToCopy, copyBtn);
    return;
  }

  // Copiar conteudo do textarea do card de busca
  var matchCopyVal = e.target.closest('[data-match-copy-val]');
  if (matchCopyVal) {
    e.preventDefault();
    var cardId = matchCopyVal.getAttribute('data-match-copy-val');
    var ta = document.getElementById('match-val-' + cardId);
    copyWithFeedback(ta ? ta.value : '', matchCopyVal);
    return;
  }

  // Copiar conteudo do textarea do inspector DataGrip
  var dgCopyVal = e.target.closest('[data-dg-copy-val]');
  if (dgCopyVal) {
    e.preventDefault();
    var tName = dgCopyVal.getAttribute('data-dg-copy-val');
    var ta = document.getElementById('dg-val-' + tName);
    copyWithFeedback(ta ? ta.value : '', dgCopyVal);
    return;
  }

  // Reverter textarea para o valor original
  var revertBtn = e.target.closest('[data-revert-ta]');
  if (revertBtn) {
    e.preventDefault();
    var targetTaId = revertBtn.getAttribute('data-revert-ta');
    var targetTa = document.getElementById(targetTaId);
    if (targetTa) {
      performRevert(targetTa);
      if (targetTa.classList && targetTa.classList.contains('dg-inspector-textarea') &&
          typeof syncDgDirtyFromTextarea === 'function') {
        syncDgDirtyFromTextarea(targetTa);
      } else if (targetTa.classList && targetTa.classList.contains('match-textarea') &&
          typeof syncMatchDirtyFromTextarea === 'function') {
        syncMatchDirtyFromTextarea(targetTa);
      }
      flashCopied(revertBtn);
    }
    return;
  }

  // Copiar linha inteira de tabela pai-filho como JSON estruturado
  var copyRowBtn = e.target.closest('[data-copy-row]');
  if (copyRowBtn) {
    e.preventDefault();
    e.stopPropagation();
    var rawPair = copyRowBtn.getAttribute('data-copy-row') || '';
    var sepIdx = rawPair.lastIndexOf(':');
    var tblName = sepIdx >= 0 ? rawPair.slice(0, sepIdx) : '';
    var rIdx = sepIdx >= 0 ? rawPair.slice(sepIdx + 1) : rawPair;
    copyTableRowJson(tblName, rIdx, copyRowBtn);
    return;
  }

  var focusBtn = e.target.closest('[data-focus-elem]');
  if (focusBtn) {
    e.preventDefault();
    focusElementInPage(focusBtn.getAttribute('data-focus-elem'), focusBtn);
    return;
  }
});

// Captura de alteracoes com debounce para salvar snapshots de Undo nos textareas
var taDebounceTimers = Object.create(null);
function clearTextareaDebounceTimers() {
  var keys = Object.keys(taDebounceTimers);
  for (var i = 0; i < keys.length; i++) {
    clearTimeout(taDebounceTimers[keys[i]]);
  }
  taDebounceTimers = Object.create(null);
}
document.addEventListener('input', function (e) {
  var target = e.target;
  if (!target || !target.id || (!target.classList.contains('match-textarea') && !target.classList.contains('dg-inspector-textarea'))) {
    return;
  }
  var id = target.id;
  if (taDebounceTimers[id]) {
    clearTimeout(taDebounceTimers[id]);
  }
  taDebounceTimers[id] = setTimeout(function () {
    delete taDebounceTimers[id];
    recordTextareaSnapshot(target);
  }, 250);
});

// Atalhos de teclado para Undo (Ctrl+Z / Cmd+Z) e Redo (Ctrl+Y / Ctrl+Shift+Z / Cmd+Shift+Z)
document.addEventListener('keydown', function (e) {
  var target = e.target;
  if (!target || (!target.classList.contains('match-textarea') && !target.classList.contains('dg-inspector-textarea'))) {
    return;
  }

  var isCtrlOrCmd = e.ctrlKey || e.metaKey;
  if (!isCtrlOrCmd) { return; }

  var key = (e.key || '').toLowerCase();

  // Redo: Ctrl+Shift+Z ou Ctrl+Y
  if ((key === 'z' && e.shiftKey) || key === 'y') {
    e.preventDefault();
    if (performRedo(target) && target.classList) {
      if (target.classList.contains('dg-inspector-textarea') && typeof syncDgDirtyFromTextarea === 'function') {
        syncDgDirtyFromTextarea(target);
      } else if (target.classList.contains('match-textarea') && typeof syncMatchDirtyFromTextarea === 'function') {
        syncMatchDirtyFromTextarea(target);
      }
    }
    return;
  }

  // Undo: Ctrl+Z (sem shift)
  if (key === 'z' && !e.shiftKey) {
    e.preventDefault();
    if (performUndo(target) && target.classList) {
      if (target.classList.contains('dg-inspector-textarea') && typeof syncDgDirtyFromTextarea === 'function') {
        syncDgDirtyFromTextarea(target);
      } else if (target.classList.contains('match-textarea') && typeof syncMatchDirtyFromTextarea === 'function') {
        syncMatchDirtyFromTextarea(target);
      }
    }
    return;
  }
});

// Delegacao: os botoes de dentro do historico sao recriados a cada render, entao
// nao da para prender listener neles um a um.
document.addEventListener('click', function (e) {
  if (!e.target.closest) { return; }
  var el = e.target.closest('[data-hist-restore], [data-hist-reread], [data-hist-clear]');
  if (!el) { return; }

  var restore = el.getAttribute('data-hist-restore');
  if (restore) {
    var parts = restore.split(':');
    restoreFromHistory(parts[0], Number(parts[1]));
    return;
  }

  var reread = el.getAttribute('data-hist-reread');
  if (reread) {
    rereadFromHistory(Number(reread));
    return;
  }

  var clear = el.getAttribute('data-hist-clear');
  if (clear) {
    histories[clear] = [];
    renderHistory(clear);
  }
});

// Navegacao: a pagina nova tem outros campos — o indice do autocomplete morre.
// O historico NAO e limpo: rever o que voce setou antes de recarregar a pagina e
// justamente um dos usos.
//
// O Fluig troca pagina e formulario sem uma navegacao do documento principal
// (menu do portal, iframe pageworkflowview). onNavigated sozinho nao ve isso.
// A assinatura abaixo (URL + src dos iframes + ids de widget + nomes de campo)
// e relida na rede e a cada poucos segundos; so a mudanca dispara a varredura.
var pageWatchSig = '';
var pageWatchReady = false;
var pageWatchTimer = null;
var pageWatchGen = 0;
var pageIsFluig = null;
var panelVisible = (window.__fluigPanelVisible !== false);
var pendingPageRefresh = false;
var lastNavigatedAt = 0;
var FLUIG_BOOT_GRACE_MS = 4000;

window.isFluigPage = function () {
  return pageIsFluig === true;
};

var PAGE_SIG_EXPR = [
  '(function () {',
  '  function walk(win, depth, acc) {',
  '    if (!win || depth > 5 || acc.seen.indexOf(win) >= 0) { return; }',
  '    acc.seen.push(win);',
  '    try {',
  '      if (typeof win.WCMAPI !== "undefined" || typeof win.FLUIGC !== "undefined") { acc.isFluig = true; }',
  '    } catch (e0) {}',
  '    try {',
  '      var loc = win.location;',
  '      acc.parts.push(String(loc.pathname || "") + String(loc.search || ""));',
  '    } catch (e) { acc.parts.push("x"); }',
  '    try {',
  '      var widgets = win.document.querySelectorAll(".wcm-widget-class, .super-widget, .widget-custom-inside");',
  '      var ids = [];',
  '      for (var i = 0; i < widgets.length && ids.length < 80; i++) { ids.push(widgets[i].id || ""); }',
  '      acc.parts.push("w:" + widgets.length + ":" + ids.join(","));',
  '    } catch (e2) {}',
  '    try {',
  '      var named = win.document.querySelectorAll("input[name], select[name], textarea[name], span[name]");',
  '      var names = [];',
  '      for (var n = 0; n < named.length && names.length < 40; n++) {',
  '        names.push(named[n].getAttribute("name") || "");',
  '      }',
  '      acc.parts.push("f:" + named.length + ":" + names.join(","));',
  '    } catch (e3) {}',
  '    try {',
  '      var frames = win.document.querySelectorAll("iframe, frame");',
  '      for (var j = 0; j < frames.length; j++) {',
  '        acc.parts.push("src:" + (frames[j].getAttribute("src") || ""));',
  '        try { walk(frames[j].contentWindow, depth + 1, acc); } catch (e4) {}',
  '      }',
  '    } catch (e5) {}',
  '  }',
  '  var acc = { seen: [], parts: [], isFluig: (typeof WCMAPI !== "undefined" || typeof FLUIGC !== "undefined") };',
  '  walk(window, 0, acc);',
  '  return { isFluig: !!acc.isFluig, sig: acc.parts.join("|") };',
  '})()'
].join('\n');

function readPageSignature() {
  return evalInPage(PAGE_SIG_EXPR).then(function (res) {
    if (!res || typeof res !== 'object') { return null; }
    return {
      isFluig: !!res.isFluig,
      sig: res.sig ? String(res.sig) : ''
    };
  }, function () { return null; });
}

var PAGE_INTERACTIVE_CONTROL_IDS = [
  'btn-reload-solicitacao',
  'read-field',
  'btn-read-ac-toggle',
  'btn-read',
  'btn-browser-reload',
  'widget-filter',
  'widget-opt-custom',
  'btn-widget-reload',
  'ds-name',
  'btn-ds-clear',
  'btn-ds-run',
  'ds-fields',
  'ds-order',
  'ds-limit',
  'btn-ds-add',
  'btn-ds-from-net',
  'ds-opt-mask',
  'btn-net-reload',
  'btn-dump',
  'dump-opt-mask',
  'dump-opt-fields',
  'dump-opt-context',
  'dump-opt-logs',
  'dump-opt-datasets',
  'dump-opt-rest',
  'dump-opt-compact'
];

var PAGE_INTERACTIVE_SUBOPT_IDS = [
  'dump-opt-responses',
  'dump-opt-noise'
];

function setControlDisabledState(el, shouldDisable) {
  if (!el) { return; }
  if (shouldDisable) {
    el.disabled = true;
    if (typeof el.setAttribute === 'function') { el.setAttribute('aria-disabled', 'true'); }
  } else {
    if (el.getAttribute && el.getAttribute('aria-busy') === 'true') { return; }
    el.disabled = false;
    if (typeof el.removeAttribute === 'function') { el.removeAttribute('aria-disabled'); }
  }
}

function syncPageInteractiveState(enabled) {
  var active = !!enabled && (typeof hasDevtoolsContext !== 'function' || hasDevtoolsContext());
  for (var i = 0; i < PAGE_INTERACTIVE_CONTROL_IDS.length; i++) {
    setControlDisabledState(document.getElementById(PAGE_INTERACTIVE_CONTROL_IDS[i]), !active);
  }
  var dsConstraintsBox = document.getElementById('ds-constraints');
  if (dsConstraintsBox && dsConstraintsBox.querySelectorAll) {
    var cControls = dsConstraintsBox.querySelectorAll('input, select, button');
    for (var c = 0; c < cControls.length; c++) {
      setControlDisabledState(cControls[c], !active);
    }
  }
  for (var j = 0; j < PAGE_INTERACTIVE_SUBOPT_IDS.length; j++) {
    var subEl = document.getElementById(PAGE_INTERACTIVE_SUBOPT_IDS[j]);
    if (subEl) {
      if (!active) {
        if (typeof subEl.setAttribute === 'function') { subEl.setAttribute('aria-disabled', 'true'); }
      } else {
        if (typeof subEl.removeAttribute === 'function') { subEl.removeAttribute('aria-disabled'); }
      }
    }
  }
  if (active) {
    syncDumpOptions();
    if (typeof dsSyncCopyBtn === 'function') { dsSyncCopyBtn(); }
    if (typeof syncDumpCopyBtn === 'function') { syncDumpCopyBtn(); }
  }
}

function showNonFluigState(options) {
  var outsideDevTools = !!(options && options.outsideDevTools) ||
    (typeof hasDevtoolsContext === 'function' ? !hasDevtoolsContext() : (typeof chrome === 'undefined' || !chrome.devtools));
  if (typeof cancelSolicitacaoRetry === 'function') { cancelSolicitacaoRetry(); }
  if (typeof cancelFieldBrowserRetry === 'function') { cancelFieldBrowserRetry(); }
  clearTextareaDebounceTimers();
  if (typeof clearTextareaHistory === 'function') { clearTextareaHistory(); }
  if (typeof clearBrowserCellDrafts === 'function') { clearBrowserCellDrafts(); }
  if (typeof dsSetRunBusy === 'function') { dsSetRunBusy(false); }
  if (typeof readSetBusy === 'function') { readSetBusy(false); }
  syncPageInteractiveState(false);
  invalidateFieldIndex();
  if (typeof browserFields !== 'undefined') { browserFields = []; }
  if (typeof browserRows !== 'undefined') { browserRows = []; }
  if (typeof solicitacaoView !== 'undefined') { solicitacaoView = null; }
  if (typeof formMetaState !== 'undefined') { formMetaState = null; }
  if (typeof formMetaExpanded !== 'undefined') { formMetaExpanded = false; }
  if (typeof widgetScan !== 'undefined') { widgetScan = null; }

  var solStatus = document.getElementById('solicitacao-status');
  if (solStatus) { solStatus.textContent = ''; }
  var solOut = document.getElementById('solicitacao-output');
  if (solOut) {
    solOut.innerHTML = outsideDevTools
      ? '<div class="ctx-strip ctx-strip-empty"><span>Contexto fora do Chrome DevTools (F12). Abra o painel pela aba <strong>Fluig devtools</strong> do DevTools sobre uma página Fluig.</span></div>'
      : '<div class="ctx-strip ctx-strip-empty"><span>Página atual não é Fluig (<code>WCMAPI</code> e <code>FLUIGC</code> ausentes). O painel permanece inerte.</span></div>';
  }
  var formMetaEl = document.getElementById('form-meta');
  if (formMetaEl) { formMetaEl.innerHTML = ''; }
  var formEventsEl = document.getElementById('form-events');
  if (formEventsEl) { formEventsEl.innerHTML = ''; }
  var fieldStatus = document.getElementById('field-status');
  if (fieldStatus) { fieldStatus.textContent = ''; }
  var browserBody = document.getElementById('field-browser-body');
  if (browserBody) {
    browserBody.innerHTML = outsideDevTools
      ? '<span class="muted">Painel inerte fora do Chrome DevTools (F12).</span>'
      : '<span class="muted">Painel inerte fora de páginas Fluig.</span>';
  }
  var readOut = document.getElementById('read-output');
  if (readOut) { readOut.innerHTML = ''; }
  var widgetStatus = document.getElementById('widget-status');
  if (widgetStatus) { widgetStatus.textContent = ''; }
  var widgetPage = document.getElementById('widget-page');
  if (widgetPage) { widgetPage.innerHTML = ''; }
  var widgetList = document.getElementById('widget-list');
  if (widgetList) {
    widgetList.innerHTML = outsideDevTools
      ? '<span class="muted">Painel inerte fora do Chrome DevTools (F12).</span>'
      : '<span class="muted">Painel inerte fora de páginas Fluig.</span>';
  }
  if (typeof dsSetStatus === 'function') {
    dsSetStatus(outsideDevTools
      ? '<span class="muted">Indisponível fora do Chrome DevTools (F12).</span>'
      : '<span class="muted">Aguardando página Fluig.</span>');
  }
  var netStatus = document.getElementById('net-monitor-status');
  if (netStatus) {
    netStatus.textContent = outsideDevTools
      ? 'Captura pausada fora do DevTools.'
      : 'Captura pausada fora do Fluig.';
  }
  var dumpStatus = document.getElementById('dump-status');
  if (dumpStatus) {
    dumpStatus.innerHTML = outsideDevTools
      ? '<span class="muted">Hooks e coleta pausados fora do DevTools.</span>'
      : '<span class="muted">Hooks e coleta pausados fora do Fluig.</span>';
  }
}

function syncConsoleLogHookIfEnabled() {
  if (pageIsFluig !== true) { return; }
  var opt = document.getElementById('dump-opt-logs');
  if (opt && opt.checked && typeof installConsoleLogHook === 'function') {
    installConsoleLogHook();
  }
}

function refreshInspectedPage() {
  if (pageIsFluig !== true) { return; }
  var dumpStatus = document.getElementById('dump-status');
  var dumpJson = document.getElementById('dump-json');
  if (dumpStatus && dumpStatus.textContent && dumpStatus.textContent.indexOf('pausados') >= 0 && !(dumpJson && dumpJson.value)) {
    dumpStatus.textContent = '';
  }
  invalidateFieldIndex();
  if (typeof dsCatalogRequested !== 'undefined') {
    dsCatalogRequested = false;
    var dadosPanel = document.getElementById('tab-dados');
    if (dadosPanel && !dadosPanel.hidden && typeof dsLoadCatalog === 'function') {
      dsLoadCatalog();
    }
  }
  syncConsoleLogHookIfEnabled();
  loadSolicitacao();
  loadFieldBrowser();
  if (typeof widgetScan !== 'undefined') {
    widgetScan = null;
    var widgetPanel = document.getElementById('tab-widget');
    if (widgetPanel && !widgetPanel.hidden && typeof loadWidgets === 'function') {
      loadWidgets();
    }
  }
}

function checkFluigAndRefresh() {
  return readPageSignature().then(function (info) {
    if (!panelVisible) {
      pendingPageRefresh = true;
      return;
    }
    notePageSignature(info);
  }, function () {});
}

window.__fluigSetPanelVisible = function (visible) {
  var next = !!visible;
  if (panelVisible === next) { return; }
  panelVisible = next;
  if (panelVisible) {
    if (pendingPageRefresh) {
      pendingPageRefresh = false;
      readPageSignature().then(function (info) {
        if (!panelVisible || !info) { return; }
        pageIsFluig = null;
        pageWatchReady = false;
        notePageSignature(info);
        schedulePageWatch();
      }, function () {});
    } else {
      readPageSignature().then(function (info) {
        if (!panelVisible || !info) { return; }
        notePageSignature(info);
      }, function () {});
    }
  } else {
    if (pageWatchTimer) { clearTimeout(pageWatchTimer); pageWatchTimer = null; }
  }
};

function notePageSignature(info) {
  if (!info || !info.sig) { return; }
  var prevFluig = pageIsFluig;
  var nextFluig = !!info.isFluig;
  pageIsFluig = nextFluig;

  if (!nextFluig) {
    pageWatchReady = true;
    pageWatchSig = info.sig;
    var inBootGrace = lastNavigatedAt > 0 && (Date.now() - lastNavigatedAt) < FLUIG_BOOT_GRACE_MS;
    if (!inBootGrace) {
      if (typeof onFluigStateChange === 'function') { onFluigStateChange(false); }
    }
    if (prevFluig !== false) {
      showNonFluigState();
    }
    return;
  }

  if (prevFluig !== true) {
    pageWatchReady = true;
    pageWatchSig = info.sig;
    syncPageInteractiveState(true);
    if (typeof onFluigStateChange === 'function') { onFluigStateChange(true); }
    refreshInspectedPage();
    return;
  }

  if (!pageWatchReady) {
    pageWatchReady = true;
    pageWatchSig = info.sig;
    refreshInspectedPage();
    return;
  }
  if (info.sig === pageWatchSig) { return; }
  pageWatchSig = info.sig;
  refreshInspectedPage();
}

function schedulePageWatch() {
  var gen = ++pageWatchGen;
  if (pageWatchTimer) { clearTimeout(pageWatchTimer); pageWatchTimer = null; }
  if (!panelVisible) {
    pendingPageRefresh = true;
    return;
  }
  var delays = [500, 1800, 4500, 10000];
  var step = 0;
  function arm() {
    var prev = step === 0 ? 0 : delays[step - 1];
    pageWatchTimer = setTimeout(function () {
      pageWatchTimer = null;
      if (gen !== pageWatchGen) { return; }
      if (!panelVisible) {
        pendingPageRefresh = true;
        return;
      }
      readPageSignature().then(function (info) {
        if (gen !== pageWatchGen) { return; }
        if (!panelVisible) {
          pendingPageRefresh = true;
          return;
        }
        notePageSignature(info);
        step++;
        if (step < delays.length && gen === pageWatchGen) { arm(); }
      });
    }, delays[step] - prev);
  }
  arm();
}

var navPageTimer = null;
var devtoolsContextReady = typeof hasDevtoolsContext === 'function'
  ? hasDevtoolsContext()
  : (typeof chrome !== 'undefined' && !!chrome.devtools);
if (devtoolsContextReady && chrome.devtools.network && chrome.devtools.network.onNavigated &&
    typeof chrome.devtools.network.onNavigated.addListener === 'function') {
  chrome.devtools.network.onNavigated.addListener(function () {
    pageWatchReady = false;
    pageWatchSig = '';
    pageIsFluig = null;
    lastNavigatedAt = Date.now();
    invalidateFieldIndex();
    if (typeof cancelSolicitacaoRetry === 'function') { cancelSolicitacaoRetry(); }
    if (typeof cancelFieldBrowserRetry === 'function') { cancelFieldBrowserRetry(); }
    clearTextareaDebounceTimers();
    if (typeof clearTextareaHistory === 'function') { clearTextareaHistory(); }
    if (typeof clearBrowserCellDrafts === 'function') { clearBrowserCellDrafts(); }
    if (typeof flowToken !== 'undefined') { flowToken++; }
    if (typeof historyToken !== 'undefined') { historyToken++; }
    if (typeof formMetaToken !== 'undefined') { formMetaToken++; }
    if (typeof dsRunToken !== 'undefined') { dsRunToken++; }
    if (typeof dsCatalogToken !== 'undefined') { dsCatalogToken++; }
    if (typeof dsCatalogRequested !== 'undefined') { dsCatalogRequested = false; }
    if (typeof dsLastResult !== 'undefined') { dsLastResult = null; }
    if (typeof dsLastPayload !== 'undefined') { dsLastPayload = null; }
    if (typeof dsSyncCopyBtn === 'function') { dsSyncCopyBtn(); }
    if (typeof dsSetRunBusy === 'function') { dsSetRunBusy(false); }
    if (typeof readSetBusy === 'function') { readSetBusy(false); }
    if (typeof resetFormEventsCache === 'function') { resetFormEventsCache(); }
    if (typeof onNavigatedNetworkMonitor === 'function') { onNavigatedNetworkMonitor(); }

    if (pageWatchTimer) { clearTimeout(pageWatchTimer); pageWatchTimer = null; }
    pageWatchGen++;
    if (navPageTimer) { clearTimeout(navPageTimer); navPageTimer = null; }
    if (!panelVisible) {
      pendingPageRefresh = true;
      return;
    }

    // Aguarda 350ms para a nova pagina instanciar o Execution Context no V8
    navPageTimer = setTimeout(function () {
      navPageTimer = null;
      if (!panelVisible) {
        pendingPageRefresh = true;
        return;
      }
      readPageSignature().then(function (info) {
        if (!panelVisible) {
          pendingPageRefresh = true;
          return;
        }
        notePageSignature(info);
        schedulePageWatch();
      }, function () {});
    }, 350);
  });
}

if (devtoolsContextReady && chrome.devtools.inspectedWindow) {
  setInterval(function () {
    if (!panelVisible || navPageTimer) { return; }
    readPageSignature().then(function (info) {
      if (!panelVisible) { return; }
      notePageSignature(info);
    }, function () {});
  }, 2000);
}

// Aba Rede Fluig: filtros, recarga, limpeza e acoes do inspector
var netFilterEl = document.getElementById('net-filter');
if (netFilterEl) { netFilterEl.addEventListener('input', renderNetworkMonitor); }

var netHideNoiseEl = document.getElementById('net-opt-hide-noise');
if (netHideNoiseEl) { netHideNoiseEl.addEventListener('change', renderNetworkMonitor); }

var btnNetReload = document.getElementById('btn-net-reload');
if (btnNetReload) { btnNetReload.addEventListener('click', loadNetworkMonitorFromHar); }

var btnNetClear = document.getElementById('btn-net-clear');
if (btnNetClear) {
  btnNetClear.addEventListener('click', typeof confirmClearNetworkMonitor === 'function' ? confirmClearNetworkMonitor : clearNetworkMonitor);
}

function copyNetInspectorWithBusy(btn, item, buildText) {
  if (!btn || !item || btn.disabled) { return; }
  var fb = document.getElementById('net-inspector-feedback');
  if (fb) { fb.innerHTML = ''; }
  if (item.responseLoaded) {
    copyWithFeedback(buildText(item), btn);
    return;
  }
  if (typeof setButtonBusy === 'function') {
    setButtonBusy(btn, true, 'Carregando…');
  }
  ensureNetItemResponse(item).then(function () {
    if (typeof setButtonBusy === 'function') { setButtonBusy(btn, false); }
    copyWithFeedback(buildText(item), btn);
  }).catch(function (err) {
    if (typeof setButtonBusy === 'function') { setButtonBusy(btn, false); }
    var msg = 'Erro ao ler o corpo da resposta: ' +
      (typeof formatErr === 'function' ? formatErr(err) : ((err && err.message) || String(err || 'falha')));
    var curFb = document.getElementById('net-inspector-feedback');
    if (curFb) {
      curFb.innerHTML = '<span class="err">' + esc(msg) + '</span>';
    } else {
      var statusEl = document.getElementById('net-monitor-status');
      if (statusEl) { statusEl.textContent = msg; }
    }
    if (typeof flashButtonDanger === 'function') { flashButtonDanger(btn); }
  });
}

var tabRedePanel = document.getElementById('tab-rede');
if (tabRedePanel) {
  tabRedePanel.addEventListener('click', function (e) {
    if (!e.target.closest) { return; }

    var closeInspBtn = e.target.closest('[data-net-close]');
    if (closeInspBtn) {
      if (typeof closeNetMonitorInspector === 'function') { closeNetMonitorInspector(); }
      else if (typeof selectNetMonitorItem === 'function') { selectNetMonitorItem(null); }
      return;
    }

    var kindBtn = e.target.closest('[data-net-kind]');
    if (kindBtn) {
      netMonitorKindFilter = kindBtn.getAttribute('data-net-kind') || 'all';
      var allKindBtns = tabRedePanel.querySelectorAll('[data-net-kind]');
      for (var i = 0; i < allKindBtns.length; i++) {
        var isActive = allKindBtns[i] === kindBtn;
        allKindBtns[i].classList.toggle('active', isActive);
        allKindBtns[i].setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
      renderNetworkMonitor();
      return;
    }

    var rowEl = e.target.closest('[data-net-select]');
    if (rowEl) {
      selectNetMonitorItem(rowEl.getAttribute('data-net-select'));
      return;
    }

    var findNetItem = function (id) {
      if (typeof netMonitorSelectedItem !== 'undefined' && netMonitorSelectedItem && netMonitorSelectedItem.id === id) {
        return netMonitorSelectedItem;
      }
      for (var j = 0; j < netMonitorItems.length; j++) {
        if (netMonitorItems[j].id === id) { return netMonitorItems[j]; }
      }
      return null;
    };

    var copyCallBtn = e.target.closest('[data-net-copy-call]');
    if (copyCallBtn) {
      var callId = Number(copyCallBtn.getAttribute('data-net-copy-call'));
      var item = findNetItem(callId);
      if (!item) { return; }
      copyNetInspectorWithBusy(copyCallBtn, item, function (loaded) {
        return JSON.stringify(formatNetCallExportJson(loaded), null, 2);
      });
      return;
    }

    var copyRespBtn = e.target.closest('[data-net-copy-resp]');
    if (copyRespBtn) {
      var respId = Number(copyRespBtn.getAttribute('data-net-copy-resp'));
      var rItem = findNetItem(respId);
      if (!rItem) { return; }
      copyNetInspectorWithBusy(copyRespBtn, rItem, function (loaded) {
        return loaded.responseJson != null ? JSON.stringify(loaded.responseJson, null, 2) : (loaded.responseText || '');
      });
      return;
    }

    var testDsBtn = e.target.closest('[data-net-test-ds]');
    if (testDsBtn) {
      var testId = Number(testDsBtn.getAttribute('data-net-test-ds'));
      var testItem = findNetItem(testId);
      if (!testItem || testItem.kind !== 'dataset' || !testItem.datasetInfo) { return; }
      if (typeof dsOpenFromNetworkItem === 'function') {
        dsOpenFromNetworkItem(testItem);
      } else if (typeof dsFillFromNetwork === 'function') {
        if (dsFillFromNetwork(testItem) && typeof switchTab === 'function') {
          switchTab('dados');
        }
      }
      return;
    }

    var copyDsCodeBtn = e.target.closest('[data-net-copy-ds-code]');
    if (copyDsCodeBtn) {
      var dsId = Number(copyDsCodeBtn.getAttribute('data-net-copy-ds-code'));
      var dsItem = findNetItem(dsId);
      if (!dsItem || !dsItem.datasetInfo) { return; }
      copyWithFeedback(buildDatasetSnippet(dsItem.datasetInfo), copyDsCodeBtn);
    }
  });
}

// Aba Dump: "Incluir retornos" so faz sentido com datasets ou REST marcados.
function syncDumpOptions() {
  var datasetsEl = document.getElementById('dump-opt-datasets');
  var restEl = document.getElementById('dump-opt-rest');
  var responsesEl = document.getElementById('dump-opt-responses');
  var noiseEl = document.getElementById('dump-opt-noise');
  var restOn = !!(restEl && restEl.checked);
  var anyCalls = !!(datasetsEl && datasetsEl.checked) || restOn;
  if (responsesEl) { responsesEl.disabled = !anyCalls; }
  // O ruido do portal so existe em chamadas REST.
  if (noiseEl) { noiseEl.disabled = !restOn; }
}
document.getElementById('dump-opt-datasets').addEventListener('change', syncDumpOptions);
document.getElementById('dump-opt-rest').addEventListener('change', syncDumpOptions);
var dumpOptLogsEl = document.getElementById('dump-opt-logs');
if (dumpOptLogsEl) {
  dumpOptLogsEl.addEventListener('change', function () {
    if (pageIsFluig !== true) { return; }
    if (dumpOptLogsEl.checked && typeof installConsoleLogHook === 'function') {
      installConsoleLogHook();
    }
  });
}

(function syncBrandVersion() {
  try {
    var manifest = typeof chrome !== 'undefined' && chrome && chrome.runtime &&
      typeof chrome.runtime.getManifest === 'function'
      ? chrome.runtime.getManifest()
      : null;
    var ver = manifest && manifest.version ? String(manifest.version) : '';
    if (!ver) { return; }
    var h1 = document.querySelector('.topbar-brand h1');
    if (h1) { h1.setAttribute('title', 'Fluig devtools v' + ver); }
  } catch (e) {}
})();

// Restaura preferencias persistentes ANTES de iniciar o monitor de rede e sincronizar opcoes.
if (typeof applyAndBindPanelPrefs === 'function') {
  applyAndBindPanelPrefs();
}
syncDumpOptions();
if (typeof syncDumpCopyBtn === 'function') {
  syncDumpCopyBtn();
}

// Inicializa o monitor de rede Fluig (listener em tempo real; HAR sincroniza ao confirmar Fluig).
initNetworkMonitor();

if (!devtoolsContextReady) {
  pageIsFluig = false;
  if (typeof onFluigStateChange === 'function') { onFluigStateChange(false); }
  showNonFluigState({ outsideDevTools: true });
} else if (panelVisible) {
  syncPageInteractiveState(false);
  checkFluigAndRefresh().then(function () {
    if (panelVisible) { schedulePageWatch(); }
  });
} else {
  syncPageInteractiveState(false);
  pendingPageRefresh = true;
}
