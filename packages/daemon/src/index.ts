// AgentWatch daemon — v0.2 β — see RFC 001 §5
// Top-level daemon factory. Wires together the per-component singletons
// (hook-server, discovery, session-manager, relay-client, policy-engine,
// audit-writer) and exposes them as a single DaemonHandle with a reversible
// dispose() so the process can shut down cleanly on SIGTERM.

import { EventEmitter } from 'node:events';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';

import { AuditWriter } from './audit/audit-writer.js';
import { OpencodeClient } from './opencode/opencode-client.js';
import { OpenCodeBridge } from './opencode/bridge.js';
import { PairingManager } from './crypto/pairing.js';
import type { PairConfirmPayload, PersistedPeer } from './crypto/pairing.js';
import { PolicyEngine } from './policy/policy-engine.js';
import { SessionDiscovery } from './discovery/index.js';
import { SessionManager } from './sessions/session-manager.js';
import { HookServer } from './hooks/hook-server.js';
import { LanServer } from './lan/lan-server.js';
import { RelayClient } from './relay/relay-client.js';
import { fromBase64Url } from './crypto/decision-sig.js';
import { AdapterId } from './adapter/base.js';
import type { DiscoveredSession } from './adapter/base.js';

/** Options accepted by {@link createDaemon}. */
export interface DaemonOptions {
  /** Bind address for the local hook server. Default `127.0.0.1`. */
  readonly hookHost?: string;
  /** Port for the local hook server. Default `0` (random available). */
  readonly hookPort?: number;
  /** Relay URL (wss://...). Omit to start in LAN-only mode. */
  readonly relayUrl?: string;
  /** Base URL of `opencode serve`. Default http://127.0.0.1:4096 */
  readonly opencodeUrl?: string;
  /** Path to ~/.agentwatch; defaults to platform home. */
  readonly configDir?: string;
  /** Override log level. */
  readonly logLevel?: 'debug' | 'info' | 'warn' | 'error';
  /**
   * Stable daemon peer id. In v0.1 α, callers must pass one; v0.2 β
   * generates + persists this on first boot (RFC 001 §4.2).
   */
  readonly peerId?: string;
  /**
   * Companion wait timeout (ms). Default 120 000.
   * Hook requests routed through the policy engine as PROMPT
   * will wait this long for a Companion response before failing closed.
   */
  readonly companionTimeoutMs?: number;
  /** Disable the LAN mDNS broadcast (tests, intranet-only). */
  readonly disableLan?: boolean;
  /** Disable the discovery loop (tests / single-adapter deployments). */
  readonly disableDiscovery?: boolean;
}

/** Public surface returned by {@link createDaemon}. */
export interface DaemonHandle {
  /**
   * Subscribe to a daemon event. Known events:
   *   - 'ready'            → () => void
   *   - 'error'            → (err: Error) => void
   *   - 'session:added'    → (rec: SessionRecord) => void
   *   - 'session:state-changed' → (ev: SessionStateChangedEvent) => void
   *   - 'session:removed'  → ({ id }) => void
   *   - 'audit:appended'   → (entry) => void
   *   - 'audit:tamper'     → (result) => void
   *   - 'relay:state'      → (state) => void
   * Cast `listener` to the precise signature you need; the runtime
   * payload is documented per event in src/<module>.ts.
   */
  on(event: string, listener: (...args: unknown[]) => void): this;
  /** Idempotent shutdown. Reverses every side effect registered at boot. */
  dispose(): Promise<void>;
  /** Snapshot of which components are running (for `status` command). */
  readonly components: Readonly<DaemonComponents>;
}

/** Sub-component handles exposed on {@link DaemonHandle.components}. */
export interface DaemonComponents {
  readonly hookServer: HookServer;
  readonly discovery: SessionDiscovery;
  readonly sessionManager: SessionManager;
  readonly relayClient: RelayClient;
  readonly lanServer: LanServer;
  readonly policyEngine: PolicyEngine;
  readonly auditWriter: AuditWriter;
  readonly pairing: PairingManager;
  readonly opencode: OpencodeClient;
  readonly opencodeBridge?: OpenCodeBridge;
  /** Live peer map (peer_id → pubkey), used by the hook-server. */
  readonly peers: Map<string, PersistedPeer>;
}

/**
 * Best-effort LAN IPv4 address used as the default Relay host when the
 * user did not pass --url. Falls back to 127.0.0.1 when nothing else is
 * found (e.g. machine with only loopback up).
 */
function lanIp(): string {
  const nets = networkInterfaces();
  for (const addrs of Object.values(nets)) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return '127.0.0.1';
}

/**
 * Read the persisted paired peers from keys/peers/*.json. Returns an
 * empty array when none (or the dir is missing).
 */
async function pairStatusPeers(configDir: string): Promise<PersistedPeer[]> {
  const dir = join(configDir, 'keys', 'peers');
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const out: PersistedPeer[] = [];
  for (const f of files.filter((x) => x.endsWith('.json'))) {
    try {
      const raw = await readFile(join(dir, f), 'utf8');
      const peer = JSON.parse(raw) as PersistedPeer;
      if (peer.peer_id) out.push(peer);
    } catch {
      // skip unreadable peer files
    }
  }
  return out;
}

/** Build the in-memory peer map for the hook-server's signature checks. */
function buildPeerMap(peers: readonly PersistedPeer[]): Map<string, PersistedPeer> {
  const m = new Map<string, PersistedPeer>();
  for (const p of peers) m.set(p.peer_id, p);
  return m;
}

/**
 * Boot the AgentWatch daemon. v0.2 β returns a handle whose components
 * are live and the full data plane (policy + audit + Companion roundtrip)
 * is wired together.
 */
export function createDaemon(opts: DaemonOptions = {}): DaemonHandle {
  const bus = new EventEmitter({ captureRejections: true });

  const configDir = opts.configDir ?? join(homedir(), '.agentwatch');
  const peerId = opts.peerId ?? 'daemon-unpaired-v0.1α';

  // ---- Persistent state ----
  const auditWriter = new AuditWriter({ configDir });
  const policyEngine = new PolicyEngine({ configDir, audit: auditWriter });
  const pairing = new PairingManager({ configDir, daemonPeerId: peerId });
  const sessionManager = new SessionManager({ configDir });

  // ---- Peer map (async-loaded; updated as pairs come and go) ----
  const peers = new Map<string, PersistedPeer>();

  // ---- Discovery (real poll loop; scans each adapter's session dir) ----
  const discovery = new SessionDiscovery({
    configDir,
    pollIntervalMs: 5000,
    emit: (session, kind) => {
      if (kind === 'discovered') {
        sessionManager.upsert(session);
      } else if (kind === 'removed') {
        // session-manager.upsert is idempotent; we use state=TERMINATED
        // for removed and let the 5-min prune handle the rest.
        const rec = sessionManager.get(session.id);
        if (rec) sessionManager.transition(session.id, 'terminated', 'removed');
      } else {
        // 'updated' — re-upsert with new metadata.
        sessionManager.upsert(session);
      }
    },
  });

  // ---- Relay client (async-loaded peers) ----
  const relayClient = new RelayClient({
    url: opts.relayUrl,
    configDir,
    peerId,
  });

  // ---- Local TCP / mDNS broadcaster (opt-out for tests) ----
  const lanServer = new LanServer({ configDir, peerId });
  if (!opts.disableLan) {
    void lanServer.start().catch((err) => {
      // eslint-disable-next-line no-console
      console.warn(`[agentwatch] lan-server start failed: ${(err as Error).message}`);
    });
  }

  // ---- opencode RPC bridge ----
  const opencode = new OpencodeClient({ baseUrl: opts.opencodeUrl });
  const opencodeBridge = new OpenCodeBridge({
    opencode,
    relay: relayClient,
  });
  opencodeBridge.start();

  // ---- Hook server ----
  // We declare a forward-reference `awaitCompanion` that is wired up
  // once peers are loaded (so the relay frame is addressed to the
  // correct companion peer id). Until then, the hook server routes
  // policy decisions to the local engine and skips the roundtrip.
  const hookServer = new HookServer({
    host: opts.hookHost ?? '127.0.0.1',
    port: opts.hookPort ?? 0,
    configDir,
    policyEngine,
    auditWriter,
    sessionManager,
    peers,
    ...(opts.companionTimeoutMs !== undefined
      ? { companionTimeoutMs: opts.companionTimeoutMs }
      : {}),
    ...(opts.relayUrl !== undefined
      ? {
          awaitCompanion: async (req, timeoutMs) => {
            // Pick the first known companion; multi-Companion targeting
            // arrives in v0.3 once the relay supports fan-out.
            const target = [...peers.values()][0];
            if (target === undefined) return null;
            return new Promise((resolve) => {
              const timer = setTimeout(() => {
                relayClient.off('message', listener);
                resolve(null);
              }, timeoutMs);
              const listener = (payload: unknown): void => {
                const p = payload as { body?: unknown };
                const msg = p?.body as
                  | {
                      kind?: string;
                      request_id?: string;
                      decision?: 'allow' | 'deny' | 'always_allow';
                      sig?: string;
                      device_id?: string;
                      note?: string;
                      nonce?: string;
                      ts?: number;
                    }
                  | null;
                if (
                  msg?.kind === 'approval_response' &&
                  msg.request_id === req.request_id
                ) {
                  clearTimeout(timer);
                  relayClient.off('message', listener);
                  if (
                    msg.decision === undefined ||
                    msg.sig === undefined ||
                    msg.device_id === undefined ||
                    msg.nonce === undefined ||
                    msg.ts === undefined
                  ) {
                    resolve(null);
                    return;
                  }
                  resolve({
                    decision: msg.decision,
                    sig: msg.sig,
                    device_id: msg.device_id,
                    ...(msg.note !== undefined ? { note: msg.note } : {}),
                    nonce: msg.nonce,
                    ts: msg.ts,
                  });
                }
              };
              relayClient.on('message', listener);
              // Push the request frame to the companion.
              relayClient.sendFrame(target.peer_id, {
                kind: 'approval_request',
                request_id: req.request_id,
                tool: req.tool,
                args: req.args,
                preview: req.preview,
                risk: req.risk,
                queued_at: req.queued_at,
              });
            });
          },
        }
      : {}),
    pairQrProvider: async () => {
      const relayUrl = opts.relayUrl ?? `ws://${lanIp()}:8787`;
      const init = pairing.initiate(relayUrl);
      return {
        qrPayload: init.qrPayload,
        sas: init.sas,
        relay: init.qrJson.relay,
        daemon_peer_id: init.qrJson.daemon_peer_id,
      };
    },
    pairStatusProvider: async () => {
      const list = await pairStatusPeers(configDir);
      if (list.length > 0) {
        const first = list[0]!;
        return {
          paired: true,
          peer_id: first.peer_id,
          paired_at: first.paired_at,
        };
      }
      return { paired: false };
    },
  });

  // ---- Wire events ----
  auditWriter.on('appended', (entry) => bus.emit('audit:appended', entry));
  policyEngine.on('decision', (pd) =>
    bus.emit('policy:decision', pd),
  );
  relayClient.on('state', (state) => bus.emit('relay:state', state));
  sessionManager.on('session:added', (rec) => bus.emit('session:added', rec));
  sessionManager.on('session:state-changed', (ev) =>
    bus.emit('session:state-changed', ev),
  );
  sessionManager.on('session:removed', (e) => bus.emit('session:removed', e));

  // The hook server is the destination of all /permission flows.
  hookServer.on('permission', (ev) => bus.emit('permission', ev));

  // ---- Peer bookkeeping ----
  async function refreshPeers(): Promise<void> {
    const list = await pairStatusPeers(configDir);
    peers.clear();
    for (const p of list) peers.set(p.peer_id, p);
  }
  void refreshPeers().catch((err: unknown) => {
    // eslint-disable-next-line no-console
    console.warn(`[agentwatch] refreshPeers: ${(err as Error).message}`);
  });

  // When a new peer is persisted (via confirm()), refresh the map.
  pairing.on('peer:paired', (peer: PersistedPeer) => {
    peers.set(peer.peer_id, peer);
    bus.emit('peer:paired', peer);
  });

  // ---- Pair confirm roundtrip over the relay ----
  const handlePairConfirm = async (payload: unknown): Promise<void> => {
    const body = payload as { body?: unknown; from?: string };
    const msg = body?.body as { kind?: string } | null;
    if (!msg || msg.kind !== 'pair_confirm') return;
    try {
      const peer = await pairing.confirm(msg as unknown as PairConfirmPayload);
      // eslint-disable-next-line no-console
      console.log(
        `[agentwatch] paired with ${peer.peer_id} (${peer.pub_ed25519.slice(0, 8)}…)`,
      );
      relayClient.sendFrame(body.from ?? peer.peer_id, {
        kind: 'pair_confirm_ack',
        ok: true,
        peer_id: peer.peer_id,
        paired_at: peer.paired_at,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(
        `[agentwatch] pair_confirm rejected: ${(err as Error).message}`,
      );
      relayClient.sendFrame(body.from ?? '', {
        kind: 'pair_confirm_ack',
        ok: false,
        error: (err as Error).message,
      });
    }
  };
  relayClient.on('message', handlePairConfirm);

  // ---- Discovery loop ----
  if (!opts.disableDiscovery) {
    discovery.start();
  }

  // ---- Panic shortcut (RFC 001 §5.2 — terminate every session < 3s) ----
  // Exposed via handle.panic() so the CLI can wire it later.
  let disposed = false;
  const components: DaemonComponents = {
    auditWriter,
    policyEngine,
    pairing,
    sessionManager,
    discovery,
    hookServer,
    relayClient,
    lanServer,
    opencode,
    opencodeBridge,
    peers,
  };

  const handle: DaemonHandle = {
    components,

    on(event: string, listener: (...args: unknown[]) => void): DaemonHandle {
      bus.on(event, listener);
      return handle;
    },

    async dispose(): Promise<void> {
      if (disposed) return;
      disposed = true;
      // Order matters: stop accepting work first, then drain queues, then
      // flush audit. Each component's dispose() is idempotent.
      opencodeBridge.dispose();
      relayClient.off('message', handlePairConfirm);
      await discovery.dispose();
      await lanServer.dispose();
      await relayClient.dispose();
      await hookServer.dispose();
      await sessionManager.dispose();
      policyEngine.dispose();
      await pairing.dispose();
      await auditWriter.dispose();
      bus.removeAllListeners();
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _unused = (peerId: string, cfg: string): void => undefined;
  // Fire the ready event on the next tick so consumers can subscribe first.
  setImmediate(() => bus.emit('ready'));
  return handle;
}

/** Re-export key protocol types for consumers of the package entry point. */
export type {
  WssMessage,
  WssMessageType,
  MessageBody,
  ApprovalRequestBody,
  ApprovalResponseBody,
  DecisionValue,
  RiskTier,
  PeerHello,
  PersistedPeer,
} from './shared/protocol.js';
export { PROTOCOL_VERSION } from './shared/protocol.js';

/**
 * Options for {@link startDaemon}. v0.2 β simplified — we just need
 * a way to know which relay to dial and whether to fork.
 */
export interface StartDaemonOptions {
  readonly lan?: boolean;
  readonly relayUrl?: string;
  readonly foreground?: boolean;
  readonly hookPort?: number;
  readonly companionTimeoutMs?: number;
}

/**
 * Boot the daemon and stay running until SIGTERM. Writes the PID to
 * `~/.agentwatch/daemon.pid` and logs lifecycle to stdout.
 */
export async function startDaemon(opts: StartDaemonOptions = {}): Promise<void> {
  const configDir = join(homedir(), '.agentwatch');
  await mkdir(configDir, { recursive: true });

  // Stable peer identity (minted + persisted on first boot).
  const { loadOrCreatePeerId } = await import('./crypto/peer-id.js');
  const peerId = await loadOrCreatePeerId(configDir);

  const handle = createDaemon({
    configDir,
    relayUrl: opts.relayUrl,
    hookPort: opts.hookPort ?? 0,
    peerId,
    ...(opts.companionTimeoutMs !== undefined
      ? { companionTimeoutMs: opts.companionTimeoutMs }
      : {}),
    disableLan: opts.lan !== true,
  });

  // Dial the relay (if configured) so the Companion can reach the daemon.
  const relay = handle.components.relayClient;
  if (opts.relayUrl) {
    relay.connect().catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.warn(
        `[agentwatch] relay connection failed: ${(err as Error).message} (will keep retrying)`,
      );
    });
  }

  // Start the local hook server.
  const port = await handle.components.hookServer.listen();
  const pidFile = join(configDir, 'daemon.pid');
  await writeFile(pidFile, String(process.pid), 'utf8');

  // Register the opencode hook if opencode is installed. This wires
  // the AgentWatch approval plugin into ~/.opencode/plugins so every
  // risky tool run is gated behind remote approval.
  const { OpencodeAdapter, OPENCODE_DIR } = await import('./adapter/opencode.js');
  const opencodeAdapter = new OpencodeAdapter(homedir());
  const hookUrl = `http://127.0.0.1:${port}/permission`;
  try {
    await opencodeAdapter.registerHook(hookUrl);
    // eslint-disable-next-line no-console
    console.log(
      `[agentwatch] opencode hook installed → ${OPENCODE_DIR}/plugins/agentwatch.ts`,
    );
    // eslint-disable-next-line no-console
    console.log(`[agentwatch] opencode hook URL: ${hookUrl}`);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(
      `[agentwatch] could not install opencode hook: ${(err as Error).message}`,
    );
  }

  // Print a useful boot banner.
  // eslint-disable-next-line no-console
  console.log(`[agentwatch] v0.2 β daemon started`);
  // eslint-disable-next-line no-console
  console.log(`[agentwatch] hook server: http://127.0.0.1:${port}`);
  // eslint-disable-next-line no-console
  console.log(`[agentwatch] config: ${configDir}`);
  // eslint-disable-next-line no-console
  console.log(`[agentwatch] pid: ${process.pid}  (written to ${pidFile})`);
  if (opts.relayUrl) {
    // eslint-disable-next-line no-console
    console.log(`[agentwatch] relay: ${opts.relayUrl}`);
  } else {
    // eslint-disable-next-line no-console
    console.log(
      `[agentwatch] relay: (not connected — Companion link is LAN-only in v0.2 β)`,
    );
  }
  // eslint-disable-next-line no-console
  console.log(`[agentwatch] listening for Coding Agent hooks...`);
  // eslint-disable-next-line no-console
  console.log(
    `[agentwatch] try: curl -X POST http://127.0.0.1:${port}/simulate -H 'content-type: application/json' -d '{"command":"npm install","tool":"Bash"}'`,
  );

  // Wire SIGTERM / SIGINT for graceful shutdown.
  const shutdown = async (signal: string): Promise<void> => {
    // eslint-disable-next-line no-console
    console.log(`\n[agentwatch] received ${signal}, shutting down...`);
    await handle.dispose();
    // best-effort: remove pid file
    const fs = await import('node:fs/promises');
    await fs.unlink(pidFile).catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  // SIGUSR1 = panic trigger from `agentwatch panic`. We do NOT exit;
  // we just kill every live session and record an audit entry, then
  // continue running so the operator can inspect state.
  process.on('SIGUSR1', () => {
    // eslint-disable-next-line no-console
    console.log('[agentwatch] PANIC triggered (SIGUSR1)');
    void (async () => {
      try {
        const killed = await handle.components.sessionManager.panicAll('SIGUSR1');
        if (handle.components.auditWriter) {
          await handle.components.auditWriter.append({
            ts: Date.now(),
            session: 'system',
            type: 'panic',
            fields: { killed_sessions: killed, reason: 'SIGUSR1' },
          });
        }
        // eslint-disable-next-line no-console
        console.log(`[agentwatch] PANIC complete — killed ${killed} session(s)`);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`[agentwatch] PANIC failed: ${(err as Error).message}`);
      }
    })();
  });

  // Park forever; the event loop keeps the process alive.
  await new Promise(() => undefined);
}

// Suppress "unused import" for AdapterId / DiscoveredSession in this file —
// they're re-exported for downstream consumers.
export { AdapterId, type DiscoveredSession } from './adapter/base.js';
