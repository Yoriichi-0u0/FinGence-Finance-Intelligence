'use client';
import Link from 'next/link';
import { Callout, Table } from '@/components/demo/shared';
import { CONFIDENCE_DEFINITION } from '@/components/demo/confidence';
import { PageHeader, Panel } from '@/components/ui';
import { ROLE_LABEL, useWorkspace } from '@/components/workspace/context';
import { BANDS } from '@/lib/confidence';
import { FIN_PAGES, type FinPage } from '@/lib/fin/contracts';
import { AI_SHARING, KNOWN_LIMITATIONS, MEANINGS, STORED } from '@/lib/help/content';
import { placesFor } from '@/lib/places';

const link = 'font-semibold text-[var(--brand-ink)] underline underline-offset-2';
const body = 'space-y-3 p-4 text-sm leading-relaxed sm:p-5';
const CONTENTS = [['start', 'Process your documents'], ['pages', 'What each page is for'], ['confidence', 'What confidence means'], ['words', 'Words FinGence uses'], ['roles', 'Roles'], ['limits', 'What FinGence does not do'], ['privacy', 'Your data and privacy']] as const;
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Everything a first-time user needs, on one page. The pages, bands, limits and privacy rows come from where the app keeps them. */
export function HelpPage() {
    const { enabled, session, viewRole } = useWorkspace(), signedIn = enabled;
    return <>
        <PageHeader eyebrow="Help" title="How to use FinGence" description="What each page does, what the words mean, and what happens to your documents." />
        <nav aria-label="On this page" className="mb-6"><ul className="flex flex-wrap gap-2">{CONTENTS.map(([id, label]) => <li key={id}><a href={`#${id}`} className="press inline-flex min-h-11 items-center rounded-md bg-[var(--surface)] px-4 text-sm font-medium hover:bg-[var(--surface-subtle)]">{label}</a></li>)}</ul></nav>
        <div className="space-y-5">
            <Panel sign="papers" id="start" className="scroll-mt-20" title="Process your documents">
                <ol className={`${body} list-decimal pl-9 sm:pl-10`}>
                    <li>Open <Link href="/data" className={link}>Documents</Link> and choose a fictional sample, or your own files: your bank statement and your cash ledger, and your bank history if you have it. Separate monthly files are fine: choose them all at once, and FinGence joins them when they are the same account, with no month missing and each balance carried over to the next file. CSV, Excel, PDF, scans and photos all work, up to 30 files, of which at most 8 can be scans or photos, with 20 scanned pages in all.</li>
                    <li>If you have a budget or a management report, add it as a small table of month, category and amount. Analytics then shows it beside the cash that really moved. <strong>Add a budget or a management report</strong> on Documents says how, with examples.</li>
                    <li>Choose <strong>Process Financial Documents</strong>. FinGence works out which file is which and checks every record.</li>
                    <li>Read the confidence figure, then open <Link href="/" className={link}>Today</Link> to see what needs you. Fin may ask there what a payment was for: answer in your own words and it remembers for the whole team, or skip the question. At the end of Fin&apos;s part you can tell Fin what to watch for. To process other documents, press <strong>Choose new files</strong> at the top of Documents.</li>
                    <li>Ask your assistant anything about the period. Where more than one AI model is available, the name under the message box lets you choose which one answers you.</li>
                    <li>Open <Link href="/reports" className={link}>Reports</Link> to download the report as a PDF.{signedIn ? <> Your run is saved in <Link href="/history" className={link}>History</Link>, where months that follow each other can be joined into one period.</> : null}</li>
                </ol>
            </Panel>
            <Panel sign="books" id="pages" className="scroll-mt-20" title="What each page is for">
                <Table caption="What each page is for" columns={['Page', 'Use it for']} rows={placesFor(signedIn).flatMap(p => p.pages).map(p => [<Link key="p" href={p.href} className={link}>{p.label}</Link>, `${upper(FIN_PAGES[p.href as FinPage].about)}.`])} />
            </Panel>
            <Panel sign="sure" id="confidence" className="scroll-mt-20" title="What confidence means">
                <div className={body}>
                    <p>{CONFIDENCE_DEFINITION}</p>
                    <ul className="list-disc space-y-1 pl-5">
                        <li><strong>High</strong>, {BANDS.HIGH}% and above: nearly all of the money is accounted for.</li>
                        <li><strong>Check advised</strong>, {BANDS.CHECK}% to {BANDS.HIGH}%: look at what fell short before you rely on the figures.</li>
                        <li><strong>Low</strong>, below {BANDS.CHECK}%: do not rely on the figures yet.</li>
                    </ul>
                    <p>While a row is held back, the band is at most Check advised.</p>
                </div>
            </Panel>
            <Panel sign="ask" id="words" className="scroll-mt-20" title="Words FinGence uses">
                <dl className="divide-y divide-[var(--border)]">{MEANINGS.map(m => <div key={m.term} className="px-4 py-4 text-sm leading-relaxed sm:px-5">
                    <dt className="font-semibold">{m.term}</dt>
                    <dd className="mt-1 text-[var(--muted-strong)]">{m.meaning}</dd>
                    <dd className="mt-1"><strong>What to do:</strong> <span>{m.todo}</span> <Link href={m.href} className={link}>Open {m.page}</Link></dd>
                </div>)}</dl>
            </Panel>
            <Panel sign="looked" id="roles" className="scroll-mt-20" title="Roles">
                <div className={body}>
                    {session && viewRole ? <p>You are signed in as <strong>{ROLE_LABEL[session.role]}</strong> at {session.organization.name}.{viewRole !== session.role ? ` You are viewing FinGence as a ${ROLE_LABEL[viewRole]}.` : ''}</p> : null}
                    <ul className="list-disc space-y-1 pl-5">
                        <li><strong>Finance user:</strong> processes documents, uses every finance page, and opens every run the team has saved.</li>
                        <li><strong>Admin:</strong> also invites Finance users, pauses processing, deletes anyone&apos;s saved run, and sees the Technical log.</li>
                        <li><strong>Superadmin:</strong> also looks after Admins, turns the AI on or off, and sees the history of changes.</li>
                    </ul>
                    <p>Need access? Ask an Admin of your organization. Change your password on {signedIn ? <Link href="/account" className={link}>Your account</Link> : 'Your account'}.</p>
                    <p><strong>For a forgotten password,</strong> ask an Admin for a reset code, then choose <strong>Forgot your password?</strong> on the sign-in page and enter it. An Admin asks a Superadmin. A Superadmin asks the FinGence team.</p>
                </div>
            </Panel>
            <Panel sign="aside" id="limits" className="scroll-mt-20" title="What FinGence does not do">
                <ul className={`${body} list-disc pl-9 sm:pl-10`}>
                    {KNOWN_LIMITATIONS.map(([title, detail]) => <li key={title}><strong>{title}</strong> {detail}</li>)}
                    <li><strong>One bad row stops a PDF and a scan.</strong> A CSV or Excel file can have up to one row in ten held back. If its headings are not FinGence&apos;s own, a row that only lacks an ID, a reference or a description still stops it, because AI may have picked the wrong column.</li>
                </ul>
            </Panel>
            <Panel sign="report" id="privacy" className="scroll-mt-20" title="Your data and privacy">
                <div className={body}>
                    <Callout tone="warn" role="note" title="Use fictional or anonymised documents only.">FinGence has not been approved for real financial or personal data yet.</Callout>
                    {signedIn ? <p>This is what FinGence keeps when you are signed in, and for how long.</p>
                        : <p>Nobody signs in to this copy of FinGence, so it has no History. Your documents stay in this browser tab until you choose Clear results or close it. If you choose Save verified records, the records, file names and checks are stored in the FinGence database, never the files. If Documents says that processing runs on the server, your files are sent there for that job and not stored, but the records and results are.</p>}
                </div>
                {signedIn ? <Table caption="What FinGence keeps" columns={['What', 'Where', 'For how long', 'Who can see it']} rows={STORED.map(r => [r.what, r.where, r.kept, r.who])} /> : null}
                <div className={`${body} border-t border-[var(--border)]`}>
                    <h3 className="font-semibold">What is sent to an AI provider</h3>
                    <p>Only these features send anything, and only while AI is on. AI never supplies a figure: code reads and checks every amount.</p>
                </div>
                <Table caption="What is sent to an AI provider" columns={['Feature', 'What is sent', 'To']} rows={AI_SHARING.map(a => [a.feature, a.sent, a.to])} />
                <div className={`${body} border-t border-[var(--border)]`}>
                    {signedIn ? <p><strong>To delete a run:</strong> open <Link href="/history" className={link}>History</Link>, choose Details on the run, then Delete, and confirm. The run and the documents no other run uses are removed at once.</p> : null}
                    <p>FinGence runs on Vercel. The FinGence team can reach the database and file storage to run the service.</p>
                </div>
            </Panel>
        </div>
    </>;
}
