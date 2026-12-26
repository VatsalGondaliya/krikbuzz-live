import "dotenv/config";
import http from "node:http";
import { app } from "./app.js";
import connectDB from "./db/index.js";
import { seedAdminUser, seedDemoMatch, seedSampleMatches } from "./services/seed.service.js";
import { startSimulator } from "./services/simulator.service.js";
import { config } from "./utils/config.js";
import { attachWebSocketHub } from "./ws/wsHub.js";

const PORT = config.port;

async function bootstrap() {
  await connectDB();
  await seedAdminUser();
  const demoMatch = await seedDemoMatch();
  await seedSampleMatches();

  const server = http.createServer(app);
  attachWebSocketHub(server);

  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT} (HTTP + WS /ws)`);
    // Auto-start always-live "demo" match without requiring /simulate call
    if (demoMatch.simulatorRunning !== false) {
      startSimulator("demo", demoMatch.simIntervalMs || config.simIntervalMs);
    }
  });
}

bootstrap().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
