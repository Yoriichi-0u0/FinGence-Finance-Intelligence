import { FinFlow } from './fin-flow';

/**
 * The sign-in panel's backdrop: Fin eats the finance papers FinGence reads today, the AI reads each one, code checks its
 * figures, and they go on to the books, reports and questions. It sits behind the panel's words on wide screens. The
 * numbers are an example month, not anyone's data. The motion lives in fin-flow.tsx; this part is plain markup.
 */
const PAPERS = [
    { label: 'Bank statement', figures: 48 },
    { label: 'General ledger', figures: 126 },
];
/** Papers on the way: shown still beside the words, never fed to Fin, so nobody reads them as working today. */
const COMING = ['Supplier invoices', 'Receipts', 'Budgets', 'Staff claims'];

export function PaperFlow() {
    return <div aria-hidden="true" className="paper-flow pointer-events-none hidden absolute inset-0 overflow-hidden select-none lg:block">
        <FinFlow papers={PAPERS} />
    </div>;
}

export function ComingLater() {
    return <div className="relative flex max-w-[60%] flex-wrap items-center gap-1.5 text-[14px] leading-5">
        <span className="mr-1 font-semibold text-[var(--muted)]">Coming later</span>
        {COMING.map(paper => <span key={paper} className="border-2 border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[var(--muted)]">{paper}</span>)}
    </div>;
}
