// Pair screen. v0.2 beta supports two entry points:
//   1) URL deep link from a desktop daemon (`agentwatch://pair?p=...`)
//   2) Manual: paste the payload or pick the local relay auto-discovered
//
// On successful pair we save the device via the Rust `store_secret`
// command and forward the user to Home.

import { useEffect, useState } from 'react'
import { generatePeerId, generateX25519Keypair, generateEd25519Keypair } from '../lib/keys'
import { savePairedDevice } from '../lib/storage'
import { RelaySocket } from '../lib/relaySocket'
import { isTauri } from '../lib/tauri'

interface ParsedPair {
  relay: string
  daemonEcdhPub: string
  nonce: string
}

function parsePayload(url: string): ParsedPair | null {
  try {
    const m = url.match(/agentwatch:\/\/pair\?(.*)$/)
    if (!m) return null
    const params = new URLSearchParams(m[1])
    const p = params.get('p')
    if (!p) return null
    const json = atob(p.replaceAll('-', '+').replaceAll('_', '/'))
    const obj = JSON.parse(json)
    return {
      relay: obj.relay,
      daemonEcdhPub: obj.daemon_ecdh_pub ?? obj.daemonEcdhPub,
      nonce: obj.nonce,
    }
  } catch {
    return null
  }
}

export function Pair({
  deepLinkPayload,
  onPaired,
}: {
  deepLinkPayload: string | null
  onPaired: () => void
}) {
  const [payload, setPayload] = useState<ParsedPair | null>(
    deepLinkPayload ? parsePayload(deepLinkPayload) : null,
  )
  const [manual, setManual] = useState('')
  const [sas, setSas] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string>('')

  useEffect(() => {
    if (deepLinkPayload) {
      const parsed = parsePayload(deepLinkPayload)
      setPayload(parsed)
    }
  }, [deepLinkPayload])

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
        sock.connect(payload.relay)
      })

      await savePairedDevice({
        peerId,
        ecdhPub: x.public_b64,
        ed25519Pub: ed.public_b64,
        relayUrl: payload.relay,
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
            ? 'Tauri shell ready. Scan the daemon QR or paste a pair URL below.'
            : 'Browser dev mode. The Tauri IPC is unavailable - keys will be web-crypto stubs.'}
        </p>
      </header>

      <section className="card">
        <h2>1. Pair payload</h2>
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
