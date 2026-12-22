/**
 * The most documents one run may hold: twelve monthly bank statements, twelve monthly ledgers, a bank history and room to
 * spare. The page, a server job, a saved run and the database (supabase/sql/workspace-v16-monthly-files.sql) share it.
 * A larger set is always refused with a reason, never cut to size.
 */
export const MAX_RUN_DOCUMENTS = 30;
/** Why a choice of files cannot be used, or null when it can. */
export function tooManyFiles(count: number): string | null {
    return count <= MAX_RUN_DOCUMENTS ? null : `You chose ${count} files, and one run takes at most ${MAX_RUN_DOCUMENTS}. None of them were added. Choose fewer files and try again.`;
}
