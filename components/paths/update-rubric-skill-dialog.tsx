"use client";

import * as React from "react";
import { CheckIcon, PlusIcon, SlidersHorizontalIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { resolveCanonicalSkillName } from "@/lib/taxonomy";
import {
  DEFAULT_SKILL_LEVEL,
  type LearningPath,
  SKILL_LEVEL_ITEMS,
  SKILL_LEVEL_META,
  type SkillEntry,
  type SkillLevel,
  normalizeSkillLevel,
} from "@/lib/types";

interface UpdateRubricSkillsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  path: LearningPath;
  currentSkills: SkillEntry[];
  focusSkillName?: string | null;
  suggestedLevel?: SkillLevel | null;
  onSkillsUpdated: (skills: SkillEntry[]) => void;
}

interface PathSkillCandidate {
  name: string;
  targetLevel: SkillLevel;
}

function findCurrentSkill(
  currentSkills: SkillEntry[],
  skillName: string
): SkillEntry | undefined {
  const targetCanonical =
    resolveCanonicalSkillName(skillName).canonicalName.toLowerCase();
  return currentSkills.find(
    (s) =>
      resolveCanonicalSkillName(s.name).canonicalName.toLowerCase() ===
      targetCanonical
  );
}

export function UpdateRubricSkillsDialog({
  open,
  onOpenChange,
  path,
  currentSkills,
  focusSkillName,
  suggestedLevel,
  onSkillsUpdated,
}: UpdateRubricSkillsDialogProps) {
  const [draftLevels, setDraftLevels] = React.useState<Record<string, string>>(
    {}
  );
  const [savingSkill, setSavingSkill] = React.useState<string | null>(null);
  const [savedSkill, setSavedSkill] = React.useState<string | null>(null);

  // Custom extra skill input
  const [customSkillName, setCustomSkillName] = React.useState("");
  const [customSkillLevel, setCustomSkillLevel] = React.useState<string>(
    String(DEFAULT_SKILL_LEVEL)
  );
  const [savingCustom, setSavingCustom] = React.useState(false);

  const relevantSkills = React.useMemo<PathSkillCandidate[]>(() => {
    const map = new Map<string, PathSkillCandidate>();

    for (const gap of path.gaps) {
      const canonical =
        resolveCanonicalSkillName(gap.skillName).canonicalName || gap.skillName;
      map.set(canonical.toLowerCase(), {
        name: canonical,
        targetLevel: gap.requiredLevel,
      });
    }

    for (const step of path.steps) {
      const canonical =
        resolveCanonicalSkillName(step.targetSkill).canonicalName ||
        step.targetSkill;
      const key = canonical.toLowerCase();
      const existing = map.get(key);
      if (!existing || step.targetLevel > existing.targetLevel) {
        map.set(key, {
          name: canonical,
          targetLevel: step.targetLevel,
        });
      }
    }

    const items = Array.from(map.values());
    if (focusSkillName) {
      const focusCanonical =
        resolveCanonicalSkillName(focusSkillName).canonicalName.toLowerCase();
      items.sort((a, b) => {
        const aFocus = a.name.toLowerCase() === focusCanonical ? -1 : 0;
        const bFocus = b.name.toLowerCase() === focusCanonical ? -1 : 0;
        return aFocus - bFocus;
      });
    }
    return items;
  }, [path.gaps, path.steps, focusSkillName]);

  const getDefaultDraftLevel = React.useCallback(
    (item: PathSkillCandidate, current?: SkillEntry): string => {
      const focusKey = focusSkillName
        ? resolveCanonicalSkillName(focusSkillName).canonicalName.toLowerCase()
        : null;
      const isFocused = focusKey && item.name.toLowerCase() === focusKey;
      let initialLevel: SkillLevel = current?.level ?? item.targetLevel;

      if (isFocused && suggestedLevel) {
        initialLevel =
          current && current.level > suggestedLevel
            ? current.level
            : suggestedLevel;
      }
      return String(initialLevel);
    },
    [focusSkillName, suggestedLevel]
  );

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setDraftLevels({});
      setSavedSkill(null);
    }
    onOpenChange(nextOpen);
  };

  const handleSaveSkill = async (skillName: string, levelStr?: string) => {
    const level = normalizeSkillLevel(levelStr ?? DEFAULT_SKILL_LEVEL);
    setSavingSkill(skillName);
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: skillName,
          level,
        }),
      });
      const data = (await res.json()) as {
        skills?: SkillEntry[];
        error?: string;
      };
      if (!res.ok || !data.skills) {
        toast.add({
          title: "Update failed",
          description: data.error ?? `Could not update ${skillName}.`,
          type: "error",
        });
        return;
      }

      onSkillsUpdated(data.skills);
      setSavedSkill(skillName);
      toast.add({
        title: "Skill rubric updated",
        description: `${skillName} set to ${SKILL_LEVEL_META[level].shortLabel}.`,
        type: "success",
      });
    } catch {
      toast.add({
        title: "Network error",
        description: `Could not save ${skillName}.`,
        type: "error",
      });
    } finally {
      setSavingSkill(null);
    }
  };

  const handleAddCustomSkill = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = customSkillName.trim();
    if (!trimmed) return;

    const level = normalizeSkillLevel(customSkillLevel);
    setSavingCustom(true);
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          level,
        }),
      });
      const data = (await res.json()) as {
        skills?: SkillEntry[];
        error?: string;
      };
      if (!res.ok || !data.skills) {
        toast.add({
          title: "Could not add skill",
          description: data.error ?? "Failed to update skill rubric.",
          type: "error",
        });
        return;
      }
      onSkillsUpdated(data.skills);
      setCustomSkillName("");
      setCustomSkillLevel(String(DEFAULT_SKILL_LEVEL));
      toast.add({
        title: "Skill saved to rubric",
        description: `${trimmed} (${SKILL_LEVEL_META[level].shortLabel})`,
        type: "success",
      });
    } finally {
      setSavingCustom(false);
    }
  };

  const focusCanonicalLower = focusSkillName
    ? resolveCanonicalSkillName(focusSkillName).canonicalName.toLowerCase()
    : null;

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <SlidersHorizontalIcon className="size-5 text-primary" />
            Update Skill Rubric from Path
          </DialogTitle>
          <DialogDescription>
            Manually add newly learned skills or adjust proficiency levels as
            you progress so future learning paths pick them up.
          </DialogDescription>
        </DialogHeader>

        <div className="flex max-h-[55vh] flex-col gap-2.5 overflow-y-auto pr-1">
          {relevantSkills.map((item) => {
            const current = findCurrentSkill(currentSkills, item.name);
            const isFocused =
              focusCanonicalLower !== null &&
              item.name.toLowerCase() === focusCanonicalLower;
            const draftValue =
              draftLevels[item.name] ?? getDefaultDraftLevel(item, current);
            const isBusy = savingSkill === item.name;
            const isSaved = savedSkill === item.name;
            const hasChanged =
              !current || Number(draftValue) !== current.level;

            return (
              <div
                key={item.name}
                className={
                  isFocused
                    ? "flex flex-col gap-2.5 rounded-lg border border-primary/50 bg-primary/5 p-3 sm:flex-row sm:items-center sm:justify-between"
                    : "flex flex-col gap-2.5 rounded-lg border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
                }
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-medium text-foreground">
                      {item.name}
                    </span>
                    <Badge variant="outline" className="text-xs">
                      Target: {item.targetLevel}/5
                    </Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {current
                      ? `In rubric: ${SKILL_LEVEL_META[current.level].shortLabel}`
                      : "Not yet in rubric"}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Select
                    items={SKILL_LEVEL_ITEMS}
                    value={draftValue}
                    onValueChange={(val) => {
                      if (!val) return;
                      setDraftLevels((prev) => ({ ...prev, [item.name]: val }));
                      if (isSaved) setSavedSkill(null);
                    }}
                  >
                    <SelectTrigger
                      className="w-40"
                      aria-label={`Level for ${item.name}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {SKILL_LEVEL_ITEMS.map((lvl) => (
                          <SelectItem key={lvl.value} value={lvl.value}>
                            {lvl.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    size="sm"
                    variant={hasChanged ? "default" : "outline"}
                    disabled={isBusy}
                    onClick={() => void handleSaveSkill(item.name, draftValue)}
                  >
                    {isBusy ? (
                      <Spinner data-icon="inline-start" />
                    ) : isSaved && !hasChanged ? (
                      <CheckIcon data-icon="inline-start" />
                    ) : null}
                    {current ? (isSaved && !hasChanged ? "Saved" : "Save") : "Add"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <Separator />

        <form
          onSubmit={handleAddCustomSkill}
          className="flex flex-col gap-2"
        >
          <span className="text-xs font-medium text-muted-foreground">
            Picked up another skill? Add it manually:
          </span>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={customSkillName}
              onChange={(e) => setCustomSkillName(e.target.value)}
              placeholder="e.g., Redis, Jest, System Design..."
              disabled={savingCustom}
              className="flex-1"
            />
            <Select
              items={SKILL_LEVEL_ITEMS}
              value={customSkillLevel}
              onValueChange={(val) => {
                if (val) setCustomSkillLevel(val);
              }}
            >
              <SelectTrigger className="w-full sm:w-40" aria-label="Custom skill level">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {SKILL_LEVEL_ITEMS.map((lvl) => (
                    <SelectItem key={lvl.value} value={lvl.value}>
                      {lvl.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Button
              type="submit"
              variant="outline"
              disabled={savingCustom || !customSkillName.trim()}
            >
              {savingCustom ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <PlusIcon data-icon="inline-start" />
              )}
              Add
            </Button>
          </div>
        </form>

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
