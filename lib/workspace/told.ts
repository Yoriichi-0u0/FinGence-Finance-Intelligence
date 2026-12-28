import { z } from 'zod';
import { ruleSchema, type WatchRule } from '../fin/watch';

/** What the team told Fin, as the server and the pages share it. */
export type Told = { id: string; kind: 'GOAL' | 'RULE' | 'NOTE'; said: string; rule: WatchRule | null; by: string | null; mine: boolean; at: string };
/** The database holds the same two numbers (workspace-v17-fin-told.sql). */
export const SAID_MAX = 300, TOLD_MAX = 20;
const toldSchema = z.object({ id: z.string(), kind: z.enum(['GOAL', 'RULE', 'NOTE']), said: z.string(), rule: z.unknown(), by: z.string().nullable(), mine: z.boolean(), at: z.string() });
/** A stored rule that this version cannot read is shown as a note: it is never applied by half. */
export const readTold = (rows: unknown): Told[] => z.array(toldSchema).parse(rows).map(t => { const rule = t.kind === 'RULE' ? ruleSchema.safeParse(t.rule) : null; return { ...t, kind: t.kind === 'RULE' && !rule?.success ? 'NOTE' as const : t.kind, rule: rule?.success ? rule.data : null }; });
/** `run`: the saved run on screen, whose payees and categories a rule may name. */
export const tellSchema = z.strictObject({ kind: z.enum(['GOAL', 'WATCH']), said: z.string().trim().min(3).max(SAID_MAX), run: z.uuid().nullable() }).refine(b => b.kind === 'GOAL' || b.run !== null);
