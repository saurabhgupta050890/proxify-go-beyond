"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftIcon,
  CheckCircle2Icon,
  ClockIcon,
  CompassIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  StickyNoteIcon,
  Trash2Icon,
} from "lucide-react";

import { useAgentJobs } from "@/components/agent-jobs-provider";
import { GapAnalysisCard } from "@/components/paths/gap-analysis-card";
import { LearningStepsList } from "@/components/paths/learning-steps-list";
import { UpdateRubricSkillsDialog } from "@/components/paths/update-rubric-skill-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import {
  type AgentJob,
  GOAL_TYPE_META,
  type LearningPath,
  type LearningPathStatus,
  type SkillEntry,
  type SkillLevel,
  computePathProgress,
} from "@/lib/types";

const STATUS_BADGE_MAP: Record<
  LearningPathStatus,
  { label: string; variant: "default" | "secondary" | "outline" }
> = {
  active: { label: "Active", variant: "default" },
  paused: { label: "Paused", variant: "outline" },
  completed: { label: "Completed", variant: "secondary" },
};

export function PathDetail({ id }: { id: string }) {
  const router = useRouter();
  const { activeJobs, pathsVersion, skillsVersion, trackJob } = useAgentJobs();
  const [path, setPath] = React.useState<LearningPath | null>(null);
  const [currentSkills, setCurrentSkills] = React.useState<SkillEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);

  const [editingNotes, setEditingNotes] = React.useState(false);
  const [notesDraft, setNotesDraft] = React.useState("");
  const [savingNotes, setSavingNotes] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  // Manual path refresh & in-path rubric update state
  const [refreshOpen, setRefreshOpen] = React.useState(false);
  const [refreshingRequest, setRefreshingRequest] = React.useState(false);
  const [rubricDialogOpen, setRubricDialogOpen] = React.useState(false);
  const [focusSkillName, setFocusSkillName] = React.useState<string | null>(
    null
  );
  const [suggestedLevel, setSuggestedLevel] = React.useState<SkillLevel | null>(
    null
  );

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading((prev) => (path === null ? true : prev));
      try {
        const [pathRes, skillsRes] = await Promise.all([
          fetch(`/api/paths/${id}`, { cache: "no-store" }),
          fetch("/api/skills", { cache: "no-store" }),
        ]);

        if (pathRes.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (pathRes.ok) {
          const data = (await pathRes.json()) as { path: LearningPath };
          if (!cancelled) {
            setPath(data.path);
            setNotesDraft(data.path.notes);
          }
        }
        if (skillsRes.ok) {
          const skillsData = (await skillsRes.json()) as {
            skills: SkillEntry[];
          };
          if (!cancelled) {
            setCurrentSkills(skillsData.skills);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, pathsVersion, skillsVersion]);

  const updateStatus = async (status: LearningPathStatus) => {
    if (!path) return;
    const res = await fetch(`/api/paths/${path.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { path: LearningPath };
    setPath(data.path);
    toast.add({
      title: `Path marked ${status}`,
      type: "success",
    });
  };

  const savePathNotes = async () => {
    if (!path) return;
    setSavingNotes(true);
    try {
      const res = await fetch(`/api/paths/${path.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: notesDraft.trim() }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { path: LearningPath };
      setPath(data.path);
      setEditingNotes(false);
      toast.add({
        title: "Path notes updated",
        type: "success",
      });
    } finally {
      setSavingNotes(false);
    }
  };

  const handleDelete = async () => {
    if (!path) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/paths/${path.id}`, { method: "DELETE" });
      if (!res.ok) return;
      toast.add({
        title: "Learning path deleted",
        description: path.goalTitle,
        type: "info",
      });
      router.push("/paths");
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmRefresh = async () => {
    if (!path) return;
    setRefreshingRequest(true);
    try {
      const res = await fetch(`/api/paths/${path.id}/refresh`, {
        method: "POST",
      });
      const data = (await res.json()) as { job?: AgentJob; error?: string };
      if (!res.ok || !data.job) {
        toast.add({
          title: "Refresh failed",
          description: data.error ?? "Could not start path refresh agent.",
          type: "error",
        });
        return;
      }
      trackJob(data.job);
      setRefreshOpen(false);
    } catch {
      toast.add({
        title: "Network error",
        description: "Could not start path refresh.",
        type: "error",
      });
    } finally {
      setRefreshingRequest(false);
    }
  };

  const openRubricDialog = (
    skillName: string | null = null,
    targetLevel: SkillLevel | null = null
  ) => {
    setFocusSkillName(skillName);
    setSuggestedLevel(targetLevel);
    setRubricDialogOpen(true);
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-8 w-40 rounded-lg" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (notFound || !path) {
    return (
      <Empty className="border py-14">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CompassIcon />
          </EmptyMedia>
          <EmptyTitle>Learning path not found</EmptyTitle>
          <EmptyDescription>
            This learning path may have been removed or the URL is invalid.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button render={<Link href="/paths" />} nativeButton={false}>
            Back to Learning Paths
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  const { completed, total, percent, completedModules, totalModules } =
    computePathProgress(path);
  const statusMeta = STATUS_BADGE_MAP[path.status];
  const hasSubSteps = path.steps.some((s) => (s.subSteps?.length ?? 0) > 0);
  const activeRefreshJob = activeJobs.find(
    (job) => job.type === "refresh_path" && job.retryPayload?.pathId === path.id
  );
  const isRefreshing = refreshingRequest || Boolean(activeRefreshJob);
  const snapshotBaseline =
    path.skillsSnapshotAt ?? path.lastRefreshedAt ?? path.createdAt;
  const skillsChangedSinceBuild =
    path.status !== "completed" &&
    currentSkills.some((skill) => skill.updatedAt > snapshotBaseline);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Button
          variant="ghost"
          size="sm"
          render={<Link href="/paths" />}
          nativeButton={false}
        >
          <ArrowLeftIcon data-icon="inline-start" />
          Back to Learning Paths
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">
                  Goal Type: {GOAL_TYPE_META[path.goalType].label}
                </Badge>
                <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <ClockIcon className="size-4" />
                  {path.estimatedTimeline}
                </span>
              </div>
              <CardTitle className="text-3xl">{path.goalTitle}</CardTitle>
              {path.goalDescription && (
                <CardDescription className="text-base">
                  {path.goalDescription}
                </CardDescription>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => openRubricDialog()}
              >
                <SlidersHorizontalIcon data-icon="inline-start" />
                Update Skills
              </Button>

              {path.status !== "completed" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isRefreshing}
                  onClick={() => setRefreshOpen(true)}
                >
                  {isRefreshing ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <RefreshCwIcon data-icon="inline-start" />
                  )}
                  Refresh Path
                </Button>
              )}

              {path.status !== "paused" ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void updateStatus("paused")}
                >
                  <PauseIcon data-icon="inline-start" />
                  Pause
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void updateStatus("active")}
                >
                  <PlayIcon data-icon="inline-start" />
                  Resume
                </Button>
              )}

              {path.status !== "completed" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void updateStatus("completed")}
                >
                  <CheckCircle2Icon data-icon="inline-start" />
                  Mark Complete
                </Button>
              )}

              <Button
                size="sm"
                variant="destructive"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2Icon data-icon="inline-start" />
                Delete
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-base">
              <span className="font-medium">
                Overall Progress: {percent}%
              </span>
              <span className="text-sm text-muted-foreground">
                {hasSubSteps
                  ? `${completedModules} of ${totalModules} modules · ${completed} of ${total} steps completed`
                  : `${completed} of ${total} steps completed`}
              </span>
            </div>
            <Progress value={percent} />
          </div>

          {editingNotes ? (
            <div className="flex flex-col gap-2">
              <Textarea
                rows={3}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Add overall learning path notes..."
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={savingNotes}
                  onClick={() => void savePathNotes()}
                >
                  {savingNotes && <Spinner data-icon="inline-start" />}
                  Save Notes
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditingNotes(false);
                    setNotesDraft(path.notes);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2.5">
              <p className="text-sm text-muted-foreground">
                {path.notes
                  ? path.notes
                  : "No path-level notes yet."}
              </p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditingNotes(true)}
              >
                <StickyNoteIcon data-icon="inline-start" />
                {path.notes ? "Edit Path Notes" : "Add Path Notes"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {activeRefreshJob && (
        <Alert>
          <Spinner />
          <AlertTitle>Refreshing learning path in background</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>
              {activeRefreshJob.stage} ({activeRefreshJob.progress}%)
            </span>
            <Progress value={activeRefreshJob.progress} />
          </AlertDescription>
        </Alert>
      )}

      {!activeRefreshJob && skillsChangedSinceBuild && (
        <Alert>
          <SparklesIcon />
          <AlertTitle>Your skill rubric changed since this path was built</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Refresh this path manually to incorporate newly added or updated
              skills while preserving completed modules.
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={isRefreshing}
              onClick={() => setRefreshOpen(true)}
            >
              <RefreshCwIcon data-icon="inline-start" />
              Refresh Path
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <GapAnalysisCard
        gaps={path.gaps}
        onUpdateSkillInRubric={(skillName, targetLevel) =>
          openRubricDialog(skillName, targetLevel)
        }
      />

      <LearningStepsList
        pathId={path.id}
        steps={path.steps}
        onPathUpdated={setPath}
        onUpdateSkillInRubric={(skillName, targetLevel) =>
          openRubricDialog(skillName, targetLevel)
        }
      />

      <UpdateRubricSkillsDialog
        open={rubricDialogOpen}
        onOpenChange={setRubricDialogOpen}
        path={path}
        currentSkills={currentSkills}
        focusSkillName={focusSkillName}
        suggestedLevel={suggestedLevel}
        onSkillsUpdated={setCurrentSkills}
      />

      <AlertDialog open={refreshOpen} onOpenChange={setRefreshOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Refresh learning path?</AlertDialogTitle>
            <AlertDialogDescription>
              {completedModules > 0
                ? `Re-runs gap analysis against your latest skill rubric and regenerates remaining modules while keeping your ${completedModules} completed module${completedModules === 1 ? "" : "s"} intact.`
                : "Re-runs gap analysis and rebuilds modules against your latest skill rubric."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={refreshingRequest}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={refreshingRequest}
              onClick={() => void handleConfirmRefresh()}
            >
              {refreshingRequest && <Spinner data-icon="inline-start" />}
              Refresh Path
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete learning path?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove &ldquo;{path.goalTitle}&rdquo; and
              all step progress.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting && <Spinner data-icon="inline-start" />}
              Delete Path
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
