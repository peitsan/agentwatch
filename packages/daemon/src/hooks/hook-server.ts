// AgentWatch daemon — v0.2 β — see RFC 001 §5.1
// Local HTTP server bound to 127.0.0.1 that Coding Agents
// (Claude Code / Codex / opencode) POST permission requests to.
//
// Endpoints:
//   POST /permission    — Coding Agent → daemon (RFC 001 §8.x)
//   POST /simulate      — dev helper: synthesise a request without an agent
//   GET  /healthz       — liveness
//   GET  /status        — JSON snapshot
//   GET  /pair-qr       — pairing JSON (delegated to provider)
//   GET  /pair-status   — has a Companion paired?
//
// v0.2 β: real flow — policy engine evaluates, optional Companion roundtrip,
// decision (with signature) is verified, audit entry is appended, response
// is shaped to the agent's expected wire format.

import { EventEmitter } from 'node:events';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { blake3Hash, canonicalJson } from '../crypto/crypto-engine.js';
import { verifyDecision, fromBase64Url } from '../crypto/decision-sig.js';

import type { PermissionRequest } from '../adapter/base.js';
import type { PolicyEngine } from '../policy/policy-engine.js';
import { PolicyVerdict } from '../policy/policy-engine.js';
import type { AuditWriter } from '../audit/audit-writer.js';
import type { SessionManager } from '../sessions/session-manager.js';

export interface HookServerOptions {
  readonly host: string;
  readonly port: number;
  readonly configDir: string;
  /** Resolved peer list (peer_id → pubkey) for decision verification. */
  readonly peers?: ReadonlyMap<string, { readonly pub_ed25519: string }>;
  /** Optional policy engine. When present, /permission routes through it. */
  readonly policyEngine?: PolicyEngine;
  /** Optional audit writer. When present, every decision is appended. */
  readonly auditWriter?: AuditWriter;
  /** Optional session manager. When present, decisions are recorded on the
   *  active session so transcript-side observers see the verdict. */
  readonly sessionManager?: SessionManager;
  /** Optional Companion wait: called for PROMPT verdicts. Resolves to the
   *  Companion's response (already parsed), or null on timeout. */
  readonly awaitCompanion?: (req: PermissionRequest, timeoutMs: number) => Promise<{
    decision: 'allow' | 'deny' | 'always_allow';
    sig: string;
    device_id: string;
    note?: string;
    nonce: string;
    ts: number;
  } | null>;
  /** Companion wait timeout (ms). Default 120 000. */
  readonly companionTimeoutMs?: number;
  /**
   * Called for `GET /pair-qr` — returns the JSON the Companion webui
   * needs to render a pairing QR. `undefined` disables the endpoint.
   */
  readonly pairQrProvider?: () => Promise<{
    qrPayload: string;
    sas: string;
    relay: string;
    daemon_peer_id: string;
  } | null>;
  /**
   * Called for `GET /pair-status` — whether a Companion has paired with
   * this daemon and, if so, its peer id. `undefined` disables the endpoint.
   */
  readonly pairStatusProvider?: () => Promise<{
    paired: boolean;
    peer_id?: string;
    paired_at?: number;
  } | null>;
}

export interface PermissionEvent {
  readonly request: PermissionRequest;
  /** Final verdict + decision after policy + Companion roundtrip. */
  readonly verdict: string;
  readonly decidedAt: number;
}

interface PendingRequest {
  readonly request: PermissionRequest;
  readonly responseShape: 'claude-code' | 'opencode';
  resolve(decision: {
    decision: 'allow' | 'deny' | 'always_allow';
    sig?: string;
    device_id?: string;
    note?: string;
  }): void;
  reject(err: Error): void;
}

/**
 * v0.2 β: real server. Uses node:http with no Express dependency
 * (RFC 001 §5.1 explicitly: "Hook HTTP 用原生 node:http, 无 Express 依赖").
 */
export class HookServer extends EventEmitter {
  readonly host: string;
  readonly port: number;
  readonly configDir: string;
  private readonly peers?: ReadonlyMap<string, { readonly pub_ed25519: string }>;
  private readonly policyEngine?: PolicyEngine;
  private readonly auditWriter?: AuditWriter;
  private readonly sessionManager?: SessionManager;
  private readonly awaitCompanion?: HookServerOptions['awaitCompanion'];
  private readonly companionTimeoutMs: number;
  private readonly pairQrProvider?: HookServerOptions['pairQrProvider'];
  private readonly pairStatusProvider?: HookServerOptions['pairStatusProvider'];

  private server: Server | null = null;
  private boundPort: number | null = null;
  private readonly pending = new Map<string, PendingRequest>();

  constructor(opts: HookServerOptions) {
    super({ captureRejections: true });
    this.host = opts.host;
    this.port = opts.port;
    this.configDir = opts.configDir;
    this.peers = opts.peers;
    this.policyEngine = opts.policyEngine;
    this.auditWriter = opts.auditWriter;
    this.sessionManager = opts.sessionManager;
    this.awaitCompanion = opts.awaitCompanion;
    this.companionTimeoutMs = opts.companionTimeoutMs ?? 120_000;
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

  /**
   * Submit a Companion decision for a pending request. Called by the
   * relay-client when an `approval_response` frame arrives. The decision
   * is verified against the registered peer's pubkey before being
   * accepted. Returns true on success, false on rejection.
   */
  submitCompanionDecision(
    requestId: string,
    body: {
      decision: 'allow' | 'deny' | 'always_allow';
      sig: string;
      device_id: string;
      note?: string;
      nonce: string;
      ts: number;
    },
  ): boolean {
    const pending = this.pending.get(requestId);
    if (!pending) return false;

    // Verify the signature when we know the peer.
    if (this.peers !== undefined) {
      const peer = this.peers.get(body.device_id);
      if (peer === undefined) {
        pending.reject(new Error(`unknown peer ${body.device_id}`));
        this.pending.delete(requestId);
        return false;
      }
      const pubkey = fromBase64Url(peer.pub_ed25519);
      const sig = fromBase64Url(body.sig);
      const result = verifyDecision(
        {
          kind: 'approval_response',
          decision:
            body.decision === 'always_allow' ? 'always_allow' : body.decision,
          request_id: requestId,
          nonce: body.nonce,
          ts: body.ts,
          device_id: body.device_id,
          sig: body.sig,
          ...(body.note !== undefined ? { note: body.note } : {}),
        },
        sig,
        pubkey,
      );
      if (!result.ok) {
        pending.reject(new Error(`decision rejected: ${result.reason}`));
        this.pending.delete(requestId);
        return false;
      }
    }

    pending.resolve(body);
    this.pending.delete(requestId);
    return true;
  }

  /** Routes incoming HTTP requests. */
  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = req.url ?? '/';
    const method = req.method ?? 'GET';

    if (method === 'OPTIONS') {
      this.respondJson(res, 204, null);
      return;
    }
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
        pending: this.pending.size,
        policyEngine: this.policyEngine !== undefined,
        audit: this.auditWriter !== undefined,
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
    if (body === null) {
      res.end();
      return;
    }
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
   * our internal {@link PermissionRequest}. Compute a stable
   * `fingerprint = blake3-256(canonical_json(args))` so the policy
   * engine can match an always-allow rule regardless of incidental
   * field ordering.
   */
  private parseIncomingHook(raw: unknown): {
    request: PermissionRequest;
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
      const fingerprintBytes = blake3Hash(
        new TextEncoder().encode(canonicalJson(toolInput)),
      );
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
          fingerprint: bytesToHex(fingerprintBytes),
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
      const fingerprintBytes = blake3Hash(
        new TextEncoder().encode(canonicalJson(toolInput)),
      );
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
          fingerprint: bytesToHex(fingerprintBytes),
          queued_at: Date.now(),
        },
      };
    }

    return null;
  }

  /**
   * POST /permission — full flow.
   *
   *  1. Parse the agent's hook payload.
   *  2. Run the policy engine.
   *  3. If `deny` or `always-allow` — return immediately, audit, emit.
   *  4. If `prompt` — wait for Companion roundtrip (or timeout).
   *  5. Format the response in the agent's expected wire format.
   */
  private async handlePermission(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await this.readJsonBody(req);
    if (body === null) {
      this.respondJson(res, 400, { ok: false, error: 'invalid JSON body' });
      return;
    }
    const parsed = this.parseIncomingHook(body);
    if (!parsed) {
      this.respondJson(res, 400, {
        ok: false,
        error: 'unrecognized hook protocol (need Claude Code or opencode shape)',
      });
      return;
    }

    // Resolve a final decision (allow / deny / always_allow).
    const final = await this.resolveDecision(parsed.request);

    // Audit (best-effort).
    if (this.auditWriter) {
      await this.auditWriter.append({
        ts: Date.now(),
        session: parsed.request.session_id,
        type: 'permission_decision',
        fields: {
          request_id: parsed.request.request_id,
          tool: parsed.request.tool,
          preview: parsed.request.preview,
          verdict: final.verdict,
          decision: final.decision,
          via_companion: final.viaCompanion,
        },
      }).catch(() => undefined);
    }

    // Emit to the relay client (informational).
    this.emit('permission', {
      request: parsed.request,
      verdict: final.verdict,
      decidedAt: Date.now(),
    } satisfies PermissionEvent);

    // Format the response in the agent's expected wire format.
    if (parsed.responseShape === 'claude-code') {
      this.respondJson(res, 200, {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision:
            final.decision === 'deny' ? 'deny' : 'allow',
          permissionDecisionReason:
            final.note ?? `verdict=${final.verdict}`,
        },
      });
    } else {
      this.respondJson(res, 200, {
        decision:
          final.decision === 'deny' ? 'deny' : 'allow',
        reason: final.note ?? `verdict=${final.verdict}`,
      });
    }
  }

  /**
   * Run the policy engine + (optionally) wait for the Companion. Returns
   * the final decision envelope. Never throws — always returns.
   */
  private async resolveDecision(
    request: PermissionRequest,
  ): Promise<{
    decision: 'allow' | 'deny' | 'always_allow';
    verdict: string;
    note?: string;
    viaCompanion: boolean;
  }> {
    // 1. Policy engine.
    if (this.policyEngine !== undefined) {
      try {
        const policyDecision = await this.policyEngine.evaluate(request);
        if (policyDecision.verdict === PolicyVerdict.DENY) {
          return {
            decision: 'deny',
            verdict: 'deny',
            note: policyDecision.decision.note,
            viaCompanion: false,
          };
        }
        if (policyDecision.verdict === PolicyVerdict.ALWAYS_ALLOW_THIS_SESSION) {
          return {
            decision: 'allow',
            verdict: 'always-allow-this-session',
            note: policyDecision.matchedRule?.reason ?? 'matched always-allow',
            viaCompanion: false,
          };
        }
        // FALL THROUGH to Companion roundtrip (PROMPT).
      } catch (err) {
        // Policy engine failed — fall through to Companion, never block the agent.
        // eslint-disable-next-line no-console
        console.warn('[hook-server] policy engine failed:', err);
      }
    }

    // 2. Companion roundtrip.
    if (this.awaitCompanion !== undefined) {
      try {
        const result = await this.awaitCompanion(request, this.companionTimeoutMs);
        if (result !== null) {
          return {
            decision: result.decision,
            verdict: 'companion',
            ...(result.note !== undefined ? { note: result.note } : {}),
            viaCompanion: true,
          };
        }
        // Timeout — fail closed.
        return {
          decision: 'deny',
          verdict: 'companion_timeout',
          note: `Companion did not respond within ${this.companionTimeoutMs}ms`,
          viaCompanion: true,
        };
      } catch (err) {
        return {
          decision: 'deny',
          verdict: 'companion_error',
          note: err instanceof Error ? err.message : 'companion error',
          viaCompanion: true,
        };
      }
    }

    // 3. No policy, no Companion: default to "prompt" → allow. This is
    //    the legacy / first-boot path so an agent is never blocked
    //    forever; operators add a policy or pair a Companion to override.
    return {
      decision: 'allow',
      verdict: 'default_allow',
      note: 'no policy engine / Companion configured (fail-open default)',
      viaCompanion: false,
    };
  }

  /**
   * POST /simulate — v0.2 β dev helper. Same flow as /permission but
   * with a constructed request. Lets a developer trigger an approval
   * without a real Coding Agent.
   */
  private async handleSimulate(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = (await this.readJsonBody(req)) ?? {};
    const tool = ((body as Record<string, unknown>)['tool'] as string) ?? 'Bash';
    const command =
      typeof (body as Record<string, unknown>)['command'] === 'string'
        ? ((body as Record<string, unknown>)['command'] as string)
        : 'echo "simulated by agentwatch demo"';
    const sessionId =
      typeof (body as Record<string, unknown>)['sessionId'] === 'string'
        ? ((body as Record<string, unknown>)['sessionId'] as string)
        : `demo-${Date.now()}`;

    const fingerprintBytes = blake3Hash(
      new TextEncoder().encode(canonicalJson({ command })),
    );
    const request: PermissionRequest = {
      request_id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      session_id: sessionId,
      tool,
      args: { command, description: 'simulated approval request' },
      preview: command.slice(0, 200),
      risk: 'high',
      fingerprint: bytesToHex(fingerprintBytes),
      queued_at: Date.now(),
    };

    const final = await this.resolveDecision(request);

    if (this.auditWriter) {
      await this.auditWriter.append({
        ts: Date.now(),
        session: sessionId,
        type: 'simulated_permission',
        fields: {
          request_id: request.request_id,
          tool,
          verdict: final.verdict,
          decision: final.decision,
        },
      }).catch(() => undefined);
    }

    this.emit('permission', {
      request,
      verdict: final.verdict,
      decidedAt: Date.now(),
    } satisfies PermissionEvent);

    this.respondJson(res, 200, {
      ok: true,
      request_id: request.request_id,
      decision: final.decision,
      verdict: final.verdict,
      reason: final.note,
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

  /** Public: number of currently-pending Companion roundtrips. */
  pendingCount(): number {
    return this.pending.size;
  }

  async dispose(): Promise<void> {
    // Reject any pending requests so the agent unblocks instead of
    // hanging on a closed hook.
    for (const p of this.pending.values()) {
      p.reject(new Error('hook server shutting down'));
    }
    this.pending.clear();
    if (!this.server) return;
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
    this.removeAllListeners();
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
