# Krikbuzz Live

A mobile-first, real-time cricket match centre powered by WebSockets, MongoDB, and Google Gemini AI. Delivers ball-by-ball updates in under a second, zero-gap reconnect replay, over predictions with a live leaderboard, AI-moderated fan chat, grounded match Q&A (with voice input), AI innings summaries, and offline scorecard caching as a PWA.

## Live Demo

- **Frontend (Netlify):** https://krikbuzz-live-hoqy.netlify.app
- **Backend API (Render):** https://krikbuzz-live-api-et9c.onrender.com
- **WebSocket Endpoint:** `wss://krikbuzz-live-api-et9c.onrender.com/ws?matchId=demo&since=0`
- **Health Check:** `GET https://krikbuzz-live-api-et9c.onrender.com/api/health` → `{ "status": "ok" }`
- **GitHub Repository:** https://github.com/VatsalGondaliya/krikbuzz-live

> The `demo` match (`IND vs AUS — Live T20`) is auto-seeded and starts ticking automatically on server boot (one ball every 2.5 seconds by default, looping continuously). No manual `/simulate` call is required to keep it live.

---

## Tech Stack

- **Frontend (`frontend/CricBuzz_live/`):** React 19, Vite 8, Tailwind CSS v4, React Router, Lucide Icons, `vite-plugin-pwa` (Workbox offline caching), Web Speech API (voice Q&A).
- **Backend (`backend/`):** Node.js (ESM), Express 5, Mongoose (MongoDB), native `ws` WebSocket server, Zod validation, JWT + `bcryptjs`, Helmet, CORS.
- **AI:** Google Gemini (`@google/genai`, `gemini-2.5-flash`) with deterministic template, blocklist, and stats fallbacks so rate limits or timeouts never stall the live feed.
- **Testing:** Vitest + Supertest (`npm test`), plus standalone 50-client WebSocket load/replay scripts.

---

## Feature Status

### Mandatory Requirements
| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| **M1** | Auth & Roles | Done | `/signup` always assigns `role: "fan"`. Server enforces `fan` vs `admin` via JWT + `requireRole("admin")`. |
| **M2** | Live Feed & Scorecard | Done | Every delivery persisted with monotonic `seq`. Overs count **legal balls only** (`wide`/`no_ball` excluded). Run rate accurate to the ball. |
| **M3** | Realtime & Replay | Done | Native `ws` fan-out (< 1s across 50 clients). Buffered zero-gap replay sends missed balls in ascending `seq` order before live frames. |
| **M4** | Predictions & Leaderboard | Done | One prediction per fan per over (unique DB index), locked at first ball (`409`), scored `10` exact / `3` adjacent / `0` miss, live leaderboard. |
| **M5** | Fan Chat | Done | Realtime broadcast, sliding-window rate limit (**5 msgs / 10s** → `429`), fast abuse filter + Gemini moderation (`422`). |
| **M6** | AI Commentary & Q&A | Done | Async non-blocking commentary per ball from ball JSON only; `/ask` answers strictly from MongoDB-computed stats with numeric grounding check and refusal fallback. |
| **M7** | Product Quality | Done | Mobile-first responsive UI, loading/empty/error states, `aria-live` scoreboard updates, focus-visible rings, keyboard-accessible tabs. |

### Good to Have
| ID | Feature | Status | Notes |
| --- | --- | --- | --- |
| **G1** | Redis Pub/Sub Multi-Instance Scaling | Planned | Event bus (`backend/src/utils/eventBus.js`) and rate limiter (`backend/src/utils/rateLimiter.js`) are abstracted behind clean interfaces for drop-in Redis swap. |
| **G2** | AI Innings Summary (3 Highlights) | Done | Generated asynchronously when an innings ends, validated for numeric grounding + exact length 3, persisted per `loopCount`, broadcast via `innings_summary` WS event, and rendered in the UI. |

### Bonus Features
| Feature | Status | Notes |
| --- | --- | --- |
| Offline PWA Scorecard | Done | `vite-plugin-pwa` caches the app shell + `NetworkFirst` scorecard route, backed by `localStorage` snapshot fallback. |
| Voice "Ask the match" | Done | Built-in Web Speech API microphone button in the Ask AI panel (Chrome/Edge). |
| Push Notifications for Wickets | Not Started | — |

---

## Project Structure

```text
Krikbuzz _live/
├── backend/
│   ├── scripts/
│   │   ├── smokeTest.js          # End-to-end live API + 50-client WS smoke test
│   │   └── wsLoadTest.js         # Concurrent 50-client WS fan-out & replay test
│   ├── src/
│   │   ├── controllers/          # auth.controller.js, match.controller.js
│   │   ├── db/                   # MongoDB connection
│   │   ├── middlewares/          # auth (JWT + RBAC), error handler (Zod/11000/etc.)
│   │   ├── models/               # User, Match, Ball, Prediction, ChatMessage
│   │   ├── routes/               # /api/auth, /api/matches
│   │   ├── services/             # simulator, gemini, stats, prediction, seed
│   │   ├── utils/                # config, cricketMath, eventBus, rateLimiter, ApiError
│   │   ├── ws/                   # wsHub.js (native ws + zero-gap replay)
│   │   ├── app.js
│   │   └── index.js
│   ├── tests/                    # Vitest unit & stateless contract tests
│   └── .env.example
└── frontend/
    └── CricBuzz_live/
        ├── public/
        ├── src/
        │   ├── components/       # Scoreboard, BallFeed, ScorecardView, PredictionsPanel,
        │   │                     # ChatPanel, AskMatchPanel, InningsSummaryCard, Navbar, BallBadge
        │   ├── context/          # AuthContext, useAuth
        │   ├── hooks/            # useMatchSocket (reconnect + exponential backoff)
        │   ├── lib/              # api.js, offlineCache.js
        │   ├── pages/            # MatchesPage, MatchCentrePage, AuthPage, AdminPage
        │   ├── App.jsx
        │   └── main.jsx
        ├── vite.config.js        # Tailwind v4, PWA manifest/Workbox, dev proxy
        └── .env.example
```

---

## Local Setup

### Prerequisites
- Node.js 20+ (tested on Node 24)
- MongoDB Atlas cluster (or local MongoDB instance)
- Google Gemini API key (optional for local dev — deterministic fallbacks run if omitted)

### 1. Clone the repository
```bash
git clone https://github.com/VatsalGondaliya/krikbuzz-live.git
cd krikbuzz-live
```

### 2. Backend setup
```bash
cd backend
npm install
cp .env.example .env
```
Update `backend/.env` with your values (see [Environment Variables](#environment-variables) below), then run:
```bash
npm run dev
```
The server starts on `http://localhost:5000`, connects to MongoDB (`Krikbuzz` database), seeds the admin user + `demo` match (+ paused sample matches `eng-vs-sa` and `nz-vs-pak`), attaches the WebSocket hub at `/ws`, and auto-starts the `demo` simulator.

### 3. Frontend setup
Open a second terminal:
```bash
cd frontend/CricBuzz_live
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:5173`. In development, Vite also proxies `/api` and `/ws` to `http://localhost:5000`.

---

## Environment Variables

### Backend (`backend/.env.example`)
| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `5000` | HTTP & WebSocket server port |
| `NODE_ENV` | No | `development` | `development` or `production` (strict CORS in production) |
| `MONGODB_URL` | Yes | — | Base MongoDB URI **without** trailing slash or query params (app appends `/Krikbuzz`) |
| `JWT_SECRET` | Yes (prod) | dev fallback | Long random secret used to sign Bearer JWTs |
| `JWT_EXPIRES_IN` | No | `7d` | JWT expiry duration |
| `CORS_ORIGIN` | Yes (prod) | `http://localhost:5173,http://localhost:4173` | Comma-separated allowed frontend origins |
| `ADMIN_EMAIL` | No | `admin@krikbuzz.live` | Seeded admin account email |
| `ADMIN_PASSWORD` | Yes (prod) | `Admin@12345` | Seeded admin account password |
| `ADMIN_NAME` | No | `Krikbuzz Admin` | Seeded admin display name |
| `SIM_INTERVAL_MS` | No | `2500` | Demo simulator tick interval in ms (clamped `500..3000`) |
| `GEMINI_API_KEY` | Yes | `""` | Google Gemini API key from Google AI Studio |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model name |

### Frontend (`frontend/CricBuzz_live/.env.example`)
| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:5000` | Backend HTTP base URL (no trailing slash) |
| `VITE_WS_URL` | `ws://localhost:5000` | Backend WebSocket base URL (`wss://...` in production) |

> Never commit real `.env` files. Both `backend/.env` and `frontend/CricBuzz_live/.env` are gitignored.

---

## Test Logins & Roles

- **Fan account:** Register any account via `POST /api/auth/signup` or the `/signup` page. Public signup **always** assigns `role: "fan"` (any `role` field sent in the body is ignored).
- **Admin account:** Automatically seeded on server boot using `ADMIN_EMAIL` and `ADMIN_PASSWORD`:
  - **Local dev defaults:** `admin@krikbuzz.live` / `Admin@12345`
  - **Production:** Use a strong `ADMIN_PASSWORD` in Render env vars (do **not** commit production passwords to Git).

| Role | Permissions |
| --- | --- |
| `fan` | Watch live feed/scorecard, submit over predictions, view leaderboard, post moderated chat, use Ask the Match. Receives **HTTP 403** on admin endpoints. |
| `admin` | All fan permissions + create matches (`POST /api/matches`) and control the ball simulator (`POST /api/matches/:id/simulate`). |

---

## API & WebSocket Contract

All required contract endpoints return **exact flat JSON shapes** (no envelope wrapper).

### REST Endpoints

| Method | Path | Auth | Request / Query | Response Shape |
| --- | --- | --- | --- | --- |
| `GET` | `/api/health` | Public | — | `200 { "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | `{ email, password, name }` | `201 { "token": "...", "user": { id, name, email, role } }` |
| `POST` | `/api/auth/login` | Public | `{ email, password }` | `200 { "token": "...", "user": { id, name, email, role } }` |
| `GET` | `/api/auth/me` | Bearer | — | `200 { "user": { id, name, email, role } }` |
| `GET` | `/api/matches` | Public | — | `200 { "matches": [ ... ] }` (`demo` listed first) |
| `POST` | `/api/matches` | Admin | `{ matchId, title, formatOvers?, homeCode, homeName, awayCode, awayName, autoStart? }` | `201 { "match": { ... } }` (`403` for fan) |
| `GET` | `/api/matches/:id` | Public | — | `200 { "match": { ...scorecard, inningsData, inningsSummaries } }` |
| `GET` | `/api/matches/:id/balls` | Public | `?since=<seq>&limit=<n>` | `200 { "balls": [ ... ] }` (strictly `seq > since`, ascending) |
| `POST` | `/api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` where `bucket ∈ "0-5" \| "6-10" \| "11+"` | `201 { "prediction": { ... } }` (`409` if locked or duplicate) |
| `GET` | `/api/matches/:id/predictions/me` | Bearer | — | `200 { "predictions": [ ... ] }` |
| `GET` | `/api/matches/:id/leaderboard` | Public | — | `200 { "leaderboard": [ { rank, userId, name, points, exactHits, predictions, scoredPredictions } ] }` |
| `GET` | `/api/matches/:id/chat` | Public | `?limit=50` | `200 { "messages": [ ... ] }` |
| `POST` | `/api/matches/:id/chat` | Bearer | `{ text }` (1–300 chars) | `201 { "message": { ... } }` (`429` rate limit, `422` moderation) |
| `POST` | `/api/matches/:id/ask` | Optional | `{ question }` | `200 { "answer": "..." }` |
| `POST` | `/api/matches/:id/simulate` | Admin | `{ action, intervalMs? }` | `200 { matchId, action, status, simulatorRunning, intervalMs, lastSeq }` (`403` for fan) |

### WebSocket Endpoint

Connect with any standard WebSocket client to:
```text
ws://<host>/ws?matchId=<id>&since=<seq>
```

On connect, the server immediately buffers live events while querying MongoDB for deliveries with `seq > since`, streams missed balls in ascending `seq` order, drains buffered events skipping any `seq <= lastSentSeq`, and then switches to live streaming (strict ordering, zero gaps, zero duplicates).

**Emitted JSON event types:**
- `ball` — `{ type: "ball", matchId, seq, innings, over, ballInOver, isLegal, batter, bowler, runsBatter, runsExtra, totalRuns, extraType, isWicket, wicketType, dismissedBatter, commentary, scoreAfter, ... }`
- `commentary` — `{ type: "commentary", matchId, seq, commentary }` (async Gemini patch-in after live broadcast)
- `chat` — `{ type: "chat", matchId, message }`
- `leaderboard` — `{ type: "leaderboard", matchId, innings, over, actualRuns, leaderboard }`
- `innings_summary` — `{ type: "innings_summary", matchId, loopCount, summary: { innings, battingTeam, runs, wickets, overs, highlights: [3 strings] } }`
- `match_state` — `{ type: "match_state", matchId, clearedHistory?, match }`

---

## Ball Simulator & `POST /api/matches/:id/simulate`

### Automatic Demo Simulator
- On server startup, `demo` is created if absent and starts running automatically every `SIM_INTERVAL_MS` (default `2500ms`, always ≤ `3000ms`).
- Outcomes use phase-weighted probabilities for Powerplay (overs 1–6), Middle (7–15), and Death (16–20), tracking strike rotation, bowler rotation (no consecutive overs by the same bowler), extras (`wide`, `no_ball`, `bye`, `leg_bye`), wickets, targets, and innings transitions.
- When `demo` completes both innings (or all out / target chased), it pauses briefly so fans can read the AI summary, then automatically restarts a new loop (`loopCount += 1`) while keeping `seq` **strictly monotonically increasing**. For `demo`, previous match `Ball` and `ChatMessage` documents are cleared on loop reset to keep free-tier Atlas storage bounded.
- Sample matches (`eng-vs-sa`, `nz-vs-pak`) start **paused** by default to conserve Gemini API quota until started by an admin.

### Admin Control Endpoint
Requires `Authorization: Bearer <admin-jwt>`. Unauthenticated calls return `401`; `fan` tokens return **`403 Forbidden`**.

```http
POST /api/matches/:id/simulate
Authorization: Bearer <admin-token>
Content-Type: application/json

{ "action": "pause" }
```

| `action` | Optional Field | Behavior |
| --- | --- | --- |
| `start` / `resume` | `intervalMs` (`500–5000`) | Marks match `live`, starts/resumes the ticking simulator interval, broadcasts `match_state`. |
| `pause` | — | Stops the simulator interval, sets match `status` to `"paused"`, broadcasts `match_state`. |
| `step` | — | Immediately bowls one delivery and returns `{ ..., ball }`. Handy for live demos. |
| `reset` | — | Increments `loopCount`, resets score/wickets/overs/summaries to 0 while keeping `seq` strictly increasing. |
| `speed` | `intervalMs` (`500–5000`) | Updates the match tick interval immediately (restarts timer if currently running). |

---

## Testing & Verification

### Unit & Stateless Contract Tests
```bash
cd backend
npm test
```
Covers legal-ball overs math, run rate, prediction bucket scoring (`10/3/0`), sliding-window rate limiting, AI innings summary 3-highlight grounding, exact `/api/health` contract shape, `401` auth guards, `400` validation, and `404` handling.

### Live End-to-End Smoke Test (14 Checks)
With `backend/.env` configured against MongoDB:
```bash
cd backend
node scripts/smokeTest.js
```
Boots the server and verifies `demo` auto-ticking, `GET /balls?since=0`, signup/login, `403` fan RBAC on `/simulate`, `201`/`409` predictions, leaderboard, `422` chat moderation, `429` chat rate limit, `/ask`, admin `/simulate step`, **50 concurrent WebSocket clients (< 1s spread)**, and zero-gap reconnect replay.

### Standalone 50-Client WS Load Test
Against any running local or deployed server:
```bash
cd backend
node scripts/wsLoadTest.js https://<your-backend-url>
```

### Frontend Lint & Production Build
```bash
cd frontend/CricBuzz_live
npm run lint
npm run build
```

---

## Deployment (Free Tier)

1. **MongoDB Atlas (M0):** Create a free cluster, allow network access (`0.0.0.0/0` for Render), and copy the base connection string (no trailing slash or query params).
2. **Backend (Render Web Service):**
   - Root Directory: `backend`
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Add all env vars from `backend/.env.example` (set `NODE_ENV=production`, a strong `JWT_SECRET`, a strong `ADMIN_PASSWORD`, `GEMINI_API_KEY`, and `CORS_ORIGIN=https://<your-vercel-domain>`).
   - **Keep-alive ping:** Render's free tier sleeps after 15 minutes of inactivity, which pauses the `demo` simulator. Configure a free monitor (e.g., cron-job.org or UptimeRobot) to `GET https://<your-render-url>/api/health` every 5–10 minutes.
3. **Frontend (Netlify):**
   - Configured via root `netlify.toml` (`base = "frontend/CricBuzz_live"`, `command = "npm run build"`, `publish = "dist"`, and SPA redirect `/* → /index.html 200`).
   - Env vars: `VITE_API_URL=https://krikbuzz-live-api-et9c.onrender.com` and `VITE_WS_URL=wss://krikbuzz-live-api-et9c.onrender.com`.
   - Set **Site visibility** to **Public** so the live link opens without login in incognito.
   - *(Note: `frontend/CricBuzz_live/vercel.json` is also included if you prefer deploying the frontend on Vercel instead.)*

---

## Verification Notes

- Verified in local environment: `backend` unit/contract tests (`npm test`, 14/14 passing), `frontend` ESLint (`0` errors), and `frontend` production + PWA build (`dist/sw.js` generated).
- Verify your deployed incognito URL and run `node scripts/smokeTest.js` / `node scripts/wsLoadTest.js` against production after deployment.
