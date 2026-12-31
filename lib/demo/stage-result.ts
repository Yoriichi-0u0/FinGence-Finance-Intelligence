import type { Stage } from './pipeline';

/**
 * What a stage reports, for a page or a report. The matching stage counts lines, one month at a time, while every page counts payments and
 * receipts (`tally()`), so its result is named for what it is. The stage's own words stay as they are, for the Technical log and saved runs.
 */
export const stageResult = (stage: Pick<Stage, 'id' | 'summary'>): string =>
    stage.id === 'RECONCILE' && /outcomes matched automatically/.test(stage.summary) ? `First pass, month by month: ${stage.summary}` : stage.summary;
