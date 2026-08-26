// AgentWatch daemon — v0.2 β — see RFC 001 §5
// Top-level daemon factory. Wires together the per-component singletons
// (hook-server, discovery, session-manager, relay-client, policy-engine,
// audit-writer) and exposes them as a single DaemonHandle with a reversible
// dispose() so the process can shut down cleanly on SIGTERM.

import { EventEmitter } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { AuditWriter } from './audit/audit-writer.js';
import { OpencodeClient } from './opencode/opencode-client.js';
import { OpenCodeBridge } from './opencode/bridge.js';
import { PairingManager } from './crypto/pairing.js';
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
  const pairing = new PairingManager({ configDir });
  const sessionManager = new SessionManager({ configDir });
  const discovery = new SessionDiscovery({ configDir });
  const hookServer = new HookServer({
    host: opts.hookHost ?? '127.0.0.1',
    port: opts.hookPort ?? 0,
    configDir,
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
