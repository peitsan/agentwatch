// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5.1, §4.5
// Local policy: decide what to do with a parsed PermissionRequest before
// bothering the Companion client. Three base verdicts:
//   - 'prompt'                → ask the Companion (default for medium+)
//   - 'always-allow-this-session' → auto-allow, record in session decisions
//   - 'deny'                  → refuse and tell the upstream agent
// Plus per-tool Always Allow regex matching against ~/.agentwatch/policy.json.
//
// v0.1 α STATUS: shape only; evaluate() returns a placeholder.

import { EventEmitter } from 'node:events';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { PermissionRequest, Decision } from '../adapter/base.js';

export const PolicyVerdict = {
  PROMPT: 'prompt',
  ALWAYS_ALLOW_THIS_SESSION: 'always-allow-this-session',
  DENY: 'deny',
} as const;
export type PolicyVerdict = (typeof PolicyVerdict)[keyof typeof PolicyVerdict];

export interface AlwaysAllowRule {
  readonly tool: string;
  /** Regex source string; evaluated against the rendered preview. */
  readonly pattern: string;
  /** 'session' = ephemeral; 'persistent' = survives across sessions (v0.2). */
  readonly scope: 'session' | 'persistent';
  readonly reason?: string;
}

export interface PolicyFile {
  readonly version: 1;
  readonly default: PolicyVerdict;
  readonly byRisk: {
    readonly low: PolicyVerdict;
    readonly medium: PolicyVerdict;
    readonly high: PolicyVerdict;
    readonly critical: PolicyVerdict;
  };
  readonly alwaysAllow: readonly AlwaysAllowRule[];
}

export interface PolicyEngineOptions {
  readonly configDir: string;
}

export interface PolicyDecision {
  readonly verdict: PolicyVerdict;
  readonly decision: Decision;
  readonly matchedRule?: AlwaysAllowRule;
}

/**
 * v0.1 α: typed stub. The shape is final; the regex compile + audit
 * hook land in v0.2 β. The default `evaluate` is `prompt` so the user
 * is always asked, which is the safest fallback.
 */
export class PolicyEngine extends EventEmitter {
  readonly configDir: string;
  private cache: PolicyFile | null = null;

  constructor(opts: PolicyEngineOptions) {
    super({ captureRejections: true });
    this.configDir = opts.configDir;
  }

  /** Default policy used when ~/.agentwatch/policy.json is missing. */
  defaultPolicy(): PolicyFile {
    return {
      version: 1,
      default: PolicyVerdict.PROMPT,
      byRisk: {
        low: PolicyVerdict.PROMPT,
        medium: PolicyVerdict.PROMPT,
        high: PolicyVerdict.PROMPT,
        critical: PolicyVerdict.PROMPT,
      },
      alwaysAllow: [],
    };
  }

  policyPath(): string {
    return join(this.configDir, 'policy.json');
  }

  async load(): Promise<PolicyFile> {
    if (this.cache) return this.cache;
    try {
      const raw = await readFile(this.policyPath(), 'utf8');
      this.cache = JSON.parse(raw) as PolicyFile;
    } catch {
      this.cache = this.defaultPolicy();
    }
    return this.cache;
  }

  async save(policy: PolicyFile): Promise<void> {
    const p = this.policyPath();
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, JSON.stringify(policy, null, 2));
    this.cache = policy;
    this.emit('policy:updated', policy);
  }

  /**
   * Evaluate a request. v0.1 α: returns a `prompt` verdict unconditionally.
   * v0.2 β: matches alwaysAllow rules by tool + preview regex, then falls
   * back to `byRisk[risk]`, then to `default`.
   */
  async evaluate(req: PermissionRequest): Promise<PolicyDecision> {
    void req;
    // TODO(v0.2): real regex matching + audit hook.
    throw new Error('PolicyEngine.evaluate: not implemented in v0.1 α (see RFC 001 §4.5)');
  }

  dispose(): void {
    this.cache = null;
    this.removeAllListeners();
  }
}
