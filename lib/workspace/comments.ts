import { z } from 'zod';
import type { Explained } from '../anomalies/resolve';
import { waitsForAReason } from '../anomalies/explained';
import type { ProcessingContext } from '../demo/pipeline';
import { subjectOf } from '../fin/asks';
import { whoDid } from '../history/team';
import { itemOf, workItemSchema } from './work';

/**
 * What the team says about one payment (workspace v22). A comment belongs to the payment and not to a run, so it stands beside it again in
 * tomorrow's papers and in any other upload of the same business.
 */
export const COMMENT_MAX = 500;
export type Comment = {
    id: string; /** The payment, as `recordNames` calls it. */ record: string; /** The payment in words. */ title: string; said: string;
    /** Says that what looks unusual is normal, so nobody needs to look at it. */ normal: boolean;
    by: string | null; mine: boolean; at: string; /** Who of the made-up company said it (lib/inbox/colleagues.ts). Never read from the database, so nothing stored can claim it. */ madeUp?: string;
    /** Someone asked again about it: then `normal` no longer counts, and the words stay. */ again: { by: string | null; mine: boolean; at: string } | null;
};
const row: z.ZodType<Comment> = z.object({ id: z.string(), record: z.string(), title: z.string(), said: z.string(), normal: z.boolean(), by: z.string().nullable(), mine: z.boolean(), at: z.string(), again: z.object({ by: z.string().nullable(), mine: z.boolean(), at: z.string() }).nullable() });
export const readComments = (rows: unknown): Comment[] => z.array(row).parse(rows);
/** One of the last things said, with the run it was said in while that is still kept. */
export type LatestComment = Comment & { run: string | null; business: string };
export const readLatest = (rows: unknown): LatestComment[] => z.array(z.intersection(row, z.object({ run: z.string().nullable(), business: z.string() }))).parse(rows);
/** `run`: the saved run on screen. The server finds the payment in it and names it, so a browser cannot comment on one that is not there. */
export const commentSchema = z.strictObject({ run: z.uuid(), item: workItemSchema, said: z.string().trim().min(2).max(COMMENT_MAX), normal: z.boolean() });
/** `id`: any comment on the payment. */
export const askAgainSchema = z.strictObject({ id: z.uuid() });

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
/** A record without what tells it from another one just like it. */
export const bankRecord = (r: { date: string; signedAmount: string; subject: string }) => ['bank', r.date, r.signedAmount, r.subject.slice(0, 160)].join('|');
export const booksRecord = (l: { date: string; signedCents: string; description: string }) => ['books', l.date, l.signedCents, plain(l.description).slice(0, 160)].join('|');
/**
 * What each record is called, whatever number a file gives it: its side, day, amount and whose it is. Several alike on one day are called by their
 * references, and those with the same one by how many they are and their order. So when another one like it turns up later, no comment moves over
 * to it: at worst a comment stands on none of them, and the payment is asked about again. The key is the name of an open item (`itemOf`).
 */
export function recordNames(c: ProcessingContext): Map<string, string> {
    const alike = new Map<string, { item: string; reference: string }[]>(), names = new Map<string, string>();
    const add = (item: string, base: string, reference: string) => { const list = alike.get(base); if (list) list.push({ item, reference }); else alike.set(base, [{ item, reference }]); };
    for (const r of c.outputs.bankRows) add(itemOf({ bankRecordId: r.rowId, ledgerRecordIds: [] }), bankRecord({ date: r.date, signedAmount: r.signedAmount, subject: subjectOf(r) ?? plain(r.description) }), plain(r.reference));
    for (const l of c.outputs.reconciliation?.rows.ledger ?? []) add(itemOf({ bankRecordId: null, ledgerRecordIds: [l.recordId] }), booksRecord(l), plain(l.reference ?? ''));
    for (const [base, list] of alike) {
        const named = (x: { reference: string }) => x.reference.slice(0, 30), many = new Map<string, number>(), seen = new Map<string, number>();
        for (const x of list) many.set(named(x), (many.get(named(x)) ?? 0) + 1);
        for (const x of list) {
            const reference = named(x), of = many.get(reference)!, n = (seen.get(reference) ?? 0) + 1; seen.set(reference, n);
            names.set(x.item, list.length === 1 ? `${base}|1` : of === 1 && reference ? `${base}|ref ${reference}` : `${base}|ref ${reference}|${n}/${of}`);
        }
    }
    return names;
}
/**
 * Keeps the words first and then does what follows them, such as finishing the item. When only what follows failed, trying again does not keep
 * the same words a second time. `forget`: the box was closed, so the next words are new ones.
 */
export function wordsFirst() {
    let kept: string | null = null;
    return {
        async run(words: string, keep: () => Promise<boolean>, then: () => Promise<boolean>): Promise<boolean> {
            if (kept !== words) { if (!await keep()) return false; kept = words; }
            if (!await then()) return false;
            kept = null;
            return true;
        },
        forget() { kept = null; },
    };
}
/** Whether this comment still says that the payment needs nobody. */
export const settles = (x: Comment) => x.normal && !x.again;
/** The oldest first, as they were said. */
export const commentsOn = (comments: Comment[], record: string | undefined): Comment[] => record ? comments.filter(x => x.record === record).sort((a, b) => a.at.localeCompare(b.at)) : [];

/** The day it was where the team works. */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuching' });
/** Bank records of this period that someone explained, with the last one who did. Only those where a reason is all that was missing. */
export function explainedIn(c: ProcessingContext, comments: Comment[]): Map<string, Explained> {
    const normal = comments.filter(settles), out = new Map<string, Explained>();
    if (!normal.length) return out;
    const names = recordNames(c);
    for (const a of c.outputs.anomalyResolution?.items ?? []) {
        const last = commentsOn(normal, names.get(`bank:${a.row.rowId}`)).at(-1);
        // By name also for the person who said it: the same words stand in a report that others read.
        if (last && waitsForAReason(c, a.row.rowId)) out.set(a.row.rowId, { by: whoDid({ by: last.by, mine: false }), on: dayOf(last.at) });
    }
    return out;
}
/** The same as names of open items (`itemOf`). */
export const explainedItems = (c: ProcessingContext, comments: Comment[]): ReadonlySet<string> => new Set([...explainedIn(c, comments).keys()].map(id => `bank:${id}`));
