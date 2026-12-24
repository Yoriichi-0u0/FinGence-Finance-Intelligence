/**
 * The March and quarter samples with their one far-too-large payment made to another payee, one that was never paid before. Every
 * figure, date, reference and count stays the same, so a test that needs a month with nothing (or one thing) open has one.
 * The samples as they are, with that payment to check, are in tests/demo/pipeline.test.ts and multi-period.test.ts.
 */
const LARGE: [amount: string, payee: RegExp, other: string][] = [['6850.00', /borneo fresh supplies/gi, 'Harvest Wholesale Market'], ['4860.00', /tiong flour mills/gi, 'Harvest Wholesale Market']];
export const quiet = (text: string) => text.split('\n').map(line => { const hit = LARGE.find(([amount, payee]) => line.includes(amount) && new RegExp(payee.source, 'i').test(line)); return hit ? line.replace(hit[1], m => (m === m.toUpperCase() ? hit[2].toUpperCase() : hit[2])) : line; }).join('\n');
export const quietBytes = (bytes: Uint8Array) => new TextEncoder().encode(quiet(new TextDecoder().decode(bytes)));
