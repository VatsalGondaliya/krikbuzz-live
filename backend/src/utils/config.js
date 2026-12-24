export const config = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  mongoUrl: process.env.MONGODB_URL || "",
  jwtSecret:
    process.env.JWT_SECRET || "dev-only-krikbuzz-secret-change-in-production",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  corsOrigins: process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean)
    : ["http://localhost:5173", "http://localhost:4173"],
  adminEmail: (process.env.ADMIN_EMAIL || "admin@krikbuzz.live").toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || "Admin@12345",
  adminName: process.env.ADMIN_NAME || "Krikbuzz Admin",
  simIntervalMs: Math.min(3000, Math.max(500, Number(process.env.SIM_INTERVAL_MS) || 2500)),
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
};
