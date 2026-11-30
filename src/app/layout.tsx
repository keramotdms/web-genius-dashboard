import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Web Genius AI Dashboard — Live Sales, Quotes & References",
  description:
    "AI-powered sales dashboard synced with Google Sheets: month targets, member performance, quotation templates, reference websites and instruction sheets.",
  keywords: ["Sales Dashboard", "AI Insights", "Google Sheets Sync", "Web Genius", "Fiverr Team"],
  authors: [{ name: "Z.ai Team" }],
  icons: {
    icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
  },
  openGraph: {
    title: "Web Genius AI Dashboard",
    description: "AI-powered sales dashboard synced with Google Sheets: month targets, member performance, quotation templates, reference websites and instruction sheets.",
    siteName: "Web Genius AI Dashboard",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Web Genius AI Dashboard",
    description: "AI-powered sales dashboard synced with Google Sheets.",
  },
};

/**
 * Matches the active theme so mobile browser chrome blends with the page.
 * Default is the dark indigo canvas; the ThemeToggle (and the pre-paint
 * script below) keeps it in sync with the persisted "wg-theme" choice.
 */
export const viewport: Viewport = {
  themeColor: "#0b1122",
};

/*
 * Runs BEFORE first paint: if the user saved "light", drop the default
 * "dark" class off <html> so the daylight palette applies with no flash.
 * Also syncs the mobile browser chrome color. Keeping the script inline
 * and parser-blocking is what makes the swap invisible (no FOUC).
 */
const THEME_INIT = `(function(){try{if(localStorage.getItem("wg-theme")==="light"){document.documentElement.classList.remove("dark");var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content","#f2f5fa")}}catch(e){}})()`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
