import type { Metadata } from "next";
import { plainViewport } from "@/lib/places/viewport";
import { workspaceEnabled } from "@/lib/server/workspace/store";
import { Welcome } from "@/components/showcase/welcome";

export const dynamic = "force-dynamic";
export const viewport = plainViewport;
const title = "FinGence: see where your bank and your books disagree", description = "FinGence compares a bank statement with a cash ledger, record by record, and gives a reason for each difference. Try it on a fictional month.";
export const metadata: Metadata = { title: { absolute: title }, description, openGraph: { title, description, siteName: "FinGence", type: "website" } };

/** The public page: what FinGence does, tried on a fictional month. proxy.ts sends a visitor here from the main address. */
export default function Page() {
  return <Welcome signIn={workspaceEnabled()} />;
}
