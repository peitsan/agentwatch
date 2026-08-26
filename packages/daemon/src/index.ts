// AgentWatch daemon — v0.2 β — see RFC 001 §5
// Top-level daemon factory. Wires together the per-component singletons
// (hook-server, discovery, session-manager, relay-client, policy-engine,
// audit-writer) and exposes them as a single DaemonHandle with a reversible
// dispose() so the process can shut down cleanly on SIGTERM.

import { EventEmitter } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';

import { AuditWriter } from './audit/audit-writer.js';
import { OpencodeClient } from './opencode/opencode-client.js';
import { OpenCodeBridge } from './opencode/bridge.js';
import { PairingManager } from './crypto/pairing.js';
import type { PairConfirmPayload } from './crypto/pairing.js';
import { PolicyEngine } from './policy/policy-engine.js';
import { SessionDiscovery } from './discovery/index.js';
import { SessionManager } from './sessions/session-manager.js';
import { HookServer } from './hooks/hook-server.js';
import { LanServer } from './lan/lan-server.js';
import { RelayClient } from './relay/relay-client.js';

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
async function pairStatusPeers(configDir: string): Promise<Array<{ peer_id: string; paired_at: number }>> {
  const { readdir, readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const dir = join(configDir, 'keys', 'peers');
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const out: Array<{ peer_id: string; paired_at: number }> = [];
  for (const f of files.filter((x) => x.endsWith('.json'))) {
    try {
      const raw = await readFile(join(dir, f), 'utf8');
      const peer = JSON.parse(raw) as { peer_id?: string; paired_at?: number };
      if (peer.peer_id) out.push({ peer_id: peer.peer_id, paired_at: peer.paired_at ?? Date.now() });
    } catch {
      // skip unreadable peer files
    }
  }
  return out;
}

/**
 * Boot the AgentWatch daemon. v0.1 α returns a handle whose components
 * are live but inert; {@link DaemonHandle.dispose} always succeeds.
 */
export function createDaemon(opts: DaemonOptions = {}): DaemonHandle {
  const bus = new EventEmitter({ captureRejections: true });

  // TODO(v0.2): resolve configDir via os.homedir + .agentwatch if not provided
  // TODO(v0.2): load ~/.agentwatch/config.json before constructing components
  // TODO(v0.2): mint + persist a stable peerId on first boot.
  const configDir = opts.configDir ?? '.agentwatch';
  const peerId = opts.peerId ?? 'daemon-unpaired-v0.1α';

  const auditWriter = new AuditWriter({ configDir });
  const policyEngine = new PolicyEngine({ configDir });
  const pairing = new PairingManager({ configDir, daemonPeerId: peerId });
  const sessionManager = new SessionManager({ configDir });
  const discovery = new SessionDiscovery({ configDir });
  const hookServer = new HookServer({
    host: opts.hookHost ?? '127.0.0.1',
    port: opts.hookPort ?? 0,
    configDir,
    pairQrProvider: async () => {
      // Fresh pair payload each call (initiate() is re-runnable).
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
      // First persisted peer (if any) tells the webui the phone is bound.
      try {
        const peers = await pairStatusPeers(opts.configDir ?? '.agentwatch');
        if (peers.length > 0) {
          const first = peers[0]!;
          return { paired: true, peer_id: first.peer_id, paired_at: first.paired_at };
        }
      } catch {
        // fall through
      }
      return { paired: false };
    },
  });
  const relayClient = new RelayClient({
    url: opts.relayUrl,
    configDir,
    peerId,
  });
  const lanServer = new LanServer({ configDir, peerId });
  const opencode = new OpencodeClient({ baseUrl: opts.opencodeUrl });
  const opencodeBridge = new OpenCodeBridge({
    opencode,
    relay: relayClient,
  });

  // Wire cross-component events here. Each .on() must have a matching
  // .off() in dispose() (the components themselves own the wiring).
  // TODO(v0.2):
  //   discovery.on('discovered', sessionManager.upsert)
  //   hookServer.on('permission',  policyEngine.evaluate)
  //   policyEngine.on('decision',  sessionManager.recordDecision)
  //   relayClient.on('message',    sessionManager.handleCompanionMessage)
  //   sessionManager.on('terminated', auditWriter.append)
  //   auditWriter.on('tamper',     bus.emit.bind(bus, 'audit:tamper'))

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
  };

  let disposed = false;
  // Wire the opencode bridge to the relay's inbound frames + opencode's
  // SSE stream. Safe to start before the relay connects — it just
  // registers listeners and lazily opens SSE.
  opencodeBridge.start();

  // Pairing confirmations from the Companion arrive as relay frames of
  // kind 'pair_confirm' addressed to this daemon. Verify + persist them.
  const handlePairConfirm = async (payload: unknown): Promise<void> => {
    const body = payload as { body?: unknown; from?: string };
    const msg = body?.body as { kind?: string } | null;
    if (!msg || msg.kind !== 'pair_confirm') return;
    try {
      const peer = await pairing.confirm(msg as unknown as PairConfirmPayload);
      // eslint-disable-next-line no-console
      console.log(`[agentwatch] paired with ${peer.peer_id} (${peer.pub_ed25519.slice(0, 8)}…)`);
      relayClient.sendFrame(body.from ?? peer.peer_id, {
        kind: 'pair_confirm_ack',
        ok: true,
        peer_id: peer.peer_id,
        paired_at: peer.paired_at,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[agentwatch] pair_confirm rejected: ${(err as Error).message}`);
      relayClient.sendFrame(body.from ?? '', {
        kind: 'pair_confirm_ack',
        ok: false,
        error: (err as Error).message,
      });
    }
  };
  relayClient.on('message', handlePairConfirm);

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
      await lanServer.dispose();
      await relayClient.dispose();
      await hookServer.dispose();
      await discovery.dispose();
      await sessionManager.dispose();
      policyEngine.dispose();
      await pairing.dispose();
      await auditWriter.dispose();
      bus.removeAllListeners();
    },
  };

  // TODO(v0.2): setImmediate(() => bus.emit('ready')) once async boot completes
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
  });

  // Dial the relay (if configured) so the Companion can reach the daemon.
  const relay = handle.components.relayClient;
  if (opts.relayUrl) {
    relay.connect().catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.warn(`[agentwatch] relay connection failed: ${(err as Error).message} (will keep retrying)`);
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
    console.log(`[agentwatch] opencode hook installed → ${OPENCODE_DIR}/plugins/agentwatch.ts`);
    // eslint-disable-next-line no-console
    console.log(`[agentwatch] opencode hook URL: ${hookUrl}`);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`[agentwatch] could not install opencode hook: ${(err as Error).message}`);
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
    console.log(`[agentwatch] relay: (not connected — Companion link is LAN-only in v0.2 β)`);
  }
  // eslint-disable-next-line no-console
  console.log(`[agentwatch] listening for Coding Agent hooks...`);
  // eslint-disable-next-line no-console
  console.log(`[agentwatch] try: curl -X POST http://127.0.0.1:${port}/simulate -H 'content-type: application/json' -d '{"command":"npm install","tool":"Bash"}'`);

  // Wire SIGTERM / SIGINT for graceful shutdown.
  const shutdown = async (signal: string) => {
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

  // Park forever; the event loop keeps the process alive.
  await new Promise(() => undefined);
}
