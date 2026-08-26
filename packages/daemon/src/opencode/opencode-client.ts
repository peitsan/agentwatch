// AgentWatch daemon — v0.2 β — opencode serve HTTP client.
//
// Talks to a local `opencode serve` (default http://localhost:4096) using
// the official opencode HTTP API (see the OpenAPI schema at
// http://localhost:4096/doc). Exposes the session / message / permission
// / question surface the Companion needs for its "wake & query sessions"
// feature, plus an SSE event stream for opencode → app notifications.
//
// This is intentionally dependency-light: plain fetch (Node 22) + a tiny
// SSE parser. No SDK import — the wire API is stable and versioned.

export interface OpencodeClientOptions {
  /** Base URL of `opencode serve`. Default http://127.0.0.1:4096 */
  readonly baseUrl?: string;
  /** Abort signals / per-request timeout for blocking calls. */
  readonly timeoutMs?: number;
}

export interface OpencodeSessionSummary {
  readonly id: string;
  readonly title?: string;
  readonly directory?: string;
  readonly parentID?: string;
  readonly model?: { id?: string; providerID?: string };
  readonly time?: { created?: number; updated?: number };
  readonly version?: number;
  readonly share?: boolean;
}

export interface OpencodeSessionInfo extends OpencodeSessionSummary {
  readonly messages?: unknown[];
  readonly info?: Record<string, unknown>;
}

export interface OpencodePart {
  readonly id: string;
  readonly sessionID: string;
  readonly agentID?: string;
  readonly type: string;
  readonly state?: string;
  readonly createdAt?: number;
  readonly completedAt?: number;
  readonly text?: string;
  readonly tool?: string;
  readonly callID?: string;
  readonly args?: unknown;
  readonly title?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface OpencodeEvent {
  readonly id?: string;
  readonly type: string;
  readonly properties?: { sessionID?: string; [k: string]: unknown };
  readonly data?: Record<string, unknown>;
  readonly durable?: { aggregateID?: string; seq?: number; version?: number };
}

export class OpencodeClient {
  readonly baseUrl: string;
  private readonly timeoutMs: number;
  private abort: AbortController | null = null;

  constructor(opts: OpencodeClientOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? 'http://127.0.0.1:4096').replace(/\/+$/, '');
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }

  /** GET /health — is the opencode server up? */
  async health(): Promise<{ ok: boolean; body?: unknown }> {
    try {
      const res = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(2000) });
      return { ok: res.ok, body: await safeJson(res) };
    } catch (err) {
      return { ok: false, body: { error: (err as Error).message } };
    }
  }

  /** GET /session — list all sessions (optionally only non-shared). */
  async listSessions(): Promise<OpencodeSessionSummary[]> {
    const res = await this.request('/session');
    return (await res.json()) as OpencodeSessionSummary[];
  }

  /** GET /session/active — currently active session ids. */
  async listActiveSessions(): Promise<string[]> {
    const res = await this.request('/session/active');
    return (await res.json()) as string[];
  }

  /** GET /session/{id} — full session (messages + info). */
  async getSession(id: string): Promise<OpencodeSessionInfo> {
    const res = await this.request(`/session/${encodeURIComponent(id)}`);
    return (await res.json()) as OpencodeSessionInfo;
  }

  /** POST /session — create a new session. */
  async createSession(params: { title?: string; cwd?: string; model?: string; parentID?: string } = {}): Promise<OpencodeSessionInfo> {
    const res = await this.request('/session', {
      method: 'POST',
      body: JSON.stringify(params),
      headers: { 'content-type': 'application/json' },
    });
    return (await res.json()) as OpencodeSessionInfo;
  }

  /** GET /session/{id}/children — child sessions. */
  async sessionChildren(id: string): Promise<OpencodeSessionSummary[]> {
    const res = await this.request(`/session/${encodeURIComponent(id)}/children`);
    return (await res.json()) as OpencodeSessionSummary[];
  }

  /** POST /session/{id}/fork — fork an existing session. */
  async forkSession(id: string, params: { title?: string; model?: string } = {}): Promise<OpencodeSessionInfo> {
    const res = await this.request(`/session/${encodeURIComponent(id)}/fork`, {
      method: 'POST',
      body: JSON.stringify(params),
      headers: { 'content-type': 'application/json' },
    });
    return (await res.json()) as OpencodeSessionInfo;
  }

  /** POST /session/{id}/abort — stop the current run. */
  async abortSession(id: string): Promise<void> {
    await this.request(`/session/${encodeURIComponent(id)}/abort`, { method: 'POST' });
  }

  /**
   * POST /session/{id}/prompt_async — push a user prompt into the
   * session and return immediately (no waiting for completion).
   */
  async promptAsync(id: string, prompt: string, opts: { noReply?: boolean; timeout?: number } = {}): Promise<{ requestID?: string }> {
    const body: Record<string, unknown> = {
      text: prompt,
      partID: crypto.randomUUID(),
      agentID: 'build',
      noReply: opts.noReply ?? false,
    };
    const res = await this.request(
      `/session/${encodeURIComponent(id)}/prompt_async`,
      { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } },
      opts.timeout ?? 30_000,
    );
    return (await safeJson(res)) as { requestID?: string };
  }

  /** POST /session/{id}/message — synchronous variant (waits for completion). */
  async promptSync(id: string, prompt: string, opts: { timeout?: number } = {}): Promise<unknown> {
    const body = {
      text: prompt,
      partID: crypto.randomUUID(),
      agentID: 'build',
      noReply: false,
    };
    const res = await this.request(
      `/session/${encodeURIComponent(id)}/message`,
      { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } },
      opts.timeout ?? this.timeoutMs,
    );
    return await safeJson(res);
  }

  /** GET /session/{id}/event — recent events for a session. */
  async sessionEvents(id: string, limit = 50): Promise<unknown[]> {
    const res = await this.request(`/session/${encodeURIComponent(id)}/event?limit=${limit}`);
    return (await res.json()) as unknown[];
  }

  /**
   * POST /session/{id}/permission/{requestID}/reply — answer a
   * permission request (once / always / reject).
   */
  async replyPermission(id: string, requestId: string, reply: 'once' | 'always' | 'reject'): Promise<void> {
    const res = await this.request(`/session/${encodeURIComponent(id)}/permission/${encodeURIComponent(requestId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ reply }),
      headers: { 'content-type': 'application/json' },
    });
    if (!res.ok) throw new Error(`permission reply failed: ${res.status}`);
  }

  /** POST /session/{id}/question/{requestID}/reply — answer an LLM question. */
  async replyQuestion(id: string, requestId: string, answers: Record<string, unknown>): Promise<void> {
    const res = await this.request(`/session/${encodeURIComponent(id)}/question/${encodeURIComponent(requestId)}/reply`, {
      method: 'POST',
      body: JSON.stringify(answers),
      headers: { 'content-type': 'application/json' },
    });
    if (!res.ok) throw new Error(`question reply failed: ${res.status}`);
  }

  /** POST /session/{id}/question/{requestID}/reject — reject an LLM question. */
  async rejectQuestion(id: string, requestId: string): Promise<void> {
    const res = await this.request(`/session/${encodeURIComponent(id)}/question/${encodeURIComponent(requestId)}/reject`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });
    if (!res.ok) throw new Error(`question reject failed: ${res.status}`);
  }

  /**
   * Subscribe to the global SSE event stream (`/event`). Calls
   * `onEvent` for every parsed event. Returns a disposer that aborts the
   * stream.
   */
  subscribeEvents(onEvent: (event: OpencodeEvent) => void, onClose?: () => void): () => void {
    this.abort?.abort();
    const controller = new AbortController();
    this.abort = controller;
    void (async () => {
      try {
        const res = await fetch(`${this.baseUrl}/event`, {
          signal: controller.signal,
          headers: { accept: 'text/event-stream' },
        });
        if (!res.ok || !res.body) {
          onClose?.();
          return;
        }
        await parseSse(res.body, (raw) => {
          try {
            const event = JSON.parse(raw) as OpencodeEvent;
            if (event && typeof event.type === 'string') onEvent(event);
          } catch {
            // ignore malformed SSE payloads
          }
        });
      } catch (err) {
        if ((err as Error).name !== 'AbortError') onClose?.();
      }
    })();
    return () => controller.abort();
  }

  private async request(path: string, init: RequestInit = {}, timeoutMs?: number): Promise<Response> {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs ?? this.timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, { ...init, signal: controller.signal });
      if (!res.ok) {
        const detail = await safeText(res);
        throw new Error(`opencode ${init.method ?? 'GET'} ${path} → ${res.status}: ${detail}`);
      }
      return res;
    } finally {
      clearTimeout(t);
    }
  }
}

async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 200);
  } catch {
    return '';
  }
}

/** Minimal SSE parser: yields event.data lines as strings. */
async function parseSse(
  body: ReadableStream<Uint8Array>,
  onData: (data: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // Split on blank-line boundaries (SSE event separator).
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (data.length > 0) onData(data);
    }
    // Handle \r\n separators too.
    while ((idx = buffer.indexOf('\r\n\r\n')) >= 0) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 4);
      const data = block
        .split('\r\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (data.length > 0) onData(data);
    }
  }
  // Flush remaining.
  if (buffer.trim().length > 0) {
    const data = buffer
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n');
    if (data.length > 0) onData(data);
  }
}