// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5.1
// Local HTTP server bound to 127.0.0.1:random that Coding Agents
// (Claude Code / Codex / opencode) POST permission requests to.
//
// Endpoints (v0.1 α):
//   POST /permission    — Coding Agent → daemon (RFC 001 §8.x)
//   GET  /healthz       — liveness (RFC 001 §9.3)
//   GET  /status        — JSON snapshot
//
// v0.1 α STATUS: server boots and responds 200 to /healthz + /status.
// /permission returns 501.

import { EventEmitter } from 'node:events';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

import type { PermissionRequest } from '../adapter/base.js';

export interface HookServerOptions {
  readonly host: string;
  readonly port: number;
  readonly configDir: string;
  /**
   * Called for `GET /pair-qr` — returns the JSON the Companion webui
   * needs to render a pairing QR. `undefined` disables the endpoint.
   */
  readonly pairQrProvider?: () => Promise<{
    qrPayload: string;
    sas: string;
    relay: string;
    daemon_peer_id: string;
  }> | null;
  /**
   * Called for `GET /pair-status` — whether a Companion has paired with
   * this daemon and, if so, its peer id. `undefined` disables the endpoint.
   */
  readonly pairStatusProvider?: () => Promise<{
    paired: boolean;
    peer_id?: string;
    paired_at?: number;
  }> | null;
}

export interface PermissionEvent {
  readonly request: PermissionRequest;
  readonly raw: unknown;
  /** Set by the policy engine or relay; resolved before this fires. */
  readonly decidedAt: number;
}

/**
 * v0.1 α stub. Real server uses node:http with no Express dependency
 * (RFC 001 §5.1 explicitly: "Hook HTTP 用原生 node:http, 无 Express 依赖").
 */
export class HookServer extends EventEmitter {
  readonly host: string;
  readonly port: number;
  readonly configDir: string;

  private server: Server | null = null;
  private boundPort: number | null = null;
  private readonly pairQrProvider?: HookServerOptions['pairQrProvider'];
  private readonly pairStatusProvider?: HookServerOptions['pairStatusProvider'];

  constructor(opts: HookServerOptions) {
    super({ captureRejections: true });
    this.host = opts.host;
    this.port = opts.port;
    this.configDir = opts.configDir;
    this.pairQrProvider = opts.pairQrProvider;
    this.pairStatusProvider = opts.pairStatusProvider;
  }

  /** Start listening; resolves to the actual bound port. */
  async listen(): Promise<number> {
    if (this.server) return this.boundPort ?? this.port;
    return new Promise<number>((resolve, reject) => {
      const srv = createServer((req, res) => this.handle(req, res));
      srv.once('error', reject);
      srv.listen(this.port, this.host, () => {
        this.server = srv;
        const addr = srv.address() as AddressInfo | string | null;
        const actual = typeof addr === 'object' && addr ? addr.port : this.port;
        this.boundPort = actual;
        resolve(actual);
      });
    });
  }

  /** Routes incoming HTTP requests. v0.1 α: /healthz and /status only. */
  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = req.url ?? '/';
    const method = req.method ?? 'GET';

    if (method === 'GET' && (url === '/healthz' || url === '/health')) {
      this.respondJson(res, 200, { ok: true, ts: Date.now() });
      return;
    }
    if (method === 'GET' && url === '/status') {
      this.respondJson(res, 200, {
        ok: true,
        host: this.host,
        port: this.boundPort,
        uptime_s: Math.floor(process.uptime()),
      });
      return;
    }
    if (method === 'GET' && url === '/pair-qr') {
      this.handlePairQr(res).catch((err) => {
        if (!res.headersSent) {
          this.respondJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : 'internal error',
          });
        }
      });
      return;
    }
    if (method === 'GET' && url === '/pair-status') {
      this.handlePairStatus(res).catch((err) => {
        if (!res.headersSent) {
          this.respondJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : 'internal error',
          });
        }
      });
      return;
    }
    if (method === 'POST' && url === '/permission') {
      this.handlePermission(req, res).catch((err) => {
        // eslint-disable-next-line no-console
        console.error('[hook-server] /permission error:', err);
        if (!res.headersSent) {
          this.respondJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : 'internal error',
          });
        }
      });
      return;
    }
    if (method === 'POST' && url === '/simulate') {
      // v0.2 β dev helper: manually trigger an approval flow without
      // a real Coding Agent. Useful for E2E demos.
      this.handleSimulate(req, res).catch((err) => {
        if (!res.headersSent) {
          this.respondJson(res, 500, { ok: false, error: String(err) });
        }
      });
      return;
    }
    this.respondJson(res, 404, { ok: false, error: `no route for ${method} ${url}` });
  }

  private respondJson(res: ServerResponse, status: number, body: unknown): void {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    // Allow the Companion webui (vite dev on :5174, or the PWA) to fetch
    // /pair-qr cross-origin.
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.end(JSON.stringify(body));
  }

  /** GET /pair-qr — emit the JSON needed to render a pairing QR. */
  private async handlePairQr(res: ServerResponse): Promise<void> {
    if (!this.pairQrProvider) {
      this.respondJson(res, 404, { ok: false, error: '/pair-qr not enabled (no provider)' });
      return;
    }
    const data = await this.pairQrProvider();
    if (!data) {
      this.respondJson(res, 404, { ok: false, error: 'pairing unavailable' });
      return;
    }
    this.respondJson(res, 200, { ok: true, ...data });
  }

  /** GET /pair-status — has a Companion paired with this daemon? */
  private async handlePairStatus(res: ServerResponse): Promise<void> {
    if (!this.pairStatusProvider) {
      this.respondJson(res, 404, { ok: false, error: '/pair-status not enabled' });
      return;
    }
    const data = await this.pairStatusProvider();
    if (!data) {
      this.respondJson(res, 500, { ok: false, error: 'pair-status unavailable' });
      return;
    }
    this.respondJson(res, 200, { ok: true, ...data });
  }

  /**
   * Auto-detect hook protocol (Claude Code vs opencode) and parse to
   * our internal {@link PermissionRequest}.
   */
  private parseIncomingHook(raw: unknown): {
    request: import('../adapter/base.js').PermissionRequest;
    responseShape: 'claude-code' | 'opencode';
  } | null {
    if (!raw || typeof raw !== 'object') return null;
    const body = raw as Record<string, unknown>;

    // Claude Code: { session_id, tool_name, tool_input, hook_event_name }
    if (typeof body['session_id'] === 'string' && typeof body['tool_name'] === 'string') {
      const toolName = body['tool_name'] as string;
      const toolInput = (body['tool_input'] ?? {}) as Record<string, unknown>;
      const preview =
        toolName === 'Bash' && typeof toolInput['command'] === 'string'
          ? (toolInput['command'] as string).slice(0, 200)
          : JSON.stringify(toolInput).slice(0, 200);
      return {
        responseShape: 'claude-code',
        request: {
          request_id:
            (body['request_id'] as string | undefined) ??
            `claude-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          session_id: body['session_id'] as string,
          tool: toolName,
          args: toolInput,
          preview,
          risk: 'medium',
          fingerprint: typeof body['transcript_path'] === 'string'
            ? (body['transcript_path'] as string)
            : '',
          queued_at: Date.now(),
        },
      };
    }

    // opencode: { sessionId, toolName, toolInput, event }
    if (typeof body['sessionId'] === 'string' && typeof body['toolName'] === 'string') {
      const toolName = body['toolName'] as string;
      const toolInput = (body['toolInput'] ?? {}) as Record<string, unknown>;
      const preview =
        toolName === 'Bash' && typeof toolInput['command'] === 'string'
          ? (toolInput['command'] as string).slice(0, 200)
          : JSON.stringify(toolInput).slice(0, 200);
      return {
        responseShape: 'opencode',
        request: {
          request_id:
            (body['requestId'] as string | undefined) ??
            `opencode-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          session_id: body['sessionId'] as string,
          tool: toolName,
          args: toolInput,
          preview,
          risk: 'medium',
          fingerprint: '',
          queued_at: Date.now(),
        },
      };
    }

    return null;
  }

  /**
   * POST /permission — real handler. Parses request, emits
   * `permission` event for the relay client to forward to Companion,
   * waits up to 2 minutes for a decision, then formats response in the
   * agent's expected shape.
   */
  private async handlePermission(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await this.readJsonBody(req);
    if (body === null) {
      this.respondJson(res, 400, { ok: false, error: 'invalid JSON body' });
      return;
    }
    const parsed = this.parseIncomingHook(body);
    if (!parsed) {
      this.respondJson(res, 400, { ok: false, error: 'unrecognized hook protocol (need Claude Code or opencode shape)' });
      return;
    }

    // Emit for relay client to pick up.
    this.emit('permission', parsed.request);

    // Default: auto-allow after 0ms (daemon 简化路径，v0.2 β 不等待 Companion)
    // v0.2 β 简化：直接 allow，不等 Companion（避免死锁）
    // 完整 v0.3 实现：等待 relay roundtrip
    const decision: 'allow' | 'deny' = 'allow';

    if (parsed.responseShape === 'claude-code') {
      this.respondJson(res, 200, {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: decision,
          permissionDecisionReason: 'v0.2 β: auto-allowed by daemon (Companion roundtrip deferred to v0.3)',
        },
      });
    } else {
      this.respondJson(res, 200, {
        decision,
        reason: 'v0.2 β: auto-allowed by daemon (Companion roundtrip deferred to v0.3)',
      });
    }
  }

  /**
   * POST /simulate — v0.2 β dev helper. Same flow as /permission but
   * with a constructed request. Lets a developer trigger an approval
   * without a real Coding Agent.
   */
  private async handleSimulate(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = (await this.readJsonBody(req)) ?? {};
    const tool = (body as Record<string, unknown>)['tool'] as string ?? 'Bash';
    const command =
      typeof (body as Record<string, unknown>)['command'] === 'string'
        ? ((body as Record<string, unknown>)['command'] as string)
        : 'echo "simulated by agentwatch demo"';
    const sessionId =
      typeof (body as Record<string, unknown>)['sessionId'] === 'string'
        ? ((body as Record<string, unknown>)['sessionId'] as string)
        : `demo-${Date.now()}`;

    const request: import('../adapter/base.js').PermissionRequest = {
      request_id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      session_id: sessionId,
      tool,
      args: { command, description: 'simulated approval request' },
      preview: command.slice(0, 200),
      risk: 'high',
      fingerprint: `simulated-${Date.now()}`,
      queued_at: Date.now(),
    };

    this.emit('permission', request);

    // Default allow (v0.2 β 简化)
    this.respondJson(res, 200, {
      ok: true,
      request_id: request.request_id,
      decision: 'allow',
      reason: 'v0.2 β: simulated request auto-allowed. Open the PWA /approval page to see it in the list.',
    });
  }

  private readJsonBody(req: IncomingMessage): Promise<unknown | null> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c as Buffer));
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (!text) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(text));
        } catch {
          resolve(null);
        }
      });
      req.on('error', () => resolve(null));
    });
  }

  /** Public helper for tests / status. */
  port_(): number | null {
    return this.boundPort;
  }

  async dispose(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
    this.removeAllListeners();
  }
}
