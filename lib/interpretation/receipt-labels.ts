import type { ModelReceipt } from './contracts';

/** How a layout model is named to readers: a Groq model "on Groq", a model FinGence runs itself "hosted by FinGence". */
export function receiptModelLabel(receipt: Pick<ModelReceipt, 'provider' | 'model'>): string {
    return receipt.provider === 'GROQ' ? `${receipt.model} on Groq` : `${receipt.model}, hosted by FinGence`;
}
