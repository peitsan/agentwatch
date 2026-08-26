# MCP server + Companion pairing

> v0.2 beta — see `docs/product/agentwatch-rfc-001.md` §4.3, §6.2, §7.1
> and the AgentWatch `PRD §6.2`.

AgentWatch ships two first-class v0.2 beta integrations that have to be
wired together before a Coding Agent can ask the Companion phone to
review risky operations:

1. **MCP server** — a stdio JSON-RPC server that opencode / Claude Code
   / Codex spawn as a subprocess. It exposes `agentwatch_request_approval`,
   `agentwatch_notify`, and `agentwatch_pair_status` tools.
2. **Companion pairing** — the first thing the user does after
   installing the Companion: scan the QR printed by
   `agentwatch pair`, enter the 6-digit SAS, and from that moment on
   every approval request from an agent shows up on the phone.

This doc covers the end-to-end setup and the QR / SAS flow that
guarantees a fresh Companion is connected to the right relay + daemon
before any tool call goes out.

---

## 1. End-to-end overview

```
┌──────────────┐  ① agentwatch pair    ┌────────────────────┐
│   daemon     │ ────────────────────► │  terminal / stdout  │
│   (host)     │  QR (agentwatch://…)  │  QR + 6-digit SAS   │
│              │                       └─────────┬──────────┘
│              │                                 │  ② scan
│              │                                 ▼
│              │  ③ wss frames      ┌────────────────────┐
│              │ ◄────────────────► │  Companion (PWA /  │
│              │                    │  Tauri Android)    │
│              │                    │                    │
│              │                    │  Tauri notification│
│              │                    │  on Android 13+    │
└─────┬────────┘                    └─────────┬──────────┘
      │                                       ▲
      │  ④ tool call                          │  ⑤ decision
      │     (MCP JSON-RPC over stdio)         │     (approval_response)
      ▼                                       │
┌──────────────┐                              │
│ opencode /   │ ───────── ⑥ tool result ─────┘
│ Codex /      │
│ Claude Code  │
└──────────────┘
```

Step ① must succeed before anything else — without a paired Companion,
every `agentwatch_request_approval` tool call blocks until the timeout
(2 min default) and then returns `DENIED by user (timeout)`.

---

## 2. Pair the Companion

### 2.1 On the daemon host

```sh
cd <repo>
pnpm --filter @agentwatch/daemon build
node packages/daemon/dist/cli.js pair
```

The CLI prints:

* a banner with the detected LAN relay URL (defaults to
  `ws://<lan-ip>:8787` so the phone reaches the relay over Wi-Fi),
* a scannable QR code,
* the same payload as a copy-pasteable `agentwatch://pair?p=…` URL,
* a 6-digit SAS the user types on the phone (MITM visual check).

The QR payload is `base64url(JSON)` of:

```jsonc
{
  "relay":              "ws://10.194.110.91:8787",
  "daemon_ecdh_pub":    "<base64url 32 bytes>",
  "daemon_ed25519_pub": "<base64url 32 bytes>",
  "nonce":              "<base64url 16 bytes>",
  "pair_id":            "pair_<16 hex chars>"
}
```

### 2.2 On the Companion

The Companion front-end is a single page. After mount:

1. If the device is already paired, the screen jumps to the **Home**
   status page (one dot: `paired · listening`).
2. If not, the **Pair** screen renders three things:
   * a **Start camera** button that opens the device camera via
     `qr-scanner` (Tauri Android needs `CAMERA`; PWA needs
     `getUserMedia` over HTTPS or `localhost`),
   * a **paste** textarea for the `agentwatch://pair?p=…` URL,
   * a 6-digit **SAS** input.
3. After the QR is captured (or the URL pasted) and the SAS matches
   the daemon's terminal output, the user taps **Pair**:
   * the Companion generates a peer id + an X25519 (browser fallback
     ECDH P-256) + an Ed25519 keypair,
   * it opens a `RelaySocket(kind='companion')` to the relay URL,
   * it persists `PairedDevice{peerId, ecdhPub, ed25519Pub, relayUrl,
     addedAt}` via the Tauri `store_secret` Rust command (or
     `localStorage` in the PWA dev mode),
   * it switches to the Home screen and keeps the relay socket open
     for inbound `approval_request` frames.

The Companion's relay socket is **not** a one-shot: it stays open for
the lifetime of the page, with exponential reconnect on close, and
listens for `approval_request` frames. This is the link that the MCP
server reaches through the relay.

### 2.3 Pair flow regression test

`packages/companion/test/pair-flow.test.ts` exercises the full chain
against a real relay:

1. parse the daemon-style `agentwatch://pair?p=…` payload,
2. generate companion identity (web-crypto fallback under vitest),
3. open a `RelaySocket`, wait for the relay's register ack,
4. confirm `isReady === true`,
5. round-trip a frame to a second socket to prove the relay actually
   delivers.

If this test passes locally, the user-facing pair flow is good.

---

## 3. Wire the MCP server into a Coding Agent

The MCP server lives at `packages/mcp/` (`@agentwatch/mcp-server`).
Build it once, then point each agent at the dist entry.

### 3.1 Build + smoke test

```sh
pnpm --filter @agentwatch/mcp-server build
node packages/mcp/dist/index.js    # should print the env banner on stderr
```

`agentwatch` can print the exact command for the current host:

```sh
node packages/daemon/dist/cli.js mcp
# → prints the relay URL, writes ~/.agentwatch/config.json, and shows
#   the opencode / codex / claude CLI lines below.
```

### 3.2 opencode

```sh
opencode mcp add agentwatch -- node <repo>/packages/mcp/dist/index.js
```

### 3.3 Codex

```sh
codex mcp add agentwatch -- node <repo>/packages/mcp/dist/index.js
```

### 3.4 Claude Code

```sh
claude mcp add agentwatch -- node <repo>/packages/mcp/dist/index.js
```

All three store the command in the agent's `mcp.json` / `settings.json`
and re-spawn the server per session; the server dials the relay lazily
on the first tool call so it does **not** crash if the relay is not up
yet — it logs `[agentwatch-mcp] relay unreachable: …` on stderr and
retries on the next `request_approval` / `notify`.

### 3.5 Environment overrides

The MCP server reads config in this order (first non-empty wins):

| Source                       | Field             |
| ---------------------------- | ----------------- |
| `AW_RELAY_URL` env var       | relay URL         |
| `AW_DAEMON_PEER_ID` env var  | daemon peer id    |
| `AW_PEER_ID` env var         | companion peer id |
| `~/.agentwatch/config.json`  | `relayUrl`        |
| `~/.agentwatch/keys/peers/*` | first peer_id     |
| default                      | `ws://127.0.0.1:8787`, `mcp-daemon` |

The relay URL is auto-normalised to include the `/ws` path the relay's
WSS endpoint is mounted on, so config can store either form.

---

## 4. Tools exposed to the agent

### 4.1 `agentwatch_request_approval`

Blocking call. The agent passes:

* `tool`: the agent tool being requested (e.g. `Bash`, `Write`),
* `args`: the arguments the tool would be called with,
* `preview`: a human-readable command / change preview,
* `risk`: `low | medium | high | critical` (default `high`),
* `timeoutMs`: max wait, default 120 000 ms (capped at 10 min).

The MCP server:

1. encodes the request as a base64url JSON `blob`,
2. sends a relay frame `to = <companion peerId>` with kind
   `approval_request`,
3. waits for an `approval_response` frame from the phone,
4. returns either `APPROVED by user (<tool>). Proceed.` or
   `DENIED by user (<tool>). Do NOT proceed.`.

On timeout it resolves as a `denied` decision so the agent does not
hang forever.

### 4.2 `agentwatch_notify`

Fire-and-forget. Sends a `{ kind: 'notify', title, body }` frame to the
phone. The Companion pops a Tauri system notification
(`tauri-plugin-notification`, which on Android 13+ maps to the
platform `NotificationManager`). Use this for progress / status
updates where you do not need a decision back.

### 4.3 `agentwatch_pair_status`

Reports whether the relay link is up and what companion peer id is
configured. Run this after `agentwatch pair` to confirm the agent can
actually reach the phone.

---

## 5. End-to-end verification

A scripted run that exercises MCP client → MCP server → relay →
simulated phone (auto-allow) lives at
`packages/mcp/test/relay-roundtrip.test.ts`. It uses the official
`@modelcontextprotocol/sdk` `Client` over stdio, so it validates the
exact same code path a real opencode / Codex / Claude spawn will
exercise.

```sh
pnpm --filter @agentwatch/mcp-server test
```

Expected:

```
✓ test/relay-roundtrip.test.ts (3 tests)
✓ … returns allowed=true when the phone allows
✓ … times out with timedOut=true when the phone is silent
✓ … throws when there is no paired companion
```
