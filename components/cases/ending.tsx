import { Check, Files, UserRound } from 'lucide-react';
import type { Ending } from '@/lib/cases';

/** How a case ends, in the same words and with the same sign on its card and at the end of its story. Yellow is for what needs a person, as everywhere. */
export const ENDS: Record<Ending['how'], { icon: typeof Files; short: string; long: (name: string) => string }> = {
    PERSON: { icon: UserRound, short: 'Waits for a person', long: () => 'It waits for a person' },
    PAPERS: { icon: Files, short: 'Later papers end it', long: () => 'Later papers end it' },
    ALONE: { icon: Check, short: 'FinGence works it out alone', long: () => 'FinGence works it out alone' },
};
const SIGN = { PERSON: 'bg-[var(--need)] text-[var(--on-need)] ring-[1.5px] ring-inset ring-[var(--need-edge)]', PAPERS: 'text-[var(--good-ink)] ring-[1.5px] ring-inset ring-[var(--good-line)]', ALONE: 'bg-[var(--good)] text-[var(--on-good)]' };
/** The sign alone, with its words for whoever cannot see it. The heading above the cards says them to everybody else. */
export function EndMark({ how, words = false }: { how: Ending['how']; words?: boolean }) {
    const { icon: Icon, short } = ENDS[how], sign = <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full ${SIGN[how]}`}><Icon size={16} strokeWidth={2.3} /></span>;
    return words ? <span className="inline-flex items-center gap-2">{sign}{short}</span> : <>{sign}<span className="sr-only">{short}</span></>;
}
