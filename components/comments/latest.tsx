'use client';
import { useId } from 'react';
import { useOpenRun } from '@/components/workspace/team-runs';
import { whoDid } from '@/lib/history/team';
import type { LatestComment } from '@/lib/workspace/comments';
import { useLatestComments } from './store';

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuching' });
/** The last things the team said, on Today before a period is open. Nothing while nobody has said anything. */
export function LatestComments({ className = '' }: { className?: string }) { const list = useLatestComments(), { open, busy } = useOpenRun(); return list?.length ? <div className={className}><LatestShown list={list} opening={busy} onOpen={run => void open({ id: run, mine: false, by: null })} /></div> : null; }
export function LatestShown({ list, opening, onOpen }: { list: LatestComment[]; opening: string | null; onOpen: (run: string) => void }) {
    const heading = useId();
    if (!list.length) return null;
    return <section aria-labelledby={heading} data-latest={list.length} className="print:hidden">
        <h2 id={heading} className="text-[20px] font-bold tracking-[-0.01em]">Latest from the team</h2>
        <ul className="mt-3 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)]">{list.map(x => <li key={x.id} className="px-4 py-3 text-[15px] leading-snug sm:px-5">
            <p className="break-words"><b className="font-semibold">{whoDid(x)}</b>{x.normal ? ' says this is normal' : ''}: “{x.said}”</p>
            <p className="mt-0.5 text-[14px] text-[var(--muted)]">{x.run ? <button type="button" className="min-h-11 text-left underline underline-offset-4" disabled={!!opening} onClick={() => onOpen(x.run!)}>{x.title}</button> : x.title} · {when(x.at)}</p>
        </li>)}</ul>
    </section>;
}
