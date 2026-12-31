'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { VIEW } from '@/components/arrive';
import { SignTile, type SignName } from '@/components/signs';
import { landLater } from '@/lib/places/arrival';

/**
 * A part of a page that waits behind one line: its title, and what a person would open it for (a count, a total, a verdict).
 * Never for something that needs a person. On paper every fold is open (`PrintFolds`), so a printed page is complete.
 */
export function Fold({ title, sign, say, about, children, id, heading: Heading = 'h2', className = '' }: { title: ReactNode; /** What kind of thing it is, before its title. */ sign?: SignName; say?: ReactNode; /** What the part covers, above it once it is open. */ about?: ReactNode; children: ReactNode; id?: string; heading?: 'h2' | 'h3'; className?: string }) {
    return <details id={id} data-fold="" className={`min-w-0 scroll-mt-20 overflow-hidden rounded-2xl card ${className}`}>
        <summary className="grid min-h-14 cursor-pointer grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 gap-y-0.5 px-4 py-2.5 hover:bg-[var(--surface-subtle)] sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-x-6 sm:px-6 sm:py-3">
            <Heading className={`min-w-0 text-[17px] font-bold leading-snug tracking-[-0.015em] ${sign ? 'flex items-center gap-3' : ''}`}>{sign ? <><SignTile name={sign} small /><span className="min-w-0">{title}</span></> : title}</Heading>{' '}
            {say ? <span className={`min-w-0 text-[14px] leading-snug text-[var(--muted)] tabular-nums max-sm:row-start-2 ${sign ? 'max-sm:pl-12' : ''} sm:text-right`}>{say}</span> : null}
            <ChevronRight aria-hidden="true" size={18} className="disclosure-chevron col-start-2 row-start-1 max-sm:row-end-[span_2] sm:col-start-3 text-[var(--muted)] transition-transform print:hidden" />
        </summary>
        <div className="border-t border-[var(--border)]">{about ? <p className="px-4 pt-3.5 text-note font-semibold text-[var(--brand)] sm:px-5">{about}</p> : null}{children}</div>
    </details>;
}

/** A long list inside a section that keeps its heading and its verdict in sight. The words on the line leave on paper, where the list is open. */
export function More({ show, children }: { show: string; children: ReactNode }) {
    return <details data-fold="" className="mt-1">
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-semibold text-[var(--brand-ink)] underline-offset-4 hover:underline print:hidden"><ChevronRight aria-hidden="true" size={15} className="disclosure-chevron transition-transform" />{show}</summary>
        {children}
    </details>;
}

/** Opens every closed fold and gives back the way to close those again. */
export function openFolds(root: ParentNode): () => void {
    const closed = [...root.querySelectorAll<HTMLDetailsElement>('details[data-fold]:not([open])')];
    for (const d of closed) d.open = true;
    return () => { for (const d of closed) d.open = false; };
}
/** Paper cannot be opened, so while the browser prints, every fold is. */
export function PrintFolds() {
    useEffect(() => {
        let close: (() => void) | null = null;
        const before = () => { close?.(); close = openFolds(document); }, after = () => { close?.(); close = null; };
        window.addEventListener('beforeprint', before); window.addEventListener('afterprint', after);
        return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
    }, []);
    return null;
}

/** The part of the page one is on that a link names, or null when it leads elsewhere. */
export function partOf(to: string, here: string): string | null { const a = new URL(to), b = new URL(here); return a.origin === b.origin && a.pathname === b.pathname && a.hash.length > 1 ? a.hash.slice(1) : null; }

/** A link to a part of the page that waits behind its line opens it, also the second time it is tapped. `shown` turns true when the page gets its parts, so an address that names one leads there then too. */
export function useOpenedByLink(shown = true) {
    const before = useRef(shown), later = useRef<ReturnType<typeof landLater> | null>(null);
    useEffect(() => { if (before.current) return; const mine = later.current = landLater(VIEW); return mine.stop; }, []);
    useEffect(() => {
        const open = (to: string) => { const id = partOf(to, location.href), part = id ? document.getElementById(id) : null, fold = part?.matches('details[data-fold]') ? part as HTMLDetailsElement : part?.querySelector<HTMLDetailsElement>('details[data-fold]'); if (fold) fold.open = true; };
        const tapped = (e: MouseEvent) => { const to = (e.target as Element).closest?.<HTMLAnchorElement>('a[href*="#"]')?.href; if (to) open(to); }, moved = () => open(location.href);
        moved();
        // The browser looked for the part when the page loaded, before this one was there.
        if (shown && !before.current && location.hash) later.current?.land(location.hash.slice(1));
        before.current = shown;
        document.addEventListener('click', tapped); window.addEventListener('hashchange', moved);
        return () => { document.removeEventListener('click', tapped); window.removeEventListener('hashchange', moved); };
    }, [shown]);
}
