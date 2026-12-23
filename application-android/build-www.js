// Prépare le dossier www : copie du site déployé + adaptations propres à l'application native.
const fs = require('fs'), path = require('path');
const SRC = process.argv[2], OUT = path.join(__dirname, 'www');
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const skip = new Set(['api', '.well-known', 'vercel.json', '_icones', 'install']);
(function cp(from, to) { for (const f of fs.readdirSync(from, { withFileTypes: true })) {
  if (from === SRC && skip.has(f.name)) continue;
  const a = path.join(from, f.name), b = path.join(to, f.name);
  if (f.isDirectory()) { fs.mkdirSync(b, { recursive: true }); cp(a, b); } else fs.copyFileSync(a, b);
} })(SRC, OUT);
const rw = (f, fn) => { const p = path.join(OUT, f); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };
const must = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('introuvable : ' + a.slice(0, 60)); return s.replace(a, () => b); };
fs.copyFileSync(path.join(__dirname, 'native.js'), path.join(OUT, 'native.js'));
// pas de service worker dans l'application native : le code est déjà dans l'application
rw('rt.js', s => must(s, "'serviceWorker'in navigator&&location.protocol.startsWith('http')&&", "false&&"));
// pages légales : l'adresse /terms (sans .html) n'existe que sur le site
for (const f of fs.readdirSync(OUT).filter(x => x.endsWith('.js'))) rw(f, s => s.split("'/terms'").join("'terms.html'").split("'/privacy'").join("'privacy.html'"));
rw('screens.js', s => must(s, 'function Ye(){const e=_.me&&_.me.id;', 'function Ye(){window.SOC&&window.SOC.onLogout&&window.SOC.onLogout();const e=_.me&&_.me.id;'));
rw('index.html', s => {
  s = must(s, '<script src="account.js"></script>', '<script src="account.js"></script><script src="native.js"></script>');
  const csp = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https://fxprwvmhloiabgvrmoqu.supabase.co; media-src 'self' blob: https://fxprwvmhloiabgvrmoqu.supabase.co; connect-src 'self' https://fxprwvmhloiabgvrmoqu.supabase.co wss://fxprwvmhloiabgvrmoqu.supabase.co; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'";
  return must(s, '<meta charset="utf-8">', '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '">');
});
rw('manifest.webmanifest', s => s);
const n = fs.readdirSync(OUT).length; console.log('www prêt :', n, 'éléments');
