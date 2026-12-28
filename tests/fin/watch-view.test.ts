import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { processDocuments } from '../../lib/demo/pipeline';
import type { WatchRule } from '../../lib/fin/watch';
import { newestFirst, watched, watchNote } from '../../lib/fin/watch-view';
import type { Told } from '../../lib/workspace/told';

const file = (name: string) => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/full-year/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const });
const rent = (amount: string): WatchRule => ({ kind: 'PAYMENT', who: { by: 'CATEGORY', name: 'Rent' }, direction: 'OUT', side: 'ABOVE', amount });
const told = (...rules: (WatchRule | null)[]): Told[] => rules.map((rule, i) => ({ id: String(i), kind: rule ? 'RULE' : 'NOTE', said: 'said', rule, by: null, mine: true, at: '2026-12-28T00:00:00Z' }));
it('Today gets one line however much the rules find, and none when they find nothing', async () => {
    const c = await processDocuments([file('demo-bank-statement-2025-fy-myr.csv'), file('demo-general-ledger-2025-fy-myr.csv')]);
    expect(watchNote(watched(told(rent('99999.00'), null), c))).toBe(null);
    // Twelve payments, one thing asked: the count is of things asked.
    expect(watchNote(watched(told(rent('9000.00')), c))).toMatchObject({ count: '1', title: 'Fin found something you asked about', detail: 'A payment in Rent is above MYR 9,000.00.', href: '#watched' });
    expect(watchNote(watched(told(rent('9000.00'), rent('9400.00'), rent('99999.00')), c))).toMatchObject({ count: '2', title: 'Fin found things you asked about' });
    const [w] = watched(told(rent('9000.00')), c); expect(w.result.status === 'CHECKED' && newestFirst(w.result.hits).map(h => h.month)[0]).toBe('2025-12');
}, 60_000);
