#Requires -Version 5.1
# Windows counterpart of scripts/stop.sh
# 1) stops the postgres/redis containers
# 2) frees the api/web ports so the next start:dev can regenerate the Prisma client
$ErrorActionPreference = 'Continue'

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

$Ports = @(3000, 5173)
if ($env:API_PORT) { $Ports[0] = [int]$env:API_PORT }
if ($env:WEB_PORT) { $Ports[1] = [int]$env:WEB_PORT }

function Write-Log([string]$Message) {
    Write-Host "[ai-novel] $Message" -ForegroundColor Cyan
}

Write-Log 'Stopping PostgreSQL and Redis'
& docker compose stop
if ($LASTEXITCODE -ne 0) {
    Write-Host '[ai-novel] docker compose stop failed (engine not running?)' -ForegroundColor Yellow
}

foreach ($port in $Ports) {
    $conns = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
    if (-not $conns) {
        Write-Log "Port $port is already free"
        continue
    }
    foreach ($conn in $conns) {
        $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
        if ($null -eq $proc) { continue }
        Write-Log "Stopping $($proc.ProcessName) (PID $($proc.Id)) on port $port"
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    }
}

Start-Sleep -Seconds 2
$left = Get-NetTCPConnection -State Listen -LocalPort $Ports -ErrorAction SilentlyContinue
if ($left) {
    Write-Host '[ai-novel] Some ports are still in use; check with: Get-NetTCPConnection -State Listen -LocalPort 3000,5173' -ForegroundColor Yellow
} else {
    Write-Log 'Dev ports are free'
}
exit 0
