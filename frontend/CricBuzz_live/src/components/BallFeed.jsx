import { Sparkles } from "lucide-react";
import { BallBadge } from "./BallBadge";

export function BallFeed({ balls = [], loading = false }) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-2.5" aria-busy="true">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-20 rounded-xl border border-white/5 bg-[#0e141f] animate-pulse" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e141f]/60 p-10 text-center">
        <Sparkles className="mx-auto h-7 w-7 text-slate-500 mb-2" />
        <p className="text-sm font-medium text-slate-300">No deliveries yet</p>
        <p className="mt-1 text-xs text-slate-500">
          Live balls will stream here automatically every few seconds.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5" role="feed" aria-label="Ball-by-ball commentary">
      {balls.map((ball, idx) => {
        const isHighlight = ball.isWicket || ball.runsBatter === 6 || ball.runsBatter === 4;
        const borderAccent = ball.isWicket
          ? "border-rose-500/35 bg-rose-500/[0.04]"
          : ball.runsBatter === 6
          ? "border-amber-500/35 bg-amber-500/[0.04]"
          : ball.runsBatter === 4
          ? "border-sky-500/30 bg-sky-500/[0.03]"
          : "border-white/8 bg-[#0e141f]";

        return (
          <article
            key={ball.seq}
            className={`rounded-xl border p-3.5 transition ${borderAccent} ${
              idx === 0 ? "animate-ball-pop" : ""
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 shrink-0 w-11">
                <span className="text-[11px] font-bold tabular-nums text-slate-300">
                  {ball.over}.{ball.ballInOver}
                </span>
                <BallBadge ball={ball} size="sm" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs mb-1">
                  <span className="font-semibold text-slate-200 truncate">
                    {ball.bowler} <span className="text-slate-500 font-normal">to</span> {ball.batter}
                  </span>
                  <span className="text-[11px] tabular-nums text-slate-500">
                    Inn {ball.innings} • #{ball.seq}
                    {ball.scoreAfter ? ` • ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}` : ""}
                  </span>
                </div>

                <p className={`text-sm leading-relaxed ${isHighlight ? "text-white font-medium" : "text-slate-300"}`}>
                  {ball.commentary || "Generating live commentary…"}
                </p>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
