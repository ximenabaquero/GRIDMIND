import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";

// Who sent a request to one of the app's own routes: the user of the Supabase session in its
// Authorization header. The routes that spend what whoever runs the app pays for (the Anthropic
// key, the bucket of the files) start here.

export const NO_SESSION_ERROR = "Tu sesión no es válida. Vuelve a iniciar sesión.";
export const SESSION_CHECK_ERROR = "No se pudo comprobar tu sesión. Inténtalo de nuevo.";

export interface Caller {
  id: string;
  /** In lower case; null when the account has none that was confirmed. */
  email: string | null;
}

export type CallerResult = { ok: true; caller: Caller } | { ok: false; status: 401 | 503; error: string };

/** The signed-in user who sent the request. `tag` starts the lines this writes to the server
 *  log ("[order-day]"), which never have the token. */
export async function readCaller(request: Request, tag: string): Promise<CallerResult> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return { ok: false, status: 401, error: NO_SESSION_ERROR };
  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (data.user) {
      const confirmed = data.user.email_confirmed_at ? data.user.email : undefined;
      return { ok: true, caller: { id: data.user.id, email: confirmed?.trim().toLowerCase() || null } };
    }
    // Supabase couldn't be reached, or failed: the session may well be valid, so signing in again wouldn't help.
    const status = error?.status ?? 0;
    if (isAuthRetryableFetchError(error) || status === 429 || status >= 500) {
      console.error(`${tag} Supabase didn't answer the session check:`, error?.message);
      return { ok: false, status: 503, error: SESSION_CHECK_ERROR };
    }
    return { ok: false, status: 401, error: NO_SESSION_ERROR };
  } catch (err) {
    console.error(`${tag} The session check failed:`, err);
    return { ok: false, status: 503, error: SESSION_CHECK_ERROR };
  }
}

/** The accounts a variable like S3_ALLOWED_EMAILS names: emails separated by commas, or "*"
 *  for every account. */
export function accountsIn(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/** Whether the list names this caller: by its confirmed email, or as everybody with "*". */
export function isListed(allowed: string[], caller: Caller): boolean {
  return allowed.includes("*") || (caller.email !== null && allowed.includes(caller.email));
}
