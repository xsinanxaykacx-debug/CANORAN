$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
& "C:\Program Files\PostgreSQL\17\bin\pg_isready.exe" -h 127.0.0.1 -p 5433 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Host "[1/3] PostgreSQL baslatiliyor..."
  & (Join-Path $root "scripts\start-postgres.ps1")
  if ($LASTEXITCODE -ne 0) { throw "PostgreSQL baslatilamadi." }
} else { Write-Host "[1/3] PostgreSQL zaten calisiyor." }
Write-Host "[2/3] Iddaa proxy baslatiliyor..."
if (-not (Get-NetTCPConnection -State Listen -LocalPort 8000 -ErrorAction SilentlyContinue)) { Start-Process -FilePath $env:ComSpec -ArgumentList @("/c", "npm run proxy:iddaa") -WorkingDirectory $root -WindowStyle Minimized } else { Write-Host "Proxy zaten calisiyor." }
Start-Sleep -Seconds 2
Write-Host "[3/3] API ve uc veri toplayici baslatiliyor..."
$env:AUTO_START_COLLECTORS = "1"
if (-not (Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue)) { Start-Process -FilePath $env:ComSpec -ArgumentList @("/c", "npm start") -WorkingDirectory $root -WindowStyle Minimized } else { Write-Host "API zaten calisiyor; ikinci kopya acilmadi." }
Start-Sleep -Seconds 5
try {
  $health = Invoke-RestMethod "http://127.0.0.1:3000/api/health" -TimeoutSec 3
  Write-Host "API saglik kontrolu: OK"
} catch { Write-Host "API henuz hazir degil; servis pencerelerini kontrol et." }
Start-Process "http://127.0.0.1:3000"
Write-Host ""
Write-Host "Baslatma tamamlandi. Tarayiciyi kapatabilirsin."
Write-Host "Servis pencerelerini kapatma; bilgisayar kapanirsa toplama durur."