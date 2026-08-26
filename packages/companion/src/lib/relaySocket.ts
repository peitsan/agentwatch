// Thin WebSocket client that mirrors the relay protocol from packages/pwa.
// Exposes `connect(url, peerId, publicKey, kind)` and an `onMessage` hook.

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
  private onMsg: WireHandler = () => {}
  private onState: (s: 'connecting' | 'open' | 'closed' | 'error') => void = () => {}

  constructor(
    private readonly peerId: string,
    private readonly publicKey: string,
    private readonly kind: Kind,
  ) {}

  onMessage(h: WireHandler) {
    this.onMsg = h
  }

  onStateChange(h: (s: 'connecting' | 'open' | 'closed' | 'error') => void) {
    this.onState = h
  }

  connect(url: string) {
    this.url = url
    this.stopped = false
    this.openSocket()
  }

  send(msg: WireMessage) {
    if (this.ws?.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }

  close() {
    this.stopped = true
    this.ws?.close(1000, 'client close')
    this.ws = null
  }

  private openSocket() {
    this.onState('connecting')
    const ws = new WebSocket(this.url)
    this.ws = ws
    ws.onopen = () => {
      this.reconnectAttempt = 0
      this.onState('open')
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
      try {
        this.onMsg(JSON.parse(ev.data) as WireMessage)
      } catch {
        // ignore non-JSON
      }
    }
    ws.onerror = () => this.onState('error')
    ws.onclose = () => {
      this.onState('closed')
      if (this.stopped) return
      this.reconnectAttempt += 1
      const delay = Math.min(30_000, 1000 * Math.pow(2, this.reconnectAttempt - 1))
      setTimeout(() => this.openSocket(), delay)
    }
  }
}
