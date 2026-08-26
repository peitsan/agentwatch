# @agentwatch/pwa

> AgentWatch Companion PWA — browser-based remote control for your coding agents.
> **v0.1 α scaffold.** The UI is real; transport, crypto, biometrics, and
> service worker integration are deliberately stubbed and will land in v0.2.

## Quickstart

```bash
pnpm install
pnpm dev          # http://localhost:5173
pnpm typecheck
pnpm test
pnpm build
```

Node ≥ 20 required (Vite 6, React 19). pnpm ≥ 9 recommended.

## Directory layout

Mirrors RFC 001 §7.1 exactly.

```
packages/pwa/
├── public/
│   ├── manifest.webmanifest
│   ├── icon-192.png
│   ├── icon-512.png
│   └── robots.txt
├── src/
│   ├── main.tsx           # React 19 createRoot + BrowserRouter
│   ├── App.tsx            # route table + TopBar + default redirect
│   ├── pages/
│   │   ├── Pair.tsx       # QR scan + 6-digit SAS
│   │   ├── Home.tsx       # Now / History / Settings tabs
│   │   ├── Session.tsx    # live transcript + input
│   │   ├── Approval.tsx   # command preview + Allow / Deny / Always Allow
│   │   └── AgentTeam.tsx  # multi-agent tree + message log
│   ├── store/             # Zustand
│   │   ├── session.ts     # sessions, pending approvals, connection
│   │   ├── policy.ts      # risk tiers, always-allow patterns
│   │   └── crypto.ts      # Web Crypto API wrapper (throws in v0.1)
│   ├── ws/
│   │   ├── client.ts      # WsClient (exponential backoff, no-op in v0.1)
│   │   └── protocol.ts    # envelope encode/decode (throws in v0.1)
│   ├── ui/
│   │   ├── TopBar.tsx
│   │   ├── Terminal.tsx   # placeholder; xterm.js in v0.2
│   │   ├── RiskBadge.tsx  # 4-tier colour chip
│   │   ├── DiffView.tsx   # naive line diff
│   │   └── VoiceInput.tsx # Web Speech placeholder
│   ├── platform/
│   │   ├── push.ts        # Web Push placeholder
│   │   ├── biometrics.ts  # WebAuthn placeholder
│   │   └── storage.ts     # IndexedDB schema (idb) + hasPairedDevice
│   ├── styles/global.css  # tokens + dark theme
│   └── test-setup.ts
├── index.html
├── vite.config.ts
├── tsconfig.json
├── tsconfig.node.json
└── package.json
```

## Cross-references

- **RFC §7.1** (PWA architecture) — every directory under `src/` traces back here.
- **RFC §9.2** (reliability) — exponential backoff lives in `ws/client.ts`.
- **PRD §6.1** (Companion pages) — `pages/*` mirror the IA diagram.
- **RFC §3 / §5** (encryption, push) — `store/crypto.ts` and `platform/push.ts`
  declare the function surfaces; bodies arrive in v0.2.

## v0.1 α vs v0.2

| Surface                          | v0.1 α status | v0.2 target                              |
| -------------------------------- | ------------- | ---------------------------------------- |
| Route table + layout             | ✅ done       | unchanged                                |
| TopBar (status, panic)           | ✅ done       | add pending-approval count               |
| Pair UI                          | ✅ done       | qr-scanner lib, SAS validation           |
| RiskBadge                        | ✅ done       | unchanged                                |
| DiffView                         | 🟡 naive      | Myers diff                               |
| Terminal                         | 🟡 `<pre>`    | xterm.js + FitAddon                      |
| VoiceInput                       | 🟡 disabled   | Web Speech API                           |
| IndexedDB schema                 | 🟡 declared   | real CRUD                                |
| Web Crypto (X25519, ChaCha20, Ed25519) | ❌ throws | full implementation                |
| WebSocket client                 | 🟡 no-op      | real wss + retry                         |
| Service worker / offline         | ❌ not wired  | vite-plugin-pwa (commented in `vite.config.ts`) |
| Biometrics (WebAuthn)            | 🟡 placeholder | full credential flow                   |
| Web Push                         | 🟡 placeholder | real subscription                     |

## License

Apache-2.0 (or whatever the parent repo declares; see top-level LICENSE).
