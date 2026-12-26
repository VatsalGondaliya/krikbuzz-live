const PREFIX = "krikbuzz_offline_v1_";

export function saveOfflineSnapshot(matchId, data) {
  try {
    const payload = {
      ...data,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${PREFIX}${matchId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadOfflineSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(`${PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
