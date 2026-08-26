/**
 * v0.2 β — see RFC 001 §5, §6.2, §7.1, §9.2
 *
 * Session store. Wires the WebSocket transport (`ws/client.ts`) to the
 * crypto primitives (`store/crypto.ts`) and persists the connection
 * state in `platform/storage.ts` so the user's pairing survives a
 * page reload.
 *
 * State surfaced to the UI:
 *   - `connectionStatus` / `wsConnected`: ws lifecycle
 *   - `currentSessionId`: which session is in focus
 *   - `sessions`:           active session list (daemon-driven)
 *   - `pendingApprovals`:   pending approval requests
 *   - `peerId`:             our device id (stored in IndexedDB)
 *
 * Actions the UI calls:
 *   - `connect(relayUrl)`: open ws, register with the daemon
 *   - `register(peerId, publicKey)`: hand a freshly-generated keypair
 *     to the daemon over the encrypted channel
 *   - `handleIncomingMessage(msg)`: dispatch by `msg.type`
 *   - `sendDecision(id, decision)`: encrypt + send back; if ws is
 *     closed, enqueue to IndexedDB and replay on reconnect
 */
import { create } from 'zustand';
import { WsClient } from '../ws/client';
import {
  decode,
  encode,
  makeEnvelope,
  type ProtocolEnvelope,
} from '../ws/protocol';
import {
  generateEcdhP256KeyPair,
  exportPublicKeyRaw,
  type EcdhKeyPair,
  type Ed25519KeyPair,
} from './crypto';
import { generateEd25519KeyPair } from './crypto';
import { ensureServiceWorker, requestPermission, subscribe as pushSubscribe } from '../platform/push';
import {
  hasPairedDevice,
  listPending,
  listPairings,
  queuePending,
  removePending,
  savePairing,
  type PairingRecord,
} from '../platform/storage';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export type RiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type SessionStatus = 'active' | 'idle' | 'finished';

export type AgentType = 'claude' | 'codex' | 'gemini' | 'opencode';

export type SessionSummary = {
  readonly id: string;
  readonly title: string;
  readonly agent: AgentType;
  readonly status: SessionStatus;
  readonly riskTier: RiskTier;
  readonly lastActivityAt: number;
  readonly unreadCount: number;
};

export type PendingApproval = {
  readonly id: string;
  readonly sessionId: string;
  readonly tool: string;
  readonly summary: string;
  readonly riskTier: RiskTier;
  readonly createdAt: number;
  /** Optional richer payload that arrived with the approval request. */
  readonly details?: {
    readonly before?: string;
    readonly after?: string;
    readonly impact?: string;
  };
};

export type Decision = 'allow' | 'deny' | 'always-allow';

export type SessionState = {
  readonly connectionStatus: ConnectionStatus;
  readonly wsConnected: boolean;
  readonly sessions: ReadonlyArray<SessionSummary>;
  readonly activeSessionId: string | null;
  readonly currentSessionId: string | null;
  readonly pendingApprovals: ReadonlyArray<PendingApproval>;
  readonly peerId: string | null;
  readonly relayUrl: string | null;
  readonly lastError: string | null;
};

export type SessionActions = {
  setActive: (id: string | null) => void;
  setCurrentSession: (id: string | null) => void;
  appendOutput: (sessionId: string, line: string) => void;
  sendMessage: (sessionId: string, text: string) => void;
  setConnection: (status: ConnectionStatus) => void;
  setPeerId: (peerId: string | null) => void;
  panic: () => void;
  connect: (relayUrl: string) => Promise<void>;
  disconnect: () => void;
  register: (peerId: string, publicKeys: { ecdh: Uint8Array; ed25519: Uint8Array }) => void;
  handleIncomingMessage: (raw: string) => void;
  sendDecision: (
    approvalId: string,
    decision: Decision,
  ) => Promise<void>;
  enablePushNotifications: () => Promise<boolean>;
};

export type SessionStore = SessionState & SessionActions;

let ws: WsClient | null = null;
let cachedEcdh: EcdhKeyPair | null = null;
let cachedEd: Ed25519KeyPair | null = null;
let pushBootstrapped = false;

export const useSessionStore = create<SessionStore>((set, get) => ({
  connectionStatus: 'disconnected',
  wsConnected: false,
  sessions: [],
  activeSessionId: null,
  currentSessionId: null,
  pendingApprovals: [],
  peerId: null,
  relayUrl: null,
  lastError: null,

  setActive: (id) => set({ activeSessionId: id }),
  setPeerId: (peerId) => set({ peerId }),
  setCurrentSession: (id) => set({ currentSessionId: id }),

  appendOutput: (sessionId, line) => {
    void sessionId;
    void line;
    // v0.2 β: hook into the transcript cache; intentionally a no-op
    // until `useEffect` on the Session page calls it. v0.3 will move
    // the append path here.
  },

  sendMessage: (sessionId, text) => {
    const state = get();
    if (!state.wsConnected || ws === null || !ws.isOpen()) {
      // eslint-disable-next-line no-console
      console.warn('[session] sendMessage: ws not connected, dropping input');
      return;
    }
    try {
      const env = makeEnvelope({
        from: state.peerId ?? 'self',
        to: 'daemon',
        type: 'transcript.input',
        payload: { sessionId, text },
      });
      ws.send(new TextDecoder().decode(encode(env)));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[session] sendMessage failed', err);
      set({ lastError: errMsg(err) });
    }
  },

  setConnection: (status) =>
    set({ connectionStatus: status, wsConnected: status === 'connected' }),

  panic: () => {
    const state = get();
    if (ws !== null && ws.isOpen() && state.peerId !== null) {
      try {
        const env = makeEnvelope({
          from: state.peerId,
          to: 'daemon',
          type: 'panic',
          payload: { origin: 'companion' },
        });
        ws.send(new TextDecoder().decode(encode(env)));
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[session] panic: ws send failed', err);
      }
    }
    set({
      connectionStatus: 'disconnected',
      wsConnected: false,
      activeSessionId: null,
    });
  },

  connect: async (relayUrl) => {
    set({
      connectionStatus: 'connecting',
      wsConnected: false,
      relayUrl,
      lastError: null,
    });
    try {
      // Bootstrap the SW lazily so the very first page load isn't
      // blocked. Failure is non-fatal — the rest of the PWA still
      // works without push.
      if (!pushBootstrapped) {
        pushBootstrapped = true;
        void ensureServiceWorker().catch((err) => {
          // eslint-disable-next-line no-console
          console.warn('[session] SW registration failed', err);
        });
      }

      // Hydrate any stored pairing (we only support one device in
      // v0.2 β). If none, we generate a fresh ECDH + Ed25519 pair
      // and save it. The public keys get sent in `register`.
      let pairing: PairingRecord | undefined;
      try {
        const all = await listPairings();
        pairing = all[0];
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[session] listPairings failed', err);
      }
      if (!pairing) {
        const ecdh = await ensureEcdh();
        const ed = await ensureEd();
        const peerId = `companion-${cryptoRandomShort()}`;
        const ecdhPub = await exportPublicKeyRaw(ecdh.publicKey);
        const edPub = await exportPublicKeyRaw(ed.publicKey);
        pairing = {
          peerId,
          ecdhPublicKey: ecdhPub.buffer as ArrayBuffer,
          ed25519PublicKey: edPub.buffer as ArrayBuffer,
          relayUrl,
          addedAt: Date.now(),
        };
        await savePairing(pairing);
      }
      set({ peerId: pairing.peerId });

      ws = new WsClient({
        url: relayUrl,
        events: {
          onOpen: () => {
            set({ connectionStatus: 'connected', wsConnected: true, lastError: null });
            // Send the register envelope so the daemon knows our
            // pubkeys. v0.2 β uses an unencrypted envelope; v0.3
            // wraps payload in ChaCha/AEAD.
            const env = makeEnvelope({
              from: pairing!.peerId,
              to: 'daemon',
              type: 'register',
              payload: {
                ecdhPublicKey: bytesToB64(pairing!.ecdhPublicKey),
                ed25519PublicKey: bytesToB64(pairing!.ed25519PublicKey),
                role: 'companion',
                proto: 1,
              },
            });
            try {
              ws!.send(new TextDecoder().decode(encode(env)));
            } catch (err) {
              set({ lastError: errMsg(err) });
            }
            // Replay any decisions queued while offline.
            void replayPendingQueue();
          },
          onMessage: (data) => {
            get().handleIncomingMessage(data);
          },
          onClose: (code, reason) => {
            set({
              connectionStatus: 'disconnected',
              wsConnected: false,
              lastError: `ws closed ${code}${reason ? `: ${reason}` : ''}`,
            });
          },
          onError: (ev) => {
            set({
              connectionStatus: 'error',
              wsConnected: false,
              lastError: eventMessage(ev) ?? 'ws error',
            });
          },
        },
      });
      ws.connect();
    } catch (err) {
      set({ connectionStatus: 'error', wsConnected: false, lastError: errMsg(err) });
    }
  },

  disconnect: () => {
    ws?.close();
    ws = null;
    set({ connectionStatus: 'disconnected', wsConnected: false });
  },

  register: (peerId, publicKeys) => {
    if (ws === null || !ws.isOpen()) return;
    const env = makeEnvelope({
      from: peerId,
      to: 'daemon',
      type: 'register',
      payload: {
        ecdhPublicKey: bytesToB64(publicKeys.ecdh),
        ed25519PublicKey: bytesToB64(publicKeys.ed25519),
        role: 'companion',
        proto: 1,
      },
    });
    try {
      ws.send(new TextDecoder().decode(encode(env)));
    } catch (err) {
      set({ lastError: errMsg(err) });
    }
  },

  handleIncomingMessage: (raw) => {
    let env: ProtocolEnvelope;
    try {
      env = decode(new TextEncoder().encode(raw));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[session] drop malformed envelope', err);
      return;
    }
    switch (env.type) {
      case 'session.list': {
        const list = asArray(env.payload);
        if (list) {
          set({ sessions: list.filter(isSessionSummary) });
        }
        return;
      }
      case 'session.update': {
        const updated = asObject(env.payload);
        if (updated && isSessionSummary(updated)) {
          set((s) => ({
            sessions: s.sessions.map((row) =>
              row.id === updated.id ? updated : row,
            ),
          }));
        }
        return;
      }
      case 'approval.request': {
        const approval = asObject(env.payload);
        if (approval && isPendingApproval(approval)) {
          set((s) => {
            if (s.pendingApprovals.some((a) => a.id === approval.id)) return s;
            return { pendingApprovals: [...s.pendingApprovals, approval] };
          });
        }
        return;
      }
      case 'approval.ack': {
        const payload = asObject(env.payload);
        const id = payload && typeof payload.approvalId === 'string'
          ? payload.approvalId
          : null;
        if (id !== null) {
          set((s) => ({
            pendingApprovals: s.pendingApprovals.filter((a) => a.id !== id),
          }));
        }
        return;
      }
      case 'transcript.delta': {
        const payload = asObject(env.payload);
        if (!payload) return;
        const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : null;
        const text = typeof payload.text === 'string' ? payload.text : null;
        if (sessionId && text !== null) {
          get().appendOutput(sessionId, text);
        }
        return;
      }
      case 'error': {
        const payload = asObject(env.payload);
        set({ lastError: payload && typeof payload.message === 'string'
          ? payload.message
          : 'daemon error' });
        return;
      }
      default:
        // Unknown / future message types are ignored. The relay
        // contract is forward-compatible.
        return;
    }
  },

  sendDecision: async (approvalId, decision) => {
    const state = get();
    const approval = state.pendingApprovals.find((a) => a.id === approvalId);
    if (!approval) {
      // eslint-disable-next-line no-console
      console.warn('[session] sendDecision: no such approval', approvalId);
      return;
    }
    // Optimistically remove from the visible queue — the daemon's
    // `approval.ack` will confirm or restore if the send failed.
    set((s) => ({
      pendingApprovals: s.pendingApprovals.filter((a) => a.id !== approvalId),
    }));

    const env = makeEnvelope({
      from: state.peerId ?? 'self',
      to: 'daemon',
      type: 'approval.decision',
      payload: {
        approvalId,
        sessionId: approval.sessionId,
        decision,
        decidedAt: Date.now(),
      },
    });
    const wire = new TextDecoder().decode(encode(env));

    if (ws === null || !ws.isOpen()) {
      await queuePending({
        id: `${approvalId}:${Date.now()}`,
        sessionId: approval.sessionId,
        approvalId,
        decision,
        createdAt: Date.now(),
      });
      set({ lastError: 'ws offline; decision queued for replay' });
      return;
    }
    try {
      ws.send(wire);
    } catch (err) {
      // Re-queue on send failure.
      await queuePending({
        id: `${approvalId}:${Date.now()}`,
        sessionId: approval.sessionId,
        approvalId,
        decision,
        createdAt: Date.now(),
      }).catch(() => undefined);
      set({ lastError: errMsg(err) });
    }
  },

  enablePushNotifications: async () => {
    try {
      const perm = await requestPermission();
      if (perm !== 'granted') return false;
      await pushSubscribe();
      return true;
    } catch (err) {
      set({ lastError: errMsg(err) });
      return false;
    }
  },
}));

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async function ensureEcdh(): Promise<EcdhKeyPair> {
  if (cachedEcdh) return cachedEcdh;
  cachedEcdh = await generateEcdhP256KeyPair();
  return cachedEcdh;
}

async function ensureEd(): Promise<Ed25519KeyPair> {
  if (cachedEd) return cachedEd;
  cachedEd = await generateEd25519KeyPair();
  return cachedEd;
}

async function replayPendingQueue(): Promise<void> {
  try {
    const queued = await listPending();
    for (const d of queued) {
      const env = makeEnvelope({
        from: useSessionStore.getState().peerId ?? 'self',
        to: 'daemon',
        type: 'approval.decision',
        payload: {
          approvalId: d.approvalId,
          sessionId: d.sessionId,
          decision: d.decision,
          decidedAt: d.createdAt,
          replayed: true,
        },
      });
      if (ws !== null && ws.isOpen()) {
        try {
          ws.send(new TextDecoder().decode(encode(env)));
          await removePending(d.id);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn('[session] replay failed', d.id, err);
        }
      }
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[session] listPending failed', err);
  }
}

function isSessionSummary(v: unknown): v is SessionSummary {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.title === 'string' &&
    (o.agent === 'claude' ||
      o.agent === 'codex' ||
      o.agent === 'gemini' ||
      o.agent === 'opencode') &&
    (o.status === 'active' || o.status === 'idle' || o.status === 'finished') &&
    isRiskTier(o.riskTier) &&
    typeof o.lastActivityAt === 'number' &&
    typeof o.unreadCount === 'number'
  );
}

function isPendingApproval(v: unknown): v is PendingApproval {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.sessionId === 'string' &&
    typeof o.tool === 'string' &&
    typeof o.summary === 'string' &&
    isRiskTier(o.riskTier) &&
    typeof o.createdAt === 'number'
  );
}

function isRiskTier(v: unknown): v is RiskTier {
  return v === 'LOW' || v === 'MEDIUM' || v === 'HIGH' || v === 'CRITICAL';
}

function asObject(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
}

function asArray(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null;
}

function bytesToB64(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) {
    s += String.fromCharCode(bytes[i]);
  }
  return btoa(s);
}

function cryptoRandomShort(): string {
  const arr = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function eventMessage(ev: Event): string | null {
  if ('message' in ev && typeof (ev as { message?: unknown }).message === 'string') {
    return (ev as { message: string }).message;
  }
  return null;
}

function errMsg(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'unknown error';
}

export { hasPairedDevice as _hasPairedDevice };
