/** The browser's side of the month-end check. It starts only by a click, and the whole team reads what it found. */
import { MONTH_END_VERSION, type MonthEndReply } from './agent-wire';
import { runTaskStore, type TaskState } from './run-task';

export type MonthEndDone = Extract<MonthEndReply, { status: 'CHECKED' | 'NOTHING_OPEN' }>;
export type MonthEndState = TaskState<MonthEndDone>;
export const monthEnd = runTaskStore<MonthEndReply, MonthEndDone>('month-end', MONTH_END_VERSION, (r): r is MonthEndDone => r.status === 'CHECKED' || r.status === 'NOTHING_OPEN');
