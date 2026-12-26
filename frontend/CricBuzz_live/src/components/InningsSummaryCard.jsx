import { Sparkles } from "lucide-react";

export function InningsSummaryCard({ summary }) {
  if (!summary || !Array.isArray(summary.highlights) || summary.highlights.length === 0) {
    return null;
  }

  return (
    <section
      aria-label={`Innings ${summary.innings} AI summary`}
      className="rounded-2xl border border-amber-400/30 bg-gradient-to-br from-amber-500/[0.08] via-[#101725] to-[#0e141f] p-4 shadow-lg shadow-black/25 animate-ball-pop"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-amber-400/15 border border-amber-400/35 text-amber-300">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-200">
              AI Innings {summary.innings} Summary
            </h3>
            <p className="text-[11px] text-slate-400">3 grounded highlights</p>
          </div>
        </div>
        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
          {summary.battingTeam} {summary.runs}/{summary.wickets} ({summary.overs})
        </span>
      </div>

      <ol className="space-y-2">
        {summary.highlights.slice(0, 3).map((point, idx) => (
          <li key={idx} className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-200">
            <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-amber-400/35 bg-amber-400/10 text-[10px] font-bold text-amber-300">
              {idx + 1}
            </span>
            <span>{point}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
