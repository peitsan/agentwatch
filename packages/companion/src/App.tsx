// AgentWatch Companion - Tauri 2.x frontend entry.
// v0.2 beta: intranet only, no auth, no FCM. The shell is identical to
// packages/pwa but the key-store IPC is via the Rust backend instead of
// IndexedDB, and the deep-link entry point is `agentwatch://pair?p=...`.

import { useEffect, useState } from 'react'
import { Pair } from './components/Pair'
import { Home } from './components/Home'
import { Approval } from './components/Approval'
import { isTauri } from './lib/tauri'
import { deepLinkBus } from './lib/deepLink'
import { loadPairedDevice } from './lib/storage'

type Screen = 'loading' | 'pair' | 'home' | 'approval'

export function App() {
  const [screen, setScreen] = useState<Screen>('loading')
  const [pendingPair, setPendingPair] = useState<string | null>(null)
  const [pendingApproval, setPendingApproval] = useState<string | null>(null)

  // 1) On mount: check whether the app is already paired.
  useEffect(() => {
    (async () => {
      const device = await loadPairedDevice()
      setScreen(device ? 'home' : 'pair')
    })()
  }, [])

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
          setPendingApproval(id)
          setScreen('approval')
        }
      }
    })
    return unsub
  }, [])

  if (screen === 'loading') {
    return <div className="loading">AgentWatch...</div>
  }

  if (screen === 'pair') {
    return (
      <Pair
        deepLinkPayload={pendingPair}
        onPaired={() => setScreen('home')}
      />
    )
  }

  if (screen === 'approval' && pendingApproval) {
    return (
      <Approval
        decisionId={pendingApproval}
        onBack={() => setScreen('home')}
      />
    )
  }

  return (
    <Home
      onOpenApproval={(id) => {
        setPendingApproval(id)
        setScreen('approval')
      }}
      onUnpair={() => setScreen('pair')}
    />
  )
}
