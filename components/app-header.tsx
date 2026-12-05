"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ActivityIcon,
  ArrowUpRightIcon,
  CheckCircle2Icon,
  CompassIcon,
  LayersIcon,
  MoonIcon,
  RotateCcwIcon,
  SunIcon,
  Trash2Icon,
  XCircleIcon,
} from "lucide-react";

import { useAgentJobs } from "@/components/agent-jobs-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";

const THEME_STORAGE_KEY = "go-beyond-theme";
const THEME_EVENT = "go-beyond-theme-change";

function subscribeTheme(callback: () => void) {
  window.addEventListener(THEME_EVENT, callback);
  return () => window.removeEventListener(THEME_EVENT, callback);
}

function getThemeSnapshot() {
  return document.documentElement.classList.contains("dark");
}

function getServerThemeSnapshot() {
  return true;
}

function HeaderNavLinks() {
  const pathname = usePathname();
  const isSkillsActive = pathname === "/";
  const isPathsActive = pathname.startsWith("/paths");

  return (
    <nav className="flex items-center gap-1" aria-label="Main navigation">
      <Button
        variant={isSkillsActive ? "secondary" : "ghost"}
        render={<Link href="/" />}
        nativeButton={false}
      >
        <LayersIcon data-icon="inline-start" />
        Skills &amp; Rubric
      </Button>
      <Button
        variant={isPathsActive ? "secondary" : "ghost"}
        render={<Link href="/paths" />}
        nativeButton={false}
      >
        <CompassIcon data-icon="inline-start" />
        Learning Paths
      </Button>
    </nav>
  );
}

export function AppHeader() {
  const { jobs, activeJobs, retryJob, dismissJob } = useAgentJobs();
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const isDark = React.useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );

  React.useEffect(() => {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light") {
      document.documentElement.classList.remove("dark");
      window.dispatchEvent(new Event(THEME_EVENT));
    }
  }, []);

  const toggleTheme = () => {
    const nextDark = !isDark;
    document.documentElement.classList.toggle("dark", nextDark);
    window.localStorage.setItem(THEME_STORAGE_KEY, nextDark ? "dark" : "light");
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  return (
    <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur-xs">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-base font-semibold tracking-tight text-foreground"
          >
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <CompassIcon className="size-4" />
            </span>
            <span>Go Beyond</span>
          </Link>

          <React.Suspense
            fallback={
              <nav
                className="flex items-center gap-1"
                aria-label="Main navigation"
              />
            }
          >
            <HeaderNavLinks />
          </React.Suspense>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            onClick={toggleTheme}
          >
            {isDark ? <SunIcon /> : <MoonIcon />}
          </Button>

          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetTrigger render={<Button variant="outline" />}>
            {activeJobs.length > 0 ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <ActivityIcon data-icon="inline-start" />
            )}
            <span className="hidden sm:inline">Agent Activity</span>
            {activeJobs.length > 0 ? (
              <Badge variant="default" className="ml-1">
                {activeJobs.length} running
              </Badge>
            ) : jobs.length > 0 ? (
              <Badge variant="secondary" className="ml-1">
                {jobs.length}
              </Badge>
            ) : null}
          </SheetTrigger>

          <SheetContent side="right" className="w-full sm:max-w-md">
            <SheetHeader>
              <SheetTitle>Agent Activity</SheetTitle>
              <SheetDescription>
                Background extraction and path generation jobs.
              </SheetDescription>
            </SheetHeader>
            <Separator />
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
              {jobs.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ActivityIcon />
                    </EmptyMedia>
                    <EmptyTitle>No agent jobs yet</EmptyTitle>
                    <EmptyDescription>
                      Extraction and path jobs will appear here.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                jobs.map((job) => {
                  const isRunning =
                    job.status === "queued" || job.status === "running";
                  const isFailed = job.status === "failed";
                  const isCompleted = job.status === "completed";

                  return (
                    <div
                      key={job.id}
                      className="flex flex-col gap-2.5 rounded-lg border bg-card p-3 text-card-foreground"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate text-base font-medium">
                            {job.label}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {job.stage}
                          </span>
                        </div>

                        {isRunning && (
                          <Badge variant="secondary" className="shrink-0 gap-1">
                            <Spinner />
                            {job.progress}%
                          </Badge>
                        )}
                        {isCompleted && (
                          <Badge variant="secondary" className="shrink-0 gap-1">
                            <CheckCircle2Icon />
                            Done
                          </Badge>
                        )}
                        {isFailed && (
                          <Badge variant="destructive" className="shrink-0 gap-1">
                            <XCircleIcon />
                            Failed
                          </Badge>
                        )}
                      </div>

                      {isRunning && <Progress value={job.progress} />}

                      {job.resultSummary && isCompleted && (
                        <p className="text-sm text-muted-foreground">
                          {job.resultSummary}
                        </p>
                      )}

                      {job.error && isFailed && (
                        <p className="text-sm text-destructive">{job.error}</p>
                      )}

                      {(isCompleted || isFailed) && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          {job.resultPathId && isCompleted && (
                            <Button
                              size="sm"
                              variant="outline"
                              render={<Link href={`/paths/${job.resultPathId}`} />}
                              nativeButton={false}
                              onClick={() => setSheetOpen(false)}
                            >
                              Open path
                              <ArrowUpRightIcon data-icon="inline-end" />
                            </Button>
                          )}
                          {isFailed && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void retryJob(job.id)}
                            >
                              <RotateCcwIcon data-icon="inline-start" />
                              Retry
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void dismissJob(job.id)}
                          >
                            <Trash2Icon data-icon="inline-start" />
                            Dismiss
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </SheetContent>
        </Sheet>
        </div>
      </div>
    </header>
  );
}
