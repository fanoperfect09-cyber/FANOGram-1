'use strict';
// FANOGram pour ordinateur : fenêtre d'application qui ouvre https://social-fano-c934.vercel.app
// (même compte, mêmes données, toujours à jour). Aucune clé ni donnée n'est stockée ici.
const { app, BrowserWindow, shell, session, Menu, Notification } = require('electron');
const path = require('path');
const APP_URL = 'https://social-fano-c934.vercel.app/';
const ORIGIN = new URL(APP_URL).origin;
const SUPABASE = 'https://fxprwvmhloiabgvrmoqu.supabase.co';
let win = null;

if (!app.requestSingleInstanceLock()) { app.quit(); } else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
}
app.setAppUserModelId('com.fanogram.app.desktop');

function create() {
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 380, minHeight: 560, backgroundColor: '#ffffff', title: 'FANOGram', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true, partition: 'persist:fanogram' }
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());
  win.loadURL(APP_URL);
  win.webContents.on('did-fail-load', (_e, code, _d, url, isMain) => { if (isMain && code !== -3 && url.startsWith(ORIGIN)) win.loadFile(path.join(__dirname, 'offline.html')); });
  // seuls FANOGram et son serveur restent dans la fenêtre ; tout le reste s'ouvre dans le navigateur
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url) && !url.startsWith(ORIGIN)) shell.openExternal(url); else if (/^(mailto|tel|sms):/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN) && !url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  const ses = session.fromPartition('persist:fanogram');
  const ok = new Set(['media', 'mediaKeySystem', 'notifications', 'geolocation', 'clipboard-sanitized-write', 'fullscreen']);
  const fromApp = wc => { try { return new URL(wc.getURL()).origin === ORIGIN; } catch { return false; } };
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(ok.has(permission) && fromApp(wc)));
  ses.setPermissionCheckHandler((wc, permission) => ok.has(permission) && (!wc || fromApp(wc)));
  create();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) create(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
