import { Ball } from "../models/ball.model.js";
import { ChatMessage } from "../models/chatMessage.model.js";
import { Match } from "../models/match.model.js";
import { calculateRunRate, formatOvers } from "../utils/cricketMath.js";
import { matchChannel, publishEvent } from "../utils/eventBus.js";
import {
  generateBallCommentary,
  generateFallbackCommentary,
  generateInningsSummary,
} from "./gemini.service.js";
import { scoreOverPredictions } from "./prediction.service.js";
import { buildMatchScorecard, serializeMatchSummary } from "./stats.service.js";

const timers = new Map();
const inFlight = new Set();

function pickWeighted(options) {
  const total = options.reduce((s, o) => s + o.weight, 0);
  let r = Math.random() * total;
  for (const opt of options) {
    r -= opt.weight;
    if (r <= 0) return opt.value;
  }
  return options[options.length - 1].value;
}

function getOutcomeForPhase(over) {
  // Powerplay (overs 0-5), Middle (6-14), Death (15-19)
  if (over < 6) {
    return pickWeighted([
      { weight: 32, value: { kind: "runs", runs: 0 } },
      { weight: 28, value: { kind: "runs", runs: 1 } },
      { weight: 10, value: { kind: "runs", runs: 2 } },
      { weight: 1, value: { kind: "runs", runs: 3 } },
      { weight: 14, value: { kind: "runs", runs: 4 } },
      { weight: 5, value: { kind: "runs", runs: 6 } },
      { weight: 4, value: { kind: "wicket" } },
      { weight: 3, value: { kind: "wide" } },
      { weight: 1, value: { kind: "no_ball" } },
      { weight: 1, value: { kind: "leg_bye" } },
      { weight: 1, value: { kind: "bye" } },
    ]);
  }
  if (over < 15) {
    return pickWeighted([
      { weight: 29, value: { kind: "runs", runs: 0 } },
      { weight: 36, value: { kind: "runs", runs: 1 } },
      { weight: 12, value: { kind: "runs", runs: 2 } },
      { weight: 1, value: { kind: "runs", runs: 3 } },
      { weight: 10, value: { kind: "runs", runs: 4 } },
      { weight: 3, value: { kind: "runs", runs: 6 } },
      { weight: 4.5, value: { kind: "wicket" } },
      { weight: 2, value: { kind: "wide" } },
      { weight: 0.5, value: { kind: "no_ball" } },
      { weight: 1, value: { kind: "leg_bye" } },
      { weight: 1, value: { kind: "bye" } },
    ]);
  }
  // Death overs
  return pickWeighted([
    { weight: 20, value: { kind: "runs", runs: 0 } },
    { weight: 26, value: { kind: "runs", runs: 1 } },
    { weight: 12, value: { kind: "runs", runs: 2 } },
    { weight: 1, value: { kind: "runs", runs: 3 } },
    { weight: 15, value: { kind: "runs", runs: 4 } },
    { weight: 9, value: { kind: "runs", runs: 6 } },
    { weight: 8, value: { kind: "wicket" } },
    { weight: 4.5, value: { kind: "wide" } },
    { weight: 1.5, value: { kind: "no_ball" } },
    { weight: 2, value: { kind: "leg_bye" } },
    { weight: 1, value: { kind: "bye" } },
  ]);
}

function getNextBowler(bowlers, previousBowler) {
  const candidates = bowlers.filter((b) => b !== previousBowler);
  const pool = candidates.length > 0 ? candidates : bowlers;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Reset match innings/score state while keeping `seq` strictly monotonically increasing!
 * For the always-live "demo" match, clears previous match Ball and ChatMessage documents
 * before the new match starts so Atlas storage stays bounded and chat starts fresh.
 */
export async function resetMatchState(matchId) {
  const match = await Match.findOne({ matchId });
  if (!match) return null;

  const clearedHistory = matchId === "demo";
  if (clearedHistory) {
    await Promise.all([
      Ball.deleteMany({ matchId }),
      ChatMessage.deleteMany({ matchId }),
    ]);
  }

  match.loopCount += 1;
  match.innings = 1;
  match.currentOver = 0;
  match.legalBallsInOver = 0;
  match.totalLegalBalls = 0;
  match.runs = 0;
  match.wickets = 0;
  match.target = null;
  match.firstInningsScore = { runs: null, wickets: null, overs: null, team: null };
  match.battingTeam = match.teams.home.code;
  match.bowlingTeam = match.teams.away.code;
  match.striker = match.teams.home.players[0];
  match.nonStriker = match.teams.home.players[1];
  match.bowler = match.teams.away.bowlers[0];
  match.previousBowler = "";
  match.fallenBatters = [];
  match.nextBatterIndex = 2;
  match.resultText = "";
  match.inningsBreakUntil = null;
  match.inningsSummaries = [];
  match.status = match.simulatorRunning ? "live" : "paused";
  await match.save();

  publishEvent(matchChannel(matchId), {
    type: "match_state",
    matchId,
    clearedHistory,
    match: serializeMatchSummary(match),
  });

  return match;
}

/**
 * Bowl and persist a single delivery, broadcast immediately, then generate Gemini commentary async.
 */
export async function simulateOneBall(matchId) {
  if (inFlight.has(matchId)) return null;
  inFlight.add(matchId);

  try {
    const match = await Match.findOne({ matchId });
    if (!match) return null;

    // Brief break between innings or before demo loop restart
    if (match.inningsBreakUntil && match.inningsBreakUntil > new Date()) {
      return null;
    }

    if (match.inningsBreakUntil && match.inningsBreakUntil <= new Date()) {
      match.inningsBreakUntil = null;
      if (match.status === "completed") {
        if (matchId === "demo") {
          return await resetMatchState(matchId);
        }
        match.simulatorRunning = false;
        await match.save();
        stopSimulator(matchId);
        return null;
      }
      // Transition from innings 1 to innings 2
      match.innings = 2;
      match.currentOver = 0;
      match.legalBallsInOver = 0;
      match.totalLegalBalls = 0;
      match.runs = 0;
      match.wickets = 0;
      match.battingTeam = match.teams.away.code;
      match.bowlingTeam = match.teams.home.code;
      match.striker = match.teams.away.players[0];
      match.nonStriker = match.teams.away.players[1];
      match.bowler = match.teams.home.bowlers[0];
      match.previousBowler = "";
      match.fallenBatters = [];
      match.nextBatterIndex = 2;
      await match.save();
      publishEvent(matchChannel(matchId), {
        type: "match_state",
        matchId,
        match: serializeMatchSummary(match),
      });
    }

    const battingSide =
      match.battingTeam === match.teams.home.code ? match.teams.home : match.teams.away;
    const bowlingSide =
      match.bowlingTeam === match.teams.home.code ? match.teams.home : match.teams.away;

    const outcome = getOutcomeForPhase(match.currentOver);
    const seq = match.lastSeq + 1;
    const over = match.currentOver;

    let isLegal = true;
    let runsBatter = 0;
    let runsExtra = 0;
    let extraType = null;
    let isWicket = false;
    let wicketType = null;
    let dismissedBatter = null;

    if (outcome.kind === "runs") {
      runsBatter = outcome.runs;
    } else if (outcome.kind === "wicket") {
      isWicket = true;
      wicketType = pickWeighted([
        { weight: 40, value: "caught" },
        { weight: 28, value: "bowled" },
        { weight: 20, value: "lbw" },
        { weight: 12, value: "run_out" },
      ]);
      dismissedBatter = match.striker;
    } else if (outcome.kind === "wide") {
      isLegal = false;
      extraType = "wide";
      runsExtra = Math.random() < 0.12 ? 2 : 1;
    } else if (outcome.kind === "no_ball") {
      isLegal = false;
      extraType = "no_ball";
      runsExtra = 1;
      runsBatter = pickWeighted([
        { weight: 55, value: 0 },
        { weight: 25, value: 1 },
        { weight: 15, value: 4 },
        { weight: 5, value: 6 },
      ]);
    } else if (outcome.kind === "bye") {
      extraType = "bye";
      runsExtra = Math.random() < 0.25 ? 2 : 1;
    } else if (outcome.kind === "leg_bye") {
      extraType = "leg_bye";
      runsExtra = Math.random() < 0.25 ? 2 : 1;
    }

    const totalRuns = runsBatter + runsExtra;
    const nextLegalBalls = match.totalLegalBalls + (isLegal ? 1 : 0);
    const nextLegalInOver = match.legalBallsInOver + (isLegal ? 1 : 0);
    const ballInOver = isLegal ? nextLegalInOver : match.legalBallsInOver;
    const nextRuns = match.runs + totalRuns;
    const nextWickets = match.wickets + (isWicket ? 1 : 0);

    const scoreAfter = {
      runs: nextRuns,
      wickets: nextWickets,
      overs: formatOvers(nextLegalBalls),
      legalBalls: nextLegalBalls,
      runRate: calculateRunRate(nextRuns, nextLegalBalls),
    };

    let ballDoc;
    try {
      ballDoc = await Ball.create({
        matchId,
        seq,
        loopCount: match.loopCount,
        innings: match.innings,
        over,
        ballInOver,
        isLegal,
        batter: match.striker,
        bowler: match.bowler,
        runsBatter,
        runsExtra,
        totalRuns,
        extraType,
        isWicket,
        wicketType,
        dismissedBatter,
        commentary: "",
        scoreAfter,
      });
    } catch (err) {
      // Self-heal if match.lastSeq fell behind balls (e.g. crash between Ball.create and match.save,
      // or a second simulator instance wrote to the same Atlas DB).
      if (err?.code === 11000) {
        const latest = await Ball.findOne({ matchId }).sort({ seq: -1 }).select("seq").lean();
        if (latest && latest.seq >= match.lastSeq) {
          await Match.updateOne({ matchId }, { $max: { lastSeq: latest.seq } });
          console.warn(
            `[simulator:${matchId}] Self-healed lastSeq ${match.lastSeq} -> ${latest.seq} after E11000`
          );
          return null;
        }
      }
      throw err;
    }

    // Update match state
    match.lastSeq = seq;
    match.runs = nextRuns;
    match.wickets = nextWickets;
    match.totalLegalBalls = nextLegalBalls;

    // Strike rotation on odd runs (exclude wide's single penalty run)
    const runsForStrike = extraType === "wide" ? runsExtra - 1 : runsBatter + (extraType === "bye" || extraType === "leg_bye" ? runsExtra : 0);
    if (isWicket) {
      match.fallenBatters.push(dismissedBatter);
      if (match.nextBatterIndex < battingSide.players.length) {
        match.striker = battingSide.players[match.nextBatterIndex];
        match.nextBatterIndex += 1;
      }
    } else if (runsForStrike % 2 === 1) {
      const tmp = match.striker;
      match.striker = match.nonStriker;
      match.nonStriker = tmp;
    }

    const overCompleted = isLegal && nextLegalInOver === 6;
    const allOut = nextWickets >= 10;
    const oversFinished = nextLegalBalls >= match.formatOvers * 6;
    const targetChased = match.innings === 2 && match.target !== null && nextRuns >= match.target;
    const inningsEnded = allOut || oversFinished || targetChased;

    if (overCompleted) {
      match.currentOver += 1;
      match.legalBallsInOver = 0;
      match.previousBowler = match.bowler;
      match.bowler = getNextBowler(bowlingSide.bowlers, match.previousBowler);
      // Swap strike at end of over
      const tmp = match.striker;
      match.striker = match.nonStriker;
      match.nonStriker = tmp;
    } else {
      match.legalBallsInOver = nextLegalInOver;
    }

    if (inningsEnded) {
      if (match.innings === 1) {
        match.target = nextRuns + 1;
        match.firstInningsScore = {
          runs: nextRuns,
          wickets: nextWickets,
          overs: scoreAfter.overs,
          team: match.battingTeam,
        };
        match.inningsBreakUntil = new Date(Date.now() + 6000);
      } else {
        match.status = "completed";
        if (targetChased) {
          match.resultText = `${match.battingTeam} won by ${10 - nextWickets} wicket${10 - nextWickets === 1 ? "" : "s"}`;
        } else if (nextRuns === match.target - 1) {
          match.resultText = "Match tied!";
        } else {
          const margin = match.target - 1 - nextRuns;
          match.resultText = `${match.bowlingTeam} won by ${margin} run${margin === 1 ? "" : "s"}`;
        }
        match.inningsBreakUntil = new Date(Date.now() + 8000);
      }
    }

    await match.save();

    // Publish ball immediately — NEVER blocked by Gemini!
    const ballPayload = {
      type: "ball",
      matchId: ballDoc.matchId,
      seq: ballDoc.seq,
      loopCount: ballDoc.loopCount,
      innings: ballDoc.innings,
      over: ballDoc.over,
      ballInOver: ballDoc.ballInOver,
      isLegal: ballDoc.isLegal,
      batter: ballDoc.batter,
      bowler: ballDoc.bowler,
      runsBatter: ballDoc.runsBatter,
      runsExtra: ballDoc.runsExtra,
      totalRuns: ballDoc.totalRuns,
      extraType: ballDoc.extraType,
      isWicket: ballDoc.isWicket,
      wicketType: ballDoc.wicketType,
      dismissedBatter: ballDoc.dismissedBatter,
      commentary: generateFallbackCommentary(ballDoc),
      scoreAfter: ballDoc.scoreAfter,
      matchStatus: match.status,
      striker: match.striker,
      nonStriker: match.nonStriker,
      nextBowler: match.bowler,
      currentOver: match.currentOver,
      target: match.target,
      resultText: match.resultText,
      createdAt: ballDoc.createdAt,
    };

    publishEvent(matchChannel(matchId), ballPayload);

    // Score predictions after over completion or innings end
    if (overCompleted || inningsEnded) {
      scoreOverPredictions(matchId, ballDoc.loopCount, ballDoc.innings, over).catch((err) => {
        console.error("[simulator] Failed to score predictions:", err.message);
      });
    }

    // G2: Non-blocking AI innings summary with 3 grounded highlights when an innings ends
    if (inningsEnded) {
      const endedInnings = ballDoc.innings;
      const endedLoopCount = ballDoc.loopCount;
      const endedBattingTeam = match.battingTeam;
      const endedScore = {
        runs: scoreAfter.runs,
        wickets: scoreAfter.wickets,
        overs: scoreAfter.overs,
      };
      const endedResultText = match.resultText || "";

      void (async () => {
        try {
          const scorecard = await buildMatchScorecard(matchId, endedLoopCount);
          const innStats = scorecard?.inningsData?.find((i) => i.innings === endedInnings);
          const highlights = await generateInningsSummary(
            innStats
              ? { ...innStats, resultText: endedResultText }
              : {
                  innings: endedInnings,
                  team: endedBattingTeam,
                  runs: endedScore.runs,
                  wickets: endedScore.wickets,
                  overs: endedScore.overs,
                  runRate: scoreAfter.runRate,
                  batting: [],
                  resultText: endedResultText,
                }
          );

          const summaryEntry = {
            innings: endedInnings,
            battingTeam: endedBattingTeam,
            runs: endedScore.runs,
            wickets: endedScore.wickets,
            overs: endedScore.overs,
            highlights,
            generatedAt: new Date(),
          };

          // Guard with loopCount so an old demo loop never writes into a freshly restarted match
          const removeOld = await Match.updateOne(
            { matchId, loopCount: endedLoopCount },
            { $pull: { inningsSummaries: { innings: endedInnings } } }
          );
          if (removeOld.matchedCount === 0) return;

          await Match.updateOne(
            { matchId, loopCount: endedLoopCount },
            { $push: { inningsSummaries: summaryEntry } }
          );

          publishEvent(matchChannel(matchId), {
            type: "innings_summary",
            matchId,
            loopCount: endedLoopCount,
            summary: summaryEntry,
          });
        } catch (err) {
          console.error("[simulator] Failed to generate innings summary:", err.message);
        }
      })();
    }

    // Fire-and-forget async Gemini commentary (updates DB + patches clients over WS)
    void (async () => {
      try {
        const commentary = await generateBallCommentary(ballDoc);
        const updated = await Ball.updateOne({ _id: ballDoc._id }, { $set: { commentary } });
        if (updated.matchedCount === 0) return;
        publishEvent(matchChannel(matchId), {
          type: "commentary",
          matchId: ballDoc.matchId,
          seq: ballDoc.seq,
          commentary,
        });
      } catch (err) {
        console.error("[simulator] Commentary update error:", err.message);
      }
    })();

    return ballPayload;
  } finally {
    inFlight.delete(matchId);
  }
}

export function startSimulator(matchId, intervalMs = 2500) {
  stopSimulator(matchId);
  const clampedMs = Math.min(5000, Math.max(500, Number(intervalMs) || 2500));

  const timer = setInterval(() => {
    simulateOneBall(matchId).catch((err) => {
      console.error(`[simulator:${matchId}] Tick error:`, err.message);
    });
  }, clampedMs);

  timers.set(matchId, { timer, intervalMs: clampedMs });
  console.log(`[simulator] Running "${matchId}" every ${clampedMs}ms`);
  return clampedMs;
}

export function stopSimulator(matchId) {
  const existing = timers.get(matchId);
  if (existing) {
    clearInterval(existing.timer);
    timers.delete(matchId);
  }
}

export function isSimulatorRunning(matchId) {
  return timers.has(matchId);
}

export function getSimulatorInterval(matchId) {
  return timers.get(matchId)?.intervalMs || null;
}
