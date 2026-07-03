import { supabase } from "@/app/lib/supabase";

/** Returns the current authenticated user's id.
 *  Falls back to the active session before failing, and throws a clear,
 *  user-facing error when no user can be resolved. */
export async function getUserId(): Promise<string> {
  const { data } = await supabase.auth.getUser();
  if (!data?.user) {
    const session = await supabase.auth.getSession();
    if (session?.data?.session?.user) {
      return session.data.session.user.id;
    }
    throw new Error("No authenticated user found. Please sign in again.");
  }
  return data.user.id;
}
