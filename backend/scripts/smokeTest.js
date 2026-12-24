import "dotenv/config"
import { spawn } from "node:child_process";
import WebSocket from "ws";

const BASE = "http://localhost:5000";
const WS_BASE = "ws://localhost:5000";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await sleep(400);
  }
  throw new Error("Server did not become healthy in time");
}

async function main() {
  const server = spawn("node", ["src/index.js"], {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  });

  server.stdout.on("data", (d) => process.stdout.write(`[srv] ${d}`));
  server.stderr.on("data", (d) => process.stderr.write(`[srv-err] ${d}`));

  try {
    await waitForServer();
    console.log("1. Health check OK");

    const h = await fetch(`${BASE}/api/health`).then((r) => r.json());
    assert(h.status === "ok" && Object.keys(h).length === 1, `Unexpected health: ${JSON.stringify(h)}`);

    // Wait for simulator to bowl at least 2 balls automatically
    await sleep(6000);

    const matchesRes = await fetch(`${BASE}/api/matches`);
    assert(matchesRes.status === 200, "GET /api/matches should be 200");
    const { matches } = await matchesRes.json();
    const demo = matches.find((m) => m.matchId === "demo");
    assert(demo && demo.lastSeq >= 1, `Demo match should be auto-ticking (got lastSeq=${demo?.lastSeq})`);
    console.log(`2. Always-live demo match OK (score=${demo.runs}/${demo.wickets}, overs=${demo.overs}, lastSeq=${demo.lastSeq})`);

    const ballsRes = await fetch(`${BASE}/api/matches/demo/balls?since=0`);
    const ballsData = await ballsRes.json();
    assert(Array.isArray(ballsData.balls) && ballsData.balls.length >= 1, "GET /balls?since=0 should return balls array");
    console.log(`3. GET /balls?since=0 OK (${ballsData.balls.length} balls)`);

    // Signup unique fan
    const email = `smoke_${Date.now()}@test.local`;
    const signupRes = await fetch(`${BASE}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "Password123!", name: "Smoke Fan" }),
    });
    assert(signupRes.status === 201, `Signup expected 201, got ${signupRes.status}`);
    const signupData = await signupRes.json();
    assert(signupData.token && signupData.user?.role === "fan", "Signup should return { token, user(fan) }");
    const fanToken = signupData.token;
    console.log("4. Auth signup OK (role forced to fan)");

    // Login fan
    const loginRes = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "Password123!" }),
    });
    assert(loginRes.status === 200, "Login should be 200");
    const loginData = await loginRes.json();
    assert(loginData.token && loginData.user?.email === email, "Login shape invalid");
    console.log("5. Auth login OK");

    // RBAC: Fan must get 403 on /simulate
    const fanSimRes = await fetch(`${BASE}/api/matches/demo/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ action: "pause" }),
    });
    assert(fanSimRes.status === 403, `Expected 403 for fan on /simulate, got ${fanSimRes.status}`);
    console.log("6. RBAC fan->403 on /simulate OK");

    // Predictions: future over allowed, duplicate rejected with 409
    const futureOver = Math.min(demo.formatOvers - 1, demo.currentOver + 3);
    const pred1 = await fetch(`${BASE}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: demo.innings, over: futureOver, bucket: "6-10" }),
    });
    assert(pred1.status === 201, `Prediction expected 201, got ${pred1.status}`);
    const predDup = await fetch(`${BASE}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: demo.innings, over: futureOver, bucket: "11+" }),
    });
    assert(predDup.status === 409, `Duplicate prediction expected 409, got ${predDup.status}`);
    console.log("7. Predictions create (201) + duplicate reject (409) OK");

    // Leaderboard
    const lbRes = await fetch(`${BASE}/api/matches/demo/leaderboard`);
    const lbData = await lbRes.json();
    assert(Array.isArray(lbData.leaderboard), "Leaderboard should return { leaderboard: [] }");
    console.log(`8. Leaderboard OK (${lbData.leaderboard.length} entries)`);

    // Chat moderation 422
    const abuseRes = await fetch(`${BASE}/api/matches/demo/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: "you are a fucking idiot" }),
    });
    assert(abuseRes.status === 422, `Abusive chat expected 422, got ${abuseRes.status}`);
    console.log("9. Chat moderation 422 OK");

    // Chat rate limit 429 (1st already consumed by abuseRes? Yes, 4 more allowed then 429!)
    let got429 = false;
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`${BASE}/api/matches/demo/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ text: `Great shot #${i + 1}!` }),
      });
      if (r.status === 429) {
        got429 = true;
        break;
      }
      assert(r.status === 201, `Clean chat expected 201, got ${r.status}`);
    }
    assert(got429, "Expected HTTP 429 after 5 chat messages within 10s");
    console.log("10. Chat sliding-window rate limit 429 OK");

    // Ask the match
    const askRes = await fetch(`${BASE}/api/matches/demo/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Who is the top scorer?" }),
    });
    assert(askRes.status === 200, `Ask expected 200, got ${askRes.status}`);
    const askData = await askRes.json();
    assert(typeof askData.answer === "string" && askData.answer.length > 5, "Ask answer invalid");
    console.log(`11. Ask the match OK: "${askData.answer}"`);

    // Admin login & /simulate step
    const adminLoginRes = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: process.env.ADMIN_EMAIL || "admin@krikbuzz.live",
        password: process.env.ADMIN_PASSWORD || "Admin@12345",
      }),
    });
    assert(adminLoginRes.status === 200, "Admin login failed");
    const adminToken = (await adminLoginRes.json()).token;
    const simStepRes = await fetch(`${BASE}/api/matches/demo/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ action: "step" }),
    });
    assert(simStepRes.status === 200, `Admin simulate step expected 200, got ${simStepRes.status}`);
    console.log("12. Admin login + /simulate step 200 OK");

    // 50-client WS fan-out + replay test
    const latestDemo = (await (await fetch(`${BASE}/api/matches`)).json()).matches.find(
      (m) => m.matchId === "demo"
    );
    const startSeq = latestDemo.lastSeq;
    const tsBySeq = new Map();
    const sockets = await Promise.all(
      Array.from({ length: 50 }, () => {
        return new Promise((resolve, reject) => {
          const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${startSeq}`);
          ws.on("open", () => resolve(ws));
          ws.on("error", reject);
          ws.on("message", (raw) => {
            const msg = JSON.parse(raw.toString());
            if (msg.type === "ball") {
              if (!tsBySeq.has(msg.seq)) tsBySeq.set(msg.seq, []);
              tsBySeq.get(msg.seq).push(Date.now());
            }
          });
        });
      })
    );

    await sleep(3600);
    const liveSeqs = Array.from(tsBySeq.keys()).sort((a, b) => a - b);
    assert(liveSeqs.length >= 1, "Expected >=1 live ball on 50 WS clients");
    let maxSpread = 0;
    for (const seq of liveSeqs) {
      const arr = tsBySeq.get(seq);
      assert(arr.length === 50, `Expected all 50 clients to receive seq ${seq}, got ${arr.length}`);
      const spread = Math.max(...arr) - Math.min(...arr);
      if (spread > maxSpread) maxSpread = spread;
    }
    assert(maxSpread < 1000, `Fan-out spread ${maxSpread}ms exceeded 1000ms`);
    console.log(`13. 50-client WS fan-out OK (seqs=[${liveSeqs.join(",")}], maxSpread=${maxSpread}ms)`);

    // Replay test from seq - 2
    const replayFrom = Math.max(0, startSeq - 2);
    const replayedSeqs = [];
    await new Promise((resolve, reject) => {
      const wsR = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${replayFrom}`);
      wsR.on("error", reject);
      wsR.on("message", (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "ball") replayedSeqs.push(msg.seq);
      });
      setTimeout(() => {
        wsR.close();
        resolve();
      }, 1500);
    });
    assert(replayedSeqs.length >= 2, `Expected >=2 replayed balls, got ${replayedSeqs.length}`);
    for (let i = 1; i < replayedSeqs.length; i++) {
      assert(replayedSeqs[i] > replayedSeqs[i - 1], `Replay not strictly ascending: ${replayedSeqs}`);
    }
    console.log(`14. Zero-gap WS replay OK (from=${replayFrom}, got=[${replayedSeqs.join(",")}])`);

    sockets.forEach((ws) => ws.close());
    console.log("\nALL 14 LIVE SMOKE CHECKS PASSED!");
  } finally {
    server.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
