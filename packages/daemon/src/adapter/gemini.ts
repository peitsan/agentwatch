// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §8.3
// Gemini CLI adapter. v1 is "observe + emergency kill" only — no
// PreToolUse interception. Hook protocol is unstable, so we just
// subscribe to PostToolUse events for visibility and rely on
// `panic` (RFC §5.2) to terminate if needed.
//
// v0.1 α STATUS: stubs only.

import { join } from 'node:path';

import { AdapterId, BaseAdapter } from './base.js';
import type {
  Decision,
  DiscoveredSession,
  PermissionRequest,
  TranscriptEvent,
} from './base.js';

/** Default Gemini CLI config dir. */
export const GEMINI_DIR = '.gemini';

export class GeminiCliAdapter extends BaseAdapter {
  readonly id: AdapterId = AdapterId.GEMINI_CLI;
  readonly displayName = 'Gemini CLI';

  constructor(configDir: string) {
    super(configDir);
  }

  discover(): AsyncIterable<DiscoveredSession> {
    this.throwNotImplemented('discover');
  }

  // TODO(v0.2): install PostToolUse observer. v1 cannot block.
  async registerHook(_hookUrl: string): Promise<void> {
    this.throwNotImplemented('registerHook');
  }

  async unregisterHook(): Promise<void> {
    this.throwNotImplemented('unregisterHook');
  }

  // Gemini v1: no PreToolUse; this always returns null and the hook
  // server routes the request straight to a "deny & log" path.
  parsePermissionRequest(_hookBody: unknown): PermissionRequest | null {
    return null;
  }

  formatPermissionResponse(_req: PermissionRequest, _decision: Decision): unknown {
    this.throwNotImplemented('formatPermissionResponse');
  }

  getTranscriptPath(_sessionId: string): string {
    this.throwNotImplemented('getTranscriptPath');
  }

  parseTranscriptDelta(_jsonl: string): Iterable<TranscriptEvent> {
    this.throwNotImplemented('parseTranscriptDelta');
  }

  protected baseDir(): string {
    return join(this.configDir, GEMINI_DIR);
  }
}
