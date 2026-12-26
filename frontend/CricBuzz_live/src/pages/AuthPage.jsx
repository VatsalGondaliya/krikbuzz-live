import { Radio } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";

export function AuthPage({ mode = "login" }) {
  const isSignup = mode === "signup";
  const { login, signup } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      if (isSignup) {
        await signup(name.trim(), email.trim(), password);
      } else {
        await login(email.trim(), password);
      }
      navigate("/");
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen stadium-bg flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0e141f] p-6 sm:p-8 shadow-2xl shadow-black/50">
        <Link to="/" className="inline-flex items-center gap-2 mb-6">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950">
            <Radio className="h-4 w-4 stroke-[2.5]" />
          </span>
          <span className="font-display text-lg font-bold text-white">
            Krikbuzz <span className="text-emerald-400">Live</span>
          </span>
        </Link>

        <h1 className="font-display text-2xl font-bold text-white">
          {isSignup ? "Create your fan account" : "Welcome back"}
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          {isSignup
            ? "Predict overs, climb the live leaderboard, and join AI-moderated chat."
            : "Sign in to predict overs, chat live, and track your rank."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {isSignup && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500/60"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1.5">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500/60"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1.5">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={isSignup ? 6 : 1}
              autoComplete={isSignup ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-white/10 bg-[#070b12] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500/60"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? isSignup
                ? "Creating account…"
                : "Signing in…"
              : isSignup
              ? "Sign up"
              : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-400">
          {isSignup ? (
            <>
              Already have an account?{" "}
              <Link to="/login" className="font-semibold text-emerald-400 hover:underline">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New to Krikbuzz Live?{" "}
              <Link to="/signup" className="font-semibold text-emerald-400 hover:underline">
                Create free account
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
