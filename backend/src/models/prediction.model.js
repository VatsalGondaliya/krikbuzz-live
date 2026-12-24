import mongoose from "mongoose";

const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    loopCount: { type: Number, default: 1 },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    userName: { type: String, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true },
    bucket: {
      type: String,
      enum: ["0-5", "6-10", "11+"],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "scored"],
      default: "pending",
    },
    actualRuns: { type: Number, default: null },
    pointsAwarded: { type: Number, default: 0 },
  },
  { timestamps: true }
);

predictionSchema.index(
  { matchId: 1, loopCount: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);
predictionSchema.index({ matchId: 1, loopCount: 1, status: 1, innings: 1, over: 1 });

export const Prediction = mongoose.model("Prediction", predictionSchema);
