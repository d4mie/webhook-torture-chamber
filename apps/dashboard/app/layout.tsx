import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { Shell } from "../components/Shell";
import { handlerHealth } from "../lib/health";
import { listReports } from "../lib/reports";
import "./tokens.css";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

const themeBoot = `(function(){try{var s=localStorage.getItem("wtc-theme");document.documentElement.dataset.theme=s==="light"?"light":"dark";}catch(e){document.documentElement.dataset.theme="dark";}})();`;

const description =
  "Chaos-test payment webhook handlers: duplicates, replays, bad signatures, and out-of-order refunds, signed locally for Paystack, Stripe, and Flutterwave.";

export const metadata: Metadata = {
  metadataBase: new URL("http://localhost:3000"),
  title: {
    default: "Webhook Torture Chamber",
    template: "%s · Webhook Torture Chamber",
  },
  description,
  applicationName: "Webhook Torture Chamber",
  openGraph: {
    type: "website",
    siteName: "Webhook Torture Chamber",
    title: "Webhook Torture Chamber",
    description: "Duplicates, replays, bad signatures, out-of-order refunds. Signed locally.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Webhook Torture Chamber",
    description: "Duplicates, replays, bad signatures, out-of-order refunds. Signed locally.",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#05070a" },
    { media: "(prefers-color-scheme: light)", color: "#f3f5f7" },
  ],
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [health, runs] = await Promise.all([handlerHealth(), listReports()]);
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>
        <Shell health={health} runs={runs}>
          {children}
        </Shell>
      </body>
    </html>
  );
}
