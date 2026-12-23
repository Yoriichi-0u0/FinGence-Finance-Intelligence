/**
 * The most documents one run may hold: twelve monthly bank statements, twelve monthly ledgers, a bank history and room to
 * spare. The page, a server job, a saved run and the database (supabase/sql/workspace-v16-monthly-files.sql) share it.
 * A larger set is always refused with a reason, never cut to size.
 */
export const MAX_RUN_DOCUMENTS = 30;
/** Why a choice of files cannot be used, or null when it can. `kept`: how many files chosen before stay on the page. */
export function tooManyFiles(count: number, kept = 0): string | null {
    const still = kept === 1 ? ' The file you chose before is still here.' : kept ? ` The ${kept} files you chose before are still here.` : '';
    return count <= MAX_RUN_DOCUMENTS ? null : `You chose ${count} files, and one run takes at most ${MAX_RUN_DOCUMENTS}. None of them were added. Choose fewer files and try again.${still}`;
}
/** The very same file chosen twice counts once: which files to keep, and what to tell the person. */
export function onceEach<T extends { name: string; bytes: Uint8Array }>(files: T[]): { files: T[]; notice: string | null } {
    const kept: T[] = [], twice: string[] = [];
    for (const f of files) {
        const same = kept.find(k => k.bytes.byteLength === f.bytes.byteLength && k.bytes.every((b, i) => b === f.bytes[i]));
        if (same) twice.push(`${f.name} is the same file as ${same.name}`); else kept.push(f);
    }
    return { files: kept, notice: twice.length ? `${twice.join('. ')}. ${twice.length === 1 ? 'It counts' : 'Each counts'} once.` : null };
}
/**
 * The most scans and photos one run may read, and the most scanned pages they may hold together. The reader (OCR) takes about
 * ten seconds for each page, measured on a Mac, and a hosted job ends after 300 seconds: 20 pages leave a third of that for a
 * slower machine and the other steps. It is also the longest PDF FinGence reads (MAX_PDF_PAGES), so one file never exceeds it.
 * A PDF that holds its text is read in a few milliseconds and does not count.
 */
export const MAX_SCANS = 8;
export const MAX_SCANNED_PAGES = 20;
/**
 * The most layouts one run may ask AI about. The AI service takes only a few calls each minute. Files whose column headings
 * are the same share one layout, so a year of monthly statements from one bank is one. Files in the standard layout need none.
 */
export const MAX_NEW_LAYOUTS = 8;
export type RunRefusal = 'TOO_MANY_DOCUMENTS' | 'TOO_MANY_SCANS' | 'TOO_MANY_LAYOUTS';
/** A set of documents that is not processed at all. Thrown before any of them is read with AI or by OCR. */
export class RunRefused extends Error { constructor(readonly code: RunRefusal) { super(code); } }
/** What a person reads for such a refusal; null for any other code. */
export function refusalText(code: string | null | undefined): string | null {
    if (code === 'TOO_MANY_DOCUMENTS') return `One run takes at most ${MAX_RUN_DOCUMENTS} documents, and every sheet of an Excel file counts as one. These files hold more, so nothing was processed. Choose fewer files, or remove the sheets that are not needed.`;
    if (code === 'TOO_MANY_SCANS') return `One run can read at most ${MAX_SCANS} scans or photos, with ${MAX_SCANNED_PAGES} scanned pages in all, because each page takes time to read. These files hold more, so nothing was processed. Choose fewer of them, or use the PDFs or CSV files your bank offers for download.`;
    if (code === 'TOO_MANY_LAYOUTS') return `One run can read at most ${MAX_NEW_LAYOUTS} different layouts that are new to FinGence. These files hold more, so nothing was processed. Choose fewer files and try again.`;
    return null;
}
