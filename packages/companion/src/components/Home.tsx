// Home — minimal. Shows pairing status + relay link state. Everything
// else (incoming approvals) surfaces via the system notification and the
// auto-opened Approval screen, so this page stays one thing: paired/not.

import { loadPairedDevice, clearPairedDevice } from '../lib/storage'
import { useEffect } from 'react'
import { useApprovalStore } from '../store/approvalStore'

export function Home({
  onOpenApproval,
  onOpenSessions,
  onUnpair,
}: {
  onOpenApproval: (id: string) => void
  onOpenSessions: () => void
  onUnpair: () => void
}) {
  const connected = useApprovalStore((s) => s.connected)
  const pending = useApprovalStore((s) => s.pending)
  const start = useApprovalStore((s) => s.start)

  useEffect(() => {
    loadPairedDevice()
    start()
  }, [start])

  async function unpair() {
    await clearPairedDevice()
    onUnpair()
  }

  const active = pending.filter((p) => p.status === 'pending')

  return (
    <div className="screen home">
      <header className="home-head">
        <h1>AgentWatch</h1>
        <span className={`dot ${connected ? 'ok' : 'warn'}`} />
      </header>
      <p className="muted center">
        {connected ? 'paired · listening' : 'paired · relay offline'}
      </p>

      {active.length > 0 ? (
        <section className="card">
          <h2>Pending approvals · {active.length}</h2>
          <ul className="approval-list">
            {active.map((p) => (
              <li key={p.requestId}>
                <button type="button" onClick={() => onOpenApproval(p.requestId)}>
                  <span className="appr-tool">{p.tool}</span>
                  <span className="appr-preview">{p.preview.slice(0, 48)}</span>
                  <span className={`risk-pill risk-${p.risk}`}>{p.risk}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="muted center">Waiting for approval requests…</p>
      )}

      <button type="button" className="secondary" onClick={onOpenSessions}>
        opencode sessions
      </button>
      <button className="danger" onClick={unpair}>Unpair</button>
    </div>
  )
}