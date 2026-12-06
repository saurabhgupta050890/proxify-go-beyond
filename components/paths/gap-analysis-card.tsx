"use client";

import {
  ArrowRightIcon,
  CheckCircle2Icon,
  CircleAlertIcon,
  SlidersHorizontalIcon,
  TrendingUpIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  SKILL_LEVEL_META,
  type SkillGapItem,
  type SkillLevel,
} from "@/lib/types";

interface GapAnalysisCardProps {
  gaps: SkillGapItem[];
  onUpdateSkillInRubric?: (
    skillName: string,
    suggestedLevel: SkillLevel
  ) => void;
}

function LevelMeter({
  currentLevel,
  requiredLevel,
}: {
  currentLevel: number;
  requiredLevel: SkillLevel;
}) {
  return (
    <div
      className="flex items-center gap-1"
      aria-label={`Current level ${currentLevel} of 5, required level ${requiredLevel} of 5`}
    >
      {[1, 2, 3, 4, 5].map((segment) => {
        const isCurrent = segment <= currentLevel;
        const isGap = segment > currentLevel && segment <= requiredLevel;
        return (
          <span
            key={segment}
            className={
              isCurrent
                ? "h-2 w-5 rounded-xs bg-primary"
                : isGap
                  ? "h-2 w-5 rounded-xs border border-primary/50 bg-primary/20"
                  : "h-2 w-5 rounded-xs bg-muted"
            }
          />
        );
      })}
    </div>
  );
}

function formatLevelLabel(level: number): string {
  if (level <= 0) return "Not in rubric (0)";
  const meta = SKILL_LEVEL_META[level as SkillLevel];
  return meta ? `${meta.label} (${level})` : `Level ${level}`;
}

export function GapAnalysisCard({
  gaps,
  onUpdateSkillInRubric,
}: GapAnalysisCardProps) {
  const levelUpGaps = gaps.filter((g) => g.status === "needs_level_up");
  const missingGaps = gaps.filter((g) => g.status === "missing");
  const metSkills = gaps.filter((g) => g.status === "met");

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <CardTitle className="text-xl">Skill Gap Analysis</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{missingGaps.length} missing</Badge>
            <Badge variant="default">{levelUpGaps.length} level-up</Badge>
            {metSkills.length > 0 && (
              <Badge variant="secondary">{metSkills.length} met</Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        {levelUpGaps.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2 text-base font-medium">
              <TrendingUpIcon className="size-4 text-primary" />
              <span>Skills in Rubric Requiring Level-Up</span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {levelUpGaps.map((gap) => (
                <div
                  key={gap.skillName}
                  className="flex flex-col gap-2 rounded-lg border bg-card p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-medium">{gap.skillName}</span>
                    <Badge variant="default">+{gap.gapDelta} level{gap.gapDelta === 1 ? "" : "s"}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                    <span>{formatLevelLabel(gap.currentLevel)}</span>
                    <ArrowRightIcon className="size-3.5" />
                    <span className="font-medium text-foreground">
                      {formatLevelLabel(gap.requiredLevel)}
                    </span>
                  </div>
                  <LevelMeter
                    currentLevel={gap.currentLevel}
                    requiredLevel={gap.requiredLevel}
                  />
                  <p className="text-sm text-muted-foreground">{gap.rationale}</p>
                  {gap.focusAreas && gap.focusAreas.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        Focus:
                      </span>
                      {gap.focusAreas.map((area) => (
                        <Badge key={area} variant="secondary" className="text-xs">
                          {area}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {onUpdateSkillInRubric && (
                    <div className="pt-1">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() =>
                          onUpdateSkillInRubric(gap.skillName, gap.requiredLevel)
                        }
                      >
                        <SlidersHorizontalIcon data-icon="inline-start" />
                        Update in rubric
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {levelUpGaps.length > 0 && missingGaps.length > 0 && <Separator />}

        {missingGaps.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2 text-base font-medium">
              <CircleAlertIcon className="size-4 text-muted-foreground" />
              <span>Missing Skills (Not Yet in Rubric)</span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {missingGaps.map((gap) => (
                <div
                  key={gap.skillName}
                  className="flex flex-col gap-2 rounded-lg border border-dashed bg-muted/20 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-medium">{gap.skillName}</span>
                    <Badge variant="outline">
                      Target: {formatLevelLabel(gap.requiredLevel)}
                    </Badge>
                  </div>
                  <LevelMeter
                    currentLevel={0}
                    requiredLevel={gap.requiredLevel}
                  />
                  <p className="text-sm text-muted-foreground">{gap.rationale}</p>
                  {gap.focusAreas && gap.focusAreas.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        Focus:
                      </span>
                      {gap.focusAreas.map((area) => (
                        <Badge key={area} variant="outline" className="text-xs">
                          {area}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {onUpdateSkillInRubric && (
                    <div className="pt-1">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() =>
                          onUpdateSkillInRubric(gap.skillName, gap.requiredLevel)
                        }
                      >
                        <SlidersHorizontalIcon data-icon="inline-start" />
                        Add to rubric
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {metSkills.length > 0 && (
          <>
            <Separator />
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-base font-medium">
                <CheckCircle2Icon className="size-4 text-muted-foreground" />
                <span>Already at Target Level</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {metSkills.map((gap) => (
                  <Badge key={gap.skillName} variant="secondary">
                    {gap.skillName} ({formatLevelLabel(gap.currentLevel)})
                  </Badge>
                ))}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
