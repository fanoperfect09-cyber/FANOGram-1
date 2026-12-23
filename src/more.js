'use strict';
/* FANOGram 4.4 : outils additionnels (code lisible, aucune dépendance).
   Signalements par catégories · panneau de modération · brouillons · rappels · invitation aux notifications ·
   économie de données · autres appareils · statistiques de groupe. Chargé après plus.js. */
(() => {
const e = window.SOC;
if (!e || !e.h) return;
const { h, toast, modal, closeModal, db, S } = e;
const L = (fr, en) => (e.lang === 'fr' ? fr : en);
const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage plein */ } };
const err = x => toast(e.errTxt ? e.errTxt(x) : (x && x.message) || String(x));
const rpc = (name, body) => db('rpc/' + name, { method: 'POST', body: body || {} });
const btn = (label, run, cls = 'btn primary wide') => h('button', { class: cls, type: 'button', onclick: run }, label);

/* ---------- Textes des erreurs de la base (limite par minute, compte suspendu…) ---------- */
if (e.FR) Object.assign(e.FR, {
  'You are sending messages too fast. Please wait a few seconds.': 'Tu envoies trop de messages à la fois. Attends quelques secondes.',
  'Your account is suspended. You cannot send messages right now.': 'Ton compte est suspendu. Tu ne peux pas envoyer de messages pour le moment.',
  'You reached the limit of active statuses.': 'Tu as atteint la limite de statuts actifs.'
});

/* ---------- Signalement : catégories claires ---------- */
const CATS = [['spam', 'Spam ou publicité', 'Spam or ads'], ['abuse', 'Harcèlement ou insultes', 'Harassment or abuse'], ['violence', 'Violence ou menaces', 'Violence or threats'],
  ['adult', 'Contenu pour adultes', 'Adult content'], ['scam', 'Arnaque ou usurpation d’identité', 'Scam or impersonation'], ['minor', 'Danger pour des mineurs', 'Child safety'], ['other', 'Autre', 'Other']];
function reportForm(md) {
  const form = md.querySelector('form.form'), ta = form && form.querySelector('textarea');
  if (!ta || form.dataset.pxr) return; form.dataset.pxr = '1';
  let cat = 'other';
  const chips = h('div', { class: 'px-cats', role: 'radiogroup', 'aria-label': L('Motif', 'Reason') }, CATS.map(([k, fr, en]) => h('button', { type: 'button', role: 'radio', class: 'chip' + (k === cat ? ' on' : ''), 'data-k': k, onclick: () => { cat = k; chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.dataset.k === k)); } }, L(fr, en))));
  form.prepend(h('p', { class: 'muted small' }, L('Choisis le motif. Les modérateurs examinent chaque signalement.', 'Pick a reason. Moderators review every report.')), chips);
  // le formulaire d’origine exige un texte : on y ajoute la catégorie, et un texte par défaut si besoin
  form.addEventListener('submit', () => { const c = CATS.find(x => x[0] === cat), t = ta.value.trim(); ta.value = '[' + cat + '] ' + (t || c[2]); }, true);
}

/* ---------- Modération (réservée aux modérateurs inscrits dans la table « moderators ») ---------- */
let isMod = false, modAt = 0;
async function checkMod() {
  if (!S.me || Date.now() - modAt < 300000) return; modAt = Date.now();
  try { const r = await db('moderators?select=user_id&limit=1'); isMod = Array.isArray(r) && r.length > 0; } catch { isMod = false; }
}
const catOf = r => { const m = /^\[([a-z]+)\]\s*/.exec(r.reason || ''); return r.category || (m && m[1]) || 'other'; };
const catLabel = k => { const c = CATS.find(x => x[0] === k); return c ? L(c[1], c[2]) : k; };
async function modPanel(tab = 'open') {
  const body = h('div', { class: 'px-mod' }, h('p', { class: 'muted' }, L('Chargement…', 'Loading…')));
  const tabs = h('div', { class: 'etabs' }, [['open', L('À traiter', 'Open')], ['actioned', L('Traités', 'Handled')], ['bans', L('Suspendus', 'Suspended')]].map(([k, t]) => h('button', { type: 'button', class: k === tab ? 'on' : '', onclick: () => modPanel(k) }, t)));
  modal(L('Modération', 'Moderation'), tabs, body);
  const done = (p, msg) => p.then(() => { toast(msg); modPanel(tab); }).catch(err);
  try {
    if (tab === 'bans') {
      const rows = await rpc('sx_mod_bans');
      body.replaceChildren(...(rows.length ? rows.map(b => h('div', { class: 'px-rep' }, h('b', {}, b.pseudo || '?'), h('small', { class: 'muted' }, L('jusqu’au ', 'until ') + new Date(b.until_at).toLocaleString(e.locale())), b.reason ? h('p', {}, b.reason) : '', btn(L('Lever la suspension', 'Lift suspension'), () => done(rpc('sx_mod_unban', { p_user: b.user_id }), L('Suspension levée.', 'Suspension lifted.')), 'btn wide'))) : [h('p', { class: 'muted' }, L('Personne n’est suspendu.', 'Nobody is suspended.'))]));
      return;
    }
    const rows = await rpc('sx_mod_reports', { p_status: tab });
    body.replaceChildren(...(rows.length ? rows.map(r => {
      const ban = (hrs, label) => btn(label, () => { if (confirm(L('Suspendre ', 'Suspend ') + (r.subject_name || '?') + ' ?')) done(rpc('sx_mod_ban', { p_user: r.subject_id, p_hours: hrs, p_reason: catLabel(catOf(r)), p_report: r.id }), L('Compte suspendu.', 'Account suspended.')); }, 'btn danger');
      return h('div', { class: 'px-rep' },
        h('div', { class: 'px-rephead' }, h('span', { class: 'px-badge' }, catLabel(catOf(r))), h('small', { class: 'muted' }, new Date(r.created_at).toLocaleString(e.locale()))),
        h('p', {}, h('b', {}, r.subject_name || L('Cible inconnue', 'Unknown target')), r.banned ? ' 🚫' : '', h('small', { class: 'muted' }, ' · ' + L('signalé par ', 'reported by ') + (r.reporter_name || '?') + ' · ' + r.target_kind)),
        r.snippet ? h('blockquote', { class: 'px-src' }, r.snippet) : '', r.reason ? h('p', { class: 'muted small' }, r.reason.replace(/^\[[a-z]+\]\s*/, '')) : '',
        tab === 'open' ? h('div', { class: 'px-repacts' }, btn(L('Ignorer', 'Dismiss'), () => done(rpc('sx_mod_resolve', { p_report: r.id, p_status: 'dismissed' }), L('Signalement classé.', 'Report dismissed.')), 'btn'),
          r.subject_id && !r.banned ? [ban(24, '24 h'), ban(168, '7 ' + L('j', 'd')), ban(0, L('Définitif', 'Permanent'))] : '') : '');
    }) : [h('p', { class: 'muted' }, L('Aucun signalement ici.', 'No reports here.'))]));
  } catch (x) { body.replaceChildren(h('p', { class: 'muted' }, L('Modération indisponible : ', 'Moderation unavailable: ') + ((x && x.message) || x))); }
}

/* ---------- Statistiques d’un groupe ou d’un canal (administrateurs) ---------- */
async function stats(g) {
  const body = h('div', { class: 'px-stats' }, h('p', { class: 'muted' }, L('Chargement…', 'Loading…')));
  modal(L('Statistiques', 'Statistics') + ' · ' + g.name, body);
  try {
    const d = await rpc('sx_space_stats', { p_space: g.id });
    if (!d) return body.replaceChildren(h('p', { class: 'muted' }, L('Réservé aux administrateurs.', 'Admins only.')));
    const card = (n, t) => h('div', { class: 'px-sc' }, h('b', {}, String(n)), h('small', {}, t)), days = d.days || [], mx = Math.max(1, ...days.map(x => x.n));
    body.replaceChildren(h('div', { class: 'px-scs' }, card(d.members, L('membres', 'members')), card('+' + d.new7, L('cette semaine', 'this week')), card(d.msgs7, L('messages / 7 j', 'messages / 7 d')), card(d.msgs30, L('messages / 30 j', 'messages / 30 d')), card(d.posters7, L('personnes actives', 'active people'))),
      h('div', { class: 'px-bars', role: 'img', 'aria-label': L('Messages par jour', 'Messages per day') }, days.map(x => { const bar = h('i', {}); bar.style.height = Math.max(4, Math.round(80 * x.n / mx)) + 'px'; return h('div', {}, h('span', {}, String(x.n)), bar, h('small', {}, new Date(x.d + 'T12:00').toLocaleDateString(e.locale(), { weekday: 'short' }))); })));
  } catch (x) { body.replaceChildren(h('p', { class: 'muted' }, L('Statistiques indisponibles : ', 'Statistics unavailable: ') + ((x && x.message) || x))); }
}

/* ---------- Brouillons : le texte non envoyé est gardé par discussion ---------- */
function drafts() {
  const ta = document.querySelector('#composer-ta'), k = S.active ? S.active.type + ':' + S.active.id : '';
  if (!ta || !k) return;
  if (ta.dataset.pxd !== k) {
    ta.dataset.pxd = k; ta.dataset.pxh = '';
    const d = localStorage.getItem('fano.draft.' + k);
    if (d && !ta.value) { ta.value = d; ta.dispatchEvent(new Event('input', { bubbles: true })); }
    if (!ta.dataset.pxl) { ta.dataset.pxl = '1'; ta.addEventListener('input', () => { const kk = ta.dataset.pxd; if (!kk) return; if (ta.value) { try { localStorage.setItem('fano.draft.' + kk, ta.value); } catch { /* plein */ } } else localStorage.removeItem('fano.draft.' + kk); }); }
  }
  // message envoyé : le champ se vide sans événement, on efface alors le brouillon
  if (ta.value) ta.dataset.pxh = '1'; else if (ta.dataset.pxh === '1') { localStorage.removeItem('fano.draft.' + ta.dataset.pxd); ta.dataset.pxh = ''; }
}
setInterval(drafts, 500);

/* ---------- Rappels sur un message ---------- */
const RK = 'fano.reminders';
const reminders = () => store(RK, []);
function remind(m) {
  const text = String((m && m.text) || '').slice(0, 140) || L('Message', 'Message');
  const set = at => { const list = reminders(); list.push({ id: Date.now() + Math.random(), at, text, chat: S.active ? S.active.type + ':' + S.active.id : '' }); save(RK, list); closeModal(); toast(L('Rappel programmé pour ', 'Reminder set for ') + new Date(at).toLocaleString(e.locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }) + L('. L’application doit être ouverte.', '. The app must be open.')); };
  const inMs = ms => () => set(Date.now() + ms), tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); set(d.getTime()); };
  const when = h('input', { type: 'datetime-local', 'aria-label': L('Date et heure', 'Date and time') });
  modal(L('Me le rappeler', 'Remind me'), h('blockquote', { class: 'px-src' }, text), btn(L('Dans 10 minutes', 'In 10 minutes'), inMs(600000), 'btn wide'), btn(L('Dans 1 heure', 'In 1 hour'), inMs(3600000), 'btn wide'), btn(L('Dans 3 heures', 'In 3 hours'), inMs(10800000), 'btn wide'), btn(L('Demain à 9 h', 'Tomorrow at 9 am'), tomorrow, 'btn wide'),
    h('div', { class: 'px-when' }, when, btn(L('OK', 'OK'), () => { const t = new Date(when.value).getTime(); if (!isFinite(t) || t < Date.now() + 30000) return toast(L('Choisis une date dans le futur.', 'Pick a future date.')); set(t); }, 'btn')));
}
e.remind = remind;
function remindersList() {
  const list = reminders().sort((a, b) => a.at - b.at);
  modal(L('Mes rappels', 'My reminders'), ...(list.length ? list.map(r => h('div', { class: 'px-quick' }, h('span', { class: 'px-rtxt' }, h('b', {}, new Date(r.at).toLocaleString(e.locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })), h('small', { class: 'muted' }, r.text)), h('button', { class: 'icon', type: 'button', 'aria-label': L('Supprimer', 'Delete'), onclick: () => { save(RK, reminders().filter(x => x.id !== r.id)); remindersList(); } }, '✕'))) : [h('p', { class: 'muted' }, L('Aucun rappel. Appuie longuement sur un message, puis « Me le rappeler ».', 'No reminders. Open a message menu, then “Remind me”.'))]));
}
setInterval(() => {
  const now = Date.now(), all = reminders(), due = all.filter(r => r.at <= now);
  if (!due.length) return; save(RK, all.filter(r => r.at > now));
  due.forEach(r => {
    toast('⏰ ' + L('Rappel : ', 'Reminder: ') + r.text);
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) { try { new Notification('FANOGram', { body: '⏰ ' + r.text, tag: 'rem-' + r.id }); } catch { /* ok */ } }
  });
}, 15000);

/* ---------- Économie de données ---------- */
const saver = () => localStorage.getItem('fano.saver') === '1';
const applyQ = () => { window.fxQ = saver() ? { px: 1024, q: 0.7, kb: 600000 } : { px: 1600, q: 0.84, kb: 1572864 }; document.documentElement.classList.toggle('fx-saver', saver()); };
applyQ();
const KEEP = '.callscreen,.px-room,.storyview,.viewer';
function lazy(n) {
  const imgs = n.tagName === 'IMG' ? [n] : n.querySelectorAll ? [...n.querySelectorAll('img')] : [];
  imgs.forEach(i => { if (!i.hasAttribute('loading')) i.loading = 'lazy'; i.decoding = 'async'; });
  if (saver()) (n.tagName === 'VIDEO' ? [n] : n.querySelectorAll ? [...n.querySelectorAll('video')] : []).forEach(v => { if (!v.closest(KEEP)) v.preload = 'none'; });
}
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) lazy(n); }).observe(document.documentElement, { childList: true, subtree: true });
function toggleSaver() {
  localStorage.setItem('fano.saver', saver() ? '0' : '1'); applyQ();
  toast(saver() ? L('Économie de données activée : photos plus légères, vidéos non préchargées.', 'Data saver on: lighter photos, videos not preloaded.') : L('Économie de données désactivée.', 'Data saver off.'));
}

/* ---------- Autres appareils ---------- */
async function otherDevices() {
  if (!confirm(L('Déconnecter FANOGram de tous tes autres appareils ? Cet appareil reste connecté.', 'Sign out of all your other devices? This device stays signed in.'))) return;
  const cfg = window.SOCIAL_CONFIG || {}, s = store('social.session', null);
  if (!s || !s.access_token) return toast(L('Session introuvable.', 'Session not found.'));
  try {
    const r = await fetch(String(cfg.url).replace(/\/+$/, '') + '/auth/v1/logout?scope=others', { method: 'POST', headers: { apikey: cfg.key, Authorization: 'Bearer ' + s.access_token } });
    toast(r.ok || r.status === 204 ? L('Les autres appareils sont déconnectés.', 'Other devices signed out.') : L('Échec de la déconnexion.', 'Sign-out failed.'));
  } catch (x) { err(x); }
}

/* ---------- Invitation aux notifications (une seule fois, sans insister) ---------- */
let asked = false;
async function inviteNotifs() {
  if (asked || !S.me || document.body.classList.contains('auth') || !e.plus || !e.plus.pushOk || !e.plus.pushOk()) return;
  if (Notification.permission !== 'default') return;
  const last = Number(localStorage.getItem('fano.push.ask') || 0); if (last && Date.now() - last < 7 * 86400000) return;
  if (e.callActive && e.callActive()) return;
  if (await e.plus.curSub().catch(() => null)) return;
  asked = true;
  const bar = h('div', { class: 'fx-banner', role: 'region', 'aria-label': L('Notifications', 'Notifications') }, h('span', {}, '🔔 ' + L('Reçois tes messages même quand FANOGram est fermé.', 'Get your messages even when FANOGram is closed.')),
    btn(L('Activer', 'Turn on'), () => { localStorage.setItem('fano.push.ask', String(Date.now())); bar.remove(); e.plus.pushDialog(); }, 'btn primary'),
    btn(L('Plus tard', 'Later'), () => { localStorage.setItem('fano.push.ask', String(Date.now())); bar.remove(); }, 'btn'));
  document.body.append(bar);
}
setInterval(() => { checkMod(); inviteNotifs(); }, 4000);

/* ---------- Entrées du menu Plus ---------- */
const IC = {
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 7.500 2.500 7.500h-17S6 15 6 9z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  leaf: '<path d="M5 19c0-8 5-13 15-14 0 10-5 15-13 15"/><path d="M5 19c2-5 5-8 9-10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  devices: '<rect x="3" y="5" width="13" height="10" rx="2"/><path d="M8 19h3M9.500 15v4"/><rect x="18" y="9" width="3.500" height="9" rx="1.200"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  shield: '<path d="M12 3 5 6v5c0 4.500 3 8 7 10 4-2 7-5.500 7-10V6z"/><path d="m9 12 2 2 4-4"/>'
};
e.plusTiles = (a, g) => {
  const t = [
    { cls: 'c1', icon: IC.bell, label: L('Notifications', 'Notifications'), run: () => e.plus.pushDialog() },
    { cls: 'c4', icon: IC.leaf, label: saver() ? L('Éco. données : oui', 'Data saver: on') : L('Économie de données', 'Data saver'), run: toggleSaver },
    { cls: 'c6', icon: IC.clock, label: L('Mes rappels', 'My reminders'), run: remindersList },
    { cls: 'c11', icon: IC.devices, label: L('Autres appareils', 'Other devices'), run: otherDevices }
  ];
  if (g && e.isAdmin && e.isAdmin(g)) t.push({ cls: 'c7', icon: IC.chart, label: L('Statistiques', 'Statistics'), run: () => stats(g) });
  if (isMod) t.push({ cls: 'c10', icon: IC.shield, label: L('Modération', 'Moderation'), run: () => modPanel('open') });
  return t;
};

/* ---------- Observation de l’interface ---------- */
new MutationObserver(() => {
  const md = document.querySelector('#modal');
  if (md && !md.dataset.pxr && e.t && md.getAttribute('aria-label') === e.t('Report')) { md.dataset.pxr = '1'; reportForm(md); }
}).observe(document.body, { childList: true, subtree: true });
e.fxMore = { modPanel, stats, remind, version: '4.4.0' };
})();
