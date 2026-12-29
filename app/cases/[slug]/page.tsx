import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StoryPage } from '@/components/cases/story';
import { caseOf } from '@/lib/cases/list';
import { placeViewport } from '@/lib/places/viewport';
import { member, today } from '../member';

export const viewport = placeViewport('documents');

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: PageProps<'/cases/[slug]'>): Promise<Metadata> {
  return { title: caseOf((await params).slug)?.title ?? 'Not found' };
}

export default async function Page({ params, searchParams }: PageProps<'/cases/[slug]'>) {
  await member();
  const { slug } = await params, { step } = await searchParams;
  if (!caseOf(slug)) notFound();
  return <StoryPage slug={slug} today={today()} step={typeof step === 'string' && /^\d{1,2}$/.test(step) ? Number(step) : 1} />;
}
