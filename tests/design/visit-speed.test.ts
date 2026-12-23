import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { formatVital, MAX_PAGES, recordVital, resetVisitSpeed, subscribeVisitSpeed, visitSpeed } from '@/lib/web-vitals/visit';

const root = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const metric = (over: Partial<Parameters<typeof recordVital>[0]> = {}) => ({ id: 'v5-1', name: 'LCP', value: 1200, rating: 'good' as const, navigationURL: 'http://fingence.localhost/data?run=7#rec-3', navigationStartTime: 0, ...over });

describe('speed of this visit (Core Web Vitals, kept in memory only)', () => {
    beforeEach(() => resetVisitSpeed());

    it('files each figure under the page it was measured on, as a path without query or fragment', () => {
        recordVital(metric(), 'http://fingence.localhost/');
        expect(visitSpeed()).toEqual([{ path: '/data', LCP: { value: 1200, rating: 'good' } }]);
    });

    it('uses the page of the full load when the browser gives no navigation URL', () => {
        recordVital(metric({ navigationURL: undefined }), 'http://fingence.localhost/reports');
        expect(visitSpeed()[0]?.path).toBe('/reports');
    });

    it('keeps the latest value of a figure, never a sum, so repeated and duplicate reports are safe', () => {
        recordVital(metric({ name: 'CLS', value: 0.02, rating: 'good' }), '/');
        recordVital(metric({ name: 'CLS', value: 0.14, rating: 'needs-improvement' }), '/');
        recordVital(metric({ name: 'CLS', value: 0.14, rating: 'needs-improvement' }), '/');
        expect(visitSpeed()).toEqual([{ path: '/data', CLS: { value: 0.14, rating: 'needs-improvement' } }]);
    });

    it('shows the latest visit to a page and ignores a late figure from an earlier visit to it', () => {
        recordVital(metric({ navigationStartTime: 5000, value: 900 }), '/');
        recordVital(metric({ name: 'INP', value: 480, rating: 'poor', navigationStartTime: 100 }), '/');
        expect(visitSpeed()).toEqual([{ path: '/data', LCP: { value: 900, rating: 'good' } }]);
    });

    it('records only LCP, INP and CLS', () => {
        recordVital(metric({ name: 'TTFB' }), '/');
        recordVital(metric({ name: 'FCP' }), '/');
        expect(visitSpeed()).toEqual([]);
    });

    it('lists pages newest first and keeps at most a fixed number', () => {
        for (let i = 0; i < MAX_PAGES + 3; i++) recordVital(metric({ navigationURL: `http://x/p${i}`, navigationStartTime: i }), '/');
        const pages = visitSpeed();
        expect(pages).toHaveLength(MAX_PAGES);
        expect(pages[0]?.path).toBe(`/p${MAX_PAGES + 2}`);
        expect(pages.some(p => p.path === '/p0')).toBe(false);
    });

    it('orders pages by when they were visited, not by when their first figure arrived', () => {
        recordVital(metric({ navigationURL: 'http://x/reports', navigationStartTime: 9000 }), '/');
        recordVital(metric({ navigationURL: 'http://x/', navigationStartTime: 0 }), '/');
        recordVital(metric({ navigationURL: 'http://x/data', navigationStartTime: 4000 }), '/');
        expect(visitSpeed().map(p => p.path)).toEqual(['/reports', '/data', '/']);
    });

    it('gives a stable snapshot between changes and tells subscribers about each change', () => {
        let calls = 0;
        const stop = subscribeVisitSpeed(() => { calls++; });
        const before = visitSpeed();
        expect(visitSpeed()).toBe(before);
        recordVital(metric(), '/');
        expect(calls).toBe(1);
        expect(visitSpeed()).not.toBe(before);
        stop();
        recordVital(metric({ name: 'INP', value: 90 }), '/');
        expect(calls).toBe(1);
    });

    it('writes figures the way web.dev states the targets', () => {
        expect(formatVital('LCP', 2468)).toBe('2.5 s');
        expect(formatVital('INP', 187.4)).toBe('187 ms');
        expect(formatVital('CLS', 0.0567)).toBe('0.06');
    });
});

describe('the figures stay in the browser', () => {
    const files = ['lib/web-vitals/visit.ts', 'components/web-vitals.tsx', 'components/workspace/visit-speed.tsx'];

    it('never sends, saves or counts them as AI calls', () => {
        for (const f of files) {
            const src = read(f);
            expect(src, f).not.toMatch(/\bfetch\s*\(|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie|XMLHttpRequest|WebSocket/);
            expect(src, f).not.toMatch(/lib\/ai-calls|withAiCall/);
        }
    });

    it('collects on every page from the root layout, with one stable callback', () => {
        expect(read('app/layout.tsx')).toMatch(/<WebVitals\s*\/>/);
        const collector = read('components/web-vitals.tsx');
        expect(collector).toMatch(/^['"]use client['"]/);
        expect(collector).toMatch(/useReportWebVitals\(report\)/);
        expect(collector).toMatch(/^const report\b|^function report\b/m);
    });

    it('shows them on the Technical log apart from the AI-call figures and the CSV', () => {
        const log = read('components/workspace/technical-log.tsx');
        expect(log).toMatch(/<VisitSpeed\s*\/>/);
        expect(log.slice(log.indexOf('function exportCsv'))).not.toMatch(/visit|vital/i);
        expect(read('components/workspace/visit-speed.tsx')).toMatch(/not (sent|kept|saved)/i);
    });
});
