'use client';
import { useEffect, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { plainMessage } from './context';

/**
 * Checking the sign-in, join and password forms (Chrome's Modern Web Guidance: validate input after interaction and
 * required-field feedback; GOV.UK's error summary). A field says what is wrong only once a person has changed it and
 * left it, or has tried to send the form; then it says so in words with an icon, its border turns the bad colour
 * (`:user-invalid`, kept in step with `aria-invalid`) and the words are read with the field. The moment the value is
 * right, the error goes. Sending a form with something wrong lists every problem at the top and puts the cursor in the
 * first field that has one.
 */
export type FieldName = 'email' | 'password' | 'code' | 'reset' | 'current' | 'new' | 'repeat';
type Values = Partial<Record<FieldName, string>>;

/** The HTML standard's valid email address, so this check and the browser's own agree exactly. */
const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
/** Characters as a person counts them, so an emoji is one, as the server counts them too. */
const length = (value: string) => [...value].length;

/** What is wrong with a field's value, in words that say how to put it right; null when nothing is. */
export function problemWith(name: FieldName, value: string, others: Values = {}): string | null {
    switch (name) {
        case 'email': return !value.trim() ? 'Enter your email address' : EMAIL.test(value) ? null : 'Enter an email address like name@example.com';
        case 'password': return value ? null : 'Enter your password';
        case 'code': return value.trim() ? null : 'Enter your invitation code';
        case 'reset': return value.trim() ? null : 'Enter your reset code';
        case 'current': return value ? null : 'Enter your current password';
        case 'new': return !value ? 'Enter a new password'
            : length(value) < 12 || length(value) > 128 ? plainMessage('PASSWORD_RULE')
            : others.current && value.normalize('NFKC') === others.current.normalize('NFKC') ? plainMessage('PASSWORD_UNCHANGED') : null;
        case 'repeat': return !value ? 'Repeat the new password' : value !== others.new ? 'The two passwords are different.' : null;
    }
}

type Entry = { name: FieldName; id: string; value: string; set: (value: string) => void };

/** The state of one form's checks: which fields show their problem, and the summary after a failed send. */
export function useChecks(fields: Entry[]) {
    const values: Values = Object.fromEntries(fields.map(f => [f.name, f.value]));
    const [shown, setShown] = useState<ReadonlySet<FieldName>>(new Set());
    const [summary, setSummary] = useState(false);
    const edited = useRef(new Set<FieldName>());
    const problem = (name: FieldName) => problemWith(name, values[name] ?? '', values);
    return {
        /** The props for a field: its value, and its error once it should show. */
        bind(name: FieldName) {
            const f = fields.find(x => x.name === name)!;
            return {
                id: f.id, value: f.value, error: shown.has(name) ? problem(name) : null,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => { edited.current.add(name); f.set(e.target.value); },
                // Leaving a field one has not changed says nothing, as the browser's :user-invalid does.
                onBlur: () => { if (edited.current.has(name)) setShown(s => new Set(s).add(name)); },
            };
        },
        /** Every problem still showing, in the form's order, for the summary at the top. */
        errors: summary ? fields.filter(f => shown.has(f.name) && problem(f.name)).map(f => ({ id: f.id, message: problem(f.name)! })) : [],
        /** Before sending: true when all is right; otherwise every problem shows and the cursor goes to the first. */
        ready() {
            const wrong = fields.filter(f => problem(f.name));
            if (!wrong.length) { setSummary(false); return true; }
            setShown(new Set(fields.map(f => f.name))); setSummary(true);
            document.getElementById(wrong[0].id)?.focus();
            return false;
        },
        /** A field emptied by the form itself (a password after a failed sign-in) starts neutral again. */
        forget(...names: FieldName[]) {
            for (const name of names) edited.current.delete(name);
            setShown(s => new Set([...s].filter(n => !names.includes(n))));
        },
    };
}

type FieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> & {
    id: string; label: React.ReactNode; hint?: React.ReactNode; error: string | null; inputClassName: string;
};

/** A label, its hint and any error above the field, where a phone's keyboard cannot cover them, all read with the field. */
export function Field({ id, label, hint, error, inputClassName, className, required, ...input }: FieldProps) {
    const ref = useRef<HTMLInputElement>(null);
    // The browser's own validity is the error the field shows, so :user-invalid never turns a field red without words.
    // Not the browser's `required`: it keeps a touched field :user-invalid once the form empties it (a password after a
    // failed sign-in), and only a form reset clears that. aria-required tells assistive technology instead.
    useEffect(() => { ref.current?.setCustomValidity(error ?? ''); }, [error]);
    const described = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
    return <div className={className}>
        <label htmlFor={id} className="block text-sm font-medium">{label}</label>
        {hint ? <p id={`${id}-hint`} className="mt-1 text-[13px] leading-snug text-[var(--muted)]">{hint}</p> : null}
        {error ? <p id={`${id}-error`} className="mt-1 flex items-start gap-1.5 text-sm font-medium text-[var(--bad-ink)]"><CircleAlert aria-hidden="true" size={16} className="mt-0.5 shrink-0" />{error}</p> : null}
        <input ref={ref} id={id} aria-required={required || undefined} aria-invalid={error ? true : undefined} aria-describedby={described} className={inputClassName} {...input} />
    </div>;
}

/** The list of what is wrong, at the top of a form after a failed send; each line leads to its field. */
export function ErrorSummary({ errors }: { errors: { id: string; message: string }[] }) {
    if (!errors.length) return null;
    return <div role="alert" aria-labelledby="error-summary-title" className="rounded-xl border-2 border-[var(--bad)] bg-[var(--bad-soft)] px-4 py-3 text-sm">
        <h2 id="error-summary-title" className="flex items-center gap-2 font-semibold text-[var(--bad-ink)]"><CircleAlert aria-hidden="true" size={17} className="shrink-0" />There is a problem</h2>
        <ul className="mt-1.5 space-y-1 pl-[25px]">
            {errors.map(e => <li key={e.id}><a href={`#${e.id}`} onClick={ev => { ev.preventDefault(); document.getElementById(e.id)?.focus(); }} className="font-medium text-[var(--bad-ink)] underline underline-offset-2">{e.message}</a></li>)}
        </ul>
    </div>;
}
