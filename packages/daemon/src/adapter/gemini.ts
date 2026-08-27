// AgentWatch daemon — v0.2 β — see RFC 001 §8.3
// Gemini CLI adapter. v1 is "observe + emergency kill" only — no
// PreToolUse interception. Hook protocol is unstable, so we just
// subscribe to PostToolUse events for visibility and rely on
// `panic` (RFC §5.2) to terminate if needed.
//
// v0.2 β: real implementation. The previous stub threw on every call.

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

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

  /**
   * Discover Gemini CLI sessions. Gemini stores under
   * `~/.gemini/tmp/<projectHash>/chats/session-*.json`.
   */
  async *discover(): AsyncIterable<DiscoveredSession> {
    const tmpDir = join(this.baseDir(), 'tmp');
    if (!existsSync(tmpDir)) return;
    const { readdir } = await import('node:fs/promises');
    let projects: string[];
    try {
      projects = await readdir(tmpDir);
    } catch {
      return;
    }
    for (const project of projects) {
      const chatsDir = join(tmpDir, project, 'chats');
      let files: string[];
      try {
        files = await readdir(chatsDir);
      } catch {
        continue;
      }
      for (const f of files) {
        if (!f.endsWith('.json')) continue;
        yield {
          id: `gemini:${project}/${f.replace(/\.json$/, '')}`,
          adapter: AdapterId.GEMINI_CLI,
          pid: 0,
          transcriptPath: join(chatsDir, f),
          cwd: '',
          label: `gemini session ${f.replace(/\.json$/, '').slice(0, 8)}`,
          discoveredAt: Date.now(),
        };
      }
    }
  }

  /**
   * Install a PostToolUse observer. v1 cannot block tool calls, so the
   * hook is informational; users rely on `agentwatch panic` for
   * emergency termination.
   */
  async registerHook(hookUrl: string): Promise<void> {
    const path = this.settingsPath();
    await mkdir(dirname(path), { recursive: true });
    let current: Record<string, unknown> = {};
    try {
      const raw = await readFile(path, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        current = parsed as Record<string, unknown>;
      }
    } catch {
      // start fresh
    }
    const next = {
      ...current,
      hooks: {
        ...((current['hooks'] as Record<string, unknown> | undefined) ?? {}),
        PostToolUse: [{ type: 'http', url: hookUrl }],
      },
    };
    await writeFile(path, JSON.stringify(next, null, 2), 'utf8');
  }

  /** Remove the PostToolUse hook. */
  async unregisterHook(): Promise<void> {
    const path = this.settingsPath();
    let raw: string;
    try {
      raw = await readFile(path, 'utf8');
    } catch {
      return;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const hooks = parsed['hooks'] as Record<string, unknown> | undefined;
    if (hooks?.['PostToolUse']) {
      delete hooks['PostToolUse'];
      if (Object.keys(hooks).length === 0) delete parsed['hooks'];
    }
    await writeFile(path, JSON.stringify(parsed, null, 2), 'utf8');
  }

  /** Gemini v1: no PreToolUse; this always returns null. */
  parsePermissionRequest(_hookBody: unknown): PermissionRequest | null {
    return null;
  }

  /** Gemini v1 has no hook response shape; emit a no-op. */
  formatPermissionResponse(_req: PermissionRequest, _decision: Decision): unknown {
    return { ignored: true };
  }

  /** Map sessionId → ~/.gemini/tmp/<project>/chats/<id>.json. */
  getTranscriptPath(sessionId: string): string {
    return join(this.baseDir(), 'tmp', '*', 'chats', `${sessionId}.json`);
  }

  /**
   * Parse Gemini's JSON-shaped session files. Each chat file is a
   * single JSON object; the messages array is what we tail.
   */
  parseTranscriptDelta(jsonl: string): Iterable<TranscriptEvent> {
    const events: TranscriptEvent[] = [];
    for (const line of jsonl.split('\n')) {
      if (line.length === 0) continue;
      try {
        const rec = JSON.parse(line) as Record<string, unknown>;
        if (rec['type'] === 'message' || rec['role'] === 'user' || rec['role'] === 'assistant') {
          const role = rec['role'] === 'user' ? 'user' : rec['role'] === 'assistant' ? 'assistant' : 'system';
          events.push({
            kind: 'message_start',
            id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
            role,
          });
          if (typeof rec['content'] === 'string') {
            events.push({
              kind: 'message_delta',
              id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
              text: rec['content'] as string,
            });
          }
        } else if (rec['type'] === 'tool_call') {
          events.push({
            kind: 'tool_started',
            tool: String(rec['name'] ?? 'tool'),
            args: (rec['args'] ?? {}) as Record<string, unknown>,
          });
        } else if (rec['type'] === 'tool_result') {
          events.push({
            kind: 'tool_finished',
            tool: String(rec['name'] ?? 'tool'),
            ok: rec['is_error'] !== true,
          });
        }
      } catch {
        // skip malformed lines
      }
    }
    return events;
  }

  protected baseDir(): string {
    return join(homedir(), GEMINI_DIR);
  }

  /** Gemini settings location. */
  private settingsPath(): string {
    return join(this.baseDir(), 'settings.json');
  }
}
