'use client';
import { useEffect, useRef, useState } from 'react';
import { FileText, BookOpenText } from 'lucide-react';
import { ColleagueFace } from '@/components/comments/colleague';
import { AssistantFace, type FinMood } from '@/components/fin/mascot';
import { daysBetween, type Step } from '@/lib/cases/steps';
import { ENDS } from './ending';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** How Fin stands there: with the paper, with something found, listening, and at the end glad, or sitting down to wait. */
const moodAt = (s: Step): FinMood => s.who === 'PAPERS' || s.who === 'BOOKS' ? 'reading' : s.who === 'FIN' ? 'found' : s.who === 'COLLEAGUE' ? 'idle' : s.ending.how === 'PERSON' ? 'sits' : 'happy';
export const stepWords = (s: Step, name: string) => s.who === 'PAPERS' ? 'The papers' : s.who === 'BOOKS' ? 'The books' : s.who === 'FIN' ? name : s.who === 'COLLEAGUE' ? s.name : ENDS[s.ending.how].long(name);

/** The days of a story on one line, a dot for every day that passes in between. Fin walks along it, and each stop can be pressed. */
export function Days({ steps, at, onGo, name, fin }: { steps: Step[]; at: number; onGo: (step: number) => void; name: string; /** False while Fin already stands in its panel beside the page. */ fin: boolean }) {
    const [walks, setWalks] = useState<-1 | 0 | 1>(0), was = useRef(at), place = (i: number) => `${(i + .5) / steps.length * 100}%`;
    useEffect(() => { if (was.current === at) return; const to = at > was.current ? 1 : -1; was.current = at; setWalks(to); const done = setTimeout(() => setWalks(0), 620); return () => clearTimeout(done); }, [at]);
    return <nav aria-label="Days of this story" className="relative print:hidden">
        {fin ? <div aria-hidden="true" className="relative h-[62px]" data-steps={walks ? '' : undefined}><span className="case-fin absolute bottom-0 -ml-[29px]" style={{ left: place(at) }}><AssistantFace size={58} mood={walks ? 'idle' : moodAt(steps[at])} walks={!!walks} faces={walks} onBand /></span></div> : null}
        <ol className="grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>{steps.map((s, i) => {
            const passed = i ? daysBetween(steps[i - 1].day, s.day) : 0, here = i === at, done = i <= at, End = s.who === 'END' ? ENDS[s.ending.how].icon : null;
            return <li key={i} className="relative flex min-w-0 flex-col items-center">
                {i ? <span aria-hidden="true" className={`absolute right-1/2 top-[22px] flex h-0 w-full items-center justify-evenly border-t-[2px] px-7 ${done ? 'border-[var(--ink)]' : 'border-dashed border-[var(--border)]'}`}>{Array.from({ length: Math.max(0, passed - 1) }, (_, d) => <span key={d} className={`-mt-[2px] size-[7px] rounded-full ${done ? 'bg-[var(--ink)]' : 'bg-[var(--border)]'}`} />)}</span> : null}
                <button type="button" onClick={() => onGo(i)} aria-current={here ? 'step' : undefined} aria-label={`${day(s.day)}: ${stepWords(s, name)}`} className="relative z-[1] flex min-h-11 min-w-11 flex-col items-center rounded-xl text-center">
                    <span className={`grid size-11 place-items-center rounded-full border-2 bg-[var(--canvas)] transition-colors ${here ? 'border-[var(--ink)] shadow-[0_0_0_3px_var(--canvas),0_0_0_5px_var(--ink)]' : done ? 'border-[var(--ink)]' : 'border-[var(--border)]'} ${s.who === 'END' && done ? s.ending.how === 'PERSON' ? '!bg-[var(--need)] !text-[var(--on-need)]' : '!bg-[var(--good)] !text-[var(--on-good)]' : ''}`}>
                        {s.who === 'PAPERS' ? <FileText size={20} /> : s.who === 'BOOKS' ? <BookOpenText size={20} /> : End ? <End size={21} /> : s.who === 'COLLEAGUE' ? <ColleagueFace who={s.name} size={24} /> : <AssistantFace size={27} mood="idle" />}</span>
                    <span className={`mt-1.5 text-[12px] leading-tight min-[360px]:text-[14px] sm:text-[15px] ${here ? 'font-semibold' : 'text-[var(--muted)]'}`}>{s.who === 'END' && s.ending.how === 'PERSON' ? 'Still open' : day(s.day)}</span>
                </button></li>;
        })}</ol>
    </nav>;
}
