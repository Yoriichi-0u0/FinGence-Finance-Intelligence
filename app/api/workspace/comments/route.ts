import { addComment, askAgain, listComments, removeComment } from '@/lib/server/workspace/comments';
import { fileStore } from '@/lib/server/files/store';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const deps = () => ({ store: workspaceStore(), transport: fetch, files: fileStore() });
/** What the team said about the payments of a business, or the last few comments of all. */
export const GET = (request: Request) => listComments(request, deps());
export const POST = (request: Request) => addComment(request, deps());
/** Asks again about a payment that was called normal. */
export const PATCH = (request: Request) => askAgain(request, deps());
export const DELETE = (request: Request) => removeComment(request, deps());
