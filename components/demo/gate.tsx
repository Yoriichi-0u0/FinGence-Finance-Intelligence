'use client';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useDemoProcessing } from './context';
import { DemoModule, isReady, type DemoView } from './modules';
import { primaryButton, Unavailable } from './shared';
import { Waiting } from '@/components/waiting';
import { GettingStarted, useGettingStarted } from '@/components/help/getting-started';
import { TeamLatest } from '@/components/workspace/team-latest';

const TITLES: Record<DemoView, string> = { today: 'Today', transactions: 'Transactions', reconciliation: 'Reconciliation', analytics: 'Analytics', anomalies: 'Anomalies', forecasting: 'Forecasting', reports: 'Reports', 'ai-report': 'AI report', ask: 'Finance Q&A' };

/**
 * Hosted and default local pages: the connected view of the current processing context, or a clear "nothing processed
 * yet" state. Local authenticated modes choose their own workspaces before reaching this gate; where one has no page
 * of this kind, the gate says so.
 */
export function DemoGate({ view }: { view: DemoView }) {
    const { enabled, status, context } = useDemoProcessing(), started = useGettingStarted();
    if (!enabled) return <Unavailable title={`${TITLES[view]} is not part of this local mode`} detail="This server runs one of the local workspaces, which has no such page." action={{ href: '/data', label: 'Open Documents' }} />;
    if (isReady(context)) return <DemoModule key={context.processingId} view={view} context={context} />;
    const quarantined = status === 'ready' && context;
    const idle = status !== 'loading' && status !== 'processing';
    const start = <>
        <header className="mb-6"><p className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-[var(--brand)]">FinGence</p><h1 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.035em] sm:text-[34px]">{TITLES[view]}</h1></header>
        {view === 'today' && idle && !quarantined ? <GettingStarted /> : null}
        <section className="panel-shadow relative overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-8">
            <div aria-hidden="true" className="ledger-grid pointer-events-none absolute inset-0 [mask-image:linear-gradient(120deg,black,transparent_65%)]" />
            <div className="relative">
            {status === 'loading' || status === 'processing' ? <Waiting what={status === 'processing' ? 'Processing your documents' : 'Loading your results'} shape="cards" /> : <>
                <p className="text-[12px] font-semibold text-[var(--brand)]">{quarantined ? 'Nothing to show' : 'Start on Documents'}</p>
                <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] sm:text-2xl">{quarantined ? 'The last documents were quarantined' : 'No documents processed yet'}</h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--muted-strong)]">{quarantined ? 'They did not pass identification or verification, so no figures are shown. Open Documents to see the exact checks.' : 'Process a bank statement and general ledger once on the Documents page. This page then shows the checked results.'}</p>
                {quarantined || (view === 'today' && started.shown) ? null : <ol className="mt-5 grid max-w-3xl gap-2 sm:grid-cols-3">{['Choose a sample or your own files', 'Process them once', 'Every page shows the verified results'].map((step, i) => <li key={step} className="flex items-center gap-3 rounded-xl bg-[var(--surface-subtle)] px-3 py-2.5 text-sm ring-1 ring-inset ring-[var(--border)]"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--brand-soft)] text-xs font-semibold text-[var(--brand)]">{i + 1}</span>{step}</li>)}</ol>}
                <Link href="/data" className={`${primaryButton} mt-6`}>Open Documents to process them<ArrowRight aria-hidden="true" size={16} /></Link>
            </>}
            </div>
        </section>
    </>;
    return view === 'today' && idle && !quarantined ? <TeamLatest otherwise={start} /> : start;
}
