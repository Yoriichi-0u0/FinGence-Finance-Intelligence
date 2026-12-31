import type { Stage } from './pipeline';

/**
 * What a stage reports, for a page or a report. The matching stage counts lines, one month at a time, while every page counts payments and
 * receipts (`tally()`), so that count is named as the first pass. What the rules did afterwards is not the first pass, and the stage counts its
 * entries otherwise than a reader does, so it is told without numbers. The stage's own words stay, for the Technical log and saved runs.
 */
export const stageResult = (stage: Pick<Stage, 'id' | 'summary'>): string =>
    stage.id === 'RECONCILE' ? stage.summary.replace(/^(?:(\d+ months reconciled \([^)]*\)); )?(\d+ outcomes matched automatically); .*? unexplained(?: and flagged)?\./, (_, months: string | undefined, matched: string) => `${months ? `${months}. ` : ''}First pass, month by month: ${matched}. Stated rules then took up the rest.`) : stage.summary;
