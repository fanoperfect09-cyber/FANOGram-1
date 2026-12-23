'use strict';
/* FANOGram Auth+ : connexion par code e-mail (avec repli nom d'utilisateur + code), téléphone obligatoire
   (jamais de code SMS), finalisation du compte et recherche de contacts. Chargé après screens.js. */
(() => {
  const e = window.SOC;
  if (!e) return;
  const { h, modal, closeModal, toast } = e;
  const L = (fr, en) => (e.lang === 'fr' ? fr : en);
  const CFG = window.SOCIAL_CONFIG || {}, API = (CFG.url || '').replace(/\/+$/, ''), KEY = CFG.key;
  const sess = () => { try { return JSON.parse(localStorage.getItem('social.session')); } catch { return null; } };
  const api = async (path, { method = 'GET', body, token } = {}) => {
    try {
      const r = await fetch(API + path, { method, headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
      let json = null; try { json = await r.json(); } catch { /* corps vide */ }
      return { ok: r.ok, status: r.status, json };
    } catch { return { ok: false, status: 0, json: null }; }
  };
  const msgOf = r => (r.json && (r.json.msg || r.json.message || r.json.error_description || r.json.error)) || (r.status ? 'Erreur ' + r.status : L('Réseau indisponible.', 'Network unavailable.'));
  const tokenNow = () => { const s = sess(); return s && s.access_token; };

  /* ---------- Téléphone : toujours avec l'indicatif du pays ---------- */
  const cleanPhone = v => {
    let s = String(v || '').trim().replace(/^00/, '+');
    if (!/^\+/.test(s)) return null;
    const d = s.replace(/\D/g, '');
    return d.length >= 8 && d.length <= 15 ? '+' + d : null;
  };
  const PHONE_HELP = L('Numéro avec l’indicatif du pays, par exemple +33612345678. Il ne sert qu’à retrouver tes contacts : aucun code SMS n’est envoyé.', 'Number with country code, e.g. +33612345678. It is only used to find your contacts: no SMS code is ever sent.');
  const savePhone = async phone => {
    const r = await api('/rest/v1/rpc/sx_set_phone', { method: 'POST', token: tokenNow(), body: { p_phone: phone } });
    if (!r.ok) throw new Error(msgOf(r));
  };

  /* ---------- Inscription : numéro obligatoire ---------- */
  const origUp = e.signUp;
  if (origUp) {
    e.signUp = async function (u, p, mail) {
      const input = document.querySelector('#fx-phone'), phone = cleanPhone(input && input.value);
      if (!phone) throw new Error(L('Le numéro de téléphone est obligatoire, avec l’indicatif (ex. +33612345678).', 'A phone number with country code is required (e.g. +33612345678).'));
      const res = await origUp.call(e, u, p, mail);
      try { await savePhone(phone); } catch (x) { sessionStorage.setItem('fx.phoneErr', x.message); }   // le portail de finalisation le redemandera
      return res;
    };
  }

  /* ---------- Connexion par code e-mail ---------- */
  const SAVE = r => {
    const j = r.json || {};
    localStorage.setItem('social.session', JSON.stringify({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1e3) + (j.expires_in || 3600), user_id: j.user && j.user.id }));
  };
  function emailFlow() {
    const mail = h('input', { type: 'email', autocomplete: 'email', placeholder: 'toi@exemple.com', 'aria-label': 'E-mail' });
    const note = h('p', { class: 'muted small' }, L('Nous t’envoyons un code à saisir ici. Si tu n’as pas reçu le code, vérifie les courriers indésirables.', 'We email you a code to type here. If you do not get it, check your spam folder.'));
    const err = h('p', { class: 'msg err' });
    const go = h('button', { class: 'btn primary wide', type: 'submit' }, L('Envoyer le code', 'Send code'));
    const form = h('form', { class: 'form', onsubmit: async ev => {
      ev.preventDefault(); const email = mail.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = L('Adresse e-mail invalide.', 'Invalid e-mail address.'); return; }
      go.disabled = true; err.textContent = '';
      const r = await api('/auth/v1/otp', { method: 'POST', body: { email, create_user: true } });
      if (!r.ok) {
        const limited = r.status === 429 || /rate.?limit|too many|over_email/i.test(JSON.stringify(r.json || {}));
        if (limited) { closeModal(); toast(L('Trop d’e-mails envoyés pour le moment. Utilise ton nom d’utilisateur et ton code secret (crée un compte si besoin).', 'Too many e-mails right now. Use your username and secret code instead (create an account if needed).')); return; }
        err.textContent = msgOf(r); go.disabled = false; return;
      }
      step2(email);
    } }, mail, note, err, go);
    modal(L('Continuer avec un code par e-mail', 'Continue with an e-mail code'), form);
    setTimeout(() => mail.focus(), 50);
  }
  function step2(email) {
    const code = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 10, placeholder: '123456', 'aria-label': L('Code reçu', 'Code') });
    const err = h('p', { class: 'msg err' });
    const go = h('button', { class: 'btn primary wide', type: 'submit' }, L('Se connecter', 'Log in'));
    const form = h('form', { class: 'form', onsubmit: async ev => {
      ev.preventDefault(); const token = code.value.replace(/\D/g, '');
      if (token.length < 6) { err.textContent = L('Saisis le code reçu par e-mail.', 'Enter the code from your e-mail.'); return; }
      go.disabled = true; err.textContent = '';
      const r = await api('/auth/v1/verify', { method: 'POST', body: { type: 'email', email, token } });
      if (!r.ok || !r.json || !r.json.access_token) {
        const r2 = await api('/auth/v1/verify', { method: 'POST', body: { type: 'signup', email, token } });   // première connexion : confirmation d'inscription
        if (r2.ok && r2.json && r2.json.access_token) { SAVE(r2); location.reload(); return; }
        err.textContent = L('Code incorrect ou expiré.', 'Wrong or expired code.'); go.disabled = false; return;
      }
      SAVE(r); location.reload();
    } }, h('p', { class: 'muted' }, L('Code envoyé à ', 'Code sent to ') + email), code, err, go,
      h('button', { class: 'linkbtn', type: 'button', onclick: emailFlow }, L('Changer d’e-mail', 'Use another e-mail')));
    closeModal(); modal(L('Saisis le code', 'Enter the code'), form);
    setTimeout(() => code.focus(), 50);
  }

  /* ---------- Habillage de l'écran de connexion / d'inscription ---------- */
  const EMAIL_LOGIN = false;   // passer à true quand l'envoi d'e-mails (Brevo) fonctionne : réaffiche le bouton et le champ e-mail
  function decorateAuth() {
    const form = document.querySelector('form.authcard');
    if (!form) return;
    const emailIn = form.querySelector('input[type=email]');
    if (emailIn && !form.querySelector('#fx-phone')) {
      const ph = h('input', { id: 'fx-phone', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: L('Téléphone (+33…) — obligatoire', 'Phone (+33…) — required'), 'aria-label': L('Téléphone', 'Phone') });
      ph.className = emailIn.className;
      emailIn.after(ph, h('p', { class: 'muted small', id: 'fx-phone-help' }, PHONE_HELP));
    }
    // « Continuer avec le numéro de téléphone » promettait un SMS : on le remplace par le code e-mail
    const btn = [...form.querySelectorAll('button')].find(b => /phone number|numéro de téléphone/i.test(b.textContent));
    if (btn && !btn.dataset.fx) { btn.dataset.fx = '1'; if (EMAIL_LOGIN) { btn.textContent = L('Continuer avec un code par e-mail', 'Continue with an e-mail code'); btn.onclick = emailFlow; } else btn.remove(); }
    // sans envoi d'e-mails, le champ e-mail ne servirait à rien : on ne le demande pas (moins de données collectées)
    if (!EMAIL_LOGIN && emailIn && emailIn.style.display !== 'none') { emailIn.value = ''; emailIn.style.display = 'none'; }
  }

  /* ---------- Finalisation du compte : nom d'utilisateur, code secret, téléphone ---------- */
  let gateOpen = false, lastGate = 0;
  async function gate() {
    const s = sess(); if (!s || !s.access_token || gateOpen || Date.now() - lastGate < 20000) return;
    const md = document.querySelector('#modal'); if (md && md.childElementCount) return;
    lastGate = Date.now();
    const uid = s.user_id, token = s.access_token;
    const [pr, pv, au] = await Promise.all([
      api(`/rest/v1/profiles?id=eq.${uid}&select=username,pseudo`, { token }),
      api(`/rest/v1/profile_private?user_id=eq.${uid}&select=phone`, { token }),
      api('/auth/v1/user', { token })
    ]);
    if (!pr.ok || !pv.ok || !Array.isArray(pr.json) || !pr.json[0]) return;
    const needUser = !pr.json[0].username, needPhone = !(pv.json && pv.json[0] && pv.json[0].phone);
    const realMail = au.ok && au.json && au.json.email && !/@hackerconnect\.app$/i.test(au.json.email);
    const needCode = needUser && realMail;           // compte créé par e-mail : il faut aussi un code secret pour le nom d'utilisateur
    if (!needUser && !needPhone) return;
    gateOpen = true;
    const user = h('input', { placeholder: L('Nom d’utilisateur unique (ex. alice_92)', 'Unique username (e.g. alice_92)'), autocapitalize: 'off', maxlength: 32, 'aria-label': L('Nom d’utilisateur', 'Username') });
    const code = h('input', { type: 'password', autocomplete: 'new-password', placeholder: L('Code secret (6 caractères minimum)', 'Secret code (6+ characters)'), 'aria-label': L('Code secret', 'Secret code') });
    const phone = h('input', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '+33612345678', 'aria-label': L('Téléphone', 'Phone') });
    const err = h('p', { class: 'msg err' }, sessionStorage.getItem('fx.phoneErr') || ''); sessionStorage.removeItem('fx.phoneErr');
    const go = h('button', { class: 'btn primary wide', type: 'submit' }, L('Terminer', 'Finish'));
    const form = h('form', { class: 'form', onsubmit: async ev => {
      ev.preventDefault(); err.textContent = ''; go.disabled = true;
      try {
        let u = '';
        if (needUser) {
          u = user.value.trim().replace(/^@/, '');
          if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u)) throw new Error(L('Nom d’utilisateur : 4 à 32 caractères, lettres, chiffres et _, en commençant par une lettre.', 'Username: 4–32 characters, letters, digits and _, starting with a letter.'));
          if (needCode && code.value.length < 6) throw new Error(L('Le code secret doit faire au moins 6 caractères.', 'The secret code needs at least 6 characters.'));
        }
        let ph = null;
        if (needPhone) { ph = cleanPhone(phone.value); if (!ph) throw new Error(L('Téléphone invalide : indique l’indicatif (ex. +33612345678).', 'Invalid phone: include the country code (e.g. +33612345678).')); }
        if (needUser) {
          const r = await api(`/rest/v1/profiles?id=eq.${uid}`, { method: 'PATCH', token, body: { username: u } });
          if (!r.ok) throw new Error(r.status === 409 || /duplicate|unique/i.test(JSON.stringify(r.json || {})) ? L('Ce nom d’utilisateur est déjà pris.', 'This username is already taken.') : msgOf(r));
          if (needCode) { const p = await api('/auth/v1/user', { method: 'PUT', token, body: { password: code.value } }); if (!p.ok) throw new Error(msgOf(p)); }
        }
        if (ph) await savePhone(ph);
        gateOpen = false; closeModal(); toast(L('Compte finalisé ✓', 'Account ready ✓')); setTimeout(() => location.reload(), 600);
      } catch (x) { err.textContent = x.message; go.disabled = false; }
    } }, h('p', { class: 'muted' }, L('Dernière étape pour utiliser FANOGram.', 'One last step to use FANOGram.')),
      needUser ? user : '', needCode ? code : '', needPhone ? phone : '', needPhone ? h('p', { class: 'muted small' }, PHONE_HELP) : '', err, go);
    modal(L('Finaliser ton compte', 'Finish your account'), form);
    const md2 = document.querySelector('#modal'); if (md2) new MutationObserver(() => { if (!document.querySelector('#modal').childElementCount) gateOpen = false; }).observe(md2, { childList: true });
  }

  /* ---------- Retrouver mes contacts ---------- */
  const CC = ['1', '7', '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49', '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98', '212', '213', '216', '218', '220', '221', '223', '224', '225', '226', '227', '228', '229', '233', '234', '235', '236', '237', '238', '239', '240', '241', '242', '243', '244', '250', '251', '254', '255', '256', '257', '258', '260', '261', '351', '352', '353', '354', '355', '358', '359', '370', '371', '380', '381', '385', '386', '420', '421', '961', '962', '966', '971', '972', '973', '974'];
  async function myCode() {
    const s = sess(); if (!s) return '';
    const r = await api(`/rest/v1/profile_private?user_id=eq.${s.user_id}&select=phone`, { token: s.access_token });
    const d = r.json && r.json[0] && String(r.json[0].phone || '').replace(/\D/g, '');
    return d ? CC.filter(c => d.startsWith(c)).sort((a, b) => b.length - a.length)[0] || '' : '';
  }
  async function findContacts() {
    const dflt = h('input', { value: await myCode(), maxlength: 4, inputmode: 'numeric', 'aria-label': L('Indicatif par défaut', 'Default country code'), style: 'width:70px' });
    const box = h('textarea', { rows: 5, placeholder: L('Un numéro par ligne (ex. +33612345678 ou 0612345678)', 'One number per line (e.g. +33612345678 or 0612345678)'), 'aria-label': L('Numéros', 'Numbers') });
    const out = h('div', { class: 'results inline tall' });
    const norm = v => { let s = String(v).trim(); if (!s) return null; const d = s.replace(/\D/g, ''); if (/^(\+|00)/.test(s)) return d.replace(/^00/, ''); if (d.length < 6) return null; return (dflt.value.replace(/\D/g, '') || '') + d.replace(/^0+/, ''); };
    const pick = navigator.contacts && navigator.contacts.select ? h('button', { class: 'btn wide', type: 'button', onclick: async () => {
      try { const list = await navigator.contacts.select(['name', 'tel'], { multiple: true }); box.value = list.flatMap(c => c.tel || []).join('\n'); } catch { /* annulé */ }
    } }, L('Choisir dans mes contacts', 'Pick from my contacts')) : '';
    const search = h('button', { class: 'btn primary wide', type: 'button', onclick: async ev => {
      const nums = [...new Set(box.value.split(/\n|,|;/).map(norm).filter(Boolean))].slice(0, 500);
      if (!nums.length) return toast(L('Ajoute au moins un numéro.', 'Add at least one number.'));
      ev.currentTarget.disabled = true; out.textContent = L('Recherche…', 'Searching…');
      const s = sess(), r = await api('/rest/v1/rpc/sx_find_contacts', { method: 'POST', token: s.access_token, body: { p_phones: nums } });
      ev.currentTarget.disabled = false;
      if (!r.ok) { out.textContent = msgOf(r); return; }
      const ids = (r.json || []).map(x => x.user_id);
      if (!ids.length) { out.textContent = L('Aucun de ces numéros n’est encore sur FANOGram.', 'None of these numbers are on FANOGram yet.'); return; }
      const p = await api(`/rest/v1/profiles?id=in.(${ids.join(',')})&select=id,pseudo,username`, { token: s.access_token });
      out.replaceChildren(...(p.json || []).map(u => h('div', { class: 'conv static' }, h('span', { class: 'cmid' }, h('span', { class: 'ct' }, u.pseudo), h('span', { class: 'cp' }, u.username ? '@' + u.username : '')),
        h('button', { class: 'mini', type: 'button', onclick: async b => { b.currentTarget.disabled = true; const a = await api('/rest/v1/contacts', { method: 'POST', token: s.access_token, body: { owner_id: s.user_id, contact_id: u.id } }); toast(a.ok || a.status === 409 ? L('Contact ajouté ✓', 'Contact added ✓') : msgOf(a)); } }, L('Ajouter', 'Add')))));
    } }, L('Chercher sur FANOGram', 'Find on FANOGram'));
    modal(L('Retrouver mes contacts', 'Find my contacts'), h('p', { class: 'muted small' }, L('Les numéros servent uniquement à cette recherche et ne sont pas conservés. Ton numéro n’est visible que par les personnes que tu as enregistrées ; les autres voient « numéro masqué ».', 'Numbers are only used for this search and are not stored. Your number is only visible to people you saved; everyone else sees “hidden number”.')),
      h('label', { class: 'muted small' }, L('Indicatif par défaut : +', 'Default country code: +')), dflt, pick, box, search, out);
  }
  e.findContacts = findContacts;

  /* ---------- Œil : afficher / cacher ce qu'on tape dans un champ mot de passe ---------- */
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20C5 20 1 12 1 12a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/></svg>';
  function eyes() {
    document.querySelectorAll('input[type=password]:not([data-eye])').forEach(inp => {
      if (!inp.parentNode) return;
      inp.dataset.eye = '1';
      const focused = document.activeElement === inp, wrap = h('span', { class: 'fx-pw' });
      const btn = h('button', { class: 'fx-eye', type: 'button', 'aria-label': L('Afficher le mot de passe', 'Show password'), title: L('Afficher / cacher', 'Show / hide') });
      btn.innerHTML = EYE;
      btn.addEventListener('click', () => {
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        btn.innerHTML = show ? EYE_OFF : EYE;
        btn.setAttribute('aria-label', show ? L('Cacher le mot de passe', 'Hide password') : L('Afficher le mot de passe', 'Show password'));
        inp.focus();
      });
      inp.replaceWith(wrap); wrap.append(inp, btn);
      if (focused) inp.focus();
    });
  }

  new MutationObserver(() => { decorateAuth(); eyes(); }).observe(document.body, { childList: true, subtree: true });
  setInterval(() => { if (!document.body.classList.contains('auth')) gate(); }, 5000);
  decorateAuth(); eyes();
})();
