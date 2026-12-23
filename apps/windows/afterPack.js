// Ajoute l'icône FANOGram à l'exécutable (étape normalement faite par la signature, désactivée ici).
const path = require('path'), { execFileSync } = require('child_process');
exports.default = async ctx => {
  const rcedit = path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache', 'winCodeSign', '995635875', 'rcedit-x64.exe');
  const exe = path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.exe');
  execFileSync(rcedit, [exe, '--set-icon', path.join(__dirname, 'build', 'icon.ico'), '--set-version-string', 'ProductName', 'FANOGram', '--set-version-string', 'FileDescription', 'FANOGram', '--set-file-version', ctx.packager.appInfo.version, '--set-product-version', ctx.packager.appInfo.version]);
};
