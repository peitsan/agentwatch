# AgentWatch one-click launcher
# Usage: ./start-all.ps1   (or double-click in Explorer)

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  AgentWatch v0.2 beta - Launch" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# 1) Install deps
Write-Host "[1/4] Checking dependencies..." -ForegroundColor Yellow
if (-not (Test-Path node_modules)) {
    pnpm install
} else {
    Write-Host "  dependencies ready" -ForegroundColor Green
}

# 2) Claude Code hook note (informational only)
Write-Host ""
Write-Host "[2/4] Checking Claude Code config..." -ForegroundColor Yellow
$claudeSettingsDir = "$env:USERPROFILE\.claude"
$claudeSettingsFile = "$claudeSettingsDir\settings.local.json"
if (Test-Path $claudeSettingsFile) {
    Write-Host "  found settings.local.json" -ForegroundColor Green
} else {
    Write-Host "  [info] Claude Code settings.local.json not found" -ForegroundColor Yellow
    Write-Host "  [info] opencode hook is configured automatically by the daemon" -ForegroundColor Yellow
    Write-Host "  [info] continuing to launch relay + pwa..." -ForegroundColor Yellow
}

# 3) Build
Write-Host ""
Write-Host "[3/4] Building project..." -ForegroundColor Yellow
pnpm build 2>&1 | Out-Null
Write-Host "  build done" -ForegroundColor Green

# 4) Launch 3 services
Write-Host ""
Write-Host "[4/4] Starting services (Ctrl+C to stop)..." -ForegroundColor Yellow
Write-Host "  - Relay:    ws://localhost:8787" -ForegroundColor Magenta
Write-Host "  - Daemon:   http://127.0.0.1:<random>" -ForegroundColor Green
Write-Host "  - PWA:      http://localhost:5173" -ForegroundColor Blue
Write-Host ""

# Banner
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  Open browser -> http://localhost:5173 -> Pair flow" -ForegroundColor White
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

# Launch all 3 services together
pnpm start:all
