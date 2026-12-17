import { createAskHandler } from '@/lib/server/obsidian-demo/api-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
/** One question about the local notes, answered by Claude where FINGENCE_CLAUDE_TASKS names `assistant`. */
export const POST = createAskHandler();
