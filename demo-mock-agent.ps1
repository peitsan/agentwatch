# AgentWatch demo trigger
# Simulates a Coding Agent permission request -> daemon -> decision roundtrip.
# Works with the v0.2 beta daemon (POST /simulate).

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  AgentWatch v0.2 beta - Demo trigger" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# 1) Check daemon is running (read PID from ~/.agentwatch/daemon.pid)
Write-Host "[1/2] Checking daemon..." -ForegroundColor Yellow
$pidFile = "$env:USERPROFILE\.agentwatch\daemon.pid"
if (-not (Test-Path $pidFile)) {
    Write-Host "  [error] daemon not running. Start it with: pnpm start:daemon" -ForegroundColor Red
    exit 1
}
$daemonPid = Get-Content $pidFile
$proc = Get-Process -Id $daemonPid -ErrorAction SilentlyContinue
if ($proc) {
    Write-Host "  daemon running (PID $daemonPid)" -ForegroundColor Green
} else {
    Write-Host "  [error] PID $daemonPid not alive" -ForegroundColor Red
    exit 1
}

# 2) Find the hook server port from the daemon log
#    (best-effort: we derive it by hitting the status endpoint on common ports)
Write-Host ""
Write-Host "[2/2] Triggering a simulated permission request..." -ForegroundColor Yellow

# Find hook port: daemon listens on 127.0.0.1:<random>. We discover it by
# trying /status over a small range, or the operator can pass -Port.
$port = $null
if ($args -contains '-Port') {
    $idx = [Array]::IndexOf($args, '-Port')
    $port = [int]$args[$idx + 1]
} else {
    # Try to read the port from a status file the daemon writes (if any).
    # Fall back: scan a few likely ports.
    foreach ($p in 62000..62100) {
        try {
            $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$p/status" -TimeoutSec 1
            if ($resp.ok -eq $true) { $port = $p; break }
        } catch { }
    }
}

if (-not $port) {
    Write-Host "  [error] could not find daemon hook port." -ForegroundColor Red
    Write-Host "  Tip: pass -Port <port> (see the daemon boot log for the port)." -ForegroundColor Yellow
    exit 1
}
Write-Host "  hook server port: $port" -ForegroundColor Green

# Build the simulated request body (Bash command)
$body = @{ command = "rm -rf node_modules && pnpm install"; tool = "Bash" } | ConvertTo-Json
Write-Host "  POST /simulate -> $body"
Write-Host ""

try {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$port/simulate" -Method Post -ContentType "application/json" -Body $body -TimeoutSec 10
    Write-Host "  daemon responded:" -ForegroundColor Green
    $resp | ConvertTo-Json -Depth 5
    Write-Host ""
    Write-Host "  Roundtrip OK: daemon parsed the request and returned a decision." -ForegroundColor Cyan
} catch {
    Write-Host "  [error] $($_.Exception.Message)" -ForegroundColor Red
}
