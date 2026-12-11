# 사주 공개 서버 실행·감시 (운영 서버 + Cloudflare 터널 saju → saju.dolparo.com)
# 서버나 터널이 죽으면 15초 안에 다시 띄운다. 로그: .data\logs\
# 주의: Windows PowerShell 5.1 은 BOM 없는 UTF-8 을 ANSI 로 읽는다. 이 파일은 UTF-8 BOM 으로 저장하고, 실행 코드의 문자열은 ASCII 만 쓴다.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root '.data\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$cloudflared = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
$tunnelConfig = Join-Path $env:USERPROFILE '.cloudflared\config-saju.yml'

function Write-Log($msg) {
  Add-Content -Encoding UTF8 -Path (Join-Path $logDir 'supervisor.log') -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $msg)
}
function Backup-Log($name) {
  $cur = Join-Path $logDir ($name + '.log')
  if (Test-Path -LiteralPath $cur) {
    Move-Item -LiteralPath $cur -Destination (Join-Path $logDir ($name + '.prev.log')) -Force -ErrorAction SilentlyContinue
  }
}
function Start-Server {
  Write-Log 'server start'
  Backup-Log 'server.out'
  Backup-Log 'server.err'
  $p = Start-Process node -ArgumentList 'server/index.mjs' -WorkingDirectory $root -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'server.out.log') -RedirectStandardError (Join-Path $logDir 'server.err.log') -PassThru
  $null = $p.Handle
  $p
}
function Start-Tunnel {
  Write-Log 'tunnel start'
  Backup-Log 'tunnel.out'
  Backup-Log 'tunnel.err'
  $p = Start-Process $cloudflared -ArgumentList '--config', "`"$tunnelConfig`"", 'tunnel', 'run', 'saju' -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'tunnel.out.log') -RedirectStandardError (Join-Path $logDir 'tunnel.err.log') -PassThru
  $null = $p.Handle
  $p
}

$server = Start-Server
$tunnel = Start-Tunnel
while ($true) {
  Start-Sleep -Seconds 15
  if ($server.HasExited) { Write-Log "server exited (code $($server.ExitCode)), restarting"; $server = Start-Server }
  if ($tunnel.HasExited) { Write-Log "tunnel exited (code $($tunnel.ExitCode)), restarting"; $tunnel = Start-Tunnel }
}
