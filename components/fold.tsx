'use client';
import { useEffect, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

/**
 * A part of a page that waits behind one line: its title, and what a person would open it for (a count, a total, a verdict).
 * Never for something that needs a person. On paper every fold is open (`PrintFolds`), so a printed page is complete.
 */
export function Fold({ title, say, about, children, id, heading: Heading = 'h2', className = '' }: { title: ReactNode; say?: ReactNode; /** What the part covers, above it once it is open. */ about?: ReactNode; children: ReactNode; id?: string; heading?: 'h2' | 'h3'; className?: string }) {
    return <details id={id} data-fold="" className={`min-w-0 scroll-mt-20 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] ${className}`}>
        <summary className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3 hover:bg-[var(--surface-subtle)] sm:px-5">
            <span className="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-0.5 sm:flex-row sm:items-baseline sm:justify-between">
                <Heading className="text-[17px] font-bold leading-snug tracking-[-0.015em]">{title}</Heading>{' '}
                {say ? <span className="text-[14px] leading-snug text-[var(--muted)] tabular-nums sm:text-right">{say}</span> : null}
            </span>
            <ChevronRight aria-hidden="true" size={18} className="disclosure-chevron shrink-0 text-[var(--muted)] transition-transform print:hidden" />
        </summary>
        <div className="border-t border-[var(--border)]">{about ? <p className="px-4 pt-3.5 text-[13px] font-semibold text-[var(--brand)] sm:px-5">{about}</p> : null}{children}</div>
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
