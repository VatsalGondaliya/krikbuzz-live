import { GoogleGenAI } from "@google/genai";
import { config } from "../utils/config.js";

let geminiClient = null;
function getClient() {
  if (!config.geminiApiKey) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: config.geminiApiKey });
  }
  return geminiClient;
}

// Fast local abuse pre-filter (works immediately even if Gemini is unavailable or rate-limited)
const ABUSE_PATTERNS = [
  /\b(fuck|fucking|shit|bitch|asshole|bastard|dickhead|motherfucker|cunt|whore|slut|retard|nigger|faggot)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|i\s+will\s+kill\s+you|bomb\s+threat|shoot\s+you)\b/i,
  /\b(chutiya|madarchod|behenchod|bhosdike|harami|randi|gandu|lauda|bkl|mc\b|bc\b)\b/i,
  /(.)\1{9,}/i, // extreme character spam
];

async function withTimeout(promise, ms) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Gemini timeout after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic single-line commentary strictly derived from the ball JSON.
 */
export function generateFallbackCommentary(ball) {
  const overLabel = `${ball.over}.${ball.ballInOver}`;
  if (ball.isWicket) {
    return `${overLabel} OUT! ${ball.dismissedBatter || ball.batter} departs (${ball.wicketType || "wicket"}) off ${ball.bowler}. Score moves to ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}.`;
  }
  if (ball.extraType === "wide") {
    return `${overLabel} Wide bowled by ${ball.bowler}, ${ball.totalRuns} extra run${ball.totalRuns > 1 ? "s" : ""} added. ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}.`;
  }
  if (ball.extraType === "no_ball") {
    return `${overLabel} No-ball from ${ball.bowler}! ${ball.totalRuns} run${ball.totalRuns > 1 ? "s" : ""} on the delivery. Free hit pressure builds.`;
  }
  if (ball.extraType === "bye" || ball.extraType === "leg_bye") {
    const label = ball.extraType === "bye" ? "bye" : "leg bye";
    return `${overLabel} ${ball.bowler} to ${ball.batter}, ${ball.totalRuns} ${label}${ball.totalRuns > 1 ? "s" : ""} taken.`;
  }
  if (ball.runsBatter === 6) {
    return `${overLabel} SIX! ${ball.batter} launches ${ball.bowler} high over the ropes! ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}.`;
  }
  if (ball.runsBatter === 4) {
    return `${overLabel} FOUR! Crisp stroke from ${ball.batter} off ${ball.bowler} to the boundary.`;
  }
  if (ball.runsBatter === 0) {
    return `${overLabel} Dot ball! ${ball.bowler} keeps ${ball.batter} quiet.`;
  }
  return `${overLabel} ${ball.batter} works ${ball.bowler} for ${ball.runsBatter} run${ball.runsBatter > 1 ? "s" : ""}.`;
}

/**
 * Generate ONE line of grounded AI commentary for a delivery (never throws).
 */
export async function generateBallCommentary(ball) {
  const client = getClient();
  if (!client) return generateFallbackCommentary(ball);

  const facts = {
    over: `${ball.over}.${ball.ballInOver}`,
    innings: ball.innings,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBatter: ball.runsBatter,
    runsExtra: ball.runsExtra,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    scoreAfter: ball.scoreAfter,
  };

  const prompt = `You are a crisp live cricket commentator. Write EXACTLY ONE lively sentence (max 22 words) describing ONLY this delivery using the facts below. Do NOT invent field positions, shot distances, speeds, player history, or numbers not present in the JSON.\n\nBALL_DATA: ${JSON.stringify(facts)}`;

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: config.geminiModel,
        contents: prompt,
        config: {
          temperature: 0.3,
          maxOutputTokens: 60,
        },
      }),
      3500
    );

    const text = (response?.text || "").replace(/\s+/g, " ").trim();
    if (!text) return generateFallbackCommentary(ball);
    return text.slice(0, 220);
  } catch {
    return generateFallbackCommentary(ball);
  }
}

/**
 * Moderate fan chat message. Returns { safe: boolean, reason: string }.
 */
export async function moderateChatMessage(text) {
  const trimmed = String(text || "").trim();
  for (const pattern of ABUSE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { safe: false, reason: "Contains abusive, hateful, or spam language." };
    }
  }

  const client = getClient();
  if (!client) {
    return { safe: true, reason: "ok" };
  }

  const prompt = `You are a strict chat moderator for a live cricket fan chat. Classify whether the message is safe to post. Block hate speech, slurs, harassment, threats, explicit abuse, profanity, or spam/scams. Allow normal sports banter like "what a choke" or "terrible bowling". Respond ONLY with raw JSON: {"safe": true, "reason": "ok"} or {"safe": false, "reason": "short reason"}.\n\nMESSAGE: ${JSON.stringify(trimmed)}`;

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: config.geminiModel,
        contents: prompt,
        config: {
          temperature: 0,
          maxOutputTokens: 80,
          responseMimeType: "application/json",
        },
      }),
      3000
    );

    const raw = (response?.text || "").trim();
    const parsed = JSON.parse(raw);
    if (typeof parsed.safe === "boolean") {
      return {
        safe: parsed.safe,
        reason: typeof parsed.reason === "string" ? parsed.reason : "Moderation policy violation",
      };
    }
    return { safe: true, reason: "ok" };
  } catch {
    // If Gemini is down or rate-limited, fall back to regex pre-filter result (already passed)
    return { safe: true, reason: "ok" };
  }
}

/**
 * Check whether numeric tokens in the LLM answer are grounded in the match context JSON.
 * Prevents hallucinated stats from ever reaching the user.
 */
function areNumbersGrounded(answer, contextJson) {
  const matches = answer.match(/\b\d+(?:\.\d+)?\b/g);
  if (!matches) return true;

  const allowedNumbers = new Set(contextJson.match(/\b\d+(?:\.\d+)?\b/g) || []);
  // Always allow small structural ordinals / cricket constants (1st/2nd innings, 6 balls per over)
  ["1", "2", "3", "4", "6"].forEach((n) => allowedNumbers.add(n));

  for (const num of matches) {
    const normalized = Number(num).toString();
    const exactMatch =
      allowedNumbers.has(num) ||
      allowedNumbers.has(normalized) ||
      allowedNumbers.has(Number(num).toFixed(2)) ||
      allowedNumbers.has(Number(num).toFixed(1));
    if (!exactMatch) {
      return false;
    }
  }
  return true;
}

/**
 * Deterministic fallback Q&A answerer strictly reading from MATCH_CONTEXT.
 */
function answerFromContextFallback(question, ctx) {
  const q = question.toLowerCase();

  if (ctx.totalRecordedBalls === 0) {
    return "No deliveries have been bowled yet in this match.";
  }

  if (q.includes("top scorer") || q.includes("most runs") || q.includes("highest scorer") || q.includes("leading run")) {
    const t = ctx.topScorer;
    if (!t) return "No batting stats are recorded yet.";
    return `${t.name} (${t.team}) is the top scorer with ${t.runs} runs off ${t.balls} balls (strike rate ${t.strikeRate}, ${t.fours} fours, ${t.sixes} sixes).`;
  }

  if (q.includes("best bowler") || q.includes("most wickets") || q.includes("top bowler") || q.includes("highest wicket")) {
    const b = ctx.bestBowler;
    if (!b) return "No bowling stats are recorded yet.";
    return `${b.name} (${b.team}) is the leading bowler with ${b.wickets} wicket${b.wickets === 1 ? "" : "s"} for ${b.runs} runs in ${b.overs} overs (economy ${b.economy}).`;
  }

  if (q.includes("score") || q.includes("run rate") || q.includes("overs")) {
    const s = ctx.currentScore;
    const req = ctx.target
      ? ` Target is ${ctx.target}, needing ${s.requiredRuns} runs in ${s.ballsRemaining} balls.`
      : "";
    return `${ctx.battingTeam} are ${s.runs}/${s.wickets} in ${s.overs} overs (run rate ${s.runRate}).${req}`;
  }

  if (q.includes("six") || q.includes("6s")) {
    return `There have been ${ctx.totalSixes} sixes and ${ctx.totalFours} fours hit so far in this match.`;
  }

  if (q.includes("four") || q.includes("4s") || q.includes("boundar")) {
    return `There have been ${ctx.totalFours} fours and ${ctx.totalSixes} sixes hit so far in this match.`;
  }

  if (q.includes("wicket")) {
    return `A total of ${ctx.totalWicketsInMatch} wicket${ctx.totalWicketsInMatch === 1 ? "" : "s"} have fallen so far in this match.`;
  }

  return "I don't have enough information in this match's recorded data to answer that question accurately.";
}

/**
 * Grounded "Ask the match" answering strictly from MongoDB-computed stats.
 */
export async function answerMatchQuestion(question, matchContext) {
  if (!matchContext || matchContext.totalRecordedBalls === 0) {
    return "No deliveries have been bowled yet in this match.";
  }

  const client = getClient();
  if (!client) {
    return answerFromContextFallback(question, matchContext);
  }

  const contextJson = JSON.stringify(matchContext);
  const systemPrompt = [
    "You are Krikbuzz Live's grounded cricket match analyst.",
    "STRICT RULES:",
    "1. Answer ONLY using facts and numbers explicitly present in MATCH_CONTEXT.",
    "2. NEVER invent, estimate, or recall outside cricket history, weather, injuries, toss history, future predictions, or player career stats.",
    "3. If MATCH_CONTEXT does not contain the answer, respond strictly with: \"I don't have that information in this match's recorded data.\"",
    "4. Keep the answer concise (1-3 sentences), clear, and cite exact numbers from MATCH_CONTEXT.",
  ].join("\n");

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: config.geminiModel,
        contents: `${systemPrompt}\n\nMATCH_CONTEXT:\n${contextJson}\n\nQUESTION: ${question}`,
        config: {
          temperature: 0,
          maxOutputTokens: 180,
        },
      }),
      5000
    );

    const answer = (response?.text || "").trim();
    if (!answer) {
      return answerFromContextFallback(question, matchContext);
    }

    // Numeric grounding post-check guardrail
    if (!areNumbersGrounded(answer, contextJson)) {
      console.warn("[gemini] Rejected ungrounded numeric answer:", answer);
      return answerFromContextFallback(question, matchContext);
    }

    return answer;
  } catch {
    return answerFromContextFallback(question, matchContext);
  }
}

/**
 * Deterministic 3-highlight innings summary strictly derived from computed innings stats.
 */
export function generateFallbackInningsHighlights(inningsStats) {
  const team = inningsStats.team || inningsStats.battingTeam || "Batting side";
  const runs = inningsStats.runs ?? 0;
  const wickets = inningsStats.wickets ?? 0;
  const overs = inningsStats.overs || "0.0";
  const runRate = inningsStats.runRate ?? 0;
  const top = inningsStats.topScorer;
  const best = inningsStats.bestBowler;
  const bigOver = inningsStats.highestOver;
  const fours = (inningsStats.batting || []).reduce((s, b) => s + (b.fours || 0), 0);
  const sixes = (inningsStats.batting || []).reduce((s, b) => s + (b.sixes || 0), 0);

  const highlight1 = top
    ? `${team} finished on ${runs}/${wickets} in ${overs} overs (run rate ${runRate}), powered by ${top.name} with ${top.runs} off ${top.balls} balls.`
    : `${team} finished on ${runs}/${wickets} in ${overs} overs at a run rate of ${runRate}.`;

  const highlight2 = best
    ? `${best.name} led the bowling attack with ${best.wickets} wicket${best.wickets === 1 ? "" : "s"} for ${best.runs} runs in ${best.overs} overs (economy ${best.economy}).`
    : `The batting side lost ${wickets} wicket${wickets === 1 ? "" : "s"} with ${inningsStats.extras?.total || 0} extra runs conceded.`;

  let highlight3;
  if (bigOver && bigOver.runs > 0) {
    highlight3 = `Over ${bigOver.displayOver} was the most productive over with ${bigOver.runs} runs, as ${team} struck ${fours} fours and ${sixes} sixes overall.`;
  } else if (inningsStats.resultText) {
    highlight3 = `${inningsStats.resultText}, with ${fours} fours and ${sixes} sixes struck during the innings.`;
  } else {
    highlight3 = `The innings featured ${fours} fours, ${sixes} sixes, and ${inningsStats.extras?.total || 0} extra runs.`;
  }

  return [highlight1, highlight2, highlight3];
}

/**
 * Generate an AI innings summary with EXACTLY 3 grounded highlights when an innings ends (G2).
 * Never throws; validates every highlight's numbers against INNINGS_CONTEXT.
 */
export async function generateInningsSummary(inningsStats) {
  if (!inningsStats) {
    return ["Innings completed.", "Full batting and bowling figures are available in the scorecard.", "Next innings starting shortly."];
  }

  const fallback = generateFallbackInningsHighlights(inningsStats);
  const client = getClient();
  if (!client) return fallback;

  const fours = (inningsStats.batting || []).reduce((s, b) => s + (b.fours || 0), 0);
  const sixes = (inningsStats.batting || []).reduce((s, b) => s + (b.sixes || 0), 0);

  const summaryContext = {
    innings: inningsStats.innings,
    team: inningsStats.team || inningsStats.battingTeam,
    runs: inningsStats.runs,
    wickets: inningsStats.wickets,
    overs: inningsStats.overs,
    runRate: inningsStats.runRate,
    extras: inningsStats.extras?.total || 0,
    fours,
    sixes,
    topScorer: inningsStats.topScorer
      ? {
          name: inningsStats.topScorer.name,
          runs: inningsStats.topScorer.runs,
          balls: inningsStats.topScorer.balls,
          fours: inningsStats.topScorer.fours,
          sixes: inningsStats.topScorer.sixes,
          strikeRate: inningsStats.topScorer.strikeRate,
        }
      : null,
    bestBowler: inningsStats.bestBowler
      ? {
          name: inningsStats.bestBowler.name,
          wickets: inningsStats.bestBowler.wickets,
          runs: inningsStats.bestBowler.runs,
          overs: inningsStats.bestBowler.overs,
          economy: inningsStats.bestBowler.economy,
        }
      : null,
    highestOver: inningsStats.highestOver
      ? {
          displayOver: inningsStats.highestOver.displayOver,
          runs: inningsStats.highestOver.runs,
          wickets: inningsStats.highestOver.wickets,
        }
      : null,
    resultText: inningsStats.resultText || null,
  };

  const contextJson = JSON.stringify(summaryContext);
  const prompt = [
    "You are Krikbuzz Live's cricket analyst.",
    "Write a crisp innings summary containing EXACTLY 3 single-sentence highlights.",
    "STRICT RULES:",
    "1. Use ONLY facts and numbers explicitly present in INNINGS_CONTEXT.",
    "2. Do NOT invent shots, pitch reports, crowd reactions, or outside player stats.",
    "3. Return ONLY valid JSON with shape: {\"highlights\": [\"...\", \"...\", \"...\"]}.",
    "",
    `INNINGS_CONTEXT: ${contextJson}`,
  ].join("\n");

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: config.geminiModel,
        contents: prompt,
        config: {
          temperature: 0.2,
          maxOutputTokens: 260,
          responseMimeType: "application/json",
        },
      }),
      6000
    );

    const raw = (response?.text || "").trim();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.highlights) || parsed.highlights.length !== 3) {
      return fallback;
    }

    const cleaned = parsed.highlights.map((h) => String(h || "").replace(/\s+/g, " ").trim());
    if (cleaned.some((h) => h.length < 8)) {
      return fallback;
    }

    // Numeric grounding guardrail on every single highlight
    if (cleaned.some((h) => !areNumbersGrounded(h, contextJson))) {
      console.warn("[gemini] Rejected ungrounded innings summary:", cleaned);
      return fallback;
    }

    return cleaned.map((h) => h.slice(0, 220));
  } catch {
    return fallback;
  }
}
