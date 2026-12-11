import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The sign-in panel shows finance papers flowing through "AI explains, code checks" into the books. Only papers FinGence
 * reads today move through it; the rest wait on a "coming later" shelf, and the panel claims nothing it cannot do.
 */
const access = readFileSync('components/workspace/access.tsx', 'utf8');
const flow = readFileSync('components/workspace/paper-flow.tsx', 'utf8');
const css = readFileSync('app/globals.css', 'utf8');
const block = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)) + 1);

describe('the sign-in panel', () => {
    it('says what FinGence does for all finance and accounting papers', () => {
        expect(access).toContain('Finance and accounting papers, read by AI and checked by code.');
        expect(access).not.toContain('Bank statements and ledgers, reconciled and explained.');
    });
    it('shows the flow above the headline, on wide screens only, as decoration', () => {
        expect(access).toMatch(/<PaperFlow \/>[\s\S]*<h2/);
        expect(access).toMatch(/hidden max-w-md lg:block[\s\S]*<PaperFlow \/>/);
        expect(flow).toMatch(/aria-hidden="true"/);
    });
});

describe('the papers in the flow', () => {
    const moving = [...flow.matchAll(/\{ label: '([^']+)'/g)].map(m => m[1]);
    const shelf = flow.slice(flow.indexOf('COMING'), flow.indexOf(']', flow.indexOf('COMING')));
    it('move only for papers FinGence reads today: bank statements and ledgers', () => {
        expect(moving.length).toBeGreaterThanOrEqual(2);
        for (const label of moving) expect(label).toMatch(/^(Bank statement|General ledger)\b/);
    });
    it('keep other papers still, on a shelf marked coming later', () => {
        expect(flow).toContain('Coming later');
        for (const paper of ['Supplier invoices', 'Receipts', 'Budgets', 'Staff claims']) expect(shelf).toContain(paper);
        expect(shelf).not.toMatch(/Bank statement|General ledger/);
    });
    it('claim nothing FinGence does not do', () => {
        const words = (access.slice(access.indexOf('POINTS'), access.indexOf('</section>')) + flow).toLowerCase();
        for (const claim of ['payment', 'tax', 'audit', 'certif', 'complian', 'guarantee', '100%', 'posted', 'closes', 'no human'])
            expect(words, claim).not.toContain(claim);
    });
});

describe('the motion', () => {
    it('is plain CSS: no script, timer or animation library in the flow', () => {
        expect(flow).not.toMatch(/'use client'|useEffect|setInterval|requestAnimationFrame|animejs|framer|motion\//);
    });
    it('runs only when the device allows motion, and rests on a still frame otherwise', () => {
        const allowed = css.slice(css.indexOf('/* paper flow */'));
        expect(allowed).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{[\s\S]*\.paper-flow-card[\s\S]*animation:/);
        expect(block('.paper-flow-card {')).not.toContain('animation');
    });
});
