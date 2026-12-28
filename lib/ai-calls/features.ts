/**
 * Every feature that calls an AI model, by slug. The Technical log shows the label; the owner says whose it is.
 * Adding an AI feature? Add one line here (slug: lower-case words joined by hyphens) and pass the slug to withAiCall.
 * See docs/ai-integration/ai-calls.md.
 */
export const AI_FEATURES = {
    'layout-interpretation': { label: 'Document layout reading', owner: 'Chia_0u0' },
    'finance-qa': { label: 'Finance Q&A', owner: 'Chia_0u0' },
    'report-commentary': { label: 'Report commentary', owner: 'Chia_0u0' },
    'ai03-proposal': { label: 'Ingestion experiment (increment 03)', owner: 'Chia_0u0' },
    'ingestion-proposal': { label: 'Ingestion experiment (OpenAI)', owner: 'Chia_0u0' },
    'finance-chat': { label: 'Finance chatbot', owner: 'Jason' },
    'fin-assistant': { label: 'AI assistant (Fin)', owner: 'Chia_0u0' },
    'fin-review': { label: 'Fin\'s own review of a run', owner: 'Chia_0u0' },
    'fin-watch': { label: 'What to watch, read once', owner: 'Chia_0u0' },
    'fin-month-end': { label: 'Fin\'s month-end check', owner: 'Chia_0u0' },
    'fin-morning': { label: 'Fin\'s morning check', owner: 'Chia_0u0' },
    'recon-suggest': { label: 'Reconciliation suggestions', owner: 'Celester' },
    'report-explain': { label: 'AI report', owner: 'Chia_0u0' },
    'forecast-note': { label: 'Forecast notes', owner: 'Frederick' },
} as const satisfies Record<string, { label: string; owner: string }>;
export type AiFeature = keyof typeof AI_FEATURES;
export const featureLabel = (slug: string) => (AI_FEATURES as Record<string, { label: string } | undefined>)[slug]?.label ?? slug;
