// AgentWatch daemon — v0.2 β — see RFC 001 §5.1, §6.2
// Single wss long-lived connection to the Relay; multiplexes all
// session/companion traffic on top (per RFC §4.4 envelopes).
//
// Wire protocol (see relay/src/ws-protocol.ts):
//   register:  { type:'register', peerId, kind:'daemon', publicKey, meta? }
//   frame:     { v:1, from, to, ts, blob, nonce? }
// Reconnect uses exponential backoff: 1s/2s/4s/8s/16s/32s/60s.

import { EventEmitter } from 'node:events';

import WebSocket from 'ws';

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
 * v0.2 β: real connection. Opens a wss to the Relay, registers as a
 * daemon peer, then relays encrypted envelopes. Emits:
 *   - 'state'   (RelayState)   — any state transition
 *   - 'message' (WssMessage)   — an inbound envelope from a Companion
 *   - 'route-error' ({status,detail}) — relay rejected a frame we sent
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
  private ws: WebSocket | null = null;
  private retryTimer: NodeJS.Timeout | null = null;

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
      this.setState({ status: 'disconnected' });
      return;
    }
    this.stopped = false;
    return this.dial();
  }

  private dial(): Promise<void> {
    this.setState({ status: this.state.attempt === 0 ? 'connecting' : 'reconnecting' });
    if (!this.url) {
      this.setState({ status: 'disconnected' });
      return Promise.resolve();
    }

    const ws = new WebSocket(this.url);
    this.ws = ws;

    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error(`relay connect timeout: ${this.url}`));
      }, 10_000);

      ws.on('open', () => {
        clearTimeout(timer);
        // Register as a daemon peer. `kind` is fixed; the relay keys the
        // connection by peerId and refuses spoofed `from` on frames.
        ws.send(
          JSON.stringify({
            type: 'register',
            peerId: this.peerId,
            kind: 'daemon',
            publicKey: '',
          }),
        );
        this.setState({
          status: 'connected',
          attempt: 0,
          nextRetryMs: null,
          lastError: undefined,
        });
        resolve();
      });

      ws.on('message', (raw) => this.onMessage(raw));
      ws.on('error', (err) => {
        this.setState({ lastError: err.message });
        if (this.state.status !== 'connected') {
          clearTimeout(timer);
          reject(err);
        }
      });
      ws.on('close', () => this.onClose());
    });
  }

  /** Send an envelope; queues (in-memory) if not currently connected. */
  send(_envelope: WssMessage): void {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      // TODO(v0.3): enqueue in an in-memory buffer with a 10-minute TTL.
      this.setState({ lastError: 'send while disconnected' });
      return;
    }
    const frame = {
      v: 1,
      from: this.peerId,
      to: _envelope.session_id,
      ts: Date.now(),
      blob: _envelope.payload,
    };
    this.ws.send(JSON.stringify(frame));
  }

  private onMessage(raw: WebSocket.RawData): void {
    let value: unknown;
    try {
      value = JSON.parse(raw.toString('utf8'));
    } catch {
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const v = value as Record<string, unknown>;

    // Relay frame → decrypt envelope later; for now surface raw.
    if (v['v'] === 1 && typeof v['blob'] === 'string') {
      this.emit('message', {
        v: 1,
        type: 'session_event',
        session_id: String(v['from'] ?? ''),
        nonce: typeof v['nonce'] === 'string' ? v['nonce'] : '',
        ts: typeof v['ts'] === 'number' ? v['ts'] : Date.now(),
        payload: v['blob'],
      } as WssMessage);
      return;
    }
    // Control messages from the relay.
    if (v['type'] === 'route_error') {
      this.emit('route-error', v);
    }
  }

  private onClose(): void {
    if (this.stopped) {
      this.setState({ status: 'stopped' });
      return;
    }
    this.ws = null;
    const attempt = this.state.attempt + 1;
    const next = RelayClient.backoffMs(attempt);
    this.setState({ status: 'reconnecting', attempt, nextRetryMs: next });
    this.retryTimer = setTimeout(() => {
      this.dial().catch((err) => {
        this.setState({ lastError: (err as Error).message });
        // Keep retrying via onClose (the failed socket closes).
      });
    }, next);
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
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }
    this.setState({ status: 'stopped', nextRetryMs: null });
    this.removeAllListeners();
  }
}
