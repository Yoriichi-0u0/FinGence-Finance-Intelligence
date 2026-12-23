'use client';
import { useEffect, useState } from 'react';
import { button, Callout } from '@/components/demo/shared';
import type { DocumentInput } from '@/lib/demo/pipeline';
import { sha256Hex } from '@/lib/history/saved-run';
import { alreadyProcessed, whoDid } from '@/lib/history/team';
import { periodLabel, useOpenRun, useTeamRuns, when } from './team-runs';

/** Before a person processes documents: whether someone in the team already processed exactly these files. It never stops them. */
export function AlreadyDone({ documents }: { documents: DocumentInput[] }) {
    const { data } = useTeamRuns(), { open, busy, problem } = useOpenRun(), [prints, setPrints] = useState<{ of: DocumentInput[]; sha256s: string[] } | null>(null);
    useEffect(() => {
        let live = true;
        void Promise.all(documents.map(d => sha256Hex(d.bytes))).then(sha256s => { if (live) setPrints({ of: documents, sha256s }); });
        return () => { live = false; };
    }, [documents]);
    const run = data && prints?.of === documents ? alreadyProcessed(data.runs, prints.sha256s) : null;
    if (!run) return null;
    return <Callout role="status" className="mt-4" title={`${whoDid(run)} already processed ${documents.length === 1 ? 'this document' : 'these documents'}`}>
        <p>{run.businessName}, {periodLabel(run.period)}, on {when(run.at)}. {run.filesKept ? 'Open that run to carry on from it. Processing again gives the same figures.' : 'It was saved without its documents, so process them again to see the results.'}</p>
        {run.filesKept ? <button type="button" className={`${button} mt-3`} disabled={!!busy} onClick={() => void open(run)}>{busy ? 'Opening' : 'Open that run'}</button> : null}
        {problem ? <p className="mt-2">{problem}</p> : null}
    </Callout>;
}
