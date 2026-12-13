// devtools.js
//
// Roda quando o DevTools (F12) e aberto sobre uma aba. Responsabilidades:
//   1. Decidir SE a aba "Fluig devtools" deve existir (fingerprint de Fluig).
//   2. Instalar o hook dos eventos de formulário (FORM_EVENT_HOOK_EXPR).
//      Ele só observa a execução feita pelo Fluig; não chama os eventos.
//
// Regra de ativacao (decidida com a equipe): NAO usamos allowlist de URL, porque
// os hostnames dos servidores Fluig nao sao padronizados. Em vez disso, fazemos
// "fingerprint" da pagina: so agimos se ela for comprovadamente Fluig, detectando
// os globais que so existem na plataforma (WCMAPI / FLUIGC).
//
// Limitacao da API: um painel do DevTools so pode ser criado uma vez e nao pode
// ser removido. Por isso checamos antes de criar. Como WCMAPI/FLUIGC carregam de
// forma assincrona, re-checamos por um tempo e a cada navegacao.

var panelCreated = false;
var panelWin = null;
var formEventHookInstalled = false;

// --- Fingerprint: avaliado NO CONTEXTO DA PAGINA. Retorna so dados serializaveis.
var FINGERPRINT_EXPR = [
  '(function () {',
  '  var hasWCMAPI = typeof WCMAPI !== "undefined";',
  '  var hasFLUIGC = typeof FLUIGC !== "undefined";',
  '  return { isFluig: hasWCMAPI || hasFLUIGC };',
  '})()'
].join('\n');

function detectFluig(callback) {
  chrome.devtools.inspectedWindow.eval(FINGERPRINT_EXPR, function (result, exceptionInfo) {
    if (chrome.runtime && chrome.runtime.lastError) {
      callback(null);
      return;
    }
    if (exceptionInfo && (exceptionInfo.isError || exceptionInfo.isException)) {
      callback(null);
      return;
    }
    callback(result);
  });
}

function installFormEventHook() {
  if (typeof FORM_EVENT_HOOK_EXPR !== 'string' || !FORM_EVENT_HOOK_EXPR) { return; }
  // O catálogo SOAP não roda aqui. loadFormEvents é quem lê os eventId, com track.
  chrome.devtools.inspectedWindow.eval(FORM_EVENT_HOOK_EXPR, function () {
    if (chrome.runtime && chrome.runtime.lastError) { /* silencia lastError */ }
  });
}

function check() {
  detectFluig(function (info) {
    if (!(info && info.isFluig)) {
      return;
    }
    if (!formEventHookInstalled) {
      installFormEventHook();
      formEventHookInstalled = true;
    }
    if (!panelCreated) {
      panelCreated = true;
      chrome.devtools.panels.create('Fluig devtools', null, 'panel.html', function (panel) {
        if (chrome.runtime && chrome.runtime.lastError) { /* silencia lastError */ }
        if (!panel) { return; }
        if (panel.onShown) {
          panel.onShown.addListener(function (win) {
            panelWin = win;
            try {
              if (win) {
                win.__fluigPanelVisible = true;
                if (typeof win.__fluigSetPanelVisible === 'function') {
                  win.__fluigSetPanelVisible(true);
                }
              }
            } catch (e) {}
          });
        }
        if (panel.onHidden) {
          panel.onHidden.addListener(function () {
            try {
              if (panelWin && !panelWin.closed) {
                panelWin.__fluigPanelVisible = false;
                if (typeof panelWin.__fluigSetPanelVisible === 'function') {
                  panelWin.__fluigSetPanelVisible(false);
                }
              }
            } catch (e) {}
          });
        }
      });
    }
  });
}

// Poll limitado: cobre o caso de o Fluig ainda estar carregando quando o F12
// abre. Para quando ja instalamos o hook desta pagina e criamos o painel.
var attempts = 0;
var MAX_ATTEMPTS = 12; // ~10s
var POLL_INTERVAL_MS = 800;

function poll() {
  check();
  attempts += 1;
  if ((!formEventHookInstalled || !panelCreated) && attempts < MAX_ATTEMPTS) {
    setTimeout(poll, POLL_INTERVAL_MS);
  }
}

poll();

// Navegacao: a pagina nova zera o hook -> reinstalar. Reinicia o poll com pequeno debounce
// para aguardar o motor V8 instanciar o Execution Context da nova pagina.
var navDebounceTimer = null;
chrome.devtools.network.onNavigated.addListener(function () {
  formEventHookInstalled = false;
  attempts = 0;
  if (navDebounceTimer) { clearTimeout(navDebounceTimer); }
  navDebounceTimer = setTimeout(function () {
    navDebounceTimer = null;
    poll();
  }, 350);
});
