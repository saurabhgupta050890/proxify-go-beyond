"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { toast } from "@/components/ui/toast";
import { type AgentJob } from "@/lib/types";

interface AgentJobsContextValue {
  jobs: AgentJob[];
  activeJobs: AgentJob[];
  skillsVersion: number;
  pathsVersion: number;
  lastExtractedSkillIds: string[];
  clearLastExtracted: () => void;
  trackJob: (job: AgentJob) => void;
  retryJob: (id: string) => Promise<void>;
  dismissJob: (id: string) => Promise<void>;
  refreshJobs: () => Promise<void>;
}

const AgentJobsContext = React.createContext<AgentJobsContextValue | null>(
  null
);

const ACTIVE_JOB_POLL_INTERVAL_MS = 3_000;

export function AgentJobsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [jobs, setJobs] = React.useState<AgentJob[]>([]);
  const [skillsVersion, setSkillsVersion] = React.useState(0);
  const [pathsVersion, setPathsVersion] = React.useState(0);
  const [lastExtractedSkillIds, setLastExtractedSkillIds] = React.useState<
    string[]
  >([]);

  const previousStatusRef = React.useRef<Map<string, AgentJob["status"]>>(
    new Map()
  );
  const initializedRef = React.useRef(false);

  const handleTransitions = React.useCallback(
    (incoming: AgentJob[]) => {
      if (!initializedRef.current) {
        const initMap = new Map<string, AgentJob["status"]>();
        for (const job of incoming) {
          initMap.set(job.id, job.status);
        }
        previousStatusRef.current = initMap;
        initializedRef.current = true;
        return;
      }

      const prevMap = previousStatusRef.current;
      let skillChanged = false;
      let pathChanged = false;
      const newlyExtracted: string[] = [];

      for (const job of incoming) {
        const prev = prevMap.get(job.id);
        if (prev && prev !== job.status) {
          if (job.status === "completed") {
            if (job.type === "extract_text" || job.type === "extract_resume") {
              skillChanged = true;
              if (job.extractedSkillIds?.length) {
                newlyExtracted.push(...job.extractedSkillIds);
              }
              toast.add({
                title: "Skills extracted",
                description:
                  job.resultSummary ??
                  "Your skill rubric has been updated. Review proficiency levels anytime.",
                type: "success",
              });
            } else if (
              job.type === "generate_path" ||
              job.type === "refresh_path"
            ) {
              pathChanged = true;
              const targetPathId = job.resultPathId;
              const isRefresh = job.type === "refresh_path";
              toast.add({
                title: isRefresh
                  ? "Learning path refreshed"
                  : "Learning path ready",
                description:
                  job.resultSummary ??
                  (isRefresh
                    ? "Gap analysis and remaining steps updated."
                    : "Gap analysis and learning steps are ready."),
                type: "success",
                actionProps: targetPathId
                  ? {
                      children: "View path",
                      onClick: () => router.push(`/paths/${targetPathId}`),
                    }
                  : undefined,
              });
            }
          } else if (job.status === "failed") {
            toast.add({
              title: "Agent task failed",
              description: job.error ?? "Please retry from Agent Activity.",
              type: "error",
            });
          }
        }
        prevMap.set(job.id, job.status);
      }

      if (skillChanged) {
        setSkillsVersion((v) => v + 1);
      }
      if (pathChanged) {
        setPathsVersion((v) => v + 1);
      }
      if (newlyExtracted.length > 0) {
        setLastExtractedSkillIds(newlyExtracted);
      }
    },
    [router]
  );

  const applyJobsUpdate = React.useCallback(
    (incoming: AgentJob[]) => {
      handleTransitions(incoming);
      setJobs(incoming);
    },
    [handleTransitions]
  );

  const refreshJobs = React.useCallback(async () => {
    try {
      const res = await fetch("/api/jobs", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { jobs: AgentJob[] };
      applyJobsUpdate(data.jobs);
    } catch {
      // Transient polling errors are ignored silently; next poll or manual refresh recovers
    }
  }, [applyJobsUpdate]);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/jobs", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ jobs: AgentJob[] }>) : null))
      .then((data) => {
        if (!cancelled && data) {
          applyJobsUpdate(data.jobs);
        }
      })
      .catch(() => {
        // Ignore transient initial fetch errors
      });
    return () => {
      cancelled = true;
    };
  }, [applyJobsUpdate]);

  const activeJobs = React.useMemo(
    () =>
      jobs.filter(
        (job) => job.status === "queued" || job.status === "running"
      ),
    [jobs]
  );

  React.useEffect(() => {
    if (activeJobs.length === 0) return;

    const pollOnce = () => {
      if (document.visibilityState === "hidden") return;
      fetch("/api/jobs", { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<{ jobs: AgentJob[] }>) : null))
        .then((data) => {
          if (data) {
            applyJobsUpdate(data.jobs);
          }
        })
        .catch(() => {
          // Ignore transient polling errors
        });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        pollOnce();
      }
    };

    const timer = window.setInterval(pollOnce, ACTIVE_JOB_POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [activeJobs.length, applyJobsUpdate]);

  const trackJob = React.useCallback((job: AgentJob) => {
    previousStatusRef.current.set(job.id, job.status);
    initializedRef.current = true;
    setJobs((prev) => [job, ...prev.filter((item) => item.id !== job.id)]);
    toast.add({
      title: "Agent started in background",
      description: `${job.label} — you can keep working while it runs.`,
      type: "info",
    });
  }, []);

  const retryJob = React.useCallback(async (id: string) => {
    const res = await fetch(`/api/jobs/${id}`, { method: "POST" });
    if (!res.ok) return;
    const data = (await res.json()) as { job: AgentJob };
    previousStatusRef.current.set(data.job.id, data.job.status);
    setJobs((prev) =>
      prev.map((item) => (item.id === id ? data.job : item))
    );
  }, []);

  const dismissJob = React.useCallback(async (id: string) => {
    const res = await fetch(`/api/jobs/${id}`, { method: "DELETE" });
    if (!res.ok) return;
    previousStatusRef.current.delete(id);
    setJobs((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearLastExtracted = React.useCallback(() => {
    setLastExtractedSkillIds([]);
  }, []);

  const value = React.useMemo<AgentJobsContextValue>(
    () => ({
      jobs,
      activeJobs,
      skillsVersion,
      pathsVersion,
      lastExtractedSkillIds,
      clearLastExtracted,
      trackJob,
      retryJob,
      dismissJob,
      refreshJobs,
    }),
    [
      jobs,
      activeJobs,
      skillsVersion,
      pathsVersion,
      lastExtractedSkillIds,
      clearLastExtracted,
      trackJob,
      retryJob,
      dismissJob,
      refreshJobs,
    ]
  );

  return (
    <AgentJobsContext.Provider value={value}>
      {children}
    </AgentJobsContext.Provider>
  );
}

export function useAgentJobs() {
  const ctx = React.useContext(AgentJobsContext);
  if (!ctx) {
    throw new Error("useAgentJobs must be used inside AgentJobsProvider");
  }
  return ctx;
}
