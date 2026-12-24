import { EventEmitter } from "node:events";

/**
 * Pub/Sub abstraction backed by an in-memory EventEmitter.
 * Swap publish/subscribe internals with Redis Pub/Sub when scaling out (G1)
 * without touching the simulator, controllers, or WebSocket hub.
 */
const emitter = new EventEmitter();
emitter.setMaxListeners(0);

export function publishEvent(channel, payload) {
  emitter.emit(channel, payload);
}

export function subscribeEvent(channel, handler) {
  emitter.on(channel, handler);
  return () => emitter.off(channel, handler);
}

export function matchChannel(matchId) {
  return `match:${matchId}`;
}
