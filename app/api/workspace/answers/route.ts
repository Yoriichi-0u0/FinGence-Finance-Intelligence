import { changeAnswer, giveAnswer, listAnswers } from '@/lib/server/workspace/answers';
import { fileStore } from '@/lib/server/files/store';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const deps = () => ({ store: workspaceStore(), transport: fetch, files: fileStore() });
/** What Fin asked the team about a business, and the answers. */
export const GET = (request: Request) => listAnswers(request, deps());
/** An answer, or the wish not to be asked. */
export const POST = (request: Request) => giveAnswer(request, deps());
/** Another answer in its place, or none. */
export const PATCH = (request: Request) => changeAnswer(request, deps());
