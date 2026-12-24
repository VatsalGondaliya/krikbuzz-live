import { z } from "zod";
import { Ball } from "../models/ball.model.js";
import { ChatMessage } from "../models/chatMessage.model.js";
import { Match } from "../models/match.model.js";
import { Prediction } from "../models/prediction.model.js";
import { answerMatchQuestion, moderateChatMessage } from "../services/gemini.service.js";
import { getMatchLeaderboard } from "../services/prediction.service.js";
import {
  getSimulatorInterval,
  isSimulatorRunning,
  resetMatchState,
  simulateOneBall,
  startSimulator,
  stopSimulator,
} from "../services/simulator.service.js";
import { buildMatchScorecard, serializeMatchSummary } from "../services/stats.service.js";
import { matchChannel, publishEvent } from "../utils/eventBus.js";
import { checkRateLimit } from "../utils/rateLimiter.js";

const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(0).max(50),
  bucket: z.enum(["0-5", "6-10", "11+"]),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, "Message cannot be empty").max(300, "Message too long (max 300 chars)"),
});

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Question must be at least 2 characters")
    .max(300, "Question too long (max 300 chars)"),
});

const simulateSchema = z.object({
  action: z.enum(["start", "pause", "resume", "reset", "step", "speed"]).default("start"),
  intervalMs: z.coerce.number().int().min(500).max(5000).optional(),
});

function formatBallForClient(ball) {
  return {
    type: "ball",
    matchId: ball.matchId,
    seq: ball.seq,
    loopCount: ball.loopCount,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    isLegal: ball.isLegal,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBatter: ball.runsBatter,
    runsExtra: ball.runsExtra,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    commentary: ball.commentary || "",
    scoreAfter: ball.scoreAfter,
    createdAt: ball.createdAt,
  };
}

export async function listMatches(_req, res, next) {
  try {
    const matches = await Match.find({}).lean();
    matches.sort((a, b) => {
      if (a.matchId === "demo") return -1;
      if (b.matchId === "demo") return 1;
      return new Date(b.updatedAt) - new Date(a.updatedAt);
    });

    return res.status(200).json({
      matches: matches.map(serializeMatchSummary),
    });
  } catch (err) {
    next(err);
  }
}

export async function getMatch(req, res, next) {
  try {
    const scorecard = await buildMatchScorecard(req.params.id);
    if (!scorecard) {
      return res.status(404).json({ error: "Match not found" });
    }
    return res.status(200).json({ match: scorecard });
  } catch (err) {
    next(err);
  }
}

export async function getBallsSince(req, res, next) {
  try {
    const { id } = req.params;
    const rawSince = req.query.since;
    let since = 0;

    if (rawSince !== undefined && rawSince !== "") {
      since = Number(rawSince);
      if (!Number.isInteger(since) || since < 0) {
        return res.status(400).json({ error: "Query param 'since' must be a non-negative integer" });
      }
    }

    const rawLimit = Number(req.query.limit || 500);
    const limit = Math.min(1000, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 500));

    const matchExists = await Match.exists({ matchId: id });
    if (!matchExists) {
      return res.status(404).json({ error: "Match not found" });
    }

    const balls = await Ball.find({ matchId: id, seq: { $gt: since } })
      .sort({ seq: 1 })
      .limit(limit)
      .lean();

    return res.status(200).json({
      balls: balls.map(formatBallForClient),
    });
  } catch (err) {
    next(err);
  }
}

export async function createPrediction(req, res, next) {
  try {
    const { id } = req.params;
    const { innings, over, bucket } = predictionSchema.parse(req.body);

    const match = await Match.findOne({ matchId: id }).lean();
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }

    if (over >= match.formatOvers) {
      return res.status(400).json({
        error: `Over must be between 0 and ${match.formatOvers - 1}`,
      });
    }

    // Lock check: reject if innings already passed, over already passed, or first ball already bowled
    const overAlreadyPassed =
      innings < match.innings ||
      (innings === match.innings && over < match.currentOver);

    const overStarted =
      overAlreadyPassed ||
      Boolean(
        await Ball.exists({
          matchId: id,
          loopCount: match.loopCount,
          innings,
          over,
        })
      );

    if (overStarted) {
      return res.status(409).json({
        error: "Predictions are locked once an over has started",
      });
    }

    try {
      const prediction = await Prediction.create({
        matchId: id,
        loopCount: match.loopCount,
        userId: req.user._id,
        userName: req.user.name,
        innings,
        over,
        bucket,
        status: "pending",
        pointsAwarded: 0,
      });

      return res.status(201).json({
        prediction: {
          id: prediction._id.toString(),
          matchId: prediction.matchId,
          innings: prediction.innings,
          over: prediction.over,
          bucket: prediction.bucket,
          status: prediction.status,
          pointsAwarded: prediction.pointsAwarded,
        },
      });
    } catch (err) {
      if (err?.code === 11000) {
        return res.status(409).json({
          error: "You have already submitted a prediction for this over",
        });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
}

export async function getMyPredictions(req, res, next) {
  try {
    const { id } = req.params;
    const match = await Match.findOne({ matchId: id }).lean();
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }

    const predictions = await Prediction.find({
      matchId: id,
      loopCount: match.loopCount,
      userId: req.user._id,
    })
      .sort({ innings: -1, over: -1 })
      .lean();

    return res.status(200).json({
      predictions: predictions.map((p) => ({
        id: p._id.toString(),
        matchId: p.matchId,
        innings: p.innings,
        over: p.over,
        bucket: p.bucket,
        status: p.status,
        actualRuns: p.actualRuns,
        pointsAwarded: p.pointsAwarded,
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function getLeaderboard(req, res, next) {
  try {
    const { id } = req.params;
    const match = await Match.findOne({ matchId: id }).lean();
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }

    const leaderboard = await getMatchLeaderboard(id, match.loopCount);
    return res.status(200).json({ leaderboard });
  } catch (err) {
    next(err);
  }
}

export async function getChatMessages(req, res, next) {
  try {
    const { id } = req.params;
    const rawLimit = Number(req.query.limit || 50);
    const limit = Math.min(200, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 50));

    const matchExists = await Match.exists({ matchId: id });
    if (!matchExists) {
      return res.status(404).json({ error: "Match not found" });
    }

    const messages = await ChatMessage.find({ matchId: id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    messages.reverse();

    return res.status(200).json({
      messages: messages.map((m) => ({
        id: m._id.toString(),
        matchId: m.matchId,
        userId: m.userId.toString(),
        userName: m.userName,
        text: m.text,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function postChatMessage(req, res, next) {
  try {
    const { id } = req.params;
    const { text } = chatSchema.parse(req.body);

    const matchExists = await Match.exists({ matchId: id });
    if (!matchExists) {
      return res.status(404).json({ error: "Match not found" });
    }

    // Rate limit FIRST (5 messages per 10 seconds per user per match)
    const rateKey = `chat:${id}:${req.user._id.toString()}`;
    const limitResult = checkRateLimit(rateKey, 5, 10_000);
    if (!limitResult.allowed) {
      res.set("Retry-After", String(limitResult.retryAfterSeconds));
      return res.status(429).json({
        error: "Rate limit exceeded (max 5 messages per 10 seconds)",
        retryAfterSeconds: limitResult.retryAfterSeconds,
      });
    }

    // AI moderation (blocks abuse with HTTP 422)
    const moderation = await moderateChatMessage(text);
    if (!moderation.safe) {
      return res.status(422).json({
        error: "Message blocked by moderation",
        reason: moderation.reason,
      });
    }

    const saved = await ChatMessage.create({
      matchId: id,
      userId: req.user._id,
      userName: req.user.name,
      text,
    });

    const messagePayload = {
      id: saved._id.toString(),
      matchId: saved.matchId,
      userId: saved.userId.toString(),
      userName: saved.userName,
      text: saved.text,
      createdAt: saved.createdAt,
    };

    publishEvent(matchChannel(id), {
      type: "chat",
      matchId: id,
      message: messagePayload,
    });

    return res.status(201).json({ message: messagePayload });
  } catch (err) {
    next(err);
  }
}

export async function askMatch(req, res, next) {
  try {
    const { id } = req.params;
    const { question } = askSchema.parse(req.body);

    const scorecard = await buildMatchScorecard(id);
    if (!scorecard) {
      return res.status(404).json({ error: "Match not found" });
    }

    const answer = await answerMatchQuestion(question, scorecard);
    return res.status(200).json({ answer });
  } catch (err) {
    next(err);
  }
}

export async function simulateControl(req, res, next) {
  try {
    const { id } = req.params;
    const { action, intervalMs } = simulateSchema.parse(req.body || {});

    let match = await Match.findOne({ matchId: id });
    if (!match) {
      return res.status(404).json({ error: "Match not found" });
    }

    if (action === "start" || action === "resume") {
      const ms = intervalMs ?? match.simIntervalMs ?? 2500;
      match.simulatorRunning = true;
      match.simIntervalMs = ms;
      if (match.status === "paused") match.status = "live";
      await match.save();
      startSimulator(id, ms);
      publishEvent(matchChannel(id), {
        type: "match_state",
        matchId: id,
        match: serializeMatchSummary(match),
      });
    } else if (action === "pause") {
      match.simulatorRunning = false;
      match.status = "paused";
      await match.save();
      stopSimulator(id);
      publishEvent(matchChannel(id), {
        type: "match_state",
        matchId: id,
        match: serializeMatchSummary(match),
      });
    } else if (action === "step") {
      const ball = await simulateOneBall(id);
      match = await Match.findOne({ matchId: id });
      return res.status(200).json({
        matchId: id,
        action,
        status: match.status,
        simulatorRunning: isSimulatorRunning(id),
        intervalMs: getSimulatorInterval(id) || match.simIntervalMs,
        lastSeq: match.lastSeq,
        ball,
      });
    } else if (action === "reset") {
      match = await resetMatchState(id);
    } else if (action === "speed") {
      const ms = intervalMs ?? match.simIntervalMs ?? 2500;
      match.simIntervalMs = ms;
      await match.save();
      if (isSimulatorRunning(id)) {
        startSimulator(id, ms);
      }
    }

    return res.status(200).json({
      matchId: id,
      action,
      status: match.status,
      simulatorRunning: isSimulatorRunning(id),
      intervalMs: getSimulatorInterval(id) || match.simIntervalMs,
      lastSeq: match.lastSeq,
    });
  } catch (err) {
    next(err);
  }
}
