import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Geist_Mono, Geologica } from "next/font/google";
import { AppShell } from "@/components/app-shell";
import { placeViewport } from "@/lib/places/viewport";
import "./globals.css";
import {m3LocalEnabled} from "@/lib/server/financial-m3/runtime";
import {m5LocalEnabled} from "@/lib/server/tenant-admin-m5/flags";
import {pocLocalEnabled} from "@/lib/server/poc-reconciliation/runtime";
import {syntheticDemoEnabled} from "@/lib/server/demo/mode";
import {aiGatewayEnabled} from "@/lib/server/ai/groq-interpreter";
import {workspaceEnabled} from "@/lib/server/workspace/store";
import {budgetStore} from "@/lib/server/ai/budget";
import {managementEnabled, processingStore} from "@/lib/server/processing/store";
import {WebVitals} from "@/components/web-vitals";
import {NONCE_HEADER} from "@/lib/security/csp";

const geologica = Geologica({
  variable: "--font-geologica",
  subsets: ["latin"],
});

// Only for record IDs and fingerprints, where every character counts.
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  // Pages outside the five places; each place's pages say their own (lib/places/viewport.ts).
  ...placeViewport('none'),
  // Lets the bars reach the screen edges; safe-area insets keep their contents clear.
  viewportFit: "cover",
  // Both themes are drawn, so a dark device gets a dark canvas and dark controls before the styles load.
  colorScheme: "light dark",
};

export const metadata: Metadata = {
  title: {
    default: "FinGence · Financial Intelligence",
    template: "%s · FinGence",
  },
  // On an iPhone's home screen: opened without Safari's bars, under this name.
  appleWebApp: { capable: true, title: "FinGence", statusBarStyle: "default" },
  description:
    "FinGence — Finance + Intelligence. An interactive proof-of-concept for AI-assisted financial analysis and automated reporting for the Sarawak Artificial Intelligence Centre (SAIC).",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The proxy's fresh nonce for this request. Reading it renders every page per request, which a nonce needs: a page
  // built ahead of time would carry scripts without it, and the Content Security Policy would block them.
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${geologica.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* The saved theme choice (if any) is applied before the first paint; otherwise the system setting is used. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: `(function(){try{var t=localStorage.getItem("fingence-theme");if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t);document.documentElement.style.colorScheme=t}}catch(e){}})()` }} />
      </head>
      <body className="min-h-full">
        <WebVitals />
        <AppShell localFinancialConsumers={m3LocalEnabled()} localAdministration={m5LocalEnabled()} localReconciliation={pocLocalEnabled()} syntheticDemo={syntheticDemoEnabled()} aiGateway={aiGatewayEnabled()} serverJobs={!!processingStore() && !!budgetStore()} management={managementEnabled()} workspace={workspaceEnabled()}>{children}</AppShell>
      </body>
    </html>
  );
}
