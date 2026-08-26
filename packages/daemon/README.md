# `@agentwatch/daemon`

> v0.1 α scaffold — **type contracts only, no real protocol work yet.**

The AgentWatch daemon runs on the user's host machine. It discovers
running Coding Agent sessions (Claude Code / Codex CLI / Gemini CLI /
opencode), intercepts their permission hooks, and routes approval
requests to a Companion client (iOS / Android / PWA) through either a
managed Relay, a self-hosted Relay, or a local Bonjour (LAN) channel.
See [RFC 001 §5 — Daemon 设计](../../docs/product/agentwatch-rfc-001.md#5-daemon-设计).

## v0.1 α status

This package is a **structural placeholder**. The class shapes,
event surfaces, and CLI commands are real so install / version / `help`
all work. The actual crypto, discovery, hook handling, relay
connection, policy evaluation, and audit log are stubbed — they
throw `not implemented in v0.1 α` on use. The full implementation
lands in v0.2 β after a third-party crypto audit
([RFC 001 §10.3](../../docs/product/agentwatch-rfc-001.md#103-加密层独立审计)).

What works today:

| Surface                     | State                                     |
| --------------------------- | ----------------------------------------- |
| `agentwatch --version`      | reads `package.json`                      |
| `agentwatch help`           | renders the full command list             |
| `agentwatch <anything-else>`| prints "not yet implemented in v0.1 α"    |
| TypeScript compile          | `tsc --noEmit` is green                   |
| Unit tests                  | `vitest run` passes                       |
| Reverse-dispose plumbing    | every component is `EventEmitter` + `dispose()` |

## Install

```bash
pnpm install         # workspace install
pnpm --filter @agentwatch/daemon build
pnpm --filter @agentwatch/daemon test
```

## Develop

```bash
cd packages/daemon
pnpm dev             # tsx watch on src/cli.ts
pnpm typecheck       # tsc --noEmit
pnpm test            # vitest run
```

## Directory layout

Mirrors [RFC 001 §16.3](../../docs/product/agentwatch-rfc-001.md#163-文件结构开发约定):

```
packages/daemon/
├── package.json
├── tsconfig.json
├── README.md
├── src/
│   ├── cli.ts                       # commander entry point
│   ├── index.ts                     # createDaemon() factory
│   ├── shared/
│   │   └── protocol.ts              # iOS/Android/PWA-shared envelope types
│   ├── adapter/
│   │   ├── base.ts                  # AgentAdapter interface + BaseAdapter
│   │   ├── claude-code.ts           # RFC §8.1
│   │   ├── codex.ts                 # RFC §8.2
│   │   ├── gemini.ts                # RFC §8.3 (Observer-only v1)
│   │   └── opencode.ts              # RFC §8.4 (deepest integration)
│   ├── crypto/
│   │   ├── crypto-engine.ts         # X25519/Ed25519/AEAD/blake3
│   │   ├── pairing.ts               # QR + 6-digit SAS flow
│   │   └── decision-sig.ts          # sign / verify companion decisions
│   ├── discovery/
│   │   └── index.ts                 # poll ~/.claude, ~/.codex, …
│   ├── hooks/
│   │   └── hook-server.ts           # 127.0.0.1:random HTTP server
│   ├── sessions/
│   │   └── session-manager.ts       # discovered → observer → controller
│   ├── pty/
│   │   └── injector.ts              # tmux / iTerm2 / Windows Terminal
│   ├── relay/
│   │   └── relay-client.ts          # single wss, exp backoff reconnect
│   ├── lan/
│   │   └── lan-server.ts            # Bonjour / mDNS
│   ├── policy/
│   │   └── policy-engine.ts         # risk + Always Allow matching
│   └── audit/
│       └── audit-writer.ts          # append-only JSONL + hash chain
└── test/
    ├── README.md
    └── unit/                        # one file per module
```

## CLI commands (PRD §6.2)

All currently stub; see `src/cli.ts` for the canonical list:

```
agentwatch start [--lan | --relay-url <wss>] [--foreground]
agentwatch stop
agentwatch restart
agentwatch status
agentwatch pair [--reset | --url <relay>]
agentwatch unpair [--peer <peerId>]
agentwatch sessions [--all]
agentwatch history <id> [--out <file>]
agentwatch panic [--reason <text>]
agentwatch policy [--show | --set <json>]
agentwatch logs [-f] [-n <lines>]
agentwatch doctor
agentwatch version
agentwatch help
```

## Cross-references

- Architecture — [RFC 001 §5](../../docs/product/agentwatch-rfc-001.md#5-daemon-设计)
- Security model — [RFC 001 §4](../../docs/product/agentwatch-rfc-001.md#4-安全协议密码学层)
- Hook protocol details per agent — [RFC 001 §8](../../docs/product/agentwatch-rfc-001.md#8-hook-协议适配细节)
- Performance / reliability budgets — [RFC 001 §9](../../docs/product/agentwatch-rfc-001.md#9-性能与可靠性)
- Test strategy — [RFC 001 §10](../../docs/product/agentwatch-rfc-001.md#10-测试策略)

## License

Apache-2.0 (matches monorepo root).
