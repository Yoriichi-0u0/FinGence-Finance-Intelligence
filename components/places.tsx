'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpenText, FileBarChart, Files, House, TrendingUp } from 'lucide-react';
import { arriveAt } from '@/components/arrive';
import type { attentionCounts } from '@/lib/demo/attention';
import { periodName } from '@/lib/today';
import { direction, HISTORY, INBOX, USE_CASES, isAt, needsAt, placeOf, placesFor, type Place } from '@/lib/places';

/**
 * The server makes every page anew, because the security policy needs a fresh nonce, and Next.js does not fetch such a page ahead
 * by itself: each tap would wait for the server. These pages hold no one's data, so their links ask for it. History, the
 * Inbox and the use cases check the person's role on the server each time, so they are asked for only by the tap.
 */
const ahead = (href: string) => [HISTORY, INBOX, USE_CASES].some(p => p.href === href) ? undefined : true;
type Counts = ReturnType<typeof attentionCounts>;
type Props = { workspace: boolean; counts: Counts };
const ICON: Record<Place['id'], typeof House> = { today: House, documents: Files, books: BookOpenText, outlook: TrendingUp, reports: FileBarChart };
/** The slide a link asks for: forward or back along the places, or none (app-shell's page transition reads it). */
const turn = (from: string, to: string) => { const d = direction(from, to); return d ? [d] : undefined; };

/** How many things need a person, in the same yellow as the things themselves. */
function Needs({ hrefs, counts, className = '' }: { hrefs: string[]; counts: Counts; className?: string }) {
    const count = hrefs.reduce((n, href) => n + needsAt(href, counts), 0);
    if (!count) return null;
    return <>
        <span aria-hidden="true" className={`grid h-5 min-w-5 place-items-center rounded-full px-1 bg-[var(--need)] text-[11px] font-bold tabular-nums text-[var(--on-need)] ring-[1.5px] ring-[var(--need-edge)] ${className}`}>{count > 99 ? '99+' : count}</span>
        <span className="sr-only">, {count} need{count === 1 ? 's' : ''} you</span>
    </>;
}

/** Each place as a link to its first page, which is "page" when a person is on it and "true" on the place's other pages. */
function usePlaces({ workspace, counts }: Props) {
    const pathname = usePathname(), here = placeOf(pathname)?.id;
    return placesFor(workspace).map(p => ({
        id: p.id, label: p.label, href: p.pages[0].href, turn: turn(pathname, p.pages[0].href), current: here !== p.id ? undefined : isAt(pathname, p.pages[0].href) ? 'page' as const : 'true' as const,
        needs: (className?: string) => <Needs hrefs={p.pages.map(x => x.href)} counts={counts} className={className} />,
    }));
}

/** Whose figures the pages show, and for when. Where runs are saved it leads to the others. */
export function Company({ scope, runs }: { scope: { businessName: string; months: string[]; currency: string } | null; runs: boolean }) {
    if (!scope) return null;
    const words = <><span className="block truncate text-sm font-medium text-[var(--ink)]">{scope.businessName}</span><span className="block truncate text-[13px] text-[var(--muted)]">{periodName(scope.months)}, {scope.currency}</span></>;
    const box = 'flex min-h-11 min-w-0 max-w-80 flex-col justify-center rounded-xl px-2 leading-[1.3] sm:px-3';
    return runs ? <Link href="/history" title="Open another run" onNavigate={() => arriveAt('/history')} className={`${box} hover:bg-[var(--surface-subtle)]`}>{words}<span className="sr-only">. Open another run</span></Link> : <div className={box}>{words}</div>;
}

/** The five places in the top bar. */
export function PlaceNav(props: Props) {
    const places = usePlaces(props);
    return <nav aria-label="Places" className="dyed hidden lg:block"><ul className="flex gap-0.5">
        {places.map(p => <li key={p.id}><Link href={p.href} prefetch={ahead(p.href)} transitionTypes={p.turn} aria-current={p.current} className={`relative flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-[15px] font-semibold transition-colors xl:px-3.5 ${p.current ? 'here bg-[var(--brand-solid)] text-[var(--on-brand)]' : 'hover:bg-[var(--surface-subtle)]'}`}>{p.label}{p.needs()}</Link></li>)}
    </ul></nav>;
}

/** The same five along the bottom of a phone. */
export function PhoneTabs(props: Props) {
    const places = usePlaces(props);
    return <nav aria-label="Places" style={{ viewTransitionName: 'phone-tabs' }} className="fixed inset-x-0 bottom-0 z-40 border-t-[1.5px] border-[var(--border-strong)] bg-[var(--tone-section)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden print:hidden"><ul className="mx-auto grid max-w-xl grid-cols-5">
        {places.map(p => {
            const Icon = ICON[p.id];
            return <li key={p.id}><Link href={p.href} prefetch={ahead(p.href)} transitionTypes={p.turn} aria-current={p.current} className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] min-[360px]:text-xs ${p.current ? 'here font-semibold text-[var(--ink)]' : 'font-medium text-[var(--muted)]'}`}>
                <span aria-hidden="true" className={`grid h-7 w-13 place-items-center rounded-full ${p.current ? 'dyed bg-[var(--place)]' : ''}`}><Icon size={21} strokeWidth={p.current ? 2.3 : 1.8} /></span>
                <span className="relative">{p.label}{p.needs('absolute -top-[32px] left-1/2 ml-2.5')}</span>
            </Link></li>;
        })}
    </ul></nav>;
}

/** The pages of the place a person is in. Each keeps its own address until its place is rebuilt as one page. */
export function PlaceTabs({ workspace, counts }: Props) {
    // A story needs the height for itself where it is shown to others: there "All use cases" leads back, and the top bar still marks Documents.
    const pathname = usePathname(), story = pathname.startsWith(`${USE_CASES.href}/`), place = placesFor(workspace).find(p => p.id === placeOf(pathname)?.id);
    if (!place || place.pages.length < 2) return null;
    return <nav aria-label={place.label} className={`-mx-2 mb-4 min-[360px]:-mx-3 print:hidden ${story ? 'lg:hidden' : ''}`}><ul className="flex gap-0.5">
        {place.pages.map(p => {
            const current = isAt(pathname, p.href);
            return <li key={p.href}><Link href={p.href} prefetch={ahead(p.href)} transitionTypes={turn(pathname, p.href)} aria-current={current ? 'page' : undefined} className={`relative flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold transition-colors min-[360px]:px-3 ${current ? 'here bg-[var(--surface-subtle)] shadow-[inset_0_0_0_1.5px_var(--border-strong)]' : 'hover:bg-[var(--surface-subtle)]'}`}>{p.label}<Needs hrefs={[p.href]} counts={counts} /></Link></li>;
        })}
    </ul></nav>;
}
