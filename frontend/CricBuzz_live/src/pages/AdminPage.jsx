import { ArrowRight, Pause, Play, Plus, RotateCcw, Shield, StepForward } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Navbar } from "../components/Navbar";
import { useAuth } from "../context/useAuth";
import { api } from "../lib/api";

export function AdminPage() {
  const { token, isAuthenticated, isAdmin, loading: authLoading } = useAuth();
  const [matches, setMatches] = useState([]);
  const [selectedId, setSelectedId] = useState("demo");
  const [intervalMs, setIntervalMs] = useState(2500);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Create match form state
  const [newMatch, setNewMatch] = useState({
    matchId: "",
    title: "",
    homeCode: "",
    homeName: "",
    awayCode: "",
    awayName: "",
    formatOvers: 20,
    autoStart: false,
  });
  const [creating, setCreating] = useState(false);
  const [createFeedback, setCreateFeedback] = useState(null);

  const selectedMatch = matches.find((m) => m.matchId === selectedId) || matches[0] || null;

  const refreshMatches = useCallback(async () => {
    try {
      const res = await api.listMatches();
      const list = res.matches || [];
      setMatches(list);
      const current = list.find((m) => m.matchId === selectedId) || list[0];
      if (current) {
        setIntervalMs(current.simIntervalMs || 2500);
      }
    } catch {
      // ignore
    }
  }, [selectedId]);

  useEffect(() => {
    let cancelled = false;
    api
      .listMatches()
      .then((res) => {
        if (cancelled) return;
        const list = res.matches || [];
        setMatches(list);
        const first = list.find((m) => m.matchId === "demo") || list[0];
        if (first) {
          setSelectedId(first.matchId);
          setIntervalMs(first.simIntervalMs || 2500);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectMatch = (id) => {
    setSelectedId(id);
    setFeedback(null);
    const m = matches.find((item) => item.matchId === id);
    if (m) setIntervalMs(m.simIntervalMs || 2500);
  };

  const runAction = async (action, extra = {}) => {
    if (!selectedMatch) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await api.simulate(selectedMatch.matchId, { action, ...extra }, token);
      setFeedback({
        type: "ok",
        text: `[${selectedMatch.matchId}] "${action}" OK — status: ${res.status}, seq: #${res.lastSeq}, running: ${res.simulatorRunning}`,
      });
      await refreshMatches();
    } catch (err) {
      setFeedback({ type: "err", text: `${err.status || ""} ${err.message}` });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMatch = async (e) => {
    e.preventDefault();
    setCreating(true);
    setCreateFeedback(null);
    try {
      const res = await api.createMatch(
        {
          ...newMatch,
          matchId: newMatch.matchId.trim().toLowerCase(),
          homeCode: newMatch.homeCode.trim().toUpperCase(),
          awayCode: newMatch.awayCode.trim().toUpperCase(),
        },
        token
      );
      setCreateFeedback({
        type: "ok",
        text: `Created match "${res.match.title}" (#${res.match.matchId}).`,
      });
      setNewMatch({
        matchId: "",
        title: "",
        homeCode: "",
        homeName: "",
        awayCode: "",
        awayName: "",
        formatOvers: 20,
        autoStart: false,
      });
      await refreshMatches();
      setSelectedId(res.match.matchId);
    } catch (err) {
      setCreateFeedback({ type: "err", text: err.message });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen stadium-bg flex flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 space-y-5">
        <div className="rounded-2xl border border-white/10 bg-[#0e141f] p-6">
          <div className="flex items-center gap-2.5 mb-2">
            <Shield className="h-5 w-5 text-amber-400" />
            <h1 className="font-display text-xl font-bold text-white">
              Admin Simulator Control
            </h1>
          </div>
          <p className="text-xs text-slate-400 mb-6">
            Server-enforced admin role via{" "}
            <code className="text-slate-200">POST /api/matches/:id/simulate</code>. Fan tokens
            receive HTTP 403.
          </p>

          {!authLoading && (!isAuthenticated || !isAdmin) ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-center">
              <p className="text-sm font-medium text-amber-100 mb-3">
                {isAuthenticated
                  ? "Your account has role 'fan'. Admin credentials are required."
                  : "Sign in with an admin account to control the ball simulator."}
              </p>
              <Link
                to={isAuthenticated ? "/" : "/login"}
                className="inline-flex rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
              >
                {isAuthenticated ? "Back to matches" : "Sign in"}
              </Link>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Match Selector */}
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[200px]">
                  <label
                    htmlFor="admin-match-select"
                    className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1.5"
                  >
                    Select Match
                  </label>
                  <select
                    id="admin-match-select"
                    value={selectedMatch?.matchId || ""}
                    onChange={(e) => handleSelectMatch(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-xs text-white focus:border-emerald-500/60"
                  >
                    {matches.map((m) => (
                      <option key={m.matchId} value={m.matchId}>
                        {m.title} ({m.matchId}) — {m.status}
                      </option>
                    ))}
                  </select>
                </div>
                {selectedMatch && (
                  <Link
                    to={`/match/${encodeURIComponent(selectedMatch.matchId)}`}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    Open match <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>

              {selectedMatch && (
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <div className="text-[10px] uppercase text-slate-400">Score</div>
                    <div className="text-lg font-bold text-white tabular-nums">
                      {selectedMatch.runs}/{selectedMatch.wickets}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <div className="text-[10px] uppercase text-slate-400">Overs</div>
                    <div className="text-lg font-bold text-white tabular-nums">
                      {selectedMatch.overs}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <div className="text-[10px] uppercase text-slate-400">Last Seq</div>
                    <div className="text-lg font-bold text-emerald-300 tabular-nums">
                      #{selectedMatch.lastSeq}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  disabled={busy || !selectedMatch}
                  onClick={() => runAction("resume", { intervalMs })}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" /> Start
                </button>
                <button
                  type="button"
                  disabled={busy || !selectedMatch}
                  onClick={() => runAction("pause")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
                >
                  <Pause className="h-3.5 w-3.5" /> Pause
                </button>
                <button
                  type="button"
                  disabled={busy || !selectedMatch}
                  onClick={() => runAction("step")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
                >
                  <StepForward className="h-3.5 w-3.5" /> Step 1 Ball
                </button>
                <button
                  type="button"
                  disabled={busy || !selectedMatch}
                  onClick={() => runAction("reset")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 py-2.5 text-xs font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">Tick Interval</span>
                  <span className="font-bold text-emerald-300 tabular-nums">{intervalMs} ms</span>
                </div>
                <input
                  type="range"
                  min={1000}
                  max={3000}
                  step={250}
                  value={intervalMs}
                  onChange={(e) => setIntervalMs(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
                <button
                  type="button"
                  disabled={busy || !selectedMatch}
                  onClick={() => runAction("speed", { intervalMs })}
                  className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
                >
                  Apply speed
                </button>
              </div>

              {feedback && (
                <p
                  role="status"
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    feedback.type === "ok"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  {feedback.text}
                </p>
              )}

              <Link
                to="/"
                className="inline-block text-xs font-semibold text-emerald-400 hover:underline"
              >
                ← Back to all matches
              </Link>
            </div>
          )}
        </div>

        {/* Create Match Form (Admin Only) */}
        {isAuthenticated && isAdmin && (
          <div className="rounded-2xl border border-white/10 bg-[#0e141f] p-6">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white mb-4">
              <Plus className="h-4 w-4 text-emerald-400" />
              Create New Match
            </h2>
            <form onSubmit={handleCreateMatch} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-match-id" className="block text-slate-400 mb-1">
                    Match ID (URL slug)
                  </label>
                  <input
                    id="new-match-id"
                    required
                    pattern="[a-z0-9][a-z0-9\-]{1,40}"
                    value={newMatch.matchId}
                    onChange={(e) => setNewMatch((p) => ({ ...p, matchId: e.target.value }))}
                    placeholder="ipl-mi-csk"
                    className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-white placeholder:text-slate-500"
                  />
                </div>
                <div>
                  <label htmlFor="new-match-overs" className="block text-slate-400 mb-1">
                    Overs
                  </label>
                  <input
                    id="new-match-overs"
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={newMatch.formatOvers}
                    onChange={(e) => setNewMatch((p) => ({ ...p, formatOvers: e.target.value }))}
                    className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="new-match-title" className="block text-slate-400 mb-1">
                  Title
                </label>
                <input
                  id="new-match-title"
                  required
                  value={newMatch.title}
                  onChange={(e) => setNewMatch((p) => ({ ...p, title: e.target.value }))}
                  placeholder="MI vs CSK — IPL Qualifier"
                  className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-white placeholder:text-slate-500"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="home-code" className="block text-slate-400 mb-1">
                    Home Code
                  </label>
                  <input
                    id="home-code"
                    required
                    maxLength={5}
                    value={newMatch.homeCode}
                    onChange={(e) => setNewMatch((p) => ({ ...p, homeCode: e.target.value }))}
                    placeholder="MI"
                    className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-white uppercase placeholder:text-slate-500"
                  />
                </div>
                <div>
                  <label htmlFor="home-name" className="block text-slate-400 mb-1">
                    Home Name
                  </label>
                  <input
                    id="home-name"
                    required
                    value={newMatch.homeName}
                    onChange={(e) => setNewMatch((p) => ({ ...p, homeName: e.target.value }))}
                    placeholder="Mumbai Indians"
                    className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-white placeholder:text-slate-500"
                  />
                </div>
                <div>
                  <label htmlFor="away-code" className="block text-slate-400 mb-1">
                    Away Code
                  </label>
                  <input
                    id="away-code"
                    required
                    maxLength={5}
                    value={newMatch.awayCode}
                    onChange={(e) => setNewMatch((p) => ({ ...p, awayCode: e.target.value }))}
                    placeholder="CSK"
                    className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-white uppercase placeholder:text-slate-500"
                  />
                </div>
                <div>
                  <label htmlFor="away-name" className="block text-slate-400 mb-1">
                    Away Name
                  </label>
                  <input
                    id="away-name"
                    required
                    value={newMatch.awayName}
                    onChange={(e) => setNewMatch((p) => ({ ...p, awayName: e.target.value }))}
                    placeholder="Chennai Super Kings"
                    className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-white placeholder:text-slate-500"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={newMatch.autoStart}
                  onChange={(e) => setNewMatch((p) => ({ ...p, autoStart: e.target.checked }))}
                  className="accent-emerald-500"
                />
                Start simulator immediately
              </label>

              <div>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                >
                  {creating ? "Creating…" : "Create match"}
                </button>
              </div>

              {createFeedback && (
                <p
                  role="status"
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    createFeedback.type === "ok"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                  }`}
                >
                  {createFeedback.text}
                </p>
              )}
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
