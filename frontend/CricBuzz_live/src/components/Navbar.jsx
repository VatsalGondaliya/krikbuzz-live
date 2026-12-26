import { LogOut, Radio, Shield, User, Wifi, WifiOff } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";

function ConnectionPill({ status, reconnectAttempt }) {
  if (status === "live") {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-300"
        role="status"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-live" />
        Live
      </span>
    );
  }
  if (status === "offline") {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300"
        role="status"
      >
        <WifiOff className="h-3 w-3" />
        Offline
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300"
      role="status"
    >
      <Wifi className="h-3 w-3 animate-pulse" />
      {status === "reconnecting" ? `Sync #${reconnectAttempt}` : "Connecting"}
    </span>
  );
}

export function Navbar({ wsStatus, reconnectAttempt }) {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const location = useLocation();

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#06090f]/85 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-5">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/" className="flex items-center gap-2 shrink-0 group">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Radio className="h-4 w-4 stroke-[2.5]" />
            </span>
            <div className="leading-none">
              <span className="block font-display text-base font-bold tracking-tight text-white">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </span>
            </div>
          </Link>

          {wsStatus && (
            <ConnectionPill status={wsStatus} reconnectAttempt={reconnectAttempt} />
          )}
        </div>

        <nav aria-label="Primary navigation" className="flex items-center gap-1.5 sm:gap-2">
          {isAdmin && (
            <Link
              to="/admin"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                location.pathname === "/admin"
                  ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                  : "border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
              }`}
            >
              <Shield className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden sm:inline">Admin</span>
            </Link>
          )}

          {isAuthenticated ? (
            <div className="flex items-center gap-1.5">
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200">
                <User className="h-3.5 w-3.5 text-emerald-400" />
                <span className="max-w-[120px] truncate">{user.name}</span>
              </span>
              <button
                type="button"
                onClick={logout}
                aria-label="Log out"
                title="Log out"
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Link
                to="/login"
                className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
              >
                Sign in
              </Link>
              <Link
                to="/signup"
                className="hidden sm:inline-flex rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                Join free
              </Link>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
