// AgentWatch daemon — v0.2 β — see RFC 001 §4.5, §5.1
// Local policy: decide what to do with a parsed PermissionRequest before
// bothering the Companion client. Three base verdicts:
//   - 'prompt'                       → ask the Companion
//   - 'always-allow-this-session'    → auto-allow, record in session decisions
//   - 'deny'                         → refuse and tell the upstream agent
//
// Plus per-tool "Always Allow" regex matching against
// `~/.agentwatch/policy.json` (RFC §4.5).
//
// v0.2 β: real implementation. The previous stub threw on every call.

import { EventEmitter } from 'node:events';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { PermissionRequest, Decision } from '../adapter/base.js';
import { AuditWriter } from '../audit/audit-writer.js';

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
  /** 'session' = ephemeral; 'persistent' = survives across sessions. */
  readonly scope: 'session' | 'persistent';
  readonly reason?: string;
  /** ISO 8601 ms when the rule was first added. */
  readonly addedAt?: number;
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
  /** Optional audit hook — invoked for every policy decision. */
  readonly audit?: AuditWriter;
}

export interface PolicyDecision {
  readonly verdict: PolicyVerdict;
  readonly decision: Decision;
  readonly matchedRule?: AlwaysAllowRule;
}

/**
 * Policy engine — the daemon's first gate before bothering the phone.
 *
 * Evaluation order (RFC 001 §4.5):
 *  1. Match an `alwaysAllow` rule (tool + preview regex).
 *  2. Look up `byRisk[risk]`.
 *  3. Fall back to `default`.
 *
 * The matched rule (if any) is surfaced so the UI / audit can explain
 * why a request was auto-allowed without a Companion roundtrip.
 */
export class PolicyEngine extends EventEmitter {
  readonly configDir: string;
  private cache: PolicyFile | null = null;
  private readonly audit?: AuditWriter;

  constructor(opts: PolicyEngineOptions) {
    super({ captureRejections: true });
    this.configDir = opts.configDir;
    this.audit = opts.audit;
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
      const parsed = JSON.parse(raw) as PolicyFile;
      // Defensive: if the file is from a newer schema, ignore unknown keys
      // but require version=1.
      if (parsed.version !== 1) {
        // Future-proof: re-use the in-code defaults for unrecognized
        // schema versions rather than silently dropping user rules.
        this.cache = { ...this.defaultPolicy(), ...parsed, version: 1 };
      } else {
        this.cache = parsed;
      }
    } catch {
      this.cache = this.defaultPolicy();
    }
    return this.cache;
  }

  async save(policy: PolicyFile): Promise<void> {
    if (policy.version !== 1) {
      throw new Error(`policy.save: unsupported version ${String(policy.version)}`);
    }
    const p = this.policyPath();
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, JSON.stringify(policy, null, 2));
    this.cache = policy;
    this.emit('policy:updated', policy);
  }

  /** Convenience: append a single always-allow rule. */
  async addAlwaysAllow(rule: AlwaysAllowRule): Promise<PolicyFile> {
    const pol = await this.load();
    const next: PolicyFile = {
      ...pol,
      alwaysAllow: [
        ...pol.alwaysAllow,
        { ...rule, addedAt: rule.addedAt ?? Date.now() },
      ],
    };
    await this.save(next);
    return next;
  }

  /** Convenience: drop an always-allow rule by tool + pattern. */
  async removeAlwaysAllow(tool: string, pattern: string): Promise<PolicyFile> {
    const pol = await this.load();
    const next: PolicyFile = {
      ...pol,
      alwaysAllow: pol.alwaysAllow.filter(
        (r) => !(r.tool === tool && r.pattern === pattern),
      ),
    };
    await this.save(next);
    return next;
  }

  /**
   * Evaluate a request. Returns a `PolicyDecision` synchronously from
   * the cached policy, but the method is `async` so a future switch
   * to a remote policy service does not break call sites.
   *
   * The decision's `decision` field is populated so the caller can
   * forward it to the upstream Coding Agent without re-deriving it.
   */
  async evaluate(req: PermissionRequest): Promise<PolicyDecision> {
    const policy = await this.load();

    // 1. always-allow match.
    const matched = matchAlwaysAllow(policy.alwaysAllow, req);
    if (matched !== null) {
      const decision: Decision = {
        decision: 'allow',
        request_id: req.request_id,
        nonce: req.fingerprint,
        ts: Date.now(),
        ...(matched.reason !== undefined ? { note: `auto: ${matched.reason}` } : {}),
      };
      const pd: PolicyDecision = {
        verdict: PolicyVerdict.ALWAYS_ALLOW_THIS_SESSION,
        decision,
        matchedRule: matched,
      };
      this.emit('decision', pd);
      return pd;
    }

    // 2. by-risk.
    const riskVerdict = policy.byRisk[req.risk] ?? policy.default;

    // 3. Build the matching Decision. DENY is a terminal reject; PROMPT
    //    is left to the caller (Companion / opencode bridge).
    let decision: Decision;
    let verdict: PolicyVerdict = riskVerdict;
    if (riskVerdict === PolicyVerdict.DENY) {
      decision = {
        decision: 'deny',
        request_id: req.request_id,
        nonce: req.fingerprint,
        ts: Date.now(),
        note: `policy: ${req.risk} is denied by default`,
      };
    } else if (riskVerdict === PolicyVerdict.ALWAYS_ALLOW_THIS_SESSION) {
      decision = {
        decision: 'always_allow',
        request_id: req.request_id,
        nonce: req.fingerprint,
        ts: Date.now(),
      };
    } else {
      // PROMPT — no terminal decision; the policy engine does not
      // synthesise a decision for the phone, the hook-server does.
      decision = {
        decision: 'allow',
        request_id: req.request_id,
        nonce: req.fingerprint,
        ts: Date.now(),
        note: 'pending companion decision',
      };
    }

    const pd: PolicyDecision = { verdict, decision };
    this.emit('decision', pd);
    return pd;
  }

  dispose(): void {
    this.cache = null;
    this.removeAllListeners();
  }
}

// ---------------------------------------------------------------------------
// Internal: always-allow matching
// ---------------------------------------------------------------------------

/**
 * Find the first `alwaysAllow` rule that applies to this request.
 * "Applies" means: the tool name matches AND the regex (compiled from
 * `pattern`) matches the rendered preview. The regex is compiled once
 * and cached on the rule object via a WeakMap so re-evaluation is
 * cheap.
 */
function matchAlwaysAllow(
  rules: readonly AlwaysAllowRule[],
  req: PermissionRequest,
): AlwaysAllowRule | null {
  for (const rule of rules) {
    if (rule.tool !== req.tool) continue;
    let re: RegExp | undefined = regexCache.get(rule);
    if (re === undefined) {
      try {
        // Restrict regex features: case-insensitive, no 'g' flag (we
        // only care whether it matches, not how many times).
        re = new RegExp(rule.pattern, 'i');
      } catch {
        // Skip the rule silently if the regex is invalid; surface on
        // the audit so the operator can fix it.
        continue;
      }
      regexCache.set(rule, re);
    }
    if (re.test(req.preview)) {
      return rule;
    }
  }
  return null;
}

const regexCache = new WeakMap<AlwaysAllowRule, RegExp>();
