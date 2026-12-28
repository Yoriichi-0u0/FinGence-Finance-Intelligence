import { fileStore } from '@/lib/server/files/store';
import { dailyMorning } from '@/lib/server/inbox/cron';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
/** Once a day, before the office opens (vercel.json). */
export const GET = (request: Request) => dailyMorning(request, { store: workspaceStore(), transport: fetch, files: fileStore(), secret: process.env.CRON_SECRET });
