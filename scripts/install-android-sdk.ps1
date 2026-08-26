# scripts/install-android-sdk.ps1
# v0.2 beta - one-shot Android SDK installer (no admin required).
# Installs into %USERPROFILE%\Android\Sdk.

$ErrorActionPreference = 'Stop'
$SDK = Join-Path $env:USERPROFILE 'Android\Sdk'
$CMDLINE = Join-Path $SDK 'cmdline-tools\latest\bin'
$SDKMANAGER = Join-Path $CMDLINE 'sdkmanager.bat'

# 1) set env vars for this session
$env:ANDROID_HOME = $SDK
$env:ANDROID_SDK_ROOT = $SDK
$env:ANDROID_NDK_HOME = Join-Path $SDK 'ndk\26.1.10909125'
# Prefer a user-local JDK 17 if present (cmdline-tools 11+ needs Java 17+);
# fall back to whatever java.exe is in PATH.
$jdk17 = Join-Path $env:USERPROFILE 'jdk-17'
if (Test-Path (Join-Path $jdk17 'bin\java.exe')) {
    $env:JAVA_HOME = $jdk17
    $env:PATH = "$jdk17\bin;$CMDLINE;$SDK\platform-tools;$SDK\emulator;$env:ANDROID_NDK_HOME;$env:PATH"
} else {
    $env:PATH = "$CMDLINE;$SDK\platform-tools;$SDK\emulator;$env:ANDROID_NDK_HOME;$env:PATH"
}

Write-Host '=== Android SDK installer ===' -ForegroundColor Cyan
Write-Host ('JAVA_HOME     = ' + $env:JAVA_HOME)
Write-Host ('ANDROID_HOME  = ' + $env:ANDROID_HOME)
Write-Host ''

# 2) pre-write license SHA1 stubs so sdkmanager skips interactive prompts
Write-Host '[1/3] Writing license stubs...' -ForegroundColor Yellow
$licensesDir = Join-Path $SDK 'licenses'
if (-not (Test-Path $licensesDir)) { New-Item -ItemType Directory -Path $licensesDir | Out-Null }

# Each license is a one-line SHA1 hash (we use the canonical Google-published values).
$licenses = @{
    'android-sdk-license'         = '24333f8a63b6825ea9c5514f83c2829b004d1fee'
    'android-sdk-preview-license' = '84831b9409646a918e30573bab4c9c91346d8abd'
    'intel-android-extra-license' = 'd975f751698a77b662f1254ddbeed3901e976f5a'
    'android-googletv-license'    = '601085b94cd77f0b54ff86406957099ebe79c4d6'
    'mips-android-sysimage-license' = 'e9acab5b5fbb560a72cfaecce8946896ff6aab9d'
    'android-sdk-arm-dbt-license' = '859f317696f67ef3d7f30a50a5560e7834b43903'
    'google-gdk-license'          = '33b6a2b64607f11b759f320ef9dff4ae5c47d97a'
}

foreach ($k in $licenses.Keys) {
    $path = Join-Path $licensesDir $k
    [System.IO.File]::WriteAllText($path, $licenses[$k], [System.Text.UTF8Encoding]::new($false))
}
Write-Host '  license stubs written' -ForegroundColor Green

# 3) install packages
Write-Host ''
Write-Host '[2/3] Installing SDK components (this takes a while)...' -ForegroundColor Yellow
$packages = @(
    'platform-tools',
    'platforms;android-34',
    'build-tools;34.0.0',
    'ndk;26.1.10909125',
    'cmake;3.22.1'
)
foreach ($pkg in $packages) {
    Write-Host ('  -> ' + $pkg) -ForegroundColor Gray
}

# Pipe 'y' (30 times) to handle any remaining prompt
$yes = ''
for ($i = 0; $i -lt 30; $i += 1) { $yes += "y`n" }
$yes | & $SDKMANAGER '--no_https' $packages 2>&1 | Select-Object -Last 30 | ForEach-Object { Write-Host $_ }
Write-Host '  install done' -ForegroundColor Green

# 4) show installed
Write-Host ''
Write-Host '[3/3] Installed packages:' -ForegroundColor Yellow
& $SDKMANAGER --list_installed 2>&1 | Select-Object -First 25 | ForEach-Object { Write-Host $_ }

Write-Host ''
Write-Host '=== Done ===' -ForegroundColor Cyan
Write-Host ('ANDROID_HOME     = ' + $env:ANDROID_HOME)
Write-Host ('ANDROID_NDK_HOME = ' + $env:ANDROID_NDK_HOME)
Write-Host ('JAVA_HOME        = ' + $env:JAVA_HOME)
