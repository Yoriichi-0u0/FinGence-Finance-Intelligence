import type { Planted } from '../inbox/company';

export type CaseKind = Planted['kind'];
export type Case = { kind: CaseKind; /** In the address of the page. */ slug: string; title: string; /** What FinGence does with it, in one sentence. */ shows: string };
/** In the order in which they are shown: first what everybody knows from an office. */
export const CASES: readonly Case[] = [
    { kind: 'PAID_TWICE', slug: 'paid-twice', title: 'An invoice paid twice', shows: 'Knows an invoice that was paid already, by its number and its amount.' },
    { kind: 'PAID_BACK', slug: 'paid-back', title: 'Paid twice, and paid back', shows: 'Stops asking by itself once the whole amount is back and in the books.' },
    { kind: 'LOOKALIKE', slug: 'look-alike', title: 'A name slightly off', shows: 'Compares every new name with the suppliers it knows.' },
    { kind: 'STRANGER', slug: 'unknown-payee', title: 'A payment to someone new', shows: 'Asks for the paper when the books do not hold a payment.' },
    { kind: 'BOOKED_LATE', slug: 'booked-late', title: 'The invoice turns up later', shows: 'Closes the question on the morning the books catch up.' },
    { kind: 'FAR_ABOVE', slug: 'far-above', title: 'Far more than usual', shows: 'Compares a payment with everything the same payee was paid before.' },
    { kind: 'RENT_TWICE', slug: 'rent-twice', title: 'The rent, twice in a month', shows: 'Knows what goes out once a month, and sees when it goes out again.' },
    { kind: 'RENT_ROSE', slug: 'rent-rose', title: 'The rent went up', shows: 'Puts the amount at the bank beside the one in the books.' },
    { kind: 'SPLIT', slug: 'split', title: 'One purchase in three payments', shows: 'Adds up what went to one seller within days.' },
    { kind: 'SENT_AGAIN', slug: 'sent-again', title: 'The same amount, days later', shows: 'Sees an odd amount go out again, also without an invoice number.' },
    { kind: 'NOT_RECEIVED', slug: 'not-received', title: 'Money that never arrived', shows: 'Finds what only the books have, and the bank never got.' },
    { kind: 'UNKNOWN_RECEIPT', slug: 'unknown-receipt', title: 'Money from someone unknown', shows: 'Asks where the money came from before anyone calls it a sale.' },
    { kind: 'WRONG_AMOUNT', slug: 'swapped-digits', title: 'Two digits swapped', shows: 'Prepares the correction, for Finance to post.' },
    { kind: 'BOOKED_TWICE', slug: 'booked-twice', title: 'Written down twice', shows: 'Prepares the entry that takes the extra one out again, for Finance to post.' },
    { kind: 'ONE_FOR_TWO', slug: 'one-for-two', title: 'One transfer, two invoices', shows: 'Matches one amount at the bank with two entries.' },
    { kind: 'FORGOTTEN', slug: 'forgotten', title: 'A sale nobody wrote down', shows: 'Knows the customer from earlier payments, and prepares the entry for Finance to post.' },
];
export const caseOf = (slug: string): Case | null => CASES.find(c => c.slug === slug) ?? null;
