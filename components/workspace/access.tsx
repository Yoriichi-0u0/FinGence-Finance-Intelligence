'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorSummary, Field, useChecks } from './form-checks';
import { ArrowLeft, Calculator, KeyRound, LoaderCircle, LogIn, Sparkles, UserCheck } from 'lucide-react';
import { button, primaryButton } from '@/components/demo/shared';
import { plainMessage, ROLE_LABEL, useWorkspace, type WorkspaceRole } from './context';
import { ComingLater, PaperFlow } from './paper-flow';

const field = 'mt-1.5 block min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] focus-visible:border-[var(--brand)]';
const card = 'rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-panel)] sm:p-6';
const errorText = 'rounded-xl bg-[var(--bad-soft)] px-3 py-2 text-sm text-[var(--bad-ink)] ring-1 ring-inset ring-[var(--bad-line)]';

const POINTS = [
    { Icon: Calculator, text: 'Every figure is computed by fixed rules and checked against your books.' },
    { Icon: Sparkles, text: 'AI only suggests how a document is laid out. It never supplies an amount.' },
    { Icon: UserCheck, text: 'Each person sees what their role allows: Finance user, Admin or Superadmin.' },
];

/** Sign-in and joining stand on their own: the brand on one side, the form on the other (stacked on a phone). */
export function AuthLayout({ children }: { children: React.ReactNode }) {
    return <div className="min-h-dvh bg-[var(--canvas)] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section className="relative overflow-hidden bg-[var(--rail)] px-5 py-6 text-white max-lg:sticky max-lg:top-0 max-lg:z-20 sm:px-8 lg:flex lg:min-h-dvh lg:flex-col lg:justify-between lg:px-12 lg:py-12">
            <PaperFlow />
            <div className="relative flex items-center gap-3">
                <Image src="/branding/FinGence_Logo_96.png" width={44} height={44} alt="" unoptimized className="size-10 rounded-xl ring-1 ring-white/10 lg:size-11" />
                <span><span className="block text-[21px] font-semibold leading-6 tracking-[-0.03em]">FinGence</span><span className="block text-[11px] text-[var(--rail-muted)]">Finance + Intelligence</span></span>
            </div>
            <div className="relative mt-10 hidden max-w-md lg:block">
                <h2 className="text-[34px] font-semibold leading-[1.12] tracking-[-0.035em]">Finance and accounting papers, read by AI and checked by code.</h2>
                <ul className="mt-8 space-y-4">{POINTS.map(({ Icon, text }) => <li key={text} className="flex gap-3 text-[15px] leading-relaxed text-[var(--rail-ink)]/90"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.07] ring-1 ring-inset ring-white/10"><Icon aria-hidden="true" size={17} className="text-[var(--rail-mark)]" /></span><span className="pt-1.5">{text}</span></li>)}</ul>
                <ComingLater />
            </div>
            <p className="relative mt-10 hidden text-xs text-[var(--rail-muted)] lg:block">For SAIC users · by invitation only</p>
        </section>
        {/* The band stays at the top on a phone, so whatever takes the focus stops below it, with its label. */}
        <main className="flex justify-center px-4 py-8 sm:px-6 sm:py-12 lg:items-center max-lg:[&_:is(input,button,a)]:scroll-mt-32">
            <div className="w-full max-w-md">{children}</div>
        </main>
    </div>;
}

function Heading({ title, children }: { title: string; children: React.ReactNode }) {
    return <header className="mb-6"><h1 className="text-[28px] font-semibold leading-tight tracking-[-0.035em]">{title}</h1><p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{children}</p></header>;
}
// Everyone starts on Today: the team's latest work, or the first steps while there is none.
const HOME = '/';

async function post(path: string, body: unknown) {
    try {
        const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        return { ok: res.ok, body: await res.json().catch(() => null) as { code?: string; role?: WorkspaceRole; signedIn?: boolean } | null };
    } catch { return { ok: false, body: { code: 'WORKSPACE_UNAVAILABLE' } }; }
}

export function SignIn() {
    const workspace = useWorkspace(), router = useRouter();
    const [email, setEmail] = useState(''), [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
    const checks = useChecks([{ name: 'email', id: 'email', value: email, set: setEmail }, { name: 'password', id: 'password', value: password, set: setPassword }]);
    async function submit(event: React.FormEvent) {
        event.preventDefault(); setError(null);
        if (!checks.ready()) return;
        setBusy(true);
        const result = await post('/api/workspace/sign-in', { email, password });
        setPassword(''); checks.forget('password');
        if (result.ok && result.body?.role) { await workspace.refresh(); router.push(HOME); return; }
        setError(plainMessage(result.body?.code)); setBusy(false);
    }
    if (workspace.session) return <>
        <Heading title="You are signed in">As <strong className="text-[var(--ink)]">{workspace.session.email}</strong> ({ROLE_LABEL[workspace.session.role]}) at {workspace.session.organization.name}.</Heading>
        <div className="flex flex-wrap gap-2"><Link href={HOME} className={primaryButton}>Continue</Link><button type="button" className={button} onClick={() => void workspace.signOut()}>Sign out</button></div>
    </>;
    return <>
        <Heading title="Sign in">FinGence is for SAIC users. Use the account your administrator set up for you.</Heading>
        <form noValidate className={`${card} space-y-4`} onSubmit={e => void submit(e)}>
            {workspace.ended ? <p role="status" className="rounded-xl bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)] ring-1 ring-inset ring-[var(--warn-line)]">Your session has ended. Please sign in again.</p> : null}
            <ErrorSummary errors={checks.errors} />
            <Field label="Email" inputClassName={field} type="email" autoComplete="username" required {...checks.bind('email')} />
            <Field label="Password" inputClassName={field} type="password" autoComplete="current-password" required {...checks.bind('password')} />
            {error ? <p role="alert" className={errorText}>{error}</p> : null}
            <button type="submit" className={`${primaryButton} w-full justify-center`} disabled={busy}>{busy ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <LogIn aria-hidden="true" size={16} />}Sign in</button>
            <details className="text-sm">
                <summary className="flex min-h-11 w-fit cursor-pointer items-center font-semibold text-[var(--brand-ink)]">Forgot your password?</summary>
                <p className="text-[var(--muted-strong)]">Ask your Admin for a reset code. If you are an Admin, ask a Superadmin. A Superadmin asks the person who runs FinGence’s database. Then <Link href="/reset-password" className="font-semibold text-[var(--brand-ink)] underline underline-offset-2">enter the code</Link> and choose a new password.</p>
            </details>
        </form>
        <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] px-5 py-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[var(--muted-strong)]">New here? Use the invitation code your administrator gave you.</span>
            <Link href="/join" className={`${button} shrink-0`}><KeyRound aria-hidden="true" size={16} />I have a code</Link>
        </div>
        <Link href="/welcome" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--brand-ink)]">See what FinGence does</Link>
    </>;
}

/** Joining and resetting a password are one form: a one-time code, the email it was made for, and a new password. */
const WITH_CODE = {
    join: { title: 'Join FinGence', intro: 'Enter the one-time invitation code from your administrator, then choose your password.', label: 'Invitation code', whose: 'The one your invitation is for', id: 'invitation-code', path: '/api/workspace/join', send: 'Join and sign in' },
    reset: { title: 'Reset your password', intro: 'Enter the reset code from your Admin, then choose a new password. Your current password works until you do, and you are then signed out everywhere else.', label: 'Reset code', whose: 'The one you sign in with', id: 'reset-code', path: '/api/workspace/reset-password', send: 'Set password and sign in' },
} as const;

function WithCode({ kind }: { kind: keyof typeof WITH_CODE }) {
    const workspace = useWorkspace(), router = useRouter(), say = WITH_CODE[kind], codeField = kind === 'join' ? 'code' : 'reset';
    const [code, setCode] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [again, setAgain] = useState('');
    const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
    const checks = useChecks([
        { name: codeField, id: say.id, value: code, set: setCode },
        { name: 'email', id: 'email', value: email, set: setEmail },
        { name: 'new', id: 'new-password', value: password, set: setPassword },
        { name: 'repeat', id: 'repeat-password', value: again, set: setAgain },
    ]);
    async function submit(event: React.FormEvent) {
        event.preventDefault(); setError(null);
        if (!checks.ready()) return;
        setBusy(true);
        const result = await post(say.path, { code: code.trim(), email, password });
        setPassword(''); setAgain(''); checks.forget('new', 'repeat');
        if (result.ok && result.body?.role) { await workspace.refresh(); router.push(HOME); return; }
        if (result.ok) { router.push('/sign-in'); return; }
        setError(plainMessage(result.body?.code)); setBusy(false);
    }
    return <>
        <Heading title={say.title}>{say.intro}</Heading>
        <form noValidate className={`${card} space-y-4`} onSubmit={e => void submit(e)}>
            <ErrorSummary errors={checks.errors} />
            <Field label={say.label} inputClassName={`${field} font-mono`} autoComplete="off" spellCheck={false} required {...checks.bind(codeField)} />
            {/* Right before the password: a password manager saves the field there as the username, which was the code until now. */}
            <Field label="Email" hint={say.whose} inputClassName={field} type="email" autoComplete="username" required {...checks.bind('email')} />
            <Field label="New password" hint="12 to 128 characters" inputClassName={field} type="password" autoComplete="new-password" required {...checks.bind('new')} />
            <Field label="Repeat the password" inputClassName={field} type="password" autoComplete="new-password" required {...checks.bind('repeat')} />
            {error ? <p role="alert" className={errorText}>{error}</p> : null}
            <button type="submit" className={`${primaryButton} w-full justify-center`} disabled={busy}>{busy ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <KeyRound aria-hidden="true" size={16} />}{say.send}</button>
        </form>
        <Link href="/sign-in" className="mt-5 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[var(--brand-ink)]"><ArrowLeft aria-hidden="true" size={16} />Back to sign in</Link>
    </>;
}
export const Join = () => <WithCode kind="join" />;
export const ResetPassword = () => <WithCode kind="reset" />;
