"use client";

import * as React from "react";
import { SparklesIcon } from "lucide-react";

import { useAgentJobs } from "@/components/agent-jobs-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type AgentJob, GOAL_TYPE_META, type GoalType } from "@/lib/types";

interface CreateGoalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const GOAL_TYPES: GoalType[] = ["project", "skill", "role", "stack"];

export function CreateGoalDialog({
  open,
  onOpenChange,
}: CreateGoalDialogProps) {
  const { trackJob } = useAgentJobs();
  const [goalType, setGoalType] = React.useState<GoalType>("role");
  const [goalTitle, setGoalTitle] = React.useState("");
  const [goalDescription, setGoalDescription] = React.useState("");
  const [targetTimeline, setTargetTimeline] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const resetForm = () => {
    setGoalType("role");
    setGoalTitle("");
    setGoalDescription("");
    setTargetTimeline("");
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!goalTitle.trim()) {
      setError("Please enter a goal title.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/paths", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goalType,
          goalTitle: goalTitle.trim(),
          goalDescription: goalDescription.trim(),
          targetTimeline: targetTimeline.trim() || undefined,
        }),
      });

      const data = (await res.json()) as { job?: AgentJob; error?: string };
      if (!res.ok || !data.job) {
        setError(data.error ?? "Could not start learning path agent.");
        return;
      }

      trackJob(data.job);
      resetForm();
      onOpenChange(false);
    } catch {
      setError("Network error while creating learning goal.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setError(null);
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Create New Learning Goal</DialogTitle>
          <DialogDescription className="text-sm">
            Generates a gap analysis and learning path from your rubric.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <FieldGroup>
            <Field>
              <FieldLabel>Goal Type</FieldLabel>
              <ToggleGroup
                value={[goalType]}
                onValueChange={(next) => {
                  const selected = next[0] as GoalType | undefined;
                  if (selected) setGoalType(selected);
                }}
                variant="outline"
                className="w-full"
              >
                {GOAL_TYPES.map((type) => (
                  <ToggleGroupItem key={type} value={type} className="flex-1">
                    {GOAL_TYPE_META[type].label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>

            <Field data-invalid={Boolean(error) || undefined}>
              <FieldLabel htmlFor="goal-title">Goal Title</FieldLabel>
              <Input
                id="goal-title"
                value={goalTitle}
                onChange={(e) => {
                  setGoalTitle(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={GOAL_TYPE_META[goalType].placeholder}
                aria-invalid={Boolean(error) || undefined}
                disabled={submitting}
              />
              {error && <FieldError>{error}</FieldError>}
            </Field>

            <Field>
              <FieldLabel htmlFor="goal-description">
                Context &amp; Target Outcomes{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </FieldLabel>
              <Textarea
                id="goal-description"
                rows={3}
                value={goalDescription}
                onChange={(e) => setGoalDescription(e.target.value)}
                placeholder="Mention technologies, architecture scope, or deliverables you want this path to cover..."
                disabled={submitting}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="goal-timeline">
                Target Timeline{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </FieldLabel>
              <Input
                id="goal-timeline"
                value={targetTimeline}
                onChange={(e) => setTargetTimeline(e.target.value)}
                placeholder="e.g., 4 weeks (leave blank for automatic estimate)"
                disabled={submitting}
              />
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <SparklesIcon data-icon="inline-start" />
              )}
              Generate Learning Path
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
