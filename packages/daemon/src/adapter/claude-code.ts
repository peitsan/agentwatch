// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §8.1
// Claude Code adapter. Hook protocol: writes ~/.claude/settings.local.json
// with PreToolUse / PostToolUse hooks pointing at the local hook server
// (127.0.0.1:random/permission). Controller mode uses the Claude Agent SDK.
//
// v0.1 α STATUS: stubs only; constructor + id/displayName work, all
// protocol methods throw.

import { join } from 'node:path';

import { AdapterId, BaseAdapter } from './base.js';
import type {
  ControllerEvent,
  ControllerOpts,
  Decision,
  DiscoveredSession,
  PermissionRequest,
  TranscriptEvent,
} from './base.js';

/** Default Claude Code settings path under $HOME. */
export const CLAUDE_SETTINGS_PATH = '.claude/settings.local.json';

export class ClaudeCodeAdapter extends BaseAdapter {
  readonly id: AdapterId = AdapterId.CLAUDE_CODE;
  readonly displayName = 'Claude Code';

  constructor(configDir: string) {
    super(configDir);
  }

  // TODO(v0.2): real discovery — read ~/.claude/projects/*/sessions-index.json
  // and pair with `ps`/`pgrep` to find the parent PID.
  discover(): AsyncIterable<DiscoveredSession> {
    this.throwNotImplemented('discover');
  }

  // TODO(v0.2): write ~/.claude/settings.local.json with PreToolUse matcher
  // "Bash|Edit|Write|MultiEdit" pointing at `${hookUrl}/permission`.
  async registerHook(_hookUrl: string): Promise<void> {
    this.throwNotImplemented('registerHook');
  }

  // TODO(v0.2): clear the hooks block (or delete the file) on shutdown.
  async unregisterHook(): Promise<void> {
    this.throwNotImplemented('unregisterHook');
  }

  // TODO(v0.2): parse Claude's `PreToolUse` payload; compute fingerprint;
  // return null for events we shouldn't intercept (e.g. Notification).
  parsePermissionRequest(_hookBody: unknown): PermissionRequest | null {
    this.throwNotImplemented('parsePermissionRequest');
  }

  // TODO(v0.2): emit Claude's expected `hookSpecificOutput.permissionDecision`
  // shape ("allow" | "deny" | "ask") plus `permissionDecisionReason`.
  formatPermissionResponse(_req: PermissionRequest, _decision: Decision): unknown {
    this.throwNotImplemented('formatPermissionResponse');
  }

  // TODO(v0.2): map sessionId → ~/.claude/projects/<encoded-cwd>/<id>.jsonl.
  getTranscriptPath(_sessionId: string): string {
    this.throwNotImplemented('getTranscriptPath');
  }

  // TODO(v0.2): streaming JSONL tail → TranscriptEvent.
  parseTranscriptDelta(_jsonl: string): Iterable<TranscriptEvent> {
    this.throwNotImplemented('parseTranscriptDelta');
  }

  // Controller via Claude Agent SDK. See packages/adapter-sdk.
  async *createController(_opts: ControllerOpts): AsyncIterable<ControllerEvent> {
    this.throwNotImplemented('createController');
  }

  async sendUserMessage(_msg: string): Promise<void> {
    this.throwNotImplemented('sendUserMessage');
  }

  /** Resolve ~/.claude/settings.local.json for the current user. */
  protected settingsPath(): string {
    // v0.1 α placeholder: real implementation uses os.homedir().
    return join(this.configDir, CLAUDE_SETTINGS_PATH);
  }
}
