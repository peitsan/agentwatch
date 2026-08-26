# Tauri Android prerequisites on Windows

> v0.2 beta setup notes. The full installer lives at
> [`scripts/install-android-sdk.ps1`](../scripts/install-android-sdk.ps1) and
> the env-var block lives at
> [`scripts/setup-agentwatch-env.ps1`](../scripts/setup-agentwatch-env.ps1).

## What you need

| Tool | Version | Why | Where it goes |
|---|---|---|---|
| **Rust** | stable 1.77+ | compiles `src-tauri` | `%USERPROFILE%\.cargo\bin` |
| **w64devkit** (or MSVC Build Tools) | any recent | C/C++ linker for Rust on Windows | `E:\DevProgram\cpp\w64devkit` |
| **JDK** | 11+ (17 recommended) | Gradle / Android build | already in `C:\Program Files\Common Files\Oracle\Java\javapath` |
| **Android cmdline-tools** | latest | `sdkmanager` CLI | `%USERPROFILE%\Android\Sdk\cmdline-tools\latest` |
| **Android platform-tools** | latest | `adb` | `%USERPROFILE%\Android\Sdk\platform-tools` |
| **Android platforms** | `android-34` | `compileSdk = 34` | `%USERPROFILE%\Android\Sdk\platforms` |
| **Android build-tools** | `34.0.0` | required by Tauri 2 | `%USERPROFILE%\Android\Sdk\build-tools` |
| **Android NDK** | `26.1.10909125` | Rust cross-compile to ARM | `%USERPROFILE%\Android\Sdk\ndk\26.1.10909125` |
| **CMake** | `3.22.1` | NDK build | `%USERPROFILE%\Android\Sdk\cmake\3.22.1` |
| **(optional) emulator** | latest | run the app without a device | `%USERPROFILE%\Android\Sdk\emulator` |
| **(optional) system-image** | `android-34;google_apis;x86_64` | boot the emulator | `%USERPROFILE%\Android\Sdk\system-images` |

All of the above install to `%USERPROFILE%` — no admin rights needed.

## One-shot setup

```powershell
# 1) download + unzip cmdline-tools (see scripts/install-android-sdk.ps1 header for URL)
# 2) accept licenses + install components
powershell -ExecutionPolicy Bypass -File scripts\install-android-sdk.ps1
# 3) persist ANDROID_HOME / NDK / PATH to your PowerShell profile
powershell -ExecutionPolicy Bypass -File scripts\setup-agentwatch-env.ps1
. $PROFILE
```

After step 3 every new shell inherits the right `PATH`, `ANDROID_HOME`, etc.

## Tauri build

```bash
cd packages/companion
pnpm tauri android dev          # debug build + install + launch on connected device/emulator
pnpm tauri android build        # release APK
```

The first `tauri android dev` will:

1. detect ANDROID_HOME + NDK + JDK,
2. `cargo build --target aarch64-linux-android` (and armv7, x86_64) which downloads
   the rust-android targets on first run (`rustup target add aarch64-linux-android`
   and friends — `tauri` may prompt for this),
3. `gradle assembleDebug` in `src-tauri/gen/android/`,
4. `adb install` the resulting APK on the first connected device or emulator.

## Known limitations on this host

- We use the **GNU** Rust toolchain (w64devkit's GCC) on Windows. This works
  for desktop builds; for Android it doesn't matter (the NDK uses its own
  clang). The 65535-export-table limit we hit on the desktop build
  (`error: export ordinal too large: 100175`) doesn't apply to the Android
  build because `aarch64-linux-android` doesn't go through MinGW ld.
- `cdylib` / `staticlib` crate types are currently disabled in
  `src-tauri/Cargo.toml` (we set `crate-type = ["rlib"]` only) because of
  that Windows GNU linker limit. To re-enable mobile builds, switch to the
  `x86_64-pc-windows-msvc` toolchain and the limits go away.
- The build does not need an emulator to *compile*; you only need one
  (or a USB device with USB debugging on) to *run* `tauri android dev`.
