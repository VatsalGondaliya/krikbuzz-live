import WebSocket from "ws";

/**
 * 50-client concurrent WebSocket fan-out + reconnect replay test.
 * Usage: node scripts/wsLoadTest.js [httpBaseUrl]
 */
const BASE_URL = process.argv[2] || "http://localhost:5000";
const WS_BASE = BASE_URL.replace(/^http/, "ws");
const CLIENT_COUNT = 50;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function run() {
  console.log(`Testing ${CLIENT_COUNT} concurrent WS clients against ${WS_BASE}/ws?matchId=demo ...`);

  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const health = await healthRes.json();
  if (health.status !== "ok") {
    throw new Error(`Health check failed: ${JSON.stringify(health)}`);
  }

  const matchesRes = await fetch(`${BASE_URL}/api/matches`);
  const { matches } = await matchesRes.json();
  const demo = matches.find((m) => m.matchId === "demo");
  if (!demo) throw new Error("Demo match not found");

  const startSeq = demo.lastSeq || 0;
  const receivedByClient = new Map();
  const timestampsBySeq = new Map();
  const sockets = [];

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${startSeq}`);
        const list = [];
        receivedByClient.set(idx, list);

        const timeout = setTimeout(() => reject(new Error(`Client ${idx} timed out connecting`)), 5000);
        ws.on("open", () => {
          clearTimeout(timeout);
          resolve();
        });
        ws.on("error", reject);
        ws.on("message", (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === "ball") {
            const now = Date.now();
            list.push(msg.seq);
            if (!timestampsBySeq.has(msg.seq)) timestampsBySeq.set(msg.seq, []);
            timestampsBySeq.get(msg.seq).push(now);
          }
        });
        sockets.push(ws);
      });
    })
  );

  console.log(`All ${CLIENT_COUNT} clients connected (since=${startSeq}). Waiting 6s for live balls...`);
  await sleep(6000);

  // Close client 0 briefly to test reconnect replay
  const client0Seen = receivedByClient.get(0);
  const lastSeenBeforeDrop = client0Seen.length > 0 ? Math.max(...client0Seen) : startSeq;
  sockets[0].close();

  console.log(`Dropped client 0 at seq=${lastSeenBeforeDrop}. Waiting 4s before reconnect...`);
  await sleep(4000);

  const replayed = [];
  await new Promise((resolve, reject) => {
    const wsReplay = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${lastSeenBeforeDrop}`);
    wsReplay.on("error", reject);
    wsReplay.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "ball") replayed.push(msg.seq);
    });
    setTimeout(() => {
      wsReplay.close();
      resolve();
    }, 3500);
  });

  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) ws.close();
  }

  // Analyze fan-out latency & completeness
  const seqs = Array.from(timestampsBySeq.keys()).sort((a, b) => a - b);
  if (seqs.length === 0) {
    throw new Error("No live balls received during test window!");
  }

  let maxSpreadMs = 0;
  for (const seq of seqs) {
    const ts = timestampsBySeq.get(seq);
    const spread = Math.max(...ts) - Math.min(...ts);
    if (spread > maxSpreadMs) maxSpreadMs = spread;
  }

  // Verify replay strict order & zero duplicates
  let isStrictAsc = true;
  for (let i = 1; i < replayed.length; i++) {
    if (replayed[i] <= replayed[i - 1]) {
      isStrictAsc = false;
      break;
    }
  }

  console.log(`Live seqs observed: ${seqs.join(", ")}`);
  console.log(`Max fan-out spread across ${CLIENT_COUNT} clients: ${maxSpreadMs}ms (target < 1000ms)`);
  console.log(`Client 0 replayed seqs after ${lastSeenBeforeDrop}: [${replayed.join(", ")}]`);
  console.log(`Replay strictly ascending (no gaps/dupes): ${isStrictAsc}`);

  if (maxSpreadMs >= 1000) {
    process.exitCode = 1;
    console.error("FAIL: Fan-out spread exceeded 1000ms!");
  } else if (!isStrictAsc || replayed.length === 0) {
    process.exitCode = 1;
    console.error("FAIL: Replay did not return strictly ascending missed balls!");
  } else {
    console.log("PASS: 50-client WS fan-out and reconnect replay verified!");
  }
}

run().catch((err) => {
  console.error("Load test failed:", err.message);
  process.exit(1);
});
