// Home - simple dashboard that shows the paired relay URL and a
// (placeholder) session list. Real session list / approval queue wires up
// in v0.3 when the relay→daemon→agent roundtrip is completed.

import { loadPairedDevice, clearPairedDevice, type PairedDevice } from '../lib/storage'
import { useEffect, useState } from 'react'

export function Home({
  onOpenApproval,
  onUnpair,
}: {
  onOpenApproval: (id: string) => void
  onUnpair: () => void
}) {
  const [device, setDevice] = useState<PairedDevice | null>(null)

  useEffect(() => {
    loadPairedDevice().then(setDevice)
  }, [])

  async function unpair() {
    await clearPairedDevice()
    onUnpair()
  }

  return (
    <div className="screen home">
      <header>
        <h1>AgentWatch</h1>
        <p className="muted">{device ? `paired to ${device.relayUrl}` : 'not paired'}</p>
      </header>

      <section className="card">
        <h2>Sessions</h2>
        <p className="muted">No active sessions yet. v0.3 will surface daemon sessions here.</p>
      </section>

      <section className="card">
        <h2>Pending approvals</h2>
        <p className="muted">
          Pair a daemon with an active coding agent to see incoming approval requests.
        </p>
        <button
          onClick={() => onOpenApproval('demo-decision-id')}
          className="secondary"
          type="button"
        >
          Open demo approval
        </button>
      </section>

      <button className="danger" onClick={unpair}>Unpair</button>
    </div>
  )
}
