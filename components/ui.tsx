import {
  CircleEllipsis,
  } from "lucide-react";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <header className="rise-in mb-6 flex flex-col gap-4 sm:mb-7 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="mb-1.5 text-[14px] font-bold text-[var(--brand)]">{eyebrow ?? "FinGence"}</p>
        <h1 className="text-[32px] font-extrabold leading-[1.06] tracking-[-0.03em] text-[var(--ink)] sm:text-[40px]">
          {title}
        </h1>
        {description ? <p className="mt-2.5 max-w-3xl text-[16px] leading-relaxed text-[var(--muted)] sm:text-[17px]">{description}</p> : null}
      </div>
      {actions ? <div className="min-w-0 max-w-full sm:w-auto sm:shrink-0">{actions}</div> : null}
    </header>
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

const statusStyles: Record<string, string> = {
  Matched: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  Suggested: "bg-blue-50 text-blue-700 ring-blue-200",
  Unmatched: "bg-slate-100 text-slate-700 ring-slate-200",
  Anomaly: "bg-[var(--red-soft)] text-[var(--red)] ring-red-200",
  Review: "bg-[var(--amber-soft)] text-[var(--amber)] ring-amber-200",
  Open: "bg-[var(--red-soft)] text-[var(--red)] ring-red-200",
  Reviewed: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  Explained: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  Escalated: "bg-[var(--red-soft)] text-[var(--red)] ring-red-200",
  Investigating: "bg-blue-50 text-blue-700 ring-blue-200",
  Dismissed: "bg-slate-100 text-slate-600 ring-slate-200",
  Processed: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  Complete: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  Active: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  Enabled: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  "Pending activation": "bg-[var(--amber-soft)] text-[var(--amber)] ring-amber-200",
  Inactive: "bg-slate-100 text-slate-600 ring-slate-200",
  Suspended: "bg-[var(--red-soft)] text-[var(--red)] ring-red-200",
  Pending: "bg-blue-50 text-blue-700 ring-blue-200",
  Accepted: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  Revoked: "bg-slate-100 text-slate-600 ring-slate-200",
  Expired: "bg-slate-100 text-slate-600 ring-slate-200",
  Success: "bg-[var(--green-soft)] text-[var(--green)] ring-green-200",
  Denied: "bg-[var(--red-soft)] text-[var(--red)] ring-red-200",
  Refused: "bg-[var(--amber-soft)] text-[var(--amber)] ring-amber-200",
  Admin: "bg-[var(--brand-soft)] text-[var(--brand-ink)] ring-[var(--brand-line)]",
  Finance: "bg-[var(--teal-soft)] text-[var(--teal-dark)] ring-teal-200",
  "Technical (Management)": "bg-blue-50 text-blue-700 ring-blue-200",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex min-h-6 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
        statusStyles[status] ?? "bg-slate-100 text-slate-700 ring-slate-200"
      }`}
    >
      {status}
    </span>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="grid min-h-52 place-items-center px-6 py-12 text-center">
      <div>
        <CircleEllipsis aria-hidden="true" className="mx-auto text-slate-300" size={34} />
        <h3 className="mt-3 text-sm font-semibold">{title}</h3>
        <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--muted)]">{description}</p>
      </div>
    </div>
  );
}
