import { liveDeps, resetPassword } from '@/lib/server/workspace/handlers';

export const dynamic = 'force-dynamic';
export const POST = (request: Request) => resetPassword(request, liveDeps());
