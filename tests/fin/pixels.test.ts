import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AssistantFace, AssistantLook, FinMascot, type FinMood } from '../../components/fin/mascot';

const MOODS: FinMood[] = ['idle', 'thinking', 'happy', 'found', 'unsure', 'paused', 'petted', 'reading', 'looks', 'points', 'sits', 'yawns'];
const draw = (mood: FinMood, size = 40) => renderToStaticMarkup(createElement(FinMascot, { mood, size }));
/** Every size the app draws Fin at: the phone tab, beside a message, the Ask button, a run's progress, the panel, the assistant page and Today's headline. */
const SIZES = [22, 32, 38, 40, 42, 52, 76];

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

describe('Fin on the coloured band', () => {
    /** The blocks a piece of the drawing covers, as "x,y". */
    const covered = (svg: string) => new Set([...svg.matchAll(/M(-?\d+) (-?\d+)h(\d+)/g)].flatMap(m => Array.from({ length: Number(m[3]) }, (_, i) => `${Number(m[1]) + i},${m[2]}`)));
    const banded = (mood: FinMood) => renderToStaticMarkup(createElement(FinMascot, { mood, size: 76, onBand: true }));
    const outline = (svg: string) => svg.split('<g class="fin-outline">')[1]?.split('<g class="fin-figure">')[0] ?? '';
    it('has a white outline all the way round, so a blue Fin never sinks into a blue band', () => {
        for (const mood of MOODS) {
            const svg = banded(mood), white = covered(outline(svg)), figure = covered(svg.split('<g class="fin-figure">')[1].split(/<g class="fin-(?:dot|sparkle|alert|ask|sleep|heart)">/)[0]);
            expect(figure.size, mood).toBeGreaterThan(100);
            for (const at of figure) { const [x, y] = at.split(',').map(Number); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) { const next = `${x + i},${y + j}`; expect(figure.has(next) || white.has(next), `${mood}: ${next}`).toBe(true); } }
            expect([...outline(svg).matchAll(/fill="([^"]+)"/g)].every(m => m[1] === '#ffffff'), mood).toBe(true);
        }
    });
    it('is outlined where it can stand on the band, and nowhere it stands on a page or a card, as beside the cloth on Today', () => {
        expect(readFileSync('components/fin/round.tsx', 'utf8')).toMatch(/<AssistantFace [^>]*onBand/); expect(readFileSync('components/demo/today.tsx', 'utf8')).not.toMatch(/<AssistantFace [^>]*onBand/);
        for (const mood of MOODS) expect(draw(mood), mood).not.toContain('fin-outline');
    });
});

it('shows the plain chat icon on the band too, where the brand colour is as white as the icon\'s own ground', () => {
    const plain = renderToStaticMarkup(createElement(AssistantLook.Provider, { value: { character: false, hop: false } }, createElement(AssistantFace, { onBand: true })));
    expect(plain).toContain('bg-[var(--brand-soft)]'); expect(plain).toContain('text-[var(--brand-ink)]');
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
