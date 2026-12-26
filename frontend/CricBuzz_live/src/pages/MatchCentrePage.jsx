import { ArrowLeft, BarChart3, Flame, MessageSquare, Sparkles, Target } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AskMatchPanel } from "../components/AskMatchPanel";
import { BallFeed } from "../components/BallFeed";
import { ChatPanel } from "../components/ChatPanel";
import { InningsSummaryCard } from "../components/InningsSummaryCard";
import { Navbar } from "../components/Navbar";
import { PredictionsPanel } from "../components/PredictionsPanel";
import { Scoreboard } from "../components/Scoreboard";
import { ScorecardView } from "../components/ScorecardView";
import { useAuth } from "../context/useAuth";
import { useMatchSocket } from "../hooks/useMatchSocket";
import { api } from "../lib/api";
import { loadOfflineSnapshot, saveOfflineSnapshot } from "../lib/offlineCache";

const LEFT_TABS = [
  { id: "feed", label: "Feed", icon: Flame },
  { id: "scorecard", label: "Scorecard", icon: BarChart3 },
  { id: "predict", label: "Predict", icon: Target },
];

const MOBILE_TABS = [
  ...LEFT_TABS,
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "ask", label: "Ask AI", icon: Sparkles },
];

export function MatchCentrePage() {
  const { id } = useParams();
  const matchId = id || "demo";
  const { token, isAuthenticated } = useAuth();

  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]); // newest first for UI feed
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offlineSnapshotAt, setOfflineSnapshotAt] = useState(null);

  const [activeTab, setActiveTab] = useState("feed");
  const [rightTab, setRightTab] = useState("chat"); // chat | ask

  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set());
  const scorecardRefreshTimerRef = useRef(null);

  const scheduleScorecardRefresh = useCallback(() => {
    if (scorecardRefreshTimerRef.current) return;
    scorecardRefreshTimerRef.current = setTimeout(async () => {
      scorecardRefreshTimerRef.current = null;
      try {
        const res = await api.getMatch(matchId);
        setMatch(res.match);
        setOfflineSnapshotAt(null);
        saveOfflineSnapshot(matchId, { match: res.match });
      } catch {
        // Keep current live state on transient refresh failure
      }
    }, 900);
  }, [matchId]);

  // Initial hydration (REST + offline fallback snapshot)
  useEffect(() => {
    let cancelled = false;
    seenSeqsRef.current = new Set();
    lastSeqRef.current = 0;

    async function hydrate() {
      try {
        const [matchRes, ballsRes, lbRes, chatRes] = await Promise.all([
          api.getMatch(matchId),
          api.getBalls(matchId, 0),
          api.getLeaderboard(matchId),
          api.getChat(matchId, 50),
        ]);

        if (cancelled) return;

        const fetchedBalls = ballsRes.balls || [];
        const newestFirst = [...fetchedBalls].reverse().slice(0, 120);
        for (const b of fetchedBalls) {
          seenSeqsRef.current.add(b.seq);
          if (b.seq > lastSeqRef.current) lastSeqRef.current = b.seq;
        }

        setMatch(matchRes.match);
        setBalls(newestFirst);
        setLeaderboard(lbRes.leaderboard || []);
        setChatMessages(chatRes.messages || []);
        setError("");
        setOfflineSnapshotAt(null);

        saveOfflineSnapshot(matchId, {
          match: matchRes.match,
          balls: newestFirst.slice(0, 40),
          leaderboard: lbRes.leaderboard || [],
        });
      } catch (err) {
        if (cancelled) return;
        const cached = loadOfflineSnapshot(matchId);
        if (cached?.match) {
          setMatch(cached.match);
          setBalls(cached.balls || []);
          setLeaderboard(cached.leaderboard || []);
          setOfflineSnapshotAt(cached.savedAt || new Date().toISOString());
        } else {
          setError(err.message || "Unable to load match data.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    hydrate();
    return () => {
      cancelled = true;
      if (scorecardRefreshTimerRef.current) {
        clearTimeout(scorecardRefreshTimerRef.current);
      }
    };
  }, [matchId]);

  // Load logged-in user's predictions
  useEffect(() => {
    if (!isAuthenticated || !token) return;
    let cancelled = false;
    api
      .getMyPredictions(matchId, token)
      .then((res) => {
        if (!cancelled) setMyPredictions(res.predictions || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [matchId, isAuthenticated, token]);

  // Realtime WebSocket hub with zero-gap replay
  const { status: wsStatus, reconnectAttempt } = useMatchSocket(matchId, lastSeqRef, {
    onBall: (ball) => {
      if (seenSeqsRef.current.has(ball.seq)) return;
      seenSeqsRef.current.add(ball.seq);

      setBalls((prev) => [ball, ...prev].slice(0, 120));
      setMatch((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          status: ball.matchStatus || prev.status,
          innings: ball.innings ?? prev.innings,
          striker: ball.striker ?? prev.striker,
          nonStriker: ball.nonStriker ?? prev.nonStriker,
          bowler: ball.nextBowler ?? prev.bowler,
          target: ball.target !== undefined ? ball.target : prev.target,
          resultText: ball.resultText !== undefined ? ball.resultText : prev.resultText,
          currentScore: {
            ...(prev.currentScore || {}),
            ...(ball.scoreAfter || {}),
            currentOver: ball.currentOver ?? prev.currentScore?.currentOver,
          },
        };
      });
      setOfflineSnapshotAt(null);
      scheduleScorecardRefresh();
    },
    onCommentary: ({ seq, commentary }) => {
      if (!commentary) return;
      setBalls((prev) =>
        prev.map((b) => (b.seq === seq ? { ...b, commentary } : b))
      );
    },
    onChat: (msg) => {
      if (!msg?.id) return;
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg].slice(-100);
      });
    },
    onLeaderboard: (payload) => {
      if (Array.isArray(payload?.leaderboard)) {
        setLeaderboard(payload.leaderboard);
      }
      if (isAuthenticated && token) {
        api
          .getMyPredictions(matchId, token)
          .then((res) => setMyPredictions(res.predictions || []))
          .catch(() => {});
      }
    },
    onInningsSummary: (payload) => {
      const summary = payload?.summary;
      if (!summary) return;
      setMatch((prev) => {
        if (!prev) return prev;
        if (payload.loopCount && prev.loopCount && payload.loopCount !== prev.loopCount) {
          return prev;
        }
        const existing = (prev.inningsSummaries || []).filter(
          (s) => s.innings !== summary.innings
        );
        return {
          ...prev,
          inningsSummaries: [...existing, summary].sort((a, b) => a.innings - b.innings),
        };
      });
    },
    onMatchState: (nextMatch, clearedHistory) => {
      if (clearedHistory) {
        seenSeqsRef.current = new Set();
        if (typeof nextMatch?.lastSeq === "number" && nextMatch.lastSeq > lastSeqRef.current) {
          lastSeqRef.current = nextMatch.lastSeq;
        }
        setBalls([]);
        setChatMessages([]);
        setMatch((prev) => (prev ? { ...prev, inningsSummaries: [] } : prev));
      }
      scheduleScorecardRefresh();
    },
  });

  const handlePredictionCreated = (newPred) => {
    setMyPredictions((prev) => [newPred, ...prev]);
  };

  return (
    <div className="min-h-screen stadium-bg flex flex-col">
      <Navbar wsStatus={wsStatus} reconnectAttempt={reconnectAttempt} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 pb-24 lg:px-5 lg:py-5 lg:pb-8">
        <div className="mb-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-emerald-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Matches
          </Link>
        </div>

        {error && !match ? (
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
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            {/* Primary Left Column */}
            <div className="lg:col-span-8 space-y-4">
              <Scoreboard
                match={match}
                recentBalls={balls}
                offlineSnapshotAt={offlineSnapshotAt}
              />

              {match?.inningsSummaries?.length > 0 && (
                <InningsSummaryCard
                  summary={match.inningsSummaries[match.inningsSummaries.length - 1]}
                />
              )}

              {/* Desktop tabs for Feed / Scorecard / Predict */}
              <div
                role="tablist"
                aria-label="Match sections"
                className="hidden lg:flex items-center gap-1 rounded-xl border border-white/10 bg-[#0e141f] p-1"
              >
                {LEFT_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id || (tab.id === "feed" && (activeTab === "chat" || activeTab === "ask"));
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex-1 inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/30"
                          : "text-slate-400 hover:text-white border border-transparent"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Active tab content */}
              <div role="tabpanel">
                {(activeTab === "feed" || activeTab === "chat" || activeTab === "ask") && (
                  <div className={activeTab === "feed" ? "block" : "hidden lg:block"}>
                    <BallFeed balls={balls} loading={loading} />
                  </div>
                )}
                {activeTab === "scorecard" && (
                  <ScorecardView scorecard={match} loading={loading} />
                )}
                {activeTab === "predict" && (
                  <PredictionsPanel
                    matchId={matchId}
                    match={match}
                    leaderboard={leaderboard}
                    myPredictions={isAuthenticated ? myPredictions : []}
                    onPredictionCreated={handlePredictionCreated}
                  />
                )}
                {/* Mobile-only Chat & Ask panels */}
                {activeTab === "chat" && (
                  <div className="lg:hidden">
                    <ChatPanel matchId={matchId} messages={chatMessages} />
                  </div>
                )}
                {activeTab === "ask" && (
                  <div className="lg:hidden">
                    <AskMatchPanel matchId={matchId} />
                  </div>
                )}
              </div>
            </div>

            {/* Desktop Sticky Right Rail: Fan Chat + Ask the Match */}
            <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-[72px] space-y-3">
              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#0e141f] p-1">
                <button
                  type="button"
                  onClick={() => setRightTab("chat")}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                    rightTab === "chat"
                      ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/30"
                      : "text-slate-400 hover:text-white border border-transparent"
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Fan Chat
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("ask")}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                    rightTab === "ask"
                      ? "bg-amber-500/20 text-amber-200 border border-amber-500/30"
                      : "text-slate-400 hover:text-white border border-transparent"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Ask AI
                </button>
              </div>

              {rightTab === "chat" ? (
                <ChatPanel matchId={matchId} messages={chatMessages} />
              ) : (
                <AskMatchPanel matchId={matchId} />
              )}
            </aside>
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Navigation */}
      <nav
        aria-label="Mobile match tabs"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#070b12]/95 backdrop-blur-xl lg:hidden safe-bottom"
      >
        <div className="grid grid-cols-5">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center gap-1 py-2.5 text-[10px] font-semibold transition cursor-pointer ${
                  active ? "text-emerald-400" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? "stroke-[2.5]" : ""}`} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
