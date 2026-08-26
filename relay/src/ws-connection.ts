// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// WsConnection — adapter that turns a `ws.WebSocket` into a
// `ConnectionHandle` the Router can push frames through.
//
// We deliberately keep the surface small: the relay never reaches inside
// the WebSocket. Sending a string is enough; the wss library handles
// framing. `close()` is fire-and-forget — the caller does not await
// acknowledgement because wss close is best-effort and the peer may have
// already gone away.

import type { WebSocket as WsSocket } from 'ws';
import type { ConnectionHandle } from './core/router.js';
import type { PeerId, WssRelayMessage } from './types.js';

/**
 * Build a ConnectionHandle from a wss WebSocket. Captures the `peerId`
 * at registration time so a stale socket can never claim to be a peer
 * it does not own.
 */
export function wrapWsConnection(
  peerId: PeerId,
  socket: WsSocket,
): ConnectionHandle {
  return {
    peerId,
    async send(frame: WssRelayMessage): Promise<void> {
      // The wss server is built with `ws` and accepts strings directly.
      // We pre-stringify here so the call site in Router stays agnostic.
      const payload = JSON.stringify(frame);
      // `ws` has 4 states: CONNECTING, OPEN, CLOSING, CLOSED. Only OPEN
      // accepts writes; throws otherwise. We guard explicitly so a
      // half-closed socket never takes down the router.
      if (socket.readyState !== socket.OPEN) {
        throw new Error(`socket not open (readyState=${String(socket.readyState)})`);
      }
      socket.send(payload);
    },
    async close(reason: string): Promise<void> {
      if (
        socket.readyState === socket.CLOSING ||
        socket.readyState === socket.CLOSED
      ) {
        return;
      }
      // 1000 = normal closure per RFC 6455 §7.4.
      socket.close(1000, reason);
    },
  };
}
