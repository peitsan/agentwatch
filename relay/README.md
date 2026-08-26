# @agentwatch/relay

> **v0.1 α scaffold** — types compile, `/healthz` + `/metrics` work, every
> other route returns a 501. **Not production-ready.** See RFC 001 §6 and
> the launch checklist in §11.3 before tagging v1.0.

The AgentWatch relay is the routing tier for the AgentWatch approval
protocol (RFC 001). It sits between Daemons (user machines) and
Companions (mobile / PWA), forwarding opaque encrypted blobs by peer ID
and waking offline clients via push.

This package ships **two deployment targets** out of one source tree:

| Mode          | Runtime               | Path                                    | Audience              |
| ------------- | --------------------- | --------------------------------------- | --------------------- |
| **Cloud**     | Cloudflare Workers    | `wrangler.toml` + `src/index.ts`        | Managed SaaS          |
| **Self-host** | Node 22 + Docker      | `docker/Dockerfile` + `nginx.conf`      | Enterprise customers  |
| (LAN)         | (no relay)            | daemon ↔ companion direct, mDNS         | Same WiFi users       |

LAN mode is a daemon/companion feature; the relay service has no code
for it beyond the `Mode` type union.

---

## Repository layout

```
relay/
├── package.json                  # @agentwatch/relay — Cloudflare Workers workspace
├── wrangler.toml                 # Cloud mode deploy config
├── tsconfig.json
├── worker-configuration.d.ts     # ambient Env type
├── src/
│   ├── index.ts                  # Worker fetch entry, route dispatch
│   ├── types.ts                  # PeerId, PeerInfo, WssRelayMessage, Mode
│   ├── routes/
│   │   ├── ws.ts                 # GET /ws (wss upgrade) — 501 placeholder
│   │   ├── health.ts             # GET /healthz
│   │   ├── metrics.ts            # GET /metrics (Prometheus)
│   │   ├── register.ts           # POST /register
│   │   └── admin.ts              # GET/POST /admin/*
│   ├── core/
│   │   ├── router.ts             # peer ID addressing + forwarding
│   │   ├── session-registry.ts   # peerId → PeerInfo (in-memory in v0.1 α)
│   │   ├── offline-cache.ts      # 10-min buffer (RFC §6.2)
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
│   ├── router.test.ts            # Router.route — 4 outcomes
│   ├── session-registry.test.ts  # register/lookup/unregister/listAll
│   └── offline-cache.test.ts     # put/retrieve/purge + TTL expiry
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

## What works in v0.1 α

- ✅ `GET /healthz` returns the static `ok` payload
- ✅ `GET /metrics` returns Prometheus text with two mock gauges
- ✅ `POST /register` validates the body and writes to the in-process registry
- ✅ `Router` unit-tested against the four documented outcomes
- ✅ `InMemorySessionRegistry`, `InMemoryOfflineCache`, token-bucket limiter
- ✅ TypeScript strict, `tsc --noEmit` clean
- ✅ `vitest` suite passes

## What is intentionally a stub (lands later)

- ❌ Real wss upgrade at `/ws` — Durable Objects in v0.2
- ❌ KV / D1 storage adapters — bodies throw
- ❌ APNs / FCM / Web Push delivery — bodies throw
- ❌ mTLS enforcement — header pass-through only
- ❌ `/admin/*` operations — 501
- ❌ Node 22 self-host entry — Dockerfile echoes a placeholder

---

## Development

```bash
# install
npm install

# type-check (must pass before any PR merges)
npm run typecheck

# unit tests
npm test

# local dev server (Cloud)
npm run dev               # → http://127.0.0.1:8787

# local self-host (requires Docker)
cd docker
cp .env.example .env
docker compose up -d
```

---

## Configuration

| Env var                    | Mode               | Required | Default                  | Notes                                              |
| -------------------------- | ------------------ | -------- | ------------------------ | -------------------------------------------------- |
| `AW_RELAY_MODE`            | both               | yes      | `cloud`                  | `cloud` or `self-host`                             |
| `AW_RELAY_VERSION`         | both               | injected | `0.1.0-alpha`            | Build tag, surfaced via `/healthz`                 |
| `AW_RELAY_API_KEY`         | both               | no       | (empty)                  | Bearer for `/admin/*`                              |
| `AW_RELAY_SSO_URL`         | self-host          | no       | (empty)                  | OIDC / SAML gate (v1.0)                            |
| `AW_RELAY_PUSH_PROVIDER`   | both               | no       | (empty)                  | `apns,fcm,webpush` — RFC §6.3                      |

---

## Protocol contract (RFC §6.2)

Every wss frame is opaque to the relay:

```json
{ "v": 1, "from": "peer-id", "to": "peer-id", "ts": 1234567890, "blob": "<base64>" }
```

The relay **never** decodes `blob`. Forwarding, caching (≤ 10 min), and
push wake-ups are the only side effects. See `src/types.ts` for the
canonical `WssRelayMessage` shape.

---

## Mapping to RFC 001

- §3.2 — relay responsibilities (no decrypt, no business data)
- §6.1 — mode matrix
- §6.2 — wss protocol + 10-minute cache
- §6.3 — self-host compose + push provider env
- §6.4 — explicit non-goals
- §9 — performance budget (per-peer rate limit, P95 < 800 ms)
- §11.3 — v1.0 launch checklist (must pass before v1.0 tag)
