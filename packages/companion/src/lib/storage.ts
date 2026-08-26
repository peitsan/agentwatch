// Storage abstraction. In the Tauri shell we delegate to Rust commands
// (`store_secret` / `load_secret`) which write to `app_data_dir()`.
// In a plain browser (dev mode) we fall back to `localStorage` so the
// UI is still testable.

const SLOT_PEER = 'agentwatch.paired-device'

export interface PairedDevice {
  peerId: string
  ecdhPub: string
  ed25519Pub: string
  relayUrl: string
  /** Stable daemon peer id — RPC frames to the opencode host go `to` it. */
  daemonPeerId: string
  addedAt: number
}

export async function savePairedDevice(device: PairedDevice): Promise<void> {
  const json = JSON.stringify(device)
  await writeSecret(SLOT_PEER, json)
}

export async function loadPairedDevice(): Promise<PairedDevice | null> {
  const raw = await readSecret(SLOT_PEER)
  if (!raw) return null
  try {
    return JSON.parse(raw) as PairedDevice
  } catch {
    return null
  }
}

export async function clearPairedDevice(): Promise<void> {
  await deleteSecret(SLOT_PEER)
}

async function writeSecret(slot: string, value: string): Promise<void> {
  if (await canUseTauri()) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('store_secret', { slot, value })
  } else {
    localStorage.setItem(`aw.${slot}`, value)
  }
}

async function readSecret(slot: string): Promise<string | null> {
  if (await canUseTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      return (await invoke('load_secret', { slot })) as string
    } catch {
      return null
    }
  }
  return localStorage.getItem(`aw.${slot}`)
}

async function deleteSecret(slot: string): Promise<void> {
  if (await canUseTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('delete_secret', { slot })
    } catch {
      // ignore
    }
  } else {
    localStorage.removeItem(`aw.${slot}`)
  }
}

async function canUseTauri(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  return '__TAURI_INTERNALS__' in window
}
