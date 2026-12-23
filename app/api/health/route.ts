import { noStoreJson } from '@/lib/server/ai/request';
import { recentHealth } from '@/lib/server/health';

export const dynamic = 'force-dynamic';
const health = recentHealth();
/** Yes or no for each part, open to anyone: 503 when something needs looking at. */
export async function GET() {
    const state = await health();
    return noStoreJson(state, state.ok ? 200 : 503);
}
