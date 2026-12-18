/**
 * The cloth before it is woven: the bank's records on one sheet and the books' on another, each in the place it has in the
 * finished cloth. Laid over each other they make it, apart from what the books hold wrongly (`replaced`), which gives way
 * to the entry prepared for it (`prepared`).
 */
import { strandsOf, type Layout, type Strand } from './layout';

export type Sheets = { bank: Strand[]; books: Strand[]; replaced: Strand[]; prepared: Strand[] };
export function sheetsOf(l: Layout): Sheets {
    const held = l.marks.map(m => ({ ...m, halves: m.held })), drafted = (m: Layout['marks'][number]) => m.stitch.kind === 'drafted';
    return {
        bank: strandsOf(held, -1), books: strandsOf(held.filter(m => !drafted(m)), 1),
        replaced: strandsOf(held.filter(drafted), 1), prepared: strandsOf(l.marks.filter(drafted), 1),
    };
}
