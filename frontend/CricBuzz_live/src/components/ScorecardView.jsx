import { useState } from "react";
import { BarChart3 } from "lucide-react";
import { InningsSummaryCard } from "./InningsSummaryCard";

export function ScorecardView({ scorecard, loading = false }) {
  const inningsList = scorecard?.inningsData || [];
  const [selectedInnings, setSelectedInnings] = useState(null);

  if (loading && !scorecard) {
    return (
      <div className="space-y-3 animate-pulse">
        <div className="h-10 w-48 rounded-xl bg-white/10" />
        <div className="h-56 rounded-2xl bg-[#0e141f] border border-white/10" />
      </div>
    );
  }

  if (inningsList.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e141f]/60 p-10 text-center">
        <BarChart3 className="mx-auto h-7 w-7 text-slate-500 mb-2" />
        <p className="text-sm font-medium text-slate-300">Scorecard will populate once play begins</p>
      </div>
    );
  }

  const activeInnNumber =
    selectedInnings && inningsList.some((i) => i.innings === selectedInnings)
      ? selectedInnings
      : inningsList[inningsList.length - 1].innings;
  const activeInnings = inningsList.find((i) => i.innings === activeInnNumber) || inningsList[0];
  const activeSummary = (scorecard?.inningsSummaries || []).find(
    (s) => s.innings === activeInnings.innings
  );

  const maxOverRuns = Math.max(10, ...(activeInnings.overSummary || []).map((o) => o.runs));

  return (
    <div className="space-y-4">
      {/* Innings tabs */}
      {inningsList.length > 1 && (
        <div className="flex gap-2">
          {inningsList.map((inn) => (
            <button
              key={inn.innings}
              type="button"
              onClick={() => setSelectedInnings(inn.innings)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                activeInnings.innings === inn.innings
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                  : "border-white/10 bg-[#0e141f] text-slate-400 hover:text-white"
              }`}
            >
              {inn.team} • {inn.runs}/{inn.wickets} ({inn.overs})
            </button>
          ))}
        </div>
      )}

      {/* AI Innings Summary (G2) */}
      {activeSummary && <InningsSummaryCard summary={activeSummary} />}

      {/* Batting Table */}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0e141f]">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <h2 className="text-sm font-bold text-white">
            {activeInnings.team} Batting
          </h2>
          <span className="text-xs font-semibold text-emerald-300 tabular-nums">
            {activeInnings.runs}/{activeInnings.wickets} ({activeInnings.overs} ov)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/5 bg-white/[0.02] text-[11px] uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Batter</th>
                <th className="px-2.5 py-2.5 text-right font-medium">R</th>
                <th className="px-2.5 py-2.5 text-right font-medium">B</th>
                <th className="px-2.5 py-2.5 text-right font-medium">4s</th>
                <th className="px-2.5 py-2.5 text-right font-medium">6s</th>
                <th className="px-4 py-2.5 text-right font-medium">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {activeInnings.batting.map((b) => (
                <tr key={b.name} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-100">
                      {b.name}
                      {!b.isOut && <span className="ml-1 text-emerald-400">*</span>}
                    </div>
                    <div className="text-[11px] text-slate-500">{b.dismissal}</div>
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-bold tabular-nums text-white">{b.runs}</td>
                  <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-400">{b.balls}</td>
                  <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-400">{b.fours}</td>
                  <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-400">{b.sixes}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">
                    {Number(b.strikeRate || 0).toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-white/[0.02] px-4 py-2.5 text-xs text-slate-400">
          <span>
            Extras: <strong className="text-slate-200">{activeInnings.extras?.total || 0}</strong> (wd{" "}
            {activeInnings.extras?.wide || 0}, nb {activeInnings.extras?.no_ball || 0}, b{" "}
            {activeInnings.extras?.bye || 0}, lb {activeInnings.extras?.leg_bye || 0})
          </span>
          <span>RR {Number(activeInnings.runRate || 0).toFixed(2)}</span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0e141f]">
        <div className="border-b border-white/10 px-4 py-3">
          <h2 className="text-sm font-bold text-white">Bowling</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/5 bg-white/[0.02] text-[11px] uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Bowler</th>
                <th className="px-2.5 py-2.5 text-right font-medium">O</th>
                <th className="px-2.5 py-2.5 text-right font-medium">R</th>
                <th className="px-2.5 py-2.5 text-right font-medium">W</th>
                <th className="px-4 py-2.5 text-right font-medium">ECON</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {activeInnings.bowling.map((bw) => (
                <tr key={bw.name} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5 font-semibold text-slate-100">{bw.name}</td>
                  <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-400">{bw.overs}</td>
                  <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-300">{bw.runs}</td>
                  <td className="px-2.5 py-2.5 text-right font-bold tabular-nums text-emerald-300">
                    {bw.wickets}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">
                    {Number(bw.economy || 0).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Over-by-over Manhattan mini chart */}
      {activeInnings.overSummary?.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#0e141f] p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
            Runs per Over
          </h3>
          <div className="flex items-end gap-1.5 h-24 overflow-x-auto pb-1">
            {activeInnings.overSummary.map((ov) => {
              const pct = Math.max(8, Math.round((ov.runs / maxOverRuns) * 100));
              return (
                <div key={ov.over} className="flex flex-col items-center gap-1 min-w-[24px] flex-1 max-w-[36px]">
                  <span className="text-[10px] tabular-nums text-slate-400">{ov.runs}</span>
                  <div className="w-full h-14 flex items-end rounded bg-white/5 overflow-hidden">
                    <div
                      className={`w-full rounded-t transition-all duration-300 ${
                        ov.wickets > 0
                          ? "bg-gradient-to-t from-rose-600 to-rose-400"
                          : ov.runs >= 11
                          ? "bg-gradient-to-t from-amber-600 to-amber-400"
                          : "bg-gradient-to-t from-emerald-600 to-emerald-400"
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] tabular-nums text-slate-500">{ov.displayOver}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Fall of wickets */}
      {activeInnings.fallOfWickets?.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#0e141f] p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-2">
            {activeInnings.fallOfWickets.map((fow) => (
              <span
                key={`${fow.wicket}-${fow.batter}`}
                className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-100"
              >
                <strong>{fow.score}</strong> {fow.batter} ({fow.over})
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
