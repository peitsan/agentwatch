// AgentWatch MCP server — v0.2 β — relay WebSocket client.
//
// The MCP server connects to the relay as a `daemon` peer (same protocol
// as the daemon's RelayClient). It pushes an opaque JSON `blob` inside a
// relay frame addressed to the paired Companion phone; the phone answers
// with an approval_response frame that this client resolves into an
// allow/deny decision.
//
// Frame protocol (see relay/src/ws-protocol.ts):
//   register: { type:'register', peerId, kind:'daemon', publicKey, meta? }
//   frame:    { v:1, from, to, ts, blob, nonce? }
//
// The `blob` body (base64url-encoded JSON) mirrors the daemon's
// ApprovalRequestBody / ApprovalResponseBody so the phone reuses the same
// renderer. In v0.2 β the blob is NOT encrypted (intranet-only); v0.3
// adds ChaCha20-Poly1305 per RFC §4.4.

import WebSocket from 'ws';

export interface ApprovalRequest {
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly preview: string;
  readonly risk: 'low' | 'medium' | 'high' | 'critical';
  readonly timeoutMs: number;
}

export interface ApprovalDecision {
  readonly allowed: boolean;
  readonly note?: string;
  readonly timedOut: boolean;
}

export interface RelayOptions {
  readonly url: string;
  readonly peerId: string;
  /** Id of the paired Companion phone to address frames to. */
  readonly companionPeerId: string;
}

interface ApprovalRequestFrame {
  kind: 'approval_request';
  request_id: string;
  tool: string;
  args: Record<string, unknown>;
  preview: string;
  risk: string;
  queued_at: number;
}

interface ApprovalResponseFrame {
  kind: 'approval_response';
  request_id: string;
  decision: 'allow' | 'deny';
  note?: string;
}

export class AgentWatchRelay {
  private ws: WebSocket | null = null;
  private readonly url: string;
  private readonly peerId: string;
  private readonly companionPeerId: string;
  private connected = false;
  private pending = new Map<
    string,
    { resolve: (d: ApprovalDecision) => void; timer: NodeJS.Timeout }
  >();

  constructor(opts: RelayOptions) {
    // The relay's WebSocket endpoint lives at /ws. Accept either
    // `ws://host:port` or `ws://host:port/ws` in config / env.
    this.url = opts.url.replace(/\/+$/, '').endsWith('/ws')
      ? opts.url
      : `${opts.url.replace(/\/+$/, '')}/ws`;
    this.peerId = opts.peerId;
    this.companionPeerId = opts.companionPeerId;
  }

  /** Open + register the wss connection. Resolves once the relay acks. */
  async connect(): Promise<void> {
    if (this.connected) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;

    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => {
        ws.terminate();
        reject(new Error(`relay connect timeout: ${this.url}`));
      }, 10_000);

      // Attach message handling inside the same promise so a relay ack
      // that arrives immediately after `open` is not missed. The relay
      // processes every inbound concurrently (register is async), so the
      // client MUST wait for the register ack before sending frames —
      // otherwise the frame races the register and gets refused.
      ws.on('message', (raw) => this.onMessage(raw));
      ws.on('close', () => {
        this.connected = false;
        for (const { resolve: r, timer } of this.pending.values()) {
          clearTimeout(timer);
          r({ allowed: false, timedOut: false });
        }
        this.pending.clear();
      });

      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            type: 'register',
            peerId: this.peerId,
            kind: 'daemon',
            // v0.2 β intranet placeholder — real X25519 public key lands
            // in v0.3. Must be non-empty (relay rejects empty keys).
            publicKey: 'mcp-v0.2-placeholder',
            meta: { deviceName: 'agentwatch-mcp', os: process.platform, appVersion: '0.2.0-beta' },
          }),
        );
        // Resolve when the relay acknowledges the register.
        const onAck = (raw: WebSocket.RawData): void => {
          let v: unknown;
          try {
            v = JSON.parse(raw.toString('utf8'));
          } catch {
            return; // not JSON — keep waiting
          }
          if (typeof v === 'object' && v !== null && (v as { ok?: boolean })['ok'] === true) {
            clearTimeout(t);
            ws.removeListener('message', onAck);
            this.connected = true;
            resolve();
          }
        };
        ws.on('message', onAck);
      });
      ws.on('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
  }

  /** Ensure a live connection, dialing once if needed. */
  private async ensureConnected(): Promise<void> {
    if (this.connected && this.ws?.readyState === WebSocket.OPEN) return;
    await this.connect();
  }

  /** Send an approval request and block until the phone answers or timeout. */
  async requestApproval(req: ApprovalRequest): Promise<ApprovalDecision> {
    await this.ensureConnected();
    if (!this.companionPeerId) {
      throw new Error(
        'no paired Companion peer; run `agentwatch pair` on the daemon, '
          + 'then install the AgentWatch Companion app and scan the QR',
      );
    }
    const request_id = `req_${randomId()}`;
    const frame: ApprovalRequestFrame = {
      kind: 'approval_request',
      request_id,
      tool: req.tool,
      args: req.args,
      preview: req.preview,
      risk: req.risk,
      queued_at: Date.now(),
    };
    const blob = base64Url(JSON.stringify(frame));

    return new Promise<ApprovalDecision>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(request_id);
        resolve({ allowed: false, timedOut: true });
      }, req.timeoutMs);
      this.pending.set(request_id, { resolve, timer });
      this.ws!.send(
        JSON.stringify({
          v: 1,
          from: this.peerId,
          to: this.companionPeerId,
          ts: Date.now(),
          blob,
        }),
      );
    });
  }

  /** Fire-and-forget notification (no wait). */
  async notify(n: { title: string; body: string }): Promise<void> {
    await this.ensureConnected();
    if (!this.companionPeerId) {
      throw new Error('no paired Companion peer; run `agentwatch pair` first');
    }
    const blob = base64Url(
      JSON.stringify({ kind: 'notify', title: n.title, body: n.body, ts: Date.now() }),
    );
    this.ws!.send(
      JSON.stringify({ v: 1, from: this.peerId, to: this.companionPeerId, ts: Date.now(), blob }),
    );
  }

  status(): { connected: boolean; pendingApprovals: number } {
    return { connected: this.connected, pendingApprovals: this.pending.size };
  }

  private onMessage(raw: WebSocket.RawData): void {
    let value: unknown;
    try {
      value = JSON.parse(raw.toString('utf8'));
    } catch {
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const v = value as Record<string, unknown>;
    if (v['v'] !== 1 || typeof v['blob'] !== 'string') return;

    let body: unknown;
    try {
      body = JSON.parse(decodeBase64Url(v['blob']));
    } catch {
      return;
    }
    const msg = body as Record<string, unknown>;
    if (msg['kind'] === 'approval_response') {
      const resp = msg as unknown as ApprovalResponseFrame;
      const pending = this.pending.get(resp.request_id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(resp.request_id);
      pending.resolve({
        allowed: resp.decision === 'allow',
        note: resp.note,
        timedOut: false,
      });
    }
  }

  async dispose(): Promise<void> {
    for (const { timer } of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
  }
}

function randomId(): string {
  const bytes = new Uint8Array(8);
  const crypto = globalThis.crypto;
  if (crypto?.getRandomValues) crypto.getRandomValues(bytes);
  else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function base64Url(s: string): string {
  return Buffer.from(s, 'utf8').toString('base64url');
}

function decodeBase64Url(s: string): string {
  return Buffer.from(s, 'base64url').toString('utf8');
}
