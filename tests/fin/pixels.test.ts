import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FinMascot, type FinMood } from '../../components/fin/mascot';

const MOODS: FinMood[] = ['idle', 'thinking', 'happy', 'found', 'unsure', 'paused'];
const draw = (mood: FinMood, size = 40) => renderToStaticMarkup(createElement(FinMascot, { mood, size }));
/** Every size the app draws Fin at: the phone tab, beside a message, the Ask button, a run's progress, the panel and the assistant page. */
const SIZES = [22, 32, 38, 40, 42, 52];

describe('Fin in blocks', () => {
    it('is drawn only with whole blocks: no curve, gradient or half block', () => {
        for (const mood of MOODS) {
            const svg = draw(mood), paths = [...svg.matchAll(/ d="([^"]+)"/g)].map(m => m[1]);
            expect(svg, mood).not.toMatch(/<(circle|ellipse|rect|text|linearGradient|radialGradient)|stroke/);
            expect(paths.length).toBeGreaterThan(4);
            for (const d of paths) expect(d, mood).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
        }
    });
    it('keeps every block inside its 20 by 20 square', () => {
        for (const mood of MOODS) for (const m of draw(mood).matchAll(/M(\d+) (\d+)h(\d+)/g)) { expect(Number(m[1]) + Number(m[3]), mood).toBeLessThanOrEqual(20); expect(Number(m[2]), mood).toBeLessThan(20); }
    });
    /** The phone's tab face is the only small one, so it never meets an ordinary screen. A newer phone gets a small enlargement in globals.css. */
    const onPhones = Number(/@media \(min-resolution: 2\.5dppx\) \{\s*\.fin-small \{\s*scale: ([\d.]+)/.exec(readFileSync('app/globals.css', 'utf8'))?.[1] ?? 1);
    it.each(SIZES.flatMap(size => (size < 28 ? [2, 3] : [1, 2, 3]).map(density => [size, density])))('is sharp at %i px on a %ix screen: every block is the same whole number of pixels', (size, density) => {
        const svg = draw('idle', size), side = Number(/viewBox="\S+ \S+ (\S+) /.exec(svg)![1]), pixels = (size / side) * density * (svg.includes('fin-small') && density === 3 ? onPhones : 1);
        expect(svg).toContain(`width="${size}" height="${size}"`); expect(svg).toContain('shape-rendering="crispEdges"');
        expect(pixels).toBeCloseTo(Math.round(pixels), 2);
    });
    it.each(SIZES)('fills the %i px it is given without spilling into what is beside it', size => {
        const block = size / Number(/viewBox="\S+ \S+ (\S+) /.exec(draw('idle', size))![1]);
        // Fin's body and arms are 16 blocks wide.
        expect(block * 16).toBeGreaterThan(size * 0.75); expect(block * 16).toBeLessThanOrEqual(size + 2);
    });
    it('takes its body colour from the theme, so it can be seen on a dark page', () => {
        for (const mood of MOODS) { expect(draw(mood)).toContain('fill="var(--fin)"'); expect(draw(mood)).toContain('fill="var(--fin-edge)"'); }
    });
});

describe('Fin standing still', () => {
    const css = readFileSync('app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), squashed = css.replace(/\s+/g, ' ');
    it('stops every movement when the device asks for less motion, or the person turns it off', () => {
        expect(squashed).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.fin-mascot \* \{ animation: none !important; \}/);
        expect(squashed).toMatch(/\[data-assistant-motion="off"\] \.fin-mascot \*[^{]*\{ animation: none !important; \}/);
    });
    it('shows one pose, not two on top of each other, when nothing moves', () => {
        // Each movement is two drawings that take turns. The second is hidden unless an animation shows it.
        const second = new Set(MOODS.flatMap(m => [...draw(m).matchAll(/class="(fin-[a-z]+-2)"/g)].map(x => x[1])));
        expect([...second].sort()).toEqual(['fin-arm-2', 'fin-eyes-2', 'fin-wave-2']);
        for (const name of second) expect(squashed).toMatch(new RegExp(`\\.${name}[^{}]*\\{ opacity: 0; \\}`));
    });
});
