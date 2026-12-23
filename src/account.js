'use strict';
/* FANOGram 4.5 : mot de passe oublié (code de récupération), invitations (lien, partage, récompense) et liens de profil /@pseudo.
   Chargé après e2e.js. Aucune dépendance. */
(() => {
const e = window.SOC;
if (!e || !e.h) return;
const { h, toast, modal, closeModal, db, S } = e;
const L = (fr, en) => (e.lang === 'fr' ? fr : en);
const CFG = window.SOCIAL_CONFIG || {}, API = (CFG.url || '').replace(/\/+$/, ''), KEY = CFG.key;
const NAME = /^[A-Za-z0-9_.]{1,32}$/;
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* plein */ } };
const note = (t, cls = 'muted small') => h('p', { class: cls }, t);
const anon = async (path, body) => {
  try { const r = await fetch(API + path, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch { /* vide */ } return { ok: r.ok, status: r.status, json: j }; }
  catch { return { ok: false, status: 0, json: null }; }
};

/* ---------- Lien reçu : /@pseudo ou ?invite=pseudo ---------- */
const m = location.pathname.match(/^\/@([A-Za-z0-9_.]{1,32})\/?$/), q = new URLSearchParams(location.search).get('invite');
const fromLink = (m && m[1]) || (q && NAME.test(q) ? q : null);
let visit = m ? m[1] : null;
if (fromLink) put('fano.invite', fromLink.toLowerCase());
if (m || q) { try { history.replaceState(null, '', '/'); } catch { /* ignoré */ } }

/* ---------- Mot de passe oublié ---------- */
function forgot() {
  const user = h('input', { placeholder: L('Pseudo (le nom que tu tapes pour te connecter)', 'Username (the one you type to log in)'), autocapitalize: 'off', autocomplete: 'username', 'aria-label': L('Pseudo', 'Username') });
  const code = h('input', { placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX', autocapitalize: 'characters', autocomplete: 'off', 'aria-label': L('Code de récupération', 'Recovery code') });
  const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: L('Nouveau mot de passe (8 caractères minimum)', 'New password (8+ characters)'), 'aria-label': L('Nouveau mot de passe', 'New password') });
  const err = h('p', { class: 'msg err' });
  const go = h('button', { class: 'btn primary wide', type: 'submit' }, L('Changer mon mot de passe', 'Change my password'));
  modal(L('Mot de passe oublié', 'Forgot password'), h('form', { class: 'form', onsubmit: async ev => {
    ev.preventDefault(); err.textContent = '';
    const c = e.e2e ? e.e2e.codeFormat.norm(code.value) : code.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!user.value.trim() || c.length !== 20) { err.textContent = L('Saisis ton pseudo et ton code de 20 signes.', 'Enter your username and your 20-character code.'); return; }
    if (pw.value.length < 8) { err.textContent = L('Le mot de passe doit faire au moins 8 caractères.', 'The password needs at least 8 characters.'); return; }
    go.disabled = true;
    const r = await anon('/functions/v1/recover-account', { username: user.value.trim(), code: c, password: pw.value });
    if (r.ok && r.json && r.json.ok) { closeModal(); toast(L('Mot de passe changé ✓ Connecte-toi avec le nouveau.', 'Password changed ✓ Log in with the new one.')); return; }
    const why = r.json && r.json.error;
    err.textContent = why === 'rate' ? L('Trop d’essais. Réessaie dans une heure.', 'Too many attempts. Try again in an hour.')
      : why === 'weak_password' ? L('Mot de passe trop court ou trop long (8 à 72 caractères).', 'Password too short or too long (8–72 characters).')
      : r.status === 0 ? L('Réseau indisponible.', 'Network unavailable.')
      : L('Pseudo ou code incorrect.', 'Wrong username or code.');
    go.disabled = false;
  } },
    note(L('Saisis le code de récupération que tu as noté en activant le chiffrement.', 'Enter the recovery code you saved when you turned on encryption.'), 'muted'),
    user, code, pw, err, go,
    note(L('Pas de code ? Il n’est affiché qu’une seule fois, dans Plus ▸ Chiffrement, quand tu es connecté·e. Sans lui, il n’existe aucun autre moyen de récupérer le compte.', 'No code? It is only shown once, in Plus ▸ Encryption, while you are logged in. Without it there is no other way to recover the account.'))));
  setTimeout(() => user.focus(), 60);
}

/* ---------- Langue : un seul bouton discret au lieu de neuf boutons en ligne (qui élargissaient la page sur téléphone) ---------- */
function openLang(opts) {
  modal('Langue · Language', h('div', { class: 'fx-langs' }, opts.map(o => h('button', { type: 'button', class: 'fx-langopt' + (o.on ? ' on' : ''), onclick: () => { closeModal(); o.btn.click(); } }, o.name + (o.on ? '  ✓' : '')))));
}
function langButton(form) {
  const sw = form.querySelector('.langsw'); if (!sw) return;
  const opts = [...sw.querySelectorAll('button')].map(b => ({ btn: b, name: b.textContent, on: b.classList.contains('on') }));
  const cur = opts.find(o => o.on) || opts[0]; if (!cur) return;
  let b = form.querySelector('#fx-lang');
  if (!b) { b = h('button', { id: 'fx-lang', class: 'fx-lang', type: 'button', 'aria-haspopup': 'dialog' }); sw.before(b); }
  b.onclick = () => openLang([...sw.querySelectorAll('button')].map(x => ({ btn: x, name: x.textContent, on: x.classList.contains('on') })));
  b.textContent = '🌐 ' + cur.name + ' ▾';
  b.setAttribute('aria-label', 'Langue · Language : ' + cur.name);
  sw.hidden = true;
}

/* ---------- Bannière d'invitation et lien « mot de passe oublié » sur l'écran de connexion ---------- */
let inviteInfo = null, inviteAsked = false;
function decorate() {
  const form = document.querySelector('form.authcard');
  if (!form) return;
  // le champ téléphone existe aussi (caché) sur l'écran de connexion : on ne montre le lien que s'il n'est pas visible
  const ph = form.querySelector('#fx-phone'), signup = !!ph && ph.offsetParent !== null;
  let link = form.querySelector('#fx-forgot');
  if (!link) {
    const submit = form.querySelector('button[type=submit]');
    if (submit) { link = h('button', { id: 'fx-forgot', class: 'linkbtn', type: 'button', onclick: forgot }, L('Mot de passe oublié ?', 'Forgot password?')); submit.after(link); }
  }
  if (link) link.hidden = signup;
  langButton(form);
  if (!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) && !window.matchMedia("(display-mode: standalone)").matches && !form.querySelector("#fx-install")) {
    const lb = form.querySelector("#fx-lang");
    if (lb) lb.before(h("a", { id: "fx-install", class: "fx-lang", href: "/install" }, "📲 " + L("Installer l’application", "Install the app")));
  }
  const who = get('fano.invite');
  if (who && !form.querySelector('.fx-invite')) {
    const txt = h('span', {}, L('Crée ton compte : 3 jours de Premium offerts pour vous deux.', 'Create your account: 3 days of Premium for both of you.'));
    const title = h('b', {}, '👋 ' + L('@{0} t’invite sur FANOGram', '@{0} invites you to FANOGram').replace('{0}', who));
    form.prepend(h('div', { class: 'fx-invite' }, title, txt));
    if (!inviteAsked) {
      inviteAsked = true;
      anon('/rest/v1/rpc/public_profile', { p_username: who }).then(r => {
        const p = r.json && r.json[0];
        if (p) { inviteInfo = p; title.textContent = '👋 ' + L('{0} (@{1}) t’invite sur FANOGram', '{0} (@{1}) invites you to FANOGram').replace('{0}', p.pseudo).replace('{1}', p.username); }
        else if (r.ok) { put('fano.invite', null); const b = document.querySelector('.fx-invite'); if (b) b.remove(); }
      });
    }
  }
}
let queued = false;
new MutationObserver(() => { if (queued) return; queued = true; setTimeout(() => { queued = false; decorate(); }, 150); }).observe(document.body, { childList: true, subtree: true });
decorate(); setInterval(decorate, 1500);

/* ---------- Après connexion : récompense d'invitation, ouverture d'un profil reçu par lien ---------- */
let claiming = false, opening = false;
async function afterLogin() {
  if (!S.me || document.body.classList.contains('auth')) return;
  const who = get('fano.invite');
  if (who && !claiming) {
    claiming = true;
    try {
      const r = await db('rpc/claim_invite', { method: 'POST', body: { p_username: who } });
      if (r && r.reason === 'no_profile') { /* profil pas encore créé : on réessaie */ }
      else {
        put('fano.invite', null);
        if (r && r.ok) toast('🎁 ' + L('Bienvenue ! {0} jours de Premium offerts grâce à {1}.', 'Welcome! {0} days of Premium thanks to {1}.').replace('{0}', r.days).replace('{1}', r.inviter));
      }
    } catch { /* réseau : on réessaie plus tard */ }
    claiming = false;
  }
  if (visit && !opening && !(document.querySelector('#modal') || { childElementCount: 0 }).childElementCount && e.showProfile) {
    opening = true; const name = visit.toLowerCase(); visit = null;
    try {
      const rows = await db(`profiles?username=ilike.${encodeURIComponent(name)}&select=id,username&limit=5`);
      const hit = (rows || []).find(p => String(p.username).toLowerCase() === name);
      if (hit && hit.id !== S.me.id) e.showProfile(hit.id); else if (!hit) toast(L('Profil introuvable.', 'Profile not found.'));
    } catch { /* ignoré */ }
    opening = false;
  }
}
setInterval(afterLogin, 4000);

/* ---------- Inviter des amis ---------- */
async function inviteDialog() {
  if (!S.me || !S.me.username) { toast(L('Choisis d’abord un nom d’utilisateur (Réglages).', 'Choose a username first (Settings).')); return; }
  const link = location.origin + '/@' + S.me.username;
  const text = L('Rejoins-moi sur FANOGram : ', 'Join me on FANOGram: ') + link;
  const open = url => window.open(url, '_blank', 'noopener');
  const stat = note('');
  const rows = [
    h('button', { class: 'btn primary wide', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(link); toast(L('Lien copié ✓', 'Link copied ✓')); } catch { toast(L('Copie impossible : sélectionne le lien à la main.', 'Could not copy: select the link by hand.')); } } }, L('Copier le lien', 'Copy link')),
    navigator.share ? h('button', { class: 'btn wide', type: 'button', onclick: () => navigator.share({ title: 'FANOGram', text: L('Rejoins-moi sur FANOGram', 'Join me on FANOGram'), url: link }).catch(() => {}) }, L('Partager…', 'Share…')) : '',
    h('button', { class: 'btn wide', type: 'button', onclick: () => open('https://wa.me/?text=' + encodeURIComponent(text)) }, 'WhatsApp'),
    h('button', { class: 'btn wide', type: 'button', onclick: () => open('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(L('Rejoins-moi sur FANOGram', 'Join me on FANOGram'))) }, 'Telegram'),
    h('button', { class: 'btn wide', type: 'button', onclick: () => { location.href = 'sms:?&body=' + encodeURIComponent(text); } }, 'SMS')
  ];
  modal(L('Inviter des amis', 'Invite friends'),
    note(L('Pour chaque ami qui crée son compte avec ton lien : 3 jours de Premium offerts pour vous deux (jusqu’à 10 amis par mois). Vous êtes aussi ajoutés l’un à l’autre en contacts.', 'For every friend who creates an account with your link: 3 days of Premium for you both (up to 10 friends a month). You are also added to each other’s contacts.'), 'muted'),
    h('div', { class: 'inv-link', tabindex: 0 }, link), ...rows, stat);
  try {
    const r = await db(`invite_claims?inviter_id=eq.${S.me.id}&select=rewarded`);
    if (Array.isArray(r)) stat.textContent = r.length ? L('Amis arrivés grâce à toi : {0}', 'Friends who joined through you: {0}').replace('{0}', r.length) : L('Personne n’a encore rejoint avec ton lien.', 'Nobody has joined with your link yet.');
  } catch { /* ignoré */ }
}

/* ---------- Entrées du menu Plus ---------- */
const IC = { invite: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c0-3.500 3-6 6.500-6s6.500 2.500 6.500 6"/><path d="M19 8v6M16 11h6"/>' };
const prevTiles = e.plusTiles;
e.plusTiles = (a, g) => [...(prevTiles ? prevTiles(a, g) : []), { cls: 'c12', icon: IC.invite, label: L('Inviter des amis', 'Invite friends'), run: inviteDialog }];
/* ---------- Installer l'application (Android, PC : invite du navigateur ; iPhone / iPad : mode d'emploi) ---------- */
let deferred = null;
window.addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); deferred = ev; });
window.addEventListener('appinstalled', () => { deferred = null; toast(L('Application installée ✓', 'App installed ✓')); });
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
async function installApp() {
  if (deferred) { const d = deferred; deferred = null; d.prompt(); try { await d.userChoice; } catch { /* ignoré */ } return; }
  const steps = isApple
    ? [L('1. Ouvre cette page dans Safari.', '1. Open this page in Safari.'), L('2. Touche le bouton Partager (le carré avec la flèche).', '2. Tap the Share button (the square with an arrow).'), L('3. Choisis « Sur l’écran d’accueil », puis « Ajouter ».', '3. Choose “Add to Home Screen”, then “Add”.')]
    : [L('1. Ouvre le menu du navigateur (⋮ ou …).', '1. Open the browser menu (⋮ or …).'), L('2. Choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».', '2. Choose “Install app” or “Add to Home screen”.')];
  modal(L('Installer FANOGram', 'Install FANOGram'), ...steps.map(s => note(s, 'muted')));
}
const prevTiles2 = e.plusTiles;
e.plusTiles = (a, g) => [...(prevTiles2 ? prevTiles2(a, g) : []), ...(standalone() ? [] : [{ cls: 'c12', icon: '<path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M5 19h14"/>', label: L('Installer l’application', 'Install the app'), run: installApp }])];
e.account = { inviteDialog, forgot, installApp, version: '1.1' };
})();
