import { describe, expect, it } from "vitest";
import { generateFallbackInningsHighlights, generateInningsSummary } from "../src/services/gemini.service.js";

const sampleInnings = {
  innings: 1,
  team: "IND",
  runs: 168,
  wickets: 6,
  overs: "20.0",
  runRate: 8.4,
  extras: { total: 9 },
  batting: [
    { name: "V. Kohli", runs: 58, balls: 36, fours: 6, sixes: 2, strikeRate: 161.11 },
    { name: "R. Sharma", runs: 42, balls: 27, fours: 5, sixes: 2, strikeRate: 155.56 },
  ],
  topScorer: { name: "V. Kohli", runs: 58, balls: 36, fours: 6, sixes: 2, strikeRate: 161.11 },
  bestBowler: { name: "M. Starc", wickets: 3, runs: 28, overs: "4.0", economy: 7.0 },
  highestOver: { displayOver: 18, runs: 16, wickets: 0 },
};

describe("AI innings summary (G2)", () => {
  it("fallback produces strictly 3 grounded highlights using real numbers", () => {
    const highlights = generateFallbackInningsHighlights(sampleInnings);
    expect(highlights).toHaveLength(3);
    expect(highlights[0]).toContain("168/6");
    expect(highlights[0]).toContain("V. Kohli");
    expect(highlights[1]).toContain("M. Starc");
    expect(highlights[1]).toContain("3 wickets");
    expect(highlights[2]).toContain("Over 18");
    expect(highlights[2]).toContain("16 runs");
  });

  it("generateInningsSummary always returns 3 non-empty highlights", async () => {
    const highlights = await generateInningsSummary(sampleInnings);
    expect(Array.isArray(highlights)).toBe(true);
    expect(highlights).toHaveLength(3);
    for (const h of highlights) {
      expect(typeof h).toBe("string");
      expect(h.length).toBeGreaterThan(10);
    }
  });
});
