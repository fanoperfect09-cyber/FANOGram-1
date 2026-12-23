'use strict';
/* FANOGram : pont avec l'application Android (Capacitor). Ne fait rien dans un navigateur. */
(() => {
const C = window.Capacitor;
if (!C || !(C.isNativePlatform && C.isNativePlatform())) return;
const e = window.SOC;
document.documentElement.classList.add('native');
const P = n => C.registerPlugin ? C.registerPlugin(n) : (C.Plugins || {})[n];

/* Bouton Retour d'Android : ferme la fenêtre ouverte, sinon revient en arrière, sinon réduit l'application */
try {
  const App = P('App');
  App.addListener('backButton', ({ canGoBack }) => {
    const md = document.querySelector('#modal');
    if (md && md.childElementCount && e && e.closeModal) { e.closeModal(); return; }
    const bar = document.querySelector('.e2e-bar'); if (bar) { bar.remove(); return; }
    if (canGoBack || history.length > 1) history.back(); else App.minimizeApp && App.minimizeApp();
  });
} catch { /* ignoré */ }

/* Notifications (Firebase Cloud Messaging) : enregistre l'appareil dès que la personne est connectée */
let done = false, busy = false;
async function registerPush() {
  if (done || busy || !e || !e.S || !e.S.me || !e.db) return;
  busy = true;
  try {
    const Push = P('PushNotifications');
    let perm = await Push.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await Push.requestPermissions();
    if (perm.receive !== 'granted') { busy = false; done = true; return; }
    await Push.addListener('registration', async t => {
      try { await e.db('rpc/register_device_token', { method: 'POST', body: { p_token: t.value, p_platform: 'android' } }); localStorage.setItem('fano.push.token', t.value); done = true; } catch { /* réessai au prochain passage */ }
    });
    await Push.addListener('registrationError', () => { done = true; });
    await Push.addListener('pushNotificationActionPerformed', a => {
      const u = a && a.notification && a.notification.data && a.notification.data.url;       // ouvre la bonne discussion
      const i = u ? String(u).indexOf('#') : -1; if (i >= 0) location.hash = String(u).slice(i);
    });
    await Push.register();
  } catch { done = true; }          // Firebase non configuré dans cette version : l'application fonctionne sans notifications en arrière-plan
  busy = false;
}
setInterval(registerPush, 4000);

/* Déconnexion : cet appareil ne doit plus recevoir les notifications du compte */
if (e) e.onLogout = () => {
  try {
    const tok = localStorage.getItem('fano.push.token'), s = JSON.parse(localStorage.getItem('social.session') || 'null'), cfg = window.SOCIAL_CONFIG || {};
    if (tok && s && s.access_token) fetch(String(cfg.url).replace(/\/+$/, '') + '/rest/v1/rpc/unregister_device_token', { method: 'POST', keepalive: true, headers: { apikey: cfg.key, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: tok }) }).catch(() => {});
    localStorage.removeItem('fano.push.token'); done = false;
  } catch { /* ignoré */ }
};
})();
