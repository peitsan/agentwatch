# Bidirectional wss — opencode remote control

> v0.2 β — supersedes the one-shot "approval request only" Relay usage.
> Companion ↔ daemon ↔ `opencode serve` now speak a full bidirectional
> RPC protocol over the existing relay wss connection.

## 1. What this enables

The phone (Companion) can now do everything an opencode user can do
from a terminal, remotely:

| Direction | Capability |
| --------- | ---------- |
| app → opencode | list / browse sessions, wake (get-or-create), fork, abort, send a message (sync `prompt`) or fire-and-forget (`prompt_async`), answer permission / question requests |
| opencode → app | the daemon subscribes to opencode's SSE `/event` stream and **pushes** events (session.idle, todo.updated, permission.asked, …) to every Companion that opted in |

The approval loop from RFC 001 §4.5 keeps working unchanged — it is
just one method (`approval_request`) in the same message pipeline.

## 2. Topology

```
┌──────────┐  HTTP / SSE   ┌──────────────┐  relay wss frames  ┌────────────┐
│ opencode │ ◄───────────► │ agentwatch   │ ◄────────────────► │   relay    │
│ serve    │  :4096 local  │ daemon       │  :8787             │            │
└──────────┘               │ (+ bridge)   │                    └─────┬──────┘
                           └──────┬───────┘                          │
                                  │                                  │
                                  └── rpc_request / rpc_response /   │
                                      opencode_event (blob kinds)    │
                                                                     ▼
                                                            ┌──────────────┐
                                                            │ Companion    │
                                                            │ (PWA / APK)  │
                                                            └──────────────┘
```

- The daemon is the only process that talks to opencode (its HTTP API
  on `http://127.0.0.1:4096` by default).
- The Companion talks **only to the relay** — the daemon's bridge is
  addressed by the daemon's stable `peerId`.
- No new ports, no new connections: bidirectional RPC rides the same
  relay socket the Companion already uses for approvals.

## 3. Wire protocol

Frames are the existing relay envelope:

```jsonc
{ "v": 1, "from": "<companion peerId>", "to": "<daemon peerId>",
  "ts": 1690000000000, "blob": "<base64url JSON>" }
```

`blob` decodes to one of:

### 3.1 Companion → daemon

```jsonc
{ "kind": "rpc_request", "call_id": "rpc_...", "method": "opencode.list_sessions", "params": { ... } }
```

### 3.2 daemon → Companion (response)

```jsonc
{ "kind": "rpc_response", "call_id": "rpc_...", "ok": true, "result": { ... } }
// or
{ "kind": "rpc_response", "call_id": "rpc_...", "ok": false, "error": "opencode GET /session → 500: ..." }
```

### 3.3 daemon → Companion (event push)

```jsonc
{ "kind": "opencode_event", "event": { "id": "evt_...", "type": "session.idle", "properties": { "sessionID": "ses_..." }, ... } }
```

Only Companions that first called `opencode.subscribe_events` receive
pushes; `opencode.unsubscribe_events` removes them from the set.

## 4. RPC methods

### 4.1 System

| Method | Params | Returns |
| ------ | ------ | ------- |
| `agentwatch.health` | — | `{ ok, health }` (probes `opencode /health`) |

### 4.2 Session query — the "app browses opencode" surface

| Method | Params | Returns |
| ------ | ------ | ------- |
| `opencode.list_sessions` | — | `{ sessions: SessionSummary[] }` |
| `opencode.list_active` | — | `{ active: string[] }` (currently running ids) |
| `opencode.get_session` | `sessionID` | `{ session: SessionSummary }` |
| `opencode.session_children` | `sessionID` | `{ children: SessionSummary[] }` |
| `opencode.session_events` | `sessionID`, `limit?` | `{ events: unknown[] }` |

`SessionSummary` = `{ id, title?, directory?, parentID?, model?, time?, version?, share? }`.

### 4.3 Session control — the "wake" surface

| Method | Params | Returns |
| ------ | ------ | ------- |
| `opencode.create_session` | `title?`, `cwd?`, `model?`, `parentID?` | `{ session }` |
| `opencode.wake_session` | `sessionID`, `title?` | `{ session, resumed }` — get-or-create |
| `opencode.fork_session` | `sessionID`, `title?`, `model?` | `{ session }` |
| `opencode.abort_session` | `sessionID` | `{ aborted: true, sessionID }` |

### 4.4 Message surface — the "chat into a session" surface

| Method | Params | Returns |
| ------ | ------ | ------- |
| `opencode.send_message` | `sessionID`, `text`, `timeout?` | sync `POST /session/{id}/message` |
| `opencode.prompt_async` | `sessionID`, `text`, `noReply?` | `{ request }` — returns immediately |

### 4.5 Permission / question answers — the "remote approve" surface

| Method | Params |
| ------ | ------ |
| `opencode.reply_permission` | `sessionID`, `requestID`, `reply: 'once'\|'always'\|'reject'` |
| `opencode.reply_question` | `sessionID`, `requestID`, `answers` |
| `opencode.reject_question` | `sessionID`, `requestID` |

### 4.6 Event subscription control plane

| Method | Params |
| ------ | ------ |
| `opencode.subscribe_events` | — |
| `opencode.unsubscribe_events` | — |

## 5. Companion implementation

### 5.1 Shared socket — `src/lib/relayHub.ts`

The relay keys connections by peerId, so the Companion registers
**exactly one** socket. `relayHub` is the singleton owner; both stores
attach their own frame handlers:

```ts
startRelayHub()            // load PairedDevice → open RelaySocket
onFrame((frame, body))     // subscribe to decoded frames
sendFrame(to, body)        // send a frame (blob = base64url JSON)
onLinkState(fn)            // link state changes
stopRelayHub()             // full reset (used on Unpair)
```

### 5.2 Approval loop — `src/store/approvalStore.ts`

Receives `{ kind: 'approval_request', ... }` frames, queues them,
shows a system notification, and sends `approval_response` back —
unchanged behaviour, now on the shared socket.

### 5.3 opencode remote control — `src/store/opencodeStore.ts`

```ts
opencodeStore.init(daemonPeerId)   // must be called after pairing
opencodeStore.refresh()            // list_sessions + list_active
opencodeStore.wakeSession(id)      // get-or-create
opencodeStore.createSession(...)   // new session
opencodeStore.abortSession(id)
opencodeStore.sendMessage(id, text)
opencodeStore.subscribe() / unsubscribe()
```

Inbound `rpc_response` frames are matched by `call_id` and resolve the
pending Promise; inbound `opencode_event` frames append to `events`
(most recent first, capped at 100).

### 5.4 Sessions screen — `src/components/Sessions.tsx`

Lists sessions (id, title, model, directory, active dot), refresh /
new buttons, per-session Msg / Abort, and a live event feed.

## 6. Daemon implementation

- `src/opencode/opencode-client.ts` — plain `fetch` client for the
  opencode HTTP API + a minimal SSE parser (`subscribeEvents`).
- `src/rpc/opencode-rpc.ts` — pure `dispatch(method, params)` plus
  `handleRpcFrame` which replies over the relay.
- `src/opencode/bridge.ts` — wires the relay's inbound frames to the
  dispatcher, owns the subscriber set, forwards SSE events.

The daemon's stable `peerId` is minted + persisted to
`~/.agentwatch/peer-id` on first boot (`src/crypto/peer-id.ts`) and is
embedded in the pairing QR (`daemon_peer_id`), so the Companion knows
where to address RPC frames.

## 7. Test coverage

| Test | What it verifies |
| ---- | ---------------- |
| `packages/daemon/test/integration/opencode-bridge.test.ts` | relay + fake opencode + real RelayClient: rpc round-trip (list / get / create / error) and SSE push to subscribed peer |
| `packages/daemon/e2e-opencode.mjs` | **real `opencode serve`** end-to-end: health, list, create, wake, get, abort, subscribe/unsubscribe |

Run:

```sh
pnpm --filter @agentwatch/daemon test
node packages/daemon/e2e-opencode.mjs     # needs `opencode serve` on PATH or OPENCODE_BIN
```

## 8. Reuse from opencode SDK

The opencode npm CLI ships a full HTTP + SSE API (the one this bridge
wraps). The RPC method names map 1:1 to those endpoints:

| AgentWatch RPC | opencode endpoint |
| -------------- | ----------------- |
| `list_sessions` | `GET /session` |
| `list_active` | `GET /session/active` |
| `get_session` | `GET /session/{id}` |
| `create_session` | `POST /session` |
| `session_children` | `GET /session/{id}/children` |
| `fork_session` | `POST /session/{id}/fork` |
| `abort_session` | `POST /session/{id}/abort` |
| `send_message` | `POST /session/{id}/message` |
| `prompt_async` | `POST /session/{id}/prompt_async` |
| `session_events` | `GET /session/{id}/event` |
| `reply_permission` | `POST /session/{id}/permission/{requestID}/reply` |
| `reply_question` / `reject_question` | `POST /session/{id}/question/{requestID}/reply\|reject` |
| `subscribe_events` | `GET /event` (SSE) |

The OpenAPI schema is served by opencode itself at
`http://127.0.0.1:4096/doc` — regenerate the method map from there
when opencode bumps routes.