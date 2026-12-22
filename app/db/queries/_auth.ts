import { supabase } from "@/app/lib/supabase";

export const NO_SESSION_ERROR = "No hay una sesión iniciada. Vuelve a iniciar sesión.";

/** The signed-in user's id, read from the session stored in the browser: no
 *  network round-trip before every query (getUser() made one each time).
 *
 *  Why that is safe: getSession() doesn't ask the auth server to verify the
 *  stored session, so this id could be tampered with on the device. But the id
 *  only narrows queries (user_id = …) and fills user_id on writes; the server
 *  never trusts it. Every request carries the access token, whose signature
 *  the server checks, and RLS only allows rows where user_id = auth.uid(), the
 *  token's user. A forged id reads nothing and fails every write.
 *  getSession() only goes to the network to refresh an expired token. */
export async function getUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const userId = data.session?.user?.id;
  if (!userId) throw new Error(NO_SESSION_ERROR);
  return userId;
}

/** The signed-in user's access token, to call our own API routes: the server
 *  verifies it with Supabase. */
export async function getAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error(NO_SESSION_ERROR);
  return data.session.access_token;
}
