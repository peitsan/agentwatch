/**
 * v0.2 β — see RFC 001 §6.3, §7.1
 *
 * Web Push subscription. The companion PWA registers a service worker
 * (see `public/sw.js`) and subscribes via `pushManager.subscribe`.
 *
 * v0.2 β simplification: the VAPID public key in `VAPID_PUBLIC_KEY` is
 * a *test* key shipped with the build. Production deployments must
 * generate their own VAPID keypair (e.g. `web-push generate-vapid-keys`)
 * and inject the public key at build time. The companion currently
 * only logs the subscription — v0.3 will POST it to the daemon (or
 * `~/.agentwatch/push-subscriptions.json` via the daemon) so the
 * relay can route `you have a pending message` pushes here.
 */

const SW_PATH = '/sw.js';

export type PushKeys = {
  readonly p256dh: string;
  readonly auth: string;
};

export type PushSubscriptionInfo = {
  readonly endpoint: string;
  readonly keys: PushKeys;
  readonly expirationTime: number | null;
};

/**
 * v0.2 β test VAPID public key. REPLACE with a real key for prod.
 * The matching private key is intentionally NOT shipped.
 */
export const VAPID_PUBLIC_KEY =
  'BEl62iUYgUivxIkv69yViEuiBFaJyfmL5SuYLV2g8m4uJ8K8eKpZxYz1qVrN6ZJ8LqW0cJjKlMqN2pQrS5tUvA';

/** `Notification.permission` mirror — keeps the rest of the app DOM-free. */
export type PermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

/**
 * Ensure the service worker is registered. Idempotent. Resolves with the
 * registration so callers can use it for `pushManager.subscribe`.
 */
export async function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    throw new Error('Service workers are not available in this environment.');
  }
  const existing = await navigator.serviceWorker.getRegistration(SW_PATH);
  if (existing) return existing;
  return navigator.serviceWorker.register(SW_PATH, { scope: '/' });
}

export async function currentPermission(): Promise<PermissionState> {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission as PermissionState;
}

export async function requestPermission(): Promise<PermissionState> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  const result = await Notification.requestPermission();
  return result as PermissionState;
}

/** Subscribe the device. Caller must have already requested permission. */
export async function subscribe(): Promise<PushSubscriptionInfo> {
  const permission = await currentPermission();
  if (permission !== 'granted') {
    throw new Error(
      `Cannot subscribe: Notification.permission is "${permission}" (need "granted").`,
    );
  }
  const registration = await ensureServiceWorker();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
  });
  const info = subscriptionToInfo(subscription);
  // v0.2 β: log to console so the developer can see the endpoint
  // without wiring a daemon yet. v0.3 POSTs to the relay / daemon.
  // eslint-disable-next-line no-console
  console.info('[push] subscribed', info);
  return info;
}

export async function unsubscribe(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  const registration = await navigator.serviceWorker.getRegistration(SW_PATH);
  if (!registration) return false;
  const sub = await registration.pushManager.getSubscription();
  if (!sub) return false;
  return sub.unsubscribe();
}

export async function currentSubscription(): Promise<PushSubscriptionInfo | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration(SW_PATH);
    if (!registration) return null;
    const sub = await registration.pushManager.getSubscription();
    return sub ? subscriptionToInfo(sub) : null;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[push] currentSubscription: failed to read', err);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/**
 * Convert a VAPID public key (or any URL-safe base64 string) to a
 * `Uint8Array` that `PushManager.subscribe` accepts. Standard recipe
 * from the Web Push spec; not a 3rd-party dep.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const rawData = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

function subscriptionToInfo(sub: PushSubscription): PushSubscriptionInfo {
  const json = sub.toJSON();
  const keys = (json.keys ?? {}) as { p256dh?: string; auth?: string };
  if (!keys.p256dh || !keys.auth) {
    throw new Error('Push subscription missing required keys (p256dh / auth).');
  }
  return {
    endpoint: sub.endpoint,
    expirationTime: sub.expirationTime,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  };
}

/**
 * Listen for service-worker push actions (Allow/Deny buttons on a
 * native notification). The handler is invoked with the action and
 * the approvalId. Returns an unsubscribe function.
 */
export function onPushAction(
  handler: (action: 'allow' | 'deny', approvalId: string) => void
): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return () => undefined;
  }
  const listener = (event: MessageEvent) => {
    const data = event.data;
    if (!data || data.type !== 'push-action') return;
    if (data.action !== 'allow' && data.action !== 'deny') return;
    if (typeof data.approvalId !== 'string') return;
    handler(data.action, data.approvalId);
  };
  navigator.serviceWorker.addEventListener('message', listener);
  return () => navigator.serviceWorker.removeEventListener('message', listener);
}
