import { fileStore } from '@/lib/server/files/store';
import { changeInbox, inbox } from '@/lib/server/inbox/http';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
/** Asking Fin to look now takes as long as the check does. */
export const maxDuration = 300;
const deps = () => ({ store: workspaceStore(), transport: fetch, files: fileStore() });
/** The company inbox and what Fin said each morning. */
export const GET = (request: Request) => inbox(request, deps());
/** Turns it on or off (Admin), asks Fin to look now, or says that something was of no use. */
export const POST = (request: Request) => changeInbox(request, deps());
