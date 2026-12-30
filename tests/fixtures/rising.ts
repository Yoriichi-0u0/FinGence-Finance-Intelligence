import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import type { DocumentInput } from '../../lib/demo/pipeline';

/**
 * The March sample with a rent that costs 60% more from January 2026 on, in the bank, the books and the history alike, so spending runs
 * high in one category and every document still agrees. In memory only: the public files stay as they are.
 */
const FILES = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'];
const MONEY = /^-?\d+\.\d\d$/, cents = (v: string) => Math.round(Number(v) * 100), plain = (c: number) => (c / 100).toFixed(2);
export function risingRent(text: string): string {
    const { data, meta } = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
    let moved = 0;
    for (const row of data) {
        const day = row.ValueDate ?? row.TransactionDate ?? row.PostingDate;
        if (/jalan demo properties/i.test(row.Counterparty) && day >= '2026-01') {
            const signed = Object.keys(row).find(k => k.startsWith('SignedCashMovement'))!, before = cents(row[signed]);
            for (const k of Object.keys(row)) if (k !== 'RunningBalanceMYR' && MONEY.test(row[k]) && Math.abs(cents(row[k])) === Math.abs(before)) row[k] = plain(Math.round(cents(row[k]) * 1.6));
            moved += cents(row[signed]) - before;
        }
        if (row.RunningBalanceMYR) row.RunningBalanceMYR = plain(cents(row.RunningBalanceMYR) + moved);
    }
    return Papa.unparse(data, { columns: meta.fields, newline: '\n' }) + '\n';
}
export const risingDocuments = (): DocumentInput[] => FILES.map(name => ({ name, bytes: new TextEncoder().encode(risingRent(readFileSync(`public/demo/${name}`, 'utf8'))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
export const steadyDocuments = (): DocumentInput[] => FILES.map(name => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
