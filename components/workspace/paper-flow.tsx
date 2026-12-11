import { Check } from 'lucide-react';
import { PaperFlow3D } from './paper-flow-3d';

/**
 * The sign-in panel's picture of what FinGence does: papers pass through "AI explains, code checks" and land in the books.
 * Only the papers FinGence reads today move; the numbers are an example month, not anyone's data. Pure CSS in
 * app/globals.css under "paper flow": it moves only when the device allows motion, and otherwise rests on a still frame.
 * Where it can, PaperFlow3D draws the same story in 3D over it (components/workspace/paper-flow-3d.tsx).
 */
const PAPERS = [
    { label: 'Bank statement', figures: 48, turn: 'paper-flow-first' },
    { label: 'General ledger', figures: 126, turn: 'paper-flow-second' },
];
/** Papers on the way: shown still, so nobody reads them as working today. */
const COMING = ['Supplier invoices', 'Receipts', 'Budgets', 'Staff claims'];
const PLACES = ['Books', 'Reports', 'Questions'];

export function PaperFlow() {
    return <div aria-hidden="true" className="paper-flow mb-9 select-none">
        <div className="paper-flow-track">
            <PaperFlow3D papers={PAPERS} />
            <div className="paper-flow-ring"><span className="paper-flow-hoop" /></div>
            <span className="paper-flow-ring-label">AI explains · code checks</span>
            {PAPERS.map(({ label, figures, turn }) => <div key={label} className={`paper-flow-card ${turn}`}>
                <span className="paper-flow-glow" />
                <span className="paper-flow-title">{label}</span>
                <span className="paper-flow-lines"><i /><i /><i /></span>
                <span className="paper-flow-done"><Check size={12} strokeWidth={3} className="shrink-0" />{figures} figures checked</span>
            </div>)}
            <ul className="paper-flow-places">{PLACES.map(place => <li key={place}><span className="paper-flow-mark" />{place}</li>)}</ul>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] leading-4">
            <span className="mr-1 font-semibold text-[var(--rail-muted)]">Coming later</span>
            {COMING.map(paper => <span key={paper} className="rounded-md border border-dashed border-white/20 px-2 py-0.5 text-[var(--rail-muted)]">{paper}</span>)}
        </div>
    </div>;
}
