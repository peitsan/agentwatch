/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Session store: tracks active sessions, current connection status, and the
 * last selected session id. v0.1 hydrates with mock data; v0.2 wires the
 * encrypted WebSocket channel in `ws/client.ts` and replaces mock data.
 */
import { create } from 'zustand';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export type RiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type SessionStatus = 'active' | 'idle' | 'finished';

export type SessionSummary = {
  readonly id: string;
  readonly title: string;
  readonly agent: 'claude' | 'codex' | 'gemini' | 'opencode';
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
};

export type SessionState = {
  readonly connectionStatus: ConnectionStatus;
  readonly sessions: ReadonlyArray<SessionSummary>;
  readonly activeSessionId: string | null;
  readonly pendingApprovals: ReadonlyArray<PendingApproval>;
};

export type SessionActions = {
  setActive: (id: string | null) => void;
  appendOutput: (sessionId: string, line: string) => void;
  sendMessage: (sessionId: string, text: string) => void;
  setConnection: (status: ConnectionStatus) => void;
  panic: () => void;
};

export type SessionStore = SessionState & SessionActions;

const MOCK_SESSIONS: ReadonlyArray<SessionSummary> = [
  {
    id: 's-1',
    title: 'Refactor auth middleware',
    agent: 'claude',
    status: 'active',
    riskTier: 'MEDIUM',
    lastActivityAt: Date.now() - 12_000,
    unreadCount: 1,
  },
  {
    id: 's-2',
    title: 'Generate API docs',
    agent: 'codex',
    status: 'idle',
    riskTier: 'LOW',
    lastActivityAt: Date.now() - 240_000,
    unreadCount: 0,
  },
];

const MOCK_APPROVALS: ReadonlyArray<PendingApproval> = [
  {
    id: 'a-1',
    sessionId: 's-1',
    tool: 'Bash',
    summary: 'rm -rf node_modules && pnpm install',
    riskTier: 'HIGH',
    createdAt: Date.now() - 5_000,
  },
];

export const useSessionStore = create<SessionStore>((set) => ({
  connectionStatus: 'disconnected',
  sessions: MOCK_SESSIONS,
  activeSessionId: null,
  pendingApprovals: MOCK_APPROVALS,

  setActive: (id) => set({ activeSessionId: id }),

  appendOutput: (sessionId, line) => {
    // v0.1 α: no-op placeholder. v0.2 will append to a ring buffer keyed by sessionId.
    void sessionId;
    void line;
  },

  sendMessage: (sessionId, text) => {
    // v0.1 α: no-op placeholder. v0.2 will encrypt and forward over wss.
    void sessionId;
    void text;
  },

  setConnection: (status) => set({ connectionStatus: status }),

  panic: () => {
    // v0.1 α: only flips status. v0.2 will broadcast a panic command over wss.
    set({ connectionStatus: 'disconnected', activeSessionId: null });
  },
}));
