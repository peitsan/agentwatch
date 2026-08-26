# AgentWatch 一键启动脚本
# 用法：双击 start-all.ps1 或在 PowerShell 里 ./start-all.ps1

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  AgentWatch v0.2 β — 启动" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# 1) 装依赖
Write-Host "[1/4] 检查依赖..." -ForegroundColor Yellow
if (-not (Test-Path node_modules)) {
    pnpm install
} else {
    Write-Host "  依赖已就绪" -ForegroundColor Green
}

# 2) 装 Claude Code hook（如果 ~/.claude/settings.local.json 没有）
Write-Host ""
Write-Host "[2/4] 配置 Claude Code hook..." -ForegroundColor Yellow
$claudeSettingsDir = "$env:USERPROFILE\.claude"
$claudeSettingsFile = "$claudeSettingsDir\settings.local.json"
if (Test-Path $claudeSettingsFile) {
    $existing = Get-Content $claudeSettingsFile -Raw | ConvertFrom-Json
    Write-Host "  已存在 settings.local.json" -ForegroundColor Green
    Write-Host "  内容: $($existing | ConvertTo-Json -Depth 5)" -ForegroundColor Gray
} else {
    Write-Host "  ⚠️  没找到 Claude Code settings.local.json" -ForegroundColor Red
    Write-Host "  请先安装 Claude Code: https://docs.anthropic.com/en/docs/claude-code" -ForegroundColor Yellow
    Write-Host "  继续启动 relay + pwa，您可在启动 daemon 后手动跑 agentwatch pair" -ForegroundColor Yellow
}

# 3) build
Write-Host ""
Write-Host "[3/4] 构建项目..." -ForegroundColor Yellow
pnpm build 2>&1 | Out-Null
Write-Host "  build 完成" -ForegroundColor Green

# 4) 启动 3 个服务
Write-Host ""
Write-Host "[4/4] 启动服务（按 Ctrl+C 停止）..." -ForegroundColor Yellow
Write-Host "  - Relay:    ws://localhost:8787" -ForegroundColor Magenta
Write-Host "  - Daemon:   http://127.0.0.1:34721 (随机端口)" -ForegroundColor Green
Write-Host "  - PWA:      http://localhost:5173" -ForegroundColor Blue
Write-Host ""

# 提示
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  打开浏览器 → http://localhost:5173 → Pair 流程开始" -ForegroundColor White
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

# 同时启动 3 个服务
pnpm start:all
