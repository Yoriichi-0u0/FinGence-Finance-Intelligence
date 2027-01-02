import type { Metadata } from 'next';
import { CasesPage } from '@/components/cases/overview';
import { member, today } from './member';


export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Use cases' };

export default async function Page() {
  await member();
  return <CasesPage today={today()} />;
}
