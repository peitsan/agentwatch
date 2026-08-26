// approvalStore — the heart of the Companion approval loop.
//
// After pairing, the Companion keeps a persistent WebSocket to the relay
// (registered as a `companion` peer). When a Coding Agent (opencode /
// Claude Code / Codex) calls `agentwatch_request_approval`, the MCP server
// pushes an `approval_request` frame through the relay to this device.
// This store:
//   1. receives the frame, decodes the blob, and queues the request;
//   2. surfaces a system notification ("quick approve");
//   3. lets the UI call `respond()` which sends an `approval_response`
//      frame back through the relay, which the MCP server resolves into
//      an APPROVED / DENIED answer for the agent.
//
// Blob schema mirrors the daemon/MCP side:
//   in : { kind:'approval_request', request_id, tool, args, preview, risk, queued_at }
//   out: { kind:'approval_response', request_id, decision:'allow'|'deny', note? }

import { create } from 'zustand'
import { RelaySocket } from '../lib/relaySocket'
import { loadPairedDevice } from '../lib/storage'
import { showNotification, ensureNotificationPermission } from '../lib/notification'

export type LinkState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'error'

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

let socket: RelaySocket | null = null
let started = false

export const useApprovalStore = create<ApprovalState>((set, get) => {
  const handleMessage = (msg: { [k: string]: unknown }): void => {
    if (msg['v'] !== 1 || typeof msg['blob'] !== 'string') return
    let body: unknown
    try {
      body = JSON.parse(base64UrlDecode(msg['blob']))
    } catch {
      return
    }
    if (typeof body !== 'object' || body === null) return
    const b = body as Record<string, unknown>

    if (b['kind'] === 'approval_request') {
      const req: PendingApproval = {
        requestId: String(b['request_id'] ?? ''),
        tool: String(b['tool'] ?? 'unknown'),
        args: (b['args'] as Record<string, unknown>) ?? {},
        preview: String(b['preview'] ?? ''),
        risk: String(b['risk'] ?? 'high'),
        queuedAt: Number(b['queued_at'] ?? Date.now()),
        status: 'pending',
        from: String(msg['from'] ?? ''),
      }
      if (!req.requestId) return
      const already = get().pending.some((p) => p.requestId === req.requestId)
      if (already) return
      set((s) => ({ pending: [...s.pending, req] }))
      void showNotification({
        title: `AgentWatch: approve ${req.tool}?`,
        body: req.preview.slice(0, 120),
        tag: `approval-${req.requestId}`,
      })
    }
  }

  return {
    linkState: 'idle',
    connected: false,
    pending: [],
    activeId: null,
    error: null,

    start: async () => {
      if (started) return
      const device = await loadPairedDevice()
      if (!device) {
        set({ error: 'not paired' })
        return
      }
      started = true
      set({ linkState: 'connecting', error: null })

      socket = new RelaySocket(device.peerId, device.ecdhPub, 'companion')
      socket.onMessage((msg) => handleMessage(msg as { [k: string]: unknown }))
      socket.onStateChange((s) => {
        if (s === 'open') set({ linkState: 'open', connected: true })
        else if (s === 'connecting') set({ linkState: 'connecting', connected: false })
        else if (s === 'error') set({ linkState: 'error', connected: false })
        else set({ linkState: 'reconnecting', connected: false })
      })
      socket.connect(relayUrl(device.relayUrl))

      // Best-effort: ask for notification permission on startup so the
      // first approval can alert immediately.
      void ensureNotificationPermission()
    },

    stop: () => {
      socket?.close()
      socket = null
      started = false
      set({ linkState: 'idle', connected: false })
    },

    openApproval: (id) => set({ activeId: id }),
    closeApproval: () => set({ activeId: null }),
    clearError: () => set({ error: null }),

    respond: (requestId, decision, note) => {
      if (!socket) return
      const body = {
        kind: 'approval_response',
        request_id: requestId,
        decision,
        ...(note ? { note } : {}),
      }
      const ok = socket.send({
        v: 1,
        from: '',
        to: get().pending.find((p) => p.requestId === requestId)?.from ?? '',
        ts: Date.now(),
        blob: base64UrlEncode(JSON.stringify(body)),
      })
      if (ok) {
        set((s) => ({
          pending: s.pending.map((p) =>
            p.requestId === requestId ? { ...p, status: decision, note } : p,
          ),
        }))
      }
    },
  }
})

function base64UrlDecode(input: string): string {
  const padding = '='.repeat((4 - (input.length % 4)) % 4)
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + padding
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

function base64UrlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i])
  return btoa(out).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function relayUrl(url: string): string {
  return url.replace(/\/+$/, '').endsWith('/ws') ? url : `${url.replace(/\/+$/, '')}/ws`
}