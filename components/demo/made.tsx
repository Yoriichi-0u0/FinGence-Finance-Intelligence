'use client';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { useTechnicalDetail, useWorkspace } from '@/components/workspace/context';

/** How this run was made, in words: whose documents, where they were processed, and what an AI had to do with it. It stands at the foot of every page of results, and on Today under how FinGence checked. */
export function MadeWords({ context: c, own }: { context: ProcessingContext; /** Whether the visitor brought the documents. */ own: boolean }) {
    const { session } = useWorkspace(), technical = useTechnicalDetail();
    // Only a model whose proposal was accepted shaped this processing; a quarantined one did not.
    const models = [...new Set(c.documents.flatMap(d => d.interpretation?.decision === 'AUTO_ACCEPTED' && d.interpretation.receipt ? [d.interpretation.receipt.model] : []))], refused = !models.length && c.documents.some(d => d.interpretation?.receipt);
    const method = models.length ? technical ? `AI layout (${models.join(', ')} on Groq), checked by rules` : 'AI read the layout, rules checked every figure'
        : refused ? 'AI proposal quarantined, rules only'
        : session ? session.ai.enabled ? 'rule-based processing' : 'AI is off, rules only' : `rule-based processing ${c.job ? 'on the FinGence server' : 'in your browser'}, not live AI`;
    return <>{own ? 'Your documents' : 'Sample documents'}, {method}. {!session ? null : c.job ? 'Processed on the FinGence server and re-checked in your browser.' : 'Processed in your browser.'}</>;
}
