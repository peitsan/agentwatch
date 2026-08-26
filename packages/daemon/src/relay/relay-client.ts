// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5.1, §6.2
// Single wss long-lived connection to the Relay; multiplexes all
// session/companion traffic on top (per RFC §4.4 envelopes).
// Reconnect uses exponential backoff: 1s/2s/4s/8s/16s/32s/60s.
//
// v0.1 α STATUS: class shape and event surface are real; connect() throws.

import { EventEmitter } from 'node:events';

import type { WssMessage } from '../shared/protocol.js';

export interface RelayClientOptions {
  /** wss:// URL of the Relay. Omit for LAN-only mode. */
  readonly url?: string;
  readonly configDir: string;
  readonly peerId: string;
}

export interface RelayState {
  readonly status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'stopped';
  readonly attempt: number;
  readonly nextRetryMs: number | null;
  readonly lastError?: string;
}

const BACKOFF_SEQ_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000] as const;

/**
 * v0.1 α: typed stub. Real implementation uses `ws` library; reconnect
 * loop + envelope (de)serialisation lands in v0.2 β.
 */
export class RelayClient extends EventEmitter {
  readonly url: string | undefined;
  readonly configDir: string;
  readonly peerId: string;

  private state: RelayState = {
    status: 'disconnected',
    attempt: 0,
    nextRetryMs: null,
  };
  private stopped = false;

  constructor(opts: RelayClientOptions) {
    super({ captureRejections: true });
    this.url = opts.url;
    this.configDir = opts.configDir;
    this.peerId = opts.peerId;
  }

  /** Snapshot of the current connection state (for `agentwatch status`). */
  getState(): RelayState {
    return this.state;
  }

  /** Open the wss connection. Resolves once the first frame is exchanged. */
  async connect(): Promise<void> {
    if (!this.url) {
      // LAN-only mode: no relay connection required.
      return;
    }
    // TODO(v0.2): open WebSocket; on close, run backoff loop unless stopped.
    throw new Error('RelayClient.connect: not implemented in v0.1 α (see RFC 001 §6.2)');
  }

  /** Send an envelope; queues if not currently connected (replay on reconnect). */
  send(_envelope: WssMessage): void {
    if (this.state.status !== 'connected') {
      // TODO(v0.2): enqueue in an in-memory buffer with a 10-minute TTL.
      throw new Error('RelayClient.send: not implemented in v0.1 α (see RFC 001 §6.2)');
    }
    throw new Error('RelayClient.send: not implemented in v0.1 α');
  }

  /** Compute the backoff for the Nth reconnect attempt. */
  static backoffMs(attempt: number): number {
    if (attempt < 0) return BACKOFF_SEQ_MS[0]!;
    const idx = Math.min(attempt, BACKOFF_SEQ_MS.length - 1);
    return BACKOFF_SEQ_MS[idx]!;
  }

  /** Internal: state transition (lets tests poke). */
  protected setState(next: Partial<RelayState>): void {
    this.state = { ...this.state, ...next };
    this.emit('state', this.state);
  }

  async dispose(): Promise<void> {
    this.stopped = true;
    this.setState({ status: 'stopped', nextRetryMs: null });
    this.removeAllListeners();
  }
}
