/**
 * Speed of this visit: the Core Web Vitals (LCP, INP, CLS) that the browser measured in this tab, kept in memory only.
 * Nothing here is sent, saved or counted as an AI call; the figures clear when the tab reloads or closes.
 * Each figure is filed under the page it was measured on: the browser's navigation URL (Chrome reports one per
 * in-app move), or else the page of the full load.
 */
export type VitalName = 'LCP' | 'INP' | 'CLS';
export type Rating = 'good' | 'needs-improvement' | 'poor';
export type Vital = { value: number; rating: Rating };
export type PageSpeed = { path: string } & Partial<Record<VitalName, Vital>>;
export type MetricLike = { id: string; name: string; value: number; rating: Rating; navigationURL?: string; navigationStartTime?: number };

export const VITALS: readonly VitalName[] = ['LCP', 'INP', 'CLS'];
export const MAX_PAGES = 20;

type Entry = { page: PageSpeed; start: number; seen: number };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: readonly PageSpeed[] = [];
let tick = 0;

const isVital = (name: string): name is VitalName => (VITALS as readonly string[]).includes(name);

/** The path of a URL, without its query or fragment. */
export function pathOf(url: string | undefined, fallback: string): string {
    for (const candidate of [url, fallback]) {
        if (!candidate) continue;
        try { return new URL(candidate, 'http://x').pathname; } catch { /* try the next one */ }
    }
    return '/';
}

export function recordVital(metric: MetricLike, fallbackUrl: string): void {
    if (!isVital(metric.name)) return;
    const path = pathOf(metric.navigationURL, fallbackUrl), start = metric.navigationStartTime ?? 0;
    const current = entries.get(path);
    if (current && start < current.start) return; // a late figure from an earlier visit to this page
    const page: PageSpeed = current && start === current.start ? { ...current.page } : { path };
    page[metric.name] = { value: metric.value, rating: metric.rating };
    entries.set(path, { page, start, seen: current && start === current.start ? current.seen : ++tick });
    // Newest visit first: by when the browser started that navigation, then by arrival for browsers that give no start time.
    const order = [...entries.entries()].sort((a, b) => b[1].start - a[1].start || b[1].seen - a[1].seen);
    if (order.length > MAX_PAGES) entries.delete(order.pop()![0]);
    snapshot = order.map(([, e]) => e.page);
    for (const listener of listeners) listener();
}

export function visitSpeed(): readonly PageSpeed[] { return snapshot; }

const NONE: readonly PageSpeed[] = [];
export function visitSpeedOnServer(): readonly PageSpeed[] { return NONE; }

export function subscribeVisitSpeed(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** As web.dev states the targets: LCP in seconds, INP in milliseconds, CLS without a unit. */
export function formatVital(name: VitalName, value: number): string {
    if (name === 'LCP') return `${(value / 1000).toFixed(1)} s`;
    if (name === 'INP') return `${Math.round(value)} ms`;
    return value.toFixed(2);
}

/** For tests. */
export function resetVisitSpeed(): void {
    entries.clear(); snapshot = []; tick = 0;
}
