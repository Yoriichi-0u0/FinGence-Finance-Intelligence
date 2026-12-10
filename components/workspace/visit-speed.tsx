'use client';
import { useSyncExternalStore } from 'react';
import { CircleAlert, CircleCheck, CircleX } from 'lucide-react';
import { Panel } from '@/components/ui';
import { Table } from '@/components/demo/shared';
import { formatVital, subscribeVisitSpeed, visitSpeed, visitSpeedOnServer, VITALS, type Vital, type VitalName } from '@/lib/web-vitals/visit';

const COLUMNS: Record<VitalName, string> = { LCP: 'Loading (LCP)', INP: 'Response (INP)', CLS: 'Stability (CLS)' };
const RATING = {
    good: { label: 'good', icon: CircleCheck, className: 'text-[var(--good)]' },
    'needs-improvement': { label: 'needs work', icon: CircleAlert, className: 'text-[var(--warn)]' },
    poor: { label: 'poor', icon: CircleX, className: 'text-[var(--bad)]' },
} as const;

function Figure({ name, vital }: { name: VitalName; vital?: Vital }) {
    if (!vital) return <span className="text-[var(--muted)]">Not yet</span>;
    const r = RATING[vital.rating], Icon = r.icon;
    return <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <Icon aria-hidden="true" size={14} className={r.className} />
        <span className="tabular-nums">{formatVital(name, vital.value)}</span>
        <span className="text-xs text-[var(--muted-strong)]">{r.label}</span>
    </span>;
}

/**
 * Speed of this visit, for Admins on the Technical log: the Core Web Vitals this browser tab measured, per page.
 * Held in memory only (lib/web-vitals/visit.ts), apart from the log's own records, tiles and CSV.
 */
export function VisitSpeed() {
    const pages = useSyncExternalStore(subscribeVisitSpeed, visitSpeed, visitSpeedOnServer);
    return <Panel className="mt-5" title="Speed of this visit" eyebrow="This browser tab">
        {pages.length
            ? <Table caption="Speed of each page in this visit" columns={['Page', ...VITALS.map(v => COLUMNS[v])]}
                rows={pages.map(p => [<code key="path" className="break-all text-[13px]">{p.path}</code>, ...VITALS.map(v => <Figure key={v} name={v} vital={p[v]} />)])} />
            : <p className="p-4 text-sm text-[var(--muted-strong)] sm:p-5">No figures yet. Open a few places, then come back here.</p>}
        <p className="border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted)] sm:px-5">
            Measured by this browser while you use FinGence, and not sent or saved anywhere: the figures clear when the tab reloads or closes.
            A figure appears once the browser settles it: loading after your first click or key on a page, response and stability when you leave it.
            Good is under 2.5 s, 200 ms and 0.1.
        </p>
    </Panel>;
}
