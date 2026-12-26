const RAW_API_URL = import.meta.env.VITE_API_URL?.replace(/\/+$/, "") || "";
const RAW_WS_URL = import.meta.env.VITE_WS_URL?.replace(/\/+$/, "") || "";

export const API_BASE = RAW_API_URL;

export function buildWsUrl(matchId, since = 0) {
  if (RAW_WS_URL) {
    return `${RAW_WS_URL}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export class ApiClientError extends Error {
  constructor(message, status, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest(path, { method = "GET", body, token, signal } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message = data?.error || data?.message || `Request failed (${res.status})`;
    throw new ApiClientError(message, res.status, data || {});
  }

  return data;
}

export const api = {
  health: () => apiRequest("/api/health"),
  signup: (payload) => apiRequest("/api/auth/signup", { method: "POST", body: payload }),
  login: (payload) => apiRequest("/api/auth/login", { method: "POST", body: payload }),
  me: (token) => apiRequest("/api/auth/me", { token }),

  listMatches: () => apiRequest("/api/matches"),
  createMatch: (payload, token) =>
    apiRequest("/api/matches", { method: "POST", body: payload, token }),
  getMatch: (matchId) => apiRequest(`/api/matches/${encodeURIComponent(matchId)}`),
  getBalls: (matchId, since = 0) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`),

  createPrediction: (matchId, payload, token) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: "POST",
      body: payload,
      token,
    }),
  getMyPredictions: (matchId, token) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`, { token }),
  getLeaderboard: (matchId) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),

  getChat: (matchId, limit = 50) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`),
  postChat: (matchId, text, token) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: "POST",
      body: { text },
      token,
    }),

  askMatch: (matchId, question, token) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: "POST",
      body: { question },
      token,
    }),

  simulate: (matchId, payload, token) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
      method: "POST",
      body: payload,
      token,
    }),
};
