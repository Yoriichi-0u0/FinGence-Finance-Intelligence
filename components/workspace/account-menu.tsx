'use client';
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, ClipboardCheck, Gauge, KeyRound, LogOut, ScrollText, SlidersHorizontal, ShieldCheck, Users } from 'lucide-react';
import { ThemeSwitch } from '@/components/theme-switch';
import { menuPages } from '@/lib/places';
import { atLeast, ROLE_LABEL, useWorkspace } from './context';
import { ViewSwitch } from './view-switch';

const initials = (email: string) => email.split('@')[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('') || '?';
const ICON: Record<string, typeof Users> = { '/team': Users, '/operations': Activity, '/log': ScrollText, '/uat': ClipboardCheck, '/admin': ShieldCheck, '/management': Gauge };
const row = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-[var(--surface-subtle)]';

/** `about` says what this copy of FinGence is, where nobody signs in. The other two are pages only some servers have. */
type Props = { about?: string[]; administration?: boolean; management?: boolean };

/**
 * What the menu holds: who is signed in, "View as" (Admins and Superadmins), the pages that are not one of the five places,
 * the colour theme, the account page and Sign out. The pages follow the role being viewed.
 */
export function AccountPanel({ about, administration, management }: Props) {
    const { session, viewRole, signOut } = useWorkspace(), pathname = usePathname();
    const pages = menuPages({ workspace: !!session, admin: atLeast(viewRole ?? undefined, 'ADMIN'), administration, management });
    return <div className="space-y-3">
        {session ? <div className="px-3 pt-1">
            <p className="truncate text-sm font-semibold">{session.email}</p>
            <p className="text-[13px] text-[var(--muted)]">{ROLE_LABEL[session.role]} at {session.organization.name}</p>
        </div> : about ? <div className="px-3 pt-1"><p className="text-sm font-semibold">{about[0]}</p>{about.slice(1).map(line => <p key={line} className="text-[13px] text-[var(--muted)]">{line}</p>)}</div> : null}
        <ViewSwitch />
        {pages.length ? <ul className="border-t border-[var(--border)] pt-2">{pages.map(p => { const Icon = ICON[p.href]; return <li key={p.href}><Link href={p.href} aria-current={pathname === p.href ? 'page' : undefined} className={`${row} aria-[current]:text-[var(--brand)]`}><Icon aria-hidden="true" size={18} className="text-[var(--muted)]" />{p.label}</Link></li>; })}</ul> : null}
        <div className="border-t border-[var(--border)] px-3 pt-3"><p className="pb-1.5 text-[13px] text-[var(--muted)]">Theme</p><ThemeSwitch /></div>
        {session ? <div className="border-t border-[var(--border)] pt-2">
            <Link href="/account" aria-current={pathname === '/account' ? 'page' : undefined} className={row}><KeyRound aria-hidden="true" size={18} className="text-[var(--muted)]" />Your account and password</Link>
            <button type="button" onClick={() => void signOut()} className={row}><LogOut aria-hidden="true" size={18} className="text-[var(--muted)]" />Sign out</button>
        </div> : null}
    </div>;
}

/** The last button in the top bar: the person's initials, or a settings button where nobody signs in. */
export function AccountMenu(props: Props) {
    const { session, viewRole } = useWorkspace();
    const pathname = usePathname(), [open, setOpen] = useState(false), [openedOn, setOpenedOn] = useState(pathname);
    const root = useRef<HTMLDivElement>(null), id = useId();
    // Moving to another page closes the menu, and so does choosing the page one is already on (below).
    if (openedOn !== pathname) { setOpenedOn(pathname); setOpen(false); }
    useEffect(() => {
        if (!open) return;
        const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
        const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); root.current?.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus(); } };
        document.addEventListener('pointerdown', away); document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape); };
    }, [open]);
    if (!session && !props.about) return null;
    const role = !session ? '' : viewRole && viewRole !== session.role ? `Viewing as ${ROLE_LABEL[viewRole]}` : `${ROLE_LABEL[session.role]} · ${session.organization.name}`;
    return <div ref={root} className="relative shrink-0">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)} title={session ? `${session.email} · ${role}` : 'Settings'} className="grid size-11 place-items-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]">
            {session ? <><span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-[var(--surface-sunken)] text-[13px] font-semibold text-[var(--brand-ink)]">{initials(session.email)}</span><span className="sr-only">Account menu, {session.email}, {role}</span></>
                : <><SlidersHorizontal aria-hidden="true" size={19} /><span className="sr-only">Settings</span></>}
        </button>
        {open ? <div id={id} role="region" aria-label={session ? 'Account' : 'Settings'} onClick={e => { if ((e.target as Element).closest('a')) setOpen(false); }} className="rise-in absolute right-0 top-full z-40 mt-2 max-h-[calc(100dvh-10rem)] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-raise)] lg:max-h-[calc(100dvh-6rem)]"><AccountPanel {...props} /></div> : null}
    </div>;
}
