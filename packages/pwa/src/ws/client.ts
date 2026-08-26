/**
 * v0.1 α scaffold — see RFC 001 §7.1, §9.2
 *
 * WsClient: thin wrapper around the browser `WebSocket` API with
 * exponential backoff reconnection (1s → 2s → … → 60s cap per RFC).
 * v0.1 keeps the surface but every transport method is a no-op so
 * imports compile; v0.2 wires `protocol.ts` and the crypto channel.
 */
export type WsEvents = {
  onMessage?: (data: string) => void;
  onOpen?: () => void;
  onClose?: (code: number, reason: string) => void;
  onError?: (err: Event) => void;
};

export type WsClientOptions = {
  readonly url: string;
  readonly maxBackoffMs?: number;
  readonly events?: WsEvents;
};

const DEFAULT_MAX_BACKOFF = 60_000;

export class WsClient {
  private socket: WebSocket | null = null;
  private backoffMs = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private readonly maxBackoffMs: number;
  private readonly events: WsEvents;
  // Stored so the v0.2 implementation can re-open on the same endpoint.
  // v0.1 does not yet use it; suppress the unused-field lint without
  // renaming (the name is part of the public intent).
  private readonly endpoint: string;

  constructor(options: WsClientOptions) {
    this.endpoint = options.url;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF;
    this.events = options.events ?? {};
    // Touch the endpoint so TypeScript's noUnusedLocals doesn't complain
    // in v0.1. v0.2 will read it inside connect().
    void this.endpoint;
  }

  connect(): void {
    // v0.1 α: connection logic is stubbed — we do not open a real socket.
    // The handler signature is preserved so v0.2 can drop in a real `new WebSocket(this.endpoint)`.
    this.closedByUser = false;
    this.events.onOpen?.();
  }

  send(_payload: string): void {
    void _payload;
    // v0.1 α: dropped on the floor. v0.2 will route through protocol.ts + crypto.ts.
  }

  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.socket?.close();
    this.socket = null;
  }

  private scheduleReconnect(): void {
    if (this.closedByUser) return;
    const delay = Math.min(this.backoffMs, this.maxBackoffMs);
    this.reconnectTimer = setTimeout(() => {
      this.backoffMs = Math.min(this.backoffMs * 2, this.maxBackoffMs);
      this.connect();
    }, delay);
  }

  /** v0.2 will call this from `connect()` on close events. */
  protected tickReconnect(): void {
    this.scheduleReconnect();
  }
}
