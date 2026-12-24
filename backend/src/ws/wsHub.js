import { WebSocket, WebSocketServer } from "ws";
import { Ball } from "../models/ball.model.js";
import { Match } from "../models/match.model.js";
import { matchChannel, subscribeEvent } from "../utils/eventBus.js";

/**
 * Native WebSocket Hub at /ws?matchId=<id>&since=<seq>
 *
 * Zero-gap reconnect replay:
 * 1. Client joins match room immediately in `replaying = true` mode with a queue.
 * 2. Missed balls (seq > since) are fetched from MongoDB in ascending seq order.
 * 3. Fetched balls are sent; `lastSentSeq` tracks highest seq delivered.
 * 4. Queued live events arriving during step 2 are flushed (balls with seq <= lastSentSeq skipped).
 * 5. Client transitions to `replaying = false` and receives live frames directly.
 */
const HEARTBEAT_MS = 25_000;

export function attachWebSocketHub(httpServer) {
  const wss = new WebSocketServer({ noServer: true });
  const rooms = new Map(); // matchId -> Set<ClientState>
  const subscriptions = new Map(); // matchId -> unsubscribe fn

  function ensureRoomSubscribed(matchId) {
    if (subscriptions.has(matchId)) return;

    const unsubscribe = subscribeEvent(matchChannel(matchId), (event) => {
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

      const matchExists = await Match.exists({ matchId });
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

    // Step 2: Replay missed balls from MongoDB in ascending seq order
    try {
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
        const payload = {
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
        ws.send(JSON.stringify(payload));
        client.lastSentSeq = ball.seq;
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
