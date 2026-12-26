import { CheckCircle2, Lock, Target, Trophy } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { api } from "../lib/api";

const BUCKETS = [
  { value: "0-5", label: "0–5 Runs", hint: "Tight over" },
  { value: "6-10", label: "6–10 Runs", hint: "Balanced over" },
  { value: "11+", label: "11+ Runs", hint: "Big over" },
];

export function PredictionsPanel({
  matchId,
  match,
  leaderboard = [],
  myPredictions = [],
  onPredictionCreated,
}) {
  const { isAuthenticated, token } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState("6-10");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'ok'|'err', text }

  const currentOver = match?.currentScore?.currentOver ?? match?.currentOver ?? 0;
  const formatOvers = match?.formatOvers ?? 20;
  // Predict the next upcoming over (guaranteed unlocked)
  const targetOver = Math.min(formatOvers - 1, currentOver + 1);
  const innings = match?.innings ?? 1;

  const existingForTarget = myPredictions.find(
    (p) => p.innings === innings && p.over === targetOver
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!token) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.createPrediction(
        matchId,
        { innings, over: targetOver, bucket: selectedBucket },
        token
      );
      setFeedback({
        type: "ok",
        text: `Locked in "${selectedBucket}" for Over ${targetOver + 1}! (10 pts exact, 3 pts adjacent)`,
      });
      onPredictionCreated?.(res.prediction);
    } catch (err) {
      setFeedback({ type: "err", text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <div className="rounded-2xl border border-white/10 bg-[#0e141f] p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <Target className="h-4 w-4 text-emerald-400" />
              Predict Over {targetOver + 1} (Innings {innings})
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              10 pts exact bucket • 3 pts adjacent bucket • Locks at first ball
            </p>
          </div>
          {existingForTarget && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              {existingForTarget.bucket}
            </span>
          )}
        </div>

        {!isAuthenticated ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-center">
            <Lock className="mx-auto h-5 w-5 text-slate-400 mb-1.5" />
            <p className="text-xs text-slate-300 mb-3">
              Sign in to lock your next-over prediction and climb the live leaderboard.
            </p>
            <Link
              to="/login"
              className="inline-flex rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              Sign in to predict
            </Link>
          </div>
        ) : existingForTarget ? (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs text-emerald-100">
            You picked <strong>{existingForTarget.bucket} runs</strong> for Over {targetOver + 1}. Points will be scored automatically when the over ends!
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {BUCKETS.map((b) => {
                const active = selectedBucket === b.value;
                return (
                  <button
                    key={b.value}
                    type="button"
                    onClick={() => setSelectedBucket(b.value)}
                    aria-pressed={active}
                    className={`rounded-xl border px-2 py-3 text-center transition cursor-pointer ${
                      active
                        ? "border-emerald-400 bg-emerald-500/20 text-white shadow-lg shadow-emerald-500/10"
                        : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25"
                    }`}
                  >
                    <span className="block text-sm font-bold">{b.value}</span>
                    <span className="block text-[10px] text-slate-400 mt-0.5">{b.hint}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={submitting || currentOver >= formatOvers - 1}
              className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? "Locking prediction…" : `Submit "${selectedBucket}" for Over ${targetOver + 1}`}
            </button>
          </form>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
              feedback.type === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {/* My recent predictions */}
      {isAuthenticated && myPredictions.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#0e141f] p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">
            Your Predictions
          </h3>
          <div className="space-y-1.5">
            {myPredictions.slice(0, 6).map((p) => (
              <div
                key={p.id || `${p.innings}-${p.over}`}
                className="flex items-center justify-between rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 text-xs"
              >
                <span className="text-slate-300">
                  Inn {p.innings} • Over {p.over + 1}{" "}
                  <strong className="text-white ml-1">{p.bucket}</strong>
                </span>
                {p.status === "scored" ? (
                  <span
                    className={`font-bold tabular-nums ${
                      p.pointsAwarded === 10
                        ? "text-emerald-300"
                        : p.pointsAwarded === 3
                        ? "text-amber-300"
                        : "text-slate-500"
                    }`}
                  >
                    +{p.pointsAwarded} pts ({p.actualRuns} runs)
                  </span>
                ) : (
                  <span className="text-[11px] text-sky-300">Pending…</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Leaderboard */}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0e141f]">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <Trophy className="h-4 w-4 text-amber-400" />
            Live Leaderboard
          </h2>
          <span className="text-[11px] text-slate-400">{leaderboard.length} fans</span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No predictions yet this match. Be the first on the board!
          </div>
        ) : (
          <ul className="divide-y divide-white/5">
            {leaderboard.map((row) => (
              <li
                key={row.userId}
                className="flex items-center justify-between px-4 py-2.5 text-xs hover:bg-white/[0.02]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      row.rank === 1
                        ? "bg-amber-500/20 text-amber-300 border border-amber-400/40"
                        : row.rank === 2
                        ? "bg-slate-400/20 text-slate-200 border border-slate-400/40"
                        : row.rank === 3
                        ? "bg-orange-500/20 text-orange-300 border border-orange-400/40"
                        : "bg-white/5 text-slate-400"
                    }`}
                  >
                    {row.rank}
                  </span>
                  <div className="truncate">
                    <span className="font-semibold text-white">{row.name}</span>
                    <span className="ml-2 text-[11px] text-slate-500">
                      {row.exactHits} exact
                    </span>
                  </div>
                </div>
                <span className="font-bold tabular-nums text-emerald-300">
                  {row.points} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
