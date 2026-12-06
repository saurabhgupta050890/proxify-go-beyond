"use client";

import * as React from "react";
import {
  CheckIcon,
  LayersIcon,
  PencilIcon,
  SearchIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  SKILL_LEVEL_ITEMS,
  type SkillEntry,
  type SkillLevel,
  normalizeSkillLevel,
} from "@/lib/types";

interface SkillRubricListProps {
  skills: SkillEntry[];
  loading: boolean;
  highlightedIds: string[];
  onDismissHighlight: () => void;
  onUpdateSkill: (
    id: string,
    patch: { level?: SkillLevel; notes?: string }
  ) => Promise<void>;
  onDeleteSkill: (id: string) => Promise<void>;
}

const SOURCE_LABELS: Record<SkillEntry["source"], string> = {
  manual: "Manual",
  text: "Text",
  resume: "Resume",
};

export function SkillRubricList({
  skills,
  loading,
  highlightedIds,
  onDismissHighlight,
  onUpdateSkill,
  onDeleteSkill,
}: SkillRubricListProps) {
  const [search, setSearch] = React.useState("");
  const [editingNotesId, setEditingNotesId] = React.useState<string | null>(
    null
  );
  const [notesDraft, setNotesDraft] = React.useState("");

  const highlightSet = React.useMemo(
    () => new Set(highlightedIds),
    [highlightedIds]
  );

  const filteredSkills = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.parentName?.toLowerCase().includes(q) ?? false) ||
        s.notes.toLowerCase().includes(q)
    );
  }, [skills, search]);

  const startEditingNotes = (skill: SkillEntry) => {
    setEditingNotesId(skill.id);
    setNotesDraft(skill.notes);
  };

  const saveNotes = async (id: string) => {
    await onUpdateSkill(id, { notes: notesDraft.trim() });
    setEditingNotesId(null);
  };

  return (
    <Card className="flex-1">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <CardTitle className="flex items-center gap-2 text-xl">
            Current Skill Rubric
            <Badge variant="secondary">{skills.length}</Badge>
          </CardTitle>
        </div>

        {skills.length > 0 && (
          <div className="relative w-full sm:w-56">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter rubric..."
              className="pl-8"
              aria-label="Filter skills in rubric"
            />
          </div>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {highlightedIds.length > 0 && (
          <Alert>
            <SparklesIcon />
            <AlertTitle className="text-base">Skills extracted</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>Review and adjust proficiency levels below.</span>
              <Button
                size="sm"
                variant="outline"
                onClick={onDismissHighlight}
              >
                Got it
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-16 w-full rounded-lg" />
            <Skeleton className="h-16 w-full rounded-lg" />
            <Skeleton className="h-16 w-full rounded-lg" />
          </div>
        ) : skills.length === 0 ? (
          <Empty className="border py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <LayersIcon />
              </EmptyMedia>
              <EmptyTitle className="text-base">Your skill rubric is empty</EmptyTitle>
              <EmptyDescription className="text-sm">
                Add skills manually, paste text, or upload a resume to get started.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : filteredSkills.length === 0 ? (
          <Empty className="border py-8">
            <EmptyHeader>
              <EmptyTitle>No matching skills</EmptyTitle>
              <EmptyDescription>
                No rubric entries match &ldquo;{search}&rdquo;.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col gap-2.5">
            {filteredSkills.map((skill) => {
              const isHighlighted = highlightSet.has(skill.id);
              const isEditingNotes = editingNotesId === skill.id;

              return (
                <div
                  key={skill.id}
                  className={
                    isHighlighted
                      ? "flex flex-col gap-2.5 rounded-lg border border-primary/50 bg-primary/5 p-3.5"
                      : "flex flex-col gap-2.5 rounded-lg border bg-card p-3.5"
                  }
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="text-base font-medium text-foreground">
                        {skill.name}
                      </span>
                      {skill.parentName && (
                        <Badge variant="outline">{skill.parentName}</Badge>
                      )}
                      <Badge variant="secondary">
                        {SOURCE_LABELS[skill.source]}
                      </Badge>
                      {isHighlighted && (
                        <Badge variant="default">Extracted</Badge>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Select
                        items={SKILL_LEVEL_ITEMS}
                        value={String(skill.level)}
                        onValueChange={(val) => {
                          if (!val) return;
                          void onUpdateSkill(skill.id, {
                            level: normalizeSkillLevel(val),
                          });
                        }}
                      >
                        <SelectTrigger
                          className="w-44"
                          aria-label={`Proficiency level for ${skill.name}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {SKILL_LEVEL_ITEMS.map((item) => (
                              <SelectItem key={item.value} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>

                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Edit notes for ${skill.name}`}
                        onClick={() =>
                          isEditingNotes
                            ? setEditingNotesId(null)
                            : startEditingNotes(skill)
                        }
                      >
                        <PencilIcon />
                      </Button>

                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remove ${skill.name}`}
                        onClick={() => void onDeleteSkill(skill.id)}
                      >
                        <Trash2Icon className="text-destructive" />
                      </Button>
                    </div>
                  </div>

                  {skill.notes && !isEditingNotes && (
                    <p className="text-sm text-muted-foreground">
                      Note: {skill.notes}
                    </p>
                  )}

                  {isEditingNotes && (
                    <div className="flex items-center gap-2">
                      <Input
                        value={notesDraft}
                        onChange={(e) => setNotesDraft(e.target.value)}
                        placeholder="Add experience notes (e.g., years used, projects)..."
                        className="h-9 text-sm"
                        aria-label={`Notes for ${skill.name}`}
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void saveNotes(skill.id)}
                      >
                        <CheckIcon data-icon="inline-start" />
                        Save
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingNotesId(null)}
                      >
                        <XIcon />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
