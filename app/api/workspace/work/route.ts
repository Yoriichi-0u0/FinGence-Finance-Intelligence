import { changeWork, listWork } from '@/lib/server/workspace/work';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
const deps = () => ({ store: workspaceStore(), transport: fetch });
/** Who in the team is handling which open item. */
export const GET = (request: Request) => listWork(request, deps());
/** Take, finish, give back or reopen one. */
export const POST = (request: Request) => changeWork(request, deps());
