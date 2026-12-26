/** The pages for someone who is not signed in yet: open to anyone, on their own without the menu, and never sent on to sign in. */
export const AUTH_PAGES: readonly string[] = ['/sign-in', '/join', '/reset-password'];

let shown = false;
/**
 * Whether this tab showed the app and is now on one of these pages: the session ended while it was open. Pages kept from then
 * still say "sign in", and an opened period is still in the tab, so the page has to load anew. Asked on every move.
 */
export function startsAfresh(pathname: string): boolean {
    if (!AUTH_PAGES.includes(pathname)) { shown = true; return false; }
    return shown;
}
