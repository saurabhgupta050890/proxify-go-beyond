import { connection, NextResponse } from "next/server";

import {
  deleteLearningPath,
  getLearningPathById,
  updateLearningPath,
} from "@/lib/store";
import { type LearningPathStatus } from "@/lib/types";

const VALID_STATUSES = new Set<LearningPathStatus>([
  "active",
  "paused",
  "completed",
]);

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/paths/[id]">
) {
  await connection();
  const { id } = await ctx.params;
  const path = await getLearningPathById(id);
  if (!path) {
    return NextResponse.json(
      { error: "Learning path not found." },
      { status: 404 }
    );
  }
  return NextResponse.json({ path });
}

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/paths/[id]">
) {
  try {
    const { id } = await ctx.params;
    const body = (await request.json()) as {
      status?: string;
      notes?: string;
      estimatedTimeline?: string;
    };

    if (
      body.status !== undefined &&
      !VALID_STATUSES.has(body.status as LearningPathStatus)
    ) {
      return NextResponse.json(
        { error: "Status must be active, paused, or completed." },
        { status: 400 }
      );
    }

    const updated = await updateLearningPath(id, {
      status: body.status as LearningPathStatus | undefined,
      notes: body.notes,
      estimatedTimeline: body.estimatedTimeline,
    });

    if (!updated) {
      return NextResponse.json(
        { error: "Learning path not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ path: updated });
  } catch {
    return NextResponse.json(
      { error: "Invalid update payload." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/paths/[id]">
) {
  const { id } = await ctx.params;
  const deleted = await deleteLearningPath(id);
  if (!deleted) {
    return NextResponse.json(
      { error: "Learning path not found." },
      { status: 404 }
    );
  }
  return NextResponse.json({ ok: true });
}
