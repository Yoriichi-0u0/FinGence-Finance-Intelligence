'use client';
import { useContext, useMemo } from 'react';
import { DemoContext } from '@/components/demo/context';
import { useInbox } from '@/components/inbox/use-inbox';
import { useWork } from '@/components/workspace/handling';
import { roundOf, type Stop } from '@/lib/fin/guide';
import type { Known } from '@/lib/fin/round';
import { latest } from '@/lib/workspace/inbox';
import { useQuestions } from './asking';

/** The stops of the round as things are now: worked out again when someone takes, settles or explains one. */
export function useStops(): { stops: Stop[]; known: Known } {
    const context = useContext(DemoContext)?.context ?? null, work = useWork(), questions = useQuestions(context), { data } = useInbox(), morning = useMemo(() => data?.inbox ? latest(data).now : null, [data]);
    const stops = useMemo(() => roundOf({ context, work, questions: questions ?? 0, morning }), [context, work, questions, morning]);
    const period = context?.processingId ?? null, answers = questions !== null, said = useMemo(() => data ? morning?.things.map(t => t.id) ?? [] : null, [data, morning]);
    return useMemo(() => ({ stops, known: { period, answers, morning: said } }), [stops, period, answers, said]);
}
