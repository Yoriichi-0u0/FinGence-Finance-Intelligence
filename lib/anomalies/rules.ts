import { RULES, type Candidate, type RuleId } from '../poc-anomalies/detector';
import type { SourceRow } from '../poc-anomalies/source';
import { PATTERNS, type PatternCandidate, type PatternFinding, type PatternId, type Returned } from './patterns';

/** Every rule that can mark a bank record: the ones the books can answer, and the payment patterns they cannot. */
export type AnomalyRuleId = RuleId | PatternId;
export const ANOMALY_RULES: Record<AnomalyRuleId, { title: string; basis: string }> = { ...RULES, ...PATTERNS };
export type AnomalyFinding = Candidate['findings'][number] | PatternFinding;
export type AnomalyCandidate = { row: SourceRow; severity: 'HIGH' | 'MEDIUM'; findings: AnomalyFinding[]; returned?: Returned };

export const isPattern = (f: AnomalyFinding): f is PatternFinding => f.ruleId in PATTERNS;
export const patternsOf = (c: { findings: AnomalyFinding[] }): PatternFinding[] => c.findings.filter(isPattern);

/** One candidate a record, by date and then ID, as the detector lists them. What the books cannot settle comes first in it. */
export function joinCandidates(records: Candidate[], patterns: PatternCandidate[]): AnomalyCandidate[] {
    const all = new Map<string, AnomalyCandidate>(patterns.map(p => [p.row.rowId, p]));
    for (const c of records) { const p = all.get(c.row.rowId); all.set(c.row.rowId, p ? { row: c.row, severity: p.severity === 'HIGH' ? 'HIGH' : c.severity, findings: [...p.findings, ...c.findings], ...(p.returned ? { returned: p.returned } : {}) } : c); }
    return [...all.values()].sort((a, b) => a.row.date.localeCompare(b.row.date) || a.row.rowId.localeCompare(b.row.rowId));
}
