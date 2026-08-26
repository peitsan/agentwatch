// Deep-link event bus. In the Tauri shell we listen for the
// `agentwatch://deep-link` event the Rust side emits on `on_open_url`.
// Outside the shell (browser dev) we additionally poll `window.location`
// for the URL fragment on first mount.

type Listener = (url: string) => void
const listeners = new Set<Listener>()

let started = false

export const deepLinkBus = {
  on(listener: Listener): () => void {
    listeners.add(listener)
    ensureStarted()
    return () => {
      listeners.delete(listener)
    }
  },
}

function ensureStarted() {
  if (started) return
  started = true

  // Tauri 2.x event API (dynamic import so the browser path doesn't crash).
  import('@tauri-apps/api/event')
    .then(({ listen }) =>
      listen<string[]>('agentwatch://deep-link', (event) => {
        for (const url of event.payload) {
          for (const cb of listeners) cb(url)
        }
      }),
    )
    .catch(() => {
      // not in Tauri - fine
    })
}
