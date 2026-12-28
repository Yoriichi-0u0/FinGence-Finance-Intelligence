'use client';
import { useId } from 'react';
import { Panel } from '@/components/ui';
import { button, primaryButton } from '@/components/demo/shared';
import type { Here } from '@/lib/notify/device';
import { useDevice, type Doing } from './use-device';

/** The card "Notifications on this device", drawn from what it is given. Nothing is drawn where FinGence sends none. */
export function NoticesCard({ here, busy, problem, sent, onAct, onAgain }: { here: Here | null | undefined; busy: Doing | null; problem: string | null; sent: boolean; onAct: (what: Doing) => void; onAgain: () => void }) {
    const title = useId();
    if (here === undefined || here?.state === 'none') return null;
    return <Panel>
        <section aria-labelledby={title} data-notices={here?.state ?? 'unknown'} className="space-y-3 p-4 text-sm sm:p-5" id="notifications">
            <h2 id={title} className="text-base font-semibold">Notifications on this device</h2>
            {here?.state === 'cannot' ? <p>This browser has no notifications. Chrome, Edge, Firefox and Safari do.</p> : null}
            {here?.state === 'home-first' ? <div><p>An iPhone or iPad shows notifications only for an app on its home screen.</p><ol className="mt-2 list-decimal space-y-1 pl-5"><li>In Safari, tap Share.</li><li>Tap Add to Home Screen, then Add.</li><li>Open FinGence from its new icon and sign in.</li><li>Come back to this page and turn notifications on.</li></ol></div> : null}
            {here?.state === 'blocked' ? <p>They are blocked for FinGence. Allow them in the settings of this browser or phone, then open this page again.</p> : null}
            {here?.state === 'off' ? <><p>At most one a day, sent on working days between 8 and 9 in the morning, and only when Fin found something new. It names no amount and no company.</p><button type="button" className={primaryButton} disabled={!!busy} onClick={() => onAct('ON')}>{busy === 'ON' ? 'Turning on' : 'Turn on'}</button></> : null}
            {here?.state === 'on' ? <><p>On. Signing out here turns them off.</p><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={!!busy} onClick={() => onAct('TEST')}>{busy === 'TEST' ? 'Sending' : 'Send a test'}</button><button type="button" className={button} disabled={!!busy} onClick={() => onAct('OFF')}>{busy === 'OFF' ? 'Turning off' : 'Turn off'}</button></div></> : null}
            {here === null ? <p>FinGence could not check this device. <button type="button" className="font-semibold underline" onClick={onAgain}>Try again</button></p> : null}
            {here?.others ? <p className="text-[var(--muted)]">Also on for {here.others === 1 ? 'one other device' : `${here.others} other devices`} of yours.</p> : null}
            <div aria-live="polite">{sent ? <p>Sent. It should arrive in a few seconds.</p> : null}{problem ? <p className="text-[var(--bad-ink)]">{problem}</p> : null}</div>
        </section>
    </Panel>;
}
export function Notices() { const d = useDevice(); return <NoticesCard here={d.here} busy={d.busy} problem={d.problem} sent={d.sent} onAct={what => void d.act(what)} onAgain={d.again} />; }
