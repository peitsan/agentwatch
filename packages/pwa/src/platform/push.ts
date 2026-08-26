/**
 * v0.1 α scaffold — see RFC 001 §7.1, §3
 *
 * Web Push subscription. v0.1 keeps the public surface; v0.2 will call
 * `serviceWorker.ready` + `pushManager.subscribe` once the service
 * worker registration lands (see vite.config.ts comment).
 */
export type PushSubscription = {
  readonly endpoint: string;
  readonly keys: {
    readonly p256dh: string;
    readonly auth: string;
  };
};

export async function subscribe(): Promise<PushSubscription> {
  throw new Error('platform/push.subscribe is not implemented in v0.1 α');
}

export async function unsubscribe(): Promise<void> {
  throw new Error('platform/push.unsubscribe is not implemented in v0.1 α');
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  // v0.1 α: always report no subscription without touching the DOM.
  return null;
}
