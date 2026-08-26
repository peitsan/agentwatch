// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §8.4
// opencode adapter. Deepest integration: plug into
// packages/interaction/approval/ (opencode's own approval layer) and
// expose a full Controller (takeover + sendUserMessage) when the opencode
// process is reachable via its local IPC socket.
//
// v0.1 α STATUS: stubs only.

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

/** Default opencode config dir. */
export const OPENCODE_DIR = '.opencode';

export class OpencodeAdapter extends BaseAdapter {
  readonly id: AdapterId = AdapterId.OPENCODE;
  readonly displayName = 'opencode';

  constructor(configDir: string) {
    super(configDir);
  }

  discover(): AsyncIterable<DiscoveredSession> {
    this.throwNotImplemented('discover');
  }

  // TODO(v0.2): install the AgentWatch approval plugin via opencode's
  // plugin manifest (~/.opencode/plugins/agentwatch.ts).
  async registerHook(_hookUrl: string): Promise<void> {
    this.throwNotImplemented('registerHook');
  }

  async unregisterHook(): Promise<void> {
    this.throwNotImplemented('unregisterHook');
  }

  // TODO(v0.2): parse the opencode approval plugin's event payload.
  parsePermissionRequest(_hookBody: unknown): PermissionRequest | null {
    this.throwNotImplemented('parsePermissionRequest');
  }

  // TODO(v0.2): emit opencode's expected ack/decision shape.
  formatPermissionResponse(_req: PermissionRequest, _decision: Decision): unknown {
    this.throwNotImplemented('formatPermissionResponse');
  }

  getTranscriptPath(_sessionId: string): string {
    this.throwNotImplemented('getTranscriptPath');
  }

  parseTranscriptDelta(_jsonl: string): Iterable<TranscriptEvent> {
    this.throwNotImplemented('parseTranscriptDelta');
  }

  // Controller via opencode's IPC.
  async *createController(_opts: ControllerOpts): AsyncIterable<ControllerEvent> {
    this.throwNotImplemented('createController');
  }

  async sendUserMessage(_msg: string): Promise<void> {
    this.throwNotImplemented('sendUserMessage');
  }

  protected baseDir(): string {
    return join(this.configDir, OPENCODE_DIR);
  }
}
