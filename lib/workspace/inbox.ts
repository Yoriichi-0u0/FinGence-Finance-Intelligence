import { z } from 'zod';
import type { ShownSegment } from '../fin/agent-wire';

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
    /** The sentence a teammate told Fin, when a rule found it. */
    asked: z.object({ said: z.string(), by: z.string().nullable() }).nullable(),
});
export type ThingContent = Omit<z.infer<typeof contentSchema>, 'sentences'> & { sentences: ShownSegment[][] };
export type Thing = { id: string; kind: 'OPEN' | 'WATCH'; content: ThingContent; settledOn: string | null; notUseful: boolean };
export type MorningStatus = 'RUNNING' | 'NO_PAPERS' | 'QUIET' | 'FOUND' | 'FAILED';
export type MorningView = {
    id: string; day: string; status: MorningStatus; reason: string | null; /** The last day the papers hold. */ through: string | null; papers: string[]; stillOpen: number | null; more: number; at: string;
    run: string | null; byItself: boolean; by: string | null; mine: boolean; things: Thing[];
};
export type InboxView = { inbox: { company: string; since: string; by: string | null; mine: boolean } | null; mornings: MorningView[]; /** Today in Malaysia, by the server's clock. */ today: string };
const thing = z.object({ id: z.string(), kind: z.enum(['OPEN', 'WATCH']), content: contentSchema, settledOn: z.string().nullable(), notUseful: z.boolean() });
const morning = z.object({
    id: z.string(), day: z.string(), status: z.enum(['RUNNING', 'NO_PAPERS', 'QUIET', 'FOUND', 'FAILED']), reason: z.string().nullable(), through: z.string().nullable(), papers: z.array(z.string()), stillOpen: z.number().nullable(), more: z.number(), at: z.string(),
    run: z.string().nullable(), byItself: z.boolean(), by: z.string().nullable(), mine: z.boolean(), things: z.array(thing),
});
export const readInbox = (value: unknown, today: string): InboxView => ({ ...z.object({ inbox: z.object({ company: z.string(), since: z.string(), by: z.string().nullable(), mine: z.boolean() }).nullable(), mornings: z.array(morning) }).parse(value) as Omit<InboxView, 'today'>, today });

/** The day it is where the team works (UTC+8, no summer time). */
export const dayInMalaysia = (at: Date | number | string) => new Date(new Date(at).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
/** This morning, when it was looked at; and the latest one that found something, today's or an earlier one. */
export function latest(v: InboxView): { now: MorningView | null; found: MorningView | null } {
    return { now: v.mornings.find(m => m.day === v.today && m.status !== 'RUNNING' && m.status !== 'FAILED') ?? null, found: v.mornings.find(m => m.status === 'FOUND') ?? null };
}
/** What still stands of what Fin said: not settled, and not put away as of no use. */
export const standing = (m: MorningView | null): Thing[] => (m?.things ?? []).filter(t => !t.settledOn && !t.notUseful);

const things = (n: number) => `${n} new thing${n === 1 ? '' : 's'}`;
/** What came of a morning, in one line. */
export function morningWords(m: Pick<MorningView, 'status' | 'things' | 'more' | 'stillOpen'>): string {
    switch (m.status) {
        case 'FOUND': return `${things(m.things.length)}${m.more ? `, and ${m.more} more for the next morning` : ''}.`;
        case 'QUIET': return m.stillOpen ? `Nothing new. ${m.stillOpen} from before ${m.stillOpen === 1 ? 'is' : 'are'} still open.` : 'Nothing new, and nothing open.';
        case 'NO_PAPERS': return 'No new papers.';
        case 'RUNNING': return 'Being looked at now.';
        case 'FAILED': return 'The papers could not be checked, so nothing is said about them.';
    }
}
