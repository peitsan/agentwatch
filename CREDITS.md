# Credits

AgentWatch is built by Paxon (@peitsan) and the open-source community.

## Inspiration & prior art

This project would not exist without the following works:

- **agent-pocket** — direct predecessor; AgentWatch is the multi-agent,
  self-host-Relay-aware evolution of that single-agent prototype. Most of the
  crypto-then-approve UX ideas are inherited from there.
- **Claude Code's permission hook protocol** — the de-facto interop target
  for the `claude-code` adapter.
- **PairDrop / LocalSend** — UX inspiration for the QR-code pairing flow.
- **Tailscale / Headscale** — design influence for the self-host Relay
  model (one binary, one port, no central control plane).

## Open-source dependencies

A full list lives in `pnpm-lock.yaml`. Notable direct dependencies:

- `@noble/ciphers`, `@noble/curves`, `@noble/hashes` — audited
  JavaScript crypto primitives (RFC §6.2).
- `commander` — CLI argument parsing for the daemon.
- `ws` — WebSocket transport between daemon and Relay.
- `chalk` — terminal output coloring in the daemon CLI.
- React, Vite, Tailwind CSS — PWA toolchain (see `packages/pwa/package.json`).
- CryptoKit (Apple), Jetpack Security (Google) — native crypto on iOS / Android.

## Standards & specifications

AgentWatch's wire format is informed by:

- The Noise Protocol Framework (XX / IK handshakes)
- RFC 9380 / 7748 (X25519 / Curve25519)
- RFC 8439 (ChaCha20-Poly1305)
- RFC 8032 (Ed25519)
- W3C Web Crypto API (PWA path)

## Contributors

See <https://github.com/peitsan/agentwatch/graphs/contributors> for the live
list. Per PRD §10.1, the first public release (v0.2 β) will include a
`CONTRIBUTORS` file generated from git history.

## Reporting errors in this file

Spotted a missing credit or a wrong attribution? Open an issue or PR — this
file is intentionally short so it stays accurate.
