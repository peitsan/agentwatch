// AgentWatch daemon — v0.2 β — opencode ↔ Companion bridge.
//
// The daemon sits between `opencode serve` (local HTTP/SSE) and the
// Companion (remote over the relay's wss). It provides two directions:
//
//   app → opencode   (RPC):  Companion sends a `rpc_request` frame; the
//                            bridge dispatches it to the opencode HTTP API
//                            and replies with `rpc_response`.
//   opencode → app   (push): the bridge subscribes to opencode's SSE
//                            `/event` stream and forwards matching events
//                            to every Companion that has opted in via
//                            `opencode.subscribe_events`.
//
// The Companion identity comes from the `from` field of each inbound
// frame — no pre-configured peer id needed, and it works for multiple
// devices.

import { EventEmitter } from 'node:events';

import { OpencodeClient, type OpencodeEvent } from './opencode-client.js';
import type { RelayClient } from '../relay/relay-client.js';
import { handleRpcFrame } from '../rpc/opencode-rpc.js';

export interface OpenCodeBridgeOptions {
  readonly opencode: OpencodeClient;
  readonly relay: RelayClient;
  /** Allowed opencode event types to forward (default: forward everything). */
  readonly forwardTypes?: ReadonlySet<string>;
}

/**
 * Wires the relay's inbound rpc frames to the opencode API and forwards
 * opencode's SSE events to subscribed Companions. Idempotent dispose.
 */
export class OpenCodeBridge extends EventEmitter {
  private readonly opencode: OpencodeClient;
  private readonly relay: RelayClient;
  private readonly forwardTypes: ReadonlySet<string>;
  /** peerId → true; Companions that want opencode events pushed to them. */
  private readonly subscribers = new Map<string, boolean>();
  private unsubscribeSse: (() => void) | null = null;
  private disposed = false;

  constructor(opts: OpenCodeBridgeOptions) {
    super();
    this.opencode = opts.opencode;
    this.relay = opts.relay;
    this.forwardTypes = opts.forwardTypes ?? new Set();
  }

  /**
   * Start listening. Attaches a relay 'message' handler and opens the
   * opencode SSE stream. Returns this (chainable).
   */
  start(): this {
    this.relay.on('message', this.onRelayMessage);
    this.openSse();
    return this;
  }

  /** Subscribed Companion count (for `status`). */
  subscriberCount(): number {
    return this.subscribers.size;
  }

  /** Subscription snapshot (peer ids), for `status` / tests. */
  subscribedPeers(): string[] {
    return [...this.subscribers.keys()];
  }

  private onRelayMessage = (payload: unknown): void => {
    const p = payload as { from?: string; body?: unknown };
    const from = p?.from;
    const body = p?.body;
    if (typeof from !== 'string' || from.length === 0) return;
    const req = body as { kind?: string; call_id?: string; method?: string } | undefined;
    if (req?.kind === 'rpc_request' && typeof req.call_id === 'string') {
      // Subscription control plane lives in the bridge (it owns the
      // subscriber set); everything else goes to the opencode dispatcher.
      if (req.method === 'opencode.subscribe_events') {
        this.subscribers.set(from, true);
        this.relay.sendFrame(from, { kind: 'rpc_response', call_id: req.call_id, ok: true, result: { subscribed: true } });
        return;
      }
      if (req.method === 'opencode.unsubscribe_events') {
        this.subscribers.delete(from);
        this.relay.sendFrame(from, { kind: 'rpc_response', call_id: req.call_id, ok: true, result: { subscribed: false } });
        return;
      }
    }
    // Route inbound RPC frames to the opencode dispatcher.
    void handleRpcFrame(
      {
        opencode: this.opencode,
        relay: this.relay,
        companionPeerId: from,
      },
      from,
      body,
    );
  };

  private openSse(): void {
    if (this.disposed) return;
    this.unsubscribeSse = this.opencode.subscribeEvents(
      (event) => this.onOpencodeEvent(event),
      () => this.emit('sse-close'),
    );
  }

  private onOpencodeEvent(event: OpencodeEvent): void {
    if (this.forwardTypes.size > 0 && !this.forwardTypes.has(event.type)) {
      return;
    }
    for (const peerId of this.subscribers.keys()) {
      this.relay.sendFrame(peerId, {
        kind: 'opencode_event',
        event,
      });
    }
  }

  /** Reconnect the SSE stream (called when the daemon regains relay). */
  reconnectSse(): void {
    this.unsubscribeSse?.();
    this.openSse();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.relay.off('message', this.onRelayMessage);
    this.unsubscribeSse?.();
    this.subscribers.clear();
    this.removeAllListeners();
  }
}
