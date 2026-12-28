'use client';
import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { useOpenRun } from '@/components/workspace/team-runs';
import type { LatestComment } from '@/lib/workspace/comments';
import { Said } from './comments';
import { useLatestComments } from './store';

/** As many as are read in passing, two of them on a phone. The rest stand beside their payments. */
const SHOWN = 3;
/** The last things the team said, on Today before a period is open. Nothing while nobody has said anything. */
export function LatestComments({ className = '' }: { className?: string }) { const list = useLatestComments(), { open, busy } = useOpenRun(); return list?.length ? <div className={className}><LatestShown list={list} opening={busy} onOpen={run => void open({ id: run, mine: false, by: null })} /></div> : null; }
export function LatestShown({ list: all, opening, onOpen }: { list: LatestComment[]; opening: string | null; onOpen: (run: string) => void }) {
    const heading = useId(), list = all.slice(0, SHOWN);
    if (!list.length) return null;
    return <section aria-labelledby={heading} data-latest={list.length} className="@container print:hidden">
        <h2 id={heading} className="text-[20px] font-bold tracking-[-0.01em]">Latest from the team</h2>
        <ul className="mt-2.5 grid grid-cols-1 gap-x-8 border-t border-[var(--border)] @[56rem]:grid-cols-3">{list.map((x, i) => { const inside = <><span className="min-w-0 flex-1">
            <span className="line-clamp-2 break-words text-pretty text-[16px] text-[var(--ink)]">“{x.said}”</span>
            <span className="mt-1 block text-[14px] text-[var(--muted)]"><Said x={x} /></span>
            <span className="mt-0.5 block truncate text-[14px] text-[var(--muted)]">{x.title}</span>
        </span>{x.run ? <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-[var(--muted)]" /> : null}</>, look = 'flex w-full items-center gap-3 py-3 text-left leading-snug'; return <li key={x.id} className={`min-w-0 border-b border-[var(--border)] @[56rem]:border-b-0 ${i > 1 ? '@max-[56rem]:hidden' : ''}`}>
            {x.run ? <button type="button" className={`${look} hover:bg-[var(--surface-subtle)] disabled:opacity-60`} disabled={!!opening} onClick={() => onOpen(x.run!)}><span className="sr-only">Open the period: </span>{inside}</button> : <p className={look}>{inside}</p>}
        </li>; })}</ul>
    </section>;
}
