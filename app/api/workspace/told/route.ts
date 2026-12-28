import { listTold, tell, untell } from '@/lib/server/workspace/told';
import { fileStore } from '@/lib/server/files/store';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const deps = () => ({ store: workspaceStore(), transport: fetch, files: fileStore() });
/** What the team told Fin. */
export const GET = (request: Request) => listTold(request, deps());
/** A goal, or a sentence about what to watch. */
export const POST = (request: Request) => tell(request, deps());
export const DELETE = (request: Request) => untell(request, deps());
