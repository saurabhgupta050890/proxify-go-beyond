import { connection, NextResponse } from "next/server";

import { clearSkills, readStore, upsertSkills } from "@/lib/store";
import { normalizeSkillLevel } from "@/lib/types";

export async function GET() {
  await connection();
  const store = await readStore();
  return NextResponse.json({ skills: store.skills });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      name?: string;
      level?: number;
      notes?: string;
    };

    if (!body.name || typeof body.name !== "string" || body.name.trim() === "") {
      return NextResponse.json(
        { error: "Skill name is required." },
        { status: 400 }
      );
    }

    const level =
      body.level !== undefined ? normalizeSkillLevel(body.level) : undefined;

    const result = await upsertSkills([
      {
        name: body.name,
        level,
        source: "manual",
        notes: body.notes,
      },
    ]);

    const store = await readStore();
    return NextResponse.json(
      {
        skills: store.skills,
        affectedIds: result.allAffectedIds,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  await clearSkills();
  return NextResponse.json({ skills: [] });
}
