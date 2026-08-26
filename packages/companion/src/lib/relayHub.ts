// Shared relay hub — a singleton RelaySocket owned by the Companion.
//
// The relay keys connections by peerId, so the Companion must register
// exactly ONE socket. Both the approval loop (approvalStore) and the
// opencode remote-control surface (opencodeStore) need to send frames /
// listen for responses on that same socket. This module owns the single
// instance and lets multiple stores attach their own handlers.
//
// Consumers send frames with `sendFrame(to, body)` (blob is base64url
// JSON, matching the relay + daemon protocol) and register message
// handlers with `onFrame(handler)`.

import { RelaySocket } from './relaySocket'
import { loadPairedDevice } from './storage'
import type { PairedDevice } from './storage'

export interface WireFrame {
  v: 1
  from: string
  to: string
  ts: number
  blob: string
}

export type LinkState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'error'

let socket: RelaySocket | null = null
let device: PairedDevice | null = null
let listeners: Array<(frame: WireFrame, body: unknown) => void> = []
let stateListeners: Array<(s: LinkState) => void> = []
let linkState: LinkState = 'idle'

/** Pair again / re-connect after storage changes. */
export async function startRelayHub(): Promise<boolean> {
  device = await loadPairedDevice()
  if (!device) {
    linkState = 'idle'
    notifyState()
    return false
  }
  if (socket) {
    // Already connected with the same device — nothing to do.
    return true
  }
  linkState = 'connecting'
  notifyState()
  socket = new RelaySocket(device.peerId, device.ecdhPub, 'companion')
  socket.onMessage((msg) => {
    const frame = msg as WireFrame
    if (frame.v !== 1 || typeof frame.blob !== 'string') return
    let body: unknown
    try {
      body = JSON.parse(base64UrlDecode(frame.blob))
    } catch {
      body = null
    }
    for (const l of listeners) {
      try {
        l(frame, body)
      } catch {
        // A bad listener must not drop delivery for everyone else.
      }
    }
  })
  socket.onStateChange((s) => {
    if (s === 'open') linkState = 'open'
    else if (s === 'connecting') linkState = 'connecting'
    else if (s === 'error') linkState = 'error'
    else linkState = 'reconnecting'
    notifyState()
  })
  socket.connect(withWsPath(device.relayUrl))
  return true
}

/** Register a frame listener. Returns an unsubscribe fn. */
export function onFrame(h: (frame: WireFrame, body: unknown) => void): () => void {
  listeners.push(h)
  return () => {
    listeners = listeners.filter((l) => l !== h)
  }
}

/** Subscribe to link-state changes. */
export function onLinkState(h: (s: LinkState) => void): () => void {
  stateListeners.push(h)
  h(linkState)
  return () => {
    stateListeners = stateListeners.filter((l) => l !== h)
  }
}

/** Current link state snapshot. */
export function getLinkState(): LinkState {
  return linkState
}

/** True when a frame can be sent right now. */
export function isReady(): boolean {
  return socket?.isReady === true
}

/** Send a frame to `to` with a base64url JSON blob body. */
export function sendFrame(to: string, body: unknown): boolean {
  if (!socket) return false
  return socket.send({
    v: 1,
    from: '',
    to,
    ts: Date.now(),
    blob: base64UrlEncode(JSON.stringify(body)),
  })
}

/** Unique peer id of this Companion (for `status`). */
export function peerId(): string {
  return socket?.peerIdValue ?? device?.peerId ?? ''
}

/** Full reset (used after Unpair). */
export function stopRelayHub(): void {
  socket?.close()
  socket = null
  device = null
  listeners = []
  stateListeners = []
  linkState = 'idle'
  notifyState()
}

function notifyState() {
  for (const l of stateListeners) l(linkState)
}

export function base64UrlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i])
  return btoa(out).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function base64UrlDecode(input: string): string {
  const padding = '='.repeat((4 - (input.length % 4)) % 4)
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + padding
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

export function withWsPath(url: string): string {
  return url.replace(/\/+$/, '').endsWith('/ws') ? url : `${url.replace(/\/+$/, '')}/ws`
}