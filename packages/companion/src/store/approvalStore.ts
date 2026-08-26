// approvalStore — the heart of the Companion approval loop.
//
// After pairing, the Companion keeps a persistent WebSocket to the relay
// (registered as a `companion` peer) via the shared relayHub. When a
// Coding Agent (opencode / Claude Code / Codex) calls
// `agentwatch_request_approval`, the MCP server pushes an
// `approval_request` frame through the relay to this device. This store:
//   1. receives the frame, decodes the blob, queues the request;
//   2. surfaces a system notification ("quick approve");
//   3. lets the UI call `respond()` which sends an `approval_response`
//      frame back through the relay, which the MCP server resolves into
//      an APPROVED / DENIED answer for the agent.
//
// Blob schema mirrors the daemon/MCP side:
//   in : { kind:'approval_request', request_id, tool, args, preview, risk, queued_at }
//   out: { kind:'approval_response', request_id, decision:'allow'|'deny', note? }

import { create } from 'zustand'
import { onFrame, onLinkState, sendFrame, startRelayHub, stopRelayHub, type LinkState } from '../lib/relayHub'
import { showNotification, ensureNotificationPermission } from '../lib/notification'

export interface PendingApproval {
  requestId: string
  tool: string
  args: Record<string, unknown>
  preview: string
  risk: string
  queuedAt: number
  status: 'pending' | 'allow' | 'deny' | 'timeout'
  note?: string
  from: string
}

interface ApprovalState {
  linkState: LinkState
  connected: boolean
  pending: PendingApproval[]
  /** requestId currently open in the Approval screen (null = home). */
  activeId: string | null
  error: string | null

  start: () => Promise<void>
  stop: () => void
  openApproval: (id: string) => void
  closeApproval: () => void
  respond: (requestId: string, decision: 'allow' | 'deny', note?: string) => void
  clearError: () => void
}

let unsubFrame: (() => void) | null = null
let unsubState: (() => void) | null = null
let started = false

export const useApprovalStore = create<ApprovalState>((set, get) => ({
  linkState: 'idle',
  connected: false,
  pending: [],
  activeId: null,
  error: null,

  start: async () => {
    if (started) return
    const ok = await startRelayHub()
    if (!ok) {
      set({ error: 'not paired' })
      return
    }
    started = true
    set({ error: null })

    unsubFrame = onFrame((_frame, body) => {
      if (typeof body !== 'object' || body === null) return
      const b = body as Record<string, unknown>
      if (b['kind'] !== 'approval_request') return

      const req: PendingApproval = {
        requestId: String(b['request_id'] ?? ''),
        tool: String(b['tool'] ?? 'unknown'),
        args: (b['args'] as Record<string, unknown>) ?? {},
        preview: String(b['preview'] ?? ''),
        risk: String(b['risk'] ?? 'high'),
        queuedAt: Number(b['queued_at'] ?? Date.now()),
        status: 'pending',
        from: String(_frame.from ?? ''),
      }
      if (!req.requestId) return
      if (get().pending.some((p) => p.requestId === req.requestId)) return
      set((s) => ({ pending: [...s.pending, req] }))
      void showNotification({
        title: `AgentWatch: approve ${req.tool}?`,
        body: req.preview.slice(0, 120),
        tag: `approval-${req.requestId}`,
      })
    })

    unsubState = onLinkState((s) => {
      set({ linkState: s, connected: s === 'open' })
    })

    // Best-effort: ask for notification permission on startup so the
    // first approval can alert immediately.
    void ensureNotificationPermission()
  },

  stop: () => {
    unsubFrame?.()
    unsubState?.()
    unsubFrame = null
    unsubState = null
    stopRelayHub()
    started = false
    set({ linkState: 'idle', connected: false })
  },

  openApproval: (id) => set({ activeId: id }),
  closeApproval: () => set({ activeId: null }),
  clearError: () => set({ error: null }),

  respond: (requestId, decision, note) => {
    const req = get().pending.find((p) => p.requestId === requestId)
    if (!req) return
    const body = {
      kind: 'approval_response',
      request_id: requestId,
      decision,
      ...(note ? { note } : {}),
    }
    const ok = sendFrame(req.from, body)
    if (ok) {
      set((s) => ({
        pending: s.pending.map((p) =>
          p.requestId === requestId ? { ...p, status: decision, note } : p,
        ),
      }))
    }
  },
}))