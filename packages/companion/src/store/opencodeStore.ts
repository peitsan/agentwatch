// opencodeStore — the Companion's remote-control surface for opencode.
//
// Using the same shared relay socket as the approval loop, this store
// lets the phone:
//   - browse the sessions on the opencode host (list / active / detail)
//   - wake / create / fork / abort a session
//   - send a message or prompt into a session
//   - subscribe to opencode's SSE events (session.idle, todo.updated,
//     permission.v2.asked, …) pushed through the daemon
//
// Protocol: rpc_request / rpc_response frames through the relay to the
// daemon's opencode bridge. The daemon peer id is persisted on the phone
// as `daemonPeerId` (set after pairing) — frames go `to` that peer.

import { create } from 'zustand'
import { onFrame, sendFrame, isReady, peerId } from '../lib/relayHub'

export interface SessionSummary {
  id: string
  title?: string
  directory?: string
  parentID?: string
  model?: { id?: string; providerID?: string }
  time?: { created?: number; updated?: number }
  version?: number
  share?: boolean
}

export interface OpencodeEvent {
  id?: string
  type: string
  properties?: { sessionID?: string; [k: string]: unknown }
  data?: Record<string, unknown>
}

interface OpencodeState {
  ready: boolean
  daemonPeerId: string
  sessions: SessionSummary[]
  active: string[]
  /** Recent opencode events (most recent first). */
  events: OpencodeEvent[]
  loading: boolean
  error: string | null

  init: (daemonPeerId: string) => void
  reset: () => void
  refresh: () => Promise<void>
  listActive: () => Promise<string[]>
  getSession: (id: string) => Promise<SessionSummary | null>
  createSession: (params?: { title?: string; cwd?: string; model?: string }) => Promise<SessionSummary | null>
  wakeSession: (id: string, params?: { title?: string }) => Promise<SessionSummary | null>
  forkSession: (id: string, params?: { title?: string }) => Promise<SessionSummary | null>
  abortSession: (id: string) => Promise<boolean>
  sendMessage: (id: string, text: string) => Promise<unknown>
  promptAsync: (id: string, text: string) => Promise<unknown>
  replyPermission: (id: string, requestId: string, reply: 'once' | 'always' | 'reject') => Promise<boolean>
  subscribe: () => Promise<boolean>
  unsubscribe: () => Promise<boolean>
  clearError: () => void
}

let seq = 0
const pending = new Map<string, { resolve: (r: unknown) => void; reject: (e: Error) => void }>()
let frameUnsub: (() => void) | null = null
let subscribed = false

export const useOpencodeStore = create<OpencodeState>((set, get) => ({
  ready: false,
  daemonPeerId: '',
  sessions: [],
  active: [],
  events: [],
  loading: false,
  error: null,

  init: (daemonPeerId) => {
    if (frameUnsub) return
    set({ ready: true, daemonPeerId })
    frameUnsub = onFrame((_frame, body) => {
      if (typeof body !== 'object' || body === null) return
      const b = body as Record<string, unknown>
      if (b['kind'] === 'rpc_response' && typeof b['call_id'] === 'string') {
        const p = pending.get(b['call_id'])
        if (!p) return
        pending.delete(b['call_id'])
        if (b['ok'] === true) p.resolve(b['result'])
        else p.reject(new Error(String(b['error'] ?? 'rpc error')))
      } else if (b['kind'] === 'opencode_event' && b['event']) {
        const ev = b['event'] as OpencodeEvent
        set((s) => ({ events: [ev, ...s.events].slice(0, 100) }))
      }
    })
  },

  reset: () => {
    frameUnsub?.()
    frameUnsub = null
    pending.clear()
    subscribed = false
    set({ ready: false, daemonPeerId: '', sessions: [], active: [], events: [], error: null })
  },

  clearError: () => set({ error: null }),

  refresh: async () => {
    const st = get()
    if (!st.daemonPeerId) return
    set({ loading: true, error: null })
    try {
      const r = (await call(st.daemonPeerId, 'opencode.list_sessions')) as { sessions: SessionSummary[] }
      set({ sessions: r.sessions ?? [] })
      const active = (await call(st.daemonPeerId, 'opencode.list_active')) as { active: string[] }
      set({ active: active.active ?? [] })
    } catch (err) {
      set({ error: (err as Error).message })
    } finally {
      set({ loading: false })
    }
  },

  listActive: async () => {
    const r = (await call(get().daemonPeerId, 'opencode.list_active')) as { active: string[] }
    return r.active ?? []
  },

  getSession: async (id) => {
    const r = (await call(get().daemonPeerId, 'opencode.get_session', { sessionID: id })) as { session: SessionSummary | null }
    return r.session ?? null
  },

  createSession: async (params) => {
    const r = (await call(get().daemonPeerId, 'opencode.create_session', params ?? {})) as { session: SessionSummary | null }
    await get().refresh()
    return r.session ?? null
  },

  wakeSession: async (id, params) => {
    const r = (await call(get().daemonPeerId, 'opencode.wake_session', { sessionID: id, ...(params ?? {}) })) as { session: SessionSummary | null }
    return r.session ?? null
  },

  forkSession: async (id, params) => {
    const r = (await call(get().daemonPeerId, 'opencode.fork_session', { sessionID: id, ...(params ?? {}) })) as { session: SessionSummary | null }
    await get().refresh()
    return r.session ?? null
  },

  abortSession: async (id) => {
    await call(get().daemonPeerId, 'opencode.abort_session', { sessionID: id })
    return true
  },

  sendMessage: async (id, text) => {
    return call(get().daemonPeerId, 'opencode.send_message', { sessionID: id, text })
  },

  promptAsync: async (id, text) => {
    return call(get().daemonPeerId, 'opencode.prompt_async', { sessionID: id, text })
  },

  replyPermission: async (id, requestId, reply) => {
    await call(get().daemonPeerId, 'opencode.reply_permission', { sessionID: id, requestID: requestId, reply })
    return true
  },

  subscribe: async () => {
    if (subscribed) return true
    await call(get().daemonPeerId, 'opencode.subscribe_events')
    subscribed = true
    return true
  },

  unsubscribe: async () => {
    if (!subscribed) return true
    await call(get().daemonPeerId, 'opencode.unsubscribe_events')
    subscribed = false
    return true
  },
}))

/** Send an rpc_request and await the matching rpc_response. */
async function call(daemonPeerId: string, method: string, params?: Record<string, unknown>): Promise<unknown> {
  if (!daemonPeerId) throw new Error('not connected to daemon')
  if (!isReady()) throw new Error('relay not connected')
  const callId = `rpc_${Date.now().toString(36)}_${(seq += 1).toString(36)}`
  const p = new Promise<unknown>((resolve, reject) => {
    pending.set(callId, { resolve, reject })
    setTimeout(() => {
      if (pending.delete(callId)) reject(new Error(`rpc timeout: ${method}`))
    }, 15_000)
  })
  const ok = sendFrame(daemonPeerId, {
    kind: 'rpc_request',
    call_id: callId,
    method,
    ...(params ? { params } : {}),
  })
  if (!ok) throw new Error('failed to send rpc_request')
  return p
}

/** The Companion's own peer id (used to identify itself). */
export function companionPeerId(): string {
  return peerId()
}