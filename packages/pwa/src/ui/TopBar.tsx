/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * TopBar shows Daemon connection status, active session count, and the
 * Panic button. v0.1 reads everything from the session store; v0.2 will
 * also surface pending approval count.
 */
import { Link } from 'react-router-dom';
import { useSessionStore } from '../store/session';

export function TopBar(): React.ReactElement {
  const connectionStatus = useSessionStore((s) => s.connectionStatus);
  const sessions = useSessionStore((s) => s.sessions);
  const panic = useSessionStore((s) => s.panic);

  const statusClass =
    connectionStatus === 'connected'
      ? 'topbar-status topbar-status--ok'
      : connectionStatus === 'connecting'
        ? 'topbar-status topbar-status--warn'
        : 'topbar-status topbar-status--err';

  const activeCount = sessions.filter((s) => s.status === 'active').length;

  return (
    <header className="topbar" role="banner">
      <Link to="/home" className="topbar-brand">
        AgentWatch
      </Link>
      <div className="topbar-meta">
        <span
          className={statusClass}
          aria-label={`Connection ${connectionStatus}`}
        >
          ● {connectionStatus}
        </span>
        <span className="topbar-count">
          sessions: {activeCount}/{sessions.length}
        </span>
        <button
          type="button"
          className="btn btn-danger topbar-panic"
          onClick={panic}
          aria-label="Panic — terminate all agents"
        >
          Panic
        </button>
      </div>
    </header>
  );
}
