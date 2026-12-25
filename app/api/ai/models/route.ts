import { modelList } from '@/lib/server/ai/models';
import { noStoreJson as json } from '@/lib/server/ai/request';
import { processingGate } from '@/lib/server/workspace/session';

export const dynamic = 'force-dynamic';
/** The AI models this person can choose here. Names only: no key, address or usage. */
export async function GET(request: Request) {
    const gate = await processingGate(request.headers, { ai: true });
    if ('refusal' in gate) return json({ code: gate.refusal.code }, gate.refusal.status);
    return json(await modelList());
}
