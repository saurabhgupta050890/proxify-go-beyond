import { NextResponse } from "next/server";

import { deleteSkill, updateSkill } from "@/lib/store";
import { isValidSkillLevel } from "@/lib/types";

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/skills/[id]">
) {
  try {
    const { id } = await ctx.params;
    const body = (await request.json()) as {
      level?: number;
      name?: string;
      notes?: string;
    };

    if (body.level !== undefined && !isValidSkillLevel(body.level)) {
      return NextResponse.json(
        { error: "Skill level must be an integer between 1 and 5." },
        { status: 400 }
      );
    }

    const updated = await updateSkill(id, {
      level: body.level,
      name: body.name,
      notes: body.notes,
    });

    if (!updated) {
      return NextResponse.json({ error: "Skill not found." }, { status: 404 });
    }

    return NextResponse.json({ skill: updated });
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/skills/[id]">
) {
  const { id } = await ctx.params;
  const deleted = await deleteSkill(id);
  if (!deleted) {
    return NextResponse.json({ error: "Skill not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
