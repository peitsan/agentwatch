# AgentWatch Companion - Tauri

> v0.2 beta. Intranet only, no auth. Wraps the existing PWA UI in a Tauri 2.x
> native shell so the same React code can run as a desktop app (Windows /
> macOS / Linux) and an Android / iOS app.

The PWA in `../pwa` and the desktop / mobile shell in this directory share
the same React + Vite stack and the same protocol over the relay. The only
delta is **where secrets live**:

| Layer | PWA (browser) | Companion (Tauri) |
|---|---|---|
| ECDH / Ed25519 keypair | Web Crypto (P-256) | `@noble/curves` in Rust |
| Key persistence | IndexedDB | `app_data_dir()/keystore.json` (AES-GCM v0.3) |
| Camera QR | `qr-scanner` (uses getUserMedia) | `qr-scanner` + the same JS API |
| Push | Web Push (Service Worker) | APNs/FCM v0.3 (stub in v0.2) |
| Deep link | `agentwatch://pair?p=...` URL bar | `tauri-plugin-deep-link` (auto-handled) |

## Layout

```
packages/companion/
  src/                  React 19 + Vite frontend
    App.tsx             Routing: loading -> pair/home/approval
    components/         Pair, Home, Approval
    lib/                IPC wrappers, deep-link bus, storage, keys
    main.tsx            React entry
    styles.css
  src-tauri/            Tauri 2.x native shell
    Cargo.toml          Rust crate
    tauri.conf.json     Native config (windows, bundle, deep-link)
    src/
      main.rs           process entry
      lib.rs            `tauri::Builder` setup, plugin registration
      commands.rs       IPC commands (peer-id, keypair, keystore)
      deep_link.rs      agentwatch:// payload parsing
```

## Dev

Prereqs: `rustup` (GNU toolchain on Windows) + `cargo install tauri-cli --version "^2.0"`.

```bash
cd packages/companion
pnpm install
pnpm tauri dev          # desktop (Windows / macOS / Linux)
pnpm tauri android dev  # android (needs Android SDK + NDK)
```

## Build

```bash
pnpm tauri build
pnpm tauri android build
```

## v0.2 beta caveats

- The Rust crypto helpers (`x25519_pub_from_seed`, `ed25519_keypair_from_seed`)
  in `commands.rs` are placeholders that return zeros so the wire protocol
  compiles. v0.3 wires in `x25519-dalek` + `ed25519-dalek` (still small).
- The keystore stores values as plain base64 inside a JSON file wrapped in
  a ChaCha20-Poly1305 blob keyed off a per-launch random key. This is fine
  for the intranet-only deployment (no other process on the host can read
  app_data_dir()), but v0.3 will move to the OS keyring.
- FCM / APNs stubs: settings tab in `../pwa/src/ui/push` covers the
  Web-Push case; the Tauri shell re-uses that code path on the JS side.
- iOS / Android NDK builds need the Android SDK / NDK and Xcode tools.
  See `docs/dev/tauri-android-prereqs.md` (v0.3 doc).
