import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ConnectedAiReportPage } from "@/components/ai-reporting/connected-ai-report-page";
import { syntheticDemoEnabled } from "@/lib/server/demo/mode";
import {
  aiReportingLocalEnabled,
  aiReportingRequestAllowed,
} from "@/lib/server/ai-reporting/access";

export const dynamic = "force-dynamic";

export default async function LocalAiReportingPage() {
  if (syntheticDemoEnabled()) {
    redirect("/reports?view=ai");
  }
  if (!aiReportingLocalEnabled()) notFound();
  const incoming = await headers();
  let request: Request;
  try {
    request = new Request(`http://${incoming.get("host") ?? "invalid"}/ai-reporting`, { headers: incoming });
  } catch {
    notFound();
  }
  if (!aiReportingRequestAllowed(request)) notFound();
  return <ConnectedAiReportPage />;
}
