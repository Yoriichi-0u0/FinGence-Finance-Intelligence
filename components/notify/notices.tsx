'use client';
import Image from 'next/image';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { BellRing, LoaderCircle, Share, SquarePlus } from 'lucide-react';
import { button, primaryButton } from '@/components/demo/shared';
import { useFin } from '@/components/fin/fin';
import { Panel } from '@/components/ui';
import { isApplePhone, type Here } from '@/lib/notify/device';
import { morningNotice } from '@/lib/notify/words';
import { useDevice, type Doing } from './use-device';

type Card = {
    here: Here | null | undefined; busy: Doing | null; problem: string | null; sent: boolean; onAct: (what: Doing) => void; onAgain: () => void;
    /** What the team calls Fin. */ name?: string; /** An iPhone or iPad keeps the permission in its own settings, any other device beside the address. */ apple?: boolean;
};

/** The card "Notifications on this device", drawn from what it is given. It shows the notification itself instead of describing it. Nothing is drawn where FinGence sends none. */
export function NoticesCard({ here, busy, problem, sent, onAct, onAgain, name = 'Fin', apple = false }: Card) {
    const title = useId(), state = here?.state, all = useRef<HTMLElement>(null), mine = useRef(false);
    // The button that was pressed goes with its state. The keyboard goes on from this card, not from the top of the page.
    useEffect(() => { if (mine.current && document.activeElement === document.body) all.current?.focus({ preventScroll: true }); if (!busy) mine.current = false; }, [state, busy]);
    if (here === undefined || state === 'none') return null;
    const act = (what: Doing, still: string, doing: string, look: string) => <button type="button" className={look} disabled={!!busy} onClick={() => { mine.current = true; onAct(what); }}>{busy === what ? <LoaderCircle aria-hidden="true" size={16} className="animate-spin motion-reduce:animate-none" /> : null}{busy === what ? doing : still}</button>;
    return <Panel id="notifications" className="scroll-mt-24">
        <section ref={all} tabIndex={-1} aria-labelledby={title} data-notices={state ?? 'unknown'} className="flex outline-none flex-col gap-4 p-4 text-[15px] leading-relaxed sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <h2 id={title} className="text-base font-semibold">Notifications on this device</h2>
                {state === 'on' ? <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--good-soft)] px-3 py-0.5 text-[13px] font-semibold text-[var(--good-ink)] ring-1 ring-inset ring-[var(--good-line)]"><BellRing aria-hidden="true" size={14} />On</span> : null}
            </div>
            {state === 'off' ? <>
                <p>At most one a day, sent between 8 and 9 on working mornings, and only when {name} found something new.</p>
                <Shown />
                <p className="text-[14px] text-[var(--muted)]">Anyone can read a locked screen, so it names no amount and no company.</p>
                {act('ON', 'Turn on', 'Turning on', `${primaryButton} sm:self-start`)}
            </> : null}
            {state === 'on' ? <>
                <p>The next one comes when {name} finds something new. Signing out here turns them off.</p>
                <div className="flex flex-wrap gap-2.5">{act('TEST', 'Send a test', 'Sending', button)}{act('OFF', 'Turn off', 'Turning off', button)}</div>
            </> : null}
            {state === 'home-first' ? <>
                <p>An iPhone or iPad shows them only for an app on its home screen. So first, in Safari:</p>
                <ol className="space-y-3">
                    <Step n={1} icon={<Share size={18} />} more="No Share button? Open the menu beside the address first.">Tap <b>Share</b></Step>
                    <Step n={2} icon={<SquarePlus size={18} />} more="It can be under View More. Then tap Add.">Tap <b>Add to Home Screen</b></Step>
                    <Step n={3} icon={<Image src="/branding/app-192.png" width={36} height={36} alt="" unoptimized className="size-9" />} whole more="You may have to sign in there once.">Open <b>FinGence</b> from its new icon</Step>
                </ol>
                <p>Then turn them on in the app, under Your account.</p>
            </> : null}
            {state === 'blocked' ? <><p>They are blocked for FinGence. To allow them again:</p><p className="font-medium">{apple ? 'Open the Settings app, then Notifications, then FinGence, and turn on Allow Notifications.' : 'Open the site settings, beside the address at the top of this browser, and allow notifications.'}</p><p>Then open this page again.</p></> : null}
            {state === 'cannot' ? <p>This browser cannot show them. A newer version of it might, or open FinGence in Chrome, Edge, Firefox or Safari.</p> : null}
            {here === null ? <div className="flex flex-wrap items-center justify-between gap-3"><p>FinGence could not check this device.</p><button type="button" className={button} onClick={onAgain}>Try again</button></div> : null}
            <div aria-live="polite" className="empty:-mt-4">{sent ? <p className="font-medium">Sent. It arrives in a few seconds.</p> : null}{problem && state !== 'blocked' ? <p className="font-medium text-[var(--bad-ink)]">{problem}</p> : null}</div>
            {here?.others ? <p className="text-[14px] text-[var(--muted)]">Also on for {here.others === 1 ? 'one other device' : `${here.others} other devices`} of yours.</p> : null}
        </section>
    </Panel>;
}

/** The notification as a phone shows it, in the words that are really sent (lib/notify/words.ts). */
function Shown() {
    const { title, body } = morningNotice(2);
    return <figure aria-label="What it looks like" className="flex max-w-[26rem] items-center gap-3 rounded-[1.25rem] bg-[var(--surface-sunken)] p-3">
        <Image src="/branding/app-192.png" width={40} height={40} alt="" unoptimized className="size-10 shrink-0" />
        <div className="min-w-0 text-[14px] leading-snug"><p className="font-semibold">{title}</p><p className="mt-0.5">{body}</p></div>
    </figure>;
}

function Step({ n, icon, whole, more, children }: { n: number; icon: ReactNode; /** The icon fills its place by itself. */ whole?: boolean; more: string; children: ReactNode }) {
    return <li className="grid grid-cols-[1.25rem_2.25rem_minmax(0,1fr)] items-start gap-x-2.5">
        <span aria-hidden="true" className="pt-1.5 font-semibold tabular-nums text-[var(--muted)]">{n}</span>
        <span aria-hidden="true" className={`grid size-9 place-items-center rounded-[10px] ${whole ? '' : 'bg-[var(--surface-sunken)]'}`}>{icon}</span>
        <div className="pt-1.5"><p className="leading-snug">{children}</p><p className="mt-0.5 text-[14px] leading-snug text-[var(--muted)]">{more}</p></div>
    </li>;
}

/** Nothing is drawn before the browser has answered, so the server never needs to know which device this is. */
export function Notices() {
    const d = useDevice(), name = useFin()?.name;
    return <NoticesCard here={d.here} busy={d.busy} problem={d.problem} sent={d.sent} name={name} apple={!!d.here && isApplePhone(navigator)} onAct={what => void d.act(what)} onAgain={d.again} />;
}
