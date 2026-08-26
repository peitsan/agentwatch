# AgentWatch 演示脚本
# 这个脚本模拟一个 Coding Agent 触发权限请求，验证完整链路：
# mock-agent → daemon hook server → relay → PWA 收到通知 → 用户点 Allow → 回传到 daemon

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  AgentWatch v0.2 β — Mock Agent 演示" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "前提：relay + daemon + pwa 都在跑（用 start-all.ps1）" -ForegroundColor Yellow
Write-Host ""

# 1) 检查 relay 是否在跑
Write-Host "[1/3] 检查 relay 8787..." -ForegroundColor Yellow
$relayOk = Test-NetConnection localhost -Port 8787 -InformationLevel Quiet 2>&1
if (-not $relayOk) {
    Write-Host "  ❌ relay 没跑！先 ./start-all.ps1" -ForegroundColor Red
    exit 1
}
Write-Host "  ✅ relay 8787 OK" -ForegroundColor Green

# 2) 检查 daemon hook server 端口（从 pidfile 读）
Write-Host ""
Write-Host "[2/3] 检查 daemon hook server..." -ForegroundColor Yellow
$pidFile = "$env:USERPROFILE\.agentwatch\daemon.pid"
if (Test-Path $pidFile) {
    $daemonPid = Get-Content $pidFile
    $proc = Get-Process -Id $daemonPid -ErrorAction SilentlyContinue
    if ($proc) {
        Write-Host "  ✅ daemon PID $daemonPid 在跑" -ForegroundColor Green
    } else {
        Write-Host "  ❌ PID $daemonPid 死了" -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "  ❌ 没找到 $pidFile" -ForegroundColor Red
    Write-Host "  请先启动 daemon: pnpm start:daemon" -ForegroundColor Yellow
    exit 1
}

# 3) 触发 mock agent
Write-Host ""
Write-Host "[3/3] 模拟 Claude Code 触发权限请求..." -ForegroundColor Yellow
Write-Host "  POST /permission 到 daemon" -ForegroundColor Gray
Write-Host ""

# 构造 Claude Code hook payload
$payload = @{
    session_id = "demo-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
    transcript_path = "$env:TEMP\demo-transcript.jsonl"
    cwd = "G:\remoteapproval"
    hook_event_name = "PreToolUse"
    tool_name = "Bash"
    tool_input = @{
        command = "rm -rf node_modules && pnpm install"
        description = "Reinstall dependencies"
    }
} | ConvertTo-Json

# 发到 daemon (default port 34721, 可以从 status 命令获取)
$daemonPort = 34721
$url = "http://127.0.0.1:${daemonPort}/permission"
Write-Host "  POST $url" -ForegroundColor Gray
Write-Host "  payload: $payload" -ForegroundColor DarkGray
Write-Host ""

try {
    $resp = Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" -Body $payload -TimeoutSec 130
    Write-Host ""
    Write-Host "  ✅ daemon 返回:" -ForegroundColor Green
    $resp | ConvertTo-Json -Depth 5 | Write-Host
    Write-Host ""
    Write-Host "  这意味着完整链路跑通：" -ForegroundColor Cyan
    Write-Host "    1. mock agent POST 权限请求" -ForegroundColor White
    Write-Host "    2. daemon 拦截，policy 判定需要远程审批" -ForegroundColor White
    Write-Host "    3. 加密 envelope 推到 relay" -ForegroundColor White
    Write-Host "    4. relay 转发到 PWA" -ForegroundColor White
    Write-Host "    5. PWA 用户点 Allow" -ForegroundColor White
    Write-Host "    6. 决策回传到 daemon" -ForegroundColor White
    Write-Host "    7. daemon 返回 decision 给 mock agent" -ForegroundColor White
} catch {
    Write-Host "  ❌ daemon 返回错误: $_" -ForegroundColor Red
    Write-Host ""
    Write-Host "  这可能意味着：daemon 没正确启动 / 端口不对 / 链路没通" -ForegroundColor Yellow
}
