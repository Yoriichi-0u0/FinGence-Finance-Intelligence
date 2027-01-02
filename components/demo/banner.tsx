'use client';
import { usePathname } from 'next/navigation';
import { History, TriangleAlert } from 'lucide-react';
import { arriveAt } from '@/components/arrive';
import { useDemoProcessing } from './context';
import { useWorkspace } from '@/components/workspace/context';
import { whoDid } from '@/lib/history/team';

const chip = 'inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset';
const TONE = {
    brand: 'bg-[var(--brand-soft)] text-[var(--brand-ink)] ring-[var(--brand-line)]',
    warn: 'bg-[var(--warn-soft)] text-[var(--warn-ink)] ring-[var(--warn-line)]',
} as const;

/**
 * What a person has to know above every page, and nothing else: the saved run that is open, with the way out of it, and that the last documents
 * were set aside. That this is a public demo stands where files are chosen, and how a run was made behind "Processing details".
 */
export function DemoBanner() {
    const { status, context, savedRun, clear } = useDemoProcessing(), pathname = usePathname(), { session, enabled: workspace, loading } = useWorkspace();
    /** The button goes with the run it closes, so the person starts again at the top of the page. */
    const close = () => { clear(); arriveAt(pathname); };
    // Signed-in workspace still loading its session: show nothing rather than a moment of something else.
    if (pathname === '/management' || (workspace && loading && !session)) return null;
    const saved = savedRun && context ? <span className={`${chip} ${TONE.brand} font-semibold`}><History aria-hidden="true" size={13} />Saved run · {new Date(savedRun.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{savedRun.by ? ` · ${whoDid({ by: savedRun.by, mine: false })}` : ''}
        <button type="button" onClick={close} className="touch-target ml-1 underline underline-offset-2" aria-label="Close the saved run">Close</button></span> : null;
    const setAside = status === 'ready' && context && !context.scope ? <span className={`${chip} ${TONE.warn}`}><TriangleAlert aria-hidden="true" size={13} />Last documents set aside</span> : null;
    return saved || setAside ? <aside aria-label="Processing status" className="mb-3 flex flex-wrap items-center gap-1.5 sm:mb-5 print:hidden">{saved}{setAside}</aside> : null;
}
