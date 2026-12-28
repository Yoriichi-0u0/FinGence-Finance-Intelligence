import type { CashClassification } from '../cash-classification/classify';

/** Money as a river: every category it came from on one side, every one it went to on the other, and what stayed or was taken from the balance. */
export type Branch = { name: string; cents: bigint; /** `rest`: smaller ones together. `balance`: what stayed in the bank, or was taken from it. */ kind: 'category' | 'rest' | 'balance'; of: number };
export type River = { from: Branch[]; to: Branch[]; total: bigint };
const MOST = 7;
const few = (list: Branch[]) => { const sorted = [...list].sort((a, b) => (b.cents > a.cents ? 1 : b.cents < a.cents ? -1 : a.name.localeCompare(b.name))); if (sorted.length <= MOST) return sorted; const rest = sorted.slice(MOST - 1); return [...sorted.slice(0, MOST - 1), { name: `${rest.length} smaller ones`, cents: rest.reduce((s, b) => s + b.cents, 0n), kind: 'rest' as const, of: rest.length }]; };

/** A share in words, rounded to a tenth of a percent on the exact cents. */
export function shareOf(cents: bigint, of: bigint): string {
    const tenths = (cents * 2_000n + of) / (of * 2n);
    return tenths || !cents ? `${tenths / 10n}.${tenths % 10n}%` : 'under 0.1%';
}

export function riverOf(k: CashClassification): River | null {
    const cats = k.current.categories, branch = (name: string, cents: bigint): Branch => ({ name, cents, kind: 'category', of: 1 });
    const from = cats.filter(c => BigInt(c.inCents) > 0n).map(c => branch(c.category, BigInt(c.inCents))), to = cats.filter(c => BigInt(c.outCents) < 0n).map(c => branch(c.category, -BigInt(c.outCents)));
    const sum = (l: Branch[]) => l.reduce((s, b) => s + b.cents, 0n), into = sum(from), out = sum(to), net = into - out;
    // It is only drawn when both sides add up to the movement the page states.
    if ((!into && !out) || net !== BigInt(k.current.netCents)) return null;
    const balance = (name: string, cents: bigint): Branch => ({ name, cents, kind: 'balance', of: 1 });
    return { from: [...few(from), ...(net < 0n ? [balance('From the balance', -net)] : [])], to: [...few(to), ...(net > 0n ? [balance('Stays in the bank', net)] : [])], total: into > out ? into : out };
}
