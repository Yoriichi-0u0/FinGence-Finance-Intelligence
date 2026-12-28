'use client';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import type { DeviceState } from '@/lib/notify/device';
import { useDevice } from './use-device';

/** One quiet line on the Inbox page, only where it leads somewhere: they are off, and this device can have them. */
export function NoticesLine() { return <NoticesLineFor state={useDevice().here?.state} />; }
export function NoticesLineFor({ state }: { state: DeviceState | undefined }) {
    if (state !== 'off' && state !== 'home-first') return null;
    return <p data-notices-line className="flex items-center gap-2.5 text-[16px] print:hidden"><Bell aria-hidden="true" size={18} className="shrink-0 text-[var(--muted)]" /><Link href="/account" className="inline-flex min-h-11 items-center underline underline-offset-4">Get notifications on this device</Link></p>;
}
