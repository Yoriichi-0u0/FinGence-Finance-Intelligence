import 'server-only';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * scrypt (N=2^16, r=8, p=2, 64-byte key), stored as `scrypt$16$2$<salt>$<key>`. The database only ever sees this string.
 * Hashes made before v11 have no cost in them (`scrypt$<salt>$<key>`, N=2^14, p=1): they still work, and the next sign-in
 * stores a new one.
 */
type Cost = { log2: number; p: number };
const NOW: Cost = { log2: 16, p: 2 }, BEFORE: Cost = { log2: 14, p: 1 };
const derive = (password: string, salt: string, { log2, p }: Cost) => new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 64, { N: 2 ** log2, r: 8, p, maxmem: 192 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));

export const PASSWORD_RULE = 'Use 12 to 128 characters.';
export const passwordAcceptable = (password: unknown): password is string => typeof password === 'string' && [...password].length >= 12 && [...password].length <= 128;

export async function hashPassword(password: string) {
    const salt = randomBytes(16).toString('base64url');
    return `scrypt$${NOW.log2}$${NOW.p}$${salt}$${(await derive(password, salt, NOW)).toString('base64url')}`;
}
function read(stored: string): { cost: Cost; salt: string; key: string } | null {
    const parts = stored.split('$');
    if (parts[0] !== 'scrypt') return null;
    if (parts.length === 3 && parts[1] && parts[2]) return { cost: BEFORE, salt: parts[1], key: parts[2] };
    // Only the cost this code writes: a stored string never chooses how much work the server does.
    return parts.length === 5 && parts[1] === String(NOW.log2) && parts[2] === String(NOW.p) && parts[3] && parts[4] ? { cost: NOW, salt: parts[3], key: parts[4] } : null;
}
/** Whether a hash was made at an earlier, lower cost. */
export const needsRehash = (stored: string) => read(stored)?.cost === BEFORE;
/**
 * Verifies against a stored hash, or against a fixed dummy when there is none. Both costs are always worked out, so an
 * unknown email, an old hash and a new one take the same time.
 */
const DUMMY = `scrypt$${NOW.log2}$${NOW.p}$AAAAAAAAAAAAAAAAAAAAAA$${'A'.repeat(86)}`;
export async function verifyPassword(password: string, stored: string | null) {
    const hash = read(stored ?? DUMMY);
    if (!hash) return false;
    const [actual] = await Promise.all([derive(password, hash.salt, hash.cost), derive(password, hash.salt, hash.cost === NOW ? BEFORE : NOW)]), expected = Buffer.from(hash.key, 'base64url');
    return stored !== null && expected.length === actual.length && timingSafeEqual(expected, actual);
}
