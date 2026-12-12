# Starts the Bare proxy and a Cloudflare quick tunnel as detached background
# processes, so they keep running after this terminal closes.
#
# Usage:
#   .\start-public.ps1 -Password "your-password"
#   $env:SITE_PASSWORD="your-password"; .\start-public.ps1
#
# The public URL changes every time the tunnel is restarted.

param(
    [string]$Password = $env:SITE_PASSWORD,
    [int]$Port = 3300
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$runDir = Join-Path $env:TEMP "opencode\bare-proxy-run"
$cloudflared = Join-Path $env:TEMP "opencode\cloudflared.exe"
New-Item -ItemType Directory -Path $runDir -Force | Out-Null

if (-not $Password) {
    throw "Set a password with -Password or the SITE_PASSWORD environment variable."
}

# Refuse to start a second copy on the same port.
$busy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($busy) {
    Write-Host "Port $Port is already in use. Stop the existing server first." -ForegroundColor Yellow
    exit 1
}

Set-Location $root

if (-not (Test-Path (Join-Path $root "node_modules"))) {
    Write-Host "Installing dependencies..." -ForegroundColor Cyan
    npm install --no-audit --no-fund
}

if (-not (Test-Path (Join-Path $root ".next\BUILD_ID"))) {
    Write-Host "Building the app..." -ForegroundColor Cyan
    npm run build
}

if (-not (Test-Path $cloudflared)) {
    Write-Host "Downloading cloudflared..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cloudflared -UseBasicParsing
}

$env:SITE_PASSWORD = $Password

$serverLog = Join-Path $runDir "server.log"
$serverErr = Join-Path $runDir "server.err.log"
$nextBin = Join-Path $root "node_modules\next\dist\bin\next"
$server = Start-Process -FilePath "node" -ArgumentList "`"$nextBin`" start -p $Port" -WorkingDirectory $root `
    -WindowStyle Hidden -PassThru -RedirectStandardOutput $serverLog -RedirectStandardError $serverErr

# Wait for the server to answer its health check.
$up = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    try {
        $health = Invoke-WebRequest -Uri "http://localhost:$Port/api/health" -UseBasicParsing -TimeoutSec 2
        if ($health.StatusCode -eq 200) { $up = $true; break }
    } catch { }
}
if (-not $up) {
    Write-Host "Server did not start. Check $serverErr" -ForegroundColor Red
    exit 1
}

$tunnelLog = Join-Path $runDir "tunnel.log"
$tunnelErr = Join-Path $runDir "tunnel.err.log"
$tunnel = Start-Process -FilePath $cloudflared `
    -ArgumentList "tunnel", "--url", "http://localhost:$Port", "--no-autoupdate", "--protocol", "http2" `
    -WindowStyle Hidden -PassThru -RedirectStandardOutput $tunnelLog -RedirectStandardError $tunnelErr

$url = $null
# cloudflared writes its log lines to stderr, so scan both files.
for ($i = 0; $i -lt 120; $i++) {
    Start-Sleep -Milliseconds 500
    $log = ""
    if (Test-Path $tunnelLog) { $log += (Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue) }
    if (Test-Path $tunnelErr) { $log += (Get-Content $tunnelErr -Raw -ErrorAction SilentlyContinue) }
    $m = [regex]::Match($log, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($m.Success) { $url = $m.Value; break }
}

if ($url) {
    Set-Content -Path (Join-Path $runDir "current-url.txt") -Value $url
    Set-Content -Path (Join-Path $runDir "current-password.txt") -Value $Password
}

Write-Host ""
Write-Host "Server PID : $($server.Id)" -ForegroundColor DarkGray
Write-Host "Tunnel PID : $($tunnel.Id)" -ForegroundColor DarkGray
Write-Host "Password   : $Password"
if ($url) {
    Write-Host "Public URL : $url" -ForegroundColor Green
} else {
    Write-Host "Tunnel URL not detected yet. Check $tunnelLog" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "Stop everything with:" -ForegroundColor DarkGray
Write-Host "  Stop-Process -Id $($server.Id),$($tunnel.Id) -Force" -ForegroundColor DarkGray
