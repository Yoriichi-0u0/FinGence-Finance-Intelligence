/**
 * The five places of the menu and the pages each one holds, plus the pages in the account menu. The top bar, the phone
 * tabs, the tabs inside a place and the counts all read this list. A page keeps its own address: it moves only when its
 * place is rebuilt as one page.
 */
import type { attentionCounts } from '../demo/attention';

export type Page = { href: string; label: string };
export type Place = { id: 'today' | 'documents' | 'books' | 'outlook' | 'reports'; label: string; pages: Page[] };

export const HISTORY: Page = { href: '/history', label: 'History' };
export const PLACES: Place[] = [
    { id: 'today', label: 'Today', pages: [{ href: '/', label: 'Today' }] },
    { id: 'documents', label: 'Documents', pages: [{ href: '/data', label: 'Documents' }] },
    { id: 'books', label: 'Books', pages: [{ href: '/reconciliation', label: 'Reconciliation' }, { href: '/transactions', label: 'Transactions' }] },
    { id: 'outlook', label: 'Outlook', pages: [{ href: '/forecasting', label: 'Forecasting' }, { href: '/analytics', label: 'Analytics' }, { href: '/anomalies', label: 'Anomalies' }] },
    { id: 'reports', label: 'Reports', pages: [{ href: '/reports', label: 'Reports' }, HISTORY] },
];

/** Runs are saved only for people who sign in, so without the workspace there is no History. */
export const placesFor = (workspace: boolean): Place[] => workspace ? PLACES : PLACES.map(p => ({ ...p, pages: p.pages.filter(x => x !== HISTORY) }));

/** Whether an address is this page or one below it. */
export const isAt = (pathname: string, href: string) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
export const placeOf = (pathname: string): Place | null => PLACES.find(p => p.pages.some(x => isAt(pathname, x.href))) ?? null;

/** The account menu's pages. The last two exist only on a computer whose server enables them. */
export function menuPages({ workspace, admin, administration, management }: { workspace?: boolean; admin?: boolean; administration?: boolean; management?: boolean }): Page[] {
    return [
        ...(admin ? [{ href: '/team', label: 'Team' }, { href: '/operations', label: 'Operations' }, { href: '/log', label: 'Technical log' }] : []),
        ...(workspace ? [{ href: '/uat', label: 'Testing checklist' }] : []),
        ...(administration ? [{ href: '/admin', label: 'Administration' }] : []),
        ...(management ? [{ href: '/management', label: 'Management' }] : []),
    ];
}

/** How many things on a page need a person: the page that settles a record carries its count, once. */
export const needsAt = (href: string, counts: ReturnType<typeof attentionCounts>) =>
    href === '/anomalies' ? counts.anomalies : href === '/reconciliation' ? counts.reconciliation : href === '/data' ? counts.documents : 0;
