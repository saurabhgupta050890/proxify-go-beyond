import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

import { AgentJobsProvider } from "@/components/agent-jobs-provider";
import { AppHeader } from "@/components/app-header";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Go Beyond — Skill Rubric & Learning Paths",
  description:
    "Build your skill rubric, analyze capability gaps, and manage granular upskilling learning paths.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <TooltipProvider>
          <Toaster>
            <AgentJobsProvider>
              <AppHeader />
              <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
                {children}
              </main>
            </AgentJobsProvider>
          </Toaster>
        </TooltipProvider>
      </body>
    </html>
  );
}
