# Déploie FANOGram 4.2 en production sur le projet Vercel « social ».
# 1re fois : une fenêtre de navigateur s'ouvre pour valider la connexion à ton compte Vercel.
Set-Location $PSScriptRoot
if (-not (Get-Command vercel -ErrorAction SilentlyContinue)) { npm install -g vercel }
vercel whoami 2>$null; if ($LASTEXITCODE -ne 0) { vercel login }
vercel deploy --prod --yes
