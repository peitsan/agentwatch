// AgentWatch Companion - Tauri 2.x frontend entry.
// v0.2 beta: intranet only, no auth, no FCM. The shell is identical to
// packages/pwa but the key-store IPC is via the Rust backend instead of
// IndexedDB, and the deep-link entry point is `agentwatch://pair?p=...`.
//
// Approval loop: after pairing, App starts the approvalStore's persistent
// relay socket. Inbound `approval_request` frames are queued + notify the
// OS; the user taps Allow/Deny on the Approval screen and the decision is
// sent back through the relay to the MCP server (opencode / Codex etc.).

import { useEffect, useState } from 'react'
import { Pair } from './components/Pair'
import { Home } from './components/Home'
import { Approval } from './components/Approval'
import { Sessions } from './components/Sessions'
import { isTauri } from './lib/tauri'
import { deepLinkBus } from './lib/deepLink'
import { loadPairedDevice } from './lib/storage'
import { useApprovalStore } from './store/approvalStore'
import { useOpencodeStore } from './store/opencodeStore'

type Screen = 'loading' | 'pair' | 'home' | 'approval' | 'sessions'

export function App() {
  const [screen, setScreen] = useState<Screen>('loading')
  const [pendingPair, setPendingPair] = useState<string | null>(null)
  const [pendingApprovalId, setPendingApprovalId] = useState<string | null>(null)

  const start = useApprovalStore((s) => s.start)
  const stop = useApprovalStore((s) => s.stop)
  const pending = useApprovalStore((s) => s.pending)
  const activeId = useApprovalStore((s) => s.activeId)
  const openApproval = useApprovalStore((s) => s.openApproval)
  const closeApproval = useApprovalStore((s) => s.closeApproval)

  const opencodeInit = useOpencodeStore((s) => s.init)
  const opencodeReset = useOpencodeStore((s) => s.reset)

  // 1) On mount: check whether the app is already paired.
  useEffect(() => {
    (async () => {
      const device = await loadPairedDevice()
      if (device) {
        // Paired — start the persistent relay socket that receives
        // approval requests and opencode RPC frames from the daemon.
        setScreen('home')
        start()
        opencodeInit(device.daemonPeerId)
      } else {
        setScreen('pair')
      }
    })()
  }, [start, opencodeInit])

  // 2) Wire up deep-link handler (Tauri event + browser URL fallback).
  useEffect(() => {
    if (!isTauri()) return
    const unsub = deepLinkBus.on((url) => {
      if (url.startsWith('agentwatch://pair')) {
        setPendingPair(url)
        setScreen('pair')
      } else if (url.includes('/approval/')) {
        const id = url.split('/approval/')[1]?.split(/[?#]/)[0] ?? null
        if (id) {
          setPendingApprovalId(id)
          setScreen('approval')
        }
      }
    })
    return unsub
  }, [])

  // 3) A new inbound approval: surface it. If the user is on Home we jump
  //    straight into the Approval screen (fast approve); otherwise the
  //    Home badge / notification covers it.
  const newest = pending.length > 0 ? pending[pending.length - 1] : undefined
  useEffect(() => {
    if (newest && newest.status === 'pending' && screen === 'home' && activeId === null) {
      // Auto-open the first pending request so mobile users can react
      // immediately to the "quick approve" notification.
      openApproval(newest.requestId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.requestId])

  if (screen === 'loading') {
    return <div className="loading">AgentWatch...</div>
  }

  if (screen === 'pair') {
    return (
      <Pair
        deepLinkPayload={pendingPair}
        onPaired={async () => {
          const device = await loadPairedDevice()
          setScreen('home')
          start()
          if (device) opencodeInit(device.daemonPeerId)
        }}
      />
    )
  }

  if (screen === 'sessions') {
    return <Sessions onBack={() => setScreen('home')} />
  }

  if (screen === 'approval' || activeId) {
    const active = pending.find((p) => p.requestId === (activeId ?? pendingApprovalId))
    if (active) {
      return (
        <Approval
          approval={active}
          onBack={() => {
            closeApproval()
            setScreen('home')
          }}
        />
      )
    }
  }

  return (
    <Home
      onOpenApproval={(id) => {
        openApproval(id)
        setPendingApprovalId(id)
        setScreen('approval')
      }}
      onOpenSessions={() => setScreen('sessions')}
      onUnpair={() => {
        stop()
        opencodeReset()
        setScreen('pair')
      }}
    />
  )
}