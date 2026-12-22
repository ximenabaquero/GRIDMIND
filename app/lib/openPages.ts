/** The page the service worker shows when a navigation finds no network (OFFLINE_URL in
 *  public/sw.js). */
export const OFFLINE_PATH = "/offline";

/** Pages shown without signing in: the dev-only /preview harness, and the offline page,
 *  which is for exactly the moment when the session can't be checked. */
export function isOpenPage(pathname: string | null | undefined): boolean {
  return !!pathname && (pathname.startsWith("/preview") || pathname === OFFLINE_PATH);
}
