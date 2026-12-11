import { NextResponse, type NextRequest } from 'next/server';
import { workspaceEnabled } from '@/lib/server/workspace/store';
import { contentSecurityPolicy, makeNonce, NONCE_HEADER } from '@/lib/security/csp';

/**
 * SAIC users only: with the workspace on, every page and API needs a session, except signing in and joining.
 * This is the optimistic check (is there a session cookie at all); every data route also verifies the session, the role
 * and the organization in the database, so an ended or forged cookie gets nothing. With the workspace off, nothing changes.
 *
 * Every answer also carries the Content Security Policy with a fresh nonce. A request that goes through hands the same
 * nonce and policy to the page render, where Next.js stamps its own scripts with it and the root layout stamps the
 * theme script.
 */
const OPEN_PAGES = new Set(['/sign-in', '/join']);
const OPEN_APIS = new Set(['/api/workspace/sign-in', '/api/workspace/join', '/api/workspace/session', '/api/workspace/sign-out']);

function signInGate(request: NextRequest): NextResponse | null {
    if (!workspaceEnabled()) return null;
    const { pathname } = request.nextUrl;
    if (OPEN_PAGES.has(pathname) || OPEN_APIS.has(pathname) || request.cookies.has('fingence_session')) return null;
    if (pathname.startsWith('/api/')) return NextResponse.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.redirect(new URL('/sign-in', request.url));
}

export function proxy(request: NextRequest) {
    const nonce = makeNonce();
    const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV === 'development');
    let response = signInGate(request);
    if (!response) {
        const headers = new Headers(request.headers);
        headers.set(NONCE_HEADER, nonce);
        headers.set('Content-Security-Policy', policy);
        response = NextResponse.next({ request: { headers } });
    }
    response.headers.set('Content-Security-Policy', policy);
    return response;
}

export const config = {
    // The logo (public/branding) stays public so the sign-in page can show it; sample documents still need a session.
    matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|branding/).*)'],
};
