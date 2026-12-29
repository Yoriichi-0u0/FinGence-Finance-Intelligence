import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { requireRole } from '@/lib/server/workspace/session';
import { workspaceEnabled } from '@/lib/server/workspace/store';

/** The use cases are for everybody who signs in, as the Inbox is: 404 without the workspace. */
export async function member() {
  if (!workspaceEnabled()) notFound();
  const who = await requireRole(await headers(), 'FINANCE');
  if ('refusal' in who && who.refusal.status === 401) redirect('/sign-in');
  if ('refusal' in who) notFound();
}
/** The day it is where the team works. */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuching' });
