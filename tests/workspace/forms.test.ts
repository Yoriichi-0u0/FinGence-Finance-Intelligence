import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * Sign-in, joining and changing a password say what is wrong only after a person has used a field (Chrome's Modern Web
 * Guidance: validate input after interaction, required-field feedback; the GOV.UK error summary). A hint sits above its
 * field, where a phone's keyboard cannot cover it, and is read with it. Nothing is red or invalid when the page opens.
 */
vi.mock('next/navigation', () => ({ usePathname: () => '/sign-in', useRouter: () => ({ push: () => undefined }) }));
const { WorkspaceContext } = await import('../../components/workspace/context');
const { SignIn, Join, ResetPassword } = await import('../../components/workspace/access');
const { AccountPage } = await import('../../components/workspace/account');
const { problemWith } = await import('../../components/workspace/form-checks');

const session = { email: 'pat.lee@saic-test.invalid', role: 'FINANCE', organization: { name: 'SAIC' }, processing: { paused: false, reason: null, since: null }, ai: { enabled: true } };
const html = (child: ReactNode, signedIn = false) => renderToStaticMarkup(createElement(WorkspaceContext.Provider, {
    value: { enabled: true, loading: false, session: signedIn ? session : null, viewRole: null, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined } as never,
}, child));
const FORMS = { 'sign-in': () => html(createElement(SignIn)), join: () => html(createElement(Join)), reset: () => html(createElement(ResetPassword)), account: () => html(createElement(AccountPage), true) };
const inputs = (markup: string) => [...markup.matchAll(/<input\b[^>]*>/g)].map(m => m[0]);
// React keeps some attribute names camel-cased in static markup (autoComplete, noValidate), so match either case.
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)?.[1];

describe.each(Object.entries(FORMS))('the %s form when it opens', (_, render) => {
    const markup = render(), fields = inputs(markup);
    it('checks fields itself, so it can say what is wrong in words and lead to it', () => {
        expect(fields.length).toBeGreaterThanOrEqual(2);
        expect(markup).toMatch(/<form[^>]*\snoValidate=""/);
    });
    it('names every field with its own label', () => {
        for (const field of fields) expect(markup).toContain(`for="${attr(field, 'id')}"`);
    });
    it('shows nothing as wrong yet: no invalid field, no error text, no summary', () => {
        for (const field of fields) expect(attr(field, 'aria-invalid')).toBeUndefined();
        expect(markup).not.toMatch(/id="[^"]*-error"/);
        expect(markup).not.toContain('There is a problem');
    });
    it('puts a hint above its field and reads it with the field', () => {
        for (const field of fields.filter(f => attr(f, 'aria-describedby'))) {
            for (const hint of attr(field, 'aria-describedby')!.split(' ')) {
                const at = markup.indexOf(`id="${hint}"`);
                expect(at, hint).toBeGreaterThan(-1);
                expect(at, hint).toBeLessThan(markup.indexOf(field));
            }
        }
    });
});

describe('the password rule', () => {
    it('is a hint above each new password, not words inside the label', () => {
        for (const render of [FORMS.join, FORMS.reset, FORMS.account]) {
            const markup = render(), field = inputs(markup).find(f => attr(f, 'autocomplete') === 'new-password')!;
            const hint = attr(field, 'aria-describedby');
            expect(hint).toBeTruthy();
            expect(markup).toMatch(new RegExp(`id="${hint}"[^>]*>[^<]*12 to 128 characters`));
        }
    });
});

describe('what a password manager saves', () => {
    it('is the email beside the new password, never the one-time code', () => {
        for (const render of [FORMS.join, FORMS.reset]) {
            const all = inputs(render()), first = all.findIndex(f => attr(f, 'type') === 'password');
            expect([attr(all[first - 1], 'type'), attr(all[first - 1], 'autocomplete'), attr(all[first], 'autocomplete')]).toEqual(['email', 'username', 'new-password']);
            expect(all.filter(f => attr(f, 'autocomplete') === 'username')).toHaveLength(1);
            expect(attr(all.find(f => /-code$/.test(attr(f, 'id')!))!, 'autocomplete')).toBe('off');
        }
    });
});

describe('a forgotten password', () => {
    const page = FORMS['sign-in'](), said = page.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    it('has a way back on the sign-in page: whom to ask, and where to enter the code', () => {
        expect(said).toMatch(/Forgot your password\?.*Ask your Admin for a reset code/);
        expect(page).toContain('href="/reset-password"');
        // Quiet: closed until someone needs it.
        expect(page).toMatch(/<details(?![^>]*\sopen)/);
    });
});

describe('what a field says is wrong', () => {
    it('asks for what is missing', () => {
        expect(problemWith('email', '')).toBe('Enter your email address');
        expect(problemWith('password', '')).toBe('Enter your password');
        expect(problemWith('code', '  ')).toBe('Enter your invitation code');
        expect(problemWith('reset', '  ')).toBe('Enter your reset code');
        expect(problemWith('current', '')).toBe('Enter your current password');
        expect(problemWith('new', '')).toBe('Enter a new password');
        expect(problemWith('repeat', '', { new: 'a long enough password' })).toBe('Repeat the new password');
    });
    it('says how to put it right', () => {
        expect(problemWith('email', 'pat.lee')).toBe('Enter an email address like name@example.com');
        expect(problemWith('new', 'short')).toBe('Choose a password of 12 to 128 characters.');
        expect(problemWith('new', 'x'.repeat(129))).toBe('Choose a password of 12 to 128 characters.');
        expect(problemWith('repeat', 'one password here', { new: 'another password' })).toBe('The two passwords are different.');
        expect(problemWith('new', 'the same password', { current: 'the same password' })).toBe('The new password is the same as the current one. Choose a different one.');
    });
    it('counts characters as people see them, not code units', () => {
        expect(problemWith('new', '🔒'.repeat(12))).toBeNull();
    });
    it('is nothing once the value is right', () => {
        expect(problemWith('email', 'pat.lee@saic-test.invalid')).toBeNull();
        expect(problemWith('password', 'anything')).toBeNull();
        expect(problemWith('repeat', 'twelve chars ok', { new: 'twelve chars ok' })).toBeNull();
    });
});

describe('how a wrong field looks', () => {
    const css = readFileSync('app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    it('turns its border to the bad colour only after use, by the browser or by the check, in step', () => {
        expect(css).toMatch(/:user-invalid[^{]*\[aria-invalid="true"\]|\[aria-invalid="true"\][^{]*:user-invalid/);
        expect(css).toMatch(/(:user-invalid|\[aria-invalid="true"\])[^{]*\{[^}]*border-color:\s*var\(--bad\)/);
        expect(css).not.toMatch(/(^|[\s,}])input:invalid\s*[,{]/m);
    });
    it('beats the field\'s own border utility, so the rule sits outside every cascade layer', () => {
        const at = css.search(/input:user-invalid/);
        expect(at).toBeGreaterThan(-1);
        const before = css.slice(0, at);
        expect(before.split('{').length - before.split('}').length, 'open blocks around the rule').toBe(0);
    });
    it('is never red without words: a field the form empties itself starts neutral again', () => {
        // The browser's `required` keeps a touched, emptied field :user-invalid (only a form reset clears that), so a
        // password cleared after a failed sign-in would turn red with no error. The check says what is required instead.
        for (const render of Object.values(FORMS)) {
            for (const field of inputs(render())) {
                expect(field).not.toMatch(/\srequired=""/);
                expect(attr(field, 'aria-required')).toBe('true');
            }
        }
        const source = readFileSync('components/workspace/form-checks.tsx', 'utf8');
        expect(source).toMatch(/setCustomValidity\(error \?\? ''\)/);
    });
    it('says it in words with an icon too, never colour alone', () => {
        const source = readFileSync('components/workspace/form-checks.tsx', 'utf8');
        expect(source).toMatch(/CircleAlert/);
        expect(source).toMatch(/-error`/);
    });
});
