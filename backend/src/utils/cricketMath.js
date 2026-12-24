export const PREDICTION_BUCKETS = ["0-5", "6-10", "11+"];

/**
 * Format cricket overs strictly from legal deliveries (6 legal balls per over).
 * e.g., 7 -> "1.1", 12 -> "2.0"
 */
export function formatOvers(totalLegalBalls) {
  const safeBalls = Math.max(0, Math.floor(totalLegalBalls || 0));
  const completedOvers = Math.floor(safeBalls / 6);
  const balls = safeBalls % 6;
  return `${completedOvers}.${balls}`;
}

/**
 * Calculate runs per over (run rate) rounded to 2 decimal places.
 */
export function calculateRunRate(runs, totalLegalBalls) {
  if (!totalLegalBalls || totalLegalBalls <= 0) return 0;
  return Number(((runs / totalLegalBalls) * 6).toFixed(2));
}

/**
 * Map total runs scored in an over to the prediction bucket.
 */
export function getRunsBucket(runs) {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

/**
 * Score a prediction against actual runs in the over:
 * - 10 points for exact bucket
 * - 3 points for adjacent bucket
 * - 0 points otherwise
 */
export function scorePredictionBucket(predictedBucket, actualRuns) {
  const actualBucket = getRunsBucket(actualRuns);
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);

  if (predictedIdx === -1 || actualIdx === -1) return 0;
  const diff = Math.abs(predictedIdx - actualIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

/**
 * Format a short deterministic delivery label for UI pills and logs.
 */
export function formatBallBadge(ball) {
  if (ball.isWicket) return "W";
  if (ball.extraType === "wide") return ball.totalRuns > 1 ? `${ball.totalRuns}wd` : "WD";
  if (ball.extraType === "no_ball") return ball.totalRuns > 1 ? `${ball.totalRuns}nb` : "NB";
  if (ball.extraType === "bye") return `${ball.totalRuns}b`;
  if (ball.extraType === "leg_bye") return `${ball.totalRuns}lb`;
  return String(ball.runsBatter);
}
