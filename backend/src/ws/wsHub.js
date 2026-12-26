import { WebSocket, WebSocketServer } from "ws";
import { Ball } from "../models/ball.model.js";
import { Match } from "../models/match.model.js";
import { matchChannel, subscribeEvent } from "../utils/eventBus.js";

/**
 * Native WebSocket Hub at /ws?matchId=<id>&since=<seq>
 *
 * Scalability & Zero-Gap Replay:
 * - In-memory matchId cache (60s TTL + single-flight) avoids 50× Match.exists() storms on Atlas.
 * - Per-match ring buffer (last 500 balls + single-flight warm-up) serves live joins & reconnect
 *   replays from RAM in <1ms, eliminating MongoDB read storms when 50+ clients connect together.
 * - Falls back to MongoDB only if a client requests `since` older than an evicted buffer window.
 * - Single JSON.stringify() per broadcast event for tight <1s fan-out.
 */
const HEARTBEAT_MS = 25_000;
const MATCH_CACHE_TTL_MS = 60_000;
const RING_BUFFER_SIZE = 500;

function formatStoredBall(ball) {
  return {
    type: "ball",
    matchId: ball.matchId,
    seq: ball.seq,
    loopCount: ball.loopCount,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    isLegal: ball.isLegal,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBatter: ball.runsBatter,
    runsExtra: ball.runsExtra,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    commentary: ball.commentary || "",
    scoreAfter: ball.scoreAfter,
    replayed: true,
    createdAt: ball.createdAt,
  };
}

export function attachWebSocketHub(httpServer) {
  const wss = new WebSocketServer({ noServer: true });
  const rooms = new Map(); // matchId -> Set<ClientState>
  const subscriptions = new Map(); // matchId -> unsubscribe fn

  // Single-flight matchId existence cache (avoids Atlas storms during simultaneous upgrades)
  const matchCache = new Map(); // matchId -> { exists: boolean, expiresAt: number }
  const matchInFlight = new Map(); // matchId -> Promise<boolean>

  // Per-match in-memory ball ring buffer (last RING_BUFFER_SIZE balls)
  const ballCaches = new Map(); // matchId -> { loaded: boolean, evicted: boolean, items: Array<{ seq, payload, serialized }> }
  const ballCacheInFlight = new Map(); // matchId -> Promise<cache>

  async function checkMatchExistsCached(matchId) {
    const now = Date.now();
    const cached = matchCache.get(matchId);
    if (cached && cached.expiresAt > now) {
      return cached.exists;
    }

    if (matchInFlight.has(matchId)) {
      return matchInFlight.get(matchId);
    }

    const promise = Match.exists({ matchId })
      .then((res) => {
        const exists = Boolean(res);
        matchCache.set(matchId, {
          exists,
          expiresAt: Date.now() + (exists ? MATCH_CACHE_TTL_MS : 5_000),
        });
        return exists;
      })
      .finally(() => {
        matchInFlight.delete(matchId);
      });

    matchInFlight.set(matchId, promise);
    return promise;
  }

  function getOrCreateBallCache(matchId) {
    if (!ballCaches.has(matchId)) {
      ballCaches.set(matchId, { loaded: false, evicted: false, items: [] });
    }
    return ballCaches.get(matchId);
  }

  function pushToBallCache(matchId, ballEvent) {
    const cache = getOrCreateBallCache(matchId);
    const items = cache.items;
    const lastSeq = items.length > 0 ? items[items.length - 1].seq : -1;
    if (ballEvent.seq <= lastSeq) return;

    const payload = { ...ballEvent, replayed: true };
    items.push({
      seq: ballEvent.seq,
      payload,
      serialized: JSON.stringify(payload),
    });

    if (items.length > RING_BUFFER_SIZE) {
      items.shift();
      cache.evicted = true;
    }
  }

  function patchCommentaryInCache(matchId, seq, commentary) {
    const cache = ballCaches.get(matchId);
    if (!cache || !commentary) return;
    for (let i = cache.items.length - 1; i >= 0; i--) {
      if (cache.items[i].seq === seq) {
        cache.items[i].payload.commentary = commentary;
        cache.items[i].serialized = JSON.stringify(cache.items[i].payload);
        break;
      }
    }
  }

  function clearBallCache(matchId) {
    ballCaches.set(matchId, { loaded: true, evicted: false, items: [] });
  }

  async function ensureBallCacheLoaded(matchId) {
    const existing = ballCaches.get(matchId);
    if (existing?.loaded) return existing;

    if (ballCacheInFlight.has(matchId)) {
      return ballCacheInFlight.get(matchId);
    }

    const promise = Ball.find({ matchId })
      .sort({ seq: -1 })
      .limit(RING_BUFFER_SIZE)
      .lean()
      .then((docs) => {
        const cache = getOrCreateBallCache(matchId);
        // Merge DB snapshot with any live balls that arrived while querying
        const dbItems = docs.reverse().map((doc) => {
          const payload = formatStoredBall(doc);
          return {
            seq: doc.seq,
            payload,
            serialized: JSON.stringify(payload),
          };
        });

        const bySeq = new Map();
        for (const item of dbItems) bySeq.set(item.seq, item);
        for (const item of cache.items) {
          // Keep live entry if not yet in DB snapshot
          if (!bySeq.has(item.seq)) bySeq.set(item.seq, item);
        }

        const merged = Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
        if (merged.length > RING_BUFFER_SIZE) {
          cache.items = merged.slice(-RING_BUFFER_SIZE);
          cache.evicted = true;
        } else {
          cache.items = merged;
          cache.evicted = docs.length >= RING_BUFFER_SIZE;
        }
        cache.loaded = true;
        return cache;
      })
      .finally(() => {
        ballCacheInFlight.delete(matchId);
      });

    ballCacheInFlight.set(matchId, promise);
    return promise;
  }

  function ensureRoomSubscribed(matchId) {
    if (subscriptions.has(matchId)) return;

    const unsubscribe = subscribeEvent(matchChannel(matchId), (event) => {
      // Keep RAM ring buffer in sync with live events
      if (event.type === "ball") {
        pushToBallCache(matchId, event);
      } else if (event.type === "commentary") {
        patchCommentaryInCache(matchId, event.seq, event.commentary);
      } else if (event.type === "match_state" && event.clearedHistory) {
        clearBallCache(matchId);
      }

      const clients = rooms.get(matchId);
      if (!clients || clients.size === 0) return;

      // Serialize once per fan-out (efficient for 50+ concurrent clients)
      const serialized = JSON.stringify(event);

      for (const client of clients) {
        if (client.ws.readyState !== WebSocket.OPEN) continue;

        if (client.replaying) {
          client.queue.push({ event, serialized });
          continue;
        }

        if (event.type === "ball") {
          if (event.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = event.seq;
        }
        client.ws.send(serialized);
      }
    });

    subscriptions.set(matchId, unsubscribe);
  }

  function removeClient(matchId, client) {
    const clients = rooms.get(matchId);
    if (!clients) return;
    clients.delete(client);
    if (clients.size === 0) {
      rooms.delete(matchId);
      const unsub = subscriptions.get(matchId);
      if (unsub) {
        unsub();
        subscriptions.delete(matchId);
      }
      // Drop cache when room empties so balls emitted offline or resets reload cleanly from DB
      ballCaches.delete(matchId);
    }
  }

  httpServer.on("upgrade", async (req, socket, head) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      if (url.pathname !== "/ws") {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }

      const matchId = url.searchParams.get("matchId")?.trim();
      const rawSince = url.searchParams.get("since");
      const since = rawSince !== null && rawSince !== "" ? Number(rawSince) : 0;

      if (!matchId || !Number.isInteger(since) || since < 0) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }

      const matchExists = await checkMatchExistsCached(matchId);
      if (!matchExists) {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req, { matchId, since });
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", async (ws, _req, { matchId, since }) => {
    const client = {
      ws,
      matchId,
      replaying: true,
      queue: [],
      lastSentSeq: since,
      isAlive: true,
    };

    if (!rooms.has(matchId)) {
      rooms.set(matchId, new Set());
    }
    rooms.get(matchId).add(client);
    ensureRoomSubscribed(matchId);

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("close", () => {
      removeClient(matchId, client);
    });

    ws.on("error", () => {
      removeClient(matchId, client);
    });

    // Optional lightweight client ping message
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.type === "ping" && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
        }
      } catch {
        // Ignore non-JSON inbound frames
      }
    });

    // Step 2: Replay missed balls from in-memory ring buffer (fallback to DB only if evicted)
    try {
      const cache = await ensureBallCacheLoaded(matchId);

      if (ws.readyState !== WebSocket.OPEN) {
        removeClient(matchId, client);
        return;
      }

      const oldestCachedSeq = cache.items.length > 0 ? cache.items[0].seq : null;
      const needsDbFallback =
        cache.evicted && oldestCachedSeq !== null && since < oldestCachedSeq - 1;

      if (needsDbFallback) {
        const missedBalls = await Ball.find({
          matchId,
          seq: { $gt: since },
        })
          .sort({ seq: 1 })
          .limit(1000)
          .lean();

        if (ws.readyState !== WebSocket.OPEN) {
          removeClient(matchId, client);
          return;
        }

        for (const ball of missedBalls) {
          if (ball.seq <= client.lastSentSeq) continue;
          ws.send(JSON.stringify(formatStoredBall(ball)));
          client.lastSentSeq = ball.seq;
        }
      } else {
        for (const item of cache.items) {
          if (item.seq <= client.lastSentSeq) continue;
          ws.send(item.serialized);
          client.lastSentSeq = item.seq;
        }
      }

      // Step 3: Drain live events queued during replay (strict order, zero duplicates)
      while (client.queue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const { event, serialized } = client.queue.shift();
        if (event.type === "ball") {
          if (event.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = event.seq;
        }
        ws.send(serialized);
      }
      client.replaying = false;
    } catch (err) {
      console.error("[ws] Replay error:", err.message);
      client.replaying = false;
      client.queue = [];
    }
  });

  // Heartbeat to reap dead connections
  const heartbeat = setInterval(() => {
    for (const clients of rooms.values()) {
      for (const client of clients) {
        if (!client.isAlive) {
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, HEARTBEAT_MS);

  if (typeof heartbeat.unref === "function") {
    heartbeat.unref();
  }

  wss.on("close", () => {
    clearInterval(heartbeat);
    for (const unsub of subscriptions.values()) unsub();
    subscriptions.clear();
    rooms.clear();
  });

  return {
    wss,
    getClientCount(matchId) {
      if (matchId) return rooms.get(matchId)?.size || 0;
      let total = 0;
      for (const set of rooms.values()) total += set.size;
      return total;
    },
  };
}
