import { dailyNotices } from '@/lib/server/notify/cron';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;
/** On working days, when the office opens (vercel.json). */
export const GET = (request: Request) => dailyNotices(request, { store: workspaceStore(), transport: fetch, cron: process.env.CRON_SECRET });
