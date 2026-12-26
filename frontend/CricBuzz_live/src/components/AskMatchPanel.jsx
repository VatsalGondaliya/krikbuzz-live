import { Mic, MicOff, Send, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/useAuth";
import { api } from "../lib/api";

const PRESET_QUESTIONS = [
  "Who is the top scorer?",
  "Who is the best bowler?",
  "What is the current score and run rate?",
  "How many sixes have been hit?",
];

export function AskMatchPanel({ matchId }) {
  const { token } = useAuth();
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [history, setHistory] = useState([]); // [{ id, q, a, pending, isError }]
  const recognitionRef = useRef(null);
  const listRef = useRef(null);
  const idCounterRef = useRef(0);

  const SpeechRecognitionAPI =
    typeof window !== "undefined"
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [history]);

  const submitQuestion = async (rawQ) => {
    const q = rawQ.trim();
    if (!q || asking) return;
    const entryId = `${Date.now()}-${++idCounterRef.current}`;
    setAsking(true);
    setQuestion("");
    setHistory((prev) => [...prev, { id: entryId, q, a: "", pending: true }]);
    try {
      const res = await api.askMatch(matchId, q, token);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === entryId ? { ...item, a: res.answer, pending: false } : item
        )
      );
    } catch (err) {
      setHistory((prev) =>
        prev.map((item) =>
          item.id === entryId
            ? {
                ...item,
                a: `Could not answer right now: ${err.message}`,
                pending: false,
                isError: true,
              }
            : item
        )
      );
    } finally {
      setAsking(false);
    }
  };

  const handleToggleVoice = () => {
    setVoiceError("");
    if (!SpeechRecognitionAPI) {
      setVoiceError("Voice input isn't supported in this browser. Try Chrome or Edge.");
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    try {
      const rec = new SpeechRecognitionAPI();
      rec.lang = "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => setListening(true);
      rec.onend = () => setListening(false);
      rec.onerror = () => {
        setListening(false);
        setVoiceError("Could not capture voice — check microphone permission.");
      };
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || "";
        if (transcript) {
          setQuestion(transcript);
          submitQuestion(transcript);
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setListening(false);
      setVoiceError("Unable to start voice recognition.");
    }
  };

  return (
    <div className="flex h-[520px] lg:h-[580px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0e141f]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <Sparkles className="h-4 w-4 text-amber-400" />
          Ask the Match
        </h2>
        <span className="text-[11px] text-emerald-300">Grounded AI</span>
      </div>

      {/* Quick prompt chips */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-white/5 px-3 py-2.5">
        {PRESET_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => submitQuestion(q)}
            disabled={asking}
            className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-200 cursor-pointer"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Q&A History (oldest top → newest bottom, like WhatsApp) */}
      <div ref={listRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {history.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-5">
            <Sparkles className="h-7 w-7 text-amber-400/70 mb-2" />
            <p className="text-xs font-medium text-slate-300">
              Ask anything backed by this match&apos;s live database
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Type a question or tap the mic button to ask by voice. Hallucination-checked against real ball records.
            </p>
          </div>
        ) : (
          history.map((item) => (
            <div key={item.id} className="space-y-1.5">
              <div className="ml-8 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-200">
                {item.q}
              </div>
              {item.pending ? (
                <div className="mr-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200 animate-pulse">
                  Checking stored ball-by-ball stats…
                </div>
              ) : (
                <div
                  className={`mr-4 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                    item.isError
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                      : "border-emerald-500/25 bg-emerald-500/[0.07] text-emerald-50"
                  }`}
                >
                  {item.a}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {voiceError && (
        <p className="mx-3 mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          {voiceError}
        </p>
      )}

      {/* Input with Voice Mic */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="flex gap-2 border-t border-white/10 p-3"
      >
        <button
          type="button"
          onClick={handleToggleVoice}
          aria-label={listening ? "Stop voice input" : "Ask by voice"}
          title={SpeechRecognitionAPI ? "Ask by voice" : "Voice not supported in this browser"}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer ${
            listening
              ? "border-rose-400 bg-rose-500/25 text-rose-200 animate-pulse"
              : "border-white/10 bg-white/5 text-slate-300 hover:border-emerald-400/50 hover:text-emerald-300"
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={listening ? "Listening… speak your question" : "Ask about stats, top scorer…"}
          aria-label="Ask the match question"
          className="flex-1 rounded-xl border border-white/10 bg-[#070b12] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500/60"
        />

        <button
          type="submit"
          disabled={asking || !question.trim()}
          aria-label="Ask question"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-slate-950 transition hover:bg-amber-300 disabled:opacity-45 cursor-pointer"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
