import mongoose from "mongoose";

const teamSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    players: { type: [String], default: [] },
    bowlers: { type: [String], default: [] },
  },
  { _id: false }
);

const inningsSummarySchema = new mongoose.Schema(
  {
    innings: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    overs: { type: String, required: true },
    highlights: { type: [String], default: [] },
    generatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    title: { type: String, required: true },
    teams: {
      home: { type: teamSchema, required: true },
      away: { type: teamSchema, required: true },
    },
    formatOvers: { type: Number, default: 20 },
    status: {
      type: String,
      enum: ["live", "paused", "completed"],
      default: "live",
    },
    loopCount: { type: Number, default: 1 },
    innings: { type: Number, enum: [1, 2], default: 1 },
    currentOver: { type: Number, default: 0 }, // 0-indexed over in progress
    legalBallsInOver: { type: Number, default: 0 }, // 0..5
    totalLegalBalls: { type: Number, default: 0 },
    runs: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    target: { type: Number, default: null },
    firstInningsScore: {
      runs: { type: Number, default: null },
      wickets: { type: Number, default: null },
      overs: { type: String, default: null },
      team: { type: String, default: null },
    },
    lastSeq: { type: Number, default: 0 }, // monotonically increasing across demo loops
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    striker: { type: String, default: "" },
    nonStriker: { type: String, default: "" },
    bowler: { type: String, default: "" },
    previousBowler: { type: String, default: "" },
    fallenBatters: { type: [String], default: [] },
    nextBatterIndex: { type: Number, default: 2 },
    resultText: { type: String, default: "" },
    inningsBreakUntil: { type: Date, default: null },
    inningsSummaries: { type: [inningsSummarySchema], default: [] },
    simulatorRunning: { type: Boolean, default: true },
    simIntervalMs: { type: Number, default: 2500 },
  },
  { timestamps: true }
);

export const Match = mongoose.model("Match", matchSchema);
