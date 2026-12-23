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
  const A = device('uA'), B = device('uB'); await doSetup(A); await doSetup(B);
  A.S.dmConvs = [{ id: 'c1', other: 'uB' }];
  console.log('Rechargement de la page (même stockage local) + envoi immédiat');
  const A2 = device('uA', A.idbStore); A2.S.dmConvs = [{ id: 'c1', other: 'uB' }];
  const [m1, m2, m3] = await Promise.all([A2.e2e.mode('c1'), A2.e2e.mode('c1'), A2.e2e.mode('c1')]);
  ok(m1 === 'enc' && m2 === 'enc' && m3 === 'enc', 'trois envois simultanés au démarrage : aucun refusé (' + [m1, m2, m3] + ')');
  ok(A2.e2e.status() === 'ready', 'aucun code redemandé après rechargement');
  console.log('Réponse vide du serveur (jeton périmé, panne) : la clé locale doit survivre');
  const A3 = device('uA', A.idbStore); A3.S.dmConvs = [{ id: 'c1', other: 'uB' }];
  const saved = server.keys.uA; delete server.keys.uA;
  await A3.e2e.mode('c1'); ok(A3.e2e.status() === 'none', 'serveur sans coffre : état « non activé »');
  ok(A.idbStore.size === 1, 'la clé de l’appareil n’a PAS été effacée');
  server.keys.uA = saved;
  const A4 = device('uA', A.idbStore); A4.S.dmConvs = [{ id: 'c1', other: 'uB' }];
  ok(await A4.e2e.mode('c1') === 'enc', 'le coffre revient : chiffrement prêt sans ressaisir le code');
  console.log('Clé publiée par un autre appareil (rotation) : verrouillé mais clé locale conservée');
  const keyBefore = server.keys.uA.public_key; server.keys.uA = { ...saved, public_key: 'AAAA' + saved.public_key.slice(4) };
  const A5 = device('uA', A.idbStore); A5.S.dmConvs = [{ id: 'c1', other: 'uB' }];
  await A5.e2e.mode('c1'); ok(A5.e2e.status() === 'locked' && A.idbStore.size === 1, 'verrouillé, clé locale conservée');
  server.keys.uA = saved;
  console.log('Verrouiller cet appareil (panneau)');
  await A4.e2e.panel(); await wait(10);
  const lockBtn = A4.els.filter(x => x.props.type === 'button' && x.kids.join('').includes('Verrouiller cet appareil')).pop(); ok(!!lockBtn, 'le bouton existe dans le panneau');
  console.log(fails ? `\n${fails} ÉCHEC(S)` : '\nTOUT EST OK'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERREUR', e); process.exit(2); });
