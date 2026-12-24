'use client';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { useDemoProcessing } from '@/components/demo/context';
import { arrival, land, stepOf, type Arrival, type View } from '@/lib/places/arrival';

let asked: Arrival | null = null;
const listeners = new Set<() => void>(), put = (next: Arrival | null) => { asked = next; for (const tell of listeners) tell(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
/** Say this where a period is opened or closed: the person then starts at the top of that page, or at the part its address names. A plain link needs it only when it can lead to the page one is on. */
export const arriveAt = (to: string) => put(arrival(to, location.pathname));

const ACTS = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
export const VIEW: View = {
    scrollTo: to => window.scrollTo(to), find: id => (id ? document.getElementById(id) : document.querySelector<HTMLElement>('main h1')),
    watch: tell => { const seen = new MutationObserver(tell); seen.observe(document.querySelector('main') ?? document.body, { childList: true, subtree: true }); return () => seen.disconnect(); },
    onAct: tell => { for (const act of ACTS) window.addEventListener(act, tell, { passive: true }); return () => { for (const act of ACTS) window.removeEventListener(act, tell); }; },
};
let called: (() => void) | null = null;

/** In the shell, which stays while the pages under it change. It lands once the page and its period are both there, before they are drawn. */
export function Arrive() {
    const pathname = usePathname(), { status } = useDemoProcessing(), to = useSyncExternalStore(subscribe, () => asked, () => null);
    useLayoutEffect(() => {
        if (!to) return;
        const step = stepOf(to, pathname, status !== 'loading' && status !== 'processing');
        if (step === 'wait') return;
        called?.(); called = step === 'land' ? land(to.id, VIEW) : null;
        put(null);
    }, [to, pathname, status]);
    return null;
}
