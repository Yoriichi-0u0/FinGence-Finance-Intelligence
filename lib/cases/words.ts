import type { CaseKind } from './list';

/**
 * What Claude really said about these payments, recorded once from the morning check on the same papers, so a story shows the agent's own words and
 * still costs nothing to read. Whole sentences, word for word. Left out are those that only repeat what the page shows already, and one that was wrong: for the rent that went up,
 * Claude called a payment of December the latest one, though January had two more. That text comes from the month-end check of the same morning,
 * because the first one did not pass FinGence's check. A test holds every amount and date in them against the papers.
 */
export type Recorded = { /** The model, and the day it was asked. */ by: string; on: string; sentences: string[] };
const by = 'Claude Opus 5.5', on = '2026-12-29';
export const RECORDED: Partial<Record<CaseKind, Recorded>> = {
    PAID_TWICE: { by, on, sentences: [
        "The bank also shows MYR 672.25 paid to the same payee on 1 February 2027, with the same invoice number in its description.",
    ] },
    PAID_BACK: { by, on, sentences: [
        "Its bank description names the same invoice as an earlier payment of MYR 410.10 to the same payee on 7 January 2027.",
    ] },
    LOOKALIKE: { by, on, sentences: [
        "Payments to this exact name in February 2026 to February 2027: 1, while Beras Demo Trading was paid 42 times, most recently MYR 952.86 on the same day and MYR 1,077.64 on 5 February 2027, almost the same amount as this payment.",
    ] },
    STRANGER: { by, on, sentences: [
        "I looked back over February 2026 to January 2027 for this payee, and the bank shows no earlier payments to it (payments found: 0), so this is a payee not seen before.",
    ] },
    BOOKED_LATE: { by, on, sentences: [
        "Earlier payments to this payee in January 2026 to November 2026: 0, so this is a new name in the records and not a gap beside a regular payment.",
    ] },
    FAR_ABOVE: { by, on, sentences: [
        "What stands out is the size: the latest earlier payment to this payee was MYR 162.47 on 4 March 2027.",
    ] },
    RENT_TWICE: { by, on, sentences: [
        "The latest earlier payment to this payee was MYR 3,200.00 on 4 January 2027, and the ones before it went out on 2 December 2026 and 2 November 2026, each for MYR 3,200.00.",
    ] },
    RENT_ROSE: { by, on, sentences: [
        "This is the MYR 3,520.00 paid to Padungan Demo Properties on 2 February 2027, and the books do not confirm this amount.",
    ] },
    SPLIT: { by, on, sentences: [
        "What stands out is the timing: the bank also shows MYR 2,786.55 on 18 February 2027 and MYR 2,746.15 on 19 February 2027 to this payee, and across February 2026 to February 2027 these are its only payments, MYR 8,314.44 together.",
    ] },
    SENT_AGAIN: { by, on, sentences: [
        "The bank describes both payments the same way, as an urgent order with no invoice number. The payment before them, MYR 906.32 on 1 April 2027, names an invoice.",
    ] },
    NOT_RECEIVED: { by, on, sentences: [
        "The closest bank records are MYR 5,679.22 on 23 March 2027 and MYR 5,710.17 on 4 February 2027, and neither passes the test against this entry.",
    ] },
    UNKNOWN_RECEIPT: { by, on, sentences: [
        "Earlier money received from this payee in January 2026 to December 2026: 0.",
    ] },
};
