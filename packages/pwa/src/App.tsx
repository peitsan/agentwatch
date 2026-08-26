/**
 * v0.1 α scaffold — see RFC 001 §7.1, PRD §6.1
 *
 * Top-level route table for the PWA. The default route is decided at runtime
 * by checking whether a paired device is already known in IndexedDB. v0.1
 * always lands on /pair because pairing is not yet implemented; v0.2 will
 * read the storage adapter before redirecting.
 */
import { Navigate, Route, Routes } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { PairPage } from './pages/Pair';
import { HomePage } from './pages/Home';
import { SessionPage } from './pages/Session';
import { ApprovalPage } from './pages/Approval';
import { AgentTeamPage } from './pages/AgentTeam';
import { TopBar } from './ui/TopBar';
import { hasPairedDevice } from './platform/storage';

type AppShellProps = {
  readonly children: React.ReactNode;
};

function AppShell({ children }: AppShellProps): React.ReactElement {
  return (
    <div className="app-shell">
      <TopBar />
      <main className="app-main">{children}</main>
    </div>
  );
}

export function App(): React.ReactElement {
  const [defaultRoute, setDefaultRoute] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void hasPairedDevice().then((paired) => {
      if (!cancelled) setDefaultRoute(paired ? '/home' : '/pair');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (defaultRoute === null) {
    return (
      <div className="app-loading" role="status" aria-live="polite">
        Loading AgentWatch…
      </div>
    );
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Navigate to={defaultRoute} replace />} />
        <Route path="/pair" element={<PairPage />} />
        <Route path="/home" element={<HomePage />} />
        <Route path="/session/:id" element={<SessionPage />} />
        <Route path="/approval/:id" element={<ApprovalPage />} />
        <Route path="/team" element={<AgentTeamPage />} />
        <Route path="*" element={<Navigate to={defaultRoute} replace />} />
      </Routes>
    </AppShell>
  );
}
