/**
 * Where a person lands when a period is opened or closed: at the top of the page it leads to, or at the part its link names,
 * at once and with the heading in focus. Next moves the scroll only when the page itself changes, so a period opened on the
 * page one is on already kept the place of the button that opened it. Pure, apart from what `View` is asked to do.
 */
export type Arrival = { path: string; /** The part of the page it leads to, or null for its top. */ id: string | null; /** The page it was asked for on. */ from: string };
export function arrival(to: string, from: string): Arrival { const u = new URL(to, 'http://fingence.invalid'); return { path: u.pathname, id: u.hash.slice(1) || null, from }; }

/** `ready`: the period on screen is the new one, not one that is still being read. */
export function stepOf(a: Arrival, pathname: string, ready: boolean): 'wait' | 'land' | 'drop' {
    if (pathname === a.path) return ready ? 'land' : 'wait';
    return pathname === a.from ? 'wait' : 'drop';
}

/** What landing needs of the browser. `watch` tells when the page changed, `onAct` when the person did something; both give back the way to stop. */
export type View = { scrollTo: (to: ScrollToOptions) => void; find: (id: string | null) => HTMLElement | null; watch: (tell: () => void) => () => void; onAct: (tell: () => void) => () => void };

/** Lands now, or as soon as the headline or the part is there; not once the person has gone on by themselves. Gives back the way to call it off. */
export function land(id: string | null, view: View): () => void {
    const place = () => {
        const part = view.find(id);
        if (!part) return false;
        if (id) part.scrollIntoView({ block: 'start', behavior: 'instant' });
        // A screen reader reads on from what has the focus, so that is a heading, not a whole part. Nobody can operate it, so it is
        // no stop for the Tab key and has no ring: both only while it has the focus.
        const heading = id && !part.matches('h1, h2, h3') ? part.querySelector<HTMLElement>('h1, h2, h3') ?? part : part;
        if (!heading.hasAttribute('tabindex')) {
            heading.setAttribute('tabindex', '-1'); heading.style.outline = 'none';
            heading.addEventListener('blur', () => { heading.removeAttribute('tabindex'); heading.style.outline = ''; }, { once: true });
        }
        heading.focus({ preventScroll: true });
        return true;
    };
    if (!id) view.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (place()) return () => undefined;
    const stop = () => { unwatch(); quiet(); }, unwatch = view.watch(() => { if (place()) stop(); }), quiet = view.onAct(stop);
    return stop;
}

/**
 * For an address that names a part of a page that gets its parts later. By then the browser may have moved the page to a part
 * that is gone, so where it stands says nothing: only what the person did since does, and then they stay where they are. Once for a page.
 */
export function landLater(view: View): { land: (id: string) => void; stop: () => void } {
    let over = false;
    const stop = view.onAct(() => { over = true; });
    return { stop, land: id => { stop(); if (!over && view.find(id)) land(id, view); over = true; } };
}
