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

  constructor(opts: HookServerOptions) {
    super({ captureRejections: true });
    this.host = opts.host;
    this.port = opts.port;
    this.configDir = opts.configDir;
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
    if (method === 'POST' && url === '/permission') {
      this.respondJson(res, 501, {
        ok: false,
        error: 'hook-server /permission is not implemented in v0.1 α (see RFC 001 §5.1)',
      });
      return;
    }
    this.respondJson(res, 404, { ok: false, error: `no route for ${method} ${url}` });
  }

  private respondJson(res: ServerResponse, status: number, body: unknown): void {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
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
