import { z } from 'zod';
import type { ShownSegment } from '../fin/agent-wire';
import { whoDid } from '../history/team';
import { settles, type Comment } from './comments';

/** The company inbox and what Fin said each morning, as the server and the pages share it (workspace v20). */
const segment = z.union([z.object({ value: z.string(), ref: z.string(), label: z.string(), sources: z.array(z.looseObject({ id: z.string() })), sourceCount: z.number() }), z.object({ text: z.string() })]);
export const contentSchema = z.object({
    title: z.string(),
    /** Checked sentences by an AI model, or by FinGence itself when `by` is null. */
    sentences: z.array(z.array(segment)), by: z.string().nullable(),
    /** What to compare, or the one paper to find. FinGence works it out, never the model. */
    end: z.object({ kind: z.enum(['COMPARE', 'ASK']), text: z.string() }).nullable(),
    /** The name of the open record (lib/workspace/work.ts). */
    item: z.string().nullable(),
    /** The payment's own name (`recordNames`), which tells two alike on one day apart. A card from before v22 has none. */
    record: z.string().nullish(),
    /** Whether, in these papers, it waited for nothing but a reason (`waitsForAReason`). Only then may "normal" put the card away. */
    reason: z.boolean().optional(),
    /** The sentence a teammate told Fin, when a rule found it, while it still stands. It is read from where it is kept, never copied. */
    asked: z.object({ said: z.string(), by: z.string().nullable() }).nullable(),
});
export type ThingContent = Omit<z.infer<typeof contentSchema>, 'sentences'> & { sentences: ShownSegment[][] };
export type Thing = { id: string; kind: 'OPEN' | 'WATCH'; content: ThingContent; settledOn: string | null; notUseful: boolean; /** Who in the team said that it is normal, while that stands. */ explainedBy?: string };
/** What is kept of a thing: everything above but the teammate's sentence, which `told` names. */
export type KeptContent = Omit<ThingContent, 'asked'> & { told: string | null };
export type MorningStatus = 'RUNNING' | 'QUIET' | 'FOUND' | 'FAILED';
export type MorningView = {
    id: string; day: string; status: MorningStatus; reason: string | null; /** The last day the papers hold. */ through: string; papers: string[]; stillOpen: number | null; more: number; at: string;
    run: string | null; byItself: boolean; by: string | null; mine: boolean; things: Thing[];
};
export type InboxView = { inbox: { company: string; since: string; by: string | null; mine: boolean } | null; mornings: MorningView[]; /** Today in Malaysia, by the server's clock, and the last day the newest papers hold. */ today: string; due: string };
const thing = z.object({ id: z.string(), kind: z.enum(['OPEN', 'WATCH']), content: contentSchema, settledOn: z.string().nullable(), notUseful: z.boolean() });
const morning = z.object({
    id: z.string(), day: z.string(), status: z.enum(['RUNNING', 'QUIET', 'FOUND', 'FAILED']), reason: z.string().nullable(), through: z.string(), papers: z.array(z.string()), stillOpen: z.number().nullable(), more: z.number(), at: z.string(),
    run: z.string().nullable(), byItself: z.boolean(), by: z.string().nullable(), mine: z.boolean(), things: z.array(thing),
});
export const readInbox = (value: unknown, today: string, due: string): InboxView => ({ ...z.object({ inbox: z.object({ company: z.string(), since: z.string(), by: z.string().nullable(), mine: z.boolean() }).nullable(), mornings: z.array(morning) }).parse(value) as Omit<InboxView, 'today' | 'due'>, today, due });

/** The day it is where the team works (UTC+8, no summer time). */
export const dayInMalaysia = (at: Date | number | string) => new Date(new Date(at).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
/** What came of the newest papers, once they were looked at: after a weekend those are still Friday's. `broke`: the check of them did not work out. */
export function latest(v: InboxView): { now: MorningView | null; broke: boolean; running: boolean } {
    const m = v.mornings.find(x => x.through === v.due);
    return { now: m && (m.status === 'QUIET' || m.status === 'FOUND') ? m : null, broke: m?.status === 'FAILED', running: m?.status === 'RUNNING' };
}
/** What still stands of what Fin said: not settled, not explained by the team, and not put away as of no use. */
export const standing = (m: MorningView | null): Thing[] => (m?.things ?? []).filter(t => !t.settledOn && !t.notUseful && !t.explainedBy);
/** Whether a comment is about the payment on this card. A card without the payment's name goes by its words. */
export const aboutThing = (t: Pick<ThingContent, 'title' | 'record'>, x: Pick<Comment, 'title' | 'record'>): boolean => t.record ? x.record === t.record : x.title === t.title;
/** The mornings with what the team explained since: such a card needs nobody any more, and comes back when someone asks again. Never by its words alone: those can be another payment's. */
export function withReasons(v: InboxView, comments: Comment[]): InboxView {
    const by = new Map(comments.filter(settles).sort((a, b) => a.at.localeCompare(b.at)).map(c => [c.record, whoDid(c)]));
    return by.size ? { ...v, mornings: v.mornings.map(m => ({ ...m, things: m.things.map(t => { const who = t.kind === 'OPEN' && t.content.record && t.content.reason ? by.get(t.content.record) : undefined; return who ? { ...t, explainedBy: who } : t; }) })) } : v;
}

/** The mornings as the inbox lists them: what came of the newest papers, then the earlier ones, where quiet mornings in a row are one. A check that is going on is said above the list, and so is one that failed on the newest papers while the inbox is on (`failed`). */
export function byMorning(v: InboxView): { newest: MorningView | null; failed: MorningView | null; earlier: MorningView[][] } {
    const { now } = latest(v), failed = v.inbox ? v.mornings.find(m => m.status === 'FAILED' && m.through === v.due) ?? null : null, earlier: MorningView[][] = [];
    for (const m of v.mornings) {
        if (m === now || m === failed || m.status === 'RUNNING') continue;
        const last = earlier.at(-1);
        if (m.status === 'QUIET' && last?.[0].status === 'QUIET') last.push(m); else earlier.push([m]);
    }
    return { newest: now, failed, earlier };
}

/** Records that are open in the newest papers, said before or not. */
export const openWords = (n: number, where = 'them') => `${n} record${n === 1 ? '' : 's'} in ${where} ${n === 1 ? 'is' : 'are'} still open.`;
const things = (n: number) => `${n} new thing${n === 1 ? '' : 's'}`;
/** What came of a morning, in one line. */
export function morningWords(m: Pick<MorningView, 'status' | 'things' | 'more' | 'stillOpen'>): string {
    switch (m.status) {
        case 'FOUND': return `${things(m.things.length)}${m.more ? `, and ${m.more} more in the period` : ''}.`;
        case 'QUIET': return m.stillOpen ? `Nothing new. ${openWords(m.stillOpen, 'the papers')}` : 'Nothing new, and nothing open.';
        case 'RUNNING': return 'Being looked at now.';
        case 'FAILED': return 'The papers could not be checked, so nothing is said about them.';
    }
}
