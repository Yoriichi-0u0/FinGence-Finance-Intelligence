'use client';
import { useContext, useMemo } from 'react';
import { DemoContext } from '@/components/demo/context';
import { useInbox } from '@/components/inbox/use-inbox';
import { useWork } from '@/components/workspace/handling';
import type { Stop } from '@/lib/fin/round';
import { readToday } from '@/lib/today';
import { byMorning, standing } from '@/lib/workspace/inbox';

/** The stops of the round, from the checked records. Until lib/fin/guide.ts is here: the open payments nobody has taken. */
export function useStops(): Stop[] {
    const c = useContext(DemoContext)?.context ?? null, work = useWork(), open = useMemo(() => c ? readToday(c)?.open ?? [] : [], [c]);
    const { data } = useInbox(), newest = useMemo(() => data?.inbox ? byMorning(data).newest : null, [data]);
    return useMemo(() => !c && newest ? standing(newest).filter(t => t.content.item).map(t => ({ key: t.content.item!, page: '/inbox' as const, at: t.content.item, say: 'Look at this one next. Its invoice says whether the amount is right.', go: 'Show me' })) : open.filter(o => !work?.some(w => w.processingId === c?.processingId && w.item === o.item)).map(o => ({ key: o.item, page: '/' as const, at: o.item, say: 'Find the invoice first. Pay nothing more until it agrees.', go: 'Show me' })), [open, work, c, newest]);
}
