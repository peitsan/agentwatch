// AgentWatch daemon — v0.2 β — see RFC 001 §5.1, §6.2
// Single wss long-lived connection to the Relay; multiplexes all
// session/companion traffic on top (per RFC §4.4 envelopes).
//
// Wire protocol (see relay/src/ws-protocol.ts):
//   register:  { type:'register', peerId, kind:'daemon', publicKey, meta? }
//   frame:     { v:1, from, to, ts, blob, nonce? }
// Reconnect uses exponential backoff: 1s/2s/4s/8s/16s/32s/60s.
//
// The relay processes inbound messages concurrently and treats `register`
// as async, so this client waits for the register ack ({ok:true}) before
// reporting 'connected' — sending frames before the ack races the register
// and is refused with `unauthorized`.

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
 *   - 'message' ({frame, body}) — an inbound relay frame from a Companion,
 *                                 with the decoded base64url JSON blob body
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
    this.url = opts.url ? normalizeWsPath(opts.url) : undefined;
    this.configDir = opts.configDir;
    this.peerId = opts.peerId;
  }

  /** Snapshot of the current connection state (for `agentwatch status`). */
  getState(): RelayState {
    return this.state;
  }

  /** Open the wss connection. Resolves once the relay acks our register. */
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

      ws.on('message', (raw) => this.onMessage(raw));
      ws.on('close', () => this.onClose());
      ws.on('error', (err) => {
        this.setState({ lastError: err.message });
        if (this.state.status !== 'connected') {
          clearTimeout(timer);
          reject(err);
        }
      });

      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            type: 'register',
            peerId: this.peerId,
            kind: 'daemon',
            // v0.2 β placeholder — relay requires a non-empty public key.
            publicKey: 'daemon-v0.2-placeholder',
            meta: {
              deviceName: 'agentwatch-daemon',
              os: process.platform,
              appVersion: '0.2.0-beta',
            },
          }),
        );
        // Resolve when the relay acknowledges the register. `onMessage`
        // (attached above) already decodes frames; the ack is `{ok:true}`.
        const onAck = (raw: WebSocket.RawData): void => {
          let v: unknown;
          try {
            v = JSON.parse(raw.toString('utf8'));
          } catch {
            return;
          }
          if (typeof v === 'object' && v !== null && (v as { ok?: boolean }).ok === true) {
            clearTimeout(timer);
            ws.removeListener('message', onAck);
            this.setState({
              status: 'connected',
              attempt: 0,
              nextRetryMs: null,
              lastError: undefined,
            });
            resolve();
          }
        };
        ws.on('message', onAck);
      });
    });
  }

  /**
   * Send an envelope to a peer over the relay. `payload` is a base64url
   * JSON blob that the recipient decodes. Queues (in-memory) if offline
   * is left to the caller (v0.3 adds a TTL buffer).
   */
  sendFrame(to: string, body: unknown): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      // TODO(v0.3): enqueue in an in-memory buffer with a 10-minute TTL.
      this.setState({ lastError: 'send while disconnected' });
      return false;
    }
    const frame = {
      v: 1,
      from: this.peerId,
      to,
      ts: Date.now(),
      blob: Buffer.from(JSON.stringify(body), 'utf8').toString('base64url'),
    };
    this.ws.send(JSON.stringify(frame));
    return true;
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

    // Relay frame → decode the base64url JSON blob body.
    if (v['v'] === 1 && typeof v['blob'] === 'string') {
      const from = String(v['from'] ?? '');
      let body: unknown = null;
      try {
        body = JSON.parse(Buffer.from(v['blob'], 'base64url').toString('utf8'));
      } catch {
        body = { kind: 'unknown', raw: v['blob'] };
      }
      this.emit('message', {
        frame: { v: 1, from, to: String(v['to'] ?? ''), ts: Number(v['ts']) ?? Date.now(), blob: v['blob'] },
        body,
        from,
      });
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

/** Ensure the relay URL ends with `/ws` (the wss endpoint's mount path). */
function normalizeWsPath(url: string): string {
  const trimmed = url.replace(/\/+$/, '');
  return trimmed.endsWith('/ws') ? url : `${trimmed}/ws`;
}
