/**
 * v0.1 α scaffold — see RFC 001 §7.1, PRD §6.1
 *
 * Home with three tabs: Now / History / Settings. v0.1 hydrates the
 * lists from the session store's mock data; the real feed arrives in
 * v0.2 over the encrypted WebSocket channel.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSessionStore, type SessionSummary } from '../store/session';
import { RiskBadge } from '../ui/RiskBadge';
import { usePolicyStore } from '../store/policy';

type Tab = 'now' | 'history' | 'settings';

export function HomePage(): React.ReactElement {
  const [tab, setTab] = useState<Tab>('now');
  const sessions = useSessionStore((s) => s.sessions);
  const pending = useSessionStore((s) => s.pendingApprovals);
  const alwaysAllow = usePolicyStore((s) => s.alwaysAllowPatterns);
  const removeAlwaysAllow = usePolicyStore((s) => s.removeAlwaysAllow);

  return (
    <section className="page page-home">
      <nav className="tabs" role="tablist" aria-label="Home sections">
        {(['now', 'history', 'settings'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'tab tab--active' : 'tab'}
            onClick={() => setTab(id)}
          >
            {id === 'now' ? 'Now' : id === 'history' ? 'History' : 'Settings'}
          </button>
        ))}
      </nav>

      {tab === 'now' && <NowTab sessions={sessions} pending={pending} />}
      {tab === 'history' && <HistoryTab sessions={sessions} />}
      {tab === 'settings' && (
        <SettingsTab
          alwaysAllow={alwaysAllow}
          onRemove={(p) => removeAlwaysAllow(p)}
        />
      )}
    </section>
  );
}

type NowTabProps = {
  readonly sessions: ReadonlyArray<SessionSummary>;
  readonly pending: ReadonlyArray<{ id: string; sessionId: string; tool: string; summary: string; riskTier: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; createdAt: number }>;
};

function NowTab({ sessions, pending }: NowTabProps): React.ReactElement {
  return (
    <div className="tab-panel">
      <h2>Pending approvals</h2>
      {pending.length === 0 ? (
        <p className="muted">Nothing waiting. ☕</p>
      ) : (
        <ul className="approval-list">
          {pending.map((a) => (
            <li key={a.id} className="card approval-card">
              <div className="approval-card-head">
                <RiskBadge tier={a.riskTier} />
                <span className="mono">{a.tool}</span>
              </div>
              <p className="mono approval-card-summary">{a.summary}</p>
              <Link className="btn btn-primary" to={`/approval/${a.id}`}>
                Review
              </Link>
            </li>
          ))}
        </ul>
      )}

      <h2>Active sessions</h2>
      <ul className="session-grid">
        {sessions.map((s) => (
          <li key={s.id} className="card session-card">
            <div className="session-card-head">
              <span className="mono session-card-agent">{s.agent}</span>
              <RiskBadge tier={s.riskTier} />
            </div>
            <h3 className="session-card-title">{s.title}</h3>
            <p className="muted session-card-status">status: {s.status}</p>
            <Link className="btn" to={`/session/${s.id}`}>
              Open
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type HistoryTabProps = { readonly sessions: ReadonlyArray<SessionSummary> };

function HistoryTab({ sessions }: HistoryTabProps): React.ReactElement {
  return (
    <div className="tab-panel">
      <h2>History</h2>
      <input
        type="search"
        className="history-search"
        placeholder="Search sessions…"
        aria-label="Search sessions"
      />
      <ul className="history-list">
        {sessions.map((s) => (
          <li key={s.id} className="card history-row">
            <div>
              <strong>{s.title}</strong>
              <div className="muted">
                {new Date(s.lastActivityAt).toLocaleString()} · {s.agent}
              </div>
            </div>
            <Link className="btn" to={`/session/${s.id}`}>
              Open
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type SettingsTabProps = {
  readonly alwaysAllow: ReadonlyArray<string>;
  readonly onRemove: (pattern: string) => void;
};

function SettingsTab({ alwaysAllow, onRemove }: SettingsTabProps): React.ReactElement {
  return (
    <div className="tab-panel">
      <h2>Settings</h2>
      <section className="card settings-section">
        <h3>Always allow</h3>
        {alwaysAllow.length === 0 ? (
          <p className="muted">No patterns saved yet.</p>
        ) : (
          <ul className="settings-patterns">
            {alwaysAllow.map((p) => (
              <li key={p} className="settings-pattern-row">
                <code className="mono">{p}</code>
                <button type="button" className="btn" onClick={() => onRemove(p)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card settings-section">
        <h3>Devices</h3>
        <p className="muted">v0.1 α: device list reads from IndexedDB in v0.2.</p>
      </section>
      <section className="card settings-section">
        <h3>Network</h3>
        <p className="muted">Relay URL / LAN / self-host — wired in v0.2.</p>
      </section>
    </div>
  );
}
