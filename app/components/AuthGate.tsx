"use client";
import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { isOpenPage } from "@/app/lib/openPages";
import { supabase } from "@/app/lib/supabase";
import { toast } from "@/app/store/toastStore";
import { useActiveSessionStore } from "@/app/store/activeSessionStore";
import { useTrackStore } from "@/app/store/trackStore";
import { sweepTaskTrash } from "@/app/features/task-trash/trashStore";
import { GridMindLogo } from "@/app/components/pixel/GridMindLogo";
import { PixelLoader } from "@/app/components/pixel/PixelLoader";

async function signInWithGoogle() {
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) throw error;
  } catch (err) {
    console.error("[AuthGate] Google sign-in failed:", err);
    toast.error("No se pudo iniciar sesión con Google. Inténtalo de nuevo.");
  }
}

/** Keeps the active session (persisted in localStorage, so shared by whoever
 *  uses this browser) tied to the signed-in user, see
 *  activeSessionStore.resolveSessionOwner: signing out, or another user
 *  signing in, drops it. A session saved before sessions had an owner is
 *  claimed or dropped once this user's tracks are loaded. */
function useActiveSessionOwner(userId: string | null | undefined, enabled: boolean) {
  useEffect(() => {
    if (!enabled || userId === undefined) return;
    // The track store isn't reset on sign-out: tracks that were already loaded
    // when this user appeared belong to whoever was signed in before. Only a
    // load seen from here on lists this user's tracks.
    let tracksAreTheirs = useTrackStore.getState().status !== "ready";
    const sync = () => {
      const { status, tracks } = useTrackStore.getState();
      if (status !== "ready") tracksAreTheirs = true;
      const trackIds = status === "ready" && tracksAreTheirs ? tracks.map((t) => t.id) : null;
      useActiveSessionStore.getState().syncUser(userId, trackIds);
    };
    sync();
    if (userId === null) return;
    return useTrackStore.subscribe(sync);
  }, [userId, enabled]);
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isOpen = isOpenPage(pathname);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // Who is signed in, once that is certain: their id, null once signed out,
  // undefined while unknown (still reading, or the session couldn't be read,
  // e.g. a token refresh failed offline, which isn't a sign-out).
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  // The pages shown without auth (/preview, /offline) leave the active session alone.
  useActiveSessionOwner(userId, !isOpen);

  // The tasks deleted on this device are kept for some hours (task-trash). The ones whose
  // time is over leave it as the app opens, signed in or not, and when it is looked at
  // again: with nobody signed in nothing else would take them out.
  useEffect(() => {
    sweepTaskTrash();
    const sweep = () => {
      if (document.visibilityState === "visible") sweepTaskTrash();
    };
    document.addEventListener("visibilitychange", sweep);
    return () => document.removeEventListener("visibilitychange", sweep);
  }, []);

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!error) setUserId(data.session?.user.id ?? null);
        setSession(data.session);
      })
      .catch((err) => {
        // Show the login screen instead of spinning forever.
        console.error("[AuthGate] Failed to read the session:", err);
        toast.error("No se pudo comprobar tu sesión. Vuelve a iniciar sesión.");
        setSession(null);
      });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // Without a session only SIGNED_OUT is certain: INITIAL_SESSION comes
      // without one too when the session couldn't be read.
      if (s) setUserId(s.user.id);
      else if (event === "SIGNED_OUT") setUserId(null);
    });
    return () => subscription.unsubscribe();
  }, []);

  // Dev-only QA harness: /preview renders components with mock data, no auth.
  // In production app/preview/layout.tsx (a Server Component) replaces this
  // subtree with notFound(), so there is nothing to gate: rendering it lets that
  // 404 reach the server render, which then answers a real HTTP 404 (behind the
  // spinner/login screen below the response would be a 200).
  // /offline is what the service worker shows with no network, when neither reading
  // the session nor signing in can work: its text has to be in the HTML as served.
  if (isOpen) {
    return <>{children}</>;
  }

  if (session === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center text-accent">
        <PixelLoader />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-bg-base px-4">
        <div className="pixel-border-duo flex w-full max-w-sm flex-col items-center gap-8 px-3 py-8">
          <div className="flex flex-col items-center gap-2">
            <h1>
              <GridMindLogo />
            </h1>
            <p className="text-sm text-text-secondary">Tu semana, conquistada.</p>
          </div>
          <button onClick={signInWithGoogle} className="pixel-btn pixel-btn-light">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="shrink-0">
              <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/>
              <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/>
              <path fill="#FBBC05" d="M3.964 10.707A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.707V4.961H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.039l3.007-2.332z"/>
              <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.961L3.964 7.293C4.672 5.163 6.656 3.58 9 3.58z"/>
            </svg>
            Continuar con Google
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
