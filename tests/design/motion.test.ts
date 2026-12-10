import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrollBehavior } from '../../lib/motion';

/**
 * Motion follows the person's setting without taking away what shows a change (Chrome's Modern Web Guidance, motion):
 * smooth scrolling and moving animations only for people who have not asked for less motion, and colour changes always.
 */
const css = readFileSync('app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** Every block of CSS inside `@media <query>`, with its contents. */
const blocks = (query: RegExp) => {
    const out: string[] = [];
    for (const m of css.matchAll(/@media[^{]*\{/g)) {
        if (!query.test(m[0])) continue;
        let depth = 1, i = m.index! + m[0].length;
        for (; depth && i < css.length; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
        out.push(css.slice(m.index! + m[0].length, i - 1));
    }
    return out;
};
const reduce = blocks(/prefers-reduced-motion:\s*reduce/).join('\n'), opted = blocks(/prefers-reduced-motion:\s*no-preference/).join('\n');

describe('motion', () => {
    it('never cuts every animation and transition to nothing at once', () => {
        expect(css).not.toMatch(/0\.01ms/);
    });
    it('scrolls smoothly only for people who have not asked for less motion', () => {
        const everywhere = css.split(/@media[^{]*prefers-reduced-motion:\s*no-preference[^{]*\{/)[0];
        expect(opted).toMatch(/scroll-behavior:\s*smooth/);
        expect(css.match(/scroll-behavior:\s*smooth/g)).toHaveLength(1);
        expect(everywhere).not.toMatch(/scroll-behavior:\s*smooth/);
    });
    it('keeps colour and fade changes for people who ask for less motion, and stops what moves', () => {
        const kept = /transition-property:\s*([^;]+);/.exec(reduce)?.[1] ?? '';
        for (const p of ['color', 'background-color', 'border-color', 'opacity']) expect(kept).toContain(p);
        for (const p of ['transform', 'translate', 'left', 'all']) expect(kept.split(/,\s*/).map(s => s.replace(/\s*!important/, ''))).not.toContain(p);
    });
    it('stops every animation that moves or wipes, for people who ask for less motion', () => {
        const moving = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g)].filter(m => /transform|translate|clip-path/.test(m[2])).map(m => m[1]);
        expect(moving.length).toBeGreaterThan(3);
        // An animation set only inside `@media (prefers-reduced-motion: no-preference)` never runs for them, so it needs no stop.
        const unconditional = blocks(/prefers-reduced-motion:\s*no-preference/).reduce((all, block) => all.replace(block, ''), css);
        for (const name of moving) {
            const users = [...unconditional.matchAll(new RegExp(`([^{}]+)\\{[^}]*animation:[^;]*\\b${name}\\b`, 'g'))].map(m => m[1].trim().split(/\s*,\s*/).pop()!);
            // Fin's parts all sit inside .fin-mascot (components/fin/mascot.tsx), which one rule stops as a whole.
            for (const selector of users) expect(selector.startsWith('.fin-') ? /\.fin-mascot \*\s*\{\s*animation:\s*none/.test(reduce) : reduce.includes(selector.replace(/\s+/g, ' ')), `${name} on ${selector}`).toBe(true);
        }
    });
    it('turns spinners into a soft fade for people who ask for less motion, so busy still shows without turning', () => {
        const used = new Set(execSync(`git grep -ohE "animate-(spin|ping|bounce)" -- app components || true`, { encoding: 'utf8' }).split('\n').filter(Boolean));
        expect(used.size).toBeGreaterThan(0);
        for (const name of used) {
            const rule = new RegExp(`\\.${name}\\s*\\{\\s*animation:\\s*([^;]+);`).exec(reduce)?.[1];
            expect(rule, name).toBeTruthy();
            const kf = rule!.split(/\s+/)[0], frames = new RegExp(`@keyframes\\s+${kf}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? '';
            expect(rule === 'none' || (/opacity/.test(frames) && !/transform|rotate|scale|translate/.test(frames)), `${name}: ${rule}`).toBe(true);
        }
    });
    it('never asks the browser for a smooth scroll in code, so the setting is always heard', () => {
        const found = execSync(`git grep -nE "behavior: *['\\"]smooth['\\"]" -- app components lib || true`, { encoding: 'utf8' }).trim();
        expect(found).toBe('');
    });
});

describe('scrollBehavior', () => {
    afterEach(() => vi.unstubAllGlobals());
    const prefer = (less: boolean) => vi.stubGlobal('window', { matchMedia: (q: string) => ({ matches: less && q.includes('reduce') }) });
    it('scrolls smoothly unless the person has asked for less motion', () => {
        prefer(false); expect(scrollBehavior()).toBe('smooth');
        prefer(true); expect(scrollBehavior()).toBe('auto');
    });
});

describe('dark mode before the first paint', () => {
    const layout = readFileSync('app/layout.tsx', 'utf8');
    it('tells the browser both themes are drawn, so a dark device shows no white flash while the styles load', () => {
        expect(layout).toMatch(/colorScheme:\s*["']light dark["']/);
    });
    it('sets the chosen theme\'s colour scheme in the early script too, so a light choice on a dark device stays light', () => {
        expect(layout).toMatch(/style\.colorScheme\s*=\s*t/);
    });
    it('changes or clears that colour scheme whenever the theme is switched later, so it never pins the old one', () => {
        const swtch = readFileSync('components/theme-switch.tsx', 'utf8');
        expect(swtch).toMatch(/style\.colorScheme\s*=\s*theme === ["']system["'] \? ["']{2} : theme/);
    });
});
