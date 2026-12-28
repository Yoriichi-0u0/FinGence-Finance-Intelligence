'use client';
import { ChevronRight, FileSearch, LoaderCircle, Scale } from 'lucide-react';
import { button } from '@/components/demo/shared';
import { ClaudeSentences } from '@/components/fin/claude-answer';
import { useFin } from '@/components/fin/fin';
import { whoDid } from '@/lib/history/team';
import type { MorningView, Thing } from '@/lib/workspace/inbox';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
/** The things Fin said one morning, each to be read in seconds: which record, and the one thing to compare or to find. What Fin saw waits behind a line. */
export function Things({ morning: m, opening, busy, onOpen, onUseful, heading: H = 'h3' }: { morning: MorningView; /** The run being opened. */ opening: string | null; busy: boolean; onOpen: (run: string) => void; onUseful: (id: string, useful: boolean) => void; heading?: 'h2' | 'h3' }) {
    return <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-3xl border border-[var(--brand-line)] bg-[var(--surface)]">{m.things.map(t => <Line key={t.id} t={t} run={m.run} H={H} opening={opening} busy={busy} onOpen={onOpen} onUseful={onUseful} />)}</ul>;
}

function Line({ t, run, H, opening, busy, onOpen, onUseful }: { t: Thing; run: string | null; H: 'h2' | 'h3'; opening: string | null; busy: boolean; onOpen: (run: string) => void; onUseful: (id: string, useful: boolean) => void }) {
    const name = useFin()?.name ?? 'Fin', c = t.content, End = c.end?.kind === 'ASK' ? FileSearch : Scale, over = t.settledOn || t.notUseful, quiet = 'text-[14px] leading-snug text-[var(--muted)]';
    return <li data-thing={t.kind} data-over={over ? '' : undefined} className="p-5 sm:p-6">
        <H className={`text-[18px] font-bold leading-snug tracking-[-0.01em] [overflow-wrap:anywhere] ${over ? 'text-[var(--muted-strong)]' : ''}`}>{c.title}</H>
        {c.asked ? <p className={`mt-1 ${quiet}`}>{c.asked.by ? `${whoDid({ by: c.asked.by, mine: false })} asked ${name}` : `The team asked ${name}`}: “{c.asked.said}”</p> : null}
        {t.settledOn ? <p className="mt-2 text-[15px] font-medium text-[var(--good-ink)]">Settled since: it was no longer open in the papers of {day(t.settledOn)}.</p> : t.notUseful ? <p className={`mt-2 ${quiet}`}>Put away as not useful.</p> : <>
            {t.kind === 'WATCH' ? <p className="mt-2 max-w-[72ch] text-pretty text-[16px] leading-relaxed"><ClaudeSentences sentences={c.sentences} plain /></p> : null}
            {c.end ? <p className="mt-1.5 flex max-w-[72ch] items-start gap-2 text-[16px] leading-snug"><End aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-[var(--brand)]" /><span className="min-w-0">{c.end.text}</span></p> : null}
            {t.kind === 'OPEN' && c.sentences.length ? <details className="mt-1"><summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-[15px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"><ChevronRight aria-hidden="true" size={16} className="disclosure-chevron -ml-1 shrink-0 transition-transform" />What {name} saw<span className="sr-only"> in {c.title}</span></summary>
                <p className="max-w-[72ch] text-pretty text-[16px] leading-relaxed"><ClaudeSentences sentences={c.sentences} /></p>{c.by ? <p className={`mb-1 mt-2 ${quiet}`}>Written by {c.by}, checked by FinGence.</p> : null}</details> : null}
        </>}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-2">
            {run && !over ? <button type="button" className={button} disabled={!!opening} onClick={() => onOpen(run)}>{opening === run ? <LoaderCircle aria-hidden="true" size={16} className="animate-spin" /> : null}Open the period<span className="sr-only"> of {c.title}</span></button> : null}
            {t.settledOn ? null : <button type="button" className="inline-flex min-h-11 items-center rounded-xl px-3 text-[14px] font-medium text-[var(--muted)] hover:bg-[var(--press)] hover:text-[var(--ink)]" disabled={busy} onClick={() => onUseful(t.id, t.notUseful)}>{t.notUseful ? 'Bring it back' : 'Not useful'}<span className="sr-only">: {c.title}</span></button>}
        </div>
    </li>;
}
