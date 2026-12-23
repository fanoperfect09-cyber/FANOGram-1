'use strict';
/* FANOGram FX : ajouts lisibles, chargés juste après core.js.
   - Ajoute « Fond d'écran » (thèmes de discussion façon Telegram) dans le menu ⋮ d'une discussion. */
(() => {
  const e = window.SOC;
  if (!e || !e.popMenu) return;
  const orig = e.popMenu;
  e.popMenu = function (anchor, items) {
    try {
      if (Array.isArray(items)) {
        const i = items.findIndex(x => x && x.label === e.t('Start secret chat'));
        if (i >= 0 && !items.some(x => x && x.fxWall)) {
          items = items.slice();
          items.splice(i, 0, { icon: 'palette', fxWall: true, label: e.lang === 'fr' ? 'Fond d’écran' : 'Wallpaper', run: () => e.plus && e.plus.themes && e.plus.themes() });
        }
      }
    } catch (x) { /* le menu d'origine reste utilisable */ }
    return orig.call(this, anchor, items);
  };
})();

/* ---------- Appels : serveur relais (TURN) + mini-fenêtre ---------- */
(() => {
  const cfg = window.SOCIAL_CONFIG = window.SOCIAL_CONFIG || {};
  // calls.js lit cette liste au chargement : on la remplit ensuite avec les identifiants TURN (fonction « turn-credentials »)
  if (!cfg.ice) cfg.ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  const base = cfg.ice.length;
  let tries = 0;
  async function turn() {
    let s = null; try { s = JSON.parse(localStorage.getItem('social.session')); } catch { /* pas connecté */ }
    if (!s || !s.access_token) { if (tries++ < 30) setTimeout(turn, 10000); return; }
    try {
      const r = await fetch(cfg.url.replace(/\/+$/, '') + '/functions/v1/turn-credentials', { method: 'POST', headers: { apikey: cfg.key, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' });
      const d = r.ok ? await r.json() : null;
      if (d && Array.isArray(d.iceServers) && d.relay) { cfg.ice.length = base; d.iceServers.forEach(x => cfg.ice.push(x)); }
    } catch { /* STUN seul */ }
    setTimeout(turn, 50 * 60 * 1000);
  }
  if (cfg.url && cfg.key) setTimeout(turn, 3000);

  /* ---- Fenêtre d’appel : réduire / agrandir, raccrocher toujours possible, caméra avant/arrière, partage d’écran ---- */
  const SOC = () => window.SOC;
  const fr = () => SOC() && SOC().lang === 'fr';
  const T = (a, b) => (fr() ? a : b);
  const mk = (tag, cls, txt, attrs) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; for (const k in attrs || {}) n.setAttribute(k, attrs[k]); return n; };
  // « Raccrocher » = le bouton rouge de la barre d’appel (Annuler, Refuser ou Fin selon l’étape). Il reste dans la page même quand la fenêtre est réduite.
  const hangup = el => { const b = el.querySelector('.cbtns .cbtn.end'); if (b) b.click(); };
  function setMini(el, on) {
    el.classList.toggle('mini', on);
    const m = el.querySelector('.fx-min'); if (m) { m.textContent = on ? '⤢' : '⌄'; m.setAttribute('aria-label', on ? T('Agrandir', 'Expand') : T('Réduire', 'Minimize')); }
    if (!on) { el.style.left = el.style.top = el.style.right = el.style.bottom = ''; }
  }
  function wire(el) {
    el.dataset.fx = '1';
    // bouton « réduire » : hors de la barre de boutons d’appel (calls.js reconstruit cette barre à chaque étape)
    const min = mk('button', 'fx-min', '⌄', { type: 'button', 'aria-label': T('Réduire', 'Minimize') });
    min.onclick = () => setMini(el, !el.classList.contains('mini'));
    // barre de la mini-fenêtre : raccrocher et agrandir
    const bar = mk('div', 'fx-mbar');
    const end = mk('button', 'fx-mend', '', { type: 'button', 'aria-label': T('Raccrocher', 'Hang up') });
    const ic = SOC().ico && SOC().ico('hangup'); if (ic) end.append(ic); else end.textContent = '✕';
    end.onclick = ev => { ev.stopPropagation(); hangup(el); };
    const big = mk('button', 'fx-mbig', '⤢', { type: 'button', 'aria-label': T('Agrandir', 'Expand') });
    big.onclick = ev => { ev.stopPropagation(); setMini(el, false); };
    bar.append(end, big);
    el.append(min, bar);
    // glisser la mini-fenêtre ; un simple toucher l’agrandit
    let d = null, moved = 0;
    el.addEventListener('pointerdown', ev => { if (!el.classList.contains('mini') || ev.target.closest('button')) return; const r = el.getBoundingClientRect(); d = { x: ev.clientX - r.left, y: ev.clientY - r.top, sx: ev.clientX, sy: ev.clientY }; moved = 0; try { el.setPointerCapture(ev.pointerId); } catch { /* ok */ } });
    el.addEventListener('pointermove', ev => { if (!d) return; moved = Math.max(moved, Math.abs(ev.clientX - d.sx) + Math.abs(ev.clientY - d.sy)); if (moved < 8) return; el.style.left = Math.max(0, Math.min(innerWidth - el.offsetWidth, ev.clientX - d.x)) + 'px'; el.style.top = Math.max(0, Math.min(innerHeight - el.offsetHeight, ev.clientY - d.y)) + 'px'; el.style.right = el.style.bottom = 'auto'; });
    el.addEventListener('pointerup', () => { if (d && moved < 8) setMini(el, false); d = null; });
    el.addEventListener('pointercancel', () => { d = null; });
  }

  // caméra avant / arrière : on remplace la piste vidéo envoyée, sans renégocier l’appel
  async function flip(btn) {
    const c = SOC().callActive && SOC().callActive(); if (!c || !c.pc || !c.local) return;
    const old = c.local.getVideoTracks()[0]; if (!old) return;
    const want = (old.getSettings().facingMode === 'environment') ? 'user' : 'environment';
    btn.disabled = true;
    try {
      const ns = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: want }, width: { ideal: 640 }, height: { ideal: 480 } } });
      const nt = ns.getVideoTracks()[0], snd = c.pc.getSenders().find(s => s.track && s.track.kind === 'video');
      if (snd) await snd.replaceTrack(nt);
      c.local.removeTrack(old); old.stop(); c.local.addTrack(nt);
      c.ui.localV.srcObject = c.local; c.ui.localV.classList.toggle('back', want === 'environment');
    } catch { SOC().toast(T('Impossible de changer de caméra.', 'Could not switch camera.')); }
    btn.disabled = false;
  }
  // partage d’écran (ordinateur)
  async function share(btn) {
    const c = SOC().callActive && SOC().callActive(); if (!c || !c.pc || !c.local) return;
    const snd = c.pc.getSenders().find(s => s.track && s.track.kind === 'video'); if (!snd) return;
    if (c.fxShare) { c.fxShare.stop(); c.fxShare.dispatchEvent(new Event('ended')); return; }
    try {
      const ds = await navigator.mediaDevices.getDisplayMedia({ video: true }), nt = ds.getVideoTracks()[0], cam = c.local.getVideoTracks()[0];
      c.fxShare = nt; await snd.replaceTrack(nt); btn.classList.add('on');
      nt.addEventListener('ended', async () => { if (!c.fxShare) return; c.fxShare = null; btn.classList.remove('on'); try { await snd.replaceTrack(cam); } catch { /* appel terminé */ } });
    } catch { /* partage annulé */ }
  }
  function extras(el) {
    const bar = el.querySelector('.cbtns'); if (!bar || bar.querySelector('.fx-x')) return;
    const c = SOC().callActive && SOC().callActive(); if (!c || c.kind !== 'video' || c.state !== 'connected') return;
    const mkb = (icon, label, run) => { const b = mk('button', 'cbtn fx-x', '', { type: 'button', 'aria-label': label }); b.append(mk('span', 'fx-xi', icon), mk('small', '', label)); b.onclick = () => run(b); return b; };
    const end = bar.querySelector('.cbtn.end');
    const list = [mkb('🔄', T('Caméra', 'Flip'), flip)];
    if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent)) list.push(mkb('🖥', T('Écran', 'Screen'), share));
    list.forEach(b => (end ? bar.insertBefore(b, end) : bar.append(b)));
  }
  new MutationObserver(() => {
    document.querySelectorAll('.callscreen:not([data-fx])').forEach(wire);
    document.querySelectorAll('.callscreen.live:not(.ended)').forEach(extras);
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
})();

/* ---------- Statuts (stories) : 2 actifs gratuits, davantage avec Premium ---------- */
(() => {
  const FREE = 2, PREMIUM = 10;
  const wait = setInterval(() => {
    const e = window.SOC; if (!e || !e.toast) return; clearInterval(wait);
    e.fxStoryLimits = { free: FREE, premium: PREMIUM };
    // appelé avant l’ouverture de l’éditeur : n = nombre de statuts actifs de l’utilisateur
    e.fxStoryOk = n => {
      const prem = !!(e.isPrem && e.S && e.S.me && e.isPrem(e.S.me)), max = prem ? PREMIUM : FREE, fr = e.lang === 'fr';
      if (n < max) return true;
      e.toast(prem ? (fr ? 'Tu as atteint ' + max + ' statuts actifs. Attends qu’un statut expire ou supprime-en un.' : 'You reached ' + max + ' active statuses. Wait for one to expire or delete one.')
        : (fr ? 'Tu peux avoir ' + FREE + ' statuts actifs. Passe à Premium pour en publier jusqu’à ' + PREMIUM + '.' : 'You can have ' + FREE + ' active statuses. Go Premium to post up to ' + PREMIUM + '.'));
      return false;
    };
  }, 200);
})();
