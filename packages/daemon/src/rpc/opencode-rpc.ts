// AgentWatch daemon — v0.2 β — bidirectional RPC dispatcher.
//
// Bridges Companion `rpc_request` frames to the local `opencode serve`
// HTTP API and returns `rpc_response` frames. Methods are namespaced
// `opencode.*` (session query / wake / message surface) plus a few
// `agentwatch.*` system methods.
//
// Wire contract (blob JSON):
//   request:  { kind:'rpc_request', call_id, method, params? }
//   response: { kind:'rpc_response', call_id, ok, result? | error? }
//
// `sendFrame(to, body)` is injected by the daemon so this module is
// transport-agnostic (unit-testable without a relay).

import { OpencodeClient, type OpencodeSessionInfo } from '../opencode/opencode-client.js';
import type { RelayClient } from '../relay/relay-client.js';

export interface RpcRequest {
  readonly kind: 'rpc_request';
  readonly call_id: string;
  readonly method: string;
  readonly params?: Record<string, unknown>;
}

export interface RpcResponse {
  readonly kind: 'rpc_response';
  readonly call_id: string;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: string;
}

export interface RpcHandlerOptions {
  readonly opencode: OpencodeClient;
  readonly relay: RelayClient;
  /** Companion peer id (paired) — frames come from this peer. */
  readonly companionPeerId: string;
}

/**
 * Validate a decoded frame body and dispatch it to the opencode bridge.
 * Returns nothing — the response is sent via the relay.
 */
export async function handleRpcFrame(
  opts: RpcHandlerOptions,
  fromPeer: string,
  body: unknown,
): Promise<void> {
  if (typeof body !== 'object' || body === null) return;
  const req = body as Partial<RpcRequest>;
  if (req.kind !== 'rpc_request' || typeof req.call_id !== 'string' || typeof req.method !== 'string') {
    return;
  }

  const { call_id, method } = req;
  const params = (req.params ?? {}) as Record<string, unknown>;

  try {
    const result = await dispatch(opts.opencode, method, params);
    opts.relay.sendFrame(fromPeer, {
      kind: 'rpc_response',
      call_id,
      ok: true,
      result,
    } satisfies RpcResponse);
  } catch (err) {
    opts.relay.sendFrame(fromPeer, {
      kind: 'rpc_response',
      call_id,
      ok: false,
      error: errorMessage(err),
    } satisfies RpcResponse);
  }
}

/** Route one RPC method to the opencode client. */
export async function dispatch(
  opencode: OpencodeClient,
  method: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    // ---------- system ----------
    case 'agentwatch.health': {
      const health = await opencode.health();
      if (!health.ok) throw new Error('opencode serve unreachable');
      return { ok: true, health };
    }

    // ---------- session query (app wake & browse) ----------
    case 'opencode.list_sessions': {
      const sessions = await opencode.listSessions();
      return { sessions };
    }
    case 'opencode.list_active': {
      const active = await opencode.listActiveSessions();
      return { active };
    }
    case 'opencode.get_session': {
      const id = requireString(params, 'sessionID');
      const session = await opencode.getSession(id);
      return { session: summarize(session) };
    }
    case 'opencode.session_children': {
      const id = requireString(params, 'sessionID');
      const children = await opencode.sessionChildren(id);
      return { children };
    }
    case 'opencode.session_events': {
      const id = requireString(params, 'sessionID');
      const limit = typeof params.limit === 'number' ? Math.min(Math.max(params.limit, 1), 200) : 50;
      const events = await opencode.sessionEvents(id, limit);
      return { events };
    }

    // ---------- session control (wake / fork / abort) ----------
    case 'opencode.create_session': {
      const session = await opencode.createSession({
        title: optionalString(params, 'title'),
        cwd: optionalString(params, 'cwd'),
        model: optionalString(params, 'model'),
        parentID: optionalString(params, 'parentID'),
      });
      return { session: summarize(session) };
    }
    case 'opencode.wake_session': {
      // If the session exists, return it; otherwise create it. This is
      // the Companion's "唤醒会话" primitive.
      const id = requireString(params, 'sessionID');
      let session: OpencodeSessionInfo;
      try {
        session = await opencode.getSession(id);
      } catch {
        session = await opencode.createSession({
          title: optionalString(params, 'title'),
          cwd: optionalString(params, 'cwd'),
          model: optionalString(params, 'model'),
        });
      }
      return { session: summarize(session), resumed: true };
    }
    case 'opencode.fork_session': {
      const id = requireString(params, 'sessionID');
      const session = await opencode.forkSession(id, {
        title: optionalString(params, 'title'),
        model: optionalString(params, 'model'),
      });
      return { session: summarize(session) };
    }
    case 'opencode.abort_session': {
      const id = requireString(params, 'sessionID');
      await opencode.abortSession(id);
      return { aborted: true, sessionID: id };
    }

    // ---------- message surface ----------
    case 'opencode.send_message': {
      const id = requireString(params, 'sessionID');
      const text = requireString(params, 'text');
      const timeout = typeof params.timeout === 'number' ? params.timeout : undefined;
      const message = await opencode.promptSync(id, text, { timeout });
      return { message };
    }
    case 'opencode.prompt_async': {
      const id = requireString(params, 'sessionID');
      const text = requireString(params, 'text');
      const noReply = params.noReply === true;
      const request = await opencode.promptAsync(id, text, { noReply, timeout: 5_000 });
      return { request };
    }

    // ---------- permission / question answers ----------
    case 'opencode.reply_permission': {
      const id = requireString(params, 'sessionID');
      const requestId = requireString(params, 'requestID');
      const reply = requirePermReply(params);
      await opencode.replyPermission(id, requestId, reply);
      return { replied: true, sessionID: id, requestID: requestId, reply };
    }
    case 'opencode.reply_question': {
      const id = requireString(params, 'sessionID');
      const requestId = requireString(params, 'requestID');
      const answers = requireRecord(params, 'answers');
      await opencode.replyQuestion(id, requestId, answers);
      return { replied: true, sessionID: id, requestID: requestId };
    }
    case 'opencode.reject_question': {
      const id = requireString(params, 'sessionID');
      const requestId = requireString(params, 'requestID');
      await opencode.rejectQuestion(id, requestId);
      return { rejected: true, sessionID: id, requestID: requestId };
    }

    default:
      throw new Error(`unknown RPC method: ${method}`);
  }
}

function summarize(session: OpencodeSessionInfo): OpencodeSessionInfo {
  // Strip heavy message bodies from list views; keep identity + timestamps.
  return {
    id: session.id,
    title: session.title,
    directory: session.directory,
    parentID: session.parentID,
    model: session.model,
    time: session.time,
    version: session.version,
    share: session.share,
  };
}

function requireString(params: Record<string, unknown>, key: string): string {
  const v = params[key];
  if (typeof v !== 'string' || v.length === 0) {
    throw new Error(`missing string param: ${key}`);
  }
  return v;
}

function optionalString(params: Record<string, unknown>, key: string): string | undefined {
  const v = params[key];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function requireRecord(params: Record<string, unknown>, key: string): Record<string, unknown> {
  const v = params[key];
  if (typeof v !== 'object' || v === null) throw new Error(`missing object param: ${key}`);
  return v as Record<string, unknown>;
}

function requirePermReply(params: Record<string, unknown>): 'once' | 'always' | 'reject' {
  const v = params.reply;
  if (v !== 'once' && v !== 'always' && v !== 'reject') {
    throw new Error(`invalid reply (expected once|always|reject): ${String(v)}`);
  }
  return v;
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}