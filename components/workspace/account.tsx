'use client';
import { useState } from 'react';
import { CheckCircle2, KeyRound, LoaderCircle } from 'lucide-react';
import { PageHeader, Panel } from '@/components/ui';
import { primaryButton } from '@/components/demo/shared';
import { Notices } from '@/components/notify/notices';
import { plainMessage, ROLE_LABEL, useWorkspace } from './context';
import { ErrorSummary, Field, useChecks } from './form-checks';

const field = 'mt-1.5 block min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] focus-visible:border-[var(--brand)]';

/**
 * Your account: who you are signed in as, and changing your own password. A password the team handed out can be replaced
 * here; every other sign-in of yours then ends, and this one stays open.
 */
export function AccountPage() {
    const { session } = useWorkspace();
    const [current, setCurrent] = useState(''), [next, setNext] = useState(''), [again, setAgain] = useState('');
    const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [done, setDone] = useState<string | null>(null);
    const checks = useChecks([
        { name: 'current', id: 'current-password', value: current, set: setCurrent },
        { name: 'new', id: 'new-password', value: next, set: setNext },
        { name: 'repeat', id: 'repeat-password', value: again, set: setAgain },
    ]);

    async function submit(event: React.FormEvent) {
        event.preventDefault(); setError(null); setDone(null);
        if (!checks.ready()) return;
        setBusy(true);
        try {
            const res = await fetch('/api/workspace/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current, next }) });
            const body = await res.json().catch(() => null) as { code?: string; otherSessionsEnded?: number } | null;
            if (!res.ok) { setError(plainMessage(body?.code)); if (body?.code === 'WRONG_PASSWORD') { setCurrent(''); checks.forget('current'); } return; }
            setCurrent(''); setNext(''); setAgain(''); checks.forget('current', 'new', 'repeat');
            const ended = body?.otherSessionsEnded ?? 0;
            setDone(`Password changed. You stay signed in here${ended ? `, and ${ended} other sign-in${ended === 1 ? ' was' : 's were'} ended` : ''}. Use the new password next time.`);
        } catch { setError(plainMessage('WORKSPACE_UNAVAILABLE')); }
        finally { setBusy(false); }
    }

    return <>
        <PageHeader eyebrow="Workspace" title="Your account" description="Who you are signed in as, your notifications and your password." />
        <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="grid gap-5">{session ? <Panel>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-4 p-4 text-[15px] sm:p-5">
                    <div className="col-span-2 min-w-0"><dt className="text-[14px] text-[var(--muted)]">Email</dt><dd className="mt-0.5 text-[20px] font-bold leading-snug tracking-[-0.015em] [overflow-wrap:anywhere] sm:text-[24px]">{session.email}</dd></div>
                    <div><dt className="text-[14px] text-[var(--muted)]">Role</dt><dd className="mt-0.5 font-semibold">{ROLE_LABEL[session.role]}</dd></div>
                    <div className="min-w-0"><dt className="text-[14px] text-[var(--muted)]">Organization</dt><dd className="mt-0.5 truncate font-semibold">{session.organization.name}</dd></div>
                </dl>
            </Panel> : null}
            <Notices /></div>
            <Panel>
                <form noValidate className="space-y-4 p-4 sm:p-5" onSubmit={e => void submit(e)}>
                    <div>
                        <h2 className="text-base font-semibold">Change password</h2>
                        <p className="mt-1 text-sm text-[var(--muted-strong)]">If someone gave you your password, replace it with one only you know. Any other sign-ins of yours end; this one stays open.</p>
                    </div>
                    <ErrorSummary errors={checks.errors} />
                    <Field label="Current password" inputClassName={field} type="password" autoComplete="current-password" required {...checks.bind('current')} />
                    <Field label="New password" hint="12 to 128 characters" inputClassName={field} type="password" autoComplete="new-password" required {...checks.bind('new')} />
                    <Field label="Repeat the new password" inputClassName={field} type="password" autoComplete="new-password" required {...checks.bind('repeat')} />
                    {error ? <p role="alert" className="rounded-xl bg-[var(--bad-soft)] px-3 py-2 text-sm text-[var(--bad-ink)] ring-1 ring-inset ring-[var(--bad-line)]">{error}</p> : null}
                    {done ? <p role="status" className="flex items-start gap-2 rounded-xl bg-[var(--good-soft)] px-3 py-2 text-sm text-[var(--good-ink)] ring-1 ring-inset ring-[var(--good-line)]"><CheckCircle2 aria-hidden="true" size={17} className="mt-0.5 shrink-0" />{done}</p> : null}
                    <button type="submit" className={primaryButton} disabled={busy}>{busy ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <KeyRound aria-hidden="true" size={16} />}Change password</button>
                </form>
            </Panel>
        </div>
    </>;
}
