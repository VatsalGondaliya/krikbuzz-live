import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../src/app.js";

describe("API contract (stateless guards)", () => {
  it("GET /api/health returns exact flat { status: 'ok' }", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("POST /api/matches/demo/simulate rejects unauthenticated requests with 401", async () => {
    const res = await request(app).post("/api/matches/demo/simulate").send({ action: "pause" });
    expect(res.status).toBe(401);
  });

  it("POST /api/matches/demo/predictions rejects unauthenticated requests with 401", async () => {
    const res = await request(app)
      .post("/api/matches/demo/predictions")
      .send({ innings: 1, over: 1, bucket: "6-10" });
    expect(res.status).toBe(401);
  });

  it("POST /api/matches/demo/chat rejects unauthenticated requests with 401", async () => {
    const res = await request(app).post("/api/matches/demo/chat").send({ text: "hello" });
    expect(res.status).toBe(401);
  });

  it("POST /api/auth/signup validates payload with 400", async () => {
    const res = await request(app).post("/api/auth/signup").send({ email: "bad", password: "12" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it("unknown route returns 404 JSON", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error).toBeTruthy();
  });
});
