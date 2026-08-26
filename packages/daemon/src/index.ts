// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5
// Top-level daemon factory. Wires together the per-component singletons
// (hook-server, discovery, session-manager, relay-client, policy-engine,
// audit-writer) and exposes them as a single DaemonHandle with a reversible
// dispose() so the process can shut down cleanly on SIGTERM.
//
// v0.1 α STATUS: this file is a structural placeholder. Each component is
// instantiated with a stub that throws on use, so the process can boot
// far enough to respond to `agentwatch status` / `agentwatch doctor`, but
// no real protocol work is performed. Real wiring lands in v0.2 β.

import { EventEmitter } from 'node:events';

import { AuditWriter } from './audit/audit-writer.js';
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
  };

  let disposed = false;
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
