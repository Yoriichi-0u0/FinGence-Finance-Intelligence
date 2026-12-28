import { FinHere } from '@/components/fin/round';
import { CircleEllipsis } from "lucide-react";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    // The lower part of the band in the colour of the place (components/app-shell.tsx draws the upper part).
    <><header className="wide-ground selvedge dyed mb-11 flex flex-col gap-4 pb-7 [--ground:var(--place)] sm:flex-row sm:items-end sm:justify-between sm:pb-8 print:mb-6 print:pb-0">
      <div className="min-w-0">
        <p className="mb-1.5 text-[14px] font-bold text-[var(--brand)]">{eyebrow ?? "FinGence"}</p>
        <h1 className="text-[32px] font-extrabold leading-[1.06] tracking-[-0.03em] text-[var(--ink)] sm:text-[40px]">
          {title}
        </h1>
        {description ? <p className="mt-2.5 max-w-3xl text-[16px] leading-relaxed text-[var(--muted)] sm:text-[17px]">{description}</p> : null}
      </div>
      {actions ? <div className="min-w-0 max-w-full sm:w-auto sm:shrink-0">{actions}</div> : null}
    </header><FinHere /></>
  );
}

export function Panel({
  title,
  eyebrow,
  action,
  children,
  className = "",
  id,
}: {
  title?: string;
  eyebrow?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`panel-shadow min-w-0 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] ${className}`}>
      {title || action ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--border)] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            {eyebrow ? (
              <p className="mb-0.5 text-[12px] font-semibold text-[var(--brand)]">
                {eyebrow}
              </p>
            ) : null}
            {title ? <h2 className="text-[18px] font-bold tracking-[-0.015em] text-[var(--ink)]">{title}</h2> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** A badge's colour by what the word means. The word is always there; the colour only helps to find it. */
const TONE = {
  good: "bg-[var(--good-soft)] text-[var(--good-ink)] ring-[var(--good-line)]",
  bad: "bg-[var(--bad-soft)] text-[var(--bad-ink)] ring-[var(--bad-line)]",
  warn: "bg-[var(--warn-soft)] text-[var(--warn-ink)] ring-[var(--warn-line)]",
  brand: "bg-[var(--brand-soft)] text-[var(--brand-ink)] ring-[var(--brand-line)]",
  plain: "bg-[var(--surface-sunken)] text-[var(--muted-strong)] ring-[var(--border-strong)]",
};
const statusTone: Record<string, keyof typeof TONE> = {
  Matched: "good", Reviewed: "good", Explained: "good", Processed: "good", Complete: "good", Active: "good", Enabled: "good", Accepted: "good", Success: "good",
  Anomaly: "bad", Open: "bad", Escalated: "bad", Suspended: "bad", Denied: "bad",
  Review: "warn", "Pending activation": "warn", Refused: "warn",
  Suggested: "brand", Investigating: "brand", Pending: "brand", Admin: "brand", Finance: "brand", "Technical (Management)": "brand",
  Unmatched: "plain", Dismissed: "plain", Inactive: "plain", Revoked: "plain", Expired: "plain",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex min-h-6 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${TONE[statusTone[status] ?? "plain"]}`}
    >
      {status}
    </span>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="grid min-h-52 place-items-center px-6 py-12 text-center">
      <div>
        <CircleEllipsis aria-hidden="true" className="mx-auto text-[var(--border-strong)]" size={34} />
        <h3 className="mt-3 text-sm font-semibold">{title}</h3>
        <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--muted)]">{description}</p>
      </div>
    </div>
  );
}
