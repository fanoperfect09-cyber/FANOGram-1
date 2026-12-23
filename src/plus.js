'use strict';
/* FANOGram Plus : module additif. Il n'utilise que l'API publique window.SOC. */
(() => {
const e = window.SOC, { h, ico, db, toast, modal, closeModal, S, rt } = e;
const L = (fr, en) => e.lang === 'fr' ? fr : en;
const err = x => toast(e.errTxt ? e.errTxt(x) : x.message);
const ICE = (window.SOCIAL_CONFIG || {}).ice || [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const rnd = () => Math.random().toString(36).slice(2, 10);
const btn = (label, run, cls = 'btn primary wide') => h('button', { class: cls, type: 'button', onclick: run }, label);
const spaceOf = id => (S.groups || []).find(g => g.id === id);
const peerOf = id => { const c = (S.dmConvs || []).find(x => x.id === id); return c ? c.other : null; };
const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const active = type => { const a = S.active; return a && a.type !== 'bot' && (!type || a.type === type) ? a : null; };
const post = (fields) => e.sendFields(fields).catch(x => { err(x); throw x; });

/* ---------- Salons WebRTC (vocal et direct) ---------- */
let room = null;
function makeRoom(key, { live, host, max, onChange, onMsg, onStream }) {
  const pid = S.me.id + '~' + rnd(), peers = new Map(), me = { muted: false, hand: false };
  const r = { pid, peers, me, stream: null, host, closed: false };
  const send = (ev, p) => rt.broadcast(key, ev, { ...p, from: pid });
  const hello = () => send('hello', { name: S.me.pseudo, host: !!host, ...me });
  const drop = q => { if (q.pc) { q.pc.onconnectionstatechange = null; q.pc.close(); q.pc = null; } q.q = []; };
  const linked = () => [...peers.values()].filter(q => q.pc).length;
  function pc(q) {
    drop(q);
    const c = q.pc = new RTCPeerConnection({ iceServers: ICE });
    if (r.stream && (!live || host)) r.stream.getTracks().forEach(t => c.addTrack(t, r.stream));
    c.onicecandidate = x => x.candidate && send('ice', { to: q.pid, c: x.candidate.toJSON() });
    c.ontrack = x => onStream(q, x.streams[0] || new MediaStream([x.track]));
    c.onconnectionstatechange = () => { if (c.connectionState === 'failed' && q.pc === c) { drop(q); onChange(); } else onChange(); };
    return c;
  }
  async function offer(q) { const c = pc(q); await c.setLocalDescription(await c.createOffer()); send('offer', { to: q.pid, sdp: c.localDescription.toJSON() }); }
  async function flush(q) { for (const c of q.q.splice(0)) try { await q.pc.addIceCandidate(c); } catch {} }
  async function on(ev, p) {
    if (r.closed || !p.from || p.from === pid || (p.to && p.to !== pid)) return;
    let q = peers.get(p.from);
    if (ev === 'bye') { if (q) { drop(q); peers.delete(p.from); onChange(q); } return; }
    if (ev === 'hello') {
      const isNew = !q;
      if (!q) peers.set(p.from, q = { pid: p.from, uid: String(p.from).split('~')[0], q: [], pc: null });
      Object.assign(q, { name: String(p.name || '?').slice(0, 60), host: !!p.host, muted: !!p.muted, hand: !!p.hand, seen: Date.now() });
      if (isNew) hello();
      if (!q.pc && r.ready && (live ? host : pid < q.pid) && linked() < max) await offer(q).catch(() => drop(q));
      return onChange();
    }
    if (!q) return;
    try {
      if (ev === 'offer') { const keep = q.q, c = pc(q); await c.setRemoteDescription(p.sdp); q.q = keep; await flush(q); await c.setLocalDescription(await c.createAnswer()); send('answer', { to: q.pid, sdp: c.localDescription.toJSON() }); }
      else if (ev === 'answer' && q.pc) { await q.pc.setRemoteDescription(p.sdp); await flush(q); }
      else if (ev === 'ice') { if (q.pc && q.pc.remoteDescription) await q.pc.addIceCandidate(p.c); else q.q.push(p.c); }
      else if (onMsg) onMsg(ev, p, q);
    } catch (x) { console.warn('room', x); }
  }
  rt.joinChat(key, on);
  const iv = setInterval(() => {
    hello();
    for (const q of peers.values()) if (Date.now() - q.seen > 13000) { drop(q); peers.delete(q.pid); onChange(q); }
  }, 3000);
  r.hello = hello; r.send = send;
  r.start = () => { r.ready = true; hello(); setTimeout(hello, 900); };
  r.close = () => {
    if (r.closed) return; send('bye', {}); r.closed = true; clearInterval(iv);
    peers.forEach(drop); if (r.stream) r.stream.getTracks().forEach(t => t.stop());
    setTimeout(() => rt.leaveChat(key), 300);
  };
  return r;
}
const roomKey = id => db('rpc/plus_room_key', { method: 'POST', body: { p_space: id } });
function overlay(title, cls) {
  const body = h('div', { class: 'px-body' }), bar = h('div', { class: 'px-bar' });
  const mini = h('button', { class: 'icon', type: 'button', 'aria-label': L('Réduire', 'Minimise'), onclick: () => el.classList.toggle('mini') }, '▾');
  const el = h('div', { class: 'px-room ' + cls, role: 'dialog', 'aria-label': title }, h('header', {}, h('strong', {}, title), mini), body, bar);
  document.body.append(el);
  return { el, body, bar };
}
const ctl = (icon, label, run, cls) => h('button', { class: 'px-ctl ' + (cls || ''), type: 'button', onclick: run }, h('i', {}, icon), h('small', {}, label));
const busy = () => { if (room || e.callActive()) { toast(L('Quitte d’abord l’appel ou le salon en cours.', 'Leave the current call or room first.')); return true; } return false; };

async function voiceChat(sid) {
  if (busy()) return;
  const sp = spaceOf(sid); room = {};
  let stream, key;
  try { key = await roomKey(sid); stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (x) { room = null; if (stream) stream.getTracks().forEach(t => t.stop()); return toast(x.name === 'NotAllowedError' ? L('Micro refusé.', 'Microphone denied.') : x.message); }
  const ui = overlay('🎙 ' + (sp ? sp.name : L('Salon vocal', 'Voice chat')), 'voice'), sounds = new Map();
  const card = (name, m, hand, st) => h('div', { class: 'px-card' + (m ? ' muted' : '') }, h('span', { class: 'px-ava' }, e.initial(name)), h('b', {}, name), h('small', {}, hand ? '✋' : m ? '🔇' : st));
  const draw = gone => {
    if (gone && sounds.has(gone.pid)) { sounds.get(gone.pid).remove(); sounds.delete(gone.pid); }
    const ps = [...r.peers.values()];
    ui.body.replaceChildren(h('div', { class: 'px-cards' }, card(S.me.pseudo + ' (' + L('toi', 'you') + ')', r.me.muted, r.me.hand, '🎤'),
      ps.map(q => card(q.name, q.muted, q.hand, q.pc && q.pc.connectionState === 'connected' ? '🎤' : '…'))),
      ps.length ? '' : h('p', { class: 'muted c' }, L('Tu es seul pour l’instant. Invite le groupe avec le bouton ci-dessous.', 'You are alone for now. Invite the group with the button below.')));
  };
  const r = room = makeRoom('vx-' + key, { max: 7, onChange: draw, onStream: (q, s) => {
    let a = sounds.get(q.pid); if (!a) { a = h('audio', { autoplay: true }); sounds.set(q.pid, a); ui.el.append(a); }
    a.srcObject = s; a.play().catch(() => {}); } });
  r.stream = stream;
  const leave = () => { r.close(); ui.el.remove(); room = null; };
  const mic = ctl('🎤', L('Micro', 'Mic'), () => { r.me.muted = !r.me.muted; stream.getAudioTracks().forEach(t => { t.enabled = !r.me.muted; }); mic.classList.toggle('off', r.me.muted); r.hello(); draw(); });
  const hand = ctl('✋', L('Lever la main', 'Raise hand'), () => { r.me.hand = !r.me.hand; hand.classList.toggle('on', r.me.hand); r.hello(); draw(); });
  ui.bar.append(mic, hand, ctl('📣', L('Inviter', 'Invite'), ev => { ev.currentTarget.disabled = true; announce(sid, 'voice', L('🎙 Salon vocal ouvert. Rejoignez-nous !', '🎙 Voice chat is open. Join us!')); }), ctl('✕', L('Quitter', 'Leave'), leave, 'end'));
  draw();
  setTimeout(() => { if (r.closed) return; if (r.peers.size >= 8) { leave(); return toast(L('Salon complet (8 personnes maximum).', 'Room full (8 people maximum).')); } r.start(); }, 1600);
}
/* ---------- Appel vidéo de groupe (jusqu'à 5 personnes, connexions directes) ---------- */
async function videoChat(sid) {
  if (busy()) return;
  const sp = spaceOf(sid); room = {};
  let stream, key;
  try {
    key = await roomKey(sid);
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: 'user' } });
  } catch (x) { room = null; if (stream) stream.getTracks().forEach(t => t.stop()); return toast(x.name === 'NotAllowedError' ? L('Caméra ou micro refusé.', 'Camera or microphone denied.') : x.message); }
  const ui = overlay('📹 ' + (sp ? sp.name : L('Appel vidéo', 'Video call')), 'vcall'), vids = new Map();
  const mine = h('video', { autoplay: true, playsinline: true, class: 'px-vself' }); mine.muted = true; mine.srcObject = stream;
  const tile = (name, node, off) => h('div', { class: 'px-vt' + (off ? ' off' : '') }, node, h('b', {}, name));
  const draw = gone => {
    if (gone && vids.has(gone.pid)) vids.delete(gone.pid);
    const ps = [...r.peers.values()];
    ui.body.replaceChildren(h('div', { class: 'px-vgrid n' + Math.min(ps.length + 1, 5) },
      tile(S.me.pseudo + ' (' + L('toi', 'you') + ')', mine, r.me.cam === false),
      ps.map(q => tile(q.name, vids.get(q.pid) || h('span', { class: 'px-ava' }, e.initial(q.name)), q.muted))),
      ps.length ? '' : h('p', { class: 'muted c' }, L('Tu es seul pour l’instant. Invite le groupe avec le bouton ci-dessous.', 'You are alone for now. Invite the group with the button below.')));
    mine.play().catch(() => {}); vids.forEach(v => v.play().catch(() => {}));
  };
  const r = room = makeRoom('vv-' + key, { max: 4, onChange: draw, onStream: (q, s) => {
    let v = vids.get(q.pid); if (!v) { v = h('video', { autoplay: true, playsinline: true }); vids.set(q.pid, v); }
    v.srcObject = s; v.play().catch(() => {}); draw(); } });
  r.stream = stream;
  const leave = () => { r.close(); ui.el.remove(); room = null; };
  const mic = ctl('🎤', L('Micro', 'Mic'), () => { r.me.muted = !r.me.muted; stream.getAudioTracks().forEach(t => { t.enabled = !r.me.muted; }); mic.classList.toggle('off', r.me.muted); r.hello(); draw(); });
  const cam = ctl('📷', L('Caméra', 'Camera'), () => { r.me.cam = r.me.cam === false; stream.getVideoTracks().forEach(t => { t.enabled = r.me.cam !== false; }); cam.classList.toggle('off', r.me.cam === false); draw(); });
  ui.bar.append(mic, cam, ctl('📣', L('Inviter', 'Invite'), ev => { ev.currentTarget.disabled = true; announce(sid, 'vvideo', L('📹 Appel vidéo de groupe ouvert. Rejoignez-nous !', '📹 Group video call is open. Join us!')); }), ctl('✕', L('Quitter', 'Leave'), leave, 'end'));
  draw();
  setTimeout(() => { if (r.closed) return; if (r.peers.size >= 5) { leave(); return toast(L('Appel complet (5 personnes maximum).', 'Call full (5 people maximum).')); } r.start(); }, 1600);
}
async function announce(sid, kind, text) { try { await e.deliver({ type: 'group', id: sid }, { content: text, meta: { plus: kind } }); e.renderThread(true); } catch (x) { err(x); } }

const askLive = sid => modal(L('Diffuser en direct', 'Go live'), h('p', { class: 'muted' }, L('Jusqu’à 12 spectateurs à la fois. Le groupe recevra un message pour rejoindre.', 'Up to 12 viewers at a time. The group will get a message to join.')),
  btn('📷 ' + L('Caméra', 'Camera'), () => { closeModal(); live(sid, 'cam'); }), navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia ? btn('🖥 ' + L('Écran', 'Screen'), () => { closeModal(); live(sid, 'screen'); }, 'btn wide') : '');
async function live(sid, source) {
  if (busy()) return;
  const host = !!source, sp = spaceOf(sid); room = {};
  let stream = null, key;
  try {
    key = await roomKey(sid);
    if (host) stream = source === 'screen' ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }) : await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' }, audio: { echoCancellation: true } });
  } catch (x) { room = null; return toast(x.name === 'NotAllowedError' ? L('Permission refusée.', 'Permission denied.') : x.message); }
  const ui = overlay('🔴 ' + (sp ? sp.name : 'Live'), 'live'), video = h('video', { autoplay: true, playsinline: true });
  const info = h('small', { class: 'px-count' }), chat = h('div', { class: 'px-chat', 'aria-live': 'polite' }), inp = h('input', { maxlength: 200, placeholder: L('Commenter…', 'Comment…'), 'aria-label': L('Commenter', 'Comment') });
  const say = (n, t) => { chat.append(h('p', {}, h('b', {}, n + ' '), t)); while (chat.children.length > 40) chat.firstChild.remove(); chat.scrollTop = 1e6; };
  let seenHost = host, t0 = Date.now();
  const leave = () => { r.close(); ui.el.remove(); clearInterval(iv); room = null; };
  const draw = () => {
    const ps = [...r.peers.values()], hasHost = host || ps.some(q => q.host);
    if (hasHost) seenHost = true;
    info.textContent = host ? '👁 ' + ps.length : hasHost ? '👁 ' + ps.filter(q => !q.host).length : seenHost ? L('Le direct est terminé.', 'The live has ended.') : Date.now() - t0 > 9000 ? L('Aucun direct en cours.', 'No live right now.') : L('Connexion…', 'Connecting…');
  };
  const r = room = makeRoom('lv-' + key, { live: true, host, max: 12, onChange: draw, onStream: (q, s) => { if (q.host && video.srcObject !== s) { video.srcObject = s; video.play().catch(() => { video.controls = true; }); } },
    onMsg: (ev, p, q) => { if (ev === 'cmt') say(q.name, String(p.t || '').slice(0, 200)); else if (ev === 'rx') burst(String(p.x || '❤️').slice(0, 4), ui.el, 5); } });
  const iv = setInterval(draw, 2000);
  if (host) { r.stream = stream; video.srcObject = stream; video.muted = true; stream.getVideoTracks()[0].onended = leave; }
  ui.body.append(video, info, chat, h('form', { class: 'px-say', onsubmit: ev => { ev.preventDefault(); const t = inp.value.trim(); if (!t) return; r.send('cmt', { t }); say(S.me.pseudo, t); inp.value = ''; } }, inp, h('button', { class: 'icon', 'aria-label': L('Envoyer', 'Send') }, ico('send'))));
  if (host) { const mic = ctl('🎤', L('Micro', 'Mic'), () => { const on = mic.classList.toggle('off'); stream.getAudioTracks().forEach(t => { t.enabled = !on; }); }); ui.bar.append(mic); }
  ui.bar.append(...['❤️', '🔥', '👏'].map(x => ctl(x, '', () => { r.send('rx', { x }); burst(x, ui.el, 5); })), ctl('✕', host ? L('Terminer', 'End') : L('Quitter', 'Leave'), leave, 'end'));
  r.start(); draw();
  if (host) announce(sid, 'live', L('🔴 Direct en cours ! Rejoignez la diffusion.', '🔴 Live now! Join the stream.'));
}

/* ---------- Discussion secrète (chiffrée de bout en bout) ---------- */
const EMO = [...'🐶🐱🦊🐻🐼🐨🦁🐮🐷🐸🐵🐔🐧🦉🦄🐝🦋🐢🐙🐬🌵🌲🌻🍄🌙⭐🌈🔥🍎🍋🍇🍓🍒🍍🥕🌽🍕🍩🍪🎂⚽🏀🎸🎺🎲🎯🚀🚲🚂⛵🏠⏰🔑🔔💎🎁📚💡🧲🔨🎈👑👻🤖'];
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), unb = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function secret(convId) {
  if (busy()) return;
  const other = peerOf(convId); if (!other) return;
  const C = crypto.subtle, enc = new TextEncoder(), topic = 'sc-' + convId, name = e.nameOf(other);
  const pair = await C.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']), pub = b64(await C.exportKey('raw', pair.publicKey)), pid = rnd() + rnd();
  let peer = null, key = null, out = 0, last = 0, ttl = 0, done = false;
  const ui = overlay('🔒 ' + name, 'secret'), list = h('div', { class: 'px-msgs' }), fp = h('div', { class: 'px-fp' }, L('En attente de {0}… Vous devez avoir tous les deux la discussion secrète ouverte.', 'Waiting for {0}… You both need the secret chat open.').replace('{0}', name));
  const inp = h('input', { maxlength: 2000, disabled: true, autocomplete: 'off', placeholder: L('Message chiffré', 'Encrypted message'), 'aria-label': L('Message chiffré', 'Encrypted message') });
  const tsel = h('select', { 'aria-label': L('Minuteur', 'Timer'), onchange: ev => { ttl = Number(ev.target.value); } }, [[0, '⏱ ' + L('Non', 'Off')], [10, '10 s'], [60, '1 min'], [3600, '1 h']].map(([v, t]) => h('option', { value: v }, t)));
  const cast = (ev, p) => rt.broadcast(topic, ev, { ...p, uid: S.me.id, pid });
  const add = (mine, m) => { const el = h('p', { class: mine ? 'mine' : '' }, m.t); list.append(el); list.scrollTop = 1e6; if (m.ttl) setTimeout(() => el.remove(), m.ttl * 1000); };
  const hail = () => cast('key', { pub });
  const end = why => { if (done) return ui.el.remove(); done = true; cast('end', {}); clearInterval(iv); key = null; inp.disabled = true; setTimeout(() => rt.leaveChat(topic), 300); room = null; if (why) { fp.textContent = why; list.replaceChildren(); } else ui.el.remove(); };
  const aad = (from, n) => enc.encode(from + ':' + n);
  rt.joinChat(topic, async (ev, p) => {
    if (done || !p || p.uid !== other) return;
    try {
      if (ev === 'key') {
        if (peer) { if (peer.pid !== p.pid) end(L('Session interrompue : une autre clé a été présentée. Recommencez.', 'Session stopped: a different key was presented. Start again.')); return; }
        const raw = unb(p.pub); peer = { pid: p.pid };
        const pk = await C.importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        const bits = await C.deriveBits({ name: 'ECDH', public: pk }, pair.privateKey, 256), ids = [pub, p.pub].sort().join('|');
        const hk = await C.importKey('raw', bits, 'HKDF', false, ['deriveKey', 'deriveBits']);
        const f = new Uint8Array(await C.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(ids), info: enc.encode('fano-fp') }, hk, 64));
        key = await C.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(ids), info: enc.encode('fano-msg') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        fp.replaceChildren(h('b', { class: 'px-emo' }, [...f].map(x => EMO[x % EMO.length]).join(' ')), h('small', {}, L('Comparez ces emojis avec {0}, de vive voix. S’ils sont identiques, personne ne vous écoute.', 'Compare these emojis with {0} out loud. If they match, nobody is listening in.').replace('{0}', name)));
        inp.disabled = false; inp.focus(); hail();
      } else if (peer && p.pid === peer.pid) {
        if (ev === 'end') end(L('{0} a fermé la discussion. Tout a été effacé.', '{0} closed the chat. Everything was erased.').replace('{0}', name));
        else if (ev === 'm' && key && Number.isInteger(p.n) && p.n > last) {
          const m = JSON.parse(new TextDecoder().decode(await C.decrypt({ name: 'AES-GCM', iv: unb(p.iv), additionalData: aad(peer.pid, p.n) }, key, unb(p.c))));
          last = p.n; add(false, { t: String(m.t), ttl: Number(m.ttl) || 0 });
        }
      }
    } catch { toast(L('Message secret illisible, ignoré.', 'Unreadable secret message ignored.')); }
  });
  const iv = setInterval(() => { if (!key) hail(); }, 2000);
  room = { close: () => end() };
  ui.body.append(fp, list, h('form', { class: 'px-say', onsubmit: async ev => {
    ev.preventDefault(); const t = inp.value.trim(); if (!t || !key) return; inp.value = '';
    const n = ++out, m = { t, ttl }, v = crypto.getRandomValues(new Uint8Array(12));
    const c = await C.encrypt({ name: 'AES-GCM', iv: v, additionalData: aad(pid, n) }, key, enc.encode(JSON.stringify(m)));
    cast('m', { n, iv: b64(v), c: b64(c) }); add(true, m);
  } }, tsel, inp, h('button', { class: 'icon', 'aria-label': L('Envoyer', 'Send') }, ico('send'))));
  ui.bar.append(ctl('📣', L('Inviter', 'Invite'), ev => { ev.currentTarget.disabled = true; e.deliver({ type: 'dm', id: convId }, { content: L('🔒 Je t’invite dans une discussion secrète.', '🔒 I invite you to a secret chat.'), meta: { plus: 'secret' } }).then(() => e.renderThread(true)).catch(err); }), ctl('✕', L('Fermer et effacer', 'Close and erase'), () => end(), 'end'));
}

/* ---------- Traduction ---------- */
let lastMid = null, lastTap = 0;
document.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('.bubble[data-mid]'); if (b) { lastMid = b.dataset.mid; lastTap = Date.now(); } }, true);
function translate(text) {
  const a = active(), id = lastMid;
  if (!a || a.type === 'saved' || !id) return toast(L('La traduction marche dans les discussions, groupes et chaînes.', 'Translation works in chats, groups and channels.'));
  const res = h('p', { class: 'px-tr' }), names = { fr: 'Français', en: 'English', es: 'Español', pt: 'Português', ar: 'العربية', de: 'Deutsch' };
  const go = async target => {
    save('fano.plus.lang', target); res.textContent = '…';
    try {
      const x = await fetch(e.API + '/functions/v1/translate', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: e.KEY, Authorization: 'Bearer ' + await e.token() }, body: JSON.stringify({ kind: a.type === 'dm' ? 'dm' : 'space', ids: [id], target }) });
      const j = await x.json(); res.textContent = (j.translations && j.translations[id]) || (j.limit ? L('Limite de traduction du jour atteinte.', 'Daily translation limit reached.') : L('Traduction indisponible pour le moment.', 'Translation unavailable right now.'));
    } catch (x) { res.textContent = x.message; }
  };
  modal(L('Traduire', 'Translate'), h('blockquote', { class: 'px-src' }, e.shortTxt(text || '', 300)), h('div', { class: 'px-chips' }, Object.entries(names).map(([k, n]) => btn(n, () => go(k), 'chip'))), res,
    h('p', { class: 'muted small' }, L('Le texte est envoyé à un service de traduction externe.', 'The text is sent to an external translation service.')));
}

/* ---------- Notifications push ---------- */
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const curSub = async () => { const g = pushOk() && await navigator.serviceWorker.getRegistration(); return g ? g.pushManager.getSubscription() : null; };
async function pushOff(sub) { try { await db('push_subscriptions?endpoint=eq.' + encodeURIComponent(sub.endpoint), { method: 'DELETE' }); } catch {} await sub.unsubscribe(); localStorage.removeItem('fano.push.uid'); }
async function pushDialog() {
  if (!pushOk()) return modal('Notifications', h('p', {}, L('Ce navigateur ne prend pas en charge les notifications push. Sur iPhone, ajoute d’abord FANOGram à l’écran d’accueil.', 'This browser does not support push. On iPhone, add FANOGram to your Home Screen first.')));
  const sub = await curSub().catch(() => null);
  modal('Notifications', h('p', {}, L('Reçois tes messages même quand FANOGram est fermé. Les discussions en sourdine restent silencieuses.', 'Get messages even when FANOGram is closed. Muted chats stay silent.')), sub
    ? btn(L('Désactiver sur cet appareil', 'Turn off on this device'), async () => { await pushOff(sub); closeModal(); toast(L('Notifications désactivées.', 'Notifications off.')); }, 'btn wide')
    : btn(L('Activer sur cet appareil', 'Turn on for this device'), async () => {
      let s = null;
      try {
        if (await Notification.requestPermission() !== 'granted') return toast(L('Permission refusée.', 'Permission denied.'));
        const k = await db('rpc/plus_push_key', { method: 'POST', body: {} }), g = await navigator.serviceWorker.ready;
        s = await g.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb(k.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - k.length % 4) % 4)) });
        const j = s.toJSON(); await db('push_subscriptions', { method: 'POST', body: { user_id: S.me.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth } });
        localStorage.setItem('fano.push.uid', S.me.id); closeModal(); toast(L('Notifications activées.', 'Notifications on.'));
      } catch (x) { if (s) s.unsubscribe(); err(x); }
    }));
}
/* Après une déconnexion ou un changement de compte, l'ancien compte ne notifie plus cet appareil. */
setInterval(async () => { const u = localStorage.getItem('fano.push.uid'), s = e.session.get(); if (u && (!s || (s.user_id && s.user_id !== u))) { localStorage.removeItem('fano.push.uid'); const x = await curSub().catch(() => null); if (x) x.unsubscribe(); } }, 5000);

/* ---------- Messages enrichis ---------- */
const DICE = { '🎲': 6, '🎯': 6, '🎳': 6, '🏀': 5, '⚽': 5, '🎰': 64 };
/* Le résultat vient de l'identifiant créé par la base : tout le monde voit le même. */
const roll = (id, x) => parseInt(id.slice(0, 8), 16) % DICE[x] + 1;
function diceText(x, v) {
  if (x === '🎰') { const s = ['🍒', '🍋', '🍇', '7️⃣'], n = v - 1, a = [n & 3, (n >> 2) & 3, (n >> 4) & 3]; return a.map(i => s[i]).join(' ') + (a[0] === a[1] && a[1] === a[2] ? ' ' + L('Jackpot !', 'Jackpot!') : ''); }
  if (x === '🏀' || x === '⚽') return v >= 4 ? L('Marqué !', 'Scored!') : L('Raté', 'Missed');
  if (x === '🎯' && v === 6) return L('En plein centre !', 'Bullseye!');
  if (x === '🎳' && v === 6) return 'Strike !';
  return String(v);
}
const diceDialog = () => modal(L('Jeux', 'Games'), h('div', { class: 'px-dice' }, Object.keys(DICE).map(x => h('button', { type: 'button', onclick: () => { closeModal(); post({ content: x, meta: { plus: 'dice' } }).catch(() => {}); } }, x))));

function checklistDialog() {
  const t = h('input', { maxlength: 100, required: true, placeholder: L('Titre', 'Title'), 'aria-label': L('Titre', 'Title') }), l = h('textarea', { rows: 6, required: true, placeholder: L('Une tâche par ligne (30 max.)', 'One task per line (30 max.)'), 'aria-label': L('Tâches', 'Tasks') });
  modal(L('Liste de tâches', 'Checklist'), h('form', { class: 'form', onsubmit: ev => { ev.preventDefault(); const items = l.value.split('\n').map(x => x.trim().slice(0, 100)).filter(Boolean).slice(0, 30); if (!items.length || !t.value.trim()) return; closeModal(); post({ content: '☑️ ' + t.value.trim(), meta: { plus: 'check', items } }).catch(() => {}); } }, t, l, h('button', { class: 'btn primary wide' }, L('Envoyer', 'Send'))));
}
async function drawChecks(box, id, items) {
  const scope = active('dm') ? 'dm' : 'space', q = `plus_checks?scope=eq.${scope}&message_id=eq.${id}`;
  let rows = []; try { rows = await db(q + '&select=idx,user_id'); } catch {}
  if (e.loadProfiles) await e.loadProfiles(rows.map(r => r.user_id)).catch(() => {});
  box.replaceChildren(...items.map((x, i) => { const r = rows.find(y => y.idx === i); return h('button', { type: 'button', class: 'px-item' + (r ? ' on' : ''), role: 'checkbox', 'aria-checked': String(!!r), onclick: async ev => {
    ev.stopPropagation(); try { if (r) await db(q + '&idx=eq.' + i, { method: 'DELETE' }); else await db('plus_checks', { method: 'POST', body: { scope, message_id: id, idx: i, user_id: S.me.id } }); } catch (z) { if (z.code !== '23505') err(z); } drawChecks(box, id, items); } },
    h('i', {}, r ? '✓' : ''), h('span', {}, String(x), r ? h('small', {}, e.nameOf(r.user_id)) : '')); }), h('small', { class: 'muted' }, rows.length + ' / ' + items.length));
}

function burst(x, host = document.body, n = 22) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) n = 3;
  for (let i = 0; i < n; i++) { const s = h('span', { class: 'px-fx', 'aria-hidden': 'true' }, x); s.style.left = Math.random() * 94 + '%'; s.style.animationDelay = Math.random() * .7 + 's'; s.style.fontSize = 20 + Math.random() * 26 + 'px'; host.append(s); setTimeout(() => s.remove(), 3400); }
}
function fxDialog() {
  const ta = document.querySelector('#composer-ta'), t = ta && ta.value.trim();
  if (!t) return toast(L('Écris d’abord ton message, puis choisis un effet.', 'Write your message first, then pick an effect.'));
  modal(L('Envoyer avec un effet', 'Send with effect'), h('div', { class: 'px-dice' }, ['🎉', '❤️', '🔥', '👍', '💩', '❄️'].map(x => h('button', { type: 'button', onclick: async () => { closeModal(); try { await post({ content: t, meta: { fx: x } }); const n = document.querySelector('#composer-ta'); if (n && n.value.trim() === t) n.value = ''; } catch {} } }, x))));
}

/* ---------- Message vidéo rond ---------- */
async function roundVideo() {
  const a = active(); if (!a || busy()) return;
  if (!window.MediaRecorder) return toast(L('Navigateur non pris en charge.', 'Browser not supported.'));
  const dest = { type: a.type, id: a.id }; let st;
  try { st = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: 480, height: 480, facingMode: 'user' } }); } catch (x) { return toast(x.name === 'NotAllowedError' ? L('Caméra refusée.', 'Camera denied.') : x.message); }
  const type = ['video/mp4', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)), rec = new MediaRecorder(st, { mimeType: type, videoBitsPerSecond: 900000 }), parts = [];
  const v = h('video', { autoplay: true, playsinline: true, class: 'px-circle' }), time = h('b', {}, '0:00'), ui = overlay(L('Message vidéo', 'Video message'), 'round');
  v.muted = true; v.srcObject = st; let thumb = null, ok = false; const t0 = Date.now(); let secs = 0;
  const snap = () => new Promise(r => { const c = document.createElement('canvas'), m = Math.min(v.videoWidth, v.videoHeight); c.width = c.height = 320; c.getContext('2d').drawImage(v, (v.videoWidth - m) / 2, (v.videoHeight - m) / 2, m, m, 0, 0, 320, 320); c.toBlob(r, 'image/jpeg', .75); });
  const stop = async send => { if (rec.state === 'inactive') return; ok = send; secs = (Date.now() - t0) / 1000; if (send && v.videoWidth) thumb = await snap(); if (rec.state !== 'inactive') rec.stop(); };
  const iv = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); time.textContent = e.fmtDur(s); if (s >= 60) stop(true); }, 500);
  rec.ondataavailable = x => x.data.size && parts.push(x.data);
  rec.onstop = () => { clearInterval(iv); st.getTracks().forEach(t => t.stop()); ui.el.remove(); room = null; if (!ok) return; if (secs < 1) return toast(L('Trop court.', 'Too short.'));
    const blob = new Blob(parts, { type }); e.sendMedia(dest, [{ kind: 'video', blob, thumb, name: 'video.' + type.split('/')[1], type, size: blob.size, duration: Math.round(secs), meta: { w: 1, h: 1, plus: 'round' }, preview: thumb ? URL.createObjectURL(thumb) : null }], { caption: '' }); };
  room = { close: () => stop(false) }; ui.body.append(v, time); ui.bar.append(ctl('✕', L('Annuler', 'Cancel'), () => stop(false), 'end'), ctl('➤', L('Envoyer', 'Send'), () => stop(true), 'ok')); rec.start(1000);
}

/* ---------- Dessin, réponses rapides, dictée, export, thèmes ---------- */
function doodle() {
  const c = h('canvas', { class: 'px-canvas', width: 800, height: 800 }), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 800); g.lineCap = g.lineJoin = 'round';
  let col = '#111111', w = 8, p = null; const at = ev => { const b = c.getBoundingClientRect(); return [(ev.clientX - b.left) * 800 / b.width, (ev.clientY - b.top) * 800 / b.height]; };
  const line = ev => { if (!p) return; const n = at(ev); g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(...p); g.lineTo(...n); g.stroke(); p = n; };
  c.onpointerdown = ev => { c.setPointerCapture(ev.pointerId); p = at(ev); line(ev); }; c.onpointermove = line; c.onpointerup = c.onpointercancel = () => { p = null; };
  modal(L('Dessin', 'Drawing'), c, h('div', { class: 'px-chips' }, h('input', { type: 'color', value: col, 'aria-label': L('Couleur', 'Colour'), oninput: ev => { col = ev.target.value; } }), h('input', { type: 'range', min: 2, max: 50, value: w, 'aria-label': L('Épaisseur', 'Width'), oninput: ev => { w = Number(ev.target.value); } }), btn(L('Effacer', 'Clear'), () => { g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 800); }, 'chip')),
    btn(L('Continuer', 'Continue'), () => c.toBlob(b => { closeModal(); e.attachDialog([new File([b], 'dessin.png', { type: 'image/png' })]); }, 'image/png')));
}
const insert = t => { const ta = document.querySelector('#composer-ta'); if (!ta) return; ta.value = (ta.value ? ta.value.trimEnd() + ' ' : '') + t; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); };
function quick() {
  const k = 'fano.plus.quick.' + S.me.id, list = store(k, []), inp = h('input', { maxlength: 500, placeholder: L('Nouvelle réponse', 'New reply'), 'aria-label': L('Nouvelle réponse', 'New reply') });
  modal(L('Réponses rapides', 'Quick replies'), h('p', { class: 'muted small' }, L('Enregistrées sur cet appareil.', 'Saved on this device.')), ...list.map((t, i) => h('div', { class: 'px-quick' }, btn(t, () => { closeModal(); insert(t); }, 'row-btn'), h('button', { class: 'icon', type: 'button', 'aria-label': L('Supprimer', 'Delete'), onclick: () => { list.splice(i, 1); save(k, list); quick(); } }, ico('close')))),
    h('form', { class: 'form', onsubmit: ev => { ev.preventDefault(); const t = inp.value.trim(); if (t) { save(k, [...list, t].slice(-30)); quick(); } } }, inp, h('button', { class: 'btn primary wide' }, L('Ajouter', 'Add'))));
}
function dictate() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R) return toast(L('Dictée non disponible dans ce navigateur.', 'Dictation is not available in this browser.'));
  const r = new R(); r.lang = e.locale(); r.onresult = ev => insert(ev.results[0][0].transcript); r.onerror = ev => toast(L('Dictée interrompue : ', 'Dictation stopped: ') + ev.error); r.onstart = () => toast(L('Parle maintenant…', 'Speak now…')); r.start();
}
async function exportChat(fmt) {
  const a = active(); if (!a) return; const sp = a.type === 'group' && spaceOf(a.id);
  if (sp && sp.no_forward && !e.isAdmin(sp)) return toast(L('L’administrateur interdit la copie du contenu.', 'The admin does not allow copying content.'));
  closeModal(); toast(L('Préparation…', 'Preparing…'));
  const [tb, col, who] = { dm: ['dm_messages', 'conversation_id', 'sender_id'], group: ['space_messages', 'space_id', 'author_id'], saved: ['saved_messages', 'owner_id', 'owner_id'] }[a.type], id = a.type === 'saved' ? S.me.id : a.id, rows = [];
  try {
    for (let o = 0; o < 20000; o += 500) { const p = await db(`${tb}?${col}=eq.${id}&select=*&order=created_at.asc,id.asc&limit=500&offset=${o}`); rows.push(...p.filter(m => !m.view_once)); if (p.length < 500) break; }
    await e.loadProfiles([...new Set(rows.map(m => m[who]))]); if (a.type === 'dm' && e.e2e) await e.e2e.openRows(rows, id);
  } catch (x) { return err(x); }
  const data = rows.map(m => ({ date: m.created_at, from: e.nameOf(m[who]), text: m.content, type: m.kind || 'text', file: m.file_name || undefined })), esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const out = fmt === 'json' ? JSON.stringify(data, null, 2) : '<!doctype html><meta charset="utf-8"><title>FANOGram</title><style>body{font:16px system-ui;max-width:700px;margin:24px auto;padding:0 16px}p{white-space:pre-wrap;margin:2px 0 14px}small{color:#666}</style>' + data.map(m => `<b>${esc(m.from)}</b> <small>${esc(new Date(m.date).toLocaleString(e.locale()))}</small><p>${esc(m.text || '[' + m.type + (m.file ? ' : ' + m.file : '') + ']')}</p>`).join('');
  const u = URL.createObjectURL(new Blob([out], { type: fmt === 'json' ? 'application/json' : 'text/html' })), l = h('a', { href: u, download: 'fanogram-' + new Date().toISOString().slice(0, 10) + '.' + fmt }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
}
const exportDialog = () => modal(L('Exporter la discussion', 'Export chat'), h('p', { class: 'muted' }, L('Textes et noms de fichiers. Les médias et les messages à vue unique ne sont pas inclus.', 'Text and file names. Media and view-once messages are not included.')), btn('HTML', () => exportChat('html')), btn('JSON', () => exportChat('json'), 'btn wide'));
const thKey = () => S.active ? S.active.type + ':' + S.active.id : '';
/* Thèmes de discussion façon Telegram : [id, emoji, nom FR, nom EN, fond (dégradé), bulle envoyée, bulle reçue, texte envoyé, sombre] */
const TG = [
 ['snow','⛄','Neige','Snow',['#cfe4f4','#f3f9fd'],'linear-gradient(135deg,#3b8fd9,#66b4f2)','#ffffff','#ffffff',0],
 ['diamond','💎','Diamant','Diamond',['#0b1f3a','#145a7a','#0e3350'],'linear-gradient(135deg,#1aa7c8,#2d6fdb)','#17304d','#ffffff',1],
 ['teacher','🧑‍🏫','Tableau','Chalkboard',['#1f4a3b','#2f6b55'],'linear-gradient(135deg,#e8e2c4,#f6efd0)','#27483c','#2a3a2f',1],
 ['tulip','🌷','Tulipe','Tulip',['#f9c9d6','#f4a3bd','#fbe3ea'],'linear-gradient(135deg,#e5527f,#f27da0)','#ffffff','#ffffff',0],
 ['crystal','🔮','Cristal','Crystal ball',['#2a1458','#5a2d9c','#2c1a63'],'linear-gradient(135deg,#8f5bf0,#c07cf5)','#3b2475','#ffffff',1],
 ['tree','🎄','Sapin','Christmas tree',['#103a24','#1c6b3e','#0f3321'],'linear-gradient(135deg,#c8372d,#e2574c)','#1d4c33','#ffffff',1],
 ['gift','🎁','Cadeau','Gift',['#f6d8a8','#e8a56b','#f8e3c2'],'linear-gradient(135deg,#d3382f,#f0604f)','#fff4e0','#ffffff',0],
 ['moon','🌚','Nouvelle lune','New moon',['#08090d','#1b1e29'],'linear-gradient(135deg,#4a5370,#6a7596)','#1d212d','#ffffff',1],
 ['party','🥳','Fête','Party',['#ffd1e8','#ffe9a8','#bde7ff'],'linear-gradient(135deg,#ff5fa2,#ffa94d)','#ffffff','#ffffff',0],
 ['unicorn','🦄','Licorne','Unicorn',['#f9d5f2','#d2e6ff','#d9f7e8'],'linear-gradient(135deg,#b07cf0,#f08ad0)','#ffffff','#ffffff',0],
 ['ocean','🌊','Océan','Ocean',['#7ec8e8','#2f86b8','#9fdcf0'],'linear-gradient(135deg,#0f6fb0,#2b9bd6)','#ffffff','#ffffff',0],
 ['sunset','🌅','Coucher de soleil','Sunset',['#ffb37a','#f0698b','#6c4ba6'],'linear-gradient(135deg,#e2503c,#f58a3b)','#fff3ea','#ffffff',0],
 ['forest','🌲','Forêt','Forest',['#b7dcbc','#5aa271','#cfe9c9'],'linear-gradient(135deg,#2e8b57,#4fb27a)','#ffffff','#ffffff',0],
 ['autumn','🍂','Automne','Autumn',['#f3d3a2','#d9915a','#f6e2bd'],'linear-gradient(135deg,#b4531f,#d9772f)','#fff7e8','#ffffff',0],
 ['ice','🧊','Glace','Ice',['#d7f1f7','#a8dce8','#e7f8fc'],'linear-gradient(135deg,#2aa3c4,#5bc6df)','#ffffff','#ffffff',0],
 ['night','🌌','Nuit étoilée','Starry night',['#050b20','#162a5c','#2a1d5c'],'linear-gradient(135deg,#3a6ee0,#7b57e6)','#161f3d','#ffffff',1]
];
function themeCss() { /* les styles des thèmes sont dans plus.css */ }
function themes() {
  themeCss();
  const all = store('fano.plus.themes', {}), cur = all[thKey()] || '';
  const set = n => { const k = thKey(); if (n) all[k] = n; else delete all[k]; save('fano.plus.themes', all); closeModal(); decorate(); };
  const card = (id, emoji, name) => h('button', { type: 'button', class: 'px-tp' + (cur === id ? ' on' : ''), 'data-th': id, onclick: () => set(id), 'aria-label': name },
    h('i', { class: 'in' }), h('i', { class: 'out' }), h('b', {}, emoji + ' ' + name));
  modal(L('Fond d’écran', 'Wallpaper'), h('div', { class: 'px-tps' }, h('button', { type: 'button', class: 'px-tp def' + (!cur ? ' on' : ''), onclick: () => set('') }, h('b', {}, '✕ ' + L('Par défaut', 'Default'))),
    ...TG.map(([id, em, fr, en]) => card(id, em, L(fr, en)))), h('p', { class: 'muted small' }, L('Visible seulement par toi, sur cet appareil.', 'Only visible to you, on this device.')));
}

/* ---------- Stickers animés (emojis animés, sans fichier à télécharger) ---------- */
const ANIM = ['bounce', 'spin', 'pulse', 'shake', 'float', 'wiggle', 'flip', 'beat', 'tada'];
const STK = [['😂','shake'],['😍','beat'],['🥰','pulse'],['😎','bounce'],['🤩','tada'],['😭','shake'],['😡','wiggle'],['🤯','tada'],['🥳','bounce'],['😴','float'],['👋','wiggle'],['👍','bounce'],['👏','pulse'],['🙏','float'],['💪','pulse'],['❤️','beat'],['💔','shake'],['🔥','pulse'],['⭐','spin'],['🎉','tada'],['🎁','bounce'],['🌹','float'],['🐱','wiggle'],['🐶','bounce'],['🦄','float'],['🚀','float'],['⚽','bounce'],['🎶','wiggle'],['🍕','spin'],['☕','float'],['🌞','spin'],['🌈','pulse'],['💎','flip'],['👑','tada'],['🤝','bounce'],['✅','pulse']];
function stickersAnim() {
  modal(L('Stickers animés', 'Animated stickers'), h('div', { class: 'px-stk' }, STK.map(([em, an]) => h('button', { type: 'button', class: 'px-a-' + an, onclick: async () => { closeModal(); try { await post({ content: em, meta: { plus: 'anim', anim: an } }); } catch {} } }, em))));
}

/* ---------- Icônes (SVG en ligne, trait uniforme) ---------- */
const svg = path => { const s = h('span', { class: 'px-ic', 'aria-hidden': 'true' }); s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>'; return s; };
const P = {
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9.5h.01M15 9.5h.01"/>',
  dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 8h.01M16 8h.01M8 16h.01M16 16h.01M12 12h.01"/>',
  check: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>',
  spark: '<path d="M11 3l1.9 5.1L18 10l-5.100 1.900L11 17l-1.900-5.100L4 10l5.100-1.900z"/><path d="M19 15l.8 2.200L22 18l-2.200.8L19 21l-.8-2.200L16 18l2.200-.8z"/>',
  pencil: '<path d="M4 20l4.200-1L19.500 7.700a2.100 2.100 0 0 0-3-3L5.200 16z"/><path d="M14.500 6.500l3 3"/>',
  zap: '<path d="M13 3 5 13.500h6L10 21l8-10.500h-6z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>',
  head: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4.500" height="6.500" rx="1.800"/><rect x="16.500" y="14" width="4.500" height="6.500" rx="1.800"/>',
  live: '<circle cx="12" cy="12" r="2.200"/><path d="M7.700 7.700a6 6 0 0 0 0 8.600M16.300 7.700a6 6 0 0 1 0 8.600M4.800 4.800a10 10 0 0 0 0 14.400M19.200 4.800a10 10 0 0 1 0 14.400"/>',
  people: '<circle cx="9" cy="8" r="3.500"/><path d="M3 20a6 6 0 0 1 12 0M16.500 4.700a3.500 3.500 0 0 1 0 6.600M21 20a6 6 0 0 0-3.800-5.600"/>',
  down: '<path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M5 20h14"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.400 0 2-.9 2-1.800 0-1.200-1-1.500-1-2.700 0-1 .8-1.500 1.800-1.500H17a4 4 0 0 0 4-4C21 6.500 17 3 12 3z"/><path d="M7.500 11h.01M10 7.500h.01M14.500 7.500h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="9.500" rx="2.500"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  grid: '<rect x="4" y="4" width="6.500" height="6.500" rx="1.800"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.800"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.800"/><path d="M16.800 13.500v6.500M13.500 16.800H20"/>',
  cam: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3.200"/>'
};

/* ---------- Micro / caméra ronde : un seul bouton, comme Telegram ----------
   Toucher = changer de mode (micro ⇄ caméra), sans rien lancer.
   Maintenir = enregistrer · relâcher = envoyer · glisser vers le haut = verrouiller · glisser vers la gauche = annuler. */
let rmode = store('fano.plus.rmode', 'mic');
function recIcon(sendb) {
  const ta = document.querySelector('#composer-ta'), want = sendb.classList.contains('mic') && rmode === 'cam' && !(ta && ta.value.trim());
  const has = !!sendb.querySelector('[data-px-cam]');
  if (want && !has) { const i = svg(P.cam); i.setAttribute('data-px-cam', '1'); sendb.replaceChildren(i); }
  if (want) sendb.setAttribute('aria-label', L('Message vidéo rond (maintenir pour enregistrer)', 'Round video (hold to record)'));
  else if (sendb.classList.contains('mic')) sendb.setAttribute('aria-label', L('Message vocal (maintenir pour enregistrer)', 'Voice message (hold to record)'));
}
function waitFor(sel, then, ms = 6000) { const t0 = Date.now(), iv = setInterval(() => { const n = document.querySelector(sel); if (n) { clearInterval(iv); then(n); } else if (Date.now() - t0 > ms) clearInterval(iv); }, 60); }
function bindRec(sendb) {
  if (sendb.dataset.pxrec) return; sendb.dataset.pxrec = '1';
  const isMic = () => sendb.classList.contains('mic');
  let g = null, pass = false;
  // le clic d’origine (qui lançait l’enregistrement dès qu’on touchait) est neutralisé : seul le maintien enregistre
  const toggle = () => { rmode = rmode === 'mic' ? 'cam' : 'mic'; save('fano.plus.rmode', rmode); if (rmode === 'mic') sendb.replaceChildren(ico('mic')); recIcon(sendb); toast(rmode === 'cam' ? L('Message vidéo rond. Maintiens le bouton pour filmer.', 'Round video. Hold the button to record.') : L('Message vocal. Maintiens le bouton pour parler.', 'Voice message. Hold the button to talk.')); };
  sendb.addEventListener('click', ev => { if (pass || !isMic()) return; ev.stopImmediatePropagation(); ev.preventDefault(); if (ev.detail === 0) toggle(); }, true);
  sendb.addEventListener('contextmenu', ev => { if (isMic()) { ev.preventDefault(); ev.stopImmediatePropagation(); } }, true);
  const ui = () => document.querySelector('#composer .px-hold');
  function hold() {
    if (!g) return; g.hold = true; if (navigator.vibrate) navigator.vibrate(15);
    const comp = document.querySelector('#composer');
    if (comp) comp.append(h('div', { class: 'px-hold', 'aria-hidden': 'true' }, h('div', { class: 'px-lockpill' }, svg(P.lock), h('b', {}, '⌃')), h('div', { class: 'px-slide' }, '‹ ' + L('Glisse pour annuler', 'Slide to cancel'))));
    if (rmode === 'cam') { if (busy()) { g.abort = true; return; } roundVideo(); }
    else { pass = true; sendb.dispatchEvent(new MouseEvent('click', { bubbles: false, cancelable: true })); pass = false; }
  }
  function finish(s) {
    const u = ui(); if (u) u.remove(); if (s.abort) return;
    if (s.lock) { toast(L('Enregistrement verrouillé : utilise ➤ pour envoyer ou 🗑 pour annuler.', 'Recording locked: use ➤ to send or 🗑 to cancel.')); return; }
    if (rmode === 'cam') waitFor('.px-room.round .px-ctl.' + (s.cancel ? 'end' : 'ok'), b => b.click());
    else waitFor('#recbar', bar => { const bs = bar.querySelectorAll('button'); (s.cancel ? bs[1] : bar.querySelector('.send')).click(); });
  }
  sendb.addEventListener('pointerdown', ev => {
    if (!isMic() || ev.button > 0 || g) return;
    g = { x: ev.clientX, y: ev.clientY, hold: false, lock: false, cancel: false };
    try { sendb.setPointerCapture(ev.pointerId); } catch { /* ok */ }
    g.timer = setTimeout(hold, 260);
  });
  sendb.addEventListener('pointermove', ev => {
    if (!g || !g.hold || g.lock) return;
    const dx = ev.clientX - g.x, dy = ev.clientY - g.y, u = ui();
    if (dy < -64) { g.lock = true; g.cancel = false; if (u) u.classList.add('lock'); if (navigator.vibrate) navigator.vibrate(10); return; }
    g.cancel = dx < -90; if (u) { u.classList.toggle('cancel', g.cancel); u.style.setProperty('--dx', Math.max(-120, Math.min(0, dx)) + 'px'); u.style.setProperty('--dy', Math.max(-70, Math.min(0, dy)) + 'px'); }
  });
  const up = ev => {
    if (!g) return; clearTimeout(g.timer); const s = g; g = null;
    if (!s.hold) { if (ev.type === 'pointerup') toggle(); return; }
    if (ev.type === 'pointercancel') s.cancel = true;
    finish(s);
  };
  sendb.addEventListener('pointerup', up); sendb.addEventListener('pointercancel', up);
}

/* ---------- Mise en forme du texte : barre claire + aperçu en direct ---------- */
const FMT = [
  ['B', 'Gras', 'Bold', '**', '**', 'fb-b'], ['I', 'Italique', 'Italic', '__', '__', 'fb-i'], ['U', 'Souligné', 'Underline', '++', '++', 'fb-u'],
  ['S', 'Barré', 'Strikethrough', '~~', '~~', 'fb-s'], ['</>', 'Code', 'Code', '`', '`', 'fb-c'], ['▇▇', 'Texte caché (spoiler)', 'Hidden text (spoiler)', '||', '||', 'fb-h']
];
const MARK = /(\*\*|__|\+\+|~~|\|\||`)/;
function fmtToggle(ta, m1, m2) {
  let st = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
  if (st === en) { // aucun texte choisi : on prend le mot sous le curseur
    const w = /[^\s]/; let a = st, b = en;
    while (a > 0 && w.test(v[a - 1])) a--; while (b < v.length && w.test(v[b])) b++; st = a; en = b;
  }
  const sel = v.slice(st, en); let out, c1, c2;
  if (sel.length >= m1.length + m2.length && sel.startsWith(m1) && sel.endsWith(m2)) { const inner = sel.slice(m1.length, sel.length - m2.length); out = v.slice(0, st) + inner + v.slice(en); c1 = st; c2 = st + inner.length; }
  else if (v.slice(Math.max(0, st - m1.length), st) === m1 && v.slice(en, en + m2.length) === m2) { out = v.slice(0, st - m1.length) + sel + v.slice(en + m2.length); c1 = st - m1.length; c2 = c1 + sel.length; }
  else { out = v.slice(0, st) + m1 + sel + m2 + v.slice(en); c1 = st + m1.length; c2 = c1 + sel.length; }
  ta.value = out; ta.focus(); ta.setSelectionRange(c1, c2); ta.dispatchEvent(new Event('input', { bubbles: true }));
}
function fmtBar(comp, ta) {
  if (comp.querySelector('.px-fmt')) return;
  const prev = h('div', { class: 'px-prev', hidden: true }), body = h('div', { class: 'px-prevtxt' }), tip = h('small', {}, L('Aperçu de ton message', 'Preview of your message'));
  prev.append(tip, body);
  const upd = () => { const t = ta.value, on = MARK.test(t); prev.hidden = !on; if (!on) return; try { body.replaceChildren(...(e.richText ? e.richText(t) : [t]).map(n => typeof n === 'string' ? document.createTextNode(n) : n)); } catch { body.textContent = t; } };
  ta.addEventListener('input', upd); ta.addEventListener('focus', upd);
  const bar = h('div', { class: 'px-fbar', role: 'toolbar', 'aria-label': L('Mise en forme du texte', 'Text formatting') },
    ...FMT.map(([ch, fr, en, m1, m2, cls]) => h('button', { type: 'button', class: 'px-fb ' + cls, title: L(fr, en), 'aria-label': L(fr, en), onmousedown: ev => ev.preventDefault(), onclick: () => fmtToggle(ta, m1, m2) }, h('span', {}, ch), h('small', {}, L(fr.split(' ')[0], en.split(' ')[0])))),
    h('button', { type: 'button', class: 'px-fb', title: L('Retirer la mise en forme', 'Clear formatting'), 'aria-label': L('Retirer la mise en forme', 'Clear formatting'), onmousedown: ev => ev.preventDefault(), onclick: () => { ta.value = ta.value.replace(/(\*\*|__|\+\+|~~|\|\|)/g, '').replace(/`/g, ''); ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); } }, h('span', {}, '⌫'), h('small', {}, L('Effacer', 'Clear'))));
  comp.append(h('div', { class: 'px-fmt' }, prev, bar));
  ta.addEventListener('keydown', ev => { if (!(ev.ctrlKey || ev.metaKey)) return; const m = { b: ['**', '**'], i: ['__', '__'], u: ['++', '++'] }[ev.key.toLowerCase()]; if (m) { ev.preventDefault(); fmtToggle(ta, m[0], m[1]); } });
  upd();
}

/* ---------- Menu Plus ---------- */
function menu() {
  const a = active(); if (!a) return; const g = a.type === 'group' && spaceOf(a.id), other = a.type === 'dm' && e.profOf(peerOf(a.id)), human = other && !other.is_bot && !other.is_official;
  const tile = (cls, icon, t, f) => h('button', { class: 'px-tile', type: 'button', onclick: () => { closeModal(); f(); } }, h('span', { class: 'px-chip ' + cls }, svg(icon)), h('span', { class: 'px-tl' }, t));
  const sect = (title, ...tiles) => { const t = tiles.filter(Boolean); return t.length ? h('section', { class: 'px-sec' }, h('h4', {}, title), h('div', { class: 'px-tiles' }, t)) : ''; };
  modal('FANOGram Plus', h('div', { class: 'px-sheet' },
    sect(L('Envoyer', 'Send'),
      tile('c1', P.smile, L('Stickers animés', 'Animated stickers'), stickersAnim), tile('c2', P.spark, L('Effet', 'Effect'), fxDialog), tile('c3', P.pencil, L('Dessin', 'Drawing'), doodle),
      tile('c4', P.dice, L('Jeux', 'Games'), diceDialog), a.type !== 'saved' ? tile('c5', P.check, L('Tâches', 'Checklist'), checklistDialog) : '', tile('c6', P.mic, L('Dictée', 'Dictation'), dictate), tile('c7', P.zap, L('Réponses rapides', 'Quick replies'), quick)),
    sect(L('Discussion', 'Chat'),
      tile('c8', P.palette, L('Fond d’écran', 'Wallpaper'), themes), human ? tile('c9', P.lock, L('Discussion secrète', 'Secret chat'), () => secret(a.id)) : '',
      g && g.kind !== 'channel' ? tile('c2', P.head, L('Salon vocal', 'Voice chat'), () => voiceChat(a.id)) : '', g && g.kind !== 'channel' ? tile('c5', P.cam, L('Appel vidéo de groupe', 'Group video call'), () => videoChat(a.id)) : '', g ? tile('c10', P.live, L('Direct', 'Live'), () => (e.isAdmin(g) ? askLive(a.id) : live(a.id))) : '',
      tile('c11', P.down, L('Exporter', 'Export'), exportDialog)),
    sect(L('Contacts', 'Contacts'), tile('c12', P.people, L('Mes contacts', 'My contacts'), () => e.findContacts && e.findContacts())),
    sect(L('Outils et réglages', 'Tools and settings'), ...((e.plusTiles ? e.plusTiles(a, g) : []).map(t => tile(t.cls, t.icon, t.label, t.run))))));
}

const old = e.featurePreview;
e.featurePreview = (title, icon, ...rest) => {
  const a = S.active, is = k => title === e.t(k);
  if (is('Translate message')) return translate(rest[2]);
  if (is('Push notifications')) return pushDialog();
  if (is('Voice chat') && a) return voiceChat(a.id);
  if (is('Live stream') && a) return askLive(a.id);
  if (is('Secret chat')) return a && a.type === 'dm' ? secret(a.id) : toast(L('Ouvre une discussion privée, puis menu ⋮ → discussion secrète.', 'Open a private chat, then menu ⋮ → secret chat.'));
  return old(title, icon, ...rest);
};

/* ---------- Habillage de l'interface après chaque rendu ---------- */
const seenFx = new Set(store('fano.plus.fx', [])); let queued = false;
function speak(t) { const s = window.speechSynthesis; if (!s) return toast(L('Lecture vocale indisponible.', 'Speech unavailable.')); s.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = e.locale(); s.speak(u); }
function decorate() {
  queued = false; if (!S.me) return;
  const crow = document.querySelector('#composer .crow');
  if (crow && active() && !crow.querySelector('.px-open')) crow.prepend(h('button', { class: 'icon px-open', type: 'button', title: 'FANOGram Plus', 'aria-label': 'FANOGram Plus', onclick: menu }, svg(P.grid)));
  const sendb = document.querySelector('#composer #sendbtn'), ta0 = document.querySelector('#composer-ta'), comp = document.querySelector('#composer');
  if (sendb && ta0 && active()) { bindRec(sendb); recIcon(sendb); }
  if (comp && ta0 && active()) fmtBar(comp, ta0);
  // Photos et vidéos : un bouton ⋮ (ou clic droit) ouvre le menu du message, d'où on peut sélectionner ou supprimer
  document.querySelectorAll('.bubble[data-mid]:not([data-pxm])').forEach(b => {
    b.dataset.pxm = '1'; if (!b.querySelector('.mimg, video, img.mphoto')) return;
    const open = () => b.dispatchEvent(new MouseEvent('click', { bubbles: false }));
    b.append(h('button', { class: 'px-bm', type: 'button', 'aria-label': L('Options du message', 'Message options'), onclick: ev => { ev.stopPropagation(); open(); } }, '⋮'));
    b.addEventListener('contextmenu', ev => { ev.preventDefault(); open(); });
  });
  const box = document.querySelector('#msgs'); if (box) box.dataset.pxth = store('fano.plus.themes', {})[thKey()] || '';
  const md = document.querySelector('#modal');
  if (md && !md.dataset.px && Date.now() - lastTap < 600) { md.dataset.px = '1'; const m = S.thread.find(x => x.id === lastMid), rows = md.querySelectorAll('.row-btn'); if (m && m.text && rows.length) { rows[rows.length - 1].before(btn('🔊 ' + L('Lire à voix haute', 'Read aloud'), () => { closeModal(); speak(m.text); }, 'row-btn')); rows[rows.length - 1].before(btn('⏰ ' + L('Me le rappeler', 'Remind me'), () => { closeModal(); if (e.remind) e.remind(m); }, 'row-btn')); } }
  document.querySelectorAll('.bubble[data-mid]:not([data-px])').forEach(b => {
    b.dataset.px = '1'; const m = S.thread.find(x => x.id === b.dataset.mid), meta = m && m.f && m.f.meta; if (!meta || m.pending) return;
    const join = (t, f) => b.append(h('button', { class: 'px-join', type: 'button', onclick: ev => { ev.stopPropagation(); f(); } }, t)), a = S.active;
    if (meta.fx && !seenFx.has(m.id)) { seenFx.add(m.id); save('fano.plus.fx', [...seenFx].slice(-200)); if (Date.now() - new Date(m.at) < 864e5) burst(String(meta.fx).slice(0, 4)); }
    if (meta.plus === 'dice' && DICE[m.text]) b.append(h('div', { class: 'px-roll' }, diceText(m.text, roll(m.id, m.text))));
    else if (meta.plus === 'check' && Array.isArray(meta.items)) { const c = h('div', { class: 'px-check' }); b.append(c); drawChecks(c, m.id, meta.items.slice(0, 30)); }
    else if (meta.plus === 'round') b.classList.add('px-round');
    else if (meta.plus === 'anim' && ANIM.includes(meta.anim)) b.classList.add('px-anim', 'px-a-' + meta.anim, 'nobg');
    else if (meta.plus === 'voice' && a.type === 'group') join(L('Rejoindre', 'Join'), () => voiceChat(a.id));
    else if (meta.plus === 'vvideo' && a.type === 'group') join(L('Rejoindre', 'Join'), () => videoChat(a.id));
    else if (meta.plus === 'live' && a.type === 'group' && m.from !== S.me.id) join(L('Regarder', 'Watch'), () => live(a.id));
    else if (meta.plus === 'secret' && a.type === 'dm') join(L('Ouvrir', 'Open'), () => secret(a.id));
  });
}
new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(decorate); } }).observe(document.body, { childList: true, subtree: true });
// En mode sélection, toucher une photo ou une vidéo la (dé)sélectionne au lieu d'ouvrir la visionneuse
document.addEventListener('click', ev => {
  if (!document.querySelector('.selhead')) return;
  const b = ev.target.closest && ev.target.closest('.bubble[data-mid]');
  if (!b || ev.target === b) return;
  ev.stopPropagation(); ev.preventDefault(); b.dispatchEvent(new MouseEvent('click', { bubbles: false }));
}, true);
window.addEventListener('pagehide', () => { if (room && room.close) room.close(); });
e.plus = { version: '4.4.0', roundVideo, themes, stickersAnim, pushDialog, videoChat, pushOk, curSub };
e.plusUi = { svg, P };
})();
