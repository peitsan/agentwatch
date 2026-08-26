# @agentwatch/relay

> **v0.2 β** — Node self-host entry (`src/server.ts`) is real: HTTP
> `/healthz` + `/metrics`, wss upgrade with register handshake, frame
> forwarding by peer ID, 10-min offline cache with periodic sweep, drain
> on reconnect. The Cloudflare Workers build (`src/index.ts`) still
> returns 501 on `/ws` — Durable Objects arrive in v0.3. **Not
> production-ready.** See RFC 001 §6 and the launch checklist in §11.3
> before tagging v1.0.

The AgentWatch relay is the routing tier for the AgentWatch approval
protocol (RFC 001). It sits between Daemons (user machines) and
Companions (mobile / PWA), forwarding opaque encrypted blobs by peer ID
and waking offline clients via push.

This package ships **two deployment targets** out of one source tree:

| Mode          | Runtime               | Path                                    | Audience              |
| ------------- | --------------------- | --------------------------------------- | --------------------- |
| **Cloud**     | Cloudflare Workers    | `wrangler.toml` + `src/index.ts`        | Managed SaaS          |
| **Self-host** | Node 22 + Docker      | `src/server.ts` + `docker/`             | Enterprise customers  |
| (LAN)         | (no relay)            | daemon ↔ companion direct, mDNS         | Same WiFi users       |

LAN mode is a daemon/companion feature; the relay service has no code
for it beyond the `Mode` type union.

---

## Repository layout

```
relay/
├── package.json                  # @agentwatch/relay — Workers + Node dual target
├── wrangler.toml                 # Cloud mode deploy config
├── tsconfig.json                 # editor + vitest + Worker typecheck
├── tsconfig.build.json           # emits dist/ for the Node self-host entry
├── worker-configuration.d.ts     # ambient Env type
├── src/
│   ├── server.ts                 # v0.2 β Node self-host entry (real wss)
│   ├── index.ts                  # Worker fetch entry (wss 501 stub for v0.3)
│   ├── ws-protocol.ts            # register + relay frame parser
│   ├── ws-connection.ts          # ws.WebSocket → ConnectionHandle adapter
│   ├── types.ts                  # PeerId, PeerInfo, WssRelayMessage, Mode
│   ├── routes/
│   │   ├── ws.ts                 # Cloud /ws upgrade — 501 (DOs in v0.3)
│   │   ├── health.ts             # GET /healthz
│   │   ├── metrics.ts            # GET /metrics (Prometheus)
│   │   ├── register.ts           # POST /register
│   │   └── admin.ts              # GET/POST /admin/*
│   ├── core/
│   │   ├── router.ts             # peer ID addressing + forwarding + drain
│   │   ├── session-registry.ts   # peerId → PeerInfo (in-memory)
│   │   ├── offline-cache.ts      # 10-min buffer (RFC §6.2) + TTL sweep
│   │   └── rate-limiter.ts       # per-peer token bucket
│   ├── auth/
│   │   ├── mtls.ts               # client-cert validation (Cloud: cf header; self-host: nginx)
│   │   └── api-key.ts            # bearer token verify (constant-time)
│   ├── push/
│   │   ├── apns.ts               # Apple Push — placeholder
│   │   ├── fcm.ts                # Firebase Cloud Messaging — placeholder
│   │   └── webpush.ts            # RFC 8030 web push — placeholder
│   └── storage/
│       ├── kv.ts                 # Cloudflare KV adapter (typed stub)
│       └── d1.ts                 # Cloudflare D1 (typed stub)
├── test/
│   ├── router.test.ts            # Router.route + drainOfflineCache
│   ├── session-registry.test.ts  # register/lookup/unregister/listAll
│   ├── offline-cache.test.ts     # put/retrieve/purge/popAll + TTL sweep
│   └── server.test.ts            # E2E Node entry: HTTP + wss forward + cache
├── docker/
│   ├── Dockerfile                # multi-stage Node 22 alpine
│   ├── docker-compose.yml        # relay + (v0.2) coturn
│   ├── .env.example
│   └── nginx.conf                # TLS + wss upgrade
└── docs/
    ├── self-host.md              # docker compose quickstart + troubleshooting
    └── cloudflare-deploy.md      # wrangler login / kv / d1 / secrets
```

---

## What works in v0.2 β

- ✅ **Node self-host** (`pnpm dev` / `pnpm start`): real wss upgrade,
  register handshake, frame forwarding by peer ID, 10-min offline cache
  with 60 s TTL sweep, drain-on-reconnect.
- ✅ `GET /healthz` returns `ok` + `connectedPeers` + `cachedPeers`
- ✅ `GET /metrics` returns Prometheus text with version + peer count
- ✅ `POST /register` validates the body and writes to the in-process registry
- ✅ `Router` unit-tested against the four documented outcomes + drain
- ✅ `InMemorySessionRegistry`, `InMemoryOfflineCache` (with `popAll`),
  token-bucket limiter
- ✅ TypeScript strict, both `tsconfig.json` + `tsconfig.build.json` clean
- ✅ vitest suite: 32 tests across 4 files

## What is intentionally a stub (lands later)

- ❌ Cloudflare Workers wss upgrade — Durable Objects in v0.3
- ❌ KV / D1 storage adapters — bodies throw
- ❌ APNs / FCM / Web Push delivery — bodies throw
- ❌ mTLS enforcement — header pass-through only
- ❌ `/admin/*` operations — 501
- ❌ Per-frame ack protocol — v0.2 β uses fire-and-forget + `route_error`

---

## Development

```bash
# install
pnpm install

# type-check (must pass before any PR merges)
pnpm typecheck

# unit tests + E2E
pnpm test

# compile Node entry → dist/
pnpm build

# local dev server (Node self-host)
pnpm dev               # → ws://127.0.0.1:8787/ws

# local dev server (Cloud)
pnpm dev -- --config wrangler.toml   # → http://127.0.0.1:8787 (Workers)

# local self-host (requires Docker)
cd docker
cp .env.example .env
docker compose up -d
```

Quick wss smoke test (no extra deps):

```bash
node -e "import('ws').then(({default:W})=>{const c=new W('ws://127.0.0.1:8787/ws');c.on('open',()=>c.send(JSON.stringify({type:'register',peerId:'p1',kind:'daemon',publicKey:'pk'})));c.on('message',m=>console.log(m.toString()));})"
```

---

## Configuration

| Env var                    | Mode               | Required | Default                  | Notes                                              |
| -------------------------- | ------------------ | -------- | ------------------------ | -------------------------------------------------- |
| `AW_RELAY_MODE`            | both               | yes      | `cloud`                  | `cloud` or `self-host`                             |
| `AW_RELAY_VERSION`         | both               | injected | `0.2.0-beta`             | Build tag, surfaced via `/healthz`                 |
| `AW_RELAY_API_KEY`         | both               | no       | (empty)                  | Bearer for `/admin/*`                              |
| `AW_RELAY_SSO_URL`         | self-host          | no       | (empty)                  | OIDC / SAML gate (v1.0)                            |
| `AW_RELAY_PUSH_PROVIDER`   | both               | no       | (empty)                  | `apns,fcm,webpush` — RFC §6.3                      |
| `PORT`                     | self-host (Node)   | no       | `8787`                   | HTTP + wss listen port                             |

---

## Protocol contract (RFC §6.2)

Every wss frame is opaque to the relay:

```json
{ "v": 1, "from": "peer-id", "to": "peer-id", "ts": 1234567890,
  "blob": "<base64>", "nonce"?: "<opaque>" }
```

The first message after the wss upgrade is a `register` envelope; the
relay does not relay any other payload before that.

```json
{ "type": "register", "peerId": "...", "kind": "daemon"|"companion",
  "publicKey": "...", "meta"?: { "deviceName"?, "os"?, "appVersion"? } }
```

The relay **never** decodes `blob`. Forwarding, caching (≤ 10 min), and
drain-on-reconnect are the only side effects. See `src/types.ts` for
the canonical `WssRelayMessage` shape and `src/ws-protocol.ts` for the
parser.

---

## Mapping to RFC 001

- §3.2 — relay responsibilities (no decrypt, no business data)
- §6.1 — mode matrix
- §6.2 — wss protocol + 10-minute cache
- §6.3 — self-host compose + push provider env
- §6.4 — explicit non-goals
- §9 — performance budget (per-peer rate limit, P95 < 800 ms)
- §11.3 — v1.0 launch checklist (must pass before v1.0 tag)
