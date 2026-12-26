import { ArrowRight, Radio, Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Navbar } from "../components/Navbar";
import { api } from "../lib/api";

function StatusBadge({ status }) {
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-live" />
        Live
      </span>
    );
  }
  if (status === "completed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-300">
        <Trophy className="h-3 w-3" />
        Result
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-slate-600/60 bg-slate-700/30 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-300">
      Paused
    </span>
  );
}

export function MatchesPage() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const load = () => {
      api
        .listMatches()
        .then((res) => {
          if (cancelled) return;
          setMatches(res.matches || []);
          setError("");
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err.message || "Unable to load matches.");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };

    load();
    const timer = setInterval(load, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="min-h-screen stadium-bg flex flex-col">
      <Navbar />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Matches
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-400">
              Pick a match to open its live scoreboard, AI commentary, predictions, and fan chat.
            </p>
          </div>
          <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
            {matches.length} {matches.length === 1 ? "match" : "matches"}
          </span>
        </div>

        {error && matches.length === 0 ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-6 text-center"
          >
            <p className="text-sm font-semibold text-rose-200">{error}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-3 rounded-lg bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-44 rounded-2xl border border-white/10 bg-[#0e141f] animate-pulse"
              />
            ))}
          </div>
        ) : matches.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e141f]/60 p-12 text-center">
            <Radio className="mx-auto h-7 w-7 text-slate-500 mb-2" />
            <p className="text-sm font-medium text-slate-300">No matches available right now</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {matches.map((m) => {
              const isDemo = m.matchId === "demo";
              const isHomeBatting = m.battingTeam === m.teams?.home?.code;
              return (
                <Link
                  key={m.matchId}
                  to={`/match/${encodeURIComponent(m.matchId)}`}
                  className={`group relative flex flex-col justify-between rounded-2xl border p-5 transition hover:-translate-y-0.5 hover:shadow-xl ${
                    isDemo
                      ? "border-emerald-500/40 bg-gradient-to-br from-[#101c28] via-[#0d1522] to-[#0a1019] hover:border-emerald-400/70 shadow-lg shadow-emerald-950/30"
                      : "border-white/10 bg-[#0e141f] hover:border-white/25"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <StatusBadge status={m.status} />
                      <span className="text-[11px] font-medium text-slate-500">
                        {m.formatOvers} overs • #{m.matchId}
                      </span>
                    </div>

                    <h2 className="font-display text-base font-bold text-white group-hover:text-emerald-300 transition">
                      {m.title}
                    </h2>

                    <div className="mt-4 space-y-2 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-200">
                          {m.teams?.home?.code}
                          <span className="ml-1.5 text-xs font-normal text-slate-500">
                            {m.teams?.home?.name}
                          </span>
                        </span>
                        <span className="font-bold tabular-nums text-white">
                          {isHomeBatting
                            ? `${m.runs}/${m.wickets} (${m.overs})`
                            : m.firstInningsScore?.team === m.teams?.home?.code &&
                              m.firstInningsScore?.runs !== null
                            ? `${m.firstInningsScore.runs}/${m.firstInningsScore.wickets} (${m.firstInningsScore.overs})`
                            : "Yet to bat"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-200">
                          {m.teams?.away?.code}
                          <span className="ml-1.5 text-xs font-normal text-slate-500">
                            {m.teams?.away?.name}
                          </span>
                        </span>
                        <span className="font-bold tabular-nums text-white">
                          {!isHomeBatting
                            ? `${m.runs}/${m.wickets} (${m.overs})`
                            : m.firstInningsScore?.team === m.teams?.away?.code &&
                              m.firstInningsScore?.runs !== null
                            ? `${m.firstInningsScore.runs}/${m.firstInningsScore.wickets} (${m.firstInningsScore.overs})`
                            : "Yet to bat"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-xs">
                    <span className="text-slate-400 truncate pr-2">
                      {m.resultText
                        ? m.resultText
                        : m.target
                        ? `Target ${m.target} • CRR ${Number(m.runRate || 0).toFixed(2)}`
                        : m.totalLegalBalls > 0
                        ? `CRR ${Number(m.runRate || 0).toFixed(2)}`
                        : "Ready to start"}
                    </span>
                    <span className="inline-flex items-center gap-1 shrink-0 font-semibold text-emerald-400 group-hover:translate-x-0.5 transition">
                      Open <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
