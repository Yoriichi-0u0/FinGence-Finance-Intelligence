import { paper } from '@/lib/server/inbox/http';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
/** One paper of the inbox: `?through=2027-01-04&name=…`. */
export const GET = (request: Request) => paper(request, { store: workspaceStore(), transport: fetch });
