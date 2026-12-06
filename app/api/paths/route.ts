import { after, connection, NextRequest, NextResponse } from "next/server";

export const maxDuration = 900;

import { enqueueLearningPathJob } from "@/lib/agents/runner";
import { getLearningPaths, readStore } from "@/lib/store";
import { type GoalType, type LearningPathStatus } from "@/lib/types";

const VALID_STATUSES = new Set<LearningPathStatus>([
  "active",
  "paused",
  "completed",
]);

const VALID_GOAL_TYPES = new Set<GoalType>([
  "project",
  "skill",
  "role",
  "stack",
]);

export async function GET(request: NextRequest) {
  await connection();
  const statusParam = request.nextUrl.searchParams.get("status");
  const status =
    statusParam && VALID_STATUSES.has(statusParam as LearningPathStatus)
      ? (statusParam as LearningPathStatus)
      : undefined;

  const paths = await getLearningPaths(status);
  return NextResponse.json({ paths });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      goalTitle?: string;
      goalDescription?: string;
      goalType?: string;
      targetTimeline?: string;
    };

    const goalTitle = body.goalTitle?.trim() ?? "";
    const goalDescription = body.goalDescription?.trim() ?? "";
    const goalType = body.goalType as GoalType;

    if (!goalTitle) {
      return NextResponse.json(
        { error: "Goal title is required." },
        { status: 400 }
      );
    }

    if (!VALID_GOAL_TYPES.has(goalType)) {
      return NextResponse.json(
        { error: "Goal type must be project, skill, role, or stack." },
        { status: 400 }
      );
    }

    const store = await readStore();
    if (store.skills.length === 0) {
      return NextResponse.json(
        {
          error:
            "Please build your skill rubric first before creating a learning goal.",
        },
        { status: 400 }
      );
    }

    const job = await enqueueLearningPathJob(
      {
        goalTitle,
        goalDescription,
        goalType,
        targetTimeline: body.targetTimeline?.trim(),
      },
      (task) => after(task)
    );

    return NextResponse.json({ job }, { status: 202 });
  } catch {
    return NextResponse.json(
      { error: "Invalid learning goal payload." },
      { status: 400 }
    );
  }
}
