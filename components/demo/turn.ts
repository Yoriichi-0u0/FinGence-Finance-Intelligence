'use client';
import { useEffect, useRef, useState } from 'react';

/** How long a page that has just turned takes no tap: one meant for what was there before must not hit what is there now. */
const SETTLE_MS = 400;

type Told = Event & { pointerType?: string; buttons?: number; touches?: ArrayLike<unknown> };
/** Whether a finger or a mouse button is down anywhere on the page. */
export function pressOn(on: EventTarget): { down: () => boolean; stop: () => void } {
    let down = false;
    const to = (is: boolean) => () => { down = is; }, fingers = (e: Told) => { down = (e.touches?.length ?? 0) > 0; };
    const told: [string, (e: Told) => void][] = [
        ['pointerdown', to(true)], ['pointerup', to(false)],
        // A finger that begins to scroll ends its pointer and is still on the page: only the touch events say when it leaves.
        ['pointercancel', e => { if (e.pointerType !== 'touch') down = false; }], ['touchstart', fingers], ['touchend', fingers], ['touchcancel', fingers],
        // After a menu or another app, the browser may never say that the button came up.
        ['pointermove', e => { if (e.pointerType === 'mouse' && e.buttons === 0) down = false; }], ['blur', to(false)],
    ];
    for (const [type, f] of told) on.addEventListener(type, f, { passive: true });
    return { down: () => down, stop: () => { for (const [type, f] of told) on.removeEventListener(type, f); } };
}

/**
 * A page that shows a run while it is processed and then turns to its result. It turns only while no finger or mouse button is
 * down, so nothing moves under a person's hand. `turned` is told then, once for each run that ended here.
 */
export function useTurn(processing: boolean, done: boolean, turned: () => void): { running: boolean; settling: boolean } {
    const [running, setRunning] = useState(processing), [settling, setSettling] = useState(false), press = useRef<ReturnType<typeof pressOn> | null>(null), tell = useRef(turned);
    // The state follows while drawing, so a page never shows the result of one run around the steps of the next.
    if (processing && !running) setRunning(true);
    if (running && !processing && !done) setRunning(false);
    useEffect(() => { tell.current = turned; });
    useEffect(() => { const on = press.current = pressOn(window); return on.stop; }, []);
    useEffect(() => {
        if (!running || !done) return;
        let timer: ReturnType<typeof setTimeout>;
        const turn = () => { if (press.current?.down()) { timer = setTimeout(turn, 60); return; } setRunning(false); setSettling(true); tell.current(); };
        timer = setTimeout(turn, 0);
        return () => clearTimeout(timer);
    }, [running, done]);
    useEffect(() => { if (!settling) return; const timer = setTimeout(() => setSettling(false), SETTLE_MS); return () => clearTimeout(timer); }, [settling]);
    return { running, settling };
}
