# scripts/setup-agentwatch-env.ps1
# One-time setup: persist ANDROID_HOME / NDK / Cargo / Rust / JDK 17 env vars
# to the user PowerShell profile so every new shell inherits them.

$ErrorActionPreference = 'Stop'

# Windows PowerShell 5 uses WindowsPowerShell\profile.ps1; pwsh 7 uses
# PowerShell\Microsoft.PowerShell_profile.ps1.
$profiles = @()
if ($PROFILE.CurrentUserAllHosts) { $profiles += $PROFILE.CurrentUserAllHosts }
$ps5 = Join-Path $env:USERPROFILE 'Documents\WindowsPowerShell\profile.ps1'
$ps5Dir = Split-Path $ps5 -Parent
if ((Test-Path $ps5Dir) -or ($ps5Dir -like '*WindowsPowerShell*')) {
    if (-not (Test-Path $ps5Dir)) { New-Item -ItemType Directory -Path $ps5Dir -Force | Out-Null }
    $profiles += $ps5
}
$ps7 = Join-Path $env:USERPROFILE 'Documents\PowerShell\Microsoft.PowerShell_profile.ps1'
$ps7Dir = Split-Path $ps7 -Parent
if ((Test-Path $ps7Dir) -or ($ps7Dir -like '*PowerShell*')) {
    if (-not (Test-Path $ps7Dir)) { New-Item -ItemType Directory -Path $ps7Dir -Force | Out-Null }
    $profiles += $ps7
}
if ($profiles.Count -eq 0) {
    Write-Host 'No profile path found. Skipping.' -ForegroundColor Yellow
    return
}

$MARKER = '# >>> agentwatch env >>>'
$END = '# <<< agentwatch env <<<'

# Build the block with the right escape (use double-quoted here-string so
# PowerShell sees backslash + dollar correctly; we then write it out as
# UTF-8 without BOM).
$block = @"

$MARKER
# AgentWatch dev environment (auto-managed; safe to delete this block).
`$env:ANDROID_HOME = Join-Path `$env:USERPROFILE 'Android\Sdk'
`$env:ANDROID_SDK_ROOT = `$env:ANDROID_HOME
`$env:ANDROID_NDK_HOME = Join-Path `$env:ANDROID_HOME 'ndk\26.1.10909125'
`$jdk17 = Join-Path `$env:USERPROFILE 'jdk-17'
if (Test-Path (Join-Path `$jdk17 'bin\java.exe')) {
    `$env:JAVA_HOME = `$jdk17
}
`$env:PATH = 'E:\DevProgram\cpp\w64devkit\bin;' + (Join-Path `$env:USERPROFILE '.cargo\bin') + ';' + (Join-Path `$env:ANDROID_HOME 'cmdline-tools\latest\bin') + ';' + (Join-Path `$env:ANDROID_HOME 'platform-tools') + ';' + (Join-Path `$env:ANDROID_HOME 'emulator') + ';' + `$env:ANDROID_NDK_HOME + ';' + (Join-Path `$jdk17 'bin') + ';' + `$env:PATH
$END
"@

foreach ($PROFILE_PATH in $profiles) {
    $existing = ''
    if (Test-Path $PROFILE_PATH) { $existing = Get-Content $PROFILE_PATH -Raw }

    if ($existing -notmatch [regex]::Escape($MARKER)) {
        Add-Content -Path $PROFILE_PATH -Value $block -Encoding utf8
        Write-Host ('appended env block to ' + $PROFILE_PATH) -ForegroundColor Green
    } else {
        Write-Host ('env block already in ' + $PROFILE_PATH + ' (skipped)') -ForegroundColor Yellow
    }
}

Write-Host ''
Write-Host 'Apply in this session with: . $PROFILE' -ForegroundColor Cyan
