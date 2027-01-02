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

const field = 'mt-1.5 block min-h-13 w-full rounded-xl border-2 border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-[17px] text-[var(--ink)] focus-visible:border-[var(--brand)]';
const card = 'card p-5 text-[16px] sm:p-7';
const send = 'press press-solid inline-flex min-h-13 w-full items-center justify-center gap-2 bg-[var(--ink)] px-5 py-2 text-[18px] font-bold text-[var(--tone-section)] disabled:opacity-60', side = 'mt-5 inline-flex min-h-11 items-center gap-1.5 text-[16px] font-semibold text-[var(--ink)] underline decoration-2 underline-offset-4 hover:decoration-4';
const errorText = 'rounded-xl bg-[var(--bad-soft)] px-3 py-2 text-sm text-[var(--bad-ink)] ring-1 ring-inset ring-[var(--bad-line)]';

const POINTS = [
    { Icon: Calculator, text: 'Every figure is computed by fixed rules and checked against your books.', tone: 'flat-blue' },
    { Icon: Sparkles, text: 'AI only suggests how a document is laid out. It never supplies an amount.', tone: 'flat-violet' },
    { Icon: UserCheck, text: 'Each person sees what their role allows: Finance user, Admin or Superadmin.', tone: 'flat-cyan' },
];

const Brand = ({ className = '' }: { className?: string }) => <div className={`flex items-center gap-3 ${className}`}>
    <Image src="/branding/FinGence_Logo_96.png" width={44} height={44} alt="" unoptimized className="size-10 lg:size-12" />
    <span className="text-[22px] font-bold leading-6 tracking-[-0.03em] lg:text-[26px]">FinGence</span>
</div>;

/** Sign-in and joining stand on their own: what FinGence is, as one sheet of tiles, on one side and the form on the other. A phone has the name and the form. */
export function AuthLayout({ children }: { children: React.ReactNode }) {
    return <div className="min-h-dvh bg-[var(--canvas)] lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="on-rail sticky top-0 z-20 bg-[var(--rail)] px-4 py-3 text-[var(--ink)] sm:px-6 lg:hidden"><Brand /></div>
        <div className="hidden gap-[3px] border-r-[3px] border-[var(--flat-black)] bg-[var(--flat-black)] lg:grid lg:min-h-dvh lg:grid-rows-[minmax(0,1fr)_minmax(15rem,0.5fr)_auto]">
            <div className="flat-yellow flex flex-col justify-between gap-8 px-10 py-8 xl:px-14 xl:py-10">
                <Brand />
                <h2 className="text-balance text-[clamp(3rem,min(5.4vw,9.4vh),7.5rem)] font-extrabold leading-[0.93] tracking-[-0.055em]">Finance and accounting papers, read by AI and checked by code.</h2>
            </div>
            <section aria-label="What FinGence reads" className="flat-black relative flex flex-col justify-between overflow-hidden px-10 py-7 xl:px-14">
                <PaperFlow />
                <p className="relative max-w-[16rem] text-pretty text-[19px] font-bold leading-snug xl:text-[22px]">Bank statements and ledgers go in. Checked figures come out.</p>
                <ComingLater />
            </section>
            <ul className="grid grid-cols-3 gap-[3px]">{POINTS.map(({ Icon, text, tone }) => <li key={text} className={`${tone} flex flex-col gap-3 px-6 py-5 text-pretty text-[16px] font-semibold leading-snug first:pl-10 xl:text-[17px] xl:first:pl-14`}><Icon aria-hidden="true" size={30} strokeWidth={2.25} />{text}</li>)}</ul>
        </div>
        {/* The name stays at the top on a phone, so whatever takes the focus stops below it, with its label. */}
        <main className="flex justify-center px-4 pb-10 sm:px-6 lg:items-center lg:px-10 lg:py-12 max-lg:[&_:is(input,button,a)]:scroll-mt-32">
            <div className="w-full max-w-[30rem]">{children}<p className="mt-4 text-[15px] text-[var(--muted-strong)]">For SAIC users · by invitation only</p></div>
        </main>
    </div>;
}

/** On a phone the title is the yellow band, as on every other page. */
function Heading({ title, children }: { title: string; children: React.ReactNode }) {
    return <header className="mb-6 max-lg:-mx-4 max-lg:border-b-[3px] max-lg:border-[var(--flat-black)] max-lg:bg-[var(--place)] max-lg:px-4 max-lg:pb-7 max-lg:pt-8 max-lg:text-[var(--on-bright)] sm:max-lg:-mx-6 sm:max-lg:px-6"><h1 className="text-[52px] font-extrabold leading-[0.95] tracking-[-0.055em] lg:text-[72px]">{title}</h1><p className="mt-3.5 text-pretty text-[17px] leading-snug lg:text-[18px]">{children}</p></header>;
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
        <Heading title="Sign in">Use the account your administrator set up for you.</Heading>
        <form noValidate className={`${card} space-y-4`} onSubmit={e => void submit(e)}>
            {workspace.ended ? <p role="status" className="rounded-xl bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)] ring-1 ring-inset ring-[var(--warn-line)]">Your session has ended. Please sign in again.</p> : null}
            <ErrorSummary errors={checks.errors} />
            <Field label="Email" inputClassName={field} type="email" autoComplete="username" required {...checks.bind('email')} />
            <Field label="Password" inputClassName={field} type="password" autoComplete="current-password" required {...checks.bind('password')} />
            {error ? <p role="alert" className={errorText}>{error}</p> : null}
            <button type="submit" className={send} disabled={busy}>{busy ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <LogIn aria-hidden="true" size={16} />}Sign in</button>
            <details className="text-[16px]">
                <summary className="flex min-h-11 w-fit cursor-pointer items-center font-semibold text-[var(--brand-ink)]">Forgot your password?</summary>
                <p className="text-[var(--muted-strong)]">Ask your Admin for a reset code. If you are an Admin, ask a Superadmin. A Superadmin asks the person who runs FinGence’s database. Then <Link href="/reset-password" className="font-semibold text-[var(--brand-ink)] underline underline-offset-2">enter the code</Link> and choose a new password.</p>
            </details>
        </form>
        <div className="card mt-[-3px] flex flex-col gap-3 px-5 py-4 text-[16px] sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <span>New here? Use the invitation code your administrator gave you.</span>
            <Link href="/join" className={`${button} shrink-0`}><KeyRound aria-hidden="true" size={16} />I have a code</Link>
        </div>
        <Link href="/welcome" className={side}>See what FinGence does</Link>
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
            <button type="submit" className={send} disabled={busy}>{busy ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <KeyRound aria-hidden="true" size={16} />}{say.send}</button>
        </form>
        <Link href="/sign-in" className={side}><ArrowLeft aria-hidden="true" size={16} />Back to sign in</Link>
    </>;
}
export const Join = () => <WithCode kind="join" />;
export const ResetPassword = () => <WithCode kind="reset" />;
