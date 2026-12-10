'use client';
import { useReportWebVitals } from 'next/web-vitals';
import { recordVital } from '@/lib/web-vitals/visit';

// The page of the full load, for browsers that give no navigation URL with a figure (taken once, when this module loads).
const loadedAt = typeof location === 'undefined' ? '/' : location.href;

// One stable callback, as Next asks, so figures are not reported twice.
const report: Parameters<typeof useReportWebVitals>[0] = metric => recordVital(metric, loadedAt);

/** Collects this tab's Core Web Vitals into memory for the Technical log. Nothing is sent or saved. */
export function WebVitals() {
    useReportWebVitals(report);
    return null;
}
