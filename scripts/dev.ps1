#Requires -Version 5.1
# Windows counterpart of scripts/dev.sh
$ErrorActionPreference = 'Continue'

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

$ApiPort = if ($env:API_PORT) { $env:API_PORT } else { '3000' }
$WebPort = if ($env:WEB_PORT) { $env:WEB_PORT } else { '5173' }

function Write-Log([string]$Message) {
    Write-Host "[ai-novel] $Message" -ForegroundColor Cyan
}

function Stop-WithError([string]$Message) {
    Write-Host "[ai-novel] $Message" -ForegroundColor Red
    exit 1
}

function Run-Native([string]$Command, [string[]]$Arguments) {
    & $Command @Arguments 2>$null 1>$null
    return $LASTEXITCODE
}

function Test-Health([string]$Url) {
    try {
        $null = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
        return $true
    } catch {
        return $false
    }
}

function Get-PortOwner([string]$Port) {
    $conn = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $conn) { return '' }
    $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
    return "port $Port is held by PID $($conn.OwningProcess) ($($proc.ProcessName))"
}

function Assert-PortFreeOrHealthy([string]$Name, [string]$Port, [string]$HealthUrl) {
    if (Test-Health $HealthUrl) {
        Write-Log "$Name is already healthy on port $Port; it will not be started again."
        return
    }
    $owner = Get-PortOwner $Port
    if ($owner) {
        Write-Host "Port $Port is occupied, but $Name health check did not pass. $owner" -ForegroundColor Yellow
        Stop-WithError "Stop the process on $Port, or change the $Name port, then run pnpm start:dev again."
    }
}

# 先看是否已经全都在跑：两边都健康就直接退出，避免重复执行 prisma generate
# 触发 Windows 下的 DLL 文件锁（EPERM rename query_engine-windows.dll.node）
$apiHealthy = Test-Health "http://localhost:$ApiPort/api/health"
$webHealthy = Test-Health "http://localhost:$WebPort"
if ($apiHealthy -and $webHealthy) {
    Write-Log 'API and Web are already running and healthy; startup skipped.'
    exit 0
}

foreach ($tool in 'pnpm', 'docker', 'curl') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Stop-WithError "$tool is required. Install it first."
    }
}

if ((Run-Native 'docker' @('info')) -ne 0) {
    Stop-WithError 'Docker engine is not reachable. Start Docker Desktop, then run pnpm start:dev again.'
}

if (-not (Test-Path '.env')) {
    Write-Log 'Creating .env from .env.example'
    Copy-Item '.env.example' '.env'
}
if (-not (Test-Path 'apps/api/.env')) {
    Write-Log 'Creating apps/api/.env from .env.example'
    Copy-Item '.env.example' 'apps/api/.env'
}
if (-not (Test-Path 'node_modules')) {
    Write-Log 'Installing dependencies'
    & pnpm install
    if ($LASTEXITCODE -ne 0) { Stop-WithError 'pnpm install failed.' }
}

Write-Log 'Starting PostgreSQL and Redis'
& docker compose up -d postgres redis
if ($LASTEXITCODE -ne 0) { Stop-WithError 'docker compose up failed.' }

Write-Log 'Waiting for PostgreSQL'
$postgresReady = $false
for ($i = 1; $i -le 30; $i++) {
    if ((Run-Native 'docker' @('compose', 'exec', '-T', 'postgres', 'pg_isready', '-U', 'ai_novel', '-d', 'ai_novel_workbench')) -eq 0) {
        $postgresReady = $true
        break
    }
    Start-Sleep -Seconds 1
}
if (-not $postgresReady) {
    Stop-WithError 'PostgreSQL did not become ready in time. Run pnpm doctor for diagnostics.'
}

Write-Log 'Waiting for Redis'
$redisReady = $false
for ($i = 1; $i -le 30; $i++) {
    if ((Run-Native 'docker' @('compose', 'exec', '-T', 'redis', 'redis-cli', 'ping')) -eq 0) {
        $redisReady = $true
        break
    }
    Start-Sleep -Seconds 1
}
if (-not $redisReady) {
    Stop-WithError 'Redis did not become ready in time. Run pnpm doctor for diagnostics.'
}

if ($apiHealthy) {
    Write-Log 'API is already running; skipping db:generate and migrate deploy (the loaded Prisma engine dll cannot be replaced on Windows).'
} else {
    Write-Log 'Generating Prisma Client'
    & pnpm db:generate
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'If you see EPERM / rename query_engine-windows.dll.node, an API process still holds the file. Run pnpm stop first, then retry.' -ForegroundColor Yellow
        Stop-WithError 'pnpm db:generate failed.'
    }

    Write-Log 'Applying existing Prisma migrations'
    & pnpm --filter '@ai-novel/api' exec prisma migrate deploy
    if ($LASTEXITCODE -ne 0) { Stop-WithError 'prisma migrate deploy failed.' }
}

Assert-PortFreeOrHealthy 'API' $ApiPort "http://localhost:$ApiPort/api/health"
Assert-PortFreeOrHealthy 'Web' $WebPort "http://localhost:$WebPort"

$apiRunning = Test-Health "http://localhost:$ApiPort/api/health"
$webRunning = Test-Health "http://localhost:$WebPort"

if ($apiRunning -and $webRunning) {
    Write-Log 'API and Web are already running and healthy; startup skipped.'
    exit 0
}

if (-not $apiRunning -and -not $webRunning) {
    Write-Log 'Starting web + api dev servers'
    & pnpm dev
    exit $LASTEXITCODE
}

if (-not $apiRunning) {
    Write-Log 'Web is already running; starting API dev server only'
    & pnpm dev:api
    exit $LASTEXITCODE
}

Write-Log 'API is already running; starting Web dev server only'
& pnpm dev:web
exit $LASTEXITCODE
