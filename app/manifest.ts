import type { MetadataRoute } from "next";

/**
 * Lets FinGence be added to a home screen, or installed from a desktop browser. `?app` marks a start from that icon: without a session it goes
 * straight to signing in, and not to the page that introduces FinGence (proxy.ts).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "FinGence",
    short_name: "FinGence",
    description: "AI-assisted finance for the Sarawak Artificial Intelligence Centre. A proof of concept with made-up data.",
    start_url: "/?app",
    scope: "/",
    display: "standalone",
    background_color: "#111116",
    theme_color: "#111116",
    icons: [
      { src: "/branding/app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/branding/app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/branding/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
