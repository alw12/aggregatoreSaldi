# Scarica il backup di Saldi (GET /api/backup con BACKUP_TOKEN) e tiene solo le ultime copie.
# Variabili d'ambiente utente: SALDI_URL (es. https://<tuo-deploy>.vercel.app) e SALDI_BACKUP_TOKEN
# (lo stesso valore di BACKUP_TOKEN su Vercel). Uso: powershell -File scripts\backup-locale.ps1
param(
  [string]$Dest = (Join-Path $HOME "SaldiBackup"),
  [int]$Keep = 8
)
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$url = [Environment]::GetEnvironmentVariable("SALDI_URL", "User")
$token = [Environment]::GetEnvironmentVariable("SALDI_BACKUP_TOKEN", "User")
if (-not $url -or -not $token) { throw "Imposta le variabili utente SALDI_URL e SALDI_BACKUP_TOKEN" }

New-Item -ItemType Directory -Force $Dest | Out-Null
$tmp = Join-Path $Dest "download.tmp"
Invoke-WebRequest -UseBasicParsing -Uri ($url.TrimEnd("/") + "/api/backup") `
  -Headers @{ Authorization = "Bearer $token" } -OutFile $tmp

# Salva solo un backup vero: un errore o la pagina di login non devono sostituire le copie buone
$json = Get-Content $tmp -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $json.exportedAt -or -not $json.data) { Remove-Item $tmp; throw "La risposta non è un backup di Saldi" }

$file = Join-Path $Dest ("saldi-backup-" + (Get-Date -Format "yyyy-MM-dd") + ".json")
Move-Item -Force $tmp $file
Get-ChildItem $Dest -Filter "saldi-backup-*.json" | Sort-Object Name -Descending | Select-Object -Skip $Keep | Remove-Item
$n = @($json.data.PSObject.Properties).Count
Write-Output "Backup salvato: $file ($n voci)"
