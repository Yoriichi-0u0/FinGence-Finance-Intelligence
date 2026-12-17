import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Behind the sign-in panel's words, Fin eats finance papers: the AI reads each one, code checks its figures, and only
 * then is Fin pleased and the paper's figures go on to the books, reports and questions. Only papers FinGence reads today
 * are fed to it; the rest wait on a "coming later" shelf, and the panel claims nothing it cannot do.
 */
const access = readFileSync('components/workspace/access.tsx', 'utf8');
const flow = readFileSync('components/workspace/paper-flow.tsx', 'utf8');
const scene = readFileSync('components/workspace/fin-flow.tsx', 'utf8');

describe('the sign-in panel', () => {
    it('says what FinGence does for all finance and accounting papers', () => {
        expect(access).toContain('Finance and accounting papers, read by AI and checked by code.');
        expect(access).not.toContain('Bank statements and ledgers, reconciled and explained.');
    });
    it('draws the picture behind the whole brand side, with the words in front', () => {
        expect(access).toMatch(/<section[^>]*>\s*<PaperFlow \/>/);
        expect(flow).toMatch(/className="[^"]*\bhidden\b[^"]*\babsolute inset-0\b[^"]*\blg:block\b/);
        expect(flow).toMatch(/aria-hidden="true"/);
    });
    it('shows the coming-later shelf with the words, not as part of the picture', () => {
        expect(access).toMatch(/<ComingLater \/>/);
    });
});

describe('the papers', () => {
    const moving = [...flow.matchAll(/\{ label: '([^']+)'/g)].map(m => m[1]);
    const shelf = flow.slice(flow.indexOf('COMING'), flow.indexOf(']', flow.indexOf('COMING')));
    it('fed to Fin are only those FinGence reads today: bank statements and ledgers', () => {
        expect(moving.length).toBeGreaterThanOrEqual(2);
        for (const label of moving) expect(label).toMatch(/^(Bank statement|General ledger)\b/);
        expect(scene).not.toMatch(/COMING|Coming later/);
    });
    it('still to come wait on a shelf marked coming later', () => {
        expect(flow).toContain('Coming later');
        for (const paper of ['Supplier invoices', 'Receipts', 'Budgets', 'Staff claims']) expect(shelf).toContain(paper);
        expect(shelf).not.toMatch(/Bank statement|General ledger/);
    });
    it('claim nothing FinGence does not do', () => {
        const words = (access.slice(access.indexOf('POINTS'), access.indexOf('</section>')) + flow + scene).toLowerCase();
        for (const claim of ['payment', 'tax', 'audit', 'certif', 'complian', 'guarantee', '100%', 'posted', 'closes', 'no human'])
            expect(words, claim).not.toContain(claim);
    });
    it('please Fin only after code has checked them, never on the AI read alone', () => {
        expect(scene.indexOf("'happy'")).toBeGreaterThan(scene.indexOf("'check'"));
        expect(scene).toMatch(/'thinking'/);
    });
});

describe('the motion', () => {
    it('is in its own client part, so the panel itself stays plain server markup', () => {
        expect(flow).not.toMatch(/'use client'|useEffect|setInterval|requestAnimationFrame/);
        expect(scene).toMatch(/^'use client';/);
    });
    it('uses the browser alone: no animation library or 3D engine', () => {
        expect(scene).not.toMatch(/from ['"](animejs|framer-motion|motion|three|gsap)/);
    });
    it('runs only on a wide screen that allows motion, and rests on a still frame otherwise', () => {
        expect(scene).toMatch(/matchMedia\(['"]\(prefers-reduced-motion: no-preference\)['"]\)/);
        expect(scene).toMatch(/matchMedia\(['"]\(min-width: 1024px\)['"]\)/);
    });
    it('rests while the tab is hidden and stops everything when the page goes', () => {
        expect(scene).toMatch(/visibilitychange/);
        expect(scene).toMatch(/\.cancel\(\)/);
        expect(scene).toMatch(/removeEventListener\(['"]pointermove/);
    });
    it('dims Fin only where it lies over a line of the words, not whenever space is short', () => {
        expect(scene).toMatch(/createTreeWalker\([^)]*NodeFilter\.SHOW_TEXT/);
        expect(scene).toMatch(/classList\.toggle\('paper-flow-behind', over\(/);
        expect(scene).not.toMatch(/toggle\('paper-flow-behind', !open\)/);
    });
});
