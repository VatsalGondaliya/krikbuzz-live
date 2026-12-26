function formatBallLabel(ball) {
  if (ball.isWicket) return "W";
  if (ball.extraType === "wide") return ball.totalRuns > 1 ? `${ball.totalRuns}wd` : "WD";
  if (ball.extraType === "no_ball") return ball.totalRuns > 1 ? `${ball.totalRuns}nb` : "NB";
  if (ball.extraType === "bye") return `${ball.totalRuns}b`;
  if (ball.extraType === "leg_bye") return `${ball.totalRuns}lb`;
  return String(ball.runsBatter ?? ball.totalRuns ?? 0);
}

function getBallClasses(ball) {
  if (ball.isWicket) {
    return "bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-[0_0_12px_rgba(244,63,94,0.25)]";
  }
  if (ball.extraType) {
    return "bg-violet-500/20 text-violet-200 border-violet-500/40";
  }
  if (ball.runsBatter === 6) {
    return "bg-amber-500/25 text-amber-200 border-amber-400/55 shadow-[0_0_12px_rgba(245,158,11,0.22)]";
  }
  if (ball.runsBatter === 4) {
    return "bg-sky-500/20 text-sky-200 border-sky-400/50";
  }
  if (ball.runsBatter === 0) {
    return "bg-slate-800/90 text-slate-400 border-slate-700/80";
  }
  return "bg-emerald-500/15 text-emerald-200 border-emerald-500/35";
}

export function BallBadge({ ball, size = "md" }) {
  const label = formatBallLabel(ball);
  const colors = getBallClasses(ball);
  const dims =
    size === "sm"
      ? "h-7 min-w-7 px-1.5 text-[11px]"
      : "h-9 min-w-9 px-2 text-xs";

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border font-bold tracking-tight ${dims} ${colors}`}
      title={ball.commentary || label}
    >
      {label}
    </span>
  );
}
