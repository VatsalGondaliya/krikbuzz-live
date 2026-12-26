import { Activity, CircleDot, Trophy, WifiOff } from "lucide-react";
import { BallBadge } from "./BallBadge";

export function Scoreboard({ match, recentBalls = [], offlineSnapshotAt = null }) {
  if (!match) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#0e141f] p-5 animate-pulse">
        <div className="h-4 w-40 rounded bg-white/10 mb-3" />
        <div className="h-10 w-56 rounded bg-white/10 mb-4" />
        <div className="h-5 w-72 rounded bg-white/10" />
      </div>
    );
  }

  const score = match.currentScore || {
    runs: match.runs ?? 0,
    wickets: match.wickets ?? 0,
    overs: match.overs ?? "0.0",
    runRate: match.runRate ?? 0,
  };

  // Show current over balls (fallback to last 6 deliveries if between overs)
  const latestBall = recentBalls[0];
  const thisOverBalls = latestBall
    ? recentBalls
        .filter((b) => b.innings === latestBall.innings && b.over === latestBall.over)
        .slice(0, 8)
        .reverse()
    : [];

  const requiredRuns =
    match.target !== null && match.target !== undefined
      ? Math.max(0, match.target - score.runs)
      : null;

  const lastEventText = latestBall
    ? latestBall.isWicket
      ? `Wicket! ${latestBall.dismissedBatter || latestBall.batter} out off ${latestBall.bowler}`
      : latestBall.runsBatter === 6
      ? `Six by ${latestBall.batter}`
      : latestBall.runsBatter === 4
      ? `Four by ${latestBall.batter}`
      : ""
    : "";

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#101827] via-[#0d1421] to-[#0a1019] p-4 sm:p-5 shadow-2xl shadow-black/40"
    >
      <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-emerald-500/10 blur-3xl" />

      {/* Screen-reader live announcement */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {`${match.battingTeam} ${score.runs} for ${score.wickets} in ${score.overs} overs. ${lastEventText}`}
      </div>

      {offlineSnapshotAt && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            Offline snapshot from {new Date(offlineSnapshotAt).toLocaleTimeString()} — reconnecting automatically when online.
          </span>
        </div>
      )}

      {/* Top row: Match meta + Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <span className="font-semibold text-white">{match.title || `${match.battingTeam} vs ${match.bowlingTeam}`}</span>
          <span className="text-slate-600">•</span>
          <span>Innings {match.innings}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-300">
            CRR <strong className="text-white">{Number(score.runRate || 0).toFixed(2)}</strong>
          </span>
          {match.status === "paused" && (
            <span className="rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-300">
              PAUSED
            </span>
          )}
        </div>
      </div>

      {/* Main score display */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="inline-flex items-center rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-xs font-bold tracking-wider text-emerald-300">
              {match.battingTeam}
            </span>
            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white tabular-nums">
              {score.runs}
              <span className="text-slate-400">/{score.wickets}</span>
            </h1>
            <span className="text-base sm:text-lg font-medium text-slate-400 tabular-nums">
              ({score.overs})
            </span>
          </div>

          {match.resultText ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Trophy className="h-3.5 w-3.5" />
              {match.resultText}
            </p>
          ) : requiredRuns !== null ? (
            <p className="mt-1.5 text-xs font-medium text-sky-300">
              Target <strong className="text-white">{match.target}</strong> • Need{" "}
              <strong className="text-white">{requiredRuns}</strong> runs
              {score.ballsRemaining != null ? ` in ${score.ballsRemaining} balls` : ""}
            </p>
          ) : (
            <p className="mt-1.5 text-xs text-slate-400">
              vs <span className="text-slate-200 font-medium">{match.bowlingTeam}</span> • First innings in progress
            </p>
          )}
        </div>

        {/* Batters & Bowler */}
        <div className="flex flex-col gap-1 text-xs sm:text-right min-w-[160px]">
          <div className="flex items-center sm:justify-end gap-1.5 text-slate-200">
            <CircleDot className="h-3 w-3 text-emerald-400 shrink-0" />
            <span className="font-semibold text-white">{match.striker || "—"}</span>
            <span className="text-emerald-400 font-bold">*</span>
            {match.nonStriker && (
              <>
                <span className="text-slate-600">|</span>
                <span className="text-slate-400">{match.nonStriker}</span>
              </>
            )}
          </div>
          <div className="flex items-center sm:justify-end gap-1.5 text-slate-400">
            <Activity className="h-3 w-3 text-sky-400 shrink-0" />
            <span>Bowling:</span>
            <span className="font-medium text-slate-200">{match.bowler || "—"}</span>
          </div>
        </div>
      </div>

      {/* This Over strip */}
      <div className="mt-4 flex items-center gap-2.5 border-t border-white/10 pt-3 overflow-x-auto">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">
          {latestBall ? `Over ${latestBall.over + 1}` : "This Over"}
        </span>
        {thisOverBalls.length === 0 ? (
          <span className="text-xs text-slate-500">Waiting for next delivery…</span>
        ) : (
          <div className="flex items-center gap-1.5">
            {thisOverBalls.map((b) => (
              <div key={b.seq} className="animate-ball-pop">
                <BallBadge ball={b} size="sm" />
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
