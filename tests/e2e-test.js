// Test du noyau e2e.js avec des "appareils" simulés (vm + serveur factice).
const fs = require('fs'), vm = require('vm'), path = require('path');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const server = { keys: {}, recov: {} };
const wait = ms => new Promise(r => setTimeout(r, ms));

function idbShim(store) {
  return { open() { const req = {}; setTimeout(() => { const db = { createObjectStore() {}, transaction() { const tx = { objectStore: () => ({
    get(k) { const q = {}; setTimeout(() => { q.result = store.get(k); q.onsuccess && q.onsuccess(); }); return q; },
    put(v, k) { store.set(k, v); setTimeout(() => tx.oncomplete && tx.oncomplete()); },
    delete(k) { store.delete(k); setTimeout(() => tx.oncomplete && tx.oncomplete()); } }) }; return tx; } };
    req.result = db; req.onupgradeneeded && req.onupgradeneeded(); req.onsuccess && req.onsuccess(); }); return req; } };
}

function device(uid, idbStore = new Map()) {
  const els = [], modals = [], toasts = [];
  const mkel = (tag, props = {}, ...kids) => { const el = { tag, props, kids: kids.flat(Infinity), value: '', disabled: !!props.disabled, listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, classList: { toggle() {} }, set onclick(f) { this._oc = f; }, get onclick() { return this._oc || props.onclick; }, focus() {}, remove() {} }; els.push(el); return el; };
  const text = n => typeof n === 'string' ? n : n && n.kids ? n.kids.map(text).join('') : '';
  const S = { me: { id: uid, username: 'u_' + uid }, dmConvs: [], active: null };
  const ls = new Map();
  const SOC = { h: mkel, toast: t => toasts.push(t), modal: (t, ...k) => modals.push({ t, k }), closeModal() {}, S, lang: 'fr', nameOf: x => x,
    db: async (p, o = {}) => {
      if (p.startsWith('user_keys?')) { const r = server.keys[uid]; return r ? [r] : []; }
      const fn = p.replace('rpc/', ''), b = o.body || {};
      if (fn === 'e2e_publish') { const old = server.keys[uid]; server.keys[uid] = { user_id: uid, public_key: b.p_public, wrapped_private: b.p_wrapped, wrap_salt: b.p_salt, key_version: old ? old.key_version + 1 : 1 }; return 1; }
      if (fn === 'e2e_rewrap') { Object.assign(server.keys[uid], { wrapped_private: b.p_wrapped, wrap_salt: b.p_salt }); return null; }
      if (fn === 'recovery_set') { server.recov[uid] = b.p_hash; return null; }
      if (fn === 'e2e_get_public_keys') return b.p_ids.map(i => server.keys[i]).filter(Boolean).map(k => ({ user_id: k.user_id, public_key: k.public_key, key_version: k.key_version }));
      throw new Error('inconnu ' + p); } };
  const ctx = { crypto: require('node:crypto').webcrypto, indexedDB: idbShim(idbStore), localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k) },
    document: { querySelector: () => null, body: { classList: { contains: () => false }, append() {} }, hidden: false }, navigator: {}, setInterval: () => 0, setTimeout, clearInterval() {}, atob, btoa, TextEncoder, TextDecoder, URL, Blob, console };
  ctx.window = ctx; ctx.SOC = SOC; vm.createContext(ctx); vm.runInContext(SRC, ctx);
  return { SOC, S, e2e: SOC.e2e, els, modals, toasts, text, idbStore };
}
const find = (d, f) => d.els.filter(f);
async function doSetup(d) {            // simule : afficher le code, saisir le dernier bloc, confirmer
  const before = d.modals.length; const p = d.e2e.setup(); await p; await wait(30);
  const m = d.modals[d.modals.length - 1]; const box = find(d, x => x.props.class === 'e2e-code').pop(); const code = d.text(box);
  const chk = find(d, x => x.props.maxlength === 4).pop(), go = find(d, x => x.props.class === 'btn primary wide' && x.kids.join('').includes('noté')).pop();
  chk.value = code.split('-').pop(); (chk.listeners.input || []).forEach(f => f()); if (go.disabled) throw new Error('bouton resté désactivé');
  await go.onclick(); await wait(30); return code;
}
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };

(async () => {
  const A = device('uA'), B = device('uB');
  console.log('1. Activation');
  ok(A.e2e.status() === 'unknown', 'état initial inconnu');
  const codeA = await doSetup(A), codeB = await doSetup(B);
  ok(/^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/.test(codeA), 'code de récupération au bon format : ' + codeA.replace(/./g, (c, i) => i < 4 ? c : '•'));
  ok(A.e2e.status() === 'ready' && server.keys.uA && server.recov.uA.length === 64, 'clés publiées, empreinte du code enregistrée');
  ok(!JSON.stringify(server).includes(codeA.replace(/-/g, '')), 'le code n’apparaît jamais sur le serveur');

  console.log('2. Échange A → B');
  A.S.dmConvs = [{ id: 'c1', other: 'uB' }]; B.S.dmConvs = [{ id: 'c1', other: 'uA' }];
  ok(await A.e2e.mode('c1') === 'enc' && await B.e2e.mode('c1') === 'enc', 'mode chiffré pour les deux');
  const ct = await A.e2e.seal('c1', 'Salut B, ça va ? 😀 é');
  ok(ct.startsWith('e2e1:') && !ct.includes('Salut'), 'le texte chiffré ne contient pas le clair');
  const rowB = await B.e2e.openRow({ content: ct, conversation_id: 'c1', sender_id: 'uA' });
  ok(rowB.content === 'Salut B, ça va ? 😀 é' && rowB._e2e === 1, 'B déchiffre exactement le message de A');
  const rowA = await A.e2e.openRow({ content: ct, conversation_id: 'c1', sender_id: 'uA' });
  ok(rowA.content === 'Salut B, ça va ? 😀 é', 'A relit son propre message');
  const q = await A.e2e.seal('c1', 'citation'); const rq = await A.e2e.openRow({ content: ct, quote_text: q, conversation_id: 'c1', sender_id: 'uA' });
  ok(rq.quote_text === 'citation', 'la citation chiffrée se déchiffre aussi');

  console.log('3. Falsification');
  const moved = await B.e2e.openRow({ content: ct, conversation_id: 'c2', sender_id: 'uA' }); ok(moved._lock === 1, 'même message dans une autre discussion : refusé');
  const spoof = await B.e2e.openRow({ content: ct, conversation_id: 'c1', sender_id: 'uB' }); ok(spoof._lock === 1, 'même message attribué à un autre expéditeur : refusé');
  const parts = ct.split('.'); parts[3] = parts[3].slice(0, -4) + 'AAAA';
  const bad = await B.e2e.openRow({ content: parts.join('.'), conversation_id: 'c1', sender_id: 'uA' }); ok(bad._lock === 1, 'message modifié : refusé');
  const C = device('uC'); await doSetup(C); C.S.dmConvs = [{ id: 'c1', other: 'uA' }];
  const third = await C.e2e.openRow({ content: ct, conversation_id: 'c1', sender_id: 'uA' }); ok(third._lock === 1, 'une troisième personne ne peut pas lire');
  const plain = await B.e2e.openRow({ content: 'bonjour en clair', conversation_id: 'c1', sender_id: 'uA' }); ok(plain.content === 'bonjour en clair' && !plain._e2e, 'un message en clair reste en clair');

  console.log('4. Nouvel appareil de B (sans clé locale)');
  const B2 = device('uB'); B2.S.dmConvs = [{ id: 'c1', other: 'uA' }]; await B2.e2e.mode('c1');
  ok(B2.e2e.status() === 'locked', 'appareil sans clé : verrouillé');
  ok(await B2.e2e.mode('c1') === 'blocked', 'envoi bloqué (jamais de repli en clair)');
  let threw = false; try { await B2.e2e.seal('c1', 'x'); } catch { threw = true; } ok(threw, 'seal refuse quand verrouillé');
  const lockedRow = await B2.e2e.openRow({ content: ct, conversation_id: 'c1', sender_id: 'uA' }); ok(lockedRow._lock === 1, 'lecture impossible tant que verrouillé');
  await B2.e2e.panel(); await wait(10);
  const unlockBtn = find(B2, x => x.props.type === 'button' && x.kids.join('').includes('Déverrouiller')).pop(); unlockBtn.props.onclick(); await wait(200);
  const form = find(B2, x => x.props.class === 'form' && x.props.onsubmit).pop(), codeIn = find(B2, x => x.props.placeholder === 'XXXX-XXXX-XXXX-XXXX-XXXX').pop();
  codeIn.value = 'AAAA-BBBB-CCCC-DDDD-EEEE'; await form.props.onsubmit({ preventDefault() {} }); await wait(50);
  ok(B2.e2e.status() === 'locked', 'mauvais code : reste verrouillé');
  codeIn.value = codeB.toLowerCase().replace(/-/g, ' '); await form.props.onsubmit({ preventDefault() {} }); await wait(300);
  ok(B2.e2e.status() === 'ready', 'bon code (saisi en minuscules, avec espaces) : déverrouillé');
  const row2 = await B2.e2e.openRow({ content: ct, conversation_id: 'c1', sender_id: 'uA' }); ok(row2.content === 'Salut B, ça va ? 😀 é', 'le nouvel appareil relit l’historique');

  console.log('5. Pas de chiffrement si l’autre n’a pas de clés');
  const D = device('uD'); await D.e2e.mode('x'); D.S.dmConvs = [{ id: 'c9', other: 'uA' }];
  ok(await A.e2e.mode('c1') === 'enc', 'A reste chiffré avec B');
  A.S.dmConvs.push({ id: 'c7', other: 'uZ' }); ok(await A.e2e.mode('c7') === 'plain', 'correspondant sans clés (bot, ancien compte) : clair, annoncé par l’interface');
  ok(await D.e2e.mode('c9') === 'plain' && D.e2e.status() === 'none', 'compte qui n’a pas activé : clair');

  console.log('6. Réinitialisation de A');
  const keyBefore = server.keys.uA.public_key; const codeA2 = await (async () => { const p = A.e2e.setup(); await p; await wait(30); const box = find(A, x => x.props.class === 'e2e-code').pop(); const c = A.text(box); const chk = find(A, x => x.props.maxlength === 4).pop(), go = find(A, x => x.props.class === 'btn primary wide' && x.kids.join('').includes('noté')).pop(); chk.value = c.split('-').pop(); chk.listeners.input.forEach(f => f()); await go.onclick(); await wait(30); return c; })();
  ok(server.keys.uA.public_key !== keyBefore && server.keys.uA.key_version === 2, 'nouvelles clés, version 2');
  const afterReset = await A.e2e.openRow({ content: ct, conversation_id: 'c1', sender_id: 'uA' }); ok(afterReset._lock === 1, 'ancien message chiffré avec l’ancienne clé : illisible (annoncé à l’utilisateur)');
  const ct2 = await A.e2e.seal('c1', 'après reset'); const b3 = await B.e2e.openRow({ content: ct2, conversation_id: 'c1', sender_id: 'uA' }); ok(b3.content === 'après reset', 'B (cache périmé) lit quand même, la clé de A est dans l’en-tête');
  const oldForB = await B.e2e.openRow({ content: ct, conversation_id: 'c1', sender_id: 'uA' }); ok(oldForB.content === 'Salut B, ça va ? 😀 é', 'B relit encore l’historique d’avant la réinitialisation de A');

  console.log(fails ? `\n${fails} ÉCHEC(S)` : '\nTOUT EST OK'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERREUR', e); process.exit(2); });
