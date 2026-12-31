'use client';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useDemoProcessing } from './context';
import { DemoModule, isReady, type DemoView } from './modules';
import { primaryButton, Unavailable } from './shared';
import { Sign } from '@/components/signs';
import { PageHeader } from '@/components/ui';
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
        <PageHeader title={TITLES[view]} />
        {view === 'today' && idle && !quarantined ? <GettingStarted /> : null}
        <section className="card rounded-3xl p-5 sm:p-8">
            {status === 'loading' || status === 'processing' ? <Waiting what={status === 'processing' ? 'Processing your documents' : 'Loading your results'} shape="cards" /> : <div className="gap-7 sm:flex sm:items-start">
                {/* What is missing is the one thing on the page: its sign, one sentence, and the button that leads to it. */}
                <Sign name={quarantined ? 'aside' : 'papers'} size={88} className="max-sm:float-left max-sm:mr-3.5 max-sm:size-[56px]" />
                <div className="min-w-0">
                <h2 className="text-balance text-[24px] font-semibold leading-tight tracking-[-0.02em] sm:text-[30px]">{quarantined ? 'The last documents were quarantined' : 'No documents processed yet'}</h2>
                <p className="mt-3 max-w-2xl text-[15px] leading-normal text-[var(--muted)] sm:mt-2 sm:text-[16px] sm:leading-relaxed">{quarantined ? 'They did not pass identification or verification, so no figures are shown. Open Documents to see the exact checks.' : 'Process a bank statement and general ledger once on the Documents page. This page then shows the checked results.'}</p>
                {quarantined || (view === 'today' && started.shown) ? null : <ol className="mt-5 grid max-w-3xl gap-2 sm:grid-cols-3">{['Choose a sample or your own files', 'Process them once', 'Every page shows the verified results'].map((step, i) => <li key={step} className="flex items-center gap-3 rounded-xl bg-[var(--surface)] px-3 py-2.5 text-[14px]"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--tone-section)] text-[14px] font-semibold">{i + 1}</span>{step}</li>)}</ol>}
                <Link href="/data" className={`${primaryButton} mt-4 min-h-12 px-4 text-[15px] sm:mt-6 sm:px-5 sm:text-[16px]`}>Open Documents to process them<ArrowRight aria-hidden="true" size={18} /></Link>
                </div>
            </div>}
        </section>
    </>;
    return view === 'today' && idle && !quarantined ? <TeamLatest otherwise={start} /> : start;
}
