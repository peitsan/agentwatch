/**
 * v0.2 β — see RFC 001 §7.1, §9.2
 *
 * WsClient: thin wrapper around the browser `WebSocket` API with
 * exponential backoff reconnection (1s → 2s → … → 30s cap).
 *
 * v0.1 kept the surface but never opened a socket; v0.2 is the
 * transport the rest of the app drives through `store/session.ts`.
 *
 * Notes:
 *  - No third-party deps. We rely on the native `WebSocket` only.
 *  - `close(code, reason)` from the user side suppresses reconnect.
 *  - The reconnect schedule is 1s, 2s, 4s, 8s, 16s, 30s, 30s, … —
 *    RFC §9.2 says cap at 30s for v0.2 β; v1.0 may raise to 60s.
 *  - Events are `onOpen`, `onMessage`, `onClose`, `onError` matching
 *    the v0.1 surface so callers compiled against v0.1 still work.
 */
export type WsEvents = {
  readonly onMessage?: (data: string) => void;
  readonly onOpen?: () => void;
  readonly onClose?: (code: number, reason: string) => void;
  readonly onError?: (err: Event) => void;
};

export type WsClientOptions = {
  readonly url: string;
  /** Maximum backoff between reconnect attempts. Default: 30 000 ms. */
  readonly maxBackoffMs?: number;
  /** Initial backoff. Default: 1 000 ms (doubles each failure). */
  readonly initialBackoffMs?: number;
  readonly events?: WsEvents;
};

const DEFAULT_MAX_BACKOFF = 30_000;
const DEFAULT_INITIAL_BACKOFF = 1_000;

export class WsClient {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private backoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly initialBackoffMs: number;
  private readonly events: WsEvents;
  private readonly endpoint: string;

  constructor(options: WsClientOptions) {
    this.endpoint = options.url;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF;
    this.initialBackoffMs = options.initialBackoffMs ?? DEFAULT_INITIAL_BACKOFF;
    this.backoffMs = this.initialBackoffMs;
    this.events = options.events ?? {};
  }

  /**
   * Open a fresh WebSocket. If a previous socket is still open we close
   * it first. The caller is expected to invoke `connect` again after
   * a user-initiated `close()` to start over.
   */
  connect(): void {
    if (this.socket !== null) {
      // Already connecting or open; idempotent.
      if (
        this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING
      ) {
        return;
      }
      this.socket = null;
    }
    this.closedByUser = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.endpoint);
    } catch (err) {
      // `new WebSocket` throws synchronously on bad URLs. We treat it
      // as an error event so the consumer can surface it.
      this.events.onError?.(toErrorEvent(err));
      this.scheduleReconnect();
      return;
    }
    this.socket = ws;

    ws.addEventListener('open', () => {
      this.backoffMs = this.initialBackoffMs;
      this.events.onOpen?.();
    });

    ws.addEventListener('message', (ev: MessageEvent<string | ArrayBuffer | Blob>) => {
      const data = ev.data;
      if (typeof data === 'string') {
        this.events.onMessage?.(data);
        return;
      }
      if (data instanceof ArrayBuffer) {
        const text = new TextDecoder().decode(new Uint8Array(data));
        this.events.onMessage?.(text);
        return;
      }
      // Blob — fall through, the protocol layer deals in strings.
      void data;
    });

    ws.addEventListener('close', (ev: CloseEvent) => {
      this.socket = null;
      this.events.onClose?.(ev.code, ev.reason);
      if (!this.closedByUser) this.scheduleReconnect();
    });

    ws.addEventListener('error', (ev: Event) => {
      this.events.onError?.(ev);
      // `close` will fire right after — reconnect is scheduled there.
    });
  }

  /**
   * Send a text payload. Throws if the socket is not in OPEN state.
   * Callers (`store/session.ts`) buffer the message in IndexedDB first
   * and replay on reconnect, mirroring RFC §5.5 offline mode.
   */
  send(payload: string): void {
    const socket = this.socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      throw new Error(
        `WsClient.send: socket not open (readyState=${socket?.readyState ?? 'null'})`,
      );
    }
    socket.send(payload);
  }

  /**
   * Permanently close. Clears any pending reconnect timer.
   */
  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.socket?.close();
    this.socket = null;
  }

  /** True iff the underlying socket is currently OPEN. */
  isOpen(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  private scheduleReconnect(): void {
    if (this.closedByUser) return;
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(this.backoffMs, this.maxBackoffMs);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.backoffMs = Math.min(this.backoffMs * 2, this.maxBackoffMs);
      this.connect();
    }, delay);
  }
}

function toErrorEvent(err: unknown): Event {
  // `new WebSocket(url)` throws a `DOMException` ("SyntaxError" on
  // invalid URL, "SecurityError" on insecure ws:// from https page).
  // We forward the message via a synthetic ErrorEvent so consumers
  // can read `event.message` and log it uniformly.
  if (err instanceof Error) {
    return new ErrorEvent('error', { error: err, message: err.message });
  }
  return new ErrorEvent('error', {
    message: typeof err === 'string' ? err : 'WsClient: unknown error',
  });
}
