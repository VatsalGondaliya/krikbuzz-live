import mongoose from "mongoose";
import { Ball } from "../models/ball.model.js";
import { Prediction } from "../models/prediction.model.js";
import { scorePredictionBucket } from "../utils/cricketMath.js";
import { matchChannel, publishEvent } from "../utils/eventBus.js";

/**
 * Score all pending predictions for a completed over and emit updated leaderboard.
 */
export async function scoreOverPredictions(matchId, loopCount, innings, over) {
  const pending = await Prediction.find({
    matchId,
    loopCount,
    innings,
    over,
    status: "pending",
  }).lean();

  if (pending.length === 0) return;

  const overBalls = await Ball.find({
    matchId,
    loopCount,
    innings,
    over,
  }).lean();

  const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);

  const ops = pending.map((pred) => {
    const pointsAwarded = scorePredictionBucket(pred.bucket, actualRuns);
    return {
      updateOne: {
        filter: { _id: pred._id },
        update: {
          $set: {
            status: "scored",
            actualRuns,
            pointsAwarded,
          },
        },
      },
    };
  });

  await Prediction.bulkWrite(ops);

  const leaderboard = await getMatchLeaderboard(matchId, loopCount);
  publishEvent(matchChannel(matchId), {
    type: "leaderboard",
    matchId,
    innings,
    over,
    actualRuns,
    leaderboard,
  });
}

/**
 * Aggregate live leaderboard for a match (scoped to current loopCount).
 */
export async function getMatchLeaderboard(matchId, loopCount = null, limit = 50) {
  const matchStage = { matchId };
  if (loopCount !== null) {
    matchStage.loopCount = loopCount;
  }

  const rows = await Prediction.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: "$userId",
        name: { $last: "$userName" },
        points: { $sum: "$pointsAwarded" },
        predictions: { $sum: 1 },
        scoredPredictions: {
          $sum: { $cond: [{ $eq: ["$status", "scored"] }, 1, 0] },
        },
        exactHits: {
          $sum: { $cond: [{ $eq: ["$pointsAwarded", 10] }, 1, 0] },
        },
      },
    },
    { $sort: { points: -1, exactHits: -1, name: 1 } },
    { $limit: limit },
  ]);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row._id instanceof mongoose.Types.ObjectId ? row._id.toString() : String(row._id),
    name: row.name,
    points: row.points,
    exactHits: row.exactHits,
    predictions: row.predictions,
    scoredPredictions: row.scoredPredictions,
  }));
}
