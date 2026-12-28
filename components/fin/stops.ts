'use client';
import { useContext, useMemo } from 'react';
import { DemoContext } from '@/components/demo/context';
import { useInbox } from '@/components/inbox/use-inbox';
import { useWork } from '@/components/workspace/handling';
import { roundOf, type Stop } from '@/lib/fin/guide';
import { latest } from '@/lib/workspace/inbox';
import { useQuestions } from './asking';

/** The stops of the round as things are now: worked out again when someone takes, settles or explains one. */
export function useStops(): Stop[] {
    const context = useContext(DemoContext)?.context ?? null, work = useWork(), questions = useQuestions(context), { data } = useInbox(), morning = useMemo(() => data?.inbox ? latest(data).now : null, [data]);
    return useMemo(() => roundOf({ context, work, questions, morning }), [context, work, questions, morning]);
}
