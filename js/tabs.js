// js/tabs.js — Abas
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// UI — Abas
// ---------------------------------------------------------------------------

var TAB_NAMES = ['processo', 'formulario', 'widget', 'dados', 'rede', 'dump'];

function switchTab(name) {
  TAB_NAMES.forEach(function (t) {
    var panel = document.getElementById('tab-' + t);
    var btn = document.getElementById('tab-btn-' + t);
    if (!panel || !btn) { return; }
    if (t === name) {
      panel.hidden = false;
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      btn.setAttribute('tabindex', '0');
    } else {
      panel.hidden = true;
      btn.classList.remove('active');
      btn.setAttribute('aria-selected', 'false');
      btn.setAttribute('tabindex', '-1');
    }
  });
}

(function initTabBarKeyboard() {
  var tabBar = document.querySelector('.tab-bar');
  if (!tabBar) { return; }
  tabBar.addEventListener('keydown', function (e) {
    var target = e.target && e.target.closest ? e.target.closest('[role="tab"]') : null;
    if (!target) { return; }
    var tabs = Array.prototype.slice.call(tabBar.querySelectorAll('[role="tab"]'));
    var idx = tabs.indexOf(target);
    if (idx < 0 || !tabs.length) { return; }

    var nextIdx = -1;
    if (e.key === 'ArrowRight') { nextIdx = (idx + 1) % tabs.length; }
    else if (e.key === 'ArrowLeft') { nextIdx = (idx - 1 + tabs.length) % tabs.length; }
    else if (e.key === 'Home') { nextIdx = 0; }
    else if (e.key === 'End') { nextIdx = tabs.length - 1; }
    if (nextIdx < 0) { return; }

    e.preventDefault();
    var nextBtn = tabs[nextIdx];
    nextBtn.click();
    nextBtn.focus();
  });
})();
