/**
 * The five places of the menu and the pages each one holds, plus the pages in the account menu. The top bar, the phone
 * tabs, the tabs inside a place and the counts all read this list. A page keeps its own address: it moves only when its
 * place is rebuilt as one page.
 */
import type { attentionCounts } from '../demo/attention';

export type Page = { href: string; label: string };
export type Place = { id: 'today' | 'documents' | 'books' | 'outlook' | 'reports'; label: string; pages: Page[] };

export const HISTORY: Page = { href: '/history', label: 'History' };
/** Where a company's papers come in, and what Fin said about them each morning. */
export const INBOX: Page = { href: '/inbox', label: 'Inbox' };
/** What happens in an office, told day by day, for showing what FinGence does with it. */
export const USE_CASES: Page = { href: '/cases', label: 'Use cases' };
export const PLACES: Place[] = [
    { id: 'today', label: 'Today', pages: [{ href: '/', label: 'Today' }] },
    { id: 'documents', label: 'Documents', pages: [{ href: '/data', label: 'Documents' }, INBOX, USE_CASES] },
    { id: 'books', label: 'Books', pages: [{ href: '/reconciliation', label: 'Reconciliation' }, { href: '/transactions', label: 'Transactions' }] },
    { id: 'outlook', label: 'Outlook', pages: [{ href: '/forecasting', label: 'Forecasting' }, { href: '/analytics', label: 'Analytics' }, { href: '/anomalies', label: 'Anomalies' }] },
    { id: 'reports', label: 'Reports', pages: [{ href: '/reports', label: 'Reports' }, HISTORY] },
];

/** Runs are saved, and papers come in, only for people who sign in: without the workspace there is no History, no Inbox and no story from it. */
export const placesFor = (workspace: boolean): Place[] => workspace ? PLACES : PLACES.map(p => ({ ...p, pages: p.pages.filter(x => x !== HISTORY && x !== INBOX && x !== USE_CASES) }));

/** Whether an address is this page or one below it. */
export const isAt = (pathname: string, href: string) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
export const placeOf = (pathname: string): Place | null => PLACES.find(p => p.pages.some(x => isAt(pathname, x.href))) ?? null;

/** Every page of the places in the order the bar and the tabs show them, so a move along it has a direction. */
const ORDER = PLACES.flatMap(p => p.pages.map(x => x.href));
const indexOf = (pathname: string) => ORDER.findIndex(href => isAt(pathname, href));
/**
 * Which way a move between two pages goes: further along the bar is forward, earlier is back. None for the page one is
 * already on, or when either page is outside the places (the account menu's pages), so those do not slide.
 */
export function direction(from: string, to: string): 'nav-forward' | 'nav-back' | undefined {
    const a = indexOf(from), b = indexOf(to);
    if (a < 0 || b < 0 || a === b) return undefined;
    return b > a ? 'nav-forward' : 'nav-back';
}

export const FIN_WORK: Page = { href: '/fin', label: 'What Fin did' };
/** The account menu's pages, Help first, then what Fin did, for whoever is signed in. The last two exist only on a computer whose server enables them. */
export function menuPages({ signedIn, admin, administration, management }: { signedIn?: boolean; admin?: boolean; administration?: boolean; management?: boolean }): Page[] {
    return [
        { href: '/help', label: 'Help' },
        ...(signedIn ? [FIN_WORK] : []),
        ...(admin ? [{ href: '/team', label: 'Team' }, { href: '/operations', label: 'Operations' }, { href: '/log', label: 'Technical log' }] : []),
        ...(administration ? [{ href: '/admin', label: 'Administration' }] : []),
        ...(management ? [{ href: '/management', label: 'Management' }] : []),
    ];
}

/** How many things on a page need a person: the page that settles a record carries its count, once. */
export const needsAt = (href: string, counts: ReturnType<typeof attentionCounts>) =>
    href === '/anomalies' ? counts.anomalies : href === '/reconciliation' ? counts.reconciliation : href === '/data' ? counts.documents + counts.rows : 0;
