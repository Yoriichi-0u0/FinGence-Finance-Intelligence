import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * The calls Vercel makes by itself (vercel.json). It sends CRON_SECRET with each; without that secret set there is no such address, so nobody
 * outside can start one. Null when the call may go on.
 */
const digest = (v: string) => createHash('sha256').update(v).digest();
export function cronRefusal(request: Request, secret: string | undefined): Response | null {
    if (!secret || secret.length < 16) return new Response('Not found', { status: 404 });
    return timingSafeEqual(digest(request.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`)) ? null : Response.json({ code: 'FORBIDDEN' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
}
