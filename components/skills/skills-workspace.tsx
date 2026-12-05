"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRightIcon, CompassIcon, SparklesIcon } from "lucide-react";

import { useAgentJobs } from "@/components/agent-jobs-provider";
import { CreateGoalDialog } from "@/components/goals/create-goal-dialog";
import { AddSkillsPanel } from "@/components/skills/add-skills-panel";
import { SkillRubricList } from "@/components/skills/skill-rubric-list";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { type TaxonomySkill } from "@/lib/taxonomy";
import { type SkillEntry, type SkillLevel } from "@/lib/types";

interface SkillsWorkspaceProps {
  taxonomy: TaxonomySkill[];
}

export function SkillsWorkspace({ taxonomy }: SkillsWorkspaceProps) {
  const {
    activeJobs,
    skillsVersion,
    lastExtractedSkillIds,
    clearLastExtracted,
  } = useAgentJobs();

  const [skills, setSkills] = React.useState<SkillEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [goalDialogOpen, setGoalDialogOpen] = React.useState(false);

  const fetchSkills = React.useCallback(async () => {
    try {
      const res = await fetch("/api/skills", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { skills: SkillEntry[] };
      setSkills(data.skills);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchSkills();
  }, [fetchSkills, skillsVersion]);

  const handleUpdateSkill = React.useCallback(
    async (id: string, patch: { level?: SkillLevel; notes?: string }) => {
      const res = await fetch(`/api/skills/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        toast.add({
          title: "Update failed",
          description: "Could not save skill changes.",
          type: "error",
        });
        return;
      }
      const data = (await res.json()) as { skill: SkillEntry };
      setSkills((prev) =>
        prev.map((item) => (item.id === id ? data.skill : item))
      );
    },
    []
  );

  const handleDeleteSkill = React.useCallback(async (id: string) => {
    const res = await fetch(`/api/skills/${id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.add({
        title: "Delete failed",
        description: "Could not remove skill.",
        type: "error",
      });
      return;
    }
    setSkills((prev) => prev.filter((item) => item.id !== id));
    toast.add({
      title: "Skill removed",
      description: "Your skill rubric has been updated.",
      type: "info",
    });
  }, []);

  const hasRubric = skills.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 text-card-foreground sm:flex-row sm:items-center">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">
            Skill Profile &amp; Rubric
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            render={<Link href="/paths" />}
            nativeButton={false}
          >
            <CompassIcon data-icon="inline-start" />
            Learning Paths
            <ArrowRightIcon data-icon="inline-end" />
          </Button>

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
                Add at least one skill to your rubric before creating a goal.
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </section>

      {activeJobs.length > 0 && (
        <Alert>
          <Spinner />
          <AlertTitle>
            {activeJobs.length} background agent
            {activeJobs.length === 1 ? "" : "s"} running
          </AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            {activeJobs.map((job) => (
              <div key={job.id} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">
                    {job.label}
                  </span>
                  <span>
                    {job.stage} ({job.progress}%)
                  </span>
                </div>
                <Progress value={job.progress} />
              </div>
            ))}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <SkillRubricList
            skills={skills}
            loading={loading}
            highlightedIds={lastExtractedSkillIds}
            onDismissHighlight={clearLastExtracted}
            onUpdateSkill={handleUpdateSkill}
            onDeleteSkill={handleDeleteSkill}
          />
        </div>
        <div className="lg:col-span-5">
          <AddSkillsPanel
            taxonomy={taxonomy}
            onSkillsChanged={(updated) => setSkills(updated)}
          />
        </div>
      </div>

      <CreateGoalDialog
        open={goalDialogOpen}
        onOpenChange={setGoalDialogOpen}
      />
    </div>
  );
}
