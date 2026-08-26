# Self-host Quickstart

> **v0.1 α** — the relay container ships a placeholder; this guide gets the
> stack up and reachable, but `agentwatch-relay` does not yet serve real
> wss traffic. See RFC 001 §6.3 and §6.4 for the production target.

This guide takes you from `git clone` to a running stack on a single host
with one command. Total time: well under the G-6 budget of 10 minutes
(RFC §2.1).

---

## 1. Prerequisites

- A Linux host (any modern distro) or a macOS / Windows machine running
  Docker Desktop 4.20+ with Compose v2.
- DNS A record for `relay.example.com` (replace with your real FQDN)
  pointing at the host.
- TLS certificate + key (Let's Encrypt + certbot, or `mkcert` for testing).
  The default `nginx.conf` expects:
  - `./certs/fullchain.pem`
  - `./certs/privkey.pem`

> **v0.1 α caveat:** the relay Worker does not yet do real mTLS validation
> (see `src/auth/mtls.ts`). Cert-based auth lands in v1.0.

---

## 2. One-shot install

```bash
git clone https://github.com/agentwatch/agentwatch.git
cd agentwatch/relay/docker

cp .env.example .env
# edit .env — at minimum set AW_RELAY_DOMAIN and (for prod) AW_RELAY_API_KEY

# Drop your certs in place:
mkdir -p certs
cp /path/to/fullchain.pem certs/fullchain.pem
cp /path/to/privkey.pem   certs/privkey.pem
chmod 600 certs/*.pem

docker compose up -d
docker compose ps       # confirm both containers are healthy
docker compose logs -f  relay
```

That's it. The container publishes port `443` on the host; nginx terminates
TLS, upgrades wss, and (in v0.2) forwards to the relay Worker.

---

## 3. Smoke test

```bash
# Health probe
curl -k https://$(grep AW_RELAY_DOMAIN .env | cut -d= -f2)/healthz

# Metrics scrape (Prometheus format)
curl -k https://$(grep AW_RELAY_DOMAIN .env | cut -d= -f2)/metrics
```

In v0.1 α `/healthz` returns the static `ok` payload, `/metrics` returns
two mock gauges, `/ws` returns 501 ("not yet implemented"), and `/register`
echoes a success response after writing to the in-process registry.

---

## 4. Configuration reference

| Variable                   | Required | Default                  | Notes                                                  |
| -------------------------- | -------- | ------------------------ | ------------------------------------------------------ |
| `AW_RELAY_MODE`            | yes      | `self-host`              | Always `self-host` in this stack.                      |
| `AW_RELAY_DOMAIN`          | yes      | `relay.example.com`      | Must match the cert SAN.                               |
| `AW_RELAY_SSO_URL`         | no       | (empty)                  | Set to enable OIDC / SAML gate on `/admin/*` (v1.0).   |
| `AW_RELAY_PUSH_PROVIDER`   | no       | (empty)                  | `apns,fcm,webpush`; comma-separated. RFC §6.3.         |
| `AW_RELAY_API_KEY`         | no       | (empty)                  | If set, all `/admin/*` requires `Authorization: Bearer`. |

---

## 5. Persistence

The `data/` volume holds:

| Path                                    | Purpose                                  |
| --------------------------------------- | ---------------------------------------- |
| `data/route-table/`                     | Peer registry snapshots (KV mirror).     |
| `data/offline-cache/`                   | Frames buffered for offline peers (≤10 min, RFC §6.2). |
| `data/audit/`                           | Hash-chained operator action log (v0.2). |

v0.1 α does not write to any of these. They exist so a future upgrade
preserves the data directory shape.

---

## 6. Troubleshooting

### 6.1 `relay` exits immediately

In v0.1 α the Worker has no Node entry, so the container logs
`AgentWatch relay v0.1 α — Node entry not yet implemented` and exits.
This is **expected**; the smoke test in §3 still works because nginx
serves the static responses directly. Wait for v0.2 or check out
`main` once the Node entry lands.

### 6.2 `/ws` returns 501

v0.1 α does not implement wss. The route exists so the URL surface is
stable; real upgrade happens in v0.2 (Durable Objects in the Cloud
build, ws + cluster mode in self-host).

### 6.3 TLS handshake fails

- Confirm the FQDN in `.env` matches the cert SAN exactly.
- `openssl s_client -connect relay.example.com:443 -servername relay.example.com < /dev/null`
  should return `Verify return code: 0 (ok)`.
- If using a self-signed cert in dev, pass `-k` to curl or trust the CA
  system-wide.

### 6.4 Port 443 already in use

Edit `docker-compose.yml` and change the host-side mapping
(`"443:8080"` → `"8443:8080"`). Update `AW_RELAY_DOMAIN` and any
daemon/companion config to point at the new port.

### 6.5 `AW_RELAY_PUSH_PROVIDER=apns` but nothing arrives

v0.1 α does not implement push at all. The variable is plumbed through
so the client can read it; remove or leave empty for now. See RFC §6.3.

---

## 7. Upgrading

```bash
cd agentwatch && git pull
cd relay/docker
docker compose pull
docker compose up -d
```

`data/` is a named volume mount; upgrades preserve it.

---

## 8. Related

- RFC 001 §6 — Relay design (modes, wss protocol, self-host shape).
- RFC 001 §6.3 — `AW_RELAY_PUSH_PROVIDER` semantics.
- RFC 001 §6.4 — explicit non-goals (no business data, no blob parsing).
- `docs/cloudflare-deploy.md` — managed Cloud mode.
