import { NextResponse } from "next/server";

import { updateLearningStep } from "@/lib/store";

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/paths/[id]/steps/[stepId]">
) {
  try {
    const { id, stepId } = await ctx.params;
    const body = (await request.json()) as {
      done?: boolean;
      notes?: string;
    };

    const result = await updateLearningStep(id, stepId, {
      done: typeof body.done === "boolean" ? body.done : undefined,
      notes: typeof body.notes === "string" ? body.notes : undefined,
    });

    if (!result) {
      return NextResponse.json(
        { error: "Learning path or step not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "Invalid step update payload." },
      { status: 400 }
    );
  }
}
