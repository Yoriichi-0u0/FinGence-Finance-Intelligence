import type { CaseKind } from './index';

/**
 * What Claude really said about these payments, recorded once from the morning check on the same papers, so a story shows the agent's own words and
 * still costs nothing to read. Kept word for word. A test holds every amount and date in them against the papers.
 */
export type Recorded = { /** The model, and the day it was asked. */ by: string; on: string; sentences: string[] };
export const RECORDED: Partial<Record<CaseKind, Recorded>> = {};
