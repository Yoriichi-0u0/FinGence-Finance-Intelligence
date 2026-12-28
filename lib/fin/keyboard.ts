/** What a browser says about the part of the page that is seen (`window.visualViewport`). */
type Seen = { height: number; offsetTop: number; scale: number };
/** Safari's bars come and go within this. A keyboard takes much more. */
const BARS = 120;
/**
 * The room above a phone's on-screen keyboard, or null while there is none. The keyboard lies over the page without making it smaller, and
 * Safari moves the page up to show what is typed, so a panel that covers the screen has to be told where it can still be seen.
 * `whole`: the page's `clientHeight`. Safari's `innerHeight` gets smaller with the keyboard, so it cannot tell.
 */
export function roomAbove(seen: Seen | null | undefined, whole: number): { top: number; height: number } | null {
    if (!seen || Math.abs(seen.scale - 1) > 0.01 || whole - seen.height < BARS) return null;
    return { top: Math.round(seen.offsetTop), height: Math.round(seen.height) };
}
