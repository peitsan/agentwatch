// Approval — real decision screen. Shows the inbound approval request
// (tool, args, preview, risk) and sends the Allow / Deny decision back
// through the relay to the MCP server that requested it.

import { useState } from 'react'
import { useApprovalStore, type PendingApproval } from '../store/approvalStore'

const RISK_LABEL: Record<string, { text: string; cls: string }> = {
  low: { text: 'Low', cls: 'risk-low' },
  medium: { text: 'Medium', cls: 'risk-medium' },
  high: { text: 'High', cls: 'risk-high' },
  critical: { text: 'Critical', cls: 'risk-critical' },
}

export function Approval({
  approval,
  onBack,
}: {
  approval: PendingApproval
  onBack: () => void
}) {
  const respond = useApprovalStore((s) => s.respond)
  const [note, setNote] = useState('')

  const risk = RISK_LABEL[approval.risk] ?? RISK_LABEL['high']!

  function decide(decision: 'allow' | 'deny') {
    respond(approval.requestId, decision, note.trim() || undefined)
    onBack()
  }

  return (
    <div className="screen approval">
      <header>
        <button className="link" onClick={onBack}>&larr; back</button>
        <h1>Approval</h1>
        <p className="muted">{approval.tool} · #{approval.requestId.slice(0, 8)}</p>
      </header>

      <section className="card">
        <h2>Command preview</h2>
        <pre>{approval.preview || '(no preview)'}</pre>
      </section>

      {Object.keys(approval.args ?? {}).length > 0 && (
        <section className="card">
          <h2>Arguments</h2>
          <pre>{JSON.stringify(approval.args, null, 2)}</pre>
        </section>
      )}

      <section className="card">
        <h2>Risk</h2>
        <span className={`risk-pill ${risk.cls}`}>{risk.text}</span>
      </section>

      <textarea
        placeholder="Optional note for the audit log..."
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
      />

      <div className="actions">
        <button className="primary" onClick={() => decide('allow')}>Allow</button>
        <button className="secondary" onClick={() => decide('deny')}>Deny</button>
      </div>
    </div>
  )
}