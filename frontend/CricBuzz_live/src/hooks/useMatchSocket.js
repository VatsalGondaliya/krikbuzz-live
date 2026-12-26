import { useEffect, useRef, useState } from "react";
import { buildWsUrl } from "../lib/api";

/**
 * Native WebSocket hook with zero-gap sequence replay & exponential backoff.
 * Tracks `lastSeqRef` so every reconnect requests `since=<lastSeq>` automatically.
 */
export function useMatchSocket(
  matchId,
  initialSinceRef,
  { onBall, onCommentary, onChat, onLeaderboard, onMatchState, onInningsSummary } = {}
) {
  const [status, setStatus] = useState("connecting"); // connecting | live | reconnecting | offline
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const callbacksRef = useRef({
    onBall,
    onCommentary,
    onChat,
    onLeaderboard,
    onMatchState,
    onInningsSummary,
  });

  useEffect(() => {
    callbacksRef.current = {
      onBall,
      onCommentary,
      onChat,
      onLeaderboard,
      onMatchState,
      onInningsSummary,
    };
  }, [onBall, onCommentary, onChat, onLeaderboard, onMatchState, onInningsSummary]);

  useEffect(() => {
    if (!matchId) return;

    let socket = null;
    let retryTimer = null;
    let disposed = false;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;

      if (!navigator.onLine) {
        setStatus("offline");
        retryTimer = setTimeout(connect, 3000);
        return;
      }

      setStatus(attempt === 0 ? "connecting" : "reconnecting");
      const since = Math.max(0, Number(initialSinceRef?.current) || 0);
      const url = buildWsUrl(matchId, since);

      try {
        socket = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        attempt = 0;
        setReconnectAttempt(0);
        setStatus("live");
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "ball") {
            if (initialSinceRef && typeof msg.seq === "number" && msg.seq > initialSinceRef.current) {
              initialSinceRef.current = msg.seq;
            }
            callbacksRef.current.onBall?.(msg);
          } else if (msg.type === "commentary") {
            callbacksRef.current.onCommentary?.(msg);
          } else if (msg.type === "chat") {
            callbacksRef.current.onChat?.(msg.message);
          } else if (msg.type === "leaderboard") {
            callbacksRef.current.onLeaderboard?.(msg);
          } else if (msg.type === "innings_summary") {
            callbacksRef.current.onInningsSummary?.(msg);
          } else if (msg.type === "match_state") {
            callbacksRef.current.onMatchState?.(msg.match, Boolean(msg.clearedHistory));
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };

      socket.onerror = () => {
        // onclose handles reconnect
      };

      socket.onclose = () => {
        if (disposed) return;
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      attempt += 1;
      setReconnectAttempt(attempt);
      setStatus(navigator.onLine ? "reconnecting" : "offline");
      // Exponential backoff with jitter (cap 10s)
      const baseDelay = Math.min(10_000, 600 * Math.pow(1.6, attempt - 1));
      const jitter = Math.floor(Math.random() * 400);
      retryTimer = setTimeout(connect, baseDelay + jitter);
    };

    const handleOnline = () => {
      if (socket && socket.readyState === WebSocket.OPEN) return;
      clearTimeout(retryTimer);
      connect();
    };

    const handleOffline = () => {
      setStatus("offline");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    connect();

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (socket) socket.close();
    };
  }, [matchId, initialSinceRef]);

  return { status, reconnectAttempt };
}
