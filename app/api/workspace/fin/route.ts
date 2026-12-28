import { changeFinPause, finWork } from '@/lib/server/workspace/fin-work';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
const deps = () => ({ store: workspaceStore(), transport: fetch });
/** What Fin did in the last 30 days, and whether the team paused what it does by itself. */
export const GET = (request: Request) => finWork(request, deps());
/** Pauses that, or lets it go on. */
export const POST = (request: Request) => changeFinPause(request, deps());
