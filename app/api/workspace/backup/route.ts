import { downloadBackup } from '@/lib/server/workspace/backup';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
/** Superadmin only: the workspace's rows and documents as one file. A POST, so no link or other site can start it. */
export const POST = (request: Request) => downloadBackup(request, { store: workspaceStore(), transport: fetch });
