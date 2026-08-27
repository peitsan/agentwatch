// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5.2
// Session lifecycle: discovered → observer → controller → terminated.
// One state machine per session, owned by SessionManager.

import { EventEmitter } from 'node:events';
import treeKill from 'tree-kill';

import type { DiscoveredSession } from '../adapter/base.js';

/** Session lifecycle states (RFC 001 §5.2). */
export const SessionState = {
  DISCOVERED: 'discovered',
  OBSERVER: 'observer',
  CONTROLLER: 'controller',
  TERMINATED: 'terminated',
} as const;
export type SessionState = (typeof SessionState)[keyof typeof SessionState];

export interface SessionRecord {
  readonly id: string;
  readonly adapter: DiscoveredSession['adapter'];
  state: SessionState;
  pid: number;
  cwd: string;
  transcriptPath: string;
  label: string;
  readonly discoveredAt: number;
  updatedAt: number;
  /** Set when state === CONTROLLER; the controlling peer_id. */
  controllerPeerId?: string;
  /** ISO 8601 ms of last heartbeat from upstream. */
  lastHeartbeatAt?: number;
}

export interface SessionStateChangedEvent {
  readonly id: string;
  readonly from: SessionState;
  readonly to: SessionState;
  readonly reason?: string;
}

export interface SessionManagerOptions {
  readonly configDir: string;
}

/**
 * v0.1 α: structural placeholder. Real impl uses per-session state
 * machines with persistence to ~/.agentwatch/sessions/<id>/meta.json
 * and crash recovery (5s checkpoint, RFC 001 §9.2).
 */
export class SessionManager extends EventEmitter {
  private readonly configDir: string;
  private readonly sessions = new Map<string, SessionRecord>();
  private disposed = false;

  constructor(opts: SessionManagerOptions) {
    super({ captureRejections: true });
    this.configDir = opts.configDir;
  }

  /** Idempotent upsert from a `discovered` event. */
  upsert(session: DiscoveredSession): SessionRecord {
    const existing = this.sessions.get(session.id);
    if (existing) {
      existing.updatedAt = Date.now();
      return existing;
    }
    const rec: SessionRecord = {
      id: session.id,
      adapter: session.adapter,
      state: SessionState.DISCOVERED,
      pid: session.pid,
      cwd: session.cwd,
      transcriptPath: session.transcriptPath,
      label: session.label,
      discoveredAt: session.discoveredAt,
      updatedAt: session.discoveredAt,
      ...(session.tty ? {} : {}),
    };
    this.sessions.set(session.id, rec);
    this.emit('session:added', rec);
    return rec;
  }

  /** Transition a session to a new state, emitting `session:state-changed`. */
  transition(id: string, to: SessionState, reason?: string): SessionRecord {
    const rec = this.sessions.get(id);
    if (!rec) throw new Error(`session ${id} not found`);
    if (rec.state === to) return rec;
    const from = rec.state;
    rec.state = to;
    rec.updatedAt = Date.now();
    const ev: SessionStateChangedEvent = reason
      ? { id, from, to, reason }
      : { id, from, to };
    this.emit('session:state-changed', ev);
    if (to === SessionState.TERMINATED) {
      // Keep record for 5 minutes (panic lock window) then prune.
      setTimeout(() => {
        if (this.sessions.get(id)?.state === SessionState.TERMINATED) {
          this.sessions.delete(id);
          this.emit('session:removed', { id });
        }
      }, 5 * 60_000).unref();
    }
    return rec;
  }

  list(): readonly SessionRecord[] {
    return [...this.sessions.values()];
  }

  get(id: string): SessionRecord | null {
    return this.sessions.get(id) ?? null;
  }

  /**
   * RFC 001 §5.2 panic: terminate all live sessions within 3s.
   *
   * Sends SIGTERM to every known upstream PID, waits up to 2.5 s for
   * the process to exit, then escalates to SIGKILL. The state machine
   * transitions to TERMINATED regardless of whether the kill
   * succeeded — a panic that left a Coding Agent alive is worse than
   * one that recorded a clean termination.
   */
  async panicAll(reason: string): Promise<number> {
    let count = 0;
    const targets: Array<{ id: string; pid: number }> = [];
    for (const rec of this.sessions.values()) {
      if (rec.state === SessionState.TERMINATED) continue;
      this.transition(rec.id, SessionState.TERMINATED, reason);
      count += 1;
      if (rec.pid > 0) targets.push({ id: rec.id, pid: rec.pid });
    }
    if (targets.length === 0) return count;

    // Best-effort kill — fire-and-await, then escalate. We never let
    // a single unresponsive PID block the others. (tree-kill also
    // kills descendants so agent helper processes die too.)
    await Promise.all(
      targets.map(
        ({ id, pid }) =>
          new Promise<void>((resolve) => {
            const killTimer = setTimeout(() => {
              try {
                treeKill(pid, 'SIGKILL');
              } catch {
                /* ignore */
              }
              this.emit('panic:timeout', { id, pid });
              resolve();
            }, 2500);
            try {
              treeKill(pid, 'SIGTERM', (err: Error | undefined) => {
                if (err) {
                  try {
                    process.kill(pid, 'SIGKILL');
                  } catch {
                    /* ignore */
                  }
                }
                clearTimeout(killTimer);
                resolve();
              });
            } catch {
              clearTimeout(killTimer);
              resolve();
            }
          }),
      ),
    );
    return count;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.sessions.clear();
    this.removeAllListeners();
  }
}
