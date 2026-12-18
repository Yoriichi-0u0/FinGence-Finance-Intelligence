import { reportRun, reportStatus } from '@/lib/server/agent/http';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
/** A task stops itself after 240 seconds; the rest is for rebuilding the saved run. */
export const maxDuration = 300;
const deps = () => ({ store: workspaceStore(), transport: fetch });
/** Whether Claude writes the report's commentary here. */
export const GET = () => reportStatus(deps());
/** The commentary of a saved run's report: the lookups as they happen, then the sections that passed their checks. */
export const POST = (request: Request) => reportRun(request, deps());
