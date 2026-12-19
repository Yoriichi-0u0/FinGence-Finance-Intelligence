import { wholeBackup } from './backup-format';

/**
 * Takes a backup so that "saved" is true when the page says it. A browser may refuse, silently, a file that a page saves on
 * its own long after the click, and once it has refused one it can refuse the next clicks in that tab as well. So where the
 * browser can ask the person for a place first (Chrome, Edge), the backup is written straight into that file and read back
 * from the disk. Elsewhere the person gets a link to save it with, and the page does not claim more than that.
 */
export type SavePicker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
    name: string; createWritable: () => Promise<WritableStream<Uint8Array>>; getFile: () => Promise<Blob>;
}>;
export type BackupOutcome =
    | { state: 'SAVED'; name: string; bytes: number }
    /** Whole, but still only in the browser: the person has to save it. */
    | { state: 'READY'; name: string; bytes: number; file: Blob }
    | { state: 'FAILED'; why: string }
    | { state: 'CANCELLED' };

const REFUSED: Record<string, string> = {
    FORBIDDEN: 'Only a Superadmin can make a backup.', SIGN_IN_REQUIRED: 'Please sign in again, then try once more.', SESSION_ENDED: 'Please sign in again, then try once more.',
    WORKSPACE_UNAVAILABLE: 'The workspace cannot be reached right now. Please try again in a minute.',
};
const failed = (why: string): BackupOutcome => ({ state: 'FAILED', why });

/** Call it directly from the click: the browser only asks where to save in answer to one. */
export async function takeBackup({ request, pick }: { request: () => Promise<Response>; pick: SavePicker | undefined }): Promise<BackupOutcome> {
    const suggestedName = `fingence-backup-${new Date().toISOString().slice(0, 10)}.ndjson`;
    let target: Awaited<ReturnType<SavePicker>> | null = null;
    if (pick) try { target = await pick({ suggestedName, types: [{ description: 'FinGence backup', accept: { 'application/x-ndjson': ['.ndjson'] } }] }); }
    catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return { state: 'CANCELLED' }; }
    // The browser makes an empty file as soon as a place is chosen.
    const leftover = target ? ` If ${target.name} is there, delete it.` : '';
    try {
        const res = await request();
        if (!res.ok || !res.body) { const code = (await res.json().catch(() => null) as { code?: string } | null)?.code; return failed(`${REFUSED[code ?? ''] ?? `FinGence could not make a backup (${code ?? res.status}). Please try again.`}${leftover}`); }
        if (!target) {
            const file = await res.blob();
            if (!await wholeBackup(file)) return failed('The backup did not arrive complete, so there is nothing to save. Please try again.');
            return { state: 'READY', name: /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? suggestedName, bytes: file.size, file };
        }
        // Closes the file when the last piece is written, and gives it up when the connection breaks.
        await res.body.pipeTo(await target.createWritable());
        const onDisk = await target.getFile();
        return await wholeBackup(onDisk) ? { state: 'SAVED', name: target.name, bytes: onDisk.size } : failed(`The file ${target.name} is not complete. Please delete it and try again.`);
    } catch { return failed(`No backup was saved: the connection broke or the file could not be written.${leftover} Please try again.`); }
}
