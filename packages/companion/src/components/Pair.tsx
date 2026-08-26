// Pair screen — two modes:
//
//   Web (browser, non-Tauri): the "server" page. Shows ONLY the daemon's
//   pairing QR + SAS and waits for a phone to bind. Polls the daemon
//   /pair-status until the phone has paired, then flips to a "bound" state.
//
//   Tauri (Android APK / desktop shell): the phone side. Scan the QR shown
//   on the web page (or accept a deep link), enter the SAS, and Pair. On
//   success it saves the device, sends pair_confirm to the daemon over the
//   relay so the daemon persists the peer, then goes Home.

import { useCallback, useEffect, useRef, useState } from 'react'
import QrScanner from 'qr-scanner'
import QRCode from 'qrcode'
import {
  generatePeerId,
  generateX25519Keypair,
  generateEd25519Keypair,
  signEd25519Message,
  canonicalJson,
} from '../lib/keys'
import { savePairedDevice } from '../lib/storage'
import { RelaySocket } from '../lib/relaySocket'
import { isTauri } from '../lib/tauri'
import { sendFrame } from '../lib/relayHub'

interface ParsedPair {
  relay: string
  daemonEcdhPub: string
  nonce: string
  daemonPeerId: string
  pairId: string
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
      pairId: (o['pair_id'] ?? '') as string,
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
  const [sas, setSas] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string>('')
  const [scannerError, setScannerError] = useState<string | null>(null)
  const [scannerActive, setScannerActive] = useState(false)

  // --- Web ("server") mode state ---
  // Auto-discover the local daemon's hook-server port (it binds a random
  // port each boot). Tries candidate ports, then falls back to manual.
  const [daemonUrl, setDaemonUrl] = useState<string | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [qrSas, setQrSas] = useState('')
  const [qrError, setQrError] = useState<string | null>(null)
  const [bound, setBound] = useState(false)

  const webMode = !isTauri() && !deepLinkPayload

  // --- Web mode: find the daemon, load the QR, poll until a phone binds ---
  useEffect(() => {
    if (!webMode) return
    let cancelled = false

    // Probe /pair-qr on each candidate base URL; resolve the first hit.
    async function findDaemon(candidates: string[]): Promise<string | null> {
      for (const base of candidates) {
        if (cancelled) return null
        try {
          const ctrl = new AbortController()
          const t = setTimeout(() => ctrl.abort(), 700)
          const res = await fetch(`${base}/pair-qr`, { method: 'GET', signal: ctrl.signal })
          clearTimeout(t)
          if (res.ok) return base
        } catch {
          // try next
        }
      }
      return null
    }

    async function loadAndPoll() {
      // URL param wins (e.g. ?daemon=59777), else probe the fixed daemon
      // hook port (59777) and a small fallback range.
      const urlParam = new URLSearchParams(window.location.search).get('daemon')
      const bases: string[] = []
      if (urlParam) bases.push(`http://127.0.0.1:${urlParam}`)
      bases.push('http://127.0.0.1:59777')
      for (let p = 59129; p >= 59000; p -= 1) bases.push(`http://127.0.0.1:${p}`)

      const found = (await findDaemon(bases)) ?? (await findDaemon(['http://127.0.0.1:59129']))
      if (cancelled) return
      if (!found) {
        setQrError('未找到本机 daemon（agentwatch start）。请用 ?daemon=端口 指定。')
        return
      }
      setDaemonUrl(found)
      try {
        const qrRes = await fetch(`${found}/pair-qr`, { method: 'GET' })
        if (!qrRes.ok) throw new Error(`daemon /pair-qr → ${qrRes.status}`)
        const qr = (await qrRes.json()) as { qrPayload?: string; sas?: string }
        if (qr.qrPayload) {
          const dataUrl = await QRCode.toDataURL(qr.qrPayload, {
            width: 420,
            margin: 2,
            errorCorrectionLevel: 'M',
          })
          if (!cancelled) {
            setQrDataUrl(dataUrl)
            setQrSas(qr.sas ?? '')
          }
        }
        // Poll pairing status every 2s.
        const poll = async (): Promise<void> => {
          if (cancelled) return
          try {
            const st = await fetch(`${found}/pair-status`, { method: 'GET' })
            if (st.ok) {
              const s = (await st.json()) as { paired?: boolean }
              if (s.paired) {
                setBound(true)
                return
              }
            }
          } catch {
            // daemon briefly unreachable — keep trying
          }
          if (!cancelled) setTimeout(poll, 2000)
        }
        void poll()
      } catch (err) {
        if (!cancelled) setQrError((err as Error).message)
      }
    }

    void loadAndPoll()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webMode])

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
            setError(null)
            stopScanner()
            setInfo('QR scanned. Enter the SAS shown on the daemon / web page.')
          } else {
            setScannerError('QR scanned, but it does not look like an AgentWatch pair code.')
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
    if (deepLinkPayload) setPayload(parsePayload(deepLinkPayload))
  }, [deepLinkPayload])

  useEffect(() => stopScanner, [stopScanner])

  async function pairNow() {
    if (!payload) {
      setError('No pair payload yet. Scan the daemon QR or paste agentwatch://pair URL.')
      return
    }
    if (sas.length !== 6) {
      setError('Enter the 6-digit SAS shown on the daemon / web page.')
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

      // Send pair_confirm to the daemon so it persists this Companion.
      setInfo('Confirming with daemon...')
      const message = canonicalJson({
        pair_id: payload.pairId,
        companion_peer_id: peerId,
        companion_ecdh_pub: x.public_b64,
        companion_ed25519_pub: ed.public_b64,
        nonce: payload.nonce,
      })
      const sig = await signEd25519Message(ed.secret_b64, message)
      if (payload.daemonPeerId) {
        sendFrame(payload.daemonPeerId, {
          kind: 'pair_confirm',
          pair_id: payload.pairId,
          companion_peer_id: peerId,
          companion_ecdh_pub: x.public_b64,
          companion_ed25519_pub: ed.public_b64,
          nonce: payload.nonce,
          sas,
          sig,
        })
      }

      setInfo('Paired!')
      onPaired()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // ─────────────────── Web ("server") mode: just a QR ───────────────────
  if (webMode) {
    return (
      <div className="screen pair">
        <header>
          <h1>AgentWatch</h1>
          <p className="muted">扫描二维码，用手机绑定这台设备</p>
        </header>

        <section className="card pair-server">
          <p className="muted">
            {daemonUrl ? `daemon: ${daemonUrl}` : '正在查找本机 daemon…'}
          </p>
          {qrError && <p className="error" role="alert">{qrError}</p>}
          {qrDataUrl ? (
            <div className="pair-qr-display">
              <img src={qrDataUrl} alt="Pairing QR" />
              <p className="sas">SAS: <strong>{qrSas}</strong></p>
              {bound ? (
                <p className="info">✅ 手机已绑定</p>
              ) : (
                <p className="muted">等待手机绑定…</p>
              )}
            </div>
          ) : (
            <p className="muted">加载二维码中…</p>
          )}
        </section>
      </div>
    )
  }

  // ─────────────────────── Phone / Tauri mode ─────────────────────────
  return (
    <div className="screen pair">
      <header>
        <h1>Pair AgentWatch</h1>
        <p className="muted">Scan the daemon QR, or paste a pair URL below.</p>
      </header>

      <section className="card">
        <h2>Scan</h2>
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
          </div>
        ) : (
          <textarea
            placeholder="agentwatch://pair?p=..."
            value={payload ? '' : (sas ? '' : '')}
            onChange={(e) => {
              const parsed = parsePayload(e.target.value)
              if (parsed) setPayload(parsed)
              setError(parsed ? null : 'Not a valid pair payload yet.')
            }}
            rows={3}
          />
        )}
      </section>

      <section className="card">
        <h2>SAS</h2>
        <input
          className="sas"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          placeholder="123456"
          value={sas}
          onChange={(e) => setSas(e.target.value.replace(/[^0-9]/g, ''))}
        />
        <p className="muted">Enter the 6-digit SAS shown on the daemon / web page.</p>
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
