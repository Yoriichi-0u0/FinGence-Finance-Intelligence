/** What every reader of a finance paper must fill in, so rules and models are scored against the same shape. */
import { z } from 'zod';
import { ACCOUNT_CODES, type AccountCode } from './chart';

/** What a paper is about: money that moved, money owed, a promise, a plan, a rule or a report. */
export const KINDS = ['MONEY_MOVED', 'SOMEONE_OWES', 'PROMISE', 'PLAN', 'RULE', 'REPORT'] as const;
export type Kind = typeof KINDS[number];

/** The one kind each known type belongs to. A type outside this table is `other`. */
export const KIND_OF = {
    'bank-statement': 'MONEY_MOVED', 'receipt': 'MONEY_MOVED', 'payment-slip': 'MONEY_MOVED',
    'supplier-invoice': 'SOMEONE_OWES', 'credit-note': 'SOMEONE_OWES', 'sales-invoice': 'SOMEONE_OWES', 'staff-claim': 'SOMEONE_OWES', 'payroll-summary': 'SOMEONE_OWES',
    'quotation': 'PROMISE', 'purchase-order': 'PROMISE', 'contract': 'PROMISE', 'grant-letter': 'PROMISE',
    'budget': 'PLAN', 'project-plan': 'PLAN',
    'procedure': 'RULE', 'circular': 'RULE', 'policy': 'RULE',
    'financial-statement': 'REPORT', 'supplier-statement': 'REPORT',
} as const satisfies Record<string, Kind>;
export type PaperType = keyof typeof KIND_OF | 'other';
export const PAPER_TYPES: readonly PaperType[] = [...(Object.keys(KIND_OF) as (keyof typeof KIND_OF)[]), 'other'];

export const FIELD_NAMES = ['issuer', 'addressedTo', 'number', 'date', 'dueDate', 'currency', 'subtotal', 'discount', 'tax', 'rounding', 'total', 'bankAccount'] as const;
export type FieldName = typeof FIELD_NAMES[number];
/** The checks the answer key names now and that code runs in milestone 3. */
export const CHECKS = ['SUMS', 'TWO_READINGS', 'OURS', 'NEW', 'SUPPORTED', 'DATE', 'BALANCES'] as const;
export type Check = typeof CHECKS[number];

export type PaperReading = {
    kind: Kind; type: PaperType;
    fields: { name: FieldName; value: string; page: number; quote: string }[];
    lines: { description: string; cents: number; account: AccountCode | null }[];
    refers: { type: PaperType; number: string }[];
};

const paperType = z.enum(PAPER_TYPES as [PaperType, ...PaperType[]]);
/** Refuses a kind that does not fit the type, a field named twice and an amount with a fraction of a cent. */
export const paperReadingSchema: z.ZodType<PaperReading> = z.object({
    kind: z.enum(KINDS),
    type: paperType,
    fields: z.array(z.object({ name: z.enum(FIELD_NAMES), value: z.string(), page: z.number().int().min(1), quote: z.string() })),
    lines: z.array(z.object({
        description: z.string(),
        cents: z.number().int(),
        account: z.string().refine((code): code is AccountCode => (ACCOUNT_CODES as string[]).includes(code)).nullable(),
    })),
    refers: z.array(z.object({ type: paperType, number: z.string() })),
}).superRefine((reading, ctx) => {
    if (reading.type !== 'other' && KIND_OF[reading.type] !== reading.kind) ctx.addIssue({ code: 'custom', path: ['kind'], message: `${reading.type} is not ${reading.kind}` });
    const seen = new Set<string>();
    reading.fields.forEach((f, i) => {
        if (seen.has(f.name)) ctx.addIssue({ code: 'custom', path: ['fields', i, 'name'], message: `${f.name} is named twice` });
        seen.add(f.name);
    });
});

/** One line of a page as placed by position; a wide gap starts a new cell. */
export type TextLine = { page: number; cells: string[] };
export type PaperSources = { text: TextLine[] | null; scan: TextLine[]; seconds: { text: number; scan: number } };
/** The text layer when the file has one, otherwise the lines read from the scan. */
export const linesFor = (s: PaperSources): TextLine[] => s.text ?? s.scan;
/**
 * The codes a reader gives when it looked at the paper and found nothing it can read: the rules reader when no label it
 * knows is on the page, a model reader when its grounded answer keeps no field and no line. Only these are a refusal.
 */
export const REFUSALS = ['NO_KNOWN_LABELS', 'NOTHING_READABLE'] as const;
/** `seconds` is getting the lines it used plus reading them. `cannot` is a code when there is no reading. */
export type PaperAttempt = { reading: PaperReading | null; cannot: string | null; faults: string[]; seconds: number; usd: number | null; inputTokens: number | null; outputTokens: number | null; retryAfterSeconds: number | null };
/** `revision` names the saved answers of a model. Null means it costs nothing and is always read again. */
export type PaperReader = { name: 'rules' | 'groq'; revision: string | null; read(sources: PaperSources): Promise<PaperAttempt> };
