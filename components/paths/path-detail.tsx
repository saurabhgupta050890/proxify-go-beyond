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
  StickyNoteIcon,
  Trash2Icon,
} from "lucide-react";

import { GapAnalysisCard } from "@/components/paths/gap-analysis-card";
import { LearningStepsList } from "@/components/paths/learning-steps-list";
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
  GOAL_TYPE_META,
  type LearningPath,
  type LearningPathStatus,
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
  const [path, setPath] = React.useState<LearningPath | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);

  const [editingNotes, setEditingNotes] = React.useState(false);
  const [notesDraft, setNotesDraft] = React.useState("");
  const [savingNotes, setSavingNotes] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await fetch(`/api/paths/${id}`, { cache: "no-store" });
        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { path: LearningPath };
        if (!cancelled) {
          setPath(data.path);
          setNotesDraft(data.path.notes);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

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

      <GapAnalysisCard gaps={path.gaps} />

      <LearningStepsList
        pathId={path.id}
        steps={path.steps}
        onPathUpdated={setPath}
      />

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
