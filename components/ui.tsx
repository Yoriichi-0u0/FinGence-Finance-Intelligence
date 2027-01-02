import { FinHere } from '@/components/fin/round';
import { Sign, SignTile, type SignName } from '@/components/signs';
import { CircleEllipsis } from "lucide-react";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  needs,
}: {
  title: string;
  /** Only what the title does not say already: a fact, a limit, a choice. */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** For paper only: whose figures, and for when. */
  eyebrow?: React.ReactNode;
  /** What needs a person on this page. It stands on the band right under the title, so it is the first thing seen. */
  needs?: React.ReactNode;
}) {
  return (
    // The lower part of the band in the colour of the place (components/app-shell.tsx draws the upper part).
    <><div className="wide-ground selvedge mb-6 pb-5 [--ground:var(--place)] sm:mb-8 print:mb-6 print:pb-0"><header className="dyed flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {/* On a screen the bar above says whose figures these are and for when. Paper has no bar. */}
        {eyebrow ? <p className="mb-1.5 hidden text-[14px] font-bold text-[var(--brand)] print:block">{eyebrow}</p> : null}
        <h1 className="text-[32px] font-extrabold leading-[1.06] tracking-[-0.03em] text-[var(--ink)] sm:text-[46px] print:text-[40px]">
          {title}
        </h1>
        {description ? <p className="mt-2 max-w-3xl text-pretty text-[15px] leading-normal text-[var(--muted)] sm:mt-2.5 sm:text-[17px] sm:leading-relaxed">{description}</p> : null}
      </div>
      {actions ? <div className="min-w-0 max-w-full sm:w-auto sm:shrink-0">{actions}</div> : null}
    </header>{needs}</div><FinHere /></>
  );
}

export function Panel({
  title,
  eyebrow,
  action,
  children,
  className = "",
  id,
  sign,
  need = false,
}: {
  title?: string;
  /** What kind of thing this section is, for the main ones of a page. */
  sign?: SignName;
  /** The whole section is something that needs a person, such as a document set aside: its head is yellow, as everything that does. */
  need?: boolean;
  eyebrow?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`panel-shadow min-w-0 overflow-hidden rounded-3xl card ${need ? "need-box" : ""} ${className}`}>
      {title || action ? (
        <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 sm:px-6 ${need ? "bg-[var(--need)] py-3.5 text-[var(--on-need)] sm:py-4 print:border-b print:border-[var(--ink)]" : "pb-1 pt-4 sm:pt-5"}`}>
          <div className="flex min-w-0 items-center gap-3">
            {sign ? need ? <Sign name={sign} size={36} /> : <SignTile name={sign} /> : null}
            {/* The title first and larger, and what it covers under it. */}
            <div className="min-w-0">
              {title ? <h2 className="text-[19px] font-bold leading-snug tracking-[-0.015em] sm:text-[21px]">{title}</h2> : null}
              {eyebrow ? <p className={`text-[14px] leading-snug ${need ? "" : "text-[var(--muted)]"}`}>{eyebrow}</p> : null}
            </div>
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
      className={`inline-flex min-h-6 items-center rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE[statusTone[status] ?? "plain"]}`}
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
