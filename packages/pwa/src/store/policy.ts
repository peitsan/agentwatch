/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Policy store: holds the user's risk-tier preferences and a list of
 * "always allow" patterns. v0.1 keeps state in memory; v0.2 will persist
 * it via platform/storage.ts (IndexedDB).
 */
import { create } from 'zustand';
import type { RiskTier } from './session';

export type RiskTierConfig = {
  readonly tier: RiskTier;
  readonly defaultDecision: 'allow' | 'deny' | 'prompt';
};

export type PolicyState = {
  readonly riskTiers: ReadonlyArray<RiskTierConfig>;
  readonly alwaysAllowPatterns: ReadonlyArray<string>;
};

export type PolicyActions = {
  addAlwaysAllow: (pattern: string) => void;
  removeAlwaysAllow: (pattern: string) => void;
  setTierDefault: (tier: RiskTier, decision: RiskTierConfig['defaultDecision']) => void;
};

export type PolicyStore = PolicyState & PolicyActions;

const DEFAULT_TIERS: ReadonlyArray<RiskTierConfig> = [
  { tier: 'LOW', defaultDecision: 'allow' },
  { tier: 'MEDIUM', defaultDecision: 'prompt' },
  { tier: 'HIGH', defaultDecision: 'prompt' },
  { tier: 'CRITICAL', defaultDecision: 'deny' },
];

export const usePolicyStore = create<PolicyStore>((set) => ({
  riskTiers: DEFAULT_TIERS,
  alwaysAllowPatterns: [],

  addAlwaysAllow: (pattern) =>
    set((state) => {
      if (state.alwaysAllowPatterns.includes(pattern)) return state;
      return { alwaysAllowPatterns: [...state.alwaysAllowPatterns, pattern] };
    }),

  removeAlwaysAllow: (pattern) =>
    set((state) => ({
      alwaysAllowPatterns: state.alwaysAllowPatterns.filter((p) => p !== pattern),
    })),

  setTierDefault: (tier, decision) =>
    set((state) => ({
      riskTiers: state.riskTiers.map((t) =>
        t.tier === tier ? { ...t, defaultDecision: decision } : t,
      ),
    })),
}));
