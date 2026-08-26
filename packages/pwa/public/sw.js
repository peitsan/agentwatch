// AgentWatch PWA Service Worker — v0.2 β
// RFC 001 §6.3 (Web Push fallback), §7.1

const CACHE_NAME = 'agentwatch-v0.2.0-beta'

// `vite-plugin-pwa` 的 `injectManifest` 策略会在构建时把
// precache manifest 数组注入到 `self.__WB_MANIFEST`。install 阶段
// 用 `cache.addAll(self.__WB_MANIFEST)` 预缓存所有静态资源。
// 引用必须发生在副作用路径上,否则 ESM 构建的 minifier 会
// 把 `self.__WB_MANIFEST` 当未引用表达式 tree-shake 掉,
// workbox 注入就会失败 ("injection-point-not-found")。
// 这里把它实际用在 install 监听器里,既满足构建要求,
// 又完成了 PWA 的 precache。
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(self.__WB_MANIFEST))
      .catch(() => undefined)
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

// 监听 push 事件
self.addEventListener('push', (event) => {
  if (!event.data) return
  let payload
  try {
    payload = event.data.json()
  } catch {
    payload = { title: 'AgentWatch', body: event.data.text() }
  }

  const title = payload.title || 'AgentWatch'
  const options = {
    body: payload.body || 'You have a pending approval',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.approvalId || 'agentwatch-push',
    data: payload,
    requireInteraction: payload.risk === 'CRITICAL' || payload.risk === 'HIGH',
    actions: [
      { action: 'allow', title: 'Allow' },
      { action: 'deny', title: 'Deny' },
    ],
  }

  event.waitUntil(
    self.registration.showNotification(title, options)
  )
})

// 监听通知点击
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const approvalId = event.notification.data?.approvalId
  const url = approvalId ? `/approval/${approvalId}` : '/'

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.endsWith(url) && 'focus' in client) {
          return client.focus()
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url)
      }
    })
  )
})

// 监听通知按钮点击（Allow/Deny）
self.addEventListener('notificationaction', (event) => {
  const action = event.action
  const data = event.notification.data || {}
  const approvalId = data.approvalId
  if (!approvalId) return

  // 发消息到主页面让 store 处理
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      client.postMessage({
        type: 'push-action',
        action,
        approvalId,
        ts: Date.now(),
      })
    }
  })
  event.notification.close()
})
