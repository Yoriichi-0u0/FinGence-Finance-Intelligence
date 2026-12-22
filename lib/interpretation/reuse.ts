/**
 * A layout AI already read, tried on another file of the same run. Banks print every month the same way, so the second
 * month needs no second model call when its column headings are exactly the same. This only builds a PROPOSAL, as a model
 * would: every gate then judges it on this file's own rows, and if one fails, the model is asked as for any new layout.
 *
 * What a proposal says about the business, the currency and the period is quoted from the first file. Here each of them must
 * be printed on this file too, behind the same words. Anything that is not found there means no proposal.
 */
import { parseProposal, type LayoutProposal } from './contracts';
import type { Table } from './evidence';

type Evidence = { line: number; literal: string };
const textOf = (table: Table, line: number) => (table.rows[line] ?? []).join(' ');
const sameRow = (a: string[], b: string[]) => a.length === b.length && a.every((c, i) => c === b[i]);
/** The first and only place `part` sits on a line, with the words around it. */
function around(text: string, part: string) { const at = text.indexOf(part); return at < 0 || text.indexOf(part, at + 1) >= 0 ? null : { before: text.slice(0, at), after: text.slice(at + part.length) }; }

/** The same value, behind the same words. "DEMO-003" is not found in "DEMO-0031": what follows it must start the same way. */
function same(from: Table, e: Evidence, to: Table): Evidence | null {
    const there = around(textOf(from, e.line), e.literal);
    if (!there) return null;
    const lines = to.rows.flatMap((_, line) => { const here = around(textOf(to, line), e.literal); return here && here.before === there.before && here.after.charAt(0) === there.after.charAt(0) ? [line] : []; });
    // With no words before it, the line itself is all that says what it is.
    const line = there.before.trim() ? lines.length === 1 ? lines[0] : undefined : lines.includes(e.line) ? e.line : undefined;
    return line === undefined ? null : { line, literal: e.literal };
}
/** The period differs from month to month: whatever this file prints behind the same words. The gates hold it against the dates. */
function period(from: Table, e: Evidence, to: Table, header: number): Evidence | null {
    const there = around(textOf(from, e.line), e.literal);
    if (!there) return null;
    const labelled = !!there.before.trim(), lines = to.rows.slice(0, header).flatMap((_, line) => textOf(to, line).startsWith(there.before) && (labelled || line === e.line) ? [line] : []);
    if (lines.length !== 1) return null;
    const rest = textOf(to, lines[0]).slice(there.before.length), literal = (there.after && rest.endsWith(there.after) ? rest.slice(0, -there.after.length) : rest).trim();
    return literal && literal.length <= 160 ? { line: lines[0], literal } : null;
}

/** The proposal for `to`, made from the one that `from` was read with, or null when the two are not clearly the same layout. */
export function reuseProposal(from: Table, proposal: unknown, to: Table): LayoutProposal | null {
    const parsed = parseProposal(proposal);
    if (!parsed.success || parsed.data.role === 'UNSUPPORTED') return null;
    const p = parsed.data, heading = from.rows[p.headerLine] ?? [];
    const found = to.rows.flatMap((r, line) => sameRow(r, heading) ? [line] : []);
    if (found.length !== 1) return null;
    const scope: LayoutProposal['scope'] = { businessId: null, businessName: null, currency: null, statementPeriod: null };
    for (const key of Object.keys(scope) as (keyof typeof scope)[]) {
        const e = p.scope[key];
        if (!e) continue;
        const here = key === 'statementPeriod' ? period(from, e, to, found[0]) : same(from, e, to);
        if (!here) return null;
        scope[key] = here;
    }
    return { ...p, headerLine: found[0], scope };
}
