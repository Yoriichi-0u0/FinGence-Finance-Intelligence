import { agentAnswer, agentStatus } from '@/lib/server/agent/http';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
/** A task stops itself after 240 seconds; the rest is for rebuilding the saved run. */
export const maxDuration = 300;
const deps = () => ({ store: workspaceStore(), transport: fetch });
/** Whether Claude answers for the assistant here. */
export const GET = () => agentStatus(deps());
/** One question about a saved run: the lookups as they happen, then the checked answer. */
export const POST = (request: Request) => agentAnswer(request, deps());
