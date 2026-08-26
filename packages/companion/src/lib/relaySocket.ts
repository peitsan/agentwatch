// Thin WebSocket client that mirrors the relay protocol from packages/pwa.
// Exposes `connect(url, peerId, publicKey, kind)` and an `onMessage` hook.
//
// The relay processes inbound messages concurrently and treats `register`
// as async, so this client waits for the register ack (`{ok:true}`) before
// reporting `open` — sending frames before the ack can race the register
// and be refused with `unauthorized`.

export type Kind = 'daemon' | 'companion'

type WireMessage =
  | { type: 'register'; peerId: string; kind: Kind; publicKey: string }
  | { v: 1; from: string; to: string; ts: number; blob: string; nonce?: string }
  | { type: string; [k: string]: unknown }

export type WireHandler = (msg: WireMessage) => void

export class RelaySocket {
  private ws: WebSocket | null = null
  private url = ''
  private reconnectAttempt = 0
  private stopped = false
  private registered = false
  private onMsg: WireHandler[] = []
  private onState: (s: 'connecting' | 'open' | 'closed' | 'error') => void = () => {}

  constructor(
    private readonly peerId: string,
    private readonly publicKey: string,
    private readonly kind: Kind,
  ) {}

  /** Register a message handler (multiple handlers are supported). */
  onMessage(h: WireHandler) {
    this.onMsg.push(h)
  }

  onStateChange(h: (s: 'connecting' | 'open' | 'closed' | 'error') => void) {
    this.onState = h
  }

  connect(url: string) {
    this.url = url
    this.stopped = false
    this.registered = false
    this.openSocket()
  }

  send(msg: WireMessage) {
    if (!this.registered || this.ws?.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }

  /** Whether a frame can be sent right now (registered + socket open). */
  get isReady(): boolean {
    return this.registered && this.ws?.readyState === WebSocket.OPEN
  }

  /** Unique peer id this socket registers as. */
  get peerIdValue(): string {
    return this.peerId
  }

  close() {
    this.stopped = true
    this.registered = false
    this.onMsg = []
    this.ws?.close(1000, 'client close')
    this.ws = null
  }

  private openSocket() {
    this.onState(this.registered ? 'open' : 'connecting')
    const ws = new WebSocket(this.url)
    this.ws = ws
    ws.onopen = () => {
      this.reconnectAttempt = 0
      ws.send(
        JSON.stringify({
          type: 'register',
          peerId: this.peerId,
          kind: this.kind,
          publicKey: this.publicKey,
        }),
      )
    }
    ws.onmessage = (ev) => {
      let msg: WireMessage
      try {
        msg = JSON.parse(ev.data) as WireMessage
      } catch {
        return
      }
      // Wait for the register ack before flipping to `open`.
      if ('ok' in msg && (msg as { ok?: unknown }).ok === true && !this.registered) {
        this.registered = true
        this.onState('open')
        return
      }
      if (this.registered) {
        for (const h of this.onMsg) {
          try {
            h(msg)
          } catch {
            // A misbehaving handler must not break delivery to the rest.
          }
        }
      }
    }
    ws.onerror = () => {
      if (!this.registered) this.onState('error')
    }
    ws.onclose = () => {
      const wasRegistered = this.registered
      this.registered = false
      this.onState(wasRegistered ? 'closed' : 'error')
      if (this.stopped) return
      this.reconnectAttempt += 1
      const delay = Math.min(30_000, 1000 * Math.pow(2, this.reconnectAttempt - 1))
      setTimeout(() => this.openSocket(), delay)
    }
  }
}