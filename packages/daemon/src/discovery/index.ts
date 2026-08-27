// AgentWatch daemon — v0.2 β — see RFC 001 §5.1, §5.3
// Session discovery: poll each adapter's session dir and emit
// discovered/updated/removed events. Stops on dispose().
//
// v0.2 β: real implementation. Iterates every registered adapter and
// drains its `discover()` AsyncIterable into `DiscoveredSession` events.

import { EventEmitter } from 'node:events';
import { homedir } from 'node:os';

import { AdapterId, type DiscoveredSession } from '../adapter/base.js';
import { ClaudeCodeAdapter } from '../adapter/claude-code.js';
import { CodexAdapter } from '../adapter/codex.js';
import { GeminiCliAdapter } from '../adapter/gemini.js';
import { OpencodeAdapter } from '../adapter/opencode.js';

export interface SessionDiscoveryOptions {
  readonly configDir: string;
  readonly pollIntervalMs?: number;
  /** Override the homedir (tests). */
  readonly homeDir?: string;
  /** Optional callback the consumer wants to use instead of an EventEmitter. */
  readonly emit?: (session: DiscoveredSession, kind: 'discovered' | 'updated' | 'removed') => void;
  /** Restrict discovery to these adapter ids. Default: all four. */
  readonly adapters?: readonly AdapterId[];
}

export interface DiscoveredEvent {
  readonly session: DiscoveredSession;
  readonly kind: 'discovered' | 'updated' | 'removed';
}

/**
 * Polls every registered adapter for live sessions. Each adapter
 * exposes an `AsyncIterable<DiscoveredSession>`; the discovery loop
 * drains each one every `pollIntervalMs` and emits a `discovered`,
 * `updated`, or `removed` event so the session-manager can keep its
 * state in sync.
 */
export class SessionDiscovery extends EventEmitter {
  readonly configDir: string;
  private readonly pollIntervalMs: number;
  private readonly homeDir: string;
  private readonly emitFn: (
    session: DiscoveredSession,
    kind: 'discovered' | 'updated' | 'removed',
  ) => void;
  private readonly enabledAdapters: ReadonlySet<AdapterId>;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  /** Last-seen id → discoveredAt so we can detect removals. */
  private readonly seen = new Map<string, number>();
  /** In-flight poll lock to avoid overlapping ticks. */
  private polling = false;

  constructor(opts: SessionDiscoveryOptions) {
    super({ captureRejections: true });
    this.configDir = opts.configDir;
    this.pollIntervalMs = opts.pollIntervalMs ?? 5000;
    this.homeDir = opts.homeDir ?? homedir();
    this.emitFn = opts.emit ?? ((s, k) => this.emit('discovered', { session: s, kind: k } satisfies DiscoveredEvent));
    this.enabledAdapters = new Set(opts.adapters ?? [
      AdapterId.CLAUDE_CODE,
      AdapterId.CODEX,
      AdapterId.GEMINI_CLI,
      AdapterId.OPENCODE,
    ]);
  }

  /** Start polling. Idempotent. */
  start(): void {
    if (this.timer || this.stopped) return;
    // Kick off the first tick immediately so callers don't have to
    // wait `pollIntervalMs` for the first emission.
    void this.pollOnce();
    this.timer = setInterval(() => void this.pollOnce(), this.pollIntervalMs);
    this.timer.unref?.();
  }

  /** Emit the supported adapter ids (for `agentwatch status`). */
  adapters(): readonly AdapterId[] {
    return [...this.enabledAdapters];
  }

  /**
   * Run one polling pass. Drained adapters' sessions are compared
   * against the last-seen map; new ids emit `discovered`, existing
   * ids emit `updated` if their `discoveredAt` advanced, and ids
   * that disappeared since the last tick emit `removed`.
   *
   * Errors from a single adapter do not abort the whole tick — we
   * log and continue so a corrupt ~/.codex dir cannot take the loop
   * down.
   */
  protected async pollOnce(): Promise<void> {
    if (this.polling || this.stopped) return;
    this.polling = true;
    try {
      const current = new Set<string>();
      for (const adapter of this.adapterList()) {
        try {
          for await (const session of adapter.discover()) {
            current.add(session.id);
            if (!this.seen.has(session.id)) {
              this.seen.set(session.id, session.discoveredAt);
              this.emitFn(session, 'discovered');
            } else if (this.seen.get(session.id) !== session.discoveredAt) {
              this.seen.set(session.id, session.discoveredAt);
              this.emitFn(session, 'updated');
            }
          }
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn(`[discovery] ${adapter.id}: ${(err as Error).message}`);
        }
      }
      // Detect removals.
      for (const id of [...this.seen.keys()]) {
        if (!current.has(id)) {
          this.seen.delete(id);
          this.emitFn(
            {
              id,
              adapter: AdapterId.OPENCODE, // unknown on removal; consumer can ignore
              pid: 0,
              transcriptPath: '',
              cwd: '',
              label: '',
              discoveredAt: Date.now(),
            },
            'removed',
          );
        }
      }
    } finally {
      this.polling = false;
    }
  }

  /** List of adapter instances to poll this tick. */
  private adapterList(): Array<{
    id: AdapterId;
    discover(): AsyncIterable<DiscoveredSession>;
  }> {
    const out: Array<{
      id: AdapterId;
      discover(): AsyncIterable<DiscoveredSession>;
    }> = [];
    if (this.enabledAdapters.has(AdapterId.CLAUDE_CODE)) {
      const a = new ClaudeCodeAdapter(this.configDir);
      out.push({ id: a.id, discover: () => a.discover() });
    }
    if (this.enabledAdapters.has(AdapterId.CODEX)) {
      const a = new CodexAdapter(this.configDir);
      out.push({ id: a.id, discover: () => a.discover() });
    }
    if (this.enabledAdapters.has(AdapterId.GEMINI_CLI)) {
      const a = new GeminiCliAdapter(this.configDir);
      out.push({ id: a.id, discover: () => a.discover() });
    }
    if (this.enabledAdapters.has(AdapterId.OPENCODE)) {
      const a = new OpencodeAdapter(this.homeDir);
      out.push({ id: a.id, discover: () => a.discover() });
    }
    return out;
  }

  async dispose(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.seen.clear();
    this.removeAllListeners();
  }
}
