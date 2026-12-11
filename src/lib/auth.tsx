import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { fetchProfile, supabase } from "./supabase";
import {
  clearSessionActivity,
  hasSessionIdledOut,
  markSessionActive,
  SESSION_IDLE_TICK_MS,
} from "./sessionIdle";
import type { Profile } from "./types";

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  profileLoading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoadedFor, setProfileLoadedFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        // A real sign-in starts a fresh idle window; a restored session must
        // keep its previous timestamp so the 18-hour check still applies.
        if (event === "SIGNED_IN" && nextSession) markSessionActive();
        if (event === "SIGNED_OUT") clearSessionActivity();
        setSession(nextSession);
      },
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setProfileLoadedFor(null);
      return;
    }

    let active = true;

    void fetchProfile(userId).then((next) => {
      if (!active) return;
      setProfile(next);
      setProfileLoadedFor(userId);
    });

    return () => {
      active = false;
    };
  }, [userId]);

  // Derived rather than state so a freshly restored session never renders
  // "no profile" for one frame (which would mis-route role-guarded pages).
  const profileLoading = Boolean(userId) && profileLoadedFor !== userId;

  const refreshProfile = useCallback(async () => {
    if (!userId) {
      setProfile(null);
      return;
    }
    setProfile(await fetchProfile(userId));
  }, [userId]);

  const signOut = useCallback(async () => {
    clearSessionActivity();
    await supabase.auth.signOut();
    setProfile(null);
    setProfileLoadedFor(null);
    setSession(null);
  }, []);

  // Sign the user out after 18 hours without interacting with the site. The
  // timestamp lives in localStorage so it also applies after the browser was
  // closed, and a once-a-minute check catches tabs left open and idle.
  useEffect(() => {
    if (!userId) return;

    if (hasSessionIdledOut()) {
      void signOut();
      return;
    }

    markSessionActive();

    let lastPersistedAt = Date.now();

    const signOutIfIdle = () => {
      if (hasSessionIdledOut()) void signOut();
    };

    const recordActivity = () => {
      const now = Date.now();
      if (now - lastPersistedAt < SESSION_IDLE_TICK_MS) return;
      lastPersistedAt = now;
      markSessionActive(now);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      signOutIfIdle();
      recordActivity();
    };

    const interval = window.setInterval(signOutIfIdle, SESSION_IDLE_TICK_MS);
    window.addEventListener("pointerdown", recordActivity, { passive: true });
    window.addEventListener("keydown", recordActivity);
    window.addEventListener("touchstart", recordActivity, { passive: true });
    window.addEventListener("scroll", recordActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pointerdown", recordActivity);
      window.removeEventListener("keydown", recordActivity);
      window.removeEventListener("touchstart", recordActivity);
      window.removeEventListener("scroll", recordActivity);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [userId, signOut]);

  const value = useMemo(
    () => ({
      session,
      profile,
      loading,
      profileLoading,
      refreshProfile,
      signOut,
    }),
    [session, profile, loading, profileLoading, refreshProfile, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return context;
}
