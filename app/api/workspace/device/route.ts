import { changeDevice, noticeKey } from '@/lib/server/notify/http';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
const deps = () => ({ store: workspaceStore(), transport: fetch });
/** The key a browser needs to turn notifications on. */
export const GET = (request: Request) => noticeKey(request, deps());
/** Turns notifications on or off on this device, says whether they are on, or sends a test to it. */
export const POST = (request: Request) => changeDevice(request, deps());
