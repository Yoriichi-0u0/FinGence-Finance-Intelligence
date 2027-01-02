import { FinHere } from '@/components/fin/round';
import { Sign, type SignName } from '@/components/signs';
import { CircleEllipsis } from "lucide-react";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  needs,
  drawing,
}: {
  title: string;
  /** Only what the title does not say already: a fact, a limit, a choice. */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** For paper only: whose figures, and for when. */
  eyebrow?: React.ReactNode;
  /** What needs a person on this page. It stands right under the band, so it is the first thing seen after the title. */
  needs?: React.ReactNode;
  /** The page's own figures as a picture, at the right end of the band. It fills its place, so it has no margin of its own. */
  drawing?: React.ReactNode;
}) {
  return (
    // The lower part of the yellow band (components/app-shell.tsx draws the upper part).
    <><div className="mb-6 sm:mb-9 print:mb-6"><div className="wide-ground selvedge [--ground:var(--place)]"><header className={`dyed ${drawing ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]' : ''}`}><div className={`band-words flex min-w-0 flex-col gap-4 pb-6 pt-6 sm:pb-8 sm:pt-9 print:p-0 ${drawing ? 'lg:justify-end lg:gap-6 lg:pr-8' : 'sm:flex-row sm:items-end sm:justify-between'}`}>
      <div className="min-w-0">
        {/* On a screen the bar above says whose figures these are and for when. Paper has no bar. */}
        {eyebrow ? <p className="mb-1.5 hidden text-[14px] font-bold text-[var(--brand)] print:block">{eyebrow}</p> : null}
        <h1 className="text-[40px] font-extrabold leading-[0.98] tracking-[-0.045em] text-[var(--ink)] sm:text-[60px] xl:text-[68px] print:text-[40px]">
          {title}
        </h1>
        {description ? <p className={`mt-3 ${drawing ? 'max-w-[46ch]' : 'max-w-[68ch]'} text-pretty text-[16px] leading-normal text-[var(--muted)] sm:text-[18px]`}>{description}</p> : null}
      </div>
      {actions ? <div className="min-w-0 max-w-full sm:w-auto sm:shrink-0">{actions}</div> : null}
    </div>{drawing ? <BandDrawing>{drawing}</BandDrawing> : null}</header></div>{needs}</div><FinHere /></>
  );
}

/** From the bar above to the edge of the screen: it takes back the margins that the page gives its words, and the height of what stands over the title (`.band-drawing`, app/globals.css). */
export const BandDrawing = ({ children }: { children: React.ReactNode }) => <div className="band-drawing -mx-4 border-t-[3px] border-[var(--dye-line)] sm:-mx-6 lg:ml-0 lg:border-l-[3px] lg:border-t-0 print:m-0 print:border-0 [&>*]:h-full">{children}</div>;

export function Panel({
  title,
  eyebrow,
  action,
  children,
  className = "",
  id,
  need,
}: {
  title?: string;
  /** The whole section is something that needs a person, such as a document set aside: its head is coral, as everything that does, with this sign. */
  need?: SignName;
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
            {need ? <Sign name={need} size={36} /> : null}
            {/* The title first and larger, and what it covers under it. */}
            <div className="min-w-0">
              {title ? <h2 className="text-[21px] font-bold leading-tight tracking-[-0.025em] sm:text-[26px]">{title}</h2> : null}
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
