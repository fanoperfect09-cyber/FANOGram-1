'use strict';
/* FANOGram 4.5 : chiffrement de bout en bout des TEXTES des messages privés, clés et code de récupération.
   - Chaque personne a une paire de clés P-256 créée sur son appareil. La clé privée ne quitte jamais l'appareil
     autrement qu'enveloppée (AES-GCM) par le code de récupération : le serveur ne peut pas la lire.
   - Un message est chiffré avec AES-256-GCM, clé dérivée (ECDH + HKDF) entre l'expéditeur et le destinataire.
   - Format du texte stocké : e2e1:<clé pub. expéditeur>.<clé pub. destinataire>.<iv>.<chiffré>
   - Hors périmètre (explicitement) : fichiers, photos, localisation, sondages, groupes, canaux, discussions avec des bots.
   Chargé après auth.js. Rien n'est chiffré tant que la personne n'a pas confirmé son code de récupération. */
(() => {
const e = window.SOC;
if (!e || !e.h || !window.crypto || !crypto.subtle || !window.indexedDB) return;
const { h, toast, modal, closeModal, db, S } = e;
const L = (fr, en) => (e.lang === 'fr' ? fr : en);
const ON = true;                      // interrupteur de secours : false = plus aucun envoi chiffré (la lecture continue)
const PFX = 'e2e1:', subtle = crypto.subtle, enc = new TextEncoder(), dec = new TextDecoder();
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 32 signes, sans I ni O
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const LOCKED_TXT = () => '🔒 ' + L('Message chiffré', 'Encrypted message');
const rpc = (name, body) => db('rpc/' + name, { method: 'POST', body: body || {} });

const b64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); };
const unb = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const cat = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const sha256hex = async s => [...new Uint8Array(await subtle.digest('SHA-256', enc.encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

/* ---------- Code de récupération ---------- */
const genCode = () => { const r = crypto.getRandomValues(new Uint8Array(20)); return [...r].map(b => ALPHA[b & 31]).join(''); };
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const fmtCode = c => normCode(c).replace(/(.{4})(?=.)/g, '$1-');
const validCode = c => new RegExp('^[' + ALPHA + ']{20}$').test(normCode(c));
const codeHash = c => sha256hex('fano-recovery-v1:' + normCode(c));
const wrapKey = async (code, salt) => {
  const base = await subtle.importKey('raw', enc.encode(normCode(code)), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: 200000, salt }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
};
const wrap = async (code, pkcs8) => {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKey(code, salt), pkcs8);
  return { wrapped: b64(cat(iv, new Uint8Array(ct))), salt: b64(salt) };
};
const unwrap = async (code, wrapped, saltB64) => {
  const raw = unb(wrapped);
  return subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, await wrapKey(code, unb(saltB64)), raw.subarray(12));   // échoue si le code est faux
};
const pubFromPrivate = async priv => {
  const j = await subtle.exportKey('jwk', priv), u = s => unb(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return b64(cat(new Uint8Array([4]), u(j.x), u(j.y)));
};

/* ---------- Stockage local de la clé (IndexedDB) ---------- */
const idb = () => new Promise((ok, ko) => { const r = indexedDB.open('fano-e2e', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const kget = async k => { const d = await idb(); return new Promise((ok, ko) => { const q = d.transaction('k').objectStore('k').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); }); };
const kput = async (k, v) => { const d = await idb(); return new Promise((ok, ko) => { const t = d.transaction('k', 'readwrite'); t.objectStore('k').put(v, k); t.oncomplete = () => ok(); t.onerror = () => ko(t.error); }); };
// demande au navigateur de ne pas effacer la clé quand il manque de place (évite de redemander le code)
const keep = () => { try { navigator.storage && navigator.storage.persist && navigator.storage.persist().catch(() => {}); } catch { /* ignoré */ } };
const kdel = async k => { const d = await idb(); return new Promise(ok => { const t = d.transaction('k', 'readwrite'); t.objectStore('k').delete(k); t.oncomplete = () => ok(); t.onerror = () => ok(); }); };

/* ---------- État ---------- */
const st = { uid: null, mode: 'unknown', priv: null, pub: null, vault: null };   // mode : unknown | none | ready | locked
let initP = null, lastInit = 0, shown = { none: false, locked: false };
const peers = new Map(), aesCache = new Map(), plainCache = new Map(), modeCache = new Map();

function resetState() { st.uid = null; st.mode = 'unknown'; st.priv = st.pub = st.vault = null; peers.clear(); aesCache.clear(); plainCache.clear(); modeCache.clear(); shown = { none: false, locked: false }; }

// Tous les appelants attendent la même lecture : avant, un second appel pendant une lecture en cours recevait « inconnu »
// et l'envoi était refusé à tort (« déverrouille le chiffrement »).
function init() {
  if (!S.me) return Promise.resolve();
  if (!initP) initP = doInit().finally(() => { initP = null; });
  return initP;
}
async function doInit() {
  const uid = S.me.id;
  try {
    const rows = await db(`user_keys?user_id=eq.${uid}&select=public_key,wrapped_private,wrap_salt,key_version`);
    const vault = Array.isArray(rows) && rows[0] || null, local = await kget(uid).catch(() => null);
    if (st.uid !== uid) resetState();
    st.uid = uid; st.vault = vault; st.priv = st.pub = null; lastInit = Date.now();
    // On n'efface jamais la clé de l'appareil ici : une réponse vide ou périmée du serveur ne doit pas obliger à ressaisir le code.
    if (!vault) st.mode = 'none';
    else if (local && local.priv && local.pub === vault.public_key) { st.priv = local.priv; st.pub = local.pub; st.mode = 'ready'; keep(); }
    else st.mode = 'locked';
  } catch { /* réseau indisponible : on garde l'état précédent et on réessaie au prochain passage */ }
}

/* ---------- Clés des correspondants ---------- */
async function peerKey(uid) {
  const c = peers.get(uid);
  if (c && Date.now() - c.at < (c.pub ? 600000 : 120000)) return c.pub ? c : null;
  const rows = await rpc('e2e_get_public_keys', { p_ids: [uid] });
  const r = Array.isArray(rows) && rows.find(x => x.user_id === uid);
  peers.set(uid, { pub: r ? r.public_key : null, ver: r ? r.key_version : 0, at: Date.now() });
  if (r) {
    const k = 'fano.e2e.pk.' + uid, prev = localStorage.getItem(k);
    if (prev && prev !== r.public_key) toast('🔒 ' + L('Le code de sécurité de {0} a changé (nouvel appareil ou chiffrement réinitialisé).', 'The security code of {0} changed (new device or encryption reset).').replace('{0}', e.nameOf ? e.nameOf(uid) : ''));
    try { localStorage.setItem(k, r.public_key); } catch { /* plein */ }
    return peers.get(uid);
  }
  return null;
}
async function aesFor(peerPub) {
  if (aesCache.has(peerPub)) return aesCache.get(peerPub);
  const pk = await subtle.importKey('raw', unb(peerPub), ECDH, false, []);
  const bits = await subtle.deriveBits({ name: 'ECDH', public: pk }, st.priv, 256);
  const hk = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode([st.pub, peerPub].sort().join('|')), info: enc.encode('fano-dm-v1') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  aesCache.set(peerPub, key); return key;
}
const convPeer = convId => { const c = (S.dmConvs || []).find(x => x.id === convId); return c && c.other; };

/* ---------- API utilisée par la messagerie ---------- */
// 'enc' : on chiffre · 'plain' : l'autre personne n'a pas activé le chiffrement · 'blocked' : il faut d'abord déverrouiller
async function mode(convId) {
  const other = convPeer(convId);
  if (!ON || !other) return 'plain';
  if (st.mode === 'unknown') await init();
  if (st.mode === 'unknown') return 'blocked';           // état inconnu : on n'envoie surtout pas en clair
  let pk = null;
  try { pk = await peerKey(other); } catch { return st.mode === 'none' ? 'plain' : 'blocked'; }
  if (!pk) return 'plain';
  const m = st.mode === 'ready' ? 'enc' : st.mode === 'locked' ? 'blocked' : 'plain';
  modeCache.set(convId, { m, at: Date.now() }); return m;
}
async function seal(convId, text) {
  const other = convPeer(convId), pk = other && await peerKey(other);
  if (st.mode !== 'ready' || !pk) throw new Error(L('Chiffrement indisponible pour cette discussion.', 'Encryption is unavailable for this chat.'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(convId + ':' + S.me.id) }, await aesFor(pk.pub), enc.encode(text));
  return PFX + st.pub + '.' + pk.pub + '.' + b64(iv) + '.' + b64(ct);
}
async function openText(v, cid, sender) {
  const ck = cid + '|' + sender + '|' + v;                  // la mémoire tient compte de la discussion et de l'expéditeur
  if (plainCache.has(ck)) return plainCache.get(ck);
  if (st.mode !== 'ready') return null;
  try {
    const [spub, rpub, iv, ct] = v.slice(PFX.length).split('.');
    if (!ct) return null;
    const peerPub = spub === st.pub ? rpub : rpub === st.pub ? spub : null;
    if (!peerPub) return null;                              // chiffré avec une ancienne clé de cet appareil
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb(iv), additionalData: enc.encode(cid + ':' + sender) }, await aesFor(peerPub), unb(ct));
    const txt = dec.decode(pt);
    if (plainCache.size > 4000) plainCache.clear();
    plainCache.set(ck, txt); return txt;
  } catch { return null; }
}
async function openRow(row, convId) {
  if (!row) return row;
  const cid = row.conversation_id || convId;
  for (const f of ['content', 'quote_text']) {
    const v = row[f];
    if (typeof v === 'string' && v.startsWith(PFX)) {
      row._e2e = 1;
      const t = cid && row.sender_id ? await openText(v, cid, row.sender_id) : null;
      if (t === null) { row._lock = 1; row[f] = f === 'content' ? LOCKED_TXT() : ''; } else row[f] = t;
    }
  }
  return row;
}
async function openRows(rows, convId) { if (Array.isArray(rows)) await Promise.all(rows.map(r => openRow(r, convId))); return rows; }
const isCipher = v => typeof v === 'string' && v.startsWith(PFX);

/* ---------- Écrans ---------- */
const busyModal = () => { const md = document.querySelector('#modal'); return !!(md && md.childElementCount); };
const note = (t, cls = 'muted small') => h('p', { class: cls }, t);
const warnBox = () => h('div', { class: 'e2e-warn', role: 'note' },
  h('b', {}, '⚠️ ' + L('À savoir', 'Good to know')),
  h('p', {}, L('Ce code s’affiche une seule fois, nous ne le gardons pas. Si tu perds ton téléphone ET ce code, personne (nous non plus) ne pourra récupérer tes messages chiffrés, ni changer ton mot de passe.', 'This code is shown once and we do not keep it. If you lose your phone AND this code, nobody (not even us) can recover your encrypted messages or reset your password.')),
  h('p', {}, L('Garde-le en lieu sûr : papier, gestionnaire de mots de passe. Tes messages en clair et ton compte ne sont pas concernés. Nous travaillons à rendre la récupération plus simple dans les prochaines versions.', 'Keep it somewhere safe: paper, password manager. Your non-encrypted messages and your account are not affected. We are working to make recovery easier in upcoming versions.')));
const bigBtn = (label, run, cls = 'btn primary wide') => h('button', { class: cls, type: 'button', onclick: run }, label);

function showCode(code, title, intro, onConfirm) {
  const pretty = fmtCode(code), last = pretty.split('-').pop();
  const box = h('div', { class: 'e2e-code', 'aria-label': L('Code de récupération', 'Recovery code') }, pretty);
  const chk = h('input', { maxlength: 4, autocomplete: 'off', autocapitalize: 'characters', placeholder: L('Dernier bloc : 4 signes', 'Last block: 4 characters'), 'aria-label': L('Dernier bloc du code', 'Last block of the code') });
  const err = h('p', { class: 'msg err' });
  const go = h('button', { class: 'btn primary wide', type: 'button', disabled: true }, L('J’ai noté mon code', 'I saved my code'));
  chk.addEventListener('input', () => { go.disabled = chk.value.trim().toUpperCase() !== last; });
  go.onclick = async () => { go.disabled = true; err.textContent = ''; try { await onConfirm(); closeModal(); } catch (x) { err.textContent = (x && x.message) || String(x); go.disabled = false; } };
  const copy = bigBtn(L('Copier', 'Copy'), async () => { try { await navigator.clipboard.writeText(pretty); toast(L('Code copié', 'Code copied')); } catch { toast(L('Copie impossible : note-le à la main.', 'Could not copy: write it down.')); } }, 'btn');
  const file = bigBtn(L('Télécharger', 'Download'), () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([`FANOGram — code de récupération\n\nPseudo : ${(S.me && (S.me.username || S.me.pseudo)) || ''}\nCode : ${pretty}\n\nGarde ce fichier hors de ton téléphone (papier, gestionnaire de mots de passe). Ne le partage avec personne : il permet de changer ton mot de passe et de relire tes messages chiffrés.\n`], { type: 'text/plain' })), download: 'FANOGram-code-de-recuperation.txt' });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }, 'btn');
  modal(title, note(intro, 'muted'), box, h('div', { class: 'e2e-row' }, copy, file),
    warnBox(),
    h('label', { class: 'muted small' }, L('Pour vérifier que tu l’as noté, recopie le dernier bloc :', 'To check you saved it, type the last block:')), chk, err, go);
}

async function setup(reset) {
  if (!S.me) return;
  const code = genCode();
  const pair = await subtle.generateKey(ECDH, true, ['deriveBits']);
  const pub = b64(await subtle.exportKey('raw', pair.publicKey)), w = await wrap(code, await subtle.exportKey('pkcs8', pair.privateKey));
  const intro = reset
    ? L('Voici ton nouveau code de récupération. Les anciens messages chiffrés ne pourront plus être relus ; les nouveaux le seront.', 'Here is your new recovery code. Old encrypted messages can no longer be read; new ones can.')
    : L('Ce code protège deux choses : le chiffrement de bout en bout de tes messages privés, et la récupération de ton compte si tu oublies ton mot de passe. Note-le maintenant.', 'This code protects two things: end-to-end encryption of your private messages, and recovering your account if you forget your password. Save it now.');
  showCode(code, reset ? L('Nouveau code de récupération', 'New recovery code') : L('Active le chiffrement', 'Turn on encryption'), intro, async () => {
    await rpc('recovery_set', { p_hash: await codeHash(code) });
    await rpc('e2e_publish', { p_public: pub, p_wrapped: w.wrapped, p_salt: w.salt });
    await kput(S.me.id, { priv: pair.privateKey, pub }); keep();
    st.priv = pair.privateKey; st.pub = pub; st.mode = 'ready'; st.vault = { public_key: pub }; aesCache.clear(); plainCache.clear(); modeCache.clear();
    toast('🔒 ' + L('Chiffrement activé', 'Encryption on'));
  });
}
async function regenCode() {
  if (st.mode !== 'ready') return;
  const code = genCode(), w = await wrap(code, await subtle.exportKey('pkcs8', st.priv));
  showCode(code, L('Nouveau code de récupération', 'New recovery code'), L('Ton ancien code ne fonctionnera plus. Tes clés et tes messages ne changent pas.', 'Your old code stops working. Your keys and messages do not change.'), async () => {
    await rpc('recovery_set', { p_hash: await codeHash(code) });
    await rpc('e2e_rewrap', { p_wrapped: w.wrapped, p_salt: w.salt });
    toast(L('Nouveau code enregistré ✓', 'New code saved ✓'));
  });
}
function offerSetup() {
  shown.none = true;
  const later = () => { snooze('fano.e2e.snooze'); closeModal(); };
  modal(L('Messages privés chiffrés', 'Encrypted private messages'),
    note(L('Active le chiffrement de bout en bout : le texte de tes messages privés ne pourra être lu que par toi et la personne à qui tu écris, pas même par nous. Tu reçois en même temps un code pour récupérer ton compte si tu oublies ton mot de passe.', 'Turn on end-to-end encryption: the text of your private messages can only be read by you and the person you write to, not even by us. You also get a code to recover your account if you forget your password.'), 'muted'),
    note(L('Les photos, fichiers, groupes et canaux ne sont pas concernés.', 'Photos, files, groups and channels are not covered.')),
    warnBox(),
    bigBtn(L('Activer', 'Turn on'), () => { closeModal(); setTimeout(() => setup(false), 80); }), bigBtn(L('Plus tard', 'Later'), later, 'btn wide'));
}
function offerUnlock() {
  shown.locked = true;
  const code = h('input', { autocomplete: 'off', autocapitalize: 'characters', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX', 'aria-label': L('Code de récupération', 'Recovery code') });
  const err = h('p', { class: 'msg err' });
  const go = h('button', { class: 'btn primary wide', type: 'submit' }, L('Déverrouiller', 'Unlock'));
  modal(L('Déverrouiller le chiffrement', 'Unlock encryption'), h('form', { class: 'form', onsubmit: async ev => {
    ev.preventDefault(); err.textContent = ''; go.disabled = true;
    try {
      if (!validCode(code.value)) throw new Error(L('Le code fait 20 signes (lettres et chiffres).', 'The code has 20 characters (letters and digits).'));
      const v = st.vault, pk8 = await unwrap(code.value, v.wrapped_private, v.wrap_salt);
      const priv = await subtle.importKey('pkcs8', pk8, ECDH, true, ['deriveBits']);
      if (await pubFromPrivate(priv) !== v.public_key) throw new Error('mismatch');
      await kput(S.me.id, { priv, pub: v.public_key }); keep();
      st.priv = priv; st.pub = v.public_key; st.mode = 'ready'; aesCache.clear(); plainCache.clear(); modeCache.clear();
      closeModal(); toast('🔒 ' + L('Chiffrement déverrouillé', 'Encryption unlocked'));
      if (e.refresh) e.refresh();
    } catch { err.textContent = L('Code incorrect.', 'Wrong code.'); go.disabled = false; }
  } },
    note(L('Cet appareil ne peut pas encore lire tes messages chiffrés. Saisis ton code de récupération : c’est demandé une seule fois, l’appareil s’en souvient ensuite.', 'This device cannot read your encrypted messages yet. Enter your recovery code: this is asked only once, the device remembers it afterwards.'), 'muted'),
    code, err, go,
    h('button', { class: 'linkbtn', type: 'button', onclick: () => { closeModal(); setTimeout(() => confirmReset(), 80); } }, L('J’ai perdu mon code', 'I lost my code'))));
  setTimeout(() => code.focus(), 60);
}
function lockDevice() {
  modal(L('Verrouiller cet appareil ?', 'Lock this device?'),
    note(L('Utile sur un appareil partagé ou prêté : la clé est effacée d’ici et le code de récupération sera redemandé la prochaine fois. Rien n’est supprimé de ton compte.', 'Useful on a shared or lent device: the key is erased here and the recovery code will be asked next time. Nothing is deleted from your account.'), 'muted'),
    bigBtn(L('Verrouiller', 'Lock'), async () => { await kdel(S.me.id); st.priv = st.pub = null; st.mode = 'locked'; aesCache.clear(); plainCache.clear(); modeCache.clear(); closeModal(); toast('🔒 ' + L('Appareil verrouillé', 'Device locked')); if (e.refresh) e.refresh(); }),
    bigBtn(L('Annuler', 'Cancel'), closeModal, 'btn wide'));
}
function confirmReset() {
  modal(L('Réinitialiser le chiffrement ?', 'Reset encryption?'),
    note(L('Tu repars avec de nouvelles clés et un nouveau code. Les messages déjà chiffrés ne pourront plus jamais être relus, ni par toi ni par ton correspondant. Les messages envoyés avant l’activation du chiffrement restent lisibles.', 'You start over with new keys and a new code. Messages already encrypted can never be read again, by you or your contact. Messages sent before encryption was turned on remain readable.'), 'muted'),
    bigBtn(L('Réinitialiser', 'Reset'), () => { closeModal(); setTimeout(() => setup(true), 80); }, 'btn danger wide'), bigBtn(L('Annuler', 'Cancel'), closeModal, 'btn wide'));
}
async function fingerprint(peerId) {
  const pk = await peerKey(peerId); if (!pk || !st.pub) return null;
  const d = new Uint8Array(await subtle.digest('SHA-256', enc.encode([st.pub, pk.pub].sort().join('|'))));
  const g = []; for (let i = 0; i < 32; i += 2) g.push(String((d[i] << 8 | d[i + 1]) % 10000).padStart(4, '0'));
  return g;
}
async function panel() {
  const a = S.active, other = a && a.type === 'dm' ? convPeer(a.id) : null;
  if (st.mode === 'unknown') await init();
  const kids = [];
  if (st.mode === 'ready') {
    kids.push(note('🔒 ' + L('Le chiffrement de bout en bout est activé.', 'End-to-end encryption is on.'), 'ok'),
      note(L('Chiffré : le texte des messages privés (et des légendes), quand l’autre personne l’a aussi activé. Non chiffré : photos, vidéos, fichiers, localisation, sondages, groupes et canaux.', 'Encrypted: the text of private messages (and captions) when the other person turned it on too. Not encrypted: photos, videos, files, location, polls, groups and channels.')));
    if (other) {
      const fp = await fingerprint(other).catch(() => null);
      kids.push(h('h4', {}, L('Code de sécurité de cette discussion', 'Security code of this chat')),
        fp ? h('div', { class: 'e2e-fp' }, fp.map(x => h('span', {}, x))) : note(L('{0} n’a pas encore activé le chiffrement : vos messages restent en clair.', '{0} has not turned on encryption yet: your messages stay in clear.').replace('{0}', e.nameOf ? e.nameOf(other) : ''), 'muted small'),
        fp ? note(L('Compare ces chiffres avec ceux de ton correspondant (en personne ou par téléphone). S’ils sont identiques, personne ne s’interpose.', 'Compare these numbers with your contact (in person or by phone). If they match, nobody is in the middle.')) : '');
    }
    kids.push(warnBox(), bigBtn(L('Nouveau code de récupération', 'New recovery code'), () => { closeModal(); setTimeout(regenCode, 80); }, 'btn wide'),
      bigBtn(L('Verrouiller cet appareil', 'Lock this device'), () => { closeModal(); setTimeout(lockDevice, 80); }, 'btn wide'),
      bigBtn(L('Réinitialiser le chiffrement', 'Reset encryption'), () => { closeModal(); setTimeout(confirmReset, 80); }, 'btn wide'));
  } else if (st.mode === 'locked') {
    kids.push(note('🔒 ' + L('Chiffrement à déverrouiller sur cet appareil.', 'Encryption needs unlocking on this device.')), bigBtn(L('Déverrouiller avec mon code', 'Unlock with my code'), () => { closeModal(); setTimeout(offerUnlock, 80); }));
  } else {
    kids.push(note(L('Le chiffrement de bout en bout n’est pas encore activé sur ton compte.', 'End-to-end encryption is not on for your account yet.')), bigBtn(L('Activer le chiffrement', 'Turn on encryption'), () => { closeModal(); setTimeout(() => setup(false), 80); }));
  }
  modal(L('Chiffrement et récupération', 'Encryption and recovery'), h('div', { class: 'e2e-panel' }, kids));
}

/* ---------- Rafraîchissement discret ---------- */
function composer() {
  const ta = document.querySelector('#composer-ta'), a = S.active;
  if (!ta) return;
  if (ta.dataset.e2eph === undefined) ta.dataset.e2eph = ta.placeholder;
  let lock = false;
  if (a && a.type === 'dm') {
    const c = modeCache.get(a.id);
    if (!c || Date.now() - c.at > 45000) { modeCache.set(a.id, { m: c ? c.m : 'plain', at: Date.now() }); mode(a.id).catch(() => {}); }
    lock = !!c && c.m === 'enc';
  }
  const want = lock ? '🔒 ' + L('Message chiffré', 'Encrypted message') : ta.dataset.e2eph;
  if (ta.placeholder !== want && !ta.dataset.e2eph.startsWith('🔒')) ta.placeholder = want;
}
const snooze = k => { try { localStorage.setItem(k, String(Date.now())); } catch { /* plein */ } };
const snoozed = (k, days) => Date.now() - Number(localStorage.getItem(k) || 0) < days * 864e5;
function closeBar() { const b = document.querySelector('.e2e-bar'); if (b) b.remove(); }
function showBar(kind) {
  if (document.querySelector('.e2e-bar')) return;
  const locked = kind === 'locked';
  shown[locked ? 'locked' : 'none'] = true;
  const bar = h('div', { class: 'e2e-bar', role: 'status' },
    h('span', { class: 'e2e-bar-t' }, '🔒 ' + (locked ? L('Messages chiffrés verrouillés sur cet appareil.', 'Encrypted messages are locked on this device.') : L('Protège tes messages privés avec le chiffrement.', 'Protect your private messages with encryption.'))),
    h('button', { class: 'e2e-bar-go', type: 'button', onclick: () => { closeBar(); locked ? offerUnlock() : offerSetup(); } }, locked ? L('Déverrouiller', 'Unlock') : L('Activer', 'Turn on')),
    h('button', { class: 'e2e-bar-x', type: 'button', 'aria-label': L('Plus tard', 'Later'), onclick: () => { snooze(locked ? 'fano.e2e.snooze.lock' : 'fano.e2e.snooze'); closeBar(); } }, '✕'));
  document.body.append(bar);
}
// appelé quand un envoi est refusé parce que l'appareil est verrouillé : on propose directement de déverrouiller
function unlockPrompt() { if (st.mode === 'locked' && !busyModal()) { closeBar(); offerUnlock(); } }
function nudge() {
  if (!S.me || document.hidden || document.body.classList.contains('auth')) { closeBar(); return; }
  if (!S.me.username) return;                                        // la finalisation du compte passe avant
  if (st.mode === 'none' && !shown.none && !snoozed('fano.e2e.snooze', 7)) showBar('none');
  else if (st.mode === 'locked' && !shown.locked && !snoozed('fano.e2e.snooze.lock', 3)) showBar('locked');
  else if (st.mode === 'ready') closeBar();
}
setInterval(() => {
  if (!S.me) { if (st.uid) resetState(); return; }
  if (st.uid !== S.me.id || Date.now() - lastInit > 300000) init();
  nudge(); composer();
}, 3000);

/* ---------- Entrées du menu Plus ---------- */
const IC = { lock: '<rect x="5" y="11" width="14" height="9.500" rx="2.500"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>' };
const prevTiles = e.plusTiles;
e.plusTiles = (a, g) => [...(prevTiles ? prevTiles(a, g) : []), { cls: 'c9', icon: IC.lock, label: L('Chiffrement', 'Encryption'), run: panel }];

e.e2e = { version: '1.1', unlockPrompt, status: () => st.mode, mode, seal, openRow, openRows, isCipher, panel, setup: () => setup(false), codeFormat: { gen: genCode, norm: normCode, fmt: fmtCode, valid: validCode, hash: codeHash },
  _t: { wrap, unwrap, genCode, normCode, fmtCode, pubFromPrivate, b64, unb } };
})();
