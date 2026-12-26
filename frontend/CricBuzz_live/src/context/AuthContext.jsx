import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { AuthContext } from "./useAuth";

const TOKEN_KEY = "krikbuzz_token";

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || "");
  const [user, setUser] = useState(null);
  const [hydratedToken, setHydratedToken] = useState("");

  const loading = Boolean(token) && hydratedToken !== token && !user;

  const persistAuth = useCallback((nextToken, nextUser) => {
    if (nextToken) {
      localStorage.setItem(TOKEN_KEY, nextToken);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
    setToken(nextToken || "");
    setUser(nextUser || null);
    setHydratedToken(nextToken || "");
  }, []);

  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    api
      .me(token)
      .then((res) => {
        if (!cancelled) {
          setUser(res.user);
          setHydratedToken(token);
        }
      })
      .catch(() => {
        if (!cancelled) {
          persistAuth("", null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, persistAuth]);

  const login = useCallback(
    async (email, password) => {
      const res = await api.login({ email, password });
      persistAuth(res.token, res.user);
      return res.user;
    },
    [persistAuth]
  );

  const signup = useCallback(
    async (name, email, password) => {
      const res = await api.signup({ name, email, password });
      persistAuth(res.token, res.user);
      return res.user;
    },
    [persistAuth]
  );

  const logout = useCallback(() => {
    persistAuth("", null);
  }, [persistAuth]);

  const value = useMemo(
    () => ({
      token,
      user,
      loading,
      isAuthenticated: Boolean(user && token),
      isAdmin: user?.role === "admin",
      login,
      signup,
      logout,
    }),
    [token, user, loading, login, signup, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
