# Krikbuzz Live — Architecture & Design Trade-offs

This document explains how Krikbuzz Live is structured, how its real-time guarantees and AI guardrails work, the trade-offs chosen for a single-instance free-tier deployment, and what breaks first at 100,000 concurrent fans.

---

## 1. System Overview

```mermaid
flowchart LR
    Client["React 19 + Vite PWA<br/>(Mobile-First + Offline Snapshot)"]
    API["Express 5 REST API<br/>(Auth, Matches, Predict, Chat, Ask, Admin)"]
    WS["Native ws Hub<br/>/ws?matchId=id&since=seq"]
    Sim["Ball Simulator<br/>(demo auto-runs <= 3s loop)"]
    Bus["In-Memory Event Bus<br/>(EventEmitter; Redis-ready)"]
    AI["Google Gemini Service<br/>(gemini-2.5-flash + Fallbacks)"]
    Mongo[("MongoDB Atlas<br/>(Source of Truth)")]

    Client -->|"HTTPS REST + Bearer JWT"| API
    Client <-->|"WSS /ws"| WS
    API --> Mongo
    API -->|"Moderation & Grounded Q&A"| AI
    API -->|"chat events"| Bus
    Sim -->|"1. Persist Ball (monotonic seq)<br/>2. Update Match & Score Predictions"| Mongo
    Sim -->|"3. Publish ball event immediately"| Bus
    Sim -.->|"4. Async non-blocking commentary<br/>& innings summary (G2)"| AI
    AI -.->|"Update DB + emit commentary /<br/>innings_summary"| Bus
    Bus -->|"Single-serialized fan-out"| WS
    WS -->|"Replay seq > since (RAM ring buffer /<br/>Mongo fallback), then live stream"| Client
```

### Key Architectural Separation
- **Single-process HTTP + WebSocket server:** `backend/src/index.js` mounts Express 5 and `attachWebSocketHub(httpServer)` on the same Node.js HTTP server (`upgrade` handler for `/ws`), keeping Render free-tier deployment simple with one service and one port.
- **Swappable scaling seams:** `backend/src/utils/eventBus.js` (`publishEvent` / `subscribeEvent`) and `backend/src/utils/rateLimiter.js` (`checkRateLimit`) isolate in-memory state behind clean interfaces.
- **Never-blocking live feed:** Every ball is persisted to MongoDB and pushed to connected fans immediately. Gemini commentary and innings summaries run asynchronously after broadcast and patch clients later via `commentary` and `innings_summary` WebSocket messages.

---

## 2. Data Model (MongoDB / Mongoose)

All match references use a string `matchId` (for example `"demo"`, `"eng-vs-sa"`, `"nz-vs-pak"`) rather than MongoDB `ObjectId`, keeping API URLs human-readable and allowing the required `/api/matches/demo/...` contract to work identically to admin-created matches.

| Collection | Key Fields | Indexes & Constraints | Purpose |
| --- | --- | --- | --- |
| **`users`** | `name`, `email`, `passwordHash` (`select: false`), `role` (`"fan" \| "admin"`) | `email` **unique** (lowercase) | Auth & server-enforced RBAC. Public signup always forces `role: "fan"`. |
| **`matches`** | `matchId`, `title`, `teams`, `formatOvers`, `status`, `loopCount`, `innings`, `currentOver`, `legalBallsInOver`, `totalLegalBalls`, `runs`, `wickets`, `target`, `firstInningsScore`, `lastSeq`, `striker`, `nonStriker`, `bowler`, `previousBowler`, `fallenBatters`, `inningsSummaries[]`, `simulatorRunning`, `simIntervalMs` | `matchId` **unique** | Current scoreboard snapshot, simulator state, and G2 innings summaries. |
| **`balls`** | `matchId`, `seq`, `loopCount`, `innings`, `over`, `ballInOver`, `isLegal`, `batter`, `bowler`, `runsBatter`, `runsExtra`, `totalRuns`, `extraType`, `isWicket`, `wicketType`, `dismissedBatter`, `commentary`, `scoreAfter` | `{ matchId: 1, seq: 1 }` **unique**; `{ matchId: 1, loopCount: 1, innings: 1, over: 1 }` | Append-only event log per match for zero-gap replay and deterministic stats aggregation. |
| **`predictions`** | `matchId`, `loopCount`, `userId`, `userName`, `innings`, `over`, `bucket` (`"0-5" \| "6-10" \| "11+"`), `status` (`"pending" \| "scored"`), `actualRuns`, `pointsAwarded` | `{ matchId: 1, loopCount: 1, userId: 1, innings: 1, over: 1 }` **unique**; `{ matchId: 1, loopCount: 1, status: 1, innings: 1, over: 1 }` | Enforces exactly **one prediction per fan per over** at the database level and speeds up end-of-over scoring. |
| **`chatmessages`** | `matchId`, `userId`, `userName`, `text`, `createdAt` | `{ matchId: 1, createdAt: -1 }` | Persisted moderated fan chat for initial room hydration. |

### Cricket Scoring & Sequence Semantics
- **Legal-ball overs math (`backend/src/utils/cricketMath.js`):** Overs are formatted strictly from legal deliveries as `` `${Math.floor(totalLegalBalls / 6)}.${totalLegalBalls % 6}` ``. Wides (`wide`) and no-balls (`no_ball`) add penalty runs and consume a new `seq`, **without** incrementing `legalBallsInOver` or `totalLegalBalls`.
- **Monotonic `seq` across `demo` loops:** When the `demo` match finishes both innings, `resetMatchState()` increments `loopCount` and resets score, wickets, overs, and `inningsSummaries` — while keeping `lastSeq` strictly increasing forever so client `since` cursors never regress.
- **Over locking & scoring (`predictions`):** A prediction is rejected with `HTTP 409` if the over has already passed or if any delivery document already exists for `(matchId, loopCount, innings, over)` (including a wide or no-ball on ball 1). When an over finishes (6th legal ball) or an innings ends, `scoreOverPredictions()` computes `actualRuns` from `balls` and bulk-updates pending predictions (`10` exact bucket, `3` adjacent bucket, `0` opposite bucket), then broadcasts `leaderboard`.

---

## 3. Zero-Gap WebSocket Reconnect Replay

A naive reconnect handler (*"query MongoDB for missed balls, then subscribe to live broadcasts"*) has two problems:
1. **Race condition:** Any ball emitted **between** the database read and adding the socket to the room is silently dropped.
2. **Read storm:** If 50+ fans connect or reconnect simultaneously, MongoDB receives 50+ identical `Match.exists()` and `Ball.find()` queries.

`backend/src/ws/wsHub.js` solves both with a buffered two-phase handshake backed by single-flight in-memory caches:

- **Single-flight `matchCache`:** Validates `matchId` during the HTTP `upgrade` handshake using a 60s TTL cache (`5s` negative cache) with in-flight promise deduplication so simultaneous upgrades trigger at most one `Match.exists()` query.
- **Per-match 500-ball RAM ring buffer (`ballCaches`):** Warmed once via single-flight `ensureBallCacheLoaded()` (merging the latest 500 `Ball` docs from MongoDB with any live balls that arrived mid-query). Each entry stores a pre-serialized JSON string. Live `ball` events append to the buffer, `commentary` events patch the cached entry in place, and `match_state` events with `clearedHistory` reset it.
- **MongoDB fallback only on eviction:** Replay reads from RAM unless `cache.evicted && oldestCachedSeq !== null && since < oldestCachedSeq - 1`, in which case it falls back to `Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).limit(1000)`.
- **Clean room teardown:** When a room's last client disconnects, `wsHub.js` unsubscribes from `eventBus` and deletes that match's ring buffer so offline deliveries or resets reload fresh from MongoDB on the next join.

```mermaid
sequenceDiagram
    participant C as Client (lastSeq = 10)
    participant WS as wsHub (/ws)
    participant Cache as RAM Ring Buffer (500 balls)
    participant DB as MongoDB (balls)
    participant Sim as Simulator

    C->>WS: Upgrade /ws?matchId=demo&since=10
    WS->>WS: checkMatchExistsCached() (single-flight, 60s TTL)
    WS->>WS: Join room with replaying=true, queue=[]
    WS->>Cache: ensureBallCacheLoaded() (single-flight)
    alt Cache cold (first client in room)
        Cache->>DB: Fetch latest 500 balls (merge mid-query live balls)
    end
    Sim-->>WS: Live ball seq=13 emitted mid-replay
    WS->>Cache: Append seq=13 (pre-serialized)
    WS->>WS: Buffer seq=13 in client.queue
    alt Evicted & since < oldestCachedSeq - 1
        WS->>DB: Fallback query seq > 10 (sort asc, limit 1000)
        DB-->>WS: Returns missed balls
    else Served from RAM
        Cache-->>WS: Returns items with seq > 10 (11, 12, 13)
    end
    WS-->>C: Send seq=11, 12, 13 (lastSentSeq=13)
    WS->>WS: Drain queue, skip seq <= lastSentSeq (drops dupe 13)
    WS->>WS: Set replaying=false
    Sim-->>WS: Live ball seq=14
    WS-->>C: Stream seq=14 directly
```

- **Self-healing simulator sequence (`simulator.service.js`):** If `Ball.create()` ever hits `E11000` (e.g., an interrupted tick between `Ball.create` and `match.save()` or two processes briefly sharing the same DB), the simulator reads the highest stored `seq`, atomically advances `match.lastSeq` via `$max`, and resumes ticking on the next interval.
- **Efficiency for 50+ clients:** Each live broadcast event is `JSON.stringify`-serialized **once** per event (not once per socket) and sent only to clients with `readyState === WebSocket.OPEN`. Ring-buffer entries are also pre-serialized on insert/patch.
- **Connection hygiene:** Server pings every 25 seconds and terminates unresponsive sockets to prevent leaked memory. Timers call `.unref()` so they never keep the process alive during shutdown/tests.
- **Client side (`useMatchSocket.js`):** Tracks `lastSeqRef` on every received ball and deduplicates via `seenSeqsRef`. On disconnect, it reconnects with jittered exponential backoff (capped at 10s) passing `?matchId=<id>&since=<lastSeq>`.

---

## 4. AI Grounding, Moderation & Fallbacks

All LLM calls go through `backend/src/services/gemini.service.js` using `@google/genai` (`gemini-2.5-flash`) with hard timeouts so external latency or free-tier quota limits never break the app.

| Feature | Grounding / Safety Mechanism | Fallback if Gemini Fails or Times Out |
| --- | --- | --- |
| **Per-ball commentary (M6a)** | Prompt receives **only** the single ball's structured JSON (`over`, `batter`, `bowler`, `runs`, `extraType`, `isWicket`, `scoreAfter`) at `temperature: 0.3`. Runs asynchronously after ball broadcast. | Deterministic sentence builder (`generateFallbackCommentary`) strictly derived from ball fields. |
| **Ask the match (M6b)** | MongoDB balls are aggregated deterministically first in `stats.service.js` (scores, batting/bowling tables, top scorer, best bowler, fours/sixes, wickets, recent 12 balls). Gemini runs at `temperature: 0` with strict refusal instructions. **Post-check guardrail:** `areNumbersGrounded()` extracts every numeric token from the response and verifies it exists in the serialized `MATCH_CONTEXT` JSON (allowing only small structural constants `1, 2, 3, 4, 6`). Ungrounded answers are rejected. | Deterministic keyword-based responder (`answerFromContextFallback`) reading strictly from `MATCH_CONTEXT`, or explicit refusal when data cannot answer the question. |
| **Chat moderation (M5)** | Rate limit (**5 msgs / 10s** → `429`) runs **before** moderation to avoid wasting LLM calls. A fast local regex blocklist rejects obvious slurs, threats, and extreme spam immediately; remaining text is classified by Gemini (`responseMimeType: "application/json"`, timeout 3s). Unsafe messages return `HTTP 422` and are neither stored nor broadcast. | Regex blocklist result applies so obvious abuse is still blocked with `422`. |
| **Innings summary (G2)** | Runs async when an innings ends, receiving computed `inningsStats` JSON. Requests strictly `{"highlights": [3 strings]}` at `temperature: 0.2`. Validates exact length 3, non-empty strings, and runs `areNumbersGrounded()` on every highlight. Guarded by `loopCount` so stale summaries never write into a reset `demo` match. | `generateFallbackInningsHighlights()` creates 3 factual bullets from total/top scorer, best bowler, and highest over/boundaries. |

---

## 5. Offline PWA Support

- `vite-plugin-pwa` (Workbox) precaches the static app shell (`dist/sw.js` + `dist/manifest.webmanifest`) and applies a `NetworkFirst` strategy (4s timeout) to `/api/matches/:id`.
- `src/lib/offlineCache.js` stores the latest match scorecard and recent balls in `localStorage`. When the device goes offline or the API is unreachable, `Scoreboard` renders the cached snapshot with an explicit timestamp banner and automatically resyncs once connectivity returns.

---

## 6. Key Design Trade-offs

| Decision | Chosen Approach | Trade-off & Why |
| --- | --- | --- |
| **WebSocket library** | Native `ws` | Chosen over Socket.IO because automated tests and standard clients connect with raw WebSockets at `/ws` expecting plain JSON frames. Slight extra code for rooms/heartbeat, far simpler wire protocol. |
| **API response format** | Flat JSON shapes | Required contract routes return `{ status: "ok" }`, `{ token, user }`, `{ balls }`, `{ answer }` directly instead of wrapping inside `{ data, success, statusCode }`. |
| **Demo match history** | Delete `demo` balls & chat on loop reset | Keeps free-tier MongoDB Atlas M0 storage bounded indefinitely while `lastSeq` stays monotonic. Trade-off: if a client drops right before a loop reset and reconnects immediately after, replay returns empty until the new loop bowls fresh deliveries. |
| **Database** | MongoDB (Mongoose) | Matches the existing project setup and stores flexible embedded structures (`teams`, `scoreAfter`, `inningsSummaries`). Trade-off: relational joins and ACID multi-row updates require explicit compound unique indexes and bulk writes instead of SQL transactions. |
| **Hosting** | Render free tier + Netlify + Atlas M0 | ₹0 cost. Trade-off: Render free instances sleep after 15 min idle, which pauses the `demo` simulator — mitigated with a free `cron-job.org` monitor pinging `GET /api/health` every 10 min. |

---

## 7. What Breaks First at 100,000 Concurrent Fans?

In order of likely failure and how to evolve each layer:

1. **Single-node WebSocket memory, CPU & file descriptors:**
   - *Breaks first.* 100k concurrent TLS WebSockets exceed a single Node.js instance's RAM, event-loop fan-out budget, and OS `ulimit`.
   - *Fix:* Run a fleet of stateless WS gateway instances behind an L4/L7 load balancer, connected via **Redis Pub/Sub** (or Kafka/NATS) sharded by `matchId`, or offload read-heavy live score fan-out to edge workers/CDN-backed SSE.
2. **Reconnect storm hitting MongoDB:**
   - The per-node 500-ball RAM ring buffer and single-flight `matchCache` in `wsHub.js` already absorb most reconnects on a single instance. At 100k fans across many nodes, cold starts on new instances and evicted `since` cursors would still storm MongoDB.
   - *Fix:* Move the hot replay window to a shared **Redis Stream/List** (and cache `matchId` existence in Redis) so reconnect replays across the entire fleet rarely touch MongoDB, paired with jittered exponential backoff (already implemented on the client).
3. **Leaderboard aggregation & chat write load:**
   - Re-aggregating `Prediction` documents on every `GET /leaderboard` saturates MongoDB CPU during peak overs.
   - *Fix:* Maintain live rankings in a **Redis Sorted Set (`ZINCRBY` / `ZREVRANGE`)**, route read traffic to MongoDB read replicas, and buffer chat inserts through a queue.
4. **In-memory rate limiter inconsistency:**
   - Across multiple API instances, an in-memory `Map` multiplies the allowed chat rate by the number of instances.
   - *Fix:* Swap `rateLimiter.js` internals to a **Redis sliding-window `ZSET`** (Lua script for atomicity).
5. **LLM API rate limits & cost (Ask / Chat moderation):**
   - Commentary is `O(1)` per ball regardless of viewer count, so it scales fine — **user-driven** `/ask` and `/chat` scale `O(fans)` and will hit Gemini RPM limits first.
   - *Fix:* Cache normalized `/ask` answers for 3–5 seconds per match (most fans ask the same questions like *"who is the top scorer?"*), enforce per-user quotas on `/ask`, and run lightweight local moderation filters/models before escalating ambiguous messages to the LLM.
