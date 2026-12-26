import { expect, it, vi } from 'vitest';

/** A session that ends sends the person to sign in. Whatever this tab still holds is then from before, so the page loads anew. */
it('a tab that showed the app starts afresh on the sign-in pages, and only then', async () => {
    vi.resetModules();
    const { startsAfresh } = await import('../../lib/workspace/auth-pages');
    expect(['/sign-in', '/reset-password', '/sign-in'].map(startsAfresh)).toEqual([false, false, false]);
    expect(['/', '/data'].map(startsAfresh)).toEqual([false, false]);
    expect(['/sign-in', '/join', '/reset-password'].map(startsAfresh)).toEqual([true, true, true]);
});
