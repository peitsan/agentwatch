# Cloudflare Deploy Guide

> **v0.1 α** — the source compiles, the worker runs, and `/healthz` works
> on a `wrangler dev` server. Real wss + Durable Objects land in v0.2.
> Do **not** `wrangler deploy` to a production zone before v1.0.

This guide covers the **Cloud (managed)** mode of the AgentWatch relay.
See `docs/self-host.md` for the Docker-based path.

---

## 1. Prerequisites

- A Cloudflare account with Workers paid plan (Durable Objects needed in v0.2).
- Node 22 + `pnpm` or `npm`.
- `wrangler` 3.x (installed via the package's devDependencies).
- A Cloudflare zone where the relay will live (e.g. `relay.example.com`).

---

## 2. First-time setup

```bash
cd relay
npm install                # installs wrangler + types

# Authenticate wrangler. Opens a browser.
npx wrangler login

# Confirm account + zone selection.
npx wrangler whoami
```

---

## 3. Create the KV namespace

The route table and offline cache live in two KV namespaces. v0.1 α
does **not** bind them (see `wrangler.toml` for the commented block),
but you can create them now so the IDs are ready for v0.2:

```bash
npx wrangler kv namespace create ROUTE_TABLE
npx wrangler kv namespace create OFFLINE_CACHE
# For preview (wrangler dev) environments:
npx wrangler kv namespace create ROUTE_TABLE --preview
npx wrangler kv namespace create OFFLINE_CACHE --preview
```

Copy the four IDs into `wrangler.toml` under the appropriate
`[[kv_namespaces]]` blocks, then uncomment them.

### Optional: D1

If you want SQL-backed peer records (for audit + analytics), provision
D1 and bind it as `AW_DB`:

```bash
npx wrangler d1 create agentwatch
```

Paste the `database_id` into the `[[d1_databases]]` block in
`wrangler.toml` and run the migration in `src/storage/d1.ts`
(see the `CREATE TABLE peers` comment in that file).

---

## 4. Secrets

Configure API key + (later) APNs/FCM via `wrangler secret put`. The
**Cloud** build always requires an API key for `/admin/*`.

```bash
echo -n "your-strong-random-key" | npx wrangler secret put AW_RELAY_API_KEY
```

When push providers come online (v0.2):

```bash
# APNs — paste the .p8 key contents (PEM), key id, team id, bundle id.
npx wrangler secret put APNS_KEY
npx wrangler secret put APNS_KEY_ID
npx wrangler secret put APNS_TEAM_ID
npx wrangler secret put APNS_BUNDLE_ID

# FCM — paste the service account JSON.
npx wrangler secret put FCM_SERVICE_ACCOUNT

# Web Push — paste the VAPID private key (PEM).
npx wrangler secret put VAPID_PRIVATE_KEY
```

The public half of VAPID needs to be exposed; do that via
`wrangler.toml` `[vars]` once v0.2 lands.

---

## 5. Local dev

```bash
npx wrangler dev
# → http://127.0.0.1:8787
```

Smoke tests:

```bash
curl http://127.0.0.1:8787/healthz
curl http://127.0.0.1:8787/metrics
curl -X POST http://127.0.0.1:8787/register \
     -H 'content-type: application/json' \
     -d '{"peerId":"d1","publicKey":"pk","kind":"daemon"}'
```

`/ws` returns 501 in v0.1 α — that is expected.

---

## 6. Deploy

```bash
# Preview environment (workers.dev subdomain).
npx wrangler deploy --env preview

# Production — DO NOT run before v1.0 launch checklist passes
# (RFC §11.3: three-platform CI green, E2E pass, crypto audit, etc).
npx wrangler deploy
```

After the first deploy, attach a custom route or worker route for
your zone in the Cloudflare dashboard, e.g. `relay.example.com/*`.

---

## 7. Observability

`/metrics` returns Prometheus text format. Point your scraper at it:

```yaml
# prometheus.yml (excerpt)
scrape_configs:
  - job_name: agentwatch-relay
    scheme: https
    static_configs:
      - targets: ['relay.example.com']
    metrics_path: /metrics
    scrape_interval: 30s
```

In v0.1 α only `agentwatch_relay_up` and
`agentwatch_relay_version_info` are emitted. v0.2 adds connection
counts, frame throughput, offline cache size, and push delivery
latency (RFC §9.3).

---

## 8. Mode-specific gotchas

| Symptom                                           | Cause                                                                                  |
| ------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `wrangler dev` works but `wrangler deploy` 404s  | Custom domain / route not attached. Add it under the zone's Workers Routes.            |
| Secrets disappear between deploys                 | Re-run `wrangler secret put`. Secrets are per-environment, not per-deploy.             |
| KV reads return stale data                        | KV is eventually consistent. Use the `metadata` parameter to read-after-write hints.   |
| `/ws` returns 501 in production                   | Expected in v0.1 α. The Cloud build will use Durable Objects in v0.2.                  |

---

## 9. Related

- RFC 001 §6 — Relay design, mode matrix (Cloud / Self-host / LAN).
- RFC 001 §6.2 — wss wire protocol.
- RFC 001 §6.3 — `AW_RELAY_PUSH_PROVIDER` and self-host push notes.
- RFC 001 §11.3 — v1.0 launch checklist (must pass before going live).
- `docs/self-host.md` — Docker-based self-host deploy.
