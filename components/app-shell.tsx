"use client";

import { Arrive } from "@/components/arrive";
import { PrintFolds } from "@/components/fold";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, MessageSquareText } from "lucide-react";
import { WithComments } from "@/components/comments/store";
import { DemoProcessingProvider, useDemoProcessing } from "@/components/demo/context";
import { DemoBanner } from "@/components/demo/banner";
import { FinButton, FinPanel, FinProvider, useFinOpen } from "@/components/fin/fin";
import { RoundProvider } from "@/components/fin/round";
import { MonthEndStarts } from "@/components/fin/month-end";
import { Company, PhoneTabs, PlaceNav, PlaceTabs } from "@/components/places";
import { AccountMenu } from "@/components/workspace/account-menu";
import { AuthLayout } from "@/components/workspace/access";
import { AUTH_PAGES } from "@/lib/workspace/auth-pages";
import { atLeast, useWorkspace, WorkspaceProvider } from "@/components/workspace/context";
import { OutsideView, ViewingAs } from "@/components/workspace/view-switch";
import { attentionCounts } from "@/lib/demo/attention";
import { isAt, placeOf, USE_CASES } from "@/lib/places";

/** What this server runs. The local ones are for a developer's own computer; the pages themselves check access. */
type Flags = { localFinancialConsumers?: boolean; localAdministration?: boolean; localReconciliation?: boolean; syntheticDemo?: boolean; serverJobs?: boolean; management?: boolean };

const textButton = "dyed flex min-h-11 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-semibold hover:bg-[var(--surface-subtle)]";

/** The last button in the bar, by whether anybody signs in here. */
function Account({ localFinancialConsumers, localAdministration, syntheticDemo, serverJobs, management }: Flags) {
  const { enabled, loading, session } = useWorkspace();
  if (enabled && !session) return loading ? <span aria-hidden="true" className="size-11 shrink-0" /> : <Link href="/sign-in" title="SAIC users only" className={textButton}><LogIn aria-hidden="true" size={18} />Sign in</Link>;
  const about = localFinancialConsumers ? ["Synthetic organization", "Local experimental workspace", "Hosted access disabled"]
    : syntheticDemo ? ["Synthetic demo", serverJobs ? "No sign-in · server processing" : "No sign-in · browser only", "Use fictional data only"]
    : ["SAIC", "Finance Workspace", "August 2026"];
  return <AccountMenu about={about} administration={localAdministration} management={management} />;
}

/** While previewing a Finance user, the Admin pages show what that person would get instead. */
function ShellPage({ pathname, children }: { pathname: string; children: React.ReactNode }) {
  const { session, viewRole } = useWorkspace();
  const page = pathname === "/team" ? "Team" : pathname === "/operations" ? "Operations" : pathname === "/log" ? "The Technical log" : null;
  if (page && session && viewRole && !atLeast(viewRole, "ADMIN")) return <OutsideView page={page} />;
  return <>{children}</>;
}

/** React's ViewTransition, which Next's own React has; where React lacks it (as in the tests) the page simply swaps. */
const Turn: typeof React.ViewTransition = React.ViewTransition ?? (({ children }: { children?: React.ReactNode }) => <>{children}</>);
const SLIDE = { 'nav-forward': 'nav-forward', 'nav-back': 'nav-back', default: 'none' };

/** The bar with the five places, the page, and Fin beside it. A phone has the places along the bottom instead. */
function Frame({ flags, children }: { flags: Flags; children: React.ReactNode }) {
  const pathname = usePathname(), { enabled: workspace, session } = useWorkspace(), { context } = useDemoProcessing(), fin = useFinOpen();
  const places = { workspace, counts: attentionCounts(context) };
  return (
    <div data-place={placeOf(pathname)?.id ?? "none"} className="min-h-dvh bg-[var(--canvas)]">
      <PrintFolds />
      <Arrive />
      <header style={{ viewTransitionName: "site-header" }} className="sticky top-0 z-30 border-b-[3px] border-[var(--dye-line)] bg-[var(--place)] pt-[env(safe-area-inset-top)] print:hidden">
        <div className="mx-auto flex h-[3.875rem] max-w-[1480px] items-center gap-1 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] lg:h-[4.5rem] lg:gap-2 xl:px-10">
          <Link href="/" aria-label="FinGence, open Today" className="dyed flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2.5 rounded-xl lg:mr-2">
            <Image src="/branding/FinGence_Mark_96.png" width={32} height={32} alt="" unoptimized priority className="size-9 rounded-lg bg-[var(--brand-solid)] p-0.5" />
            <span className="hidden text-lg font-semibold tracking-[-0.02em] xl:block">FinGence</span>
          </Link>
          <PlaceNav {...places} />
          <div className="ml-auto flex min-w-0 flex-1 items-center gap-1 lg:justify-end lg:gap-2">
            <div className="dyed flex min-w-0 max-lg:flex-1"><Company scope={context?.scope ?? null} runs={!!session} /></div>
            {flags.syntheticDemo ? <FinButton />
              : flags.localReconciliation ? <Link href="/chatbot" aria-current={pathname === "/chatbot" ? "page" : undefined} className={textButton}><MessageSquareText aria-hidden="true" size={18} />Ask Fin</Link> : null}
            <Account {...flags} />
          </div>
        </div>
      </header>

      <div className={fin.open ? "xl:grid xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start print:block" : undefined}>
        {/* The dyed band and the loom are as wide as this column, which cuts them off beside Fin. */}
        <main className="min-w-0 overflow-x-clip"><div className="mx-auto min-h-[calc(100dvh-4.5rem)] w-full max-w-[1480px] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-24 sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] lg:pb-10 xl:px-10">
          {/* The top of the band: it stays while the pages under it change. The page's own header continues it (components/ui.tsx). */}
          <div data-band="" className="wide-ground pb-1 pt-2 [--ground:var(--place)] lg:pt-3 print:pb-0">
            <div className="dyed">
              <PlaceTabs {...places} />
              {flags.syntheticDemo && ![...AUTH_PAGES, "/team", "/operations", "/log"].includes(pathname) && !isAt(pathname, USE_CASES.href) ? <DemoBanner /> : null}
            </div>
            <ViewingAs />
          </div>
          {/* Moving between places slides the page forward or back (the links say which); anything else just swaps. */}
          <Turn key={pathname} enter={SLIDE} exit={SLIDE} default="none">
            <div><ShellPage pathname={pathname}>{children}</ShellPage></div>
          </Turn>
        </div></main>
        {flags.syntheticDemo ? <><FinPanel /><MonthEndStarts /></> : null}
      </div>

      <PhoneTabs {...places} />
    </div>
  );
}

export function AppShell({ children, aiGateway = false, workspace = false, ...flags }: Flags & { children: React.ReactNode; aiGateway?: boolean; workspace?: boolean }) {
  const pathname = usePathname();
  // The public page is for people with no account: no menu, no assistant and no session check.
  if (pathname === "/welcome") return <>{children}</>;
  // Signing in, joining and resetting a password stand on their own page, without the navigation a visitor cannot use yet.
  if (workspace && AUTH_PAGES.includes(pathname)) return <WorkspaceProvider enabled><AuthLayout>{children}</AuthLayout></WorkspaceProvider>;
  return (
    <WorkspaceProvider enabled={workspace}>
      <DemoProcessingProvider enabled={!!flags.syntheticDemo} aiGateway={aiGateway} serverJobs={!!flags.serverJobs}>
        <WithComments><FinProvider panel={!!flags.syntheticDemo}><RoundProvider><Frame flags={flags}>{children}</Frame></RoundProvider></FinProvider></WithComments>
      </DemoProcessingProvider>
    </WorkspaceProvider>
  );
}
