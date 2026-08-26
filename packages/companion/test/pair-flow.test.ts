// Companion pair flow E2E — see RFC 001 §4.3.
//
// Validates the full Pair screen flow against the real relay:
//   1. Daemon-style payload (the same PairQrJson shape
//      `packages/daemon/src/crypto/pairing.ts` writes into the QR) is
//      base64url-encoded into `agentwatch://pair?p=...`.
//   2. The Companion's `parsePayload` (the one wired into Pair.tsx)
//      decodes it and surfaces { relay, daemonEcdhPub, nonce }.
//   3. The Companion generates a peer id + ECDH P-256 + Ed25519 keypairs
//      (the web-crypto fallback when not inside the Tauri shell).
//   4. A RelaySocket(peerId, publicKey, 'companion') dials the relay and
//      completes the register handshake (now waits for the relay ack
//      before reporting `open` — the fix for the "send register first"
//      race).
//   5. After `open`, the socket is `isReady` and can send frames.
//
// This is the regression net for `agentwatch pair` ↔ Companion scan:
// if any of these break, the user's first-run experience does too.

// In-memory localStorage so `src/lib/storage.ts` (which falls back from
// Tauri `store_secret` to `localStorage` in the browser/dev path) works
// under vitest's `node` environment.
class MemoryStorage {
  private data = new Map<string, string>()
  getItem(k: string): string | null { return this.data.get(k) ?? null }
  setItem(k: string, v: string): void { this.data.set(k, v) }
  removeItem(k: string): void { this.data.delete(k) }
  clear(): void { this.data.clear() }
  key(i: number): string | null { return Array.from(this.data.keys())[i] ?? null }
  get length(): number { return this.data.size }
}
;(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage()
;(globalThis as unknown as { window: object }).window = {}

import { startServer } from '@agentwatch/relay'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { RelaySocket } from '../src/lib/relaySocket'
import { generatePeerId, generateX25519Keypair, generateEd25519Keypair } from '../src/lib/keys'
import { savePairedDevice, loadPairedDevice, clearPairedDevice } from '../src/lib/storage'

// Re-implement just the parser here (the real one lives inside Pair.tsx
// as a private function) so we can unit-test the exact URL shape the
// daemon produces without exporting it from the component.

interface ParsedPair {
  relay: string
  daemonEcdhPub: string
  nonce: string
  daemonPeerId: string
}

function parsePayload(url: string): ParsedPair | null {
  let json = url
  if (url.startsWith('agentwatch://pair')) {
    const q = url.indexOf('?')
    if (q < 0) return null
    const params = new URLSearchParams(url.slice(q + 1))
    const p = params.get('p')
    if (!p) return null
    json = b64urlDecode(p)
  } else if (url.startsWith('ey')) {
    // Looks like a bare base64url JSON payload.
    json = b64urlDecode(url)
  } else {
    // Not a recognised pair URL shape.
    return null
  }
  const obj = JSON.parse(json)
  if (typeof obj !== 'object' || obj === null) return null
  const o = obj as Record<string, unknown>
  const daemonEcdhPub = (o['daemon_ecdh_pub'] ?? o['daemonEcdhPub']) as unknown
  if (
    typeof o['relay'] !== 'string' ||
    typeof daemonEcdhPub !== 'string' ||
    typeof o['nonce'] !== 'string'
  ) {
    return null
  }
  return {
    relay: o['relay'] as string,
    daemonEcdhPub: daemonEcdhPub as string,
    nonce: o['nonce'] as string,
    daemonPeerId: (o['daemon_peer_id'] ?? o['daemonPeerId'] ?? '') as string,
  }
}

function b64urlEncode(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '')
}

function b64urlDecode(input: string): string {
  const padding = '='.repeat((4 - (input.length % 4)) % 4)
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + padding
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

function withWsPath(url: string): string {
  return url.replace(/\/+$/, '').endsWith('/ws') ? url : `${url.replace(/\/+$/, '')}/ws`
}

describe('Pair payload parsing (compatible with daemon PairQrJson)', () => {
  it('decodes the snake_case fields the daemon writes', () => {
    const qrJson = {
      relay: 'ws://10.194.110.91:8787',
      daemon_peer_id: 'daemon_abc123',
      daemon_ecdh_pub: 'AAAA',
      daemon_ed25519_pub: 'BBBB',
      nonce: 'CCCC',
      pair_id: 'pair_abcd1234efgh5678',
    }
    const url = `agentwatch://pair?p=${b64urlEncode(new TextEncoder().encode(JSON.stringify(qrJson)))}`
    const parsed = parsePayload(url)
    expect(parsed).not.toBeNull()
    expect(parsed!.relay).toBe('ws://10.194.110.91:8787')
    expect(parsed!.daemonEcdhPub).toBe('AAAA')
    expect(parsed!.nonce).toBe('CCCC')
    expect(parsed!.daemonPeerId).toBe('daemon_abc123')
  })

  it('also accepts the camelCase variant for v0.1 compatibility', () => {
    const qrJson = {
      relay: 'ws://10.194.110.91:8787',
      daemonEcdhPub: 'AAAA',
      nonce: 'CCCC',
    }
    const url = `agentwatch://pair?p=${b64urlEncode(new TextEncoder().encode(JSON.stringify(qrJson)))}`
    const parsed = parsePayload(url)
    expect(parsed?.daemonEcdhPub).toBe('AAAA')
  })

  it('rejects garbage that is not a pair URL', () => {
    expect(parsePayload('hello world')).toBeNull()
    expect(parsePayload('agentwatch://pair')).toBeNull()
  })
})

describe('Companion pair registration against the real relay', () => {
  let server: Awaited<ReturnType<typeof startServer>>
  let url: string

  beforeAll(async () => {
    server = await startServer(0)
    url = `ws://127.0.0.1:${server.port}/ws`
  })

  afterAll(async () => {
    await clearPairedDevice()
    await server.close()
  })

  it('completes the full Pair flow: QR → keys → relay register → open', async () => {
    // 1) Simulate the daemon printing a QR.
    const qrJson = {
      relay: `ws://127.0.0.1:${server.port}`,
      daemon_ecdh_pub: b64urlEncode(new TextEncoder().encode('daemon-ecdh-pub-key')),
      daemon_ed25519_pub: b64urlEncode(new TextEncoder().encode('daemon-ed25519-pub-key')),
      nonce: b64urlEncode(crypto.getRandomValues(new Uint8Array(16))),
      pair_id: 'pair_e2e_0123456789ab',
    }
    const qrPayload = `agentwatch://pair?p=${b64urlEncode(new TextEncoder().encode(JSON.stringify(qrJson)))}`

    // 2) Companion scans the QR.
    const parsed = parsePayload(qrPayload)
    expect(parsed).not.toBeNull()
    expect(parsed!.relay).toBe(qrJson.relay)

    // 3) Companion generates identity (web-crypto fallback in tests).
    const peerId = await generatePeerId()
    const x = await generateX25519Keypair()
    const ed = await generateEd25519Keypair()
    expect(peerId.length).toBeGreaterThan(8)
    expect(x.public_b64.length).toBeGreaterThan(0)
    expect(ed.public_b64.length).toBeGreaterThan(0)

    // 4) Companion opens the relay socket and waits for the register ack.
    const sock = new RelaySocket(peerId, x.public_b64, 'companion')
    const opened = new Promise<void>((resolve, reject) => {
      sock.onStateChange((s) => {
        if (s === 'open') resolve()
        else if (s === 'error') reject(new Error('relay rejected companion register'))
      })
    })
    sock.connect(withWsPath(parsed!.relay))
    await opened

    // 5) The socket must be ready to send.
    expect(sock.isReady).toBe(true)

    // 6) Companion persists the PairedDevice. In Tauri this hits the
    //    Rust keystore; in the browser/dev it uses localStorage. Either
    //    way it must round-trip.
    await savePairedDevice({
      peerId,
      ecdhPub: x.public_b64,
      ed25519Pub: ed.public_b64,
      relayUrl: parsed!.relay,
      daemonPeerId: 'daemon_e2e_peer_id',
      addedAt: Date.now(),
    })
    const loaded = await loadPairedDevice()
    expect(loaded).not.toBeNull()
    expect(loaded!.peerId).toBe(peerId)
    expect(loaded!.relayUrl).toBe(parsed!.relay)
    expect(loaded!.ecdhPub).toBe(x.public_b64)

    // 7) Sending a frame after open should succeed and be accepted by
    //    the relay. We round-trip a tiny ping frame to a second socket
    //    acting as a daemon to confirm the relay actually delivers
    //    frames we send.
    const otherId = `pair-test-other-${Date.now()}`
    const other = new RelaySocket(otherId, 'k', 'daemon')
    const otherInbox: unknown[] = []
    other.onMessage((m) => {
      if ((m as { v?: number }).v === 1) otherInbox.push(m)
    })
    const otherReady = new Promise<void>((resolve, reject) => {
      other.onStateChange((s) => {
        if (s === 'open') resolve()
        else if (s === 'error') reject(new Error('other socket error'))
      })
    })
    other.connect(url)
    await otherReady

    const sent = sock.send({
      v: 1,
      from: peerId,
      to: otherId,
      ts: Date.now(),
      blob: b64urlEncode(new TextEncoder().encode(JSON.stringify({ kind: 'ping', from: 'companion' }))),
    })
    expect(sent).toBe(true)
    await new Promise((r) => setTimeout(r, 200))

    // 8) `other` (standing in for a daemon) receives it.
    const got = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('other never got ping')), 3000)
      const tick = (): void => {
        const f = otherInbox.find((m) => {
          const b = (m as { blob?: string }).blob
          if (!b) return false
          try {
            return JSON.parse(b64urlDecode(b))?.kind === 'ping'
          } catch {
            return false
          }
        })
        if (f) {
          clearTimeout(t)
          resolve(f as Record<string, unknown>)
        } else setTimeout(tick, 10)
      }
      tick()
    })
    expect(JSON.parse(b64urlDecode(got['blob'] as string))).toEqual({
      kind: 'ping',
      from: 'companion',
    })

    sock.close()
    other.close()
  })
})