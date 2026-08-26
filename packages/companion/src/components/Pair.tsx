// Pair screen. v0.2 beta supports three entry points:
//   1) URL deep link from a desktop daemon (`agentwatch://pair?p=...`)
//   2) Camera QR scan of the daemon terminal QR (runs `agentwatch pair`)
//   3) Manual: paste the payload
//
// On successful pair we save the device via the Rust `store_secret`
// command and forward the user to Home.

import { useCallback, useEffect, useRef, useState } from 'react'
import QrScanner from 'qr-scanner'
import { generatePeerId, generateX25519Keypair, generateEd25519Keypair } from '../lib/keys'
import { savePairedDevice } from '../lib/storage'
import { RelaySocket } from '../lib/relaySocket'
import { isTauri } from '../lib/tauri'

interface ParsedPair {
  relay: string
  daemonEcdhPub: string
  nonce: string
  daemonPeerId: string
}

function parsePayload(url: string): ParsedPair | null {
  try {
    let json = url
    if (url.startsWith('agentwatch://pair')) {
      const q = url.indexOf('?')
      if (q < 0) return null
      const params = new URLSearchParams(url.slice(q + 1))
      const p = params.get('p')
      if (!p) return null
      json = base64UrlDecode(p)
    } else if (url.startsWith('ey')) {
      json = base64UrlDecode(url)
    }
    const obj = JSON.parse(json)
    if (typeof obj !== 'object' || obj === null) return null
    const o = obj as Record<string, unknown>
    const daemonEcdhPub = (o['daemon_ecdh_pub'] ?? o['daemonEcdhPub']) as unknown
    if (
      typeof o.relay !== 'string' ||
      typeof daemonEcdhPub !== 'string' ||
      typeof o.nonce !== 'string'
    ) {
      return null
    }
    return {
      relay: o.relay as string,
      daemonEcdhPub: daemonEcdhPub as string,
      nonce: o.nonce as string,
      daemonPeerId: (o['daemon_peer_id'] ?? o['daemonPeerId'] ?? '') as string,
    }
  } catch {
    return null
  }
}

function base64UrlDecode(input: string): string {
  const padding = '='.repeat((4 - (input.length % 4)) % 4)
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + padding
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

export function Pair({
  deepLinkPayload,
  onPaired,
}: {
  deepLinkPayload: string | null
  onPaired: () => void
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const scannerRef = useRef<QrScanner | null>(null)
  const [payload, setPayload] = useState<ParsedPair | null>(
    deepLinkPayload ? parsePayload(deepLinkPayload) : null,
  )
  const [manual, setManual] = useState('')
  const [sas, setSas] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string>('')
  const [scannerError, setScannerError] = useState<string | null>(null)
  const [scannerActive, setScannerActive] = useState(false)

  const stopScanner = useCallback(() => {
    if (scannerRef.current) {
      scannerRef.current.stop()
      scannerRef.current.destroy()
      scannerRef.current = null
    }
    setScannerActive(false)
  }, [])

  const startScanner = useCallback(async () => {
    setScannerError(null)
    if (!videoRef.current) return
    try {
      const scanner = new QrScanner(
        videoRef.current,
        (result) => {
          const data = typeof result === 'string' ? result : result.data
          const parsed = parsePayload(data)
          if (parsed) {
            setPayload(parsed)
            setManual('')
            setError(null)
            stopScanner()
            setInfo('QR scanned. Enter the SAS shown on the daemon terminal.')
          } else {
            setScannerError(
              'QR scanned, but it does not look like an AgentWatch pair code.',
            )
          }
        },
        {
          preferredCamera: 'environment',
          highlightScanRegion: true,
          highlightCodeOutline: true,
          returnDetailedScanResult: true,
        },
      )
      scannerRef.current = scanner
      await scanner.start()
      setScannerActive(true)
    } catch (err) {
      setScannerError(
        err instanceof Error
          ? `Camera unavailable: ${err.message}. Paste the pair URL instead.`
          : 'Camera unavailable. Paste the pair URL instead.',
      )
    }
  }, [stopScanner])

  useEffect(() => {
    if (deepLinkPayload) {
      const parsed = parsePayload(deepLinkPayload)
      setPayload(parsed)
    }
  }, [deepLinkPayload])

  // Stop the camera when the screen unmounts.
  useEffect(() => stopScanner, [stopScanner])

  async function pairNow() {
    if (!payload) {
      setError('No pair payload yet. Scan the daemon QR or paste agentwatch://pair URL.')
      return
    }
    if (sas.length !== 6) {
      setError('Enter the 6-digit SAS shown on the daemon terminal.')
      return
    }
    setError(null)
    setBusy(true)
    setInfo('Generating identity keys...')
    try {
      const peerId = await generatePeerId()
      const x = await generateX25519Keypair()
      const ed = await generateEd25519Keypair()
      setInfo('Connecting to relay...')
      const sock = new RelaySocket(peerId, x.public_b64, 'companion')
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('relay timeout')), 5000)
        sock.onStateChange((s) => {
          if (s === 'open') {
            clearTimeout(t)
            resolve()
          }
          if (s === 'error' || s === 'closed') {
            clearTimeout(t)
            reject(new Error('relay error'))
          }
        })
        sock.connect(withWsPath(payload.relay))
      })

      await savePairedDevice({
        peerId,
        ecdhPub: x.public_b64,
        ed25519Pub: ed.public_b64,
        relayUrl: payload.relay,
        daemonPeerId: payload.daemonPeerId,
        addedAt: Date.now(),
      })
      setInfo('Paired!')
      onPaired()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen pair">
      <header>
        <h1>Pair AgentWatch</h1>
        <p className="muted">
          {isTauri()
            ? 'Scan the daemon QR, or paste a pair URL below.'
            : 'Browser dev mode. The Tauri IPC is unavailable - keys will be web-crypto stubs.'}
        </p>
      </header>

      <section className="card">
        <h2>1. Scan or paste</h2>

        <div className="pair-camera">
          <video
            ref={videoRef}
            className="pair-video"
            playsInline
            muted
            aria-label="QR scanner viewfinder"
          />
          <div className="pair-camera-actions">
            {scannerActive ? (
              <button type="button" className="secondary" onClick={stopScanner}>
                Stop camera
              </button>
            ) : (
              <button type="button" className="secondary" onClick={startScanner}>
                Start camera
              </button>
            )}
          </div>
          {scannerError !== null && (
            <p className="error" role="alert">{scannerError}</p>
          )}
        </div>

        {payload ? (
          <div className="kv">
            <div><span>relay</span><code>{payload.relay}</code></div>
            <div><span>daemon ECDH</span><code>{payload.daemonEcdhPub.slice(0, 16)}...</code></div>
            <div><span>nonce</span><code>{payload.nonce}</code></div>
          </div>
        ) : (
          <>
            <textarea
              placeholder="agentwatch://pair?p=..."
              value={manual}
              onChange={(e) => {
                setManual(e.target.value)
                setPayload(parsePayload(e.target.value))
              }}
              rows={3}
            />
            <p className="muted">
              Or trigger from the daemon: <code>agentwatch pair</code> shows a QR.
            </p>
          </>
        )}
      </section>

      <section className="card">
        <h2>2. Verify SAS</h2>
        <input
          className="sas"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          placeholder="123456"
          value={sas}
          onChange={(e) => setSas(e.target.value.replace(/[^0-9]/g, ''))}
        />
        <p className="muted">
          Compare these digits with the ones shown on the daemon terminal.
        </p>
      </section>

      <button className="primary" disabled={busy} onClick={pairNow}>
        {busy ? 'Pairing...' : 'Pair'}
      </button>
      {error && <div className="error">{error}</div>}
      {info && <div className="info">{info}</div>}
    </div>
  )
}

function withWsPath(url: string): string {
  return url.replace(/\/+$/, '').endsWith('/ws') ? url : `${url.replace(/\/+$/, '')}/ws`
}