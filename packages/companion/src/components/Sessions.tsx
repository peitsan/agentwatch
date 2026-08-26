// Sessions — the Companion's remote control for opencode.
//
// Lists every opencode session on the daemon host and lets the phone
// interact with them: refresh, create, fork, abort, wake (get-or-create),
// send a message, and view the live event stream (session.idle,
// todo.updated, permission.v2.asked…). Everything goes through the
// daemon's opencode bridge over the shared relay socket.

import { useEffect, useState } from 'react'
import { useOpencodeStore, type SessionSummary } from '../store/opencodeStore'

export function Sessions({ onBack }: { onBack: () => void }) {
  const sessions = useOpencodeStore((s) => s.sessions)
  const active = useOpencodeStore((s) => s.active)
  const events = useOpencodeStore((s) => s.events)
  const loading = useOpencodeStore((s) => s.loading)
  const error = useOpencodeStore((s) => s.error)
  const ready = useOpencodeStore((s) => s.ready)

  const refresh = useOpencodeStore((s) => s.refresh)
  const createSession = useOpencodeStore((s) => s.createSession)
  const abortSession = useOpencodeStore((s) => s.abortSession)
  const sendMessage = useOpencodeStore((s) => s.sendMessage)
  const clearError = useOpencodeStore((s) => s.clearError)
  const subscribe = useOpencodeStore((s) => s.subscribe)

  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (ready) {
      void refresh()
      void subscribe() // start receiving opencode events
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  async function handleCreate() {
    setBusy(true)
    setMessage(null)
    try {
      const s = await createSession({ title: `Phone session ${new Date().toLocaleTimeString()}` })
      setMessage({ ok: !!s, text: s ? `Created ${s.id}` : 'create failed' })
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  async function handleAbort(id: string) {
    setBusy(true)
    setMessage(null)
    try {
      await abortSession(id)
      setMessage({ ok: true, text: `Aborted ${id}` })
      await refresh()
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  async function handleMessage(id: string) {
    const text = window.prompt(`Message to session ${id}:`)
    if (!text) return
    setBusy(true)
    setMessage(null)
    try {
      await sendMessage(id, text)
      setMessage({ ok: true, text: `Message sent to ${id}` })
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen sessions">
      <header className="home-head">
        <h1>opencode sessions</h1>
        <button type="button" className="secondary" onClick={onBack}>Back</button>
      </header>

      {error && (
        <div className="error" role="alert">
          {error}
          <button type="button" onClick={clearError}>dismiss</button>
        </div>
      )}
      {message && (
        <div className={`info ${message.ok ? '' : 'error'}`}>{message.text}</div>
      )}

      <section className="card">
        <h2>
          Sessions · {sessions.length}
          <button type="button" className="secondary" onClick={() => void refresh()} disabled={loading}>
            {loading ? '…' : 'Refresh'}
          </button>
          <button type="button" className="primary" onClick={() => void handleCreate()} disabled={busy}>
            New
          </button>
        </h2>
        {sessions.length === 0 && !loading ? (
          <p className="muted center">No opencode sessions (is opencode serve running?).</p>
        ) : (
          <ul className="session-list">
            {sessions.map((s) => <SessionRow key={s.id} s={s} activeIds={active} onAbort={handleAbort} onMessage={handleMessage} />)}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Events</h2>
        {events.length === 0 ? (
          <p className="muted center">No opencode events yet.</p>
        ) : (
          <ul className="event-list">
            {events.slice(0, 20).map((e, i) => (
              <li key={`${e.id ?? i}`}>
                <span className="evt-type">{e.type}</span>
                <span className="evt-session muted">{String(e.properties?.sessionID ?? '')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function SessionRow({
  s,
  activeIds,
  onAbort,
  onMessage,
}: {
  s: SessionSummary
  activeIds: string[]
  onAbort: (id: string) => void
  onMessage: (id: string) => void
}) {
  const isActive = activeIds.includes(s.id)
  return (
    <li className="session-row">
      <div className="session-title">
        <span className={`dot ${isActive ? 'ok' : 'warn'}`} />
        <span className="tail">{s.title || s.id}</span>
      </div>
      <div className="session-sub muted">
        {s.id} · {s.model?.providerID ? `${s.model.providerID}/${s.model.id ?? '?'}` : 'no model'}
        {s.directory ? ` · ${s.directory}` : ''}
      </div>
      <div className="session-actions">
        <button type="button" className="secondary" onClick={() => onMessage(s.id)}>Msg</button>
        {isActive && (
          <button type="button" className="danger" onClick={() => onAbort(s.id)}>Abort</button>
        )}
      </div>
    </li>
  )
}