import { z } from 'zod';
import type { NeedsYouRecord } from '../demo/attention';

/** Who is handling an open item, as the team sees it. Shared by the server and the pages. */
export const WORK_ACTIONS = ['TAKE', 'TAKE_OVER', 'GIVE_BACK', 'DONE', 'REOPEN'] as const;
export const workActionSchema = z.enum(WORK_ACTIONS);
export type WorkAction = z.infer<typeof workActionSchema>;
export const workItemSchema = z.string().regex(/^(bank|books):\S(?:.*\S)?$/).max(80);
export type Work = {
    processingId: string; item: string; state: 'TAKEN' | 'DONE'; by: string | null; mine: boolean;
    /** Its holder can no longer sign in, so anyone may take it. */
    gone: boolean; note: string | null; at: string;
};
/** The name an open record goes by: its bank record, or its first entry when only the books have it. */
export const itemOf = (r: Pick<NeedsYouRecord, 'bankRecordId' | 'ledgerRecordIds'>) => r.bankRecordId ? `bank:${r.bankRecordId}` : `books:${r.ledgerRecordIds[0]}`;

/** What a person may do with an item now. The database decides again; this only says which buttons to show. */
export function choices(work: Work | undefined, admin: boolean): WorkAction[] {
    if (!work) return ['TAKE', 'DONE'];
    if (work.state === 'DONE') return work.mine || admin ? ['REOPEN'] : [];
    if (work.mine) return ['DONE', 'GIVE_BACK'];
    return work.gone ? ['TAKE'] : admin ? ['TAKE_OVER', 'GIVE_BACK'] : [];
}
/** For one set of documents: how many open items someone has, and how many are finished. */
export function workCounts(list: Work[], processingId: string) {
    const here = list.filter(w => w.processingId === processingId);
    return { taken: here.filter(w => w.state === 'TAKEN').length, done: here.filter(w => w.state === 'DONE').length };
}
