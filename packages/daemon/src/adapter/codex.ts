// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §8.2
// Codex CLI adapter. Hook protocol: writes ~/.codex/config.toml
// [hooks.permission_request] = { url = "...", timeout = 120 }.
// Controller mode is NOT supported in v1 (RFC 001 §5.3 table).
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

/** Default Codex config path. */
export const CODEX_CONFIG_PATH = '.codex/config.toml';

export class CodexAdapter extends BaseAdapter {
  readonly id: AdapterId = AdapterId.CODEX;
  readonly displayName = 'Codex CLI';

  constructor(configDir: string) {
    super(configDir);
  }

  // TODO(v0.2): discovery from ~/.codex/sessions/ + process scan.
  discover(): AsyncIterable<DiscoveredSession> {
    this.throwNotImplemented('discover');
  }

  // TODO(v0.2): write the [hooks.permission_request] table into
  // ~/.codex/config.toml; merge with existing content via TOML library.
  async registerHook(_hookUrl: string): Promise<void> {
    this.throwNotImplemented('registerHook');
  }

  // TODO(v0.2): remove the [hooks.permission_request] block on shutdown.
  async unregisterHook(): Promise<void> {
    this.throwNotImplemented('unregisterHook');
  }

  // TODO(v0.2): handle Codex 0.125.0+ payload. Detect missing
  // `available_decisions` and degrade UI to single Allow/Deny (RFC §8.2).
  parsePermissionRequest(_hookBody: unknown): PermissionRequest | null {
    this.throwNotImplemented('parsePermissionRequest');
  }

  // TODO(v0.2): emit Codex's expected `decision` field.
  formatPermissionResponse(_req: PermissionRequest, _decision: Decision): unknown {
    this.throwNotImplemented('formatPermissionResponse');
  }

  // TODO(v0.2): map sessionId → ~/.codex/sessions/<yyyy-mm-dd>/<id>.jsonl.
  getTranscriptPath(_sessionId: string): string {
    this.throwNotImplemented('getTranscriptPath');
  }

  parseTranscriptDelta(_jsonl: string): Iterable<TranscriptEvent> {
    this.throwNotImplemented('parseTranscriptDelta');
  }

  // Codex 0.125.0+ does NOT expose a programmatic controller API; v1 is
  // Observer-only. The interface methods are intentionally absent.
  // If a future Codex version adds one, override them here.

  /** Resolve ~/.codex/config.toml. */
  protected configPath(): string {
    return join(this.configDir, CODEX_CONFIG_PATH);
  }
}
