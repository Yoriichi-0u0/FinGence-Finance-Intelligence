import type { Piece, Pair } from './drawn';
import type { CaseKind } from './list';
import type { Ending } from './index';

/**
 * How each case ends, its day and its shape, for the overview, which has to be there at once: working out all sixteen takes a second and more.
 * Written down, so `tests/cases/pages.test.ts` holds every line of it against the story itself.
 */
export type Glance = { how: Ending['how']; day: string; /** The last day the story shows. */ last: string; pairs: Pick<Pair, 'bank' | 'books'>[]; /** Instead of the two sides: the words or figures that are easily confused, */ letters?: [known: string, now: string]; /** or the last payments to the same payee, before this one. */ before?: number[] };
const piece = (as: Piece['as'], into = false) => (...cents: number[]): Piece[] => cents.map((c, i) => ({ id: `${as}${i}`, cents: c, in: into, as }));
const it = piece('this'), other = piece('plain'), extra = piece('extra'), into = piece('this', true);
export const GLANCE: Record<CaseKind, Glance> = {
    PAID_TWICE: { how: 'PERSON', day: '2027-02-08', last: '2027-02-15', pairs: [{ bank: other(67225), books: other(67225) }, { bank: it(67225), books: [] }] },
    PAID_BACK: { how: 'PAPERS', day: '2027-01-15', last: '2027-01-25', pairs: [{ bank: other(41010), books: other(41010) }, { bank: it(41010), books: [] }] },
    LOOKALIKE: { how: 'PERSON', day: '2027-02-15', last: '2027-02-17', letters: ['Trading', 'Tarding'], pairs: [{ bank: it(107754), books: [] }] },
    STRANGER: { how: 'PERSON', day: '2027-02-05', last: '2027-02-12', pairs: [{ bank: it(323004), books: [] }] },
    BOOKED_LATE: { how: 'PAPERS', day: '2027-01-12', last: '2027-01-18', pairs: [{ bank: it(274055), books: [] }] },
    FAR_ABOVE: { how: 'PERSON', day: '2027-03-10', last: '2027-03-15', before: [22468, 13221, 17264, 17251, 17945, 20517, 14586, 16247], pairs: [{ bank: it(614008), books: other(614008) }] },
    RENT_TWICE: { how: 'PERSON', day: '2027-01-18', last: '2027-01-20', pairs: [{ bank: other(320000), books: other(320000) }, { bank: it(320000), books: [] }] },
    RENT_ROSE: { how: 'PERSON', day: '2027-02-02', last: '2027-02-05', pairs: [{ bank: it(352000), books: other(320000) }] },
    SPLIT: { how: 'PERSON', day: '2027-02-22', last: '2027-02-26', pairs: [{ bank: other(278655), books: other(278655) }, { bank: other(274615), books: other(274615) }, { bank: it(278174), books: other(278174) }] },
    SENT_AGAIN: { how: 'PERSON', day: '2027-04-07', last: '2027-04-12', pairs: [{ bank: other(152047), books: other(152047) }, { bank: it(152047), books: [] }] },
    NOT_RECEIVED: { how: 'PERSON', day: '2027-03-25', last: '2027-03-30', pairs: [{ bank: [], books: into(567087) }] },
    UNKNOWN_RECEIPT: { how: 'PERSON', day: '2027-01-07', last: '2027-01-11', pairs: [{ bank: into(323376), books: [] }] },
    WRONG_AMOUNT: { how: 'ALONE', day: '2027-01-21', last: '2027-01-22', letters: ['405.50', '450.50'], pairs: [{ bank: it(40550), books: [...other(40550), ...extra(4500)] }] },
    BOOKED_TWICE: { how: 'ALONE', day: '2027-02-08', last: '2027-02-09', pairs: [{ bank: it(26808), books: [...other(26808), ...extra(26808)] }] },
    ONE_FOR_TWO: { how: 'ALONE', day: '2027-01-08', last: '2027-01-09', pairs: [{ bank: it(60052), books: other(31684, 28368) }] },
    FORGOTTEN: { how: 'ALONE', day: '2027-02-12', last: '2027-02-13', pairs: [{ bank: into(234663), books: piece('made', true)(234663) }] },
};
/** The people a case reaches, counted once here, so the words of the page cannot say another number than its cards. */
export const countOf = (how: Ending['how']) => Object.values(GLANCE).filter(g => g.how === how).length;
