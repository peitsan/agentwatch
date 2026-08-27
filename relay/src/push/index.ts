// AgentWatch relay — v0.2 β — push channel facade.
//
// Re-exports the three push providers so server.ts / admin.ts can
// import a single module. Each provider has a real implementation
// (gracefully no-oping when its auth tokens are missing) so the
// relay can be deployed in dev mode without third-party credentials.

export { sendApns, type ApnsPayload, type ApnsResult } from './apns.js';
export { sendFcm, type FcmPayload, type FcmResult } from './fcm.js';
export { sendWebPush, type WebPushSubscription, type WebPushPayload, type WebPushResult } from './webpush.js';
