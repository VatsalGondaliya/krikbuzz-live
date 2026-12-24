import { describe, expect, it } from "vitest";
import {
  calculateRunRate,
  formatBallBadge,
  formatOvers,
  getRunsBucket,
  scorePredictionBucket,
} from "../src/utils/cricketMath.js";
import { checkRateLimit, resetRateLimiter } from "../src/utils/rateLimiter.js";

describe("cricketMath", () => {
  it("formats overs strictly from legal balls", () => {
    expect(formatOvers(0)).toBe("0.0");
    expect(formatOvers(1)).toBe("0.1");
    expect(formatOvers(5)).toBe("0.5");
    expect(formatOvers(6)).toBe("1.0");
    expect(formatOvers(7)).toBe("1.1");
    expect(formatOvers(120)).toBe("20.0");
  });

  it("calculates run rate rounded to 2 decimal places", () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(12, 6)).toBe(12);
    expect(calculateRunRate(10, 7)).toBe(8.57);
    expect(calculateRunRate(45, 30)).toBe(9);
  });

  it("maps runs to exact buckets", () => {
    expect(getRunsBucket(0)).toBe("0-5");
    expect(getRunsBucket(5)).toBe("0-5");
    expect(getRunsBucket(6)).toBe("6-10");
    expect(getRunsBucket(10)).toBe("6-10");
    expect(getRunsBucket(11)).toBe("11+");
    expect(getRunsBucket(24)).toBe("11+");
  });

  it("scores prediction buckets: 10 exact, 3 adjacent, 0 miss", () => {
    expect(scorePredictionBucket("0-5", 3)).toBe(10);
    expect(scorePredictionBucket("0-5", 8)).toBe(3);
    expect(scorePredictionBucket("0-5", 14)).toBe(0);

    expect(scorePredictionBucket("6-10", 4)).toBe(3);
    expect(scorePredictionBucket("6-10", 7)).toBe(10);
    expect(scorePredictionBucket("6-10", 12)).toBe(3);

    expect(scorePredictionBucket("11+", 2)).toBe(0);
    expect(scorePredictionBucket("11+", 9)).toBe(3);
    expect(scorePredictionBucket("11+", 18)).toBe(10);
  });

  it("formats delivery badges cleanly", () => {
    expect(formatBallBadge({ isWicket: true })).toBe("W");
    expect(formatBallBadge({ isWicket: false, extraType: "wide", totalRuns: 1 })).toBe("WD");
    expect(formatBallBadge({ isWicket: false, extraType: "no_ball", totalRuns: 5 })).toBe("5nb");
    expect(formatBallBadge({ isWicket: false, extraType: null, runsBatter: 6 })).toBe("6");
  });
});

describe("rateLimiter", () => {
  it("allows 5 messages per 10 seconds and blocks the 6th", () => {
    resetRateLimiter();
    for (let i = 0; i < 5; i++) {
      expect(checkRateLimit("chat:demo:user1", 5, 10_000).allowed).toBe(true);
    }
    const blocked = checkRateLimit("chat:demo:user1", 5, 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Different user has independent quota
    expect(checkRateLimit("chat:demo:user2", 5, 10_000).allowed).toBe(true);
  });
});
