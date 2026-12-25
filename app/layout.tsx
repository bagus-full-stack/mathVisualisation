import type { Metadata } from "next";
import {Inter} from "next/font/google";
import "./globals.css";
import {ThemeProvider} from "next-themes";
import Navbar from "@/components/navbar";
import React from "react";
import { siteDescription, siteName, siteUrl } from "@/lib/site";

const inter = Inter({ subsets: ["latin"] })

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: `${siteName} · Visualisation de fonctions mathématiques`, template: `%s · ${siteName}` },
  description: siteDescription,
  applicationName: siteName,
  // "./" resolves to the address of the current page
  alternates: { canonical: "./" },
  openGraph: { type: "website", siteName, locale: "fr_FR", url: "./" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({children} : { children: React.ReactNode; }) {
  return (
    <html lang="fr" suppressHydrationWarning>
        <body className={inter.className}>
            <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange storageKey="math-viz-theme">
                <Navbar />
                {children}
            </ThemeProvider>
        </body>
    </html>
  );
}

