import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { workspaceEnabled } from "@/lib/server/workspace/store";
import { ResetPassword } from "@/components/workspace/access";
import { authViewport } from "@/components/workspace/auth-viewport";

export const dynamic = "force-dynamic";
export const viewport = authViewport;
export const metadata: Metadata = { title: "Reset your password" };

/** Hosted workspace only: absent (404) unless FINGENCE_WORKSPACE=1 and the store is configured. */
export default function Page() {
  if (!workspaceEnabled()) notFound();
  return <ResetPassword />;
}
