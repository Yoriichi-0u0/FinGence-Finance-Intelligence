'use client';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { NEXT_STEPS } from '@/lib/fin/answer';
import { stepWords, type AgentReply, type ShownSegment } from '@/lib/fin/agent-wire';
import type { FinPage } from '@/lib/fin/contracts';

const link = 'inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--brand-line)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--brand-ink)] hover:bg-[var(--brand-soft)]';
const isFigure = (s: ShownSegment) => 'value' in s;
/** A name, an amount or a date is marked; a reason in words, filled in the same way, reads better as part of the sentence. */
const MARKED = 40;

/** Checked sentences with each filled-in value marked, or in plain bold where the text is longer. */
export const ClaudeSentences = ({ sentences, plain = false }: { sentences: ShownSegment[][]; plain?: boolean }) => <>{sentences.map((sentence, i) => <span key={i}>{sentence.map((s, n) => 'text' in s ? <span key={n}>{s.text}</span> : s.value.length > MARKED ? <span key={n} title={s.label || undefined}>{s.value}</span> : plain ? <b key={n} title={s.label || undefined} className="font-semibold tabular-nums">{s.value}</b> : <mark key={n} title={s.label || undefined} className="rounded-sm bg-[var(--brand-soft)] px-1 font-semibold tabular-nums text-[var(--brand-ink)]">{s.value}</mark>)} </span>)}</>;

/**
 * What Claude answered, after FinGence checked it: the sentences with each filled-in value marked, where those values came
 * from, what to do next, and which model wrote it. A question refused by code offers one that can be answered.
 */
export function ClaudeAnswer({ reply, busy, onAsk, onNavigate, earlier }: { reply: AgentReply; busy: boolean; onAsk: (question: string) => void; onNavigate: (href: FinPage) => void; /** The run it was read from, when that is no longer the one on screen. */ earlier: string | null }) {
    if (reply.status === 'FALL_BACK') return null;
    if (reply.status === 'REFUSED') return <><p>{reply.reply}</p>
        <button type="button" disabled={busy} onClick={() => onAsk(reply.ask)} className={`${link} mt-2 disabled:opacity-50`}>{reply.ask}</button></>;
    const { answer } = reply, next = answer.nextStep ? NEXT_STEPS[answer.nextStep] : null;
    const values = answer.kind === 'ANSWER' ? [...new Map(answer.sentences.flat().flatMap(s => 'value' in s ? [[s.ref, s] as const] : [])).values()] : [];
    return <div className="space-y-2">
        {earlier ? <p className="rounded-lg bg-[var(--warn-soft)] px-2.5 py-1.5 text-xs text-[var(--warn-ink)]">From an earlier run: {earlier}. Your current figures may differ.</p> : null}
        {answer.kind === 'ANSWER' ? <p><ClaudeSentences sentences={answer.sentences} /></p> : <p className="whitespace-pre-wrap">{answer.text}</p>}
        {next ? <p><Link href={next.href} onClick={() => onNavigate(next.href)} className={link}>{next.label}<ArrowUpRight aria-hidden="true" size={13} /></Link></p> : null}
        <details className="text-xs text-[var(--muted)]">
            <summary className="cursor-pointer py-1">Answered by {reply.by}{reply.switched ? ', standing in for the usual Claude model' : ''}{answer.kind === 'ANSWER' && answer.sentences.flat().some(isFigure) ? ', figures filled in and checked by FinGence' : ', checked by FinGence'}</summary>
            <div className="mt-1 space-y-1.5">
                {values.length ? <ul className="space-y-0.5">{values.map(v => <li key={v.ref}><strong className="text-[var(--muted-strong)]">{v.value}</strong>: {v.label}{v.sourceCount ? `, from ${v.sources.map(x => x.id).join(', ')}${v.sourceCount > v.sources.length ? ` and ${v.sourceCount - v.sources.length} more` : ''}` : ''}</li>)}</ul> : null}
                <p>{reply.tools.length ? `${stepWords(reply.tools)} took` : 'This took'} {reply.seconds.toFixed(1)} s.</p>
            </div>
        </details>
    </div>;
}
