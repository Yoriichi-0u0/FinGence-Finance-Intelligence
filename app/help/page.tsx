import type { Metadata } from "next";
import { HelpPage } from "@/components/help/help";

export const metadata: Metadata = { title: "Help" };

/** For everyone who can open FinGence: where the workspace is on, proxy.ts asks for a sign-in first, as on every other page. */
export default function Page() {
  return <HelpPage />;
}
