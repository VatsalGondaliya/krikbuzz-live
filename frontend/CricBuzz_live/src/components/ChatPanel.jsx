import { MessageSquare, Send, ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { api } from "../lib/api";

export function ChatPanel({ matchId, messages = [] }) {
  const { isAuthenticated, token, user } = useAuth();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null); // { status, text }
  const [cooldown, setCooldown] = useState(0);
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !token || cooldown > 0) return;

    setSending(true);
    setError(null);
    try {
      await api.postChat(matchId, trimmed, token);
      setText("");
    } catch (err) {
      if (err.status === 429) {
        const wait = err.data?.retryAfterSeconds || 5;
        setCooldown(wait);
        setError({
          status: 429,
          text: `Slow down! Max 5 messages per 10s. Wait ${wait}s.`,
        });
      } else if (err.status === 422) {
        setError({
          status: 422,
          text: `Blocked by AI moderation${err.data?.reason ? `: ${err.data.reason}` : "."}`,
        });
      } else {
        setError({ status: err.status, text: err.message });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-[520px] lg:h-[580px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0e141f]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <MessageSquare className="h-4 w-4 text-emerald-400" />
          Fan Chat
        </h2>
        <span className="text-[11px] text-slate-400">AI Moderated</span>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-500 px-4">
            Chat is quiet — drop a reaction to the match!
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = user && msg.userId === user.id;
            return (
              <div
                key={msg.id}
                className={`rounded-xl px-3 py-2 text-xs ${
                  isMine
                    ? "ml-6 border border-emerald-500/30 bg-emerald-500/12"
                    : "mr-6 border border-white/5 bg-white/[0.03]"
                }`}
              >
                <div className="flex items-baseline justify-between gap-2 mb-0.5">
                  <span className={`font-semibold ${isMine ? "text-emerald-300" : "text-sky-300"}`}>
                    {msg.userName}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <p className="text-slate-100 leading-relaxed break-words">{msg.text}</p>
              </div>
            );
          })
        )}
      </div>

      {error && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            error.status === 422
              ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
              : "border-amber-500/35 bg-amber-500/10 text-amber-200"
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{error.text}</span>
        </div>
      )}

      <div className="border-t border-white/10 p-3">
        {!isAuthenticated ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs">
            <span className="text-slate-400">Sign in to join fan chat</span>
            <Link to="/login" className="font-bold text-emerald-400 hover:underline">
              Sign in →
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSend} className="flex gap-2">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={300}
              placeholder={cooldown > 0 ? `Cooldown ${cooldown}s…` : "Type a message…"}
              disabled={cooldown > 0}
              aria-label="Chat message"
              className="flex-1 rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500/60"
            />
            <button
              type="submit"
              disabled={sending || !text.trim() || cooldown > 0}
              aria-label="Send message"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-45 cursor-pointer"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
