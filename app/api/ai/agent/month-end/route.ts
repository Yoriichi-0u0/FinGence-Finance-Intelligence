import { monthEndGet, monthEndRun } from '@/lib/server/agent/http';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
/** A task stops itself after 240 seconds; the rest is for rebuilding the saved run. */
export const maxDuration = 300;
const deps = () => ({ store: workspaceStore(), transport: fetch });
/** Whether the month-end check is on here. With ?run=, what it already found in that run, checked again. */
export const GET = (request: Request) => monthEndGet(request, deps());
/** Every open item of a saved run, one by one: the lookups as they happen, then what was found about each. */
export const POST = (request: Request) => monthEndRun(request, deps());
