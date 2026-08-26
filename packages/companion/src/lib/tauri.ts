// Platform detection: are we running inside the Tauri shell or in a
// regular browser (during `vite dev`)?

export function isTauri(): boolean {
  return (
    typeof window !== 'undefined' &&
    // Tauri 2.x exposes a `__TAURI_INTERNALS__` symbol on the window.
    '__TAURI_INTERNALS__' in window
  )
}
