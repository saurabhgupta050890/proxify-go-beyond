"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  CheckCircle2Icon,
  ClockIcon,
  CompassIcon,
  PauseIcon,
  PlayIcon,
  SparklesIcon,
  StickyNoteIcon,
  Trash2Icon,
} from "lucide-react";

import { useAgentJobs } from "@/components/agent-jobs-provider";
import { CreateGoalDialog } from "@/components/goals/create-goal-dialog";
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
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toast } from "@/components/ui/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  GOAL_TYPE_META,
  type LearningPath,
  type LearningPathStatus,
  type SkillEntry,
  computePathProgress,
} from "@/lib/types";

type StatusFilter = "all" | LearningPathStatus;

const STATUS_BADGE_MAP: Record<
  LearningPathStatus,
  { label: string; variant: "default" | "secondary" | "outline" }
> = {
  active: { label: "Active", variant: "default" },
  paused: { label: "Paused", variant: "outline" },
  completed: { label: "Completed", variant: "secondary" },
};

export function PathsIndex() {
  const { activeJobs, pathsVersion, skillsVersion } = useAgentJobs();

  const [paths, setPaths] = React.useState<LearningPath[]>([]);
  const [hasRubric, setHasRubric] = React.useState<boolean>(false);
  const [loading, setLoading] = React.useState(true);
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all");
  const [goalDialogOpen, setGoalDialogOpen] = React.useState(false);

  // Edit notes modal
  const [notesTarget, setNotesTarget] = React.useState<LearningPath | null>(
    null
  );
  const [notesDraft, setNotesDraft] = React.useState("");
  const [savingNotes, setSavingNotes] = React.useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = React.useState<LearningPath | null>(
    null
  );
  const [deleting, setDeleting] = React.useState(false);

  const fetchData = React.useCallback(async () => {
    try {
      const [pathsRes, skillsRes] = await Promise.all([
        fetch("/api/paths", { cache: "no-store" }),
        fetch("/api/skills", { cache: "no-store" }),
      ]);
      if (pathsRes.ok) {
        const pathsData = (await pathsRes.json()) as {
          paths: LearningPath[];
        };
        setPaths(pathsData.paths);
      }
      if (skillsRes.ok) {
        const skillsData = (await skillsRes.json()) as {
          skills: SkillEntry[];
        };
        setHasRubric(skillsData.skills.length > 0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchData();
  }, [fetchData, pathsVersion, skillsVersion]);

  const counts = React.useMemo(() => {
    return {
      all: paths.length,
      active: paths.filter((p) => p.status === "active").length,
      paused: paths.filter((p) => p.status === "paused").length,
      completed: paths.filter((p) => p.status === "completed").length,
    };
  }, [paths]);

  const filteredPaths = React.useMemo(() => {
    if (statusFilter === "all") return paths;
    return paths.filter((p) => p.status === statusFilter);
  }, [paths, statusFilter]);

  const generatingJobs = React.useMemo(
    () =>
      activeJobs.filter(
        (job) => job.type === "generate_path" || job.type === "refresh_path"
      ),
    [activeJobs]
  );

  const updatePathStatus = async (
    path: LearningPath,
    nextStatus: LearningPathStatus
  ) => {
    const res = await fetch(`/api/paths/${path.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (!res.ok) {
      toast.add({
        title: "Update failed",
        description: "Could not change learning path status.",
        type: "error",
      });
      return;
    }
    const data = (await res.json()) as { path: LearningPath };
    setPaths((prev) =>
      prev.map((item) => (item.id === path.id ? data.path : item))
    );
    toast.add({
      title: `Path marked ${nextStatus}`,
      description: path.goalTitle,
      type: "success",
    });
  };

  const handleSaveNotes = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!notesTarget) return;

    setSavingNotes(true);
    try {
      const res = await fetch(`/api/paths/${notesTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: notesDraft.trim() }),
      });
      if (!res.ok) {
        toast.add({
          title: "Save failed",
          description: "Could not update path notes.",
          type: "error",
        });
        return;
      }
      const data = (await res.json()) as { path: LearningPath };
      setPaths((prev) =>
        prev.map((item) => (item.id === notesTarget.id ? data.path : item))
      );
      setNotesTarget(null);
      toast.add({
        title: "Notes saved",
        description: `Updated notes for "${data.path.goalTitle}".`,
        type: "success",
      });
    } finally {
      setSavingNotes(false);
    }
  };

  const handleDeletePath = async () => {
    if (!deleteTarget) return;

    setDeleting(true);
    try {
      const res = await fetch(`/api/paths/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.add({
          title: "Delete failed",
          description: "Could not delete learning path.",
          type: "error",
        });
        return;
      }
      setPaths((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      toast.add({
        title: "Learning path removed",
        description: deleteTarget.goalTitle,
        type: "info",
      });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 text-card-foreground sm:flex-row sm:items-center">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">
            Learning Paths
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {hasRubric ? (
            <Button onClick={() => setGoalDialogOpen(true)}>
              <SparklesIcon data-icon="inline-start" />
              New Learning Goal
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="inline-flex">
                    <Button disabled>
                      <SparklesIcon data-icon="inline-start" />
                      New Learning Goal
                    </Button>
                  </span>
                }
              />
              <TooltipContent>
                Add skills on the Skills &amp; Rubric page before creating a
                goal.
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup
          value={[statusFilter]}
          onValueChange={(next) => {
            const val = next[0] as StatusFilter | undefined;
            if (val) setStatusFilter(val);
          }}
          variant="outline"
        >
          <ToggleGroupItem value="all">All ({counts.all})</ToggleGroupItem>
          <ToggleGroupItem value="active">
            Active ({counts.active})
          </ToggleGroupItem>
          <ToggleGroupItem value="paused">
            Paused ({counts.paused})
          </ToggleGroupItem>
          <ToggleGroupItem value="completed">
            Completed ({counts.completed})
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {generatingJobs.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {generatingJobs.map((job) => (
            <Card key={job.id} className="border-primary/40 bg-primary/5">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Spinner />
                    {job.label}
                  </CardTitle>
                  <Badge variant="secondary">{job.progress}%</Badge>
                </div>
                <CardDescription>{job.stage}</CardDescription>
              </CardHeader>
              <CardContent>
                <Progress value={job.progress} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      ) : filteredPaths.length === 0 ? (
        <Empty className="border py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CompassIcon />
            </EmptyMedia>
            <EmptyTitle className="text-base">
              {paths.length === 0
                ? "No learning paths yet"
                : `No ${statusFilter} learning paths`}
            </EmptyTitle>
            <EmptyDescription className="text-sm">
              {paths.length === 0
                ? hasRubric
                  ? "Create a learning goal to generate your first path."
                  : "Add skills on the Skills & Rubric page first."
                : "Switch filters above or create a new goal."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {paths.length === 0 && !hasRubric ? (
              <Button render={<Link href="/" />} nativeButton={false}>
                Go to Skills &amp; Rubric
              </Button>
            ) : hasRubric ? (
              <Button onClick={() => setGoalDialogOpen(true)}>
                <SparklesIcon data-icon="inline-start" />
                New Learning Goal
              </Button>
            ) : null}
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredPaths.map((path) => {
            const {
              completed,
              total,
              percent,
              completedModules,
              totalModules,
            } = computePathProgress(path);
            const hasSubSteps = path.steps.some(
              (s) => (s.subSteps?.length ?? 0) > 0
            );
            const missingCount = path.gaps.filter(
              (g) => g.status === "missing"
            ).length;
            const levelUpCount = path.gaps.filter(
              (g) => g.status === "needs_level_up"
            ).length;
            const statusMeta = STATUS_BADGE_MAP[path.status];

            return (
              <Card key={path.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">
                        {GOAL_TYPE_META[path.goalType].label}
                      </Badge>
                      <Badge variant={statusMeta.variant}>
                        {statusMeta.label}
                      </Badge>
                    </div>
                    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <ClockIcon className="size-4" />
                      {path.estimatedTimeline}
                    </span>
                  </div>

                  <CardTitle className="pt-1 text-xl">
                    <Link
                      href={`/paths/${path.id}`}
                      className="hover:underline"
                    >
                      {path.goalTitle}
                    </Link>
                  </CardTitle>

                  {path.goalDescription && (
                    <CardDescription className="line-clamp-2 text-sm">
                      {path.goalDescription}
                    </CardDescription>
                  )}
                </CardHeader>

                <CardContent className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-foreground">
                        {percent}% complete
                      </span>
                      <span className="text-muted-foreground">
                        {hasSubSteps
                          ? `${completedModules}/${totalModules} modules · ${completed}/${total} steps`
                          : `${completed} / ${total} steps`}
                      </span>
                    </div>
                    <Progress value={percent} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span>{missingCount} missing skills</span>
                    <span>&middot;</span>
                    <span>{levelUpCount} level-up gaps</span>
                  </div>

                  {path.notes && (
                    <p className="line-clamp-2 rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                      {path.notes}
                    </p>
                  )}
                </CardContent>

                <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setNotesTarget(path);
                        setNotesDraft(path.notes);
                      }}
                    >
                      <StickyNoteIcon data-icon="inline-start" />
                      Notes
                    </Button>

                    {path.status !== "paused" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void updatePathStatus(path, "paused")}
                      >
                        <PauseIcon data-icon="inline-start" />
                        Pause
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void updatePathStatus(path, "active")}
                      >
                        <PlayIcon data-icon="inline-start" />
                        Resume
                      </Button>
                    )}

                    {path.status !== "completed" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void updatePathStatus(path, "completed")}
                      >
                        <CheckCircle2Icon data-icon="inline-start" />
                        Complete
                      </Button>
                    )}

                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Delete ${path.goalTitle}`}
                      onClick={() => setDeleteTarget(path)}
                    >
                      <Trash2Icon className="text-destructive" />
                    </Button>
                  </div>

                  <Button
                    size="sm"
                    render={<Link href={`/paths/${path.id}`} />}
                    nativeButton={false}
                  >
                    Open
                    <ArrowRightIcon data-icon="inline-end" />
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      <CreateGoalDialog
        open={goalDialogOpen}
        onOpenChange={setGoalDialogOpen}
      />

      {/* Edit Path Notes Dialog */}
      <Dialog
        open={Boolean(notesTarget)}
        onOpenChange={(open) => {
          if (!open) setNotesTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Learning Path Notes</DialogTitle>
            <DialogDescription>
              {notesTarget?.goalTitle}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveNotes} className="flex flex-col gap-4">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="path-notes-textarea">Notes</FieldLabel>
                <Textarea
                  id="path-notes-textarea"
                  rows={4}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Capture milestones, blockers, or schedule adjustments..."
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setNotesTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingNotes}>
                {savingNotes && <Spinner data-icon="inline-start" />}
                Save Notes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete learning path?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove &ldquo;{deleteTarget?.goalTitle}
              &rdquo; and all step progress notes. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleDeletePath()}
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
