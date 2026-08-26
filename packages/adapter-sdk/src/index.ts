/**
 * @agentwatch/adapter-sdk
 *
 * Public SDK for building AgentWatch agent adapters. See RFC §5.3.
 *
 * An Adapter bridges a specific Coding Agent (Claude Code, Aider, Cursor,
 * Continue, …) into the AgentWatch daemon by:
 *   1. discovering live agent sessions on the local machine,
 *   2. tailing the session transcript into normalized `TranscriptEvent`s,
 *   3. intercepting permission prompts and surfacing them as `PermissionRequest`s,
 *   4. accepting `Decision`s back from the operator and applying them.
 *
 * The contract is intentionally narrow: adapters are stateless translators
 * between the agent's native protocol and AgentWatch's normalized wire format
 * (defined in `packages/daemon/src/shared/protocol.ts`).
 */

// ---------------------------------------------------------------------------
// Core identity
// ---------------------------------------------------------------------------

/** Stable identifier for the agent kind an adapter wraps. e.g. "claude-code". */
export type AgentKind = string;

/** Opaque session identifier, unique per agent run. */
export type SessionId = string;

/** Opaque identifier for a single permission prompt. */
export type PermissionRequestId = string;

/** ISO-8601 UTC timestamp. */
export type IsoTimestamp = string;

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

/**
 * A live agent session that the adapter has found on the local machine.
 *
 * `pid` and `cwd` are best-effort hints for the UI; the daemon treats
 * `id` as the only stable key.
 */
export interface DiscoveredSession {
  /** Stable per-run id. Should be unique across restarts of the same project. */
  id: SessionId;
  /** Agent kind, e.g. "claude-code". */
  agent: AgentKind;
  /** Human-readable label shown in the PWA. */
  title: string;
  /** Process id of the host agent, if known. */
  pid?: number;
  /** Working directory the agent is operating in. */
  cwd?: string;
  /** Git branch, if the session is inside a git repo. */
  branch?: string;
  /** First user prompt or empty string if unknown. */
  preview: string;
  /** When the adapter first saw this session. */
  startedAt: IsoTimestamp;
  /** Last transcript event timestamp; updated as the adapter tails. */
  lastEventAt: IsoTimestamp;
}

// ---------------------------------------------------------------------------
// Risk classification
// ---------------------------------------------------------------------------

/**
 * Risk tier for a permission request. The UI uses this to decide whether
 * to require biometric confirmation and how loudly to alert.
 *
 *  - `safe`     : read-only or no side effect (e.g. `cat`, `ls`, `grep`).
 *  - `cautious` : reversible mutation in the workspace
 *                 (e.g. write to a tracked file, `npm install`).
 *  - `risky`    : side effect outside the workspace or hard to reverse
 *                 (e.g. `git push`, `rm -rf`, network requests to third
 *                 parties).
 *  - `critical` : destructive system-level or secret-bearing action
 *                 (e.g. `sudo`, credential exfil, `chmod 777 /`).
 */
export type RiskTier = 'safe' | 'cautious' | 'risky' | 'critical';

// ---------------------------------------------------------------------------
// Transcript
// ---------------------------------------------------------------------------

/** The role of a transcript event. */
export type TranscriptRole = 'user' | 'assistant' | 'tool' | 'system';

/** A normalized transcript event. Mirrors `TranscriptEvent` in the daemon protocol. */
export interface TranscriptEvent {
  /** Monotonic per-session id, assigned by the adapter. */
  seq: number;
  /** When the agent emitted the event. */
  ts: IsoTimestamp;
  role: TranscriptRole;
  /**
   * Plain-text body. For tool events this is a one-line summary
   * (e.g. "Read src/index.ts"); the full payload goes in `meta`.
   */
  text: string;
  /** Free-form structured payload. Schema varies by `role`. */
  meta?: Readonly<Record<string, unknown>>;
}

// ---------------------------------------------------------------------------
// Permission requests
// ---------------------------------------------------------------------------

/** The action the agent is asking the operator to authorize. */
export type PermissionKind =
  | 'shell'
  | 'write_file'
  | 'edit_file'
  | 'network'
  | 'mcp_tool'
  | 'plan_acceptance'
  | 'other';

/** A single permission prompt surfaced to the operator. */
export interface PermissionRequest {
  id: PermissionRequestId;
  sessionId: SessionId;
  /** When the prompt appeared. */
  raisedAt: IsoTimestamp;
  /** Adapter-classified risk tier. */
  risk: RiskTier;
  kind: PermissionKind;
  /**
   * Short human-readable description shown in the PWA header
   * (e.g. "Run shell command", "Edit src/index.ts").
   */
  summary: string;
  /**
   * Full body to display. For `shell` this is the command;
   * for `edit_file` / `write_file` a unified diff; for `mcp_tool`
   * the tool name + JSON args.
   */
  body: string;
  /**
   * Optional structured payload (unified diff, parsed argv, etc.)
   * so the UI can render rich previews.
   */
  meta?: Readonly<Record<string, unknown>>;
  /**
   * Suggested default action if the operator does not respond before
   * the agent's own timeout. Adapters should default to `reject` for
   * anything that is not `safe`.
   */
  defaultDecision?: DecisionKind;
  /**
   * Soft deadline (ms from `raisedAt`) at which the adapter will
   * apply `defaultDecision` and unblock the agent.
   */
  timeoutMs?: number;
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

/** What the operator chose to do with a `PermissionRequest`. */
export type DecisionKind = 'allow' | 'allow_once' | 'reject' | 'defer';

/**
 * A decision made by the operator (locally or remotely). Adapters must
 * apply it to the underlying agent prompt and signal the result back
 * via `ControllerEvent` so the daemon can update its audit log.
 */
export interface Decision {
  id: PermissionRequestId;
  sessionId: SessionId;
  kind: DecisionKind;
  /** When the decision was made. */
  decidedAt: IsoTimestamp;
  /**
   * Free-form operator comment, surfaced in the audit log.
   * Never interpret it as a command.
   */
  comment?: string;
  /**
   * For `allow` only: rules that the adapter should remember for this
   * session so the operator is not re-prompted. Schema is adapter-defined;
   * `defaultRiskTier` uses a minimal subset.
   */
  remember?: RememberRule;
}

/** A remember-rule, expressed in the adapter's native vocabulary. */
export interface RememberRule {
  /** Free-form predicate, e.g. "command startsWith `npm run`". */
  match: string;
  /** TTL in seconds; 0 means "for the rest of the session". */
  ttlSec: number;
}

// ---------------------------------------------------------------------------
// Controller — the long-lived handle an adapter exposes
// ---------------------------------------------------------------------------

/** Tunable runtime knobs. */
export interface ControllerOpts {
  /** Adapter identifier, e.g. "claude-code". */
  agent: AgentKind;
  /** Hard cap on sessions to track concurrently. */
  maxSessions?: number;
  /** Hard cap on buffered events per session before flush. */
  bufferSize?: number;
  /** Flush interval for transcript events, ms. */
  flushIntervalMs?: number;
  /** Allow the adapter to skip self-signed TLS on local hooks. */
  allowInsecureLocalTls?: boolean;
}

/** Events emitted from the adapter to the daemon. */
export type ControllerEvent =
  | { type: 'session_discovered'; session: DiscoveredSession }
  | { type: 'session_gone'; sessionId: SessionId }
  | { type: 'transcript'; sessionId: SessionId; events: TranscriptEvent[] }
  | { type: 'permission_request'; request: PermissionRequest }
  | { type: 'permission_resolved'; requestId: PermissionRequestId; decision: Decision }
  | { type: 'error'; message: string; cause?: unknown };

/**
 * The handle the daemon holds while an adapter is running.
 *
 * The adapter implementation owns all native resources (file watchers,
 * child processes, sockets). The daemon only drives it through this
 * interface and consumes `ControllerEvent`s.
 */
export interface AgentController {
  /** Identifier of the agent this controller wraps. */
  readonly agent: AgentKind;

  /** Begin discovery + streaming. Idempotent. */
  start(): Promise<void>;

  /** Stop everything and release native resources. Idempotent. */
  stop(): Promise<void>;

  /**
   * Apply an operator decision to the underlying agent prompt.
   * Must resolve once the agent has unblocked (or timed out).
   */
  applyDecision(decision: Decision): Promise<void>;

  /**
   * Subscribe to controller events. Returns an unsubscribe function.
   * Subscribers MUST NOT throw; the adapter treats them as best-effort.
   */
  onEvent(handler: (event: ControllerEvent) => void): () => void;
}

// ---------------------------------------------------------------------------
// Adapter factory
// ---------------------------------------------------------------------------

/**
 * The contract every adapter implements. The daemon imports one
 * `AgentAdapter` per agent kind and constructs an `AgentController`
 * from it for each tracked session.
 */
export interface AgentAdapter {
  /** The agent kind this adapter handles, e.g. "claude-code". */
  readonly agent: AgentKind;

  /**
   * Build a fresh controller. The adapter is responsible for any
   * one-time setup (loading native bindings, opening log files).
   */
  createController(opts: ControllerOpts): AgentController;

  /**
   * Optional: classify a raw command (or prompt body) into a risk tier.
   * If the adapter does not provide one, the daemon falls back to
   * the SDK's `defaultRiskTier`.
   */
  classifyRisk?(input: string, kind: PermissionKind): RiskTier;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Conservative v0.1 α fallback risk classifier. The adapter SHOULD override
 * `AgentAdapter.classifyRisk` for anything agent-specific (e.g. Claude Code
 * tool names). This default is intentionally dumb and only safe to use as
 * a last resort.
 *
 * Rules (in order):
 *   - empty input                         -> `safe`
 *   - contains `sudo`, `rm -rf /`, `mkfs` -> `critical`
 *   - matches `curl|wget|nc ` to non-localhost -> `risky`
 *   - starts with `rm `                   -> `risky`
 *   - starts with `git push` / `git reset --hard` -> `risky`
 *   - shell command that writes outside cwd is `risky` (best-effort)
 *   - everything else                     -> `cautious`
 */
export function defaultRiskTier(input: string): RiskTier {
  const cmd = input.trim();
  if (cmd.length === 0) return 'safe';

  // Critical: privilege escalation or destructive system ops.
  if (/\b(?:sudo|su\s+|doas)\b/.test(cmd)) return 'critical';
  if (/\brm\s+-rf?\s+\//.test(cmd)) return 'critical';
  if (/\b(?:mkfs|dd\s+if=|chmod\s+-\s?R?\s*777|shutdown|reboot|halt)\b/.test(cmd)) {
    return 'critical';
  }

  // Risky: outbound network to anything but loopback.
  if (/\b(?:curl|wget|nc|netcat)\b/.test(cmd) && !/127\.0\.0\.1|localhost/.test(cmd)) {
    return 'risky';
  }

  // Risky: destructive git / file ops.
  if (/^\s*rm\s+/.test(cmd)) return 'risky';
  if (/^\s*git\s+push\b/.test(cmd)) return 'risky';
  if (/^\s*git\s+reset\s+--hard\b/.test(cmd)) return 'risky';
  if (/^\s*git\s+clean\s+-?f?d/.test(cmd)) return 'risky';

  // Cautious: anything that looks like a write or install.
  if (/^\s*(npm|pnpm|yarn|bun)\s+(install|add|remove|uninstall)\b/.test(cmd)) {
    return 'cautious';
  }
  if (/^\s*(pip|pipx|uv)\s+install\b/.test(cmd)) return 'cautious';
  if (/^\s*(apt|brew|apk|yum|dnf)\s+(install|remove|purge)\b/.test(cmd)) {
    return 'cautious';
  }
  if (/>\s*[^\s|>]/.test(cmd)) return 'cautious'; // shell redirect

  // Read-only commands are safe.
  if (/^\s*(cat|less|head|tail|ls|find|grep|rg|awk|sed\s+-n|echo|printf)\b/.test(cmd)) {
    return 'safe';
  }

  // Unknown: be conservative.
  return 'cautious';
}

// ---------------------------------------------------------------------------
// Version
// ---------------------------------------------------------------------------

/** SDK version, mirrors `package.json`. */
export const SDK_VERSION = '0.1.0-alpha.0';
