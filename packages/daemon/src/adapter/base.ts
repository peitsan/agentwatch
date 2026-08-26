// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5.3, §8
// `AgentAdapter` is the abstract contract every Coding Agent must implement
// (Claude Code, Codex CLI, Gemini CLI, opencode). `BaseAdapter` provides
// the small amount of shared plumbing subclasses can reuse; concrete
// adapters live in ./claude-code.ts, ./codex.ts, ./gemini.ts, ./opencode.ts.
//
// v0.1 α STATUS: BaseAdapter is fully typed; subclasses throw on every call.

import type {
  DecisionValue,
  RiskTier,
  WssMessageType,
} from '../shared/protocol.js';

/** Identifiers matching RFC 001 §5.3 v1 adapter list. */
export const AdapterId = {
  CLAUDE_CODE: 'claude-code',
  CODEX: 'codex',
  GEMINI_CLI: 'gemini-cli',
  OPENCODE: 'opencode',
} as const;
export type AdapterId = (typeof AdapterId)[keyof typeof AdapterId];

/** A session discovered by an adapter (RFC 001 §5.2 `discovered` state). */
export interface DiscoveredSession {
  readonly id: string;
  readonly adapter: AdapterId;
  readonly pid: number;
  /** Absolute path to the JSONL transcript file (RFC 001 §5.3 #4). */
  readonly transcriptPath: string;
  /** Working directory inferred from the session. */
  readonly cwd: string;
  /** Free-form short label, e.g. "main @ repo:fix-auth". */
  readonly label: string;
  /** First-seen timestamp (ms since epoch). */
  readonly discoveredAt: number;
  /** Process tree summary; used by the injector to find the right pane. */
  readonly tty?: {
    readonly kind: 'tmux' | 'iterm' | 'wt' | 'unknown';
    readonly target: string;
  };
}

/** Parsed permission request emitted by an adapter (RFC 001 §4.4 body). */
export interface PermissionRequest {
  readonly request_id: string;
  readonly session_id: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly preview: string;
  readonly risk: RiskTier;
  readonly fingerprint: string;
  readonly queued_at: number;
}

/** Decision returned by the policy engine or a Companion client. */
export interface Decision {
  readonly decision: DecisionValue;
  readonly request_id: string;
  readonly nonce: string;
  readonly ts: number;
  readonly device_id?: string;
  readonly note?: string;
}

/** Stream of transcript deltas (RFC 001 §5.3 #4 + §9.3 200ms flush). */
export type TranscriptEvent =
  | { readonly kind: 'message_start'; readonly id: string; readonly role: 'user' | 'assistant' | 'system' | 'tool' }
  | { readonly kind: 'message_delta'; readonly id: string; readonly text: string }
  | { readonly kind: 'message_end'; readonly id: string }
  | { readonly kind: 'tool_started'; readonly tool: string; readonly args: Record<string, unknown> }
  | { readonly kind: 'tool_finished'; readonly tool: string; readonly ok: boolean; readonly error?: string }
  | { readonly kind: 'usage'; readonly input_tokens: number; readonly output_tokens: number };

/** Options for {@link AgentAdapter.createController}. */
export interface ControllerOpts {
  readonly sessionId: string;
  readonly configDir: string;
}

/** Events emitted by an active controller (RFC 001 §5.2 `controller` state). */
export type ControllerEvent = TranscriptEvent | {
  readonly kind: 'state';
  readonly state: 'attached' | 'detached' | 'replaced';
};

/**
 * The full adapter contract (RFC 001 §5.3). The two optional methods
 * (`createController`, `sendUserMessage`) are only implemented by
 * adapters whose upstream SDK supports takeover (Claude Code, opencode).
 */
export interface AgentAdapter {
  readonly id: AdapterId;
  readonly displayName: string;

  // 1. Discovery (RFC 001 §5.3 #1)
  discover(): AsyncIterable<DiscoveredSession>;

  // 2. Hook registration (RFC 001 §5.3 #2)
  registerHook(hookUrl: string): Promise<void>;
  unregisterHook(): Promise<void>;

  // 3. Permission protocol (RFC 001 §5.3 #3)
  parsePermissionRequest(hookBody: unknown): PermissionRequest | null;
  formatPermissionResponse(req: PermissionRequest, decision: Decision): unknown;

  // 4. Observer (RFC 001 §5.3 #4)
  getTranscriptPath(sessionId: string): string;
  parseTranscriptDelta(jsonl: string): Iterable<TranscriptEvent>;

  // 5. Controller (RFC 001 §5.3 #5) — optional
  createController?(opts: ControllerOpts): AsyncIterable<ControllerEvent>;
  sendUserMessage?(msg: string): Promise<void>;
}

/** Wss message kinds this adapter can produce (used by relay client). */
export interface AdapterEmittedMessage {
  readonly type: WssMessageType;
  readonly session_id: string;
}

/**
 * Abstract base. Provides common helpers and a stable `id`/`displayName`
 * binding; subclasses implement the protocol-specific bits and call
 * `throwNotImplemented` from any method they do not yet support.
 */
export abstract class BaseAdapter implements AgentAdapter {
  abstract readonly id: AdapterId;
  abstract readonly displayName: string;

  protected constructor(protected readonly configDir: string) {}

  abstract discover(): AsyncIterable<DiscoveredSession>;
  abstract registerHook(hookUrl: string): Promise<void>;
  abstract unregisterHook(): Promise<void>;
  abstract parsePermissionRequest(hookBody: unknown): PermissionRequest | null;
  abstract formatPermissionResponse(req: PermissionRequest, decision: Decision): unknown;
  abstract getTranscriptPath(sessionId: string): string;
  abstract parseTranscriptDelta(jsonl: string): Iterable<TranscriptEvent>;

  /**
   * Default `createController` is undefined; subclasses with SDK support
   * override and return an AsyncIterable. Code that needs controller
   * support must check `typeof adapter.createController === 'function'`.
   */

  /** Compute a stable fingerprint over the parsed request (blake3 in v0.2 β). */
  computeFingerprint(req: Pick<PermissionRequest, 'tool' | 'args'>): string {
    // v0.1 α: non-cryptographic placeholder. Real impl in v0.2 β uses
    // blake3(canonical_json({ tool, args })). See crypto/crypto-engine.ts.
    const tool = req.tool;
    const argsJson = JSON.stringify(req.args, Object.keys(req.args).sort());
    let h = 0;
    const s = `${tool}\u0000${argsJson}`;
    for (let i = 0; i < s.length; i++) {
      h = (h * 31 + s.charCodeAt(i)) | 0;
    }
    return `fp-${(h >>> 0).toString(16).padStart(8, '0')}`;
  }

  /** Map a tool name + args onto a coarse risk tier. */
  inferRisk(tool: string, args: Record<string, unknown>): RiskTier {
    const t = tool.toLowerCase();
    if (t === 'bash' || t === 'shell' || t === 'shell_command') {
      const cmd = typeof args['command'] === 'string' ? (args['command'] as string).trim() : '';
      // Conservative defaults; v0.2 β calls policy-engine for nuanced rules.
      if (/^(rm\s+-rf|sudo|curl\s+[^\|]+\|\s*(sh|bash)|dd\s+if=)/i.test(cmd)) return 'critical';
      if (/(npm\s+(install|uninstall)|pip\s+install|brew\s+install)/i.test(cmd)) return 'high';
      if (/(git\s+push|git\s+reset|chmod|kill)/i.test(cmd)) return 'medium';
      return 'medium';
    }
    if (t === 'edit' || t === 'write' || t === 'multiedit' || t === 'create_file') return 'medium';
    if (t === 'read' || t === 'list' || t === 'grep' || t === 'glob') return 'low';
    return 'medium';
  }

  /** Convenience: not-implemented error for stub methods. */
  protected throwNotImplemented(method: string): never {
    throw new Error(
      `Adapter ${this.id}.${method} is not implemented in v0.1 α. ` +
        `See RFC 001 §5.3 / §8 for the protocol contract.`,
    );
  }
}
