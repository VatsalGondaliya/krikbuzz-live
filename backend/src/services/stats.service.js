import { Ball } from "../models/ball.model.js";
import { Match } from "../models/match.model.js";
import { calculateRunRate, formatOvers } from "../utils/cricketMath.js";

/**
 * Deterministically compute scorecard + grounded Q&A context straight from stored balls.
 * Never lets the LLM do arithmetic or invent numbers.
 */
export async function buildMatchScorecard(matchId, overrideLoopCount = null) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) return null;

  const loopCount = overrideLoopCount ?? match.loopCount;
  const balls = await Ball.find({ matchId, loopCount })
    .sort({ seq: 1 })
    .lean();

  const buildInningsStats = (inningsNum) => {
    const innBalls = balls.filter((b) => b.innings === inningsNum);
    const battersMap = new Map();
    const bowlersMap = new Map();
    const fallOfWickets = [];
    const oversMap = new Map();
    const extras = { wide: 0, no_ball: 0, bye: 0, leg_bye: 0, total: 0 };

    let totalRuns = 0;
    let totalWickets = 0;
    let legalBalls = 0;

    for (const ball of innBalls) {
      totalRuns += ball.totalRuns;
      if (ball.isLegal) legalBalls += 1;

      if (ball.extraType && ball.runsExtra > 0) {
        extras[ball.extraType] = (extras[ball.extraType] || 0) + ball.runsExtra;
        extras.total += ball.runsExtra;
      }

      // Batter stats
      if (!battersMap.has(ball.batter)) {
        battersMap.set(ball.batter, {
          name: ball.batter,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          dismissal: "not out",
        });
      }
      const batter = battersMap.get(ball.batter);
      batter.runs += ball.runsBatter;
      // Wides don't count as balls faced by batter
      if (ball.extraType !== "wide") {
        batter.balls += 1;
      }
      if (ball.runsBatter === 4) batter.fours += 1;
      if (ball.runsBatter === 6) batter.sixes += 1;

      // Bowler stats
      if (!bowlersMap.has(ball.bowler)) {
        bowlersMap.set(ball.bowler, {
          name: ball.bowler,
          legalBalls: 0,
          runs: 0,
          wickets: 0,
          wides: 0,
          noBalls: 0,
        });
      }
      const bowler = bowlersMap.get(ball.bowler);
      if (ball.isLegal) bowler.legalBalls += 1;
      // Byes and leg-byes aren't charged to bowler
      if (ball.extraType !== "bye" && ball.extraType !== "leg_bye") {
        bowler.runs += ball.totalRuns;
      }
      if (ball.extraType === "wide") bowler.wides += 1;
      if (ball.extraType === "no_ball") bowler.noBalls += 1;

      if (ball.isWicket) {
        totalWickets += 1;
        if (ball.wicketType !== "run_out") {
          bowler.wickets += 1;
        }
        const outName = ball.dismissedBatter || ball.batter;
        if (!battersMap.has(outName)) {
          battersMap.set(outName, {
            name: outName,
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
            isOut: false,
            dismissal: "not out",
          });
        }
        const outBatter = battersMap.get(outName);
        outBatter.isOut = true;
        outBatter.dismissal = `${ball.wicketType || "out"} b ${ball.bowler}`;
        fallOfWickets.push({
          wicket: totalWickets,
          batter: outName,
          score: `${totalRuns}/${totalWickets}`,
          over: ball.scoreAfter?.overs || formatOvers(legalBalls),
        });
      }

      // Over breakdown
      const ovKey = ball.over;
      if (!oversMap.has(ovKey)) {
        oversMap.set(ovKey, { over: ovKey, displayOver: ovKey + 1, runs: 0, wickets: 0, legalBalls: 0 });
      }
      const ov = oversMap.get(ovKey);
      ov.runs += ball.totalRuns;
      if (ball.isWicket) ov.wickets += 1;
      if (ball.isLegal) ov.legalBalls += 1;
    }

    const batting = Array.from(battersMap.values()).map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(2)) : 0,
    }));

    const bowling = Array.from(bowlersMap.values()).map((bw) => ({
      ...bw,
      overs: formatOvers(bw.legalBalls),
      economy: calculateRunRate(bw.runs, bw.legalBalls),
    }));

    const overs = Array.from(oversMap.values()).sort((a, b) => a.over - b.over);

    const topScorer = [...batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
    const bestBowler =
      [...bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;
    const highestOver = [...overs].sort((a, b) => b.runs - a.runs)[0] || null;

    return {
      innings: inningsNum,
      team:
        inningsNum === 1
          ? match.teams.home.code
          : match.teams.away.code,
      runs: totalRuns,
      wickets: totalWickets,
      legalBalls,
      overs: formatOvers(legalBalls),
      runRate: calculateRunRate(totalRuns, legalBalls),
      extras,
      batting,
      bowling,
      fallOfWickets,
      overSummary: overs,
      topScorer,
      bestBowler,
      highestOver,
      ballCount: innBalls.length,
    };
  };

  const innings1 = buildInningsStats(1);
  const innings2 = buildInningsStats(2);

  // Combined leaders across match
  const allBatting = [
    ...innings1.batting.map((b) => ({ ...b, innings: 1, team: innings1.team })),
    ...innings2.batting.map((b) => ({ ...b, innings: 2, team: innings2.team })),
  ].sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const allBowling = [
    ...innings1.bowling.map((b) => ({ ...b, innings: 1, team: innings1.team })),
    ...innings2.bowling.map((b) => ({ ...b, innings: 2, team: innings2.team })),
  ].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);

  const recentBalls = balls.slice(-12).map((b) => ({
    seq: b.seq,
    innings: b.innings,
    over: `${b.over}.${b.ballInOver}`,
    batter: b.batter,
    bowler: b.bowler,
    totalRuns: b.totalRuns,
    runsBatter: b.runsBatter,
    extraType: b.extraType,
    isWicket: b.isWicket,
    wicketType: b.wicketType,
    commentary: b.commentary,
    scoreAfter: b.scoreAfter,
  }));

  return {
    matchId: match.matchId,
    title: match.title,
    status: match.status,
    loopCount,
    innings: match.innings,
    target: match.target,
    resultText: match.resultText,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    striker: match.striker,
    nonStriker: match.nonStriker,
    bowler: match.bowler,
    currentScore: {
      runs: match.runs,
      wickets: match.wickets,
      overs: formatOvers(match.totalLegalBalls),
      legalBalls: match.totalLegalBalls,
      runRate: calculateRunRate(match.runs, match.totalLegalBalls),
      currentOver: match.currentOver,
      legalBallsInOver: match.legalBallsInOver,
      requiredRuns: match.target ? Math.max(0, match.target - match.runs) : null,
      ballsRemaining: match.target
        ? Math.max(0, match.formatOvers * 6 - match.totalLegalBalls)
        : null,
    },
    totalRecordedBalls: balls.length,
    totalFours: balls.filter((b) => b.runsBatter === 4).length,
    totalSixes: balls.filter((b) => b.runsBatter === 6).length,
    totalWicketsInMatch: balls.filter((b) => b.isWicket).length,
    topScorer: allBatting[0] || null,
    bestBowler: allBowling[0] || null,
    inningsSummaries: match.inningsSummaries || [],
    inningsData: [innings1, innings2].filter((inn) => inn.ballCount > 0),
    recentBalls,
  };
}

export function serializeMatchSummary(match) {
  return {
    id: match.matchId,
    matchId: match.matchId,
    title: match.title,
    status: match.status,
    formatOvers: match.formatOvers,
    loopCount: match.loopCount,
    innings: match.innings,
    currentOver: match.currentOver,
    legalBallsInOver: match.legalBallsInOver,
    overs: formatOvers(match.totalLegalBalls),
    totalLegalBalls: match.totalLegalBalls,
    runs: match.runs,
    wickets: match.wickets,
    runRate: calculateRunRate(match.runs, match.totalLegalBalls),
    target: match.target,
    firstInningsScore: match.firstInningsScore,
    lastSeq: match.lastSeq,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    striker: match.striker,
    nonStriker: match.nonStriker,
    bowler: match.bowler,
    resultText: match.resultText,
    inningsSummaries: match.inningsSummaries || [],
    simulatorRunning: match.simulatorRunning,
    simIntervalMs: match.simIntervalMs,
    teams: {
      home: { code: match.teams.home.code, name: match.teams.home.name },
      away: { code: match.teams.away.code, name: match.teams.away.name },
    },
    updatedAt: match.updatedAt,
  };
}
