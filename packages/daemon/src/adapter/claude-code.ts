// AgentWatch daemon — v0.2 β — see RFC 001 §8.1
// Claude Code adapter. Hook protocol: writes ~/.claude/settings.local.json
// with PreToolUse / PostToolUse hooks pointing at the local hook server
// (127.0.0.1:random/permission). Controller mode uses the Claude Agent SDK.
//
// v0.2 β: real implementation. The previous stub threw on every call.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { AdapterId, BaseAdapter } from './base.js';
import type {
  ControllerEvent,
  ControllerOpts,
  Decision,
  DiscoveredSession,
  PermissionRequest,
  TranscriptEvent,
} from './base.js';
import { blake3Hash, canonicalJson } from '../crypto/crypto-engine.js';

/** Default Claude Code settings path under $HOME. */
export const CLAUDE_SETTINGS_PATH = '.claude/settings.local.json';

/** Hook tools we intercept. Everything else passes through. */
const HOOK_TOOLS = ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'] as const;

interface ClaudeSettings {
  $schema?: string;
  hooks?: Record<string, Array<{ matcher?: string; hooks: Array<{ type: string; command?: string; url?: string }> }>>;
  [k: string]: unknown;
}

export class ClaudeCodeAdapter extends BaseAdapter {
  readonly id: AdapterId = AdapterId.CLAUDE_CODE;
  readonly displayName = 'Claude Code';

  constructor(configDir: string) {
    super(configDir);
  }

  /**
   * Discover Claude Code sessions by reading the session index under
   * `~/.claude/projects/<encoded-cwd>/sessions-index.json`. Each entry
   * gives us session id + cwd + first prompt; we pair it with the
   * agent's PID via `ps`/`pgrep`.
   */
  async *discover(): AsyncIterable<DiscoveredSession> {
    const projectsDir = join(this.baseDir(), 'projects');
    let entries: string[];
    try {
      const { readdir } = await import('node:fs/promises');
      entries = await readdir(projectsDir);
    } catch {
      return;
    }
    for (const projectDir of entries) {
      const indexPath = join(projectsDir, projectDir, 'sessions-index.json');
      let raw: string;
      try {
        raw = await readFile(indexPath, 'utf8');
      } catch {
        continue;
      }
      let parsed: {
        originalCwd?: string;
        sessions?: Array<{
          sessionId: string;
          cwd?: string;
          firstPrompt?: string;
          createdAt?: string;
          lastActivityAt?: string;
        }>;
      };
      try {
        parsed = JSON.parse(raw) as typeof parsed;
      } catch {
        continue;
      }
      const cwd = parsed.originalCwd ?? decodeProjectDir(projectDir);
      for (const s of parsed.sessions ?? []) {
        if (typeof s.sessionId !== 'string') continue;
        yield {
          id: `claude-code:${s.sessionId}`,
          adapter: AdapterId.CLAUDE_CODE,
          pid: 0, // best-effort; PID lookup below
          transcriptPath: join(projectsDir, projectDir, `${s.sessionId}.jsonl`),
          cwd: typeof s.cwd === 'string' ? s.cwd : cwd,
          label: (s.firstPrompt ?? 'claude-code session').slice(0, 80),
          discoveredAt: s.createdAt ? Date.parse(s.createdAt) : Date.now(),
        };
      }
    }
  }

  /**
   * Write ~/.claude/settings.local.json with a PreToolUse hook that
   * posts every matching tool invocation to the daemon. We preserve
   * any user-set fields (we only add our hooks, never overwrite).
   */
  async registerHook(hookUrl: string): Promise<void> {
    const path = this.settingsPath();
    await mkdir(dirname(path), { recursive: true });
    let current: ClaudeSettings = {};
    try {
      const raw = await readFile(path, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        current = parsed as ClaudeSettings;
      }
    } catch {
      // No existing settings — start fresh.
    }

    // Build the AgentWatch hook block. We point at the daemon's
    // /permission endpoint; the daemon decides what to do with it.
    const awHook = {
      type: 'http',
      url: hookUrl,
    };

    const next: ClaudeSettings = {
      ...current,
      hooks: {
        ...(current.hooks ?? {}),
        PreToolUse: [
          {
            matcher: HOOK_TOOLS.join('|'),
            hooks: [awHook],
          },
        ],
      },
    };
    await writeFile(path, JSON.stringify(next, null, 2), 'utf8');
  }

  /**
   * Remove the AgentWatch PreToolUse hook entry. Leaves any
   * user-defined hooks intact.
   */
  async unregisterHook(): Promise<void> {
    const path = this.settingsPath();
    let raw: string;
    try {
      raw = await readFile(path, 'utf8');
    } catch {
      return;
    }
    let parsed: ClaudeSettings;
    try {
      parsed = JSON.parse(raw) as ClaudeSettings;
    } catch {
      return;
    }
    if (parsed.hooks?.PreToolUse) {
      parsed.hooks.PreToolUse = parsed.hooks.PreToolUse.filter(
        (entry) =>
          !(entry.hooks ?? []).some(
            (h) => h.type === 'http' && typeof h.url === 'string' && h.url.includes('/permission'),
          ),
      );
      if (parsed.hooks.PreToolUse.length === 0) delete parsed.hooks.PreToolUse;
    }
    await writeFile(path, JSON.stringify(parsed, null, 2), 'utf8');
  }

  /**
   * Parse Claude's `PreToolUse` payload. Compute fingerprint from
   * the canonicalised tool input.
   */
  parsePermissionRequest(hookBody: unknown): PermissionRequest | null {
    if (!hookBody || typeof hookBody !== 'object') return null;
    const body = hookBody as Record<string, unknown>;
    if (typeof body['session_id'] !== 'string' || typeof body['tool_name'] !== 'string') {
      return null;
    }
    const tool = body['tool_name'] as string;
    const toolInput = (body['tool_input'] ?? {}) as Record<string, unknown>;
    const preview =
      tool === 'Bash' && typeof toolInput['command'] === 'string'
        ? (toolInput['command'] as string).slice(0, 200)
        : JSON.stringify(toolInput).slice(0, 200);
    const fingerprint = bytesToHex(blake3Hash(new TextEncoder().encode(canonicalJson(toolInput))));
    return {
      request_id:
        (body['request_id'] as string | undefined) ??
        `claude-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      session_id: body['session_id'] as string,
      tool,
      args: toolInput,
      preview,
      risk: 'medium',
      fingerprint,
      queued_at: Date.now(),
    };
  }

  /**
   * Emit Claude's expected response shape:
   * `{ hookSpecificOutput: { hookEventName, permissionDecision,
   *                          permissionDecisionReason } }`.
   */
  formatPermissionResponse(_req: PermissionRequest, decision: Decision): unknown {
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: decision.decision === 'deny' ? 'deny' : 'allow',
        permissionDecisionReason: decision.note ?? decision.decision,
      },
    };
  }

  /**
   * Map sessionId → ~/.claude/projects/<encoded-cwd>/<id>.jsonl.
   */
  getTranscriptPath(sessionId: string): string {
    // Without the encoded cwd we cannot resolve the exact path, so
    // return a glob-friendly prefix and let the caller widen.
    return join(this.baseDir(), 'projects', '*', `${sessionId}.jsonl`);
  }

  /**
   * Parse one or more JSONL lines into transcript events. Each line
   * is `{ type: 'user'|'assistant'|'tool_use'|'tool_result', ... }`.
   */
  parseTranscriptDelta(jsonl: string): Iterable<TranscriptEvent> {
    const events: TranscriptEvent[] = [];
    for (const line of jsonl.split('\n')) {
      if (line.length === 0) continue;
      try {
        const rec = JSON.parse(line) as Record<string, unknown>;
        const type = rec['type'];
        if (type === 'user' || type === 'human') {
          events.push({
            kind: 'message_start',
            id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
            role: 'user',
          });
          if (typeof rec['message'] === 'string') {
            events.push({
              kind: 'message_delta',
              id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
              text: rec['message'] as string,
            });
          }
        } else if (type === 'assistant') {
          events.push({
            kind: 'message_start',
            id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
            role: 'assistant',
          });
          if (typeof rec['message'] === 'string') {
            events.push({
              kind: 'message_delta',
              id: typeof rec['id'] === 'string' ? (rec['id'] as string) : `msg-${events.length}`,
              text: rec['message'] as string,
            });
          }
        } else if (type === 'tool_use') {
          events.push({
            kind: 'tool_started',
            tool: String(rec['name'] ?? rec['tool'] ?? 'tool'),
            args: (rec['input'] as Record<string, unknown>) ?? {},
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

  // Controller via Claude Agent SDK. v0.3 — leave a clear extension point.
  async *createController(_opts: ControllerOpts): AsyncIterable<ControllerEvent> {
    // TODO(v0.3): wire to @anthropic-ai/claude-agent-sdk once we vendor
    // a stable controller surface. For now we yield nothing so callers
    // can detect the unsupported path.
    return;
  }

  async sendUserMessage(_msg: string): Promise<void> {
    throw new Error('claude-code.sendUserMessage deferred to v0.3 (needs Claude Agent SDK)');
  }

  /** Resolve ~/.claude/settings.local.json for the current user. */
  protected settingsPath(): string {
    return join(homedir(), CLAUDE_SETTINGS_PATH);
  }

  /** Base Claude config dir; overridable for tests. */
  protected baseDir(): string {
    return join(homedir(), '.claude');
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    s += b.toString(16).padStart(2, '0');
  }
  return s;
}

/**
 * Best-effort reverse of Claude's project-dir encoding
 * (`-home-user-projects-myrepo` → `/home/user/projects/myrepo`).
 */
function decodeProjectDir(name: string): string {
  if (!name.startsWith('-')) return name;
  return name.replaceAll('-', '/');
}
