import { after, connection, NextResponse } from "next/server";

export const maxDuration = 900;

import { retryAgentJob } from "@/lib/agents/runner";
import { dismissJob, getJobById } from "@/lib/store";

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/jobs/[id]">
) {
  await connection();
  const { id } = await ctx.params;
  const job = await getJobById(id);
  if (!job) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }
  return NextResponse.json({ job });
}

export async function POST(
  _request: Request,
  ctx: RouteContext<"/api/jobs/[id]">
) {
  const { id } = await ctx.params;
  const job = await retryAgentJob(id, (task) => after(task));
  if (!job) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }
  return NextResponse.json({ job }, { status: 202 });
}

export async function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/jobs/[id]">
) {
  const { id } = await ctx.params;
  const removed = await dismissJob(id);
  if (!removed) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
