import { judgesSpending, spendingOf } from '../anomalies/spending';
import { nextMonth } from '../cash-forecast/next';
import { cashTotals } from '../poc-insights/model';
import type { QaFacts } from '../poc-finance-qa/answer';
import { tally } from '../reconciliation/tally';
import { needsYou, type NeedsYouRecord } from './attention';
import type { ProcessingContext } from './pipeline';
import { sourceWords } from '../document-ingestion/source-words';

/** Facts for the existing rule-based answerer, taken only from one completed processing context. */
export function qaFacts(context: ProcessingContext): QaFacts | null {
    const { scope, outputs } = context, bank = context.documents.find(d => d.role === 'BANK_STATEMENT' && d.decision === 'AUTO_ACCEPTED');
    if (!scope || !bank || !outputs.totals || !outputs.forecast) return null;
    const rows = outputs.history.accepted ? outputs.history.rows : outputs.bankRows, periods = [...new Set(rows.map(r => r.period))].sort();
    const counted = tally(context), open = needsYou(context), ids = (reason: NeedsYouRecord['reason']) => open.filter(r => r.reason === reason).map(r => r.bankRecordId ?? r.ledgerRecordIds.join(', '));
    return {
        selection: { sourceId: context.processingId, fileName: outputs.joined.some(j => j.side === 'BANK') ? sourceWords(outputs.report?.sources.filter(s => s.role === 'BANK_STATEMENT') ?? [])[0] ?? bank.name : bank.name, sha256: bank.sha256, businessId: scope.businessId, businessName: scope.businessName, period: scope.period, currency: scope.currency },
        businesses: [scope.businessId], periods, totals: outputs.totals,
        series: periods.map(period => ({ period, ...cashTotals(rows.filter(r => r.period === period)) })),
        // Each candidate is resolved against the books: confirmed by the ledger (explained) or flagged for Finance to check (escalated).
        candidates: outputs.anomalies.map(c => ({ rowId: c.row.rowId, severity: c.severity, rules: c.findings.map(f => f.ruleId), review: outputs.anomalyResolution?.items.find(a => a.row.rowId === c.row.rowId)?.resolution === 'CORROBORATED_BY_BOOKS' ? 'EXPLAINED' as const : outputs.anomalyResolution ? 'ESCALATED' as const : 'OPEN' as const })),
        reconciliation: outputs.reconciliationView, reconciliationReviews: null, ...(counted ? { counted } : {}), needsYou: { flagged: ids('FLAGGED'), unexplained: ids('UNEXPLAINED'), unidentified: ids('UNIDENTIFIED') }, forecast: outputs.forecast, next: nextMonth(outputs), pooled: null, ...(judgesSpending(outputs) ? { highSpending: spendingOf(outputs) } : {}),
    };
}
