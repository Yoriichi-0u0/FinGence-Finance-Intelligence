import {
  FINANCIAL_EXPLANATION_LIMITATION_TEXT,
  formatReportMoney,
  type ValidatedFinancialExplanation,
} from "@/lib/ai-reporting";

function SectionHeading({ id, children }: { id: string; children: string }) {
  return <h3 id={id} className="border-b border-black pb-1 text-[15px] font-bold leading-6 underline decoration-1 underline-offset-2">{children}</h3>;
}

const narrativeSections = [
  ["Report purpose and scope", "reportScope"],
  ["Source activity", "sourceActivity"],
  ["Evidence quality", "evidenceQuality"],
  ["Management review focus", "reviewFocus"],
  ["Outlook and limits", "outlookAndLimits"],
] as const;

export function ReportAiExplanationSection({ explanation }: { explanation: ValidatedFinancialExplanation }) {
  const references = new Map(explanation.references.map(reference => [reference.evidenceId, reference.label]));
  return (
    <section aria-labelledby="ai-management-explanation-title" className="space-y-4 border-2 border-black p-4 break-inside-avoid">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[0.1em]">AI-assisted explanation</p>
          <SectionHeading id="ai-management-explanation-title">Management Narrative - Requires Human Review</SectionHeading>
        </div>
        <span className="border border-black px-2 py-1 text-[8px] font-bold uppercase">Groq | {explanation.generation.modelIdentifier}</span>
      </div>
      <p className="border-y border-black py-3 text-[13px] leading-6">{explanation.managementSummary}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {narrativeSections.map(([label, key]) => <article key={key} className={key === "reportScope" ? "sm:col-span-2" : ""}><h4 className="text-[10px] font-bold uppercase tracking-[0.08em]">{label}</h4><p className="mt-1 text-[11px] leading-5">{explanation.sectionNarratives[key]}</p></article>)}
      </div>
      <div>
        <h4 className="text-[10px] font-bold uppercase tracking-[0.08em]">Application-verified evidence context</h4>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {explanation.claims.map(({ claim }) => <article key={claim.claimId} className="border border-slate-400 p-3 text-[9px] leading-4"><p>{claim.text}</p>{claim.valueAssertions.map(value => <p key={`${claim.claimId}:${value.evidenceId}`} className="mt-2 font-bold tabular-nums">{references.get(value.evidenceId) ?? "Verified source value"}: {formatReportMoney(value.currency, value.exactValue)}</p>)}</article>)}
        </div>
      </div>
      <div className="border-t border-black pt-3 text-[9px] leading-4">
        <p className="font-bold">Limitations carried into the explanation</p>
        <ul className="mt-1 list-disc pl-5">{explanation.limitationCodes.map(code => <li key={code}>{FINANCIAL_EXPLANATION_LIMITATION_TEXT[code]}</li>)}</ul>
        <p className="mt-2"><strong>Assurance boundary.</strong> FinGence binds the verified figures and evidence references. The model writes prose only; structural checks do not prove every sentence is semantically correct and do not authorize publication.</p>
      </div>
    </section>
  );
}
