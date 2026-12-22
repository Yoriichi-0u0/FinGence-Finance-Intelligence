import { reviewGet, reviewRun } from '@/lib/server/agent/http';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
/** A task stops itself after 240 seconds; the rest is for rebuilding the saved run. */
export const maxDuration = 300;
const deps = () => ({ store: workspaceStore(), transport: fetch });
/** Whether Fin reviews runs by itself here. With ?run=, what it already found in that run, checked again. */
export const GET = (request: Request) => reviewGet(request, deps());
/** Fin's own review of a saved run: the lookups as they happen, then what it found. */
export const POST = (request: Request) => reviewRun(request, deps());
