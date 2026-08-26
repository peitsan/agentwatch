// AgentWatch daemon — v0.2 β — see RFC 001 §8.4
// opencode adapter. Deepest integration: install the AgentWatch
// approval plugin into opencode's plugin manifest and hook the
// `tool.execute.before` lifecycle so every Bash/Edit tool runs are
// gated behind AgentWatch's remote approval.
//
// v0.2 β STATUS: registerHook / unregisterHook / parsePermissionRequest /
// formatPermissionResponse are implemented. discover() scans the on-disk
// session store. Controller mode (takeover via IPC) is deferred to v0.3.

import { existsSync, mkdirSync } from 'node:fs';
import { writeFile, rm, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';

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

/** Plugin filename installed into opencode's plugins dir. */
export const PLUGIN_FILE = 'agentwatch.ts';

/**
 * The AgentWatch opencode plugin source. Written to
 * `~/.opencode/plugins/agentwatch.ts`. It POSTs every pre-tool-execution
 * event to the daemon hook server and blocks (throws) when denied.
 *
 * This is emitted as a plain JS module using the opencode plugin API
 * (`tool.execute.before`), matching opencode 1.18's plugin protocol.
 */
export function pluginSource(hookUrl: string): string {
  return `// AgentWatch approval plugin — installed by \`agentwatch pair\`.
// Gate risky tool runs behind remote approval from the Companion app.
const HOOK_URL = ${JSON.stringify(hookUrl)};

export const AgentWatch = {
  'tool.execute.before': async (input) => {
    try {
      const res = await fetch(HOOK_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: input.sessionID || input.session?.id || 'unknown',
          toolName: input.tool,
          toolInput: input.args || {},
          event: 'pre-tool-use',
        }),
      });
      const body = await res.json();
      if (body && body.decision === 'deny') {
        throw new Error('Denied by AgentWatch: ' + (body.reason || 'remote approval rejected'));
      }
      // 'allow' (or any non-deny) proceeds. opencode re-invokes the
      // tool with whatever args we return; we return them unchanged.
      return input;
    } catch (err) {
      // If the daemon is unreachable, fail closed (deny) by default.
      // Operators can flip this in the plugin config for fail-open.
      throw new Error('AgentWatch unreachable: ' + (err && err.message ? err.message : err));
    }
  },
};

export default AgentWatch;
`;
}

export class OpencodeAdapter extends BaseAdapter {
  readonly id: AdapterId = AdapterId.OPENCODE;
  readonly displayName = 'opencode';

  constructor(configDir: string) {
    super(configDir);
  }

  /** Scan ~/.opencode/sessions/<id>/session.json on disk. */
  async *discover(): AsyncIterable<DiscoveredSession> {
    const sessionsDir = join(this.baseDir(), 'sessions');
    if (!existsSync(sessionsDir)) return;
    let entries;
    try {
      entries = await readdir(sessionsDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const sessionFile = join(sessionsDir, entry.name, 'session.json');
      if (!existsSync(sessionFile)) continue;
      try {
        const raw = JSON.parse(await readFile(sessionFile, 'utf8'));
        const id = typeof raw['id'] === 'string' ? raw['id'] : entry.name;
        const cwd =
          typeof raw['cwd'] === 'string'
            ? raw['cwd']
            : typeof raw['directory'] === 'string'
              ? raw['directory']
              : '';
        const label =
          typeof raw['title'] === 'string' && raw['title']
            ? raw['title']
            : `opencode session ${id.slice(0, 8)}`;
        const transcriptPath = join(sessionsDir, entry.name, 'session.json');
        yield {
          id,
          adapter: this.id,
          pid: typeof raw['pid'] === 'number' ? raw['pid'] : 0,
          transcriptPath,
          cwd,
          label,
          discoveredAt: typeof raw['time']['created'] === 'number'
            ? raw['time']['created']
            : Date.now(),
        };
      } catch {
        // skip unreadable session dirs
      }
    }
  }

  /** Install the AgentWatch plugin into opencode's plugin manifest. */
  async registerHook(hookUrl: string): Promise<void> {
    const pluginsDir = join(this.baseDir(), 'plugins');
    mkdirSync(pluginsDir, { recursive: true });
    await writeFile(join(pluginsDir, PLUGIN_FILE), pluginSource(hookUrl), 'utf8');
  }

  /** Remove the AgentWatch plugin. */
  async unregisterHook(): Promise<void> {
    const pluginPath = join(this.baseDir(), 'plugins', PLUGIN_FILE);
    if (existsSync(pluginPath)) {
      await rm(pluginPath, { force: true });
    }
  }

  /** Parse an opencode `tool.execute.before` payload into our shape. */
  parsePermissionRequest(hookBody: unknown): PermissionRequest | null {
    if (!hookBody || typeof hookBody !== 'object') return null;
    const body = hookBody as Record<string, unknown>;
    const toolName = body['toolName'] ?? body['tool'];
    const toolInput = (body['toolInput'] ?? body['args'] ?? {}) as Record<string, unknown>;
    const sessionId = (body['sessionId'] ?? body['sessionID']) as string | undefined;
    if (typeof toolName !== 'string' || toolName.length === 0) return null;

    const preview =
      toolName === 'Bash' &&
      typeof (toolInput as Record<string, unknown>)['command'] === 'string'
        ? ((toolInput as Record<string, unknown>)['command'] as string).slice(0, 200)
        : JSON.stringify(toolInput).slice(0, 200);

    return {
      request_id: `opencode-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      session_id: typeof sessionId === 'string' ? sessionId : 'unknown',
      tool: toolName,
      args: toolInput,
      preview,
      risk: this.inferRisk(toolName, toolInput),
      fingerprint: this.computeFingerprint({ tool: toolName, args: toolInput }),
      queued_at: Date.now(),
    };
  }

  /** Emit opencode's expected decision shape. */
  formatPermissionResponse(_req: PermissionRequest, decision: Decision): unknown {
    const decisionValue = decision.decision; // 'allow' | 'deny' | 'ask'
    const allow = decisionValue !== 'deny';
    return {
      decision: allow ? 'allow' : 'deny',
      reason: decision.note ?? (allow ? 'approved by AgentWatch' : 'denied by AgentWatch'),
    };
  }

  getTranscriptPath(sessionId: string): string {
    return join(this.baseDir(), 'sessions', sessionId, 'session.json');
  }

  parseTranscriptDelta(jsonl: string): Iterable<TranscriptEvent> {
    const events: TranscriptEvent[] = [];
    for (const line of jsonl.split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line);
        const type = rec['type'];
        if (type === 'message' && typeof rec['content'] === 'string') {
          events.push({
            kind: 'message_delta',
            id: String(rec['id'] ?? Date.now()),
            text: rec['content'],
          });
        } else if (type === 'tool_use') {
          events.push({
            kind: 'tool_started',
            tool: String(rec['name'] ?? rec['tool'] ?? 'tool'),
            args: rec['input'] ?? {},
          });
        }
      } catch {
        // skip malformed lines
      }
    }
    return events;
  }

  // Controller via opencode's IPC — deferred to v0.3.
  async *createController(_opts: ControllerOpts): AsyncIterable<ControllerEvent> {
    // eslint-disable-next-line no-console
    console.warn('[opencode] createController deferred to v0.3 (needs opencode IPC SDK)');
    return;
  }

  async sendUserMessage(_msg: string): Promise<void> {
    throw new Error('opencode.sendUserMessage deferred to v0.3');
  }

  protected baseDir(): string {
    return join(this.configDir, OPENCODE_DIR);
  }
}
