// Notification abstraction.
//
// Inside the Tauri shell (Android / desktop) we use the official
// tauri-plugin-notification, which maps to the Android notification
// API (POST_NOTIFICATIONS) and to system notifications on desktop.
// In a plain browser (vite dev) we fall back to the Web Notification API;
// if that is unavailable or denied we degrade silently (the in-app
// approval banner still surfaces the request).

import { isTauri } from './tauri'

export interface AppNotification {
  title: string
  body: string
  /** Optional stable tag so Android replaces rather than stacks. */
  tag?: string
}

export type NotificationSupport =
  | { kind: 'tauri' }
  | { kind: 'web'; granted: boolean }
  | { kind: 'none' }

let cachedSupport: NotificationSupport | null = null

export async function notificationSupport(): Promise<NotificationSupport> {
  if (cachedSupport) return cachedSupport
  if (isTauri()) {
    cachedSupport = { kind: 'tauri' }
    return cachedSupport
  }
  if (typeof window !== 'undefined' && 'Notification' in window) {
    const perms = Notification.permission
    if (perms === 'granted') {
      cachedSupport = { kind: 'web', granted: true }
    } else if (perms === 'denied') {
      cachedSupport = { kind: 'web', granted: false }
    } else {
      try {
        const granted = (await Notification.requestPermission()) === 'granted'
        cachedSupport = { kind: 'web', granted }
      } catch {
        cachedSupport = { kind: 'web', granted: false }
      }
    }
    return cachedSupport
  }
  cachedSupport = { kind: 'none' }
  return cachedSupport
}

/** Request notification permission (no-op when already granted / Tauri). */
export async function ensureNotificationPermission(): Promise<void> {
  const support = await notificationSupport()
  if (support.kind === 'web' && !support.granted && 'Notification' in window) {
    try {
      const granted = (await Notification.requestPermission()) === 'granted'
      cachedSupport = granted ? { kind: 'web', granted } : support
    } catch {
      // ignore
    }
  }
}

/** Fire a system-level notification, best effort. */
export async function showNotification(n: AppNotification): Promise<boolean> {
  const support = await notificationSupport()
  try {
    if (support.kind === 'tauri') {
      const { isPermissionGranted, requestPermission, sendNotification } = await import(
        '@tauri-apps/plugin-notification'
      )
      let granted = await isPermissionGranted()
      if (!granted) {
        granted = (await requestPermission()) === 'granted'
      }
      if (granted) {
        sendNotification({ title: n.title, body: n.body })
        return true
      }
      return false
    }
    if (support.kind === 'web' && support.granted && 'Notification' in window) {
      new Notification(n.title, { body: n.body, tag: n.tag, silent: false })
      return true
    }
    return false
  } catch {
    return false
  }
}