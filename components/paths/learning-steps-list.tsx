"use client";

import * as React from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  ExternalLinkIcon,
  SlidersHorizontalIcon,
  StickyNoteIcon,
  XIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import {
  type LearningPath,
  type LearningResource,
  type LearningStep,
  type LearningSubStep,
  SKILL_LEVEL_META,
  type SkillLevel,
} from "@/lib/types";

function isSafeHttpUrl(url?: string): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function ResourceList({ resources }: { resources: LearningResource[] }) {
  if (!resources || resources.length === 0) return null;

  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-4 text-sm text-muted-foreground">
      {resources.map((resource, idx) => {
        const hasUrl = isSafeHttpUrl(resource.url);
        return (
          <li key={idx}>
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {hasUrl ? (
                <a
                  href={resource.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary underline underline-offset-4 hover:opacity-80"
                >
                  <span>{resource.title}</span>
                  <ExternalLinkIcon className="size-3.5 shrink-0" />
                </a>
              ) : (
                <span>{resource.title}</span>
              )}
              {resource.type && (
                <Badge variant="outline" className="text-xs capitalize">
                  {resource.type}
                </Badge>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

interface LearningStepsListProps {
  pathId: string;
  steps: LearningStep[];
  onPathUpdated: (path: LearningPath) => void;
  onUpdateSkillInRubric?: (
    skillName: string,
    suggestedLevel: SkillLevel
  ) => void;
}

export function LearningStepsList({
  pathId,
  steps,
  onPathUpdated,
  onUpdateSkillInRubric,
}: LearningStepsListProps) {
  const [editingKey, setEditingKey] = React.useState<string | null>(null);
  const [notesDraft, setNotesDraft] = React.useState("");
  const [savingKey, setSavingKey] = React.useState<string | null>(null);
  const [collapsedModules, setCollapsedModules] = React.useState<
    Record<string, boolean>
  >(() => {
    const initial: Record<string, boolean> = {};
    for (const s of steps) {
      if (s.done) initial[s.id] = true;
    }
    return initial;
  });

  const orderedSteps = [...steps]
    .sort((a, b) => a.order - b.order)
    .map((step) => ({
      ...step,
      subSteps: [...(step.subSteps ?? [])].sort((a, b) => a.order - b.order),
    }));

  // Identify the first incomplete unit ("Next Up") across modules & sub-steps
  let nextUpTarget: { stepId: string; subStepId: string | null } | null = null;
  for (const step of orderedSteps) {
    if (step.subSteps.length > 0) {
      const nextSub = step.subSteps.find((sub) => !sub.done);
      if (nextSub) {
        nextUpTarget = { stepId: step.id, subStepId: nextSub.id };
        break;
      }
    } else if (!step.done) {
      nextUpTarget = { stepId: step.id, subStepId: null };
      break;
    }
  }

  const toggleModuleCollapse = (stepId: string) => {
    setCollapsedModules((prev) => ({
      ...prev,
      [stepId]: !prev[stepId],
    }));
  };

  const handleToggleStepDone = async (
    step: LearningStep,
    nextDone: boolean
  ) => {
    const busyKey = `step:${step.id}`;
    setSavingKey(busyKey);
    try {
      const res = await fetch(`/api/paths/${pathId}/steps/${step.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: nextDone }),
      });
      if (!res.ok) {
        toast.add({
          title: "Update failed",
          description: "Could not update module completion.",
          type: "error",
        });
        return;
      }
      const data = (await res.json()) as { path: LearningPath };
      onPathUpdated(data.path);
      if (nextDone && onUpdateSkillInRubric) {
        toast.add({
          title: "Module completed",
          description: `Update ${step.targetSkill} in your rubric so future paths reflect it?`,
          type: "success",
          actionProps: {
            children: "Update rubric",
            onClick: () =>
              onUpdateSkillInRubric(step.targetSkill, step.targetLevel),
          },
        });
      }
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveStepNotes = async (stepId: string) => {
    const busyKey = `step:${stepId}`;
    setSavingKey(busyKey);
    try {
      const res = await fetch(`/api/paths/${pathId}/steps/${stepId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: notesDraft.trim() }),
      });
      if (!res.ok) {
        toast.add({
          title: "Save failed",
          description: "Could not save module notes.",
          type: "error",
        });
        return;
      }
      const data = (await res.json()) as { path: LearningPath };
      onPathUpdated(data.path);
      setEditingKey(null);
      toast.add({
        title: "Module notes saved",
        type: "success",
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleSubStepDone = async (
    step: LearningStep,
    subStep: LearningSubStep,
    nextDone: boolean
  ) => {
    const busyKey = `sub:${subStep.id}`;
    setSavingKey(busyKey);
    try {
      const res = await fetch(
        `/api/paths/${pathId}/steps/${step.id}/substeps/${subStep.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ done: nextDone }),
        }
      );
      if (!res.ok) {
        toast.add({
          title: "Update failed",
          description: "Could not update sub-step completion.",
          type: "error",
        });
        return;
      }
      const data = (await res.json()) as { path: LearningPath };
      onPathUpdated(data.path);
      if (nextDone && onUpdateSkillInRubric) {
        toast.add({
          title: "Module completed",
          description: `Update ${step.targetSkill} in your rubric so future paths reflect it?`,
          type: "success",
          actionProps: {
            children: "Update rubric",
            onClick: () =>
              onUpdateSkillInRubric(step.targetSkill, step.targetLevel),
          },
        });
      }
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveSubStepNotes = async (stepId: string, subStepId: string) => {
    const busyKey = `sub:${subStepId}`;
    setSavingKey(busyKey);
    try {
      const res = await fetch(
        `/api/paths/${pathId}/steps/${stepId}/substeps/${subStepId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: notesDraft.trim() }),
        }
      );
      if (!res.ok) {
        toast.add({
          title: "Save failed",
          description: "Could not save sub-step notes.",
          type: "error",
        });
        return;
      }
      const data = (await res.json()) as { path: LearningPath };
      onPathUpdated(data.path);
      setEditingKey(null);
      toast.add({
        title: "Step notes saved",
        type: "success",
      });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Modules &amp; Steps</CardTitle>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {orderedSteps.map((step) => {
          const hasSubSteps = step.subSteps.length > 0;
          const completedSubs = step.subSteps.filter((sub) => sub.done).length;
          const isModuleNextUp =
            nextUpTarget?.stepId === step.id && nextUpTarget.subStepId === null;
          const isModuleContainsNextUp =
            nextUpTarget?.stepId === step.id && nextUpTarget.subStepId !== null;
          const isCollapsed = Boolean(collapsedModules[step.id]);
          const stepEditKey = `step:${step.id}`;
          const isEditingStepNotes = editingKey === stepEditKey;
          const isStepBusy = savingKey === stepEditKey;
          const targetLevelMeta = SKILL_LEVEL_META[step.targetLevel];

          return (
            <div
              key={step.id}
              className={
                step.done
                  ? "flex flex-col gap-3 rounded-xl border bg-muted/30 p-4 opacity-90"
                  : isModuleNextUp || isModuleContainsNextUp
                    ? "flex flex-col gap-3 rounded-xl border border-primary/50 bg-primary/5 p-4"
                    : "flex flex-col gap-3 rounded-xl border bg-card p-4"
              }
            >
              <div className="flex items-start gap-3">
                <div className="pt-1">
                  <Checkbox
                    id={`step-${step.id}`}
                    checked={step.done}
                    disabled={isStepBusy}
                    onCheckedChange={(checked) =>
                      void handleToggleStepDone(step, Boolean(checked))
                    }
                    aria-label={`Mark module ${step.order}: ${step.title} as done`}
                  />
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">Module {step.order}</Badge>
                      {isModuleNextUp && <Badge variant="default">Next Up</Badge>}
                      <label
                        htmlFor={`step-${step.id}`}
                        className={
                          step.done
                            ? "cursor-pointer text-base font-medium line-through text-muted-foreground"
                            : "cursor-pointer text-base font-medium text-foreground"
                        }
                      >
                        {step.title}
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasSubSteps && (
                        <Badge variant="secondary">
                          {completedSubs} / {step.subSteps.length} steps
                        </Badge>
                      )}
                      <Badge variant="secondary">
                        {step.targetSkill} &middot; {targetLevelMeta.label} (
                        {step.targetLevel}/5)
                      </Badge>
                      <Badge variant="outline" className="gap-1">
                        <ClockIcon className="size-3.5" />
                        {step.estimatedHours}h
                      </Badge>
                      {hasSubSteps && (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={
                            isCollapsed
                              ? `Expand module ${step.order} sub-steps`
                              : `Collapse module ${step.order} sub-steps`
                          }
                          onClick={() => toggleModuleCollapse(step.id)}
                        >
                          {isCollapsed ? (
                            <ChevronRightIcon />
                          ) : (
                            <ChevronDownIcon />
                          )}
                        </Button>
                      )}
                    </div>
                  </div>

                  <p className="text-base text-muted-foreground">
                    {step.description}
                  </p>

                  <ResourceList resources={step.resources} />

                  {step.notes && !isEditingStepNotes && (
                    <div className="rounded-lg border bg-background px-3 py-2 text-sm text-foreground">
                      <span className="font-medium text-muted-foreground">
                        Module Notes:{" "}
                      </span>
                      {step.notes}
                    </div>
                  )}

                  {isEditingStepNotes ? (
                    <div className="flex flex-col gap-2 pt-1">
                      <Textarea
                        rows={3}
                        value={notesDraft}
                        onChange={(e) => setNotesDraft(e.target.value)}
                        placeholder="Add module notes, links, or blockers..."
                        disabled={isStepBusy}
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          disabled={isStepBusy}
                          onClick={() => void handleSaveStepNotes(step.id)}
                        >
                          {isStepBusy ? (
                            <Spinner data-icon="inline-start" />
                          ) : (
                            <CheckIcon data-icon="inline-start" />
                          )}
                          Save Notes
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isStepBusy}
                          onClick={() => setEditingKey(null)}
                        >
                          <XIcon data-icon="inline-start" />
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingKey(stepEditKey);
                          setNotesDraft(step.notes);
                        }}
                      >
                        <StickyNoteIcon data-icon="inline-start" />
                        {step.notes ? "Edit Module Notes" : "Add Module Notes"}
                      </Button>
                      {onUpdateSkillInRubric && (
                        <Button
                          size="sm"
                          variant={step.done ? "outline" : "ghost"}
                          onClick={() =>
                            onUpdateSkillInRubric(
                              step.targetSkill,
                              step.targetLevel
                            )
                          }
                        >
                          <SlidersHorizontalIcon data-icon="inline-start" />
                          Update {step.targetSkill} in Rubric
                        </Button>
                      )}
                    </div>
                  )}

                  {hasSubSteps && !isCollapsed && (
                    <div className="mt-1 flex flex-col gap-2.5 border-l-2 border-border pl-4">
                      {step.subSteps.map((sub) => {
                        const subEditKey = `sub:${sub.id}`;
                        const isSubNextUp =
                          nextUpTarget?.stepId === step.id &&
                          nextUpTarget.subStepId === sub.id;
                        const isEditingSub = editingKey === subEditKey;
                        const isSubBusy = savingKey === subEditKey;

                        return (
                          <div
                            key={sub.id}
                            className={
                              sub.done
                                ? "flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 opacity-85"
                                : isSubNextUp
                                  ? "flex flex-col gap-2 rounded-lg border border-primary/50 bg-background p-3"
                                  : "flex flex-col gap-2 rounded-lg border bg-background p-3"
                            }
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="pt-0.5">
                                <Checkbox
                                  id={`substep-${sub.id}`}
                                  checked={sub.done}
                                  disabled={isSubBusy}
                                  onCheckedChange={(checked) =>
                                    void handleToggleSubStepDone(
                                      step,
                                      sub,
                                      Boolean(checked)
                                    )
                                  }
                                  aria-label={`Mark step ${step.order}.${sub.order}: ${sub.title} as done`}
                                />
                              </div>

                              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-sm text-muted-foreground">
                                      {step.order}.{sub.order}
                                    </span>
                                    {isSubNextUp && (
                                      <Badge variant="default">Next Up</Badge>
                                    )}
                                    <label
                                      htmlFor={`substep-${sub.id}`}
                                      className={
                                        sub.done
                                          ? "cursor-pointer text-base font-medium line-through text-muted-foreground"
                                          : "cursor-pointer text-base font-medium text-foreground"
                                      }
                                    >
                                      {sub.title}
                                    </label>
                                  </div>

                                  {sub.estimatedHours !== undefined && (
                                    <Badge variant="outline" className="gap-1">
                                      <ClockIcon className="size-3.5" />
                                      {sub.estimatedHours}h
                                    </Badge>
                                  )}
                                </div>

                                {sub.description && (
                                  <p className="text-sm text-muted-foreground">
                                    {sub.description}
                                  </p>
                                )}

                                <ResourceList resources={sub.resources} />

                                {sub.notes && !isEditingSub && (
                                  <div className="rounded-md bg-muted/50 px-2.5 py-1.5 text-sm text-foreground">
                                    <span className="font-medium text-muted-foreground">
                                      Notes:{" "}
                                    </span>
                                    {sub.notes}
                                  </div>
                                )}

                                {isEditingSub ? (
                                  <div className="flex flex-col gap-2 pt-1">
                                    <Textarea
                                      rows={2}
                                      value={notesDraft}
                                      onChange={(e) =>
                                        setNotesDraft(e.target.value)
                                      }
                                      placeholder="Add notes for this step..."
                                      disabled={isSubBusy}
                                    />
                                    <div className="flex items-center gap-2">
                                      <Button
                                        size="sm"
                                        disabled={isSubBusy}
                                        onClick={() =>
                                          void handleSaveSubStepNotes(
                                            step.id,
                                            sub.id
                                          )
                                        }
                                      >
                                        {isSubBusy ? (
                                          <Spinner data-icon="inline-start" />
                                        ) : (
                                          <CheckIcon data-icon="inline-start" />
                                        )}
                                        Save Notes
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        disabled={isSubBusy}
                                        onClick={() => setEditingKey(null)}
                                      >
                                        <XIcon data-icon="inline-start" />
                                        Cancel
                                      </Button>
                                    </div>
                                  </div>
                                ) : (
                                  <div>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setEditingKey(subEditKey);
                                        setNotesDraft(sub.notes);
                                      }}
                                    >
                                      <StickyNoteIcon data-icon="inline-start" />
                                      {sub.notes ? "Edit Notes" : "Add Notes"}
                                    </Button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
