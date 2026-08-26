// Approval - inline placeholder until the real approval flow lands in v0.3.

import { useState } from 'react'

export function Approval({
  decisionId,
  onBack,
}: {
  decisionId: string
  onBack: () => void
}) {
  const [note, setNote] = useState('')
  return (
    <div className="screen approval">
      <header>
        <button className="link" onClick={onBack}>&larr; back</button>
        <h1>Approval</h1>
        <p className="muted">{decisionId}</p>
      </header>

      <section className="card">
        <h2>Command preview</h2>
        <pre>rm -rf node_modules && pnpm install</pre>
      </section>

      <section className="card">
        <h2>Risk</h2>
        <span className="risk-pill risk-high">High</span>
      </section>

      <textarea
        placeholder="Optional note for the audit log..."
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
      />

      <div className="actions">
        <button className="primary" onClick={() => alert(`Allow (${decisionId})`)}>Allow</button>
        <button className="secondary" onClick={() => alert('Always allow (v0.3)')}>Always Allow</button>
        <button className="danger" onClick={() => alert('Deny')}>Deny</button>
      </div>
    </div>
  )
}
