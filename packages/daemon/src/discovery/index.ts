// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5.1, §5.3
// Session discovery: poll ~/.claude, ~/.codex, ~/.gemini, ~/.opencode for
// running Coding Agent sessions; emit `discovered` events. Stops on dispose().

import { EventEmitter } from 'node:events';

import { AdapterId } from '../adapter/base.js';
import type { DiscoveredSession } from '../adapter/base.js';

export interface SessionDiscoveryOptions {
  readonly configDir: string;
  readonly pollIntervalMs?: number;
}

export interface DiscoveredEvent {
  readonly session: DiscoveredSession;
  readonly kind: 'discovered' | 'updated' | 'removed';
}

/**
 * v0.1 α: structural placeholder. Real discovery is per-adapter and
 * relies on each Coding Agent's session index (Claude: projects/
 * <encoded-cwd>/sessions-index.json; Codex: sessions/<date>/<id>.jsonl;
 * Gemini: Gemini's own index; opencode: plugin IPC).
 */
export class SessionDiscovery extends EventEmitter {
  readonly configDir: string;
  private readonly pollIntervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(opts: SessionDiscoveryOptions) {
    super({ captureRejections: true });
    this.configDir = opts.configDir;
    this.pollIntervalMs = opts.pollIntervalMs ?? 2000;
  }

  /** Start polling. Idempotent. */
  start(): void {
    if (this.timer || this.stopped) return;
    // TODO(v0.2): initial scan + setInterval(this.poll, this.pollIntervalMs)
    void AdapterId; // silence unused-import warning until v0.2 wires it
  }

  /** Emit the supported adapter ids (for `agentwatch status`). */
  adapters(): readonly AdapterId[] {
    return [
      AdapterId.CLAUDE_CODE,
      AdapterId.CODEX,
      AdapterId.GEMINI_CLI,
      AdapterId.OPENCODE,
    ];
  }

  /** Internal: called by the polling loop. v0.1 α never emits. */
  protected poll(): void {
    // TODO(v0.2): for each adapter, iterate discover() and emit('discovered', { session, kind: ... })
  }

  async dispose(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.removeAllListeners();
  }
}
