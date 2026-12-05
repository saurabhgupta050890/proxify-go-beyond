import { NextResponse } from "next/server";

import { updateLearningSubStep } from "@/lib/store";

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/paths/[id]/steps/[stepId]/substeps/[subStepId]">
) {
  try {
    const { id, stepId, subStepId } = await ctx.params;
    const body = (await request.json()) as {
      done?: boolean;
      notes?: string;
    };

    const result = await updateLearningSubStep(id, stepId, subStepId, {
      done: typeof body.done === "boolean" ? body.done : undefined,
      notes: typeof body.notes === "string" ? body.notes : undefined,
    });

    if (!result) {
      return NextResponse.json(
        { error: "Learning module or sub-step not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: "Invalid sub-step update payload." },
      { status: 400 }
    );
  }
}
