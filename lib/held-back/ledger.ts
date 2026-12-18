import Papa from 'papaparse';
import { toCents, validDate } from '../poc-anomalies/source';
import type { HeldRow } from './rows';

export type LedgerLine = { line: number; raw: Record<string, string> };
const MONEY = /^\d{1,12}\.\d{2}$/, SIGNED = /^-?\d{1,12}\.\d{2}$/;

/**
 * The second reader of a cash-account ledger, for independent verification (#191). It is written apart from the cash
 * normalizer on purpose: it parses the text by column name and checks each row on its own, and the pipeline compares
 * the lines it holds back and the totals of the rows it keeps with the normalizer's. A row is held back when its entry
 * ID is blank or repeats a kept one, its business or currency is missing, its date is not a calendar date, it is not
 * cash account 1000-BANK, a debit or credit is not a non-negative amount with two decimals, both sides are filled, or
 * the signed column is not debit minus credit; also when it has the wrong number of cells or a cell over 2000 characters.
 */
export function readLedgerIndependently(text: string): { rows: LedgerLine[]; heldBack: HeldRow[] } {
    const parsed = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
    const ragged = new Set(parsed.errors.filter(e => e.type === 'FieldMismatch').map(e => e.row));
    const rows: LedgerLine[] = [], heldBack: HeldRow[] = [], kept = new Set<string>();
    parsed.data.forEach((r, index) => {
        const line = index + 2, get = (k: string) => typeof r[k] === 'string' ? r[k] : '';
        if (ragged.has(index)) { heldBack.push({ line, reason: 'wrong number of cells', recordId: null, date: null, reference: null, signedCents: null }); return; }
        const id = get('LedgerEntryID'), date = get('PostingDate'), debit = get('CashAccountDebitMYR'), credit = get('CashAccountCreditMYR'), signed = get('SignedCashMovementMYR'), reference = get('LedgerReference');
        const amounts = MONEY.test(debit) && MONEY.test(credit) && SIGNED.test(signed);
        const oneSide = amounts && (toCents(debit) === 0n || toCents(credit) === 0n);
        const balanced = oneSide && toCents(debit) - toCents(credit) === toCents(signed);
        const reason = id.trim() === '' ? 'no entry ID' : !get('BusinessID').trim() ? 'no business' : !/^[A-Z]{3}$/.test(get('Currency')) ? 'currency' : !validDate(date) ? 'date'
            : get('CashAccount') !== '1000-BANK' ? 'not the cash account' : !amounts ? 'amounts' : !oneSide ? 'both sides' : !balanced ? 'signed column'
            : Object.values(r).some(v => typeof v === 'string' && v.length > 2000) ? 'cell length' : kept.has(id) ? 'repeated entry ID' : null;
        if (reason) { heldBack.push({ line, reason, recordId: id.trim() ? id : null, date: validDate(date) ? date : null, reference: reference.trim() ? reference : null, signedCents: balanced ? toCents(signed).toString() : null }); return; }
        kept.add(id);
        rows.push({ line, raw: r });
    });
    return { rows, heldBack };
}
