/**
 * The Content Security Policy (CSP) for every FinGence response. A fresh nonce per request lets only the scripts
 * Next.js and the root layout stamp with it run, so a script injected into a page is refused.
 *
 * Besides our own origin, it allows what browser OCR needs: tesseract.js runs its worker from a `blob:` URL, which
 * loads the OCR worker script and WebAssembly engine from cdn.jsdelivr.net (trusted through 'strict-dynamic', because
 * our own nonce-stamped code starts it) and fetches the English language data from there too; and, on the hosted app,
 * the signed links to saved documents, which History is redirected to (`documents`). Styles may be inline,
 * because a nonce does not cover the `style=""` attributes React renders on the server. Development also allows `eval`,
 * which React uses only there to rebuild server error stacks.
 */
export const NONCE_HEADER = 'x-nonce';
const OCR_CDN = 'https://cdn.jsdelivr.net';

export function makeNonce(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...bytes));
}

export function contentSecurityPolicy(nonce: string, development: boolean, documents: string | null = null): string {
    return [
        `default-src 'self'`,
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${development ? ` 'unsafe-eval'` : ''}`,
        `style-src 'self' 'unsafe-inline'`,
        `img-src 'self' blob: data:`,
        `font-src 'self'`,
        `connect-src 'self' ${OCR_CDN}${documents ? ` ${documents}` : ''}`,
        `worker-src 'self' blob:`,
        `object-src 'none'`,
        `base-uri 'self'`,
        `form-action 'self'`,
        `frame-ancestors 'none'`,
    ].join('; ');
}
