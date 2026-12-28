import { NextResponse, type NextRequest } from 'next/server';
import { signedLinksAt } from '@/lib/server/files/store';
import { workspaceEnabled } from '@/lib/server/workspace/store';
import { SAMPLE_FILES } from '@/lib/showcase/files';
import { AUTH_PAGES } from '@/lib/workspace/auth-pages';
import { contentSecurityPolicy, makeNonce, NONCE_HEADER } from '@/lib/security/csp';

/**
 * SAIC users only: with the workspace on, every page and API needs a session, except signing in, joining, resetting a
 * forgotten password, and the public page (/welcome), which shows a fictional sample and reads no one's data.
 * This is the optimistic check (is there a session cookie at all); every data route also verifies the session, the role
 * and the organization in the database, so an ended or forged cookie gets nothing. With the workspace off, nothing changes.
 *
 * Every answer also carries the Content Security Policy with a fresh nonce. A request that goes through hands the same
 * nonce and policy to the page render, where Next.js stamps its own scripts with it and the root layout stamps the
 * theme script.
 */
const OPEN_PAGES = new Set([...AUTH_PAGES, '/welcome']);
/** What makes FinGence an app on a home screen. A browser reads them without a session, and they hold nothing of anyone. */
const APP_FILES = ['/manifest.webmanifest', '/sw.js'];
/** The three fictional documents the public page checks in the visitor's browser. Every other sample still needs a session. */
const OPEN_FILES = new Set([...SAMPLE_FILES.map(name => `/demo/${name}`), ...APP_FILES]);
/** The calls Vercel makes by itself have no session and bring their own secret (lib/server/cron.ts). */
const OPEN_APIS = new Set(['/api/workspace/sign-in', '/api/workspace/join', '/api/workspace/reset-password', '/api/workspace/session', '/api/workspace/sign-out', '/api/health', '/api/cron/morning', '/api/cron/notices']);

function signInGate(request: NextRequest): NextResponse | null {
    // Switched on but not set up (a missing or mistyped address or key): outside development that closes the app, never opens it.
    if (!workspaceEnabled() && process.env.FINGENCE_WORKSPACE === '1' && (process.env.VERCEL || process.env.NODE_ENV === 'production')) return new NextResponse('FinGence is not set up correctly. Please tell its administrator.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
    if (!workspaceEnabled()) return null;
    const { pathname } = request.nextUrl;
    if (OPEN_PAGES.has(pathname) || OPEN_FILES.has(pathname) || OPEN_APIS.has(pathname) || request.cookies.has('fingence_session')) return null;
    if (pathname.startsWith('/api/')) return NextResponse.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    // The main address introduces FinGence to someone who is not signed in; any page inside it, and the app on a home screen, asks them to sign in.
    return NextResponse.redirect(new URL(pathname === '/' && !request.nextUrl.searchParams.has('app') ? '/welcome' : '/sign-in', request.url));
}

export function proxy(request: NextRequest) {
    const nonce = makeNonce();
    const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV === 'development', signedLinksAt());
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
