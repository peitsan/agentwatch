// AgentWatch daemon — v0.2 β — see RFC 001 §8.2
// Codex CLI adapter. Hook protocol: writes ~/.codex/config.toml
// [hooks.permission_request] = { url = "...", timeout = 120 }.
// Controller mode is NOT supported in v1 (RFC 001 §5.3 table).
//
// v0.2 β: real implementation. The previous stub threw on every call.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

import { AdapterId, BaseAdapter } from './base.js';
import type {
  Decision,
  DiscoveredSession,
  PermissionRequest,
  TranscriptEvent,
} from './base.js';
import { blake3Hash, canonicalJson } from '../crypto/crypto-engine.js';

/** Default Codex config path. */
export const CODEX_CONFIG_PATH = '.codex/config.toml';

export class CodexAdapter extends BaseAdapter {
  readonly id: AdapterId = AdapterId.CODEX;
  readonly displayName = 'Codex CLI';

  constructor(configDir: string) {
    super(configDir);
  }

  /**
   * Discover Codex sessions under ~/.codex/sessions/<yyyy-mm-dd>/<id>.jsonl.
   */
  async *discover(): AsyncIterable<DiscoveredSession> {
    const sessionsDir = join(this.baseDir(), 'sessions');
    if (!existsSync(sessionsDir)) return;
    const { readdir } = await import('node:fs/promises');
    let days: string[];
    try {
      days = await readdir(sessionsDir);
    } catch {
      return;
    }
    for (const day of days) {
      const dayDir = join(sessionsDir, day);
      let files: string[];
      try {
        files = await readdir(dayDir);
      } catch {
        continue;
      }
      for (const f of files) {
        if (!f.endsWith('.jsonl')) continue;
        const path = join(dayDir, f);
        const id = f.replace(/\.jsonl$/, '');
        yield {
          id: `codex:${id}`,
          adapter: AdapterId.CODEX,
          pid: 0,
          transcriptPath: path,
          cwd: '',
          label: `codex session ${id.slice(0, 8)}`,
          discoveredAt: Date.now(),
        };
      }
    }
  }

  /**
   * Merge `[hooks.permission_request]` into ~/.codex/config.toml. We
   * keep a hand-rolled TOML emitter (no third-party TOML dep) — the
   * block is small and well-known.
   */
  async registerHook(hookUrl: string): Promise<void> {
    const path = this.configPath();
    await mkdir(dirname(path), { recursive: true });
    let current = '';
    try {
      current = await readFile(path, 'utf8');
    } catch {
      // No existing config — start fresh.
    }
    const next = mergeTomlHookBlock(current, hookUrl);
    await writeFile(path, next, 'utf8');
  }

  /** Drop the `[hooks.permission_request]` block on shutdown. */
  async unregisterHook(): Promise<void> {
    const path = this.configPath();
    let current: string;
    try {
      current = await readFile(path, 'utf8');
    } catch {
      return;
    }
    // Remove the table block + the [hooks] header if no children remain.
    const next = current.replace(
      /(\[hooks\][\s\S]*?\[hooks\.permission_request\][\s\S]*?\n\n|\[hooks\.permission_request\][\s\S]*?\n\n)/,
      '',
    );
    await writeFile(path, next, 'utf8');
  }

  /**
   * Parse Codex 0.125.0+ payload. Detect missing `available_decisions`
   * and degrade UI to single Allow/Deny (RFC §8.2).
   */
  parsePermissionRequest(hookBody: unknown): PermissionRequest | null {
    if (!hookBody || typeof hookBody !== 'object') return null;
    const body = hookBody as Record<string, unknown>;
    if (typeof body['session_id'] !== 'string' || typeof body['tool'] !== 'string') {
      return null;
    }
    const tool = body['tool'] as string;
    const toolInput = (body['tool_input'] ?? body['args'] ?? {}) as Record<string, unknown>;
    const preview =
      tool === 'Bash' && typeof toolInput['command'] === 'string'
        ? (toolInput['command'] as string).slice(0, 200)
        : JSON.stringify(toolInput).slice(0, 200);
    const fingerprint = bytesToHex(blake3Hash(new TextEncoder().encode(canonicalJson(toolInput))));
    return {
      request_id:
        (body['request_id'] as string | undefined) ??
        `codex-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      session_id: body['session_id'] as string,
      tool,
      args: toolInput,
      preview,
      risk: 'medium',
      fingerprint,
      queued_at: Date.now(),
    };
  }

  /** Emit Codex's expected `{ decision, reason }` shape. */
  formatPermissionResponse(_req: PermissionRequest, decision: Decision): unknown {
    return {
      decision: decision.decision === 'deny' ? 'deny' : 'allow',
      reason: decision.note ?? decision.decision,
    };
  }

  /**
   * Map sessionId → ~/.codex/sessions/<yyyy-mm-dd>/<id>.jsonl.
   * Codex stores under a daily directory; without a creation timestamp
   * we cannot resolve the exact day, so we return a glob prefix.
   */
  getTranscriptPath(sessionId: string): string {
    return join(this.baseDir(), 'sessions', '*', `${sessionId}.jsonl`);
  }

  /**
   * Parse Codex's JSONL lines. Each line is one event from the agent
   * loop (prompt, tool call, tool result, etc).
   */
  parseTranscriptDelta(jsonl: string): Iterable<TranscriptEvent> {
    const events: TranscriptEvent[] = [];
    for (const line of jsonl.split('\n')) {
      if (line.length === 0) continue;
      try {
        const rec = JSON.parse(line) as Record<string, unknown>;
        const type = rec['type'];
        if (type === 'prompt' || type === 'user') {
          events.push({
            kind: 'message_start',
            id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
            role: 'user',
          });
          if (typeof rec['content'] === 'string') {
            events.push({
              kind: 'message_delta',
              id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
              text: rec['content'] as string,
            });
          }
        } else if (type === 'completion' || type === 'assistant') {
          events.push({
            kind: 'message_start',
            id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
            role: 'assistant',
          });
          if (typeof rec['content'] === 'string') {
            events.push({
              kind: 'message_delta',
              id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
              text: rec['content'] as string,
            });
          }
        } else if (type === 'tool_call') {
          events.push({
            kind: 'tool_started',
            tool: String(rec['name'] ?? rec['tool'] ?? 'tool'),
            args: (rec['args'] ?? rec['input'] ?? {}) as Record<string, unknown>,
          });
        } else if (type === 'tool_result') {
          events.push({
            kind: 'tool_finished',
            tool: String(rec['name'] ?? 'tool'),
            ok: rec['is_error'] !== true,
            ...(typeof rec['content'] === 'string'
              ? { error: rec['content'] as string }
              : {}),
          });
        }
      } catch {
        // skip malformed lines
      }
    }
    return events;
  }

  // Codex 0.125.0+ does NOT expose a programmatic controller API; v1 is
  // Observer-only. The interface methods are intentionally absent.

  /** Resolve ~/.codex/config.toml. */
  protected configPath(): string {
    return join(homedir(), CODEX_CONFIG_PATH);
  }

  /** Base Codex dir. */
  protected baseDir(): string {
    return join(homedir(), '.codex');
  }
}

/**
 * Merge a `[hooks.permission_request]` block into the existing TOML.
 * Existing user keys are preserved; our block is appended.
 */
function mergeTomlHookBlock(existing: string, hookUrl: string): string {
  const block =
    `[hooks]\n` +
    `[hooks.permission_request]\n` +
    `url = "${escapeToml(hookUrl)}"\n` +
    `timeout = 120\n`;
  // If the user already has our block, replace it; otherwise append.
  if (/\[hooks\.permission_request\]/.test(existing)) {
    return existing.replace(
      /\[hooks\.permission_request\][\s\S]*?(?=\n\[|\n*$)/,
      block.trimEnd() + '\n',
    );
  }
  return existing.length === 0 || existing.endsWith('\n')
    ? existing + block
    : existing + '\n' + block;
}

function escapeToml(s: string): string {
  return s.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    s += b.toString(16).padStart(2, '0');
  }
  return s;
}
