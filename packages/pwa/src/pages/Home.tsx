/**
 * v0.2 β — see RFC 001 §7.1, PRD §6.1
 *
 * Home with three tabs: Now / History / Settings. v0.2 hydrates from
 * the live `store/session.ts` — no mock data. The "Now" tab shows
 * pending approvals pushed over ws and the active session list. The
 * "Settings" tab wires the Web Push subscription toggle and surfaces
 * relay / device / push state.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  useSessionStore,
  type PendingApproval,
  type SessionSummary,
} from '../store/session';
import { RiskBadge } from '../ui/RiskBadge';
import { usePolicyStore } from '../store/policy';
import {
  currentPermission,
  currentSubscription,
  ensureServiceWorker,
  onPushAction,
  requestPermission,
  subscribe as pushSubscribe,
  unsubscribe as pushUnsubscribe,
  type PermissionState,
} from '../platform/push';

type Tab = 'now' | 'history' | 'settings';

export function HomePage(): React.ReactElement {
  const [tab, setTab] = useState<Tab>('now');
  const sessions = useSessionStore((s) => s.sessions);
  const pending = useSessionStore((s) => s.pendingApprovals);
  const wsConnected = useSessionStore((s) => s.wsConnected);
  const relayUrl = useSessionStore((s) => s.relayUrl);
  const peerId = useSessionStore((s) => s.peerId);
  const lastError = useSessionStore((s) => s.lastError);
  const connect = useSessionStore((s) => s.connect);
  const disconnect = useSessionStore((s) => s.disconnect);

  const alwaysAllow = usePolicyStore((s) => s.alwaysAllowPatterns);
  const removeAlwaysAllow = usePolicyStore((s) => s.removeAlwaysAllow);

  useEffect(() => {
    const unsub = onPushAction((action, approvalId) => {
      if (action === 'allow') {
        void useSessionStore.getState().sendDecision(approvalId, 'allow');
      } else {
        void useSessionStore.getState().sendDecision(approvalId, 'deny');
      }
    });
    return unsub;
  }, []);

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

      {tab === 'now' && (
        <NowTab
          sessions={sessions}
          pending={pending}
          wsConnected={wsConnected}
        />
      )}
      {tab === 'history' && <HistoryTab sessions={sessions} />}
      {tab === 'settings' && (
        <SettingsTab
          alwaysAllow={alwaysAllow}
          onRemove={(p) => removeAlwaysAllow(p)}
          relayUrl={relayUrl}
          peerId={peerId}
          wsConnected={wsConnected}
          lastError={lastError}
          onConnect={(url) => {
            void connect(url);
          }}
          onDisconnect={() => disconnect()}
        />
      )}
    </section>
  );
}

type NowTabProps = {
  readonly sessions: ReadonlyArray<SessionSummary>;
  readonly pending: ReadonlyArray<PendingApproval>;
  readonly wsConnected: boolean;
};

function NowTab({ sessions, pending, wsConnected }: NowTabProps): React.ReactElement {
  return (
    <div className="tab-panel">
      {!wsConnected && (
        <p className="muted home-offline">
          ⚠ Not connected. Open <strong>Settings</strong> to connect to
          a relay, or wait for the daemon to come back.
        </p>
      )}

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
                <span className="muted mono">{a.sessionId}</span>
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
      {sessions.length === 0 ? (
        <p className="muted">No active sessions reported by the daemon.</p>
      ) : (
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
      )}
    </div>
  );
}

type HistoryTabProps = { readonly sessions: ReadonlyArray<SessionSummary> };

function HistoryTab({ sessions }: HistoryTabProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const filtered = sessions.filter((s) =>
    s.title.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="tab-panel">
      <h2>History</h2>
      <input
        type="search"
        className="history-search"
        placeholder="Search sessions…"
        aria-label="Search sessions"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {filtered.length === 0 ? (
        <p className="muted">No matches.</p>
      ) : (
        <ul className="history-list">
          {filtered.map((s) => (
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
      )}
    </div>
  );
}

type SettingsTabProps = {
  readonly alwaysAllow: ReadonlyArray<string>;
  readonly onRemove: (pattern: string) => void;
  readonly relayUrl: string | null;
  readonly peerId: string | null;
  readonly wsConnected: boolean;
  readonly lastError: string | null;
  readonly onConnect: (relayUrl: string) => void;
  readonly onDisconnect: () => void;
};

function SettingsTab(props: SettingsTabProps): React.ReactElement {
  const {
    alwaysAllow,
    onRemove,
    relayUrl,
    peerId,
    wsConnected,
    lastError,
    onConnect,
    onDisconnect,
  } = props;
  const [draftUrl, setDraftUrl] = useState<string>(relayUrl ?? 'ws://localhost:8787');
  const [perm, setPerm] = useState<PermissionState>('default');
  const [subscribed, setSubscribed] = useState(false);

  useEffect(() => {
    void currentPermission().then(setPerm);
    void currentSubscription().then((s) => setSubscribed(s !== null));
  }, []);

  const onEnablePush = async () => {
    try {
      await ensureServiceWorker();
      const result = await requestPermission();
      setPerm(result);
      if (result === 'granted') {
        await pushSubscribe();
        setSubscribed(true);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[settings] enable push failed', err);
    }
  };

  const onDisablePush = async () => {
    const ok = await pushUnsubscribe();
    if (ok) setSubscribed(false);
  };

  return (
    <div className="tab-panel">
      <h2>Settings</h2>

      <section className="card settings-section">
        <h3>Connection</h3>
        <p className="muted">
          {wsConnected ? '🟢 connected' : '🔴 disconnected'}
          {peerId !== null ? ` · peer ${peerId}` : ''}
        </p>
        {lastError !== null && (
          <p className="muted" role="alert">last error: {lastError}</p>
        )}
        <div className="settings-connect-row">
          <input
            type="text"
            className="mono"
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            placeholder="wss://relay.agentwatch.dev"
            aria-label="Relay URL"
          />
          {wsConnected ? (
            <button
              type="button"
              className="btn"
              onClick={onDisconnect}
            >
              Disconnect
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onConnect(draftUrl)}
            >
              Connect
            </button>
          )}
        </div>
      </section>

      <section className="card settings-section">
        <h3>Push notifications</h3>
        {perm === 'unsupported' ? (
          <p className="muted">
            This browser does not support Web Push. The PWA still works
            for in-app approvals; install Chrome on Android for system
            notifications.
          </p>
        ) : subscribed ? (
          <>
            <p>Enabled. Tap a pending approval in the system tray to open it.</p>
            <button
              type="button"
              className="btn"
              onClick={() => void onDisablePush()}
            >
              Disable
            </button>
          </>
        ) : (
          <>
            <p className="muted">
              Permission: <strong>{perm}</strong>. Push lets the PWA
              notify you even when the tab is closed.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void onEnablePush()}
              disabled={perm === 'denied'}
            >
              Enable push
            </button>
          </>
        )}
      </section>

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
        <p className="muted">
          This device: <code className="mono">{peerId ?? '(unpaired)'}</code>
        </p>
      </section>
    </div>
  );
}
