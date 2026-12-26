/**
 * The browser's side of the month-end check. Fin starts it by itself once for a run processed in this tab, with at most
 * FIRST_ITEMS open items; a click goes on with the rest, and starts it for a run opened from History. The whole team reads what it found.
 */
import { MONTH_END_VERSION, type MonthEndPart, type MonthEndReply } from './agent-wire';
import { runTaskStore, type TaskState } from './run-task';

export type MonthEndDone = Extract<MonthEndReply, { status: 'CHECKED' | 'NOTHING_OPEN' }>;
export type MonthEndState = TaskState<MonthEndDone>;
export const monthEnd = runTaskStore<MonthEndReply, MonthEndDone>('month-end', MONTH_END_VERSION, (r): r is MonthEndDone => r.status === 'CHECKED' || r.status === 'NOTHING_OPEN', r => r.status === 'CHECKED' ? r.left : 0);
/** What a click asks for: the rest after a finding, the same again after a failure, and otherwise all of it. */
export const partOnClick = (state: MonthEndState): MonthEndPart | undefined => state.status === 'DONE' ? 'REST' : state.status === 'ENDED' ? state.part : undefined;
