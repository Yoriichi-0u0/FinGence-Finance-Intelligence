import { z } from 'zod';
import { ANSWER_MAX, ASK_KINDS, type TeamAnswer } from '../fin/asks';

/** What Fin asked the team and what it was told, as the server and the pages share it. */
const answerRow: z.ZodType<TeamAnswer> = z.object({ id: z.string(), kind: z.enum(ASK_KINDS), direction: z.enum(['IN', 'OUT']), subject: z.string(), question: z.string(), answer: z.string().nullable(), by: z.string().nullable(), mine: z.boolean(), open: z.boolean(), at: z.string() });
export const readAnswers = (rows: unknown): TeamAnswer[] => z.array(answerRow).parse(rows);
/** Null: skip the question, or take the words of an answer away. */
const words = z.string().trim().min(2).max(ANSWER_MAX).nullable();
/** `key` names one question about the saved run on screen. The server words that question again from the record, so the browser cannot make one up. */
export const answerSchema = z.strictObject({ run: z.uuid(), key: z.string().min(3).max(200), answer: words });
export const changeSchema = z.strictObject({ id: z.uuid(), answer: words });
