/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * RiskBadge: 4-tier colour-coded chip (LOW/MEDIUM/HIGH/CRITICAL).
 * Implemented in v0.1; consumers can drop it into cards immediately.
 */
import type { RiskTier } from '../store/session';

export type RiskBadgeProps = {
  readonly tier: RiskTier;
  readonly title?: string;
};

const TIER_LABEL: Record<RiskTier, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

const TIER_CLASS: Record<RiskTier, string> = {
  LOW: 'risk-badge risk-badge--low',
  MEDIUM: 'risk-badge risk-badge--medium',
  HIGH: 'risk-badge risk-badge--high',
  CRITICAL: 'risk-badge risk-badge--critical',
};

export function RiskBadge({ tier, title }: RiskBadgeProps): React.ReactElement {
  return (
    <span
      className={TIER_CLASS[tier]}
      role="status"
      aria-label={`Risk tier ${TIER_LABEL[tier]}`}
      title={title ?? TIER_LABEL[tier]}
    >
      {TIER_LABEL[tier]}
    </span>
  );
}
