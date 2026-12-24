import mongoose from "mongoose";

const scoreAfterSchema = new mongoose.Schema(
  {
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    overs: { type: String, required: true },
    legalBalls: { type: Number, required: true },
    runRate: { type: Number, required: true },
  },
  { _id: false }
);

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    seq: { type: Number, required: true },
    loopCount: { type: Number, default: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true }, // 0-indexed over number
    ballInOver: { type: Number, required: true }, // 1..6 for legal; 0..5 current count for extra
    isLegal: { type: Boolean, required: true },
    batter: { type: String, required: true },
    bowler: { type: String, required: true },
    runsBatter: { type: Number, default: 0 },
    runsExtra: { type: Number, default: 0 },
    totalRuns: { type: Number, required: true },
    extraType: {
      type: String,
      enum: [null, "wide", "no_ball", "bye", "leg_bye"],
      default: null,
    },
    isWicket: { type: Boolean, default: false },
    wicketType: {
      type: String,
      enum: [null, "bowled", "caught", "lbw", "run_out"],
      default: null,
    },
    dismissedBatter: { type: String, default: null },
    commentary: { type: String, default: "" },
    scoreAfter: { type: scoreAfterSchema, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, loopCount: 1, innings: 1, over: 1 });

export const Ball = mongoose.model("Ball", ballSchema);
