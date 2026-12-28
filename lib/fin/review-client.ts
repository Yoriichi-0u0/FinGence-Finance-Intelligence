/**
 * The browser's side of Fin's own review. It starts by itself once for a run processed in this tab, and by a click for a run
 * opened from History. What the team already has for the same documents is shown instead of asking again.
 */
import { REVIEW_VERSION, type ReviewReply } from './agent-wire';
import { runTaskStore, type TaskState } from './run-task';

export type Reviewed = Extract<ReviewReply, { status: 'REVIEWED' }>;
export type ReviewState = TaskState<Reviewed>;
const store = runTaskStore<ReviewReply, Reviewed>('review', REVIEW_VERSION, (r): r is Reviewed => r.status === 'REVIEWED');
export const onReview = store.on, reviewOf = store.of, lookForReview = store.look, startReview = store.start, leaveReview = store.leave, reviewLeft = store.wasLeft, wasStarted = store.wasStarted, reviewAvailable = store.available;
