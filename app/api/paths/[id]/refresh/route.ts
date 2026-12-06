import { after, NextResponse } from "next/server";

export const maxDuration = 900;

import { enqueueRefreshLearningPathJob } from "@/lib/agents/runner";
import { getLearningPathById, readStore } from "@/lib/store";

export async function POST(
  _request: Request,
  ctx: RouteContext<"/api/paths/[id]/refresh">
) {
  const { id } = await ctx.params;
  const path = await getLearningPathById(id);
  if (!path) {
    return NextResponse.json(
      { error: "Learning path not found." },
      { status: 404 }
    );
  }

  if (path.status === "completed") {
    return NextResponse.json(
      { error: "Completed learning paths cannot be refreshed." },
      { status: 400 }
    );
  }

  const store = await readStore();
  if (store.skills.length === 0) {
    return NextResponse.json(
      {
        error:
          "Add at least one skill to your rubric before refreshing a learning path.",
      },
      { status: 400 }
    );
  }

  const job = await enqueueRefreshLearningPathJob(
    path.id,
    path.goalTitle,
    (task) => after(task)
  );
  return NextResponse.json({ job }, { status: 202 });
}
