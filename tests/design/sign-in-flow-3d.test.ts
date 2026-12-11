import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The 3D take on the sign-in picture: the same papers, ring and places, drawn with Three.js over the CSS still frame. It
 * is decoration that costs nothing for people it does not reach: loaded only on wide screens, when the device allows
 * motion and has WebGL, and gone without a trace when the page leaves.
 */
const flow = readFileSync('components/workspace/paper-flow.tsx', 'utf8');
const depth = readFileSync('components/workspace/paper-flow-3d.tsx', 'utf8');
const css = readFileSync('app/globals.css', 'utf8');

describe('the 3D sign-in picture', () => {
    it('sits inside the CSS picture, which stays the still frame and the fallback', () => {
        expect(flow).toMatch(/<PaperFlow3D\b/);
        expect(depth).toMatch(/^'use client';/);
    });
    it('loads Three.js only when it will be shown, never in the first bundle', () => {
        expect(depth).not.toMatch(/^import .* from ['"]three/m);
        expect(depth).toMatch(/await import\(['"]three['"]\)/);
    });
    it('starts only on a wide screen that allows motion and can draw WebGL', () => {
        expect(depth).toMatch(/matchMedia\(['"]\(min-width: 1024px\)['"]\)/);
        expect(depth).toMatch(/matchMedia\(['"]\(prefers-reduced-motion: no-preference\)['"]\)/);
        expect(depth).toMatch(/getContext\(['"]webgl2['"]\)/);
    });
    it('keeps time with the CSS picture, so the places light up as a paper lands', () => {
        expect(depth).toMatch(/getAnimations\(\)/);
    });
    it('rests while the tab is hidden and frees the GPU when it goes', () => {
        expect(depth).toMatch(/visibilitychange/);
        expect(depth).toMatch(/renderer\.dispose\(\)/);
        expect(depth).toMatch(/forceContextLoss\(\)/);
    });
    it('hides the CSS papers and ring only while the 3D picture is drawing', () => {
        expect(css).toMatch(/\.paper-flow-depth \.paper-flow-card/);
        expect(css).toMatch(/\.paper-flow-depth \.paper-flow-ring/);
    });
    it('claims nothing FinGence does not do', () => {
        for (const claim of ['payment', 'tax', 'audit', 'certif', 'complian', 'guarantee', '100%', 'posted', 'closes', 'no human'])
            expect(depth.toLowerCase(), claim).not.toContain(claim);
    });
});
