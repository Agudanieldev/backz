/**
 * Client-side idle session cap.
 *
 * Supabase access tokens are short-lived (1 hour here) but the browser
 * refreshes them forever by default, so a signed-in browser stays signed in
 * indefinitely. Supabase's server-enforced "Inactivity timeout" is a Pro-plan
 * feature, so this module enforces the 18-hour idle rule on the client.
 *
 * This is a UX/policy guard, not a security boundary: a stolen refresh token
 * can still be used directly against Supabase. If the project moves to Pro,
 * also set Authentication → Sessions → Inactivity timeout as a backstop.
 */
export const SESSION_IDLE_TIMEOUT_MS = 18 * 60 * 60 * 1000;

/** How often to persist activity and check for expiry while the tab is open. */
export const SESSION_IDLE_TICK_MS = 60_000;

const STORAGE_KEY = "tradezanga.session.lastActivityAt";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function markSessionActive(now = Date.now()): void {
  try {
    storage()?.setItem(STORAGE_KEY, String(now));
  } catch {
    // Storage can be unavailable (private mode, blocked cookies). The app
    // still works; the idle guard simply degrades to per-tab behaviour.
  }
}

export function clearSessionActivity(): void {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

export function hasSessionIdledOut(now = Date.now()): boolean {
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return false;
  }

  if (raw === null) return false;

  const lastActivity = Number(raw);
  if (!Number.isFinite(lastActivity) || lastActivity <= 0) return false;

  return now - lastActivity >= SESSION_IDLE_TIMEOUT_MS;
}
