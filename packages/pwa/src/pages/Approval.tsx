/**
 * v0.1 α scaffold — see RFC 001 §7.1, PRD §6.1
 *
 * Approval detail screen: command preview, diff (if applicable), risk
 * tier with explanation, and the three decision buttons. v0.1 renders
 * everything but reads the approval from a single mock object.
 */
import { useNavigate, useParams } from 'react-router-dom';
import { useSessionStore } from '../store/session';
import { usePolicyStore } from '../store/policy';
import { RiskBadge } from '../ui/RiskBadge';
import { DiffView } from '../ui/DiffView';

const RISK_REASON: Record<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL', string> = {
  LOW: 'Read-only or fully reversible operation.',
  MEDIUM: 'Modifies files inside the project; reversible by VCS.',
  HIGH: 'Touches the network, deletes files, or runs install steps.',
  CRITICAL: 'Touches secrets, system state, or external infrastructure.',
};

export function ApprovalPage(): React.ReactElement {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const approval = useSessionStore((s) =>
    s.pendingApprovals.find((a) => a.id === id),
  );
  const addAlwaysAllow = usePolicyStoreAlwaysAllow();

  if (!approval) {
    return (
      <section className="page page-approval">
        <h1>Approval not found</h1>
        <button type="button" className="btn" onClick={() => navigate('/home')}>
          Back to Home
        </button>
      </section>
    );
  }

  return (
    <section className="page page-approval">
      <header className="approval-head">
        <RiskBadge tier={approval.riskTier} />
        <h1 className="mono">{approval.tool}</h1>
      </header>
      <p className="muted">{RISK_REASON[approval.riskTier]}</p>

      <section className="card">
        <h2>Command</h2>
        <pre className="mono approval-command">{approval.summary}</pre>
      </section>

      <section className="card">
        <h2>Impact</h2>
        <DiffView
          before="// before"
          after={`// after: ${approval.summary}`}
        />
      </section>

      <div className="approval-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => navigate('/home')}
        >
          Allow
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => navigate('/home')}
        >
          Deny
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            addAlwaysAllow(approval.summary);
            navigate('/home');
          }}
        >
          Always Allow
        </button>
      </div>
    </section>
  );
}

function usePolicyStoreAlwaysAllow(): (pattern: string) => void {
  return usePolicyStore((s) => s.addAlwaysAllow);
}
