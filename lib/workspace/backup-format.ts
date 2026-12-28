/**
 * What a backup file holds, one JSON value a line. The server writes it (lib/server/workspace/backup.ts), the browser checks
 * that it ends properly before saving it, and scripts/backup-verify.mjs restores it.
 */
export const BACKUP_FORMAT = 'fingence-backup-v1';
/** In the order a restore needs: a row only refers to rows before it. The same list is in workspace-v22-comments.sql. */
export const BACKUP_TABLES = ['organizations', 'members', 'audit', 'preferences', 'assistant_settings', 'uat_results', 'ai_calls', 'saved_files', 'saved_runs', 'item_work', 'fin_findings', 'fin_told', 'fin_answers', 'inboxes', 'fin_mornings', 'fin_things', 'payment_comments'] as const;
export type BackupLine =
    | { backup: string; at: string }
    | { table: string; row: Record<string, unknown> }
    | { document: string; base64: string }
    /** How many rows of each table, and documents, are above. Its absence means that the file was cut short. */
    | { end: Record<string, number> };

/** Whether a downloaded file is whole: it starts as a backup and its last line is the ending. Reads only its two ends, as it can be large. */
export async function wholeBackup(file: Blob): Promise<boolean> {
    const start = await file.slice(0, 1_000).text(), end = (await file.slice(-10_000).text()).trimEnd(), last = end.slice(end.lastIndexOf('\n') + 1), first = start.slice(0, start.indexOf('\n'));
    try { return (JSON.parse(first) as { backup?: string }).backup === BACKUP_FORMAT && typeof (JSON.parse(last) as { end?: object }).end === 'object'; }
    catch { return false; }
}
