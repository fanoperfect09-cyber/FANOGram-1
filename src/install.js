'use strict';
(() => {
  const ua = navigator.userAgent, fr = !/^en/i.test(navigator.language || 'fr');
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /android/i.test(ua);
  const show = id => { const s = document.getElementById(id); if (s) s.hidden = false; };
  if (ios) show('ios'); else if (android) { show('android'); show('pc'); } else show('pc');
  // l'ordinateur et la tablette Android partagent la même installation par le navigateur
  if (!ios && !android) { const a = document.getElementById('android'); if (a) a.hidden = true; }
  document.documentElement.lang = fr ? 'fr' : 'en';
  document.querySelectorAll('[data-fr]').forEach(el => { el.textContent = fr ? el.dataset.fr : el.dataset.en; });
  let deferred = null; const btn = document.getElementById('pwa');
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; if (btn) { btn.hidden = false; const st = document.getElementById('pcsteps'); if (st) st.hidden = true; } });
  if (btn) btn.addEventListener('click', async () => { if (!deferred) return; deferred.prompt(); try { await deferred.userChoice; } catch { /* ignoré */ } deferred = null; btn.hidden = true; });
})();
