'use client';
import { HardDriveDownload } from 'lucide-react';
import { primaryButton } from '@/components/demo/shared';
import type { BackupOutcome } from '@/lib/workspace/save-backup';

const PRIVATE = 'It holds the saved documents and everyone\'s email, so keep it somewhere private.';
const size = (bytes: number) => bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
/** `url`: where the browser holds a file that is ready but not saved yet. */
export type ShownBackup = Exclude<BackupOutcome, { state: 'READY' }> | (Extract<BackupOutcome, { state: 'READY' }> & { url: string });

/** What became of the backup, right beside the button that made it. */
export function BackupResult({ result }: { result: ShownBackup }) {
    if (result.state === 'CANCELLED') return null;
    if (result.state === 'FAILED') return <p role="alert" className="rounded-xl border border-[var(--warn-line)] bg-[var(--warn-soft)] p-3">{result.why}</p>;
    if (result.state === 'SAVED') return <p role="status" className="rounded-xl border border-[var(--good-line)] bg-[var(--good-soft)] p-3"><strong>Saved</strong> as <span className="break-all">{result.name}</span> ({size(result.bytes)}). The file was read back and is complete. {PRIVATE}</p>;
    return <div role="status" className="space-y-3 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-3">
        <p><strong>The backup is ready, but not saved yet</strong> ({size(result.bytes)}). Save it now: it is gone when you leave this page. {PRIVATE}</p>
        <a className={primaryButton} href={result.url} download={result.name}><HardDriveDownload aria-hidden="true" size={16} />Save the file</a>
        <p className="text-xs text-[var(--muted)]">Nothing in your downloads? Your browser may have blocked it. Reload this page, then try again.</p>
    </div>;
}
